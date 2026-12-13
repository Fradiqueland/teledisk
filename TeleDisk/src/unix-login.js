'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const owner = 'X-TeleDisk-Managed=true';

function desktopEntry(executable) {
  if (!path.posix.isAbsolute(executable) || /[\x00-\x1f\x7f]/.test(executable)) throw Error('TD_START_FAILED');
  // Desktop Entry strings are unescaped once before Exec argument parsing.
  const arg = executable.replace(/["$\x60\\]/g, c => '\\' + c)
    .replace(/\\/g, '\\\\').replace(/%/g, '%%');
  return ['[Desktop Entry]', 'Type=Application', 'Name=TeleDisk', owner,
    'Exec="' + arg + '" --hidden', 'Terminal=false', 'Hidden=false', ''].join('\n');
}

function xdgLogin(executable, configHome) {
  const dir = path.join(configHome, 'autostart');
  const file = path.join(dir, 'net.antoniofradique.teledisk.desktop');
  function read() {
    let stat;
    try { stat = fs.lstatSync(file); }
    catch (err) {
      if (err.code === 'ENOENT') return {registered:false, enabled:false};
      throw err;
    }
    if (!stat.isFile() || stat.size > 65536) throw Error('TD_START_FAILED');
    const text = fs.readFileSync(file,'utf8');
    if (!text.split(/\r?\n/).includes(owner)) throw Error('TD_START_FAILED');
    const disabled = /^(?:Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im.test(text);
    const expected = desktopEntry(executable).split('\n').find(line=>line.startsWith('Exec='));
    return {registered:true, enabled:!disabled && text.split(/\r?\n/).includes(expected), disabled};
  }
  function set(on) {
    const current = read();
    if (!on) {
      if (current.registered) fs.unlinkSync(file);
      return;
    }
    if (current.enabled) return;
    const text = desktopEntry(executable);
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp,text,{encoding:'utf8',flag:'wx',mode:0o600,flush:true});
      if (current.registered) { read(); fs.renameSync(tmp,file); }
      else {
        try { fs.linkSync(tmp,file); }
        catch (err) {
          // Some XDG homes (including network mounts) do not support hard links.
          // Never replace an entry created by someone else after read().
          if (!['EPERM','ENOTSUP','EOPNOTSUPP','ENOSYS','EXDEV'].includes(err.code)) throw err;
          fs.copyFileSync(tmp,file,fs.constants.COPYFILE_EXCL);
        }
      }
    } finally { try { fs.unlinkSync(tmp); } catch {} }
  }
  return {read,set};
}

function macLogin(app) {
  return {
    read() {
      const result = app.getLoginItemSettings();
      const pending = result.status === 'requires-approval';
      const enabled = result.openAtLogin === true && (!result.status || result.status === 'enabled');
      return {registered: enabled || pending, enabled, pending, atLogin:!!result.wasOpenedAtLogin};
    },
    set(enabled) { app.setLoginItemSettings({openAtLogin:enabled}); }
  };
}

function unixLogin({app,platform,executable,configHome}) {
  const os = platform === 'darwin' ? macLogin(app) : xdgLogin(executable,configHome);
  let warning = '', atLogin = false;
  function read() {
    try {return os.read()} catch {throw Error('TD_START_FAILED')}
  }
  function set(enabled) {
    try {
      os.set(enabled);
      const final = read();
      if (final.pending) throw Error('TD_START_APPROVAL');
      if (final.enabled !== enabled) throw Error('TD_START_FAILED');
      warning = '';
    } catch (e) {
      warning = e.message === 'TD_START_APPROVAL' ? e.message : 'TD_START_FAILED';
      throw Error(warning);
    }
  }
  function init(data) {
    const previous = data.autoStart;
    warning = '';
    try {
      const item = read();
      atLogin = item.atLogin === true;
      if (previous === false) {
        if (item.enabled || item.pending) set(false);
      } else if (item.pending) {
        warning = 'TD_START_APPROVAL';
        data.autoStart = null;
      } else if ((previous == null && !item.registered) ||
                 (previous === true && item.registered && !item.enabled && !item.disabled)) {
        set(true);
        data.autoStart = true;
      } else {
        // An external opt-out takes precedence over a previously enabled setting.
        data.autoStart = item.enabled;
        if (previous === true && !item.enabled && !item.disabled) warning = 'TD_START_FAILED';
      }
    } catch (err) {
      warning = err.message;
      if (warning === 'TD_START_APPROVAL') data.autoStart = null;
      else if (previous === true) data.autoStart = false;
    }
    return data.autoStart !== previous;
  }
  function refresh(data) {
    const previous = data.autoStart;
    try {
      const item = read();
      if (item.pending) { warning = 'TD_START_APPROVAL'; data.autoStart = null; }
      else if (item.enabled || previous === true || warning === 'TD_START_APPROVAL') {
        warning = '';
        data.autoStart = item.enabled;
      }
    } catch { warning = 'TD_START_FAILED'; }
    return previous !== data.autoStart;
  }
  return {init,set,refresh,get warning(){return warning},get atLogin(){return atLogin}};
}
module.exports={unixLogin,desktopEntry,xdgLogin};
