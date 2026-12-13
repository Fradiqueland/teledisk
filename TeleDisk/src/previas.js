'use strict';
// Cache privada de blocos. Nunca eliminar ficheiros estranhos à aplicação.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const LIMITE_PADRAO = 1024 ** 3;
const TAM_MAXIMO = 1024 ** 2;
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const CACHE = /^([a-f0-9]{64})\.([a-f0-9]{64})\.bin$/;
const LEGADO = /^[a-f0-9]{40}\.bin(?:\.tmp)?$/;
const TEMP = /^[a-f0-9]{64}\.[a-f0-9]{64}\.bin\.[a-f0-9-]{36}\.tmp$/;

class Previas {
  constructor(dir, limite) {
    this.dir = dir;
    this.limite = limite ?? LIMITE_PADRAO;
    this.total = 0;
    this.itens = new Map();
    this.pronto = this._carregar();
    this._fila = this.pronto;
    this.geracao = 0;
  }

  // Impede que gravações e limpezas concorrentes alterem incorretamente o total.
  _serial(fn) {
    const task = this._fila.then(fn);
    this._fila = task.catch(() => {});
    return task;
  }
  async _carregar() {
    try {
      await fsp.mkdir(this.dir, { recursive: true, mode: 0o700 });
      const dir = await fsp.lstat(this.dir);
      if (!dir.isDirectory() || dir.isSymbolicLink()) return;
      this.disponivel = true;
      for (const entry of await fsp.readdir(this.dir, { withFileTypes: true })) {
        const nome = entry.name;
        if (!entry.isFile()) continue;
        const filename = path.join(this.dir, nome);
        if (LEGADO.test(nome) || TEMP.test(nome)) {
          await fsp.unlink(filename).catch(() => {});
          continue;
        }
        const match = CACHE.exec(nome);
        if (!match) continue;
        try {
          const st = await fsp.lstat(filename);
          if (!st.isFile()) continue;
          if (st.size < 1 || st.size > TAM_MAXIMO || this.itens.has(match[1])) {
            await fsp.unlink(filename);
            continue;
          }
          this.itens.set(match[1], { nome, digest:match[2], tam:st.size, uso:st.mtimeMs });
          this.total += st.size;
        } catch { /* Falha numa entrada não invalida a cache inteira. */ }
      }
      if (this.total > this.limite) await this._enxugar();
    } catch { /* O armazenamento temporário é opcional. */ }
  }

  _nome(chave, offset) { return hash(chave + '@' + offset); }

  async _remover(key, item) {
    if (this.itens.get(key) !== item) return;
    try { await fsp.unlink(path.join(this.dir, item.nome)); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    this.itens.delete(key);
    this.total -= item.tam;
  }

  async ler(chave, offset) {
    const gen = this.geracao;
    await this._fila;
    const key = this._nome(chave, offset);
    const item = this.itens.get(key);
    if (!item || gen !== this.geracao) return null;
    try {
      const p = path.join(this.dir, item.nome);
      const st = await fsp.lstat(p);
      if (!st.isFile() || st.size !== item.tam) throw Error('Bloco inválido');
      const buf = await fsp.readFile(p);
      if (buf.length !== item.tam || hash(buf) !== item.digest) throw Error('Bloco danificado');
      if (gen !== this.geracao || this.itens.get(key) !== item) return null;
      item.uso = Date.now();
      return buf;
    } catch {
      await this._serial(() => this._remover(key, item)).catch(() => {});
      return null;
    }
  }

  gravar(chave, offset, buf) {
    const gen = this.geracao;
    if (!buf.length || buf.length > Math.min(TAM_MAXIMO, this.limite)) return Promise.resolve();
    return this._serial(async () => {
      if (!this.disponivel || gen !== this.geracao) return;
      const key = this._nome(chave, offset);
      const digest = hash(buf);
      const old = this.itens.get(key);
      if (old?.digest === digest) return;
      const nome = key + '.' + digest + '.bin';
      const tmp = path.join(this.dir, nome + '.' + crypto.randomUUID() + '.tmp');
      try {
        await fsp.writeFile(tmp, buf, { flag: 'wx', mode: 0o600 });
        if (old) await this._remover(key, old);
        await fsp.rename(tmp, path.join(this.dir, nome));
        this.itens.set(key, { nome, digest, tam:buf.length, uso:Date.now() });
        this.total += buf.length;
        if (this.total > this.limite) await this._enxugar();
      } catch { await fsp.unlink(tmp).catch(() => {}); }
    });
  }

  async _enxugar() {
    const ordem = [...this.itens].sort((a, b) => a[1].uso - b[1].uso);
    for (const [key, item] of ordem) {
      if (this.total <= this.limite * 0.85 || (this.itens.size === 1 && this.total <= this.limite)) break;
      await this._remover(key, item).catch(() => {});
    }
  }

  limpar() {
    this.geracao++;
    return this._serial(async () => {
      for (const [key, item] of this.itens) await this._remover(key, item).catch(() => {});
      if (this.itens.size) throw Error('Não foi possível limpar todos os blocos em utilização.');
    });
  }

  info() { return { arquivos:this.itens.size, bytes:this.total, limite:this.limite }; }
}
module.exports = { Previas };
