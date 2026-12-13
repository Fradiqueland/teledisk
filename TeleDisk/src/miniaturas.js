'use strict';
// Generate Shell thumbnails in a separate, low-priority process. Paths are data
// on stdin and never become executable PowerShell or a persistent list on disk.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const EXT = /\.(jpe?g|png|gif|webp|bmp|heic|tiff?|mp4|mkv|mov|avi|wmv|webm|m4v|3gp|mp3|m4a|flac|wma|pdf|docx|xlsx|pptx|exe|epub|psd|svg)$/i;
const LOTE = 40;
const SEM_RESPOSTA = 3 * 60 * 1000; // arquivo travado: pula
const VALIDADE = 30 * 24 * 3600 * 1000; // refaz depois de 30 dias (o Windows pode ter limpado o cache dele)

const RETRY = 10 * 60 * 1000;
const SCRIPT = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class TeleDiskThumb {
  [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx; public int cy; }
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out object ppv);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  static int Um(IShellItemImageFactory f, int tam, int flags) {
    IntPtr h; SIZE s = new SIZE(); s.cx = tam; s.cy = tam;
    int hr = f.GetImage(s, flags, out h);
    if (hr == 0 && h != IntPtr.Zero) DeleteObject(h);
    return hr;
  }
  public static int Gerar(string p) {
    object o = null;
    try {
      SHCreateItemFromParsingName(p, IntPtr.Zero, new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), out o);
      IShellItemImageFactory f = (IShellItemImageFactory)o;
      if (Um(f, 256, 0x18) == 0 && Um(f, 96, 0x18) == 0) return 1;
      int hr = Um(f, 256, 0);
      Um(f, 96, 0);
      Um(f, 32, 0);
      return hr == 0 ? 2 : hr;
    } catch (Exception e) { return Marshal.GetHRForException(e); }
    finally { if (o != null) Marshal.ReleaseComObject(o); }
  }
}
"@
$arqs = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())).Split([char]10)
for ($i = 0; $i -lt $arqs.Length; $i++) {
  [Console]::Out.WriteLine("A $i")
  [Console]::Out.Flush()
  $r = [TeleDiskThumb]::Gerar($arqs[$i])
  [Console]::Out.WriteLine("R $i $r")
  [Console]::Out.Flush()
}
[Console]::Out.WriteLine("FIM")
`;


function chave(n) {
  return createHash('sha256').update(JSON.stringify([
    n.path, n.mtime, n.size, n.sha256 || n.parts?.map(pt => [pt.chat?.type, pt.chat?.id, pt.msgId])
  ])).digest('hex');
}

function eligible(n) {
  return n?.type === 'file' && n.size > 0 && EXT.test(n.path) && n.path.startsWith('/') &&
    !n.parts?.some(part => part.seal) && !/[\\:\x00-\x1f<>"|?*]/.test(n.path) &&
    !n.path.slice(1).split('/').some(part => !part || part === '.' || part === '..');
}

class Miniaturas {
  constructor({ dir, index, letra, log, onChange, powershell, spawnChild = spawn, timeout = SEM_RESPOSTA }) {
    this.dir = dir;
    this.index = index;
    this.letra = letra;
    this.log = log || (() => {});
    this.onChange = onChange || (() => {});
    this.ps = powershell || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    this.spawnChild = spawnChild;
    this.timeout = timeout;
    this.arqFeitos = path.join(dir, 'miniaturas.json');
    this.feitos = new Map();
    this.retryAt = new Map();
    this.prioridade = [];
    this.ativo = false;
    this.proc = null;
    this.atual = null;
    this.generation = 0;
    this._info = { feitos: 0, total: 0 };
    try {
      const data = JSON.parse(fs.readFileSync(this.arqFeitos, 'utf8'));
      for (const [key, time] of Object.entries(data)) {
        if (/^[a-f0-9]{64}$/.test(key) && Number.isFinite(time) && time <= Date.now() && time > Date.now() - VALIDADE) {
          this.feitos.set(key, time);
        }
      }
    } catch { /* No usable cache yet. */ }
  }

  iniciar(atraso = 45000) {
    if (this.ativo || (process.platform !== 'win32' && this.spawnChild === spawn)) return;
    this.ativo = true;
    this.generation++;
    this._schedule(atraso);
  }

  _schedule(delay) {
    clearTimeout(this._timer);
    if (!this.ativo) return;
    this._timer = setTimeout(() => {
      this._ciclo().catch(() => {
        this.log('Não foi possível preparar as miniaturas.');
        this._schedule(RETRY);
      });
    }, delay);
    this._timer.unref?.();
  }

  parar() {
    this.ativo = false;
    this.generation++;
    clearTimeout(this._timer);
    this._cancel?.();
    this.atual = this.proc = this._cancel = null;
    this.prioridade = [];
    this._pendentes = null;
    this._salvar();
    this.onChange();
  }

  priorizar(arquivos) {
    if (!this.ativo) return;
    const novos = new Set();
    for (const n of arquivos) {
      if (!eligible(n)) continue;
      const id = chave(n);
      if (!this.feitos.has(id) && !(this.retryAt.get(id) > Date.now())) novos.add(n.path);
      if (novos.size === 500) break;
    }
    if (!novos.size) return;
    this.prioridade = [...novos, ...this.prioridade.filter(p => !novos.has(p))].slice(0, 500);
    if (!this.proc) this._schedule(1500);
  }

  _candidatos() {
    const now = Date.now();
    if (!this._pendentes || this._rev !== this.index.rev || this._expire <= now) {
      this._rev = this.index.rev;
      this._expire = now + RETRY;
      this._info = { feitos: 0, total: 0 };
      const pend = [];
      for (const [id, time] of this.feitos) if (now - time >= VALIDADE) this.feitos.delete(id);
      for (const [id, retry] of this.retryAt) if (retry <= now) this.retryAt.delete(id);
      for (const n of this.index.nodes.values()) {
        if (!eligible(n)) continue;
        this._info.total++;
        const id = chave(n);
        if (this.feitos.has(id)) this._info.feitos++;
        else if (!this.retryAt.has(id)) pend.push(n);
      }
      pend.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
      this._pendentes = new Map(pend.map(n => [n.path, n]));
    }
    const picks = [];
    const take = key => {
      const item = this._pendentes.get(key);
      if (!item) return;
      this._pendentes.delete(key);
      picks.push(item);
    };
    while (picks.length < LOTE && this.prioridade.length) take(this.prioridade.shift());
    for (const key of this._pendentes.keys()) {
      if (picks.length >= LOTE) break;
      take(key);
    }
    return picks;
  }

  async _ciclo() {
    if (!this.ativo || this.proc) return;
    const letter = this.letra();
    if (!/^[D-Z]$/.test(letter || '')) return;
    const generation = this.generation;
    const batch = this._candidatos();
    this.onChange();
    if (!batch.length) {
      this._salvar();
      this._schedule(RETRY);
      return;
    }
    const paths = batch.map(n => letter + ':' + n.path.replace(/\//g, '\\')).join('\n');
    let proc;
    try {
      proc = this.spawnChild(this.ps, ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
      });
    } catch {
      this.log('O serviço de miniaturas do Windows não está disponível.');
      this._pendentes = null;
      this._schedule(RETRY);
      return;
    }
    this.proc = proc;
    if (proc.pid > 0 && this.spawnChild === spawn) {
      try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    }
    const handled = new Set();
    let stopped = false;
    const complete = await new Promise(resolve => {
      let timer, pending = '';
      const finish = (ok, terminate = false) => {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        if (terminate && proc.exitCode == null && proc.signalCode == null) {
          try { proc.kill(); } catch {}
        }
        resolve(ok);
      };
      this._cancel = () => finish(false, true);
      const resetWatchdog = () => {
        clearTimeout(timer);
        timer = setTimeout(() => finish(false, true), this.timeout);
      };
      proc.once('error', () => finish(false));
      proc.once('close', code => finish(code === 0 && handled.size === batch.length));
      proc.stdin.on('error', () => finish(false, true));
      proc.stdout.on('error', () => finish(false, true));
      proc.stdout.on('data', chunk => {
        if (stopped || generation !== this.generation) return;
        pending += chunk.toString('utf8');
        const lines = pending.split('\n');
        pending = lines.pop();
        if (pending.length > 2048) return finish(false, true);
        for (const line of lines) {
          const m = /^(A|R) (\d+)(?: (-?\d+))?$/.exec(line.trim());
          if (!m) continue;
          const i = Number(m[2]);
          if (!batch[i] || handled.has(i)) continue;
          resetWatchdog();
          if (m[1] === 'A') {
            this.atual = batch[i].path;
            continue;
          }
          handled.add(i);
          const id = chave(batch[i]);
          if (m[3] === '1' || m[3] === '2') {
            this.feitos.set(id, Date.now());
            this._info.feitos++;
            this._dirty = true;
          } else this.retryAt.set(id, Date.now() + RETRY);
          this.onChange();
        }
      });
      resetWatchdog();
      try { proc.stdin.end(Buffer.from(paths, 'utf8').toString('base64')); }
      catch { finish(false, true); }
    });
    if (generation !== this.generation || this.proc !== proc) return;
    this.proc = this.atual = this._cancel = null;
    if (!complete) {
      for (let i = 0; i < batch.length; i++) if (!handled.has(i)) this.retryAt.set(chave(batch[i]), Date.now() + RETRY);
      this.log('Algumas miniaturas ficaram pendentes. Nova tentativa dentro de dez minutos.');
    }
    if (!this._lastSave || Date.now() - this._lastSave > 60000) this._salvar();
    this.onChange();
    this._schedule(complete && this._pendentes?.size ? 1500 : RETRY);
  }

  _salvar() {
    if (!this._dirty) return;
    const tmp = this.arqFeitos + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.feitos)), { mode: 0o600 });
      fs.renameSync(tmp, this.arqFeitos);
      this._dirty = false;
      this._lastSave = Date.now();
    } catch { /* A missing thumbnail cache must not stop a drive. */ }
  }

  info() { return { ativo: this.ativo, rodando: !!this.proc, feitos: this._info.feitos, total: this._info.total, atual: this.atual }; }
}

module.exports = { Miniaturas, EXT_MINIATURA: EXT };
