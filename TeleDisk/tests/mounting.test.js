'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { Mounter } = require('../src/mount');
const { Miniaturas } = require('../src/miniaturas');

function child() {
  const p = new EventEmitter();
  p.pid = 412;
  p.stdin = new PassThrough();
  p.stdout = new PassThrough();
  p.stderr = new PassThrough();
  p.exitCode = p.signalCode = null;
  p.end = (code = 0) => {
    p.exitCode = code;
    p.emit('exit', code);
    p.emit('close', code);
  };
  p.kill = () => { p.killed = true; p.end(1); return true; };
  return p;
}
const idle = { uploadsQueued: 0, uploadsInProgress: 0, erroredFiles: 0, outOfSpace: false };
function simulator(options = {}) {
  const proc = child(), calls = [], logs = [];
  const mount = { letter: 'T', server: { active: new Map() }, token: 'token-privado', port: 23791 };
  const runtime = {
    exists: () => true, winfspInstalled: () => true, platform: 'win32',
    driveExists: async () => false, freePort: async () => 17777,
    sleep: async () => {}, fsp: { mkdir: async () => {}, readdir: async () => [], access: async () => {} },
    spawn(bin, args, opts) {
      calls.push({ bin, args, opts });
      return proc;
    },
    fetch: async (url, opts) => {
      const method = new URL(url).pathname;
      calls.push({ method, url, opts });
      if (method === '/core/quit') proc.end();
      return { ok: true, json: async () => method === '/core/pid' ? { pid: proc.pid } : { diskCache: idle } };
    }, ...options
  };
  const m = new Mounter({ rclonePath: path.resolve('vendor/rclone'), cacheDir: path.resolve('cache'), runtime, log: x => logs.push(x) });
  m._net = async () => { throw Error('Comando nativo inesperado'); };
  return { proc, m, calls, mount, logs };
}

test('WinFsp mantém a raiz vazia se o volume estiver acessível e o rclone não tiver erros', async () => {
  const {m,mount} = simulator();
  mount.server.index = {list: p => { assert.equal(p,'/'); return []; }};
  m.os.fsp.readdir = async () => { throw Object.assign(Error('scandir'),{code:'ENOENT'}); };
  m.os.fsp.stat = async p => { assert.equal(p,'T:\\'); return {isDirectory:()=>true}; };
  const rc=m.rc.bind(m);
  m.rc=method=>method==='core/stats'?Promise.resolve({errors:0,fatalError:false}):rc(method);
  assert.equal((await m.mount(mount)).letter,'T');
  await m.unmount();
});

test('a exceção para volumes vazios não mascara erros ou unidades inexistentes', async () => {
  for(const cause of ['missing','nonempty','denied','file','errors','fatal','unknown','noIndex']) {
    const {m,mount} = simulator();
    if(cause!=='noIndex') mount.server.index={list:()=>cause==='nonempty'?[{}]:[]};
    m.os.fsp.readdir=async()=>{throw Object.assign(Error('scandir'),{code:cause==='denied'?'EACCES':'ENOENT'})};
    m.os.fsp.stat=async()=>{if(cause==='missing') throw Error('missing');return {isDirectory:()=>cause!=='file'}};
    const rc=m.rc.bind(m);
    m.rc=method=>method==='core/stats'?Promise.resolve(cause==='unknown'?{}:{errors:cause==='errors'?1:0,fatalError:cause==='fatal'}):rc(method);
    await assert.rejects(m.mount(mount),/scandir|missing/,cause);
    assert.equal(m.letter,null);
  }
});

test('montagem simulada valida letra, porto e conflito antes de executar comandos', async () => {
  const { m, mount, calls } = simulator({ driveExists: async () => true });
  for (const letter of ['C', 'T:', 'ZZ', 'Z/abc', ['X']]) {
    await assert.rejects(m.mount({ ...mount, letter }), /inválida/);
  }
  await assert.rejects(m.mount({ ...mount, port: -1 }), /indisponível/);
  await assert.rejects(m.mount(mount), /ocupada/);
  assert.equal(calls.length, 0);
  assert.equal(m.starting, false);
});

