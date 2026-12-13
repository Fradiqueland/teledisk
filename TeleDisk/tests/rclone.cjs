'use strict';
// Real rclone, local loopback only. No drive, Telegram account or user configuration.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { DriveServer } = require('../src/webdav');
const { IndexStore } = require('../src/index-store');
const { version } = require('../package.json');

const run = promisify(execFile);
const exe = process.env.TD_RCLONE ? path.resolve(process.env.TD_RCLONE) :
  path.resolve(__dirname, '../../Distribuicao', 'TeleDisk-' + version,
    'resources/vendor', process.platform === 'win32' ? 'rclone.exe' : 'rclone');

async function probe() {
  if (!fs.existsSync(exe)) throw Error('Define TD_RCLONE com o caminho do executável rclone ou gera a distribuição ' + version + '.');
  const root = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, 'teledisk-probe-'));
  let index, srv;
  try {
    index = new IndexStore(path.join(dir, 'index.json'));
    const data = [];
    const storage = {
      async uploadFile(file) {
        const bytes = Buffer.from(file);
        data.push(bytes);
        return { msgId: data.length, size: bytes.length };
      },
      async *readRange(part, start, end) {
        yield data[part.msgId - 1].subarray(start, end + 1);
      }
    };
    srv = new DriveServer({ index, storage, tmpDir: dir });
    await srv.listen();
    const env = {};
    for (const [name, value] of Object.entries(process.env)) {
      if (/^(SystemRoot|WINDIR|PATH|LANG|LC_ALL|USER|USERNAME|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(name)) env[name] = value;
    }
    Object.assign(env, {
      TEMP: dir, TMP: dir, TMPDIR: dir,
      RCLONE_CONFIG_TELEDISK_TYPE: 'webdav', RCLONE_CONFIG_TELEDISK_VENDOR: 'rclone',
      RCLONE_CONFIG_TELEDISK_URL: 'http://127.0.0.1:' + srv.port + '/',
      RCLONE_CONFIG_TELEDISK_BEARER_TOKEN: srv.token
    });
    const cmd = async (...args) => (await run(exe, [...args, '--config=', '--cache-dir=' + dir,
      '--retries=1', '--low-level-retries=1', '--contimeout=5s', '--timeout=10s'], {
      cwd: dir, env, windowsHide: true, timeout: 25000, encoding: 'buffer'
    })).stdout;
    const folder = '/Ação & 2026';
    const name = 'Relatório #1 50%.bin';
    const remote = p => 'teledisk:' + p;
    const target = folder + '/' + name;
    const local = path.join(dir, 'data.bin');
    const payload = crypto.randomBytes(65537);
    fs.writeFileSync(local, payload);
    await cmd('mkdir', remote(folder));
    await cmd('copyto', local, remote(target));
    const list = JSON.parse((await cmd('lsjson', remote(folder), '--files-only')).toString('utf8'));
    assert.deepEqual(list.map(i => [i.Name, i.Size]), [[name, payload.length]]);
    assert.deepEqual(await cmd('cat', remote(target)), payload);
    assert.deepEqual(await cmd('cat', remote(target), '--offset=37', '--count=91'), payload.subarray(37, 128));
    assert.equal(index.get(target).sha256, crypto.createHash('sha256').update(payload).digest('hex'));

    // Restart the endpoint with new credentials, keeping the same remote name and index.
    await srv.close();
    srv.token = crypto.randomBytes(24).toString('hex');
    await srv.listen();
    env.RCLONE_CONFIG_TELEDISK_URL = 'http://127.0.0.1:' + srv.port + '/';
    await assert.rejects(cmd('lsf', 'teledisk:'), err => /401|unauthorized/i.test(String(err.stderr)));
    env.RCLONE_CONFIG_TELEDISK_BEARER_TOKEN = srv.token;
    await cmd('copyto', remote(target), 'teledisk:/copia.bin');
    await cmd('moveto', 'teledisk:/copia.bin', 'teledisk:/movido.bin');
    assert(!index.get('/copia.bin'));
    assert.deepEqual(await cmd('cat', 'teledisk:/movido.bin'), payload);
    await cmd('deletefile', remote(target));
    assert(!index.get(target));
    const deleted = Object.values(index.meta.history).find(h => h.path === target && h.kind === 'trash');
    assert(deleted);
    assert.equal(index.commit(() => index.restore(deleted.id)), target);
    assert.deepEqual(await cmd('cat', remote(target)), payload);

    // Zero-byte files can be created and deleted without any Telegram message.
    fs.writeFileSync(local, '');
    await cmd('copyto', local, 'teledisk:/vazio.txt');
    assert.equal(index.get('/vazio.txt').size, 0);
    assert.equal((await cmd('cat', 'teledisk:/vazio.txt')).length, 0);
    await cmd('deletefile', 'teledisk:/vazio.txt');
    await cmd('deletefile', 'teledisk:/movido.bin');
    await cmd('deletefile', remote(target));
    await cmd('rmdir', remote(folder));
    assert.deepEqual(index.stats(), { files: 0, bytes: 0, dirs: 0 });
    assert.equal(srv.active.size, 0);
    assert.equal(srv.writes.size, 0);
    console.log('PASS rclone teledisk: autenticação, nova sessão, pastas, Unicode, leitura parcial, cópia, mudança, recuperação e ficheiro vazio');
  } finally {
    try { await srv?.close(); }
    finally {
      clearTimeout(index?._saveTimer);
      if (path.dirname(dir) === root && /^teledisk-probe-[a-zA-Z0-9]{6}$/.test(path.basename(dir))) {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  }
}
probe().catch(err => { console.error(err.message); process.exitCode = 1; });
