'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {unixLogin} = require('./unix-login');

function unixDriver(platform, exists = fs.existsSync) {
  if (platform === 'darwin') return exists('/Library/Filesystems/macfuse.fs') ||
    exists('/Library/Filesystems/osxfuse.fs');
  return platform === 'linux' && exists('/dev/fuse') &&
    ['/usr/bin','/bin','/usr/local/bin'].some(dir=>['fusermount3','fusermount'].some(bin=>exists(dir+'/'+bin)));
}

// A missing preference in a 1.3.0 profile is different from an explicit opt-out.
function migrateMount(profile, platform, hasDriver) {
  if (['win32','darwin','linux'].includes(platform) && profile.autoMount == null && hasDriver()) {
    profile.autoMount = true;
    return true;
  }
  return false;
}

function loginController({app, platform, portable, executable, test, configHome}) {
  const windows = platform === 'win32';
  if (test || !app.isPackaged || !['win32','linux','darwin'].includes(platform))
    return {init:()=>false, set:()=>{}};
  if (!windows) {
    if (platform === 'linux' && !configHome) {
      const xdg = process.env.XDG_CONFIG_HOME;
      configHome = xdg && path.isAbsolute(xdg) ? xdg : path.join(app.getPath('home'),'.config');
    }
    return unixLogin({app,platform,executable,configHome});
  }
  const query = {path:executable, args:['--hidden']};
  const portableName = 'net.antoniofradique.teledisk.portable';
  const own = 'net.antoniofradique.teledisk';
  function read() {
    const result = app.getLoginItemSettings(query);
    const item = result.launchItems?.find(i => i.scope === 'user' &&
      (i.name === own || i.name === portableName) &&
      i.path.toLowerCase() === executable.toLowerCase());
    return {
      registered: !!item || result.openAtLogin,
      enabled: item ? item.enabled : !!result.openAtLogin && result.executableWillLaunchAtLogin !== false,
      name: item?.name || (portable ? portableName : own)
    };
  }
  function set(enabled) {
    const previous = read();
    if (enabled === previous.enabled && (enabled || !previous.registered)) return;
    app.setLoginItemSettings({...query, name:previous.name, openAtLogin:enabled, enabled});
    if (read().enabled !== enabled) throw Error('O Windows não confirmou a alteração do arranque do TeleDisk.');
  }
  function init(data) {
    const current = read();
    if (data.autoStart == null && !current.registered) {
      set(true);
      data.autoStart = true;
      return true;
    }
    // Never re-enable a startup item disabled in Windows or in TeleDisk.
    if (data.autoStart === false && current.enabled) set(false);
    const enabled = data.autoStart !== false && current.enabled;
    if (data.autoStart === enabled) return false;
    data.autoStart = enabled;
    return true;
  }
  return {init, set};
}
module.exports = {migrateMount, loginController, unixDriver};