test('rclone local usa credenciais fora da linha de comando e confirma o fecho', async () => {
  const { m, mount, calls, proc } = simulator();
  let unexpected = 0;
  m.onUnexpectedExit = () => unexpected++;
  assert.deepEqual(await m.mount(mount), { letter: 'T', mode: 'rclone' });
  const { args, opts } = calls[0];
  const secret = opts.env.RCLONE_RC_PASS;
  assert.match(secret, /^[a-f0-9]{64}$/);
  assert.equal(opts.env.RCLONE_CONFIG_TELEDISK_BEARER_TOKEN, mount.token);
  assert.equal(opts.env.RCLONE_CONFIG_TELEDISK_URL, 'http://127.0.0.1:' + mount.port + '/');
  assert.equal(opts.env.RCLONE_CONFIG_TELEDISK_TYPE, 'webdav');
  assert.equal(args[1], 'teledisk:');
  assert.equal(opts.env.RCLONE_CONFIG_TELEDISK_VENDOR,'rclone');
  assert(args.includes('--vfs-cache-mode=off'));
  assert(!args.some(a=>a.startsWith('--cache-dir')));

  assert(!args.join(' ').includes(secret) && !args.join(' ').includes(mount.token));
  assert(args.includes('--rc-addr=127.0.0.1:17777'));
  for (const request of calls.slice(1)) {
    assert.equal(request.opts.redirect, 'error');
    assert.equal(request.opts.headers.Authorization, 'Basic ' + Buffer.from('td:' + secret).toString('base64'));
  }
  const p = m.unmount();
  assert.strictEqual(m.unmount(), p);
  await p;
  assert.equal(unexpected, 0);
  assert(!proc.killed);
  assert.equal(m.letter, null);
  assert.equal(m.location, null);
  assert.equal(m.secret, null);
  assert.equal(calls.at(-1).method, '/core/quit');
});

test('fecho protege contra fila incompleta, dados inválidos, erros e transferências ativas', async () => {
  const { m, proc, mount } = simulator();
  await m.mount(mount);
  for (const diskCache of [null, {}, { ...idle, uploadsQueued: -1 }, { ...idle, outOfSpace: true },
    { ...idle, erroredFiles: 1 }, { ...idle, uploadsInProgress: 1 }, { ...idle, uploadsQueued: 1 }]) {
    m.rc = async () => ({ diskCache });
    await assert.rejects(m.unmount());
    assert.equal(m.letter, 'T');
    assert.strictEqual(m.proc, proc);
    assert.equal(proc.exitCode, null);
  }
  mount.server.active.set('active', {});
  await assert.rejects(m.unmount(), /transferências/);
  mount.server.active.clear();
  let count = 0;
  m.rc = async method => {
    if (method === 'core/quit') {
      assert.equal(count, 4);
      proc.end();
      return {};
    }
    count++;
    return { diskCache: { ...idle, uploadsQueued: count === 2 ? 1 : 0 } };
  };
  await m.unmount();
  assert.equal(m.proc, null);
});

test('não aceita uma resposta de outro PID e não expõe saída sensível', async () => {
  const { m, calls, proc, mount } = simulator({ fetch: async () => ({ ok: true, json: async () => ({ pid: 13 }) }) });
  await assert.rejects(m.mount(mount), /Ficheiros/);
  assert(proc.killed);
  assert.equal(m.letter, null);
  assert.equal(m.proc, null);
  assert.equal(calls.length, 1);
});

test('saída inesperada limpa o estado e notifica uma única vez', async () => {
  const { m, proc, mount } = simulator();
  let count = 0;
  m.onUnexpectedExit = () => count++;
  await m.mount(mount);
  proc.end(1);
  assert.equal(count, 1);
  assert.equal(m.letter, null);
  assert.equal(m.location, null);
});

test('se o controlador faltar, não inicia serviços nem conserva tokens após falha', async () => {
  const { m, mount } = simulator({ winfspInstalled: () => false });
  let count = 0;
  m._net = async args => {
    count++;
    assert.equal(args[0], 'use');
    assert(args[2].includes(mount.server.nativePath));
    assert.equal(args[3], '/persistent:no');
    return { ok: false };
  };
  await assert.rejects(m.mount(mount), /Ficheiros/);
  assert.equal(count, 0);
  assert(!mount.server.nativePath);
  assert.equal(m.letter, null);
});

test('não desliga uma letra entretanto reutilizada pelo Windows', async () => {
  const { m, mount } = simulator({ winfspInstalled: () => false });
  let deletes = 0, matched = false;
  m._net = async args => {
    if (args.includes('/delete')) deletes++;
    return { ok: true, text: matched ? 'DavWWWRoot\\' + mount.server.nativePath : 'OUTRO' };
  };
  // Compatibility check for an already attached legacy WebClient mapping.
  m.mode='netuse';m.letter='T';m.server=mount.server;m.nativePath=m.server.nativePath='previous';
  await assert.rejects(m.unmount(), /outra unidade/);
  assert.equal(deletes, 0);
  matched = true;
  await m.unmount();
  assert.equal(deletes, 1);
  assert.equal(mount.server.nativePath, null);
});

test('montagem simultânea e mudança de perfil em curso são recusadas', async () => {
  let release;
  const { m, mount } = simulator({ driveExists: () => new Promise(resolve => { release = resolve; }) });
  const pending = m.mount(mount);
  await assert.rejects(m.mount(mount), /ocupada/);
  await assert.rejects(m.unmount(), /Aguarda/);
  release(false);
  await pending;
  await m.unmount();
});

