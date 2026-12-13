'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Api } = require('teleproto');
const bigInt = require('big-integer');
const { TelegramStorage, INDEX_FILE_NAME, infoMidia } = require('../src/telegram');
const { IndexStore } = require('../src/index-store');
const { Previas } = require('../src/previas');
const MiB = 1024 ** 2;
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-api-'));
  t.after(() => {
    assert.equal(path.dirname(dir), path.resolve(os.tmpdir()));
    assert.match(path.basename(dir), /^td-api-[a-zA-Z0-9]+$/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}
const error = errorMessage => Object.assign(Error(errorMessage), { errorMessage });
const id = bigInt(2), accessHash = bigInt(-3);
const main = { id: '2', hash: '-3' };
function full(extras = {}, details = {}) {
  return {
    chats: [{ id: bigInt(9) }, new Api.Channel({ id, accessHash, creator: true, broadcast: true, ...extras })],
    fullChat: { id, about: 'Armazenamento #teledisk-v2', participantsCount: 1, adminsCount: 1, ...details },
  };
}
function storage(mocks = {}) {
  const t = new TelegramStorage({ apiId: 12345, apiHash: 'a'.repeat(32) });
  t.owner = '1_2';
  t.peer = new Api.InputPeerChannel({ channelId: id, accessHash });
  t.client = { invoke: async req => {
      assert.ok(req instanceof Api.channels.GetFullChannel);
      return full();
    }, ...mocks };
  return t;
}
async function read(t, part, start, end, options) {
  const out = [];
  for await (const chunk of t.readRange(part, start, end, options)) out.push(chunk);
  return Buffer.concat(out);
}

test('código inválido permite repetir, código expirado e desafio 2FA apagam o estado', async () => {
  const t = storage({
    sendCode: async () => ({ isCodeViaApp: true, phoneCodeHash: 'hash' }),
    invoke: async req => {
      assert.equal(req.phoneCodeHash, 'hash');
      if (req.phoneCode === '1') throw error('PHONE_CODE_INVALID');
      if (req.phoneCode === '2') throw error('PHONE_CODE_EXPIRED');
      if (req.phoneCode === '3') throw error('SESSION_PASSWORD_NEEDED');
      return new Api.auth.Authorization({});
    },
  });
  assert.deepEqual(await t.sendCode('+1234567890'), { viaApp: true });
  await assert.rejects(t.signIn(' 1 '), /INVALID/);
  await assert.rejects(t.signIn('2'), /EXPIRED/);
  await assert.rejects(t.signIn('3'), /primeiro/);
  await t.sendCode('+1234567890');
  assert.deepEqual(await t.signIn('3'), { needPassword: true });
  await assert.rejects(t.signIn('4'), /primeiro/);
  await t.sendCode('+1234567890');
  assert.deepEqual(await t.signIn('4'), { needPassword: false });
  await assert.rejects(t.signIn('4'), /primeiro/);
});

test('sessão expirada distingue-se de uma interrupção de rede e logout não promete sucesso', async () => {
  const t = storage({ invoke: async () => { throw error('SESSION_REVOKED'); } });
  assert.equal(await t.sessaoValida(), false);
  assert.equal(await t.logout(), true);
  t.client.invoke = async () => { throw error('OFFLINE'); };
  await assert.rejects(t.sessaoValida(), /OFFLINE/);
  assert.equal(await t.logout(), false);
  t.client.invoke = async () => ({});
  assert.equal(await t.logout(), true);
});

function qr(invoke) {
  const t = storage({
    invoke,
    addEventHandler: cb => { t.cb = cb; },
    removeEventHandler: cb => { assert.equal(t.cb, cb); t.cb = null; },
  });
  return t;
}
const token = () => new Api.auth.LoginToken({ token: Buffer.from([251, 255]), expires: Math.floor(Date.now() / 1000) + 20 });
test('QR processa leitura durante a apresentação e cancela o temporizador', { timeout: 2000 }, async () => {
  let n = 0;
  const t = qr(async () => ++n === 1 ? token() : new Api.auth.LoginTokenSuccess({}));
  const cancel = {};
  assert.deepEqual(await t.qrLogin(async url => {
    assert.equal(url, 'tg://login?token=-_8');
    t.cb(new Api.UpdateLoginToken());
  }, cancel), { needPassword: false });
  assert.equal(t.cb, null);
  assert.equal(cancel.wake, null);
});
test('QR com migração de DC e palavra-passe adicional', async () => {
  let switched = false;
  const t = qr(async req => {
    if (req instanceof Api.auth.ExportLoginToken) return new Api.auth.LoginTokenMigrateTo({ dcId: 3, token: Buffer.from('x') });
    assert.ok(req instanceof Api.auth.ImportLoginToken);
    assert.equal(switched, true);
    throw error('SESSION_PASSWORD_NEEDED');
  });
  t.client._switchDC = async dc => { assert.equal(dc, 3); switched = true; };
  assert.deepEqual(await t.qrLogin(() => assert.fail()), { needPassword: true });
  assert.equal(t.cb, null);
});
test('QR cancelado, erro de apresentação e desconexão libertam o evento', { timeout: 2000 }, async () => {
  const t = qr(async () => token());
  const cancel = {};
  await assert.rejects(t.qrLogin(async () => { cancel.cancelled = true; }, cancel), { cancelled: true });
  assert.equal(t.cb, null);
  await assert.rejects(t.qrLogin(async () => { throw Error('QR indisponível'); }), /indisponível/);
  assert.equal(t.cb, null);
  await assert.rejects(t.qrLogin(() => { setImmediate(() => t.disconnect()); }), { cancelled:true });
  assert.equal(t.cb, null);
});

test('só aceita o canal próprio, privado, exclusivo e identificado', async () => {
  const t = storage();
  assert.equal((await t.ensureChannel(main)).created, false);
  for (const [entity, details] of [
    [{ creator:false }], [{ broadcast:false }], [{ left:true }], [{ username:'publico' }],
    [{ usernames:[{ active:true }] }], [{ id:bigInt(6) }], [{}, { id:bigInt(4) }],
    [{}, { participantsCount:2 }], [{}, { adminsCount:2 }], [{}, { linkedChatId:bigInt(7) }],
    [{}, { about:'#teledisk-v20' }], [{}, { about:'' }],
  ]) {
    t.client.invoke = async () => full(entity, details);
    await assert.rejects(t.ensureChannel(main), /TeleDisk/);
    assert.equal(t.peer, null);
  }
});
test('descoberta ignora canal homónimo sem marca e cria apenas se necessário', async () => {
  let created = 0;
  const channel = new Api.Channel({ id, accessHash, title:'TeleDisk', creator:true, broadcast:true });
  const t = storage({
    async *iterDialogs() { yield { entity: channel }; },
    invoke: async req => {
      if (req instanceof Api.channels.GetFullChannel) return full({}, { about:'pessoal' });
      assert.ok(req instanceof Api.channels.CreateChannel);
      created++;
      return { chats:[channel] };
    },
  });
  assert.equal((await t.ensureChannel()).created, true);
  t.client.invoke = async () => full();
  assert.equal((await t.ensureChannel()).created, false);
  assert.equal(created, 1);
});
test('primeiro acesso procura além de 2000 diálogos e recusa canais marcados ambíguos sem criar outro',async()=>{
  let duplicate=false;
  const channel=n=>({entity:new Api.Channel({id:bigInt(n),accessHash,title:'TeleDisk',creator:true,broadcast:true})});
  const tg=storage({
    async *iterDialogs({limit=Infinity}){
      for(let i=0;i<Math.min(2001,limit);i++)yield {entity:null};
      if(limit>2001){yield channel(2);yield channel(2);if(duplicate)yield channel(3)}
    },
    async invoke(req){
      assert.ok(req instanceof Api.channels.GetFullChannel);
      const cid=req.channel.channelId;return full({id:cid},{id:cid});
    }
  });
  assert.equal((await tg.ensureChannel()).id,'2');
  duplicate=true;
  await assert.rejects(tg.ensureChannel(),{code:'ECHANNEL'});
  assert.equal(tg.peer,null);
});
test('canais de pasta exigem a marca própria antes de receber dados ou mudar de nome', async () => {
  const t = storage();
  const folder = { type:'channel', ...main };
  await assert.rejects(t.validarCanalPasta({ type:'self' }));
  await assert.rejects(t.renomearCanal(folder, 'nova'), /TeleDisk/);
  t.client.invoke = async () => full({}, { about:'Pasta #teledisco-pasta' });
  assert.equal(await t.validarCanalPasta(folder), true);
});
test('confirma participantes em falta e bloqueia o canal com expiração automática ou sem acesso', async () => {
  let count = 1;
  const tg = storage({ invoke:async req => {
    if (req instanceof Api.channels.GetFullChannel) return full({}, { participantsCount:undefined });
    assert.ok(req instanceof Api.channels.GetParticipants);
    assert.equal(req.limit, 2);
    return { count };
  } });
  assert.equal((await tg.ensureChannel(main)).id, '2');
  count = 2;
  await assert.rejects(tg.ensureChannel(main), { code:'ECHANNEL' });
  tg.client.invoke = async () => full({}, { ttlPeriod:86400 });
  await assert.rejects(tg.ensureChannel(main), { code:'ECHANNEL' });
  tg.client.invoke = async () => { throw error('CHANNEL_PRIVATE'); };
  await assert.rejects(tg.ensureChannel(main), { code:'ECHANNEL' });
  tg.client.invoke = async () => { throw error('OFFLINE'); };
  await assert.rejects(tg.ensureChannel(main), /OFFLINE/);
});

test('upload Teleproto divide o ficheiro, respeita a fila e valida a confirmação', async t => {
  const dir = temp(t), filename = path.join(dir, 'x.dat'), data = crypto.randomBytes(MiB + 3);
  fs.writeFileSync(filename, data);
  const chunks = [], progress = [], checks = [];
  let published = 0;
  const tg = storage({
    session: { dcId:4 },
    getSender: async dc => ({
      isConnected:() => true, send:async req => {
        assert.equal(dc, 4);
        assert.ok(req instanceof Api.upload.SaveFilePart);
        chunks[req.filePart] = req.bytes;
        return true;
      },
    }),
    sendFile: async (peer, opt) => {
      published++;
      assert.equal(String(peer.channelId), '2');
      assert.equal(opt.parseMode, false);
      assert.ok(opt.file instanceof Api.InputFile);
      assert.equal(opt.attributes[0].fileName, 'x.dat');
      return { id:4, media:{ document:{ size:bigInt(data.length) } } };
    },
  });
  const upload = () => tg.uploadFile(filename, null, 'doc', p => progress.push(p), null, n => checks.push(n));
  assert.deepEqual(await upload(), { msgId:4, size:data.length });
  assert.ok(chunks.length > 1);
  assert.deepEqual(Buffer.concat(chunks), data);
  assert.equal(checks.reduce((a,b) => a+b, 0), data.length);
  assert.ok(Math.abs(progress.at(-1)-1) < 0.00001);
  tg.client.invoke = async () => full({ username:'alterado' });
  await assert.rejects(upload(), /TeleDisk/);
  assert.equal(published, 1);
  tg.client.invoke = async () => full();
  tg.client.sendFile = async () => ({ id:42, media:{ document:{ size:4 } } });
  await assert.rejects(upload(), /confirmou/);
  tg.client.getSender = async () => ({ isConnected:() => true, send:async () => false });
  await assert.rejects(upload(), /bloco/);
});

function remote(data) {
  const pt = { msgId:3, size:data.length };
  const doc = { dcId:1, id, accessHash, fileReference:Buffer.alloc(1), size:bigInt(pt.size) };
  const msg = { id:pt.msgId, media:{ document:doc } };
  const tg = storage({
    getMessages:async () => [msg], getSender:async dc => dc,
    invokeWithSender:async req => {
      assert.ok(req instanceof Api.upload.GetFile);
      const from = Number(req.offset);
      return { bytes:data.subarray(from, from + req.limit) };
    },
  });
  return { tg, pt, msg };
}
test('intervalos entre blocos, leitura ordenada, validação de tamanho e cancelamento', async () => {
  const data = crypto.randomBytes(MiB * 5 + 13);
  const { tg, pt, msg } = remote(data);
  assert.deepEqual(await read(tg, pt, MiB - 8, pt.size - 4), data.subarray(MiB - 8, pt.size - 3));
  await assert.rejects(read(tg, pt, -1, 9), RangeError);
  await assert.rejects(read(tg, pt, 0, pt.size), RangeError);
  tg.client.invokeWithSender = async () => ({ bytes:Buffer.alloc(1) });
  await assert.rejects(read(tg, pt, 0, 4), { code:'EBADMSG' });
  msg.media.document.size = bigInt(50);
  await assert.rejects(read(tg, pt, 0, 4), { code:'EBADMSG' });
  msg.media.document.size = bigInt(pt.size);
  tg.client.invokeWithSender = () => new Promise(() => {});
  const controller = new AbortController();
  const task = read(tg, pt, 0, 4, { signal:controller.signal });
  setImmediate(() => controller.abort());
  await assert.rejects(task, { code:'ECANCELED' });
});
test('renova a referência, segue a migração e comunica tempo de espera sem repetir', async () => {
  const { tg, pt, msg } = remote(Buffer.from('abc'));
  let fetches = 0, calls = 0;
  tg.client.getMessages = async () => { fetches++; return [msg]; };
  tg.client.invokeWithSender = async (_, dc) => {
    if (++calls === 1) throw error('FILE_REFERENCE_EXPIRED');
    if (calls === 2) throw error('FILE_MIGRATE_4');
    assert.equal(dc, 4);
    return { bytes:Buffer.from('abc') };
  };
  assert.equal((await read(tg, pt, 1, 2)).toString(), 'bc');
  assert.equal(fetches, 2);
  tg.client.invokeWithSender = async () => { throw Object.assign(error('FLOOD_WAIT_900'), { seconds:900 }); };
  await assert.rejects(read(tg, pt, 0, 1), /FLOOD_WAIT/);
  tg.client.getMessages = async () => [{ ...msg, id:4 }];
  await assert.rejects(read(tg, pt, 0, 1, { fresh:true }), { code:'ENOENT' });
});

test('cache revalida os bytes no disco, serializa gravações e preserva ficheiros alheios', async t => {
  const dir = temp(t);
  const other = path.join(dir, 'outro.tmp');
  fs.writeFileSync(other, 'manter');
  const c = new Previas(dir, 8);
  await Promise.all(Array.from({ length:10 }, () => c.gravar('a', 0, Buffer.from('1234'))));
  assert.deepEqual(c.info(), { arquivos:1, bytes:4, limite:8 });
  const file = path.join(dir, fs.readdirSync(dir).find(name => name.endsWith('.bin')));
  fs.writeFileSync(file, '5678');
  assert.equal(await c.ler('a', 0), null);
  assert.equal(c.info().bytes, 0);
  await c.gravar('b', 0, Buffer.from('123456'));
  await c.gravar('c', 0, Buffer.from('7890'));
  assert.ok(c.info().bytes <= 8);
  const restored = new Previas(dir, 3);
  await restored.pronto;
  assert.equal(restored.info().bytes, 0);
  await Promise.all([restored.gravar('d', 0, Buffer.from('12')), restored.limpar()]);
  assert.deepEqual(fs.readdirSync(dir), ['outro.tmp']);
});
test('a verificação remota ignora prévias e a limpeza impede repovoamento tardio', async t => {
  const data = Buffer.from('antigo');
  const { tg, pt } = remote(data);
  tg.previas = new Previas(temp(t));
  assert.deepEqual(await read(tg, pt, 0, 5), data);
  const key = tg._chavePrev(pt);
  assert.deepEqual(await tg.previas.ler(key, 0), data);
  tg.client.invokeWithSender = async () => ({ bytes:Buffer.from('novo!!') });
  assert.deepEqual(await read(tg, pt, 0, 5), data);
  assert.equal((await read(tg, pt, 0, 5, { fresh:true })).toString(), 'novo!!');
  tg.owner = '8_2';
  assert.notEqual(tg._chavePrev(pt), key);
  let sent, resolve;
  const pending = new Promise(r => { sent = r; });
  tg.client.invokeWithSender = () => new Promise(r => { resolve = r; sent(); });
  const reading = read(tg, pt, 0, 5);
  await pending;
  await tg.limparPrevias();
  resolve({ bytes:data });
  assert.deepEqual(await reading, data);
  assert.equal(await tg.previas.ler(tg._chavePrev(pt), 0), null);
  assert.equal(tg.previas.info().bytes, 0);
});
test('índice só é publicado com o dono correto e os temporários são sempre retirados', async t => {
  const dir = temp(t), tg = storage(), data = { ...new IndexStore().toJSON(), owner:tg.owner };
  tg.uploadFile = async (p, name, caption) => {
    assert(Buffer.isBuffer(p));const raw=p;
    assert.deepEqual(JSON.parse(raw.toString()), data);
    assert.equal(name, INDEX_FILE_NAME);
    assert.equal(caption, '#teledisk-v2 1_2 ' + crypto.createHash('sha256').update(raw).digest('hex'));
    return { msgId:4 };
  };
  assert.equal(await tg.backupIndex(data, dir), 4);
  assert.deepEqual(fs.readdirSync(dir), []);
  await assert.rejects(tg.backupIndex({ ...data, owner:'2_2' }, dir), /outra conta/);
  tg.uploadFile = async () => { throw Error('OFFLINE'); };
  await assert.rejects(tg.backupIndex(data, dir), /OFFLINE/);
  assert.deepEqual(fs.readdirSync(dir), []);
});
test('índice remoto valida dono, assinatura de conteúdo, tamanho e ordem antes de substituir a base', async () => {
  const tg = storage();
  const data = { ...new IndexStore().toJSON(), owner:tg.owner };
  let raw, m;
  const set = d => {
    raw = Buffer.from(JSON.stringify(d));
    m = { id:7, message:'#teledisk-v2 1_2 ' + crypto.createHash('sha256').update(raw).digest('hex'),
      media:{ document:{ size:bigInt(raw.length), attributes:[{ fileName:INDEX_FILE_NAME }] } } };
  };
  set(data);
  let downloaded = 0;
  tg.client.getMessages = async (_, opt) => opt.search ? [m] : [{ message:'#teledisk-v2 1_2 conteúdo normal' }];
  tg.client.downloadMedia = async () => { downloaded++; return raw; };
  assert.deepEqual(await tg.findLatestIndex(), { msgId:7, data });
  assert.deepEqual(await tg.findLatestIndex(7), { igual:true, msgId:7 });
  await assert.rejects(tg.findLatestIndex(8), /mais antigo/);
  m.media.document.size = bigInt(128 * MiB + 1);
  await assert.rejects(tg.findLatestIndex(), /Tamanho/);
  assert.equal(downloaded, 1);
  set(data);
  raw[4] ^= 1;
  await assert.rejects(tg.findLatestIndex(), /danificado/);
  m.editDate = 123;
  await assert.rejects(tg.findLatestIndex(7), /danificado/);
  set({ ...data, owner:'2_4' });
  await assert.rejects(tg.findLatestIndex(), /outra conta/);
  set({ ...data, version:999 });
  await assert.rejects(tg.findLatestIndex(), /inválido/);
  tg.client.getMessages = async () => [];
  await assert.rejects(tg.findLatestIndex(7), /indisponível/);
});
test('media exclui stickers, voz e vídeos redondos e escolhe o maior tamanho da fotografia', () => {
  for (const attr of [new Api.DocumentAttributeSticker({}), new Api.DocumentAttributeAudio({ voice:true }), new Api.DocumentAttributeVideo({ roundMessage:true })]) {
    assert.equal(infoMidia({ media:{ document:{ attributes:[attr] } } }), null);
  }
  const info = infoMidia({ id:123, media:{ photo:{ sizes:[{ type:'x', size:10 }, { type:'y', sizes:[4, 50, 60] }] } } });
  assert.equal(info.thumb, 'y');
  assert.equal(info.size, 60);
  assert.match(info.name, /_123\.jpg$/);
});

test('retoma exige documento correspondente, sem edições e com tamanho de transmissão correto',async()=>{
 const doc=(id,size)=>({id,media:{document:{size:bigInt(size)}}});
 const t=storage({getMessages:async()=>[doc(4,17),doc(1,19),{...doc(2,17),editDate:100},{id:3,media:{photo:{}}}]});
 assert.deepEqual(await t.mensagensExistem(null,[1,2,3,4,5],[17,17,17,17,17]),[false,false,false,true,false]);
 t.client.getMessages=async()=>[{...doc(6,17),editDate:100}];
 await assert.rejects(read(t,{msgId:6,size:17},1,2),{code:'EBADMSG'})
});
