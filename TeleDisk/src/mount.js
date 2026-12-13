'use strict';
// The local WebDAV service stays available to the built-in file manager independently
// of a platform mount. Never use synchronous fs operations on a mounted drive.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');

const windows = process.platform === 'win32';
const fallback = 'Podes continuar a usar o separador Ficheiros sem montar a unidade.';
const systemBin = exe => path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe);
function winfspInstalled() {
  if (!windows) return true;
  const directories = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles,
    process.env.ProgramW6432, 'C:\\Program Files (x86)', 'C:\\Program Files'];
  const dll = process.arch === 'arm64' ? 'winfsp-a64.dll' : process.arch === 'ia32' ? 'winfsp-x86.dll' : 'winfsp-x64.dll';
  return [...new Set(directories.filter(Boolean))].some(dir => fs.existsSync(path.join(dir, 'WinFsp', 'bin', dll)));
}

async function deadline(promise, ms, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(message)), ms);
    })]);
  } finally { clearTimeout(timer); }
}

async function driveExists(letter) {
  if (!/^[D-Z]$/.test(letter)) return true;
  try {
    await deadline(fs.promises.access(letter + ':\\'), 3000, 'Sem resposta');
    return true;
  } catch (e) {
    // A disconnected or inaccessible drive must never be reused.
    return e.code !== 'ENOENT';
  }
}

async function freeLetters(skip) {
  if (!windows) return ['TeleDisk'];
  const letters = [...'DEFGHIJKLMNOPQRSTUVWXYZ'];
  const used = await Promise.all(letters.map(letter => letter === skip || driveExists(letter)));
  return letters.filter((_, i) => !used[i]);
}

async function freePort() {
  const s = net.createServer();
  await new Promise((ok, no) => s.once('error', no).listen(0, '127.0.0.1', ok));
  const port = s.address().port;
  await new Promise(ok => s.close(ok));
  return port;
}

function childEnv(token, secret, port) {
  // In particular, don't inherit RCLONE_RC_NO_AUTH, a config file, a remote or a proxy.
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (/^(?:SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMFILES(?:\(X86\))?|ProgramW6432|LANG|LC_ALL|LC_CTYPE|USER|USERNAME|PATH|XDG_RUNTIME_DIR|XDG_CACHE_HOME|XDG_CONFIG_HOME)$/i.test(name)) {
      env[name] = value;
    }
  }
  // WebDAV vendor 'other' disables PutStream and forces a full rclone-spool file.
  return {
    ...env, RCLONE_CONFIG_TELEDISK_TYPE: 'webdav', RCLONE_CONFIG_TELEDISK_VENDOR: 'rclone',
    RCLONE_CONFIG_TELEDISK_URL: 'http://127.0.0.1:' + port + '/',
    RCLONE_CONFIG_TELEDISK_BEARER_TOKEN: token, RCLONE_RC_USER: 'td', RCLONE_RC_PASS: secret
  };
}

class Mounter {
  constructor({ rclonePath, cacheDir, log, runtime = {} } = {}) {
    this.rclonePath = rclonePath;
    this.cacheDir = cacheDir;
    this.log = log || (() => {});
    this.letter = this.mode = this.proc = this.location = this.stopping = null;
    this.starting = false;
    // All OS-dependent operations can be exercised with a fake runtime.
    this.os = {
      platform: process.platform, fsp: fs.promises, sleep, driveExists, freePort, spawn,
      winfspInstalled, exists: fs.existsSync, fetch: globalThis.fetch, ...runtime
    };
  }

  _bin() {
    const paths = [this.rclonePath];
    if (this.os.platform !== 'win32') paths.push('/opt/homebrew/bin/rclone', '/usr/local/bin/rclone', '/usr/bin/rclone');
    return paths.find(f => f && path.isAbsolute(f) && this.os.exists(f));
  }

  hasRclone() { return !!this._bin(); }

  _net(args) {
    return new Promise(resolve => execFile(systemBin('net.exe'), args, {
      windowsHide: true, timeout: 30000, maxBuffer: 128 * 1024
    }, (error, stdout) => resolve({ ok: !error, text: String(stdout || '') })));
  }