test('Linux e macOS distinguem uma pasta vazia de uma montagem confirmada', async () => {
  for (const platform of ['linux', 'darwin']) {
    const { m, mount } = simulator({ platform });
    const fsp = m.os.fsp;
    fsp.lstat = async () => ({ isDirectory: () => true, isSymbolicLink: () => false, dev: 1, ino: 2 });
    fsp.stat = async () => ({ dev: 2, ino: 2 });
    fsp.readdir = async () => ['ficheiro'];
    await assert.rejects(m.mount(mount), /vazia/);
    fsp.readdir = async () => [];
    assert.deepEqual(await m.mount(mount), { letter: 'TeleDisk', mode: 'rclone' });
    await m.unmount();
  }
});

function thumbnails(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-thumbs-'));
  const proc = child(), logs = [];
  const index = { nodes: new Map(), rev: 1 };
  const add = (name, size, parts) => index.nodes.set(name, { type: 'file', path: name, size, parts, mtime: 1 });
  add('/a.jpg', 5); add('/imágem.png', 1);
  add('/vazio.png', 0); add('/cifrado.jpg', 5, [{ seal: {} }]); add('/video\nfoto.jpg', 8);
  add('/../externo.exe', 7); add('/ficheiro.bin', 8);
  const thumbs = new Miniaturas({ dir, index, letra: () => 'T', log: x => logs.push(x), spawnChild: () => proc, ...options });
  thumbs.iniciar(60000);
  t.after(() => {
    thumbs.parar();
    if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith('td-thumbs-')) {
      for (const name of fs.readdirSync(dir)) {
        if (!['miniaturas.json', 'miniaturas.json.tmp'].includes(name)) throw Error('Ficheiro inesperado ' + name);
        fs.unlinkSync(path.join(dir, name));
      }
      fs.rmdirSync(dir);
    }
  });
  return { thumbs, proc, index, dir, logs };
}

test('pré-visualizações filtram caminhos, dados cifrados e ficheiros vazios e só contam êxitos reais', async t => {
  const { thumbs, proc, index, dir } = thumbnails(t);
  let stdin = '';
  proc.stdin.on('data', c => { stdin += c; });
  thumbs.priorizar([index.nodes.get('/imágem.png')]);
  const pending = thumbs._ciclo();
  proc.stdout.write('A 0\nR 0 2\nR 0 2\nA 1\nR 1 -');
  proc.stdout.write('5\nFIM\n');
  proc.end();
  await pending;
  assert.equal(Buffer.from(stdin, 'base64').toString(), 'T:\\imágem.png\nT:\\a.jpg');
  assert.deepEqual(thumbs.info(), { ativo: true, rodando: false, feitos: 1, total: 2, atual: null });
  assert.equal(thumbs.retryAt.size, 1);
  assert.deepEqual(fs.readdirSync(dir), ['miniaturas.json']);
  const cache = fs.readFileSync(path.join(dir, 'miniaturas.json'), 'utf8');
  assert(!cache.includes('imágem'));
  assert.match(Object.keys(JSON.parse(cache))[0], /^[a-f0-9]{64}$/);
});

test('falha de arranque de miniaturas sem evento exit liberta a fila', async t => {
  const { thumbs, proc, logs } = thumbnails(t);
  const run = thumbs._ciclo();
  proc.emit('error', Error('ENOENT'));
  await run;
  assert.equal(thumbs.info().rodando, false);
  assert.equal(thumbs.info().feitos, 0);
  assert.equal(logs.length, 1);
});

test('parar o processamento de miniaturas ignora os resultados atrasados', async t => {
  const { thumbs, proc } = thumbnails(t);
  const run = thumbs._ciclo();
  thumbs.parar();
  proc.stdout.write('R 1 1\n');
  await run;
  assert(proc.killed);
  assert.equal(thumbs.info().ativo, false);
  assert.equal(thumbs.info().feitos, 0);
  assert.equal(thumbs._timer._destroyed, true);
});

test('miniaturas sem resposta são interrompidas sem marcar ficheiros como concluídos', async t => {
  const { thumbs, proc } = thumbnails(t, { timeout: 8 });
  await thumbs._ciclo();
  assert(proc.killed);
  assert.equal(thumbs.info().rodando, false);
  assert.equal(thumbs.info().feitos, 0);
});

test('se a verificação do volume falhar, a fila já iniciada fica protegida', async () => {
  const { m, proc, mount } = simulator();
  m.os.fsp.readdir = async () => { throw Error('Pasta indisponível'); };
  m.rc = async meth => meth === 'core/pid' ? { pid: proc.pid } : { diskCache: { ...idle, uploadsQueued: 1 } };
  await assert.rejects(m.mount(mount), /desmontar novamente/);
  assert.equal(proc.exitCode, null);
  assert.equal(m.letter, 'T');
  assert.equal(m.mode, 'rclone');
});