  async rc(method) {
    if (!this.rcPort || !this.secret) throw Error('Controlo local indisponível.');
    const response = await this.os.fetch('http://127.0.0.1:' + this.rcPort + '/' + method, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3500),
      headers: { Authorization: 'Basic ' + Buffer.from('td:' + this.secret).toString('base64') }
    });
    if (!response.ok) throw Error('Controlo local indisponível (' + response.status + ').');
    return response.json();
  }

  _reset() {
    if (this.server && this.nativePath && this.server.nativePath === this.nativePath) this.server.nativePath = null;
    this.server = this.nativePath = this.secret = this.rcPort = null;
    this.letter = this.location = this.mode = this.proc = null;
  }

  async mount({ letter, port, token, server }) {
    if (this.starting || this.stopping || this.letter || this.proc) throw Error('A unidade está ocupada.');
    if (!server || !Number.isInteger(port) || port < 1 || port > 65535 || !token) throw Error('Servidor local indisponível.');
    const win = this.os.platform === 'win32';
    if (win && (typeof letter !== 'string' || !/^[D-Z]$/.test(letter))) throw Error('Letra da unidade inválida.');
    this.starting = true;
    this.server = server;
    try {
      if (win && await this.os.driveExists(letter)) throw Error('Letra ocupada. Escolhe outra.');
      if (!win) letter = 'TeleDisk';
      this.location = win ? letter + ':\\' : path.join(this.cacheDir, '..', 'TeleDisk');
      const bin = this._bin();
      if (!bin || (win && !this.os.winfspInstalled())) throw Error('WinFsp / FUSE: '+fallback);
      // WebClient may silently cache entire documents in the Windows profile.
      server.nativePath = null;
      await this._rclone({ bin, port, token, letter, win });

      // A successful spawn is not proof that the drive is mounted.
      await deadline(this._checkRoot(win, server), 15000, 'A unidade não responde.');
      if (this.mode !== 'netuse' && !this.proc) throw Error('O processo de montagem terminou. ' + fallback);
      this.letter = letter;
      return { letter, mode: this.mode };
    } catch (err) {
      if (this.mode) {
        // If rollback cannot be verified, keep the controls available to retry.
        this.letter = letter;
        try { await this._unmount(); }
        catch { throw Error('A unidade não respondeu. Fecha os ficheiros e tenta desmontar novamente.'); }
      } else {
        const p = this.proc;
        if (p) {
          this._aborting = p;
          try {
            await this._stopProcess(p, true);
          } catch {
            this.letter = letter;
            this.mode = 'rclone';
            throw Error('O processo de montagem não terminou. Tenta desmontar novamente.');
          } finally { this._aborting = null; }
        }
        this._reset();
      }
      throw err;
    } finally { this.starting = false; }
  }

  async _checkRoot(win, server) {
    try {
      await this.os.fsp.readdir(this.location);
    } catch (err) {
      // On WinFsp a successful enumeration of an empty volume can be reported
      // as ENOENT by scandir. Never accept a missing drive or a failed listing.
      if (!win || err.code !== 'ENOENT' || this.mode !== 'rclone' ||
          !this.proc || server.index?.list('/')?.length !== 0) throw err;
      const root = await this.os.fsp.stat(this.location);
      if (!root.isDirectory()) throw err;
      const stats = await this.rc('core/stats');
      if (stats?.errors !== 0 || stats.fatalError || server.index.list('/').length !== 0) throw err;
    }
  }

  async _rclone({ bin, port, token, letter, win }) {
    const fsp = this.os.fsp;

    let before;
    if (!win) {
      await fsp.mkdir(this.location, { recursive: true, mode: 0o700 });
      before = await fsp.lstat(this.location);
      if (!before.isDirectory() || before.isSymbolicLink() || (await fsp.readdir(this.location)).length) {
        throw Error('O destino de montagem deve ser uma pasta local vazia. ' + fallback);
      }
    }
    this.secret = crypto.randomBytes(32).toString('hex');
    this.rcPort = await this.os.freePort();
    const args = ['mount', 'teledisk:', win ? letter + ':' : this.location,
      '--rc', '--rc-addr=127.0.0.1:' + this.rcPort, '--rc-user=td',
      '--vfs-cache-mode=off','--streaming-upload-cutoff=0','--buffer-size=2M',
      '--vfs-read-ahead=0','--dir-cache-time=4s','--poll-interval=0',
      '--timeout=2h','--transfers=2','--config=','--log-level=ERROR'];
    if (win || this.os.platform === 'darwin') args.push('--volname=TeleDisk');
    const p = this.proc = this.os.spawn(bin, args, {
      env: childEnv(token, this.secret, port), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']
    });
    let missingDriver = false;
    p.stderr?.on('data', buf => {
      // Never forward stderr to the UI or persistent logs. It may contain
      // sensitive paths, credentials or a command line.
      if (/winfsp|fuse|fusermount/i.test(String(buf))) missingDriver = true;
    });
    const done = () => {
      if (this.proc !== p || this._aborting === p) return;
      const notify = !this.starting && !this.stopping;
      this._reset();
      if (notify) this.onUnexpectedExit?.();
    };
    p.once('error', () => { if (!p.pid) done(); });
    p.once('exit', done);
    const until = Date.now() + 30000;
    for (let i = 0; i < 60 && Date.now() < until; i++) {
      await this.os.sleep(500);
      if (this.proc !== p) {
        const driver = win ? 'WinFsp' : this.os.platform === 'darwin' ? 'macFUSE' : 'FUSE';
        throw Error((missingDriver ? driver + ' indisponível. ' : 'O rclone não conseguiu montar a unidade. ') + fallback);
      }
      try {
        const pid = await this.rc('core/pid');
        if (pid.pid !== p.pid) continue;
        const stats = await this.rc('vfs/stats');
        if(!stats || (!stats.diskCache && !(typeof stats.fs==='string' && stats.metadataCache)))continue;
        this.mode = 'rclone';
        if (win) {
          await deadline(fsp.access(this.location), 1800, 'Unidade indisponível.');
        } else {
          const after = await deadline(fsp.stat(this.location), 1800, 'Unidade indisponível.');
          if (after.dev === before.dev && after.ino === before.ino) continue;
        }
        if (this.proc !== p) continue;
        return;
      } catch { /* The RC endpoint and the mounted volume start asynchronously. */ }
    }
    throw Error('A montagem não respondeu a tempo. ' + fallback);
  }

  unmount() {
    if (this.stopping) return this.stopping;
    if (this.starting) return Promise.reject(Error('Aguarda a montagem.'));
    this.stopping = this._unmount().finally(() => { this.stopping = null; });
    return this.stopping;
  }

  async _unmount() {
    if (this.server?.active?.size) throw Error('Aguarda o fim das transferências.');
    if (this.mode === 'netuse') {
      const name = this.letter + ':';
      const mapping = await this._net(['use', name]);
      if (mapping.ok) {
        if (!this.nativePath || !mapping.text.includes(this.nativePath)) {
          throw Error('A letra aponta para outra unidade. A ligação foi preservada.');
        }
        if (!(await this._net(['use', name, '/delete', '/y'])).ok) throw Error('Fecha os ficheiros abertos.');
      } else if (await this.os.driveExists(this.letter)) {
        throw Error('Não foi possível confirmar a identificação da unidade.');
      }
    }
    if (this.proc) {
      const p = this.proc;
      let idle = 0;
      for (let i = 0; i < 60; i++) {
        const stats=await this.rc('vfs/stats');
        const direct=stats && !('diskCache' in stats) && typeof stats.fs==='string' && stats.metadataCache;
        const d=direct?{uploadsQueued:0,uploadsInProgress:0}:stats?.diskCache;
        if (!d || d.erroredFiles || d.outOfSpace) throw Error('Verifica os envios e o espaço em disco.');
        if (![d.uploadsQueued, d.uploadsInProgress].every(n => Number.isSafeInteger(n) && n >= 0)) {
          throw Error('Não foi possível confirmar o estado dos envios.');
        }
        if (this.proc !== p) throw Error('A unidade desligou-se durante a verificação.');
        let pending=d.uploadsQueued+d.uploadsInProgress+(this.server?.active?.size||0);
        if(direct){
          const stats=await this.rc('core/stats');
          if(!stats||stats.transferring!=null&&!Array.isArray(stats.transferring))throw Error('Aguarda as transferências.');
          pending+=stats.transferring?.length||0;
        }
        idle = pending ? 0 : idle + 1;
        // A second check avoids missing a write that has just entered write-back.
        if (idle >= 2) break;
        if (i === 59) throw Error('Ainda há transferências pendentes. Tenta novamente.');
        if (pending && !i) this.log('A aguardar envios pendentes…');
        await this.os.sleep(pending ? 1000 : 1100);
      }
      if (this.proc !== p || this.server?.active?.size) throw Error('A unidade continua ocupada.');
      await this._stopProcess(p, false);
    }
    this._reset();
  }

  async _stopProcess(p, aborting) {
    // Use the child's own authenticated control channel for a normal shutdown.
    // A direct signal is reserved for failed startup before exposing a volume
    // or a child with no control channel.
    if (aborting || !this.rcPort || !this.secret) {
      if (p.kill(this.os.platform === 'win32' ? undefined : 'SIGINT') === false && p.exitCode === null) {
        throw Error('Não foi possível encerrar o processo da unidade.');
      }
    } else {
      try { await this.rc('core/quit'); }
      catch (err) { if (p.exitCode === null && p.signalCode === null) throw err; }
    }
    if (p.exitCode !== null || p.signalCode !== null) return;
    let done;
    try {
      await deadline(new Promise(resolve => {
        done = resolve;
        p.once('exit', done);
      }), 6000, 'O rclone não confirmou o encerramento. Tenta novamente.');
    } finally {
      p.off('exit', done);
    }
  }
}
module.exports = { Mounter, winfspInstalled, freeLetters, driveExists };
