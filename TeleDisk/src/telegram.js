'use strict';
// Ligação ao Telegram por MTProto via Teleproto.
// Login com a conta do usuário, canal privado como "disco", envio/leitura por partes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bigInt = require('big-integer');
const { TelegramClient, Api } = require('teleproto');
const { StringSession } = require('teleproto/sessions');

const { computeCheck } = require('teleproto/Password');
const { Previas } = require('./previas');

const CHANNEL_TITLE = 'TeleDisk';
const CHANNEL_MARK = '#teledisk-v2';
const INDEX_FILE_NAME = 'teledisk-catalog-v2.json';
const CHUNK = 1024 * 1024; // 1 MiB por requisição (máximo do upload.GetFile)
const PARALLEL = 4;
const MAX_INDEX = 128 * CHUNK;
const FOLDER_MARK = '#teledisco-pasta'; // identificador dos canais de pasta já existentes
const sessionExpired = err => /AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED|AUTH_KEY_DUPLICATED/.test(err.errorMessage || '');
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const hasMark = (about, mark) => (about || '').split(/\s+/).includes(mark);
const publicChannel = c => c.username || c.usernames?.some(x => x.active);
const badData = () => Object.assign(Error('O conteúdo remoto está incompleto ou foi alterado.'), { code: 'EBADMSG' });
const cancelled = () => Object.assign(Error('Transferência cancelada.'), { code: 'ECANCELED' });
const channelError = message => Object.assign(Error(message), { code:'ECHANNEL' });

function remember(map, key, value) {
  if (map.size >= 2000) map.delete(map.keys().next().value);
  map.set(key, value);
}

// O Teleproto não permite interromper um pedido MTProto já despachado.
// Abandona a espera e consome a eventual rejeição do pedido em segundo plano.
function waitFor(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(cancelled());
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Onde ficam os recursos (ícones) de um .exe/.dll: lê o cabeçalho PE do 1º trecho. */
function regiaoIconesPE(buf) {
  try {
    if (!buf || buf.length < 64 || buf.readUInt16LE(0) !== 0x5a4d) return null;
    const pe = buf.readUInt32LE(0x3c);
    if (pe + 24 > buf.length || buf.readUInt32LE(pe) !== 0x4550) return null;
    const nSec = buf.readUInt16LE(pe + 6), optTam = buf.readUInt16LE(pe + 20), opt = pe + 24;
    const magic = buf.readUInt16LE(opt);
    const dirs = opt + (magic === 0x20b ? 112 : 96);
    if (dirs + 24 > buf.length) return null;
    const rva = buf.readUInt32LE(dirs + 16), tam = buf.readUInt32LE(dirs + 20);
    if (!rva || !tam) return null;
    for (let i = 0, s = opt + optTam; i < nSec && s + 40 <= buf.length; i++, s += 40) {
      const va = buf.readUInt32LE(s + 12), vtam = Math.max(buf.readUInt32LE(s + 8), buf.readUInt32LE(s + 16));
      if (rva >= va && rva < va + vtam) return { inicio: rva - va + buf.readUInt32LE(s + 20), tam };
    }
  } catch {}
  return null;
}

class TelegramStorage {
  constructor({ apiId, apiHash, session, log, cacheDir }) {
    this.apiId = Number(apiId);
    this.apiHash = String(apiHash);
    this.log = log || (() => {});
    this.client = new TelegramClient(new StringSession(session || ''), this.apiId, this.apiHash, {
      connectionRetries: 10,
      autoReconnect: true,
      deviceModel: 'TeleDisk',
      appVersion: require('../package.json').version,
      systemVersion: require('os').type() + ' ' + require('os').release(),
    });
    this.client.setLogLevel('error');
    this.peer = null; // InputPeerChannel
    this._msgCache = new Map(); // msgId -> {msg, at}
    this._login = null;
    this.previas = cacheDir ? new Previas(cacheDir) : null;
    this._filaPrev = [];
    this._naFila = new Set();
    this._trabalhando = 0;
    this._epoch = 0;
    this._closed = false;
    this._regioes = new Map(); // chave -> Set(offsets) de ícones de .exe
  }

  sessionString() { return this.client.session.save(); }

  async connect() { await this.client.connect(); }

  /** true = logado; false = sessão encerrada pelo Telegram; lança erro se for problema de rede. */
  async sessaoValida() {
    try { await this.client.invoke(new Api.updates.GetState()); return true; }
    catch (e) {
      if (sessionExpired(e)) return false;
      throw e;
    }
  }

  async isAuthorized() {
    try { return await this.client.checkAuthorization(); } catch { return false; }
  }

  async me() {
    const u = await this.client.getMe();
    return { id: String(u.id), name: [u.firstName, u.lastName].filter(Boolean).join(' '), username: u.username || '', phone: u.phone || '' };
  }

  // ---------- Login em etapas (a interface pede telefone, código, senha 2FA) ----------
  async sendCode(phone) {
    this._login = null;
    const r = await this.client.sendCode({ apiId: this.apiId, apiHash: this.apiHash }, phone);
    if (!r.phoneCodeHash) throw Error('O Telegram não enviou um código. Tenta iniciar sessão por QR.');
    this._login = { phone, hash: r.phoneCodeHash };
    return { viaApp: r.isCodeViaApp };
  }

  async signIn(code) {
    if (!this._login) throw new Error('Peça o código primeiro');
    try {
      const r = await this.client.invoke(new Api.auth.SignIn({
        phoneNumber: this._login.phone, phoneCodeHash: this._login.hash, phoneCode: String(code).trim(),
      }));
      this._login = null;
      if (r instanceof Api.auth.AuthorizationSignUpRequired) throw new Error('Esse número não tem conta no Telegram. Crie a conta no app do Telegram primeiro.');
      return { needPassword: false };
    } catch (e) {
      if (['SESSION_PASSWORD_NEEDED', 'PHONE_CODE_EXPIRED', 'PHONE_CODE_HASH_EMPTY'].includes(e.errorMessage)) this._login = null;
      if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') return { needPassword: true };
      throw e;
    }
  }

  /**
   * Login por QR Code (igual ao Telegram Desktop/TeleDrive). Chama onQr(url, expiraEm) a cada token novo.
   * Resolve {needPassword} quando o usuário escaneia; rejeita se cancelado.
   */
  async qrLogin(onQr, cancel = {}) {
    this._login = null;
    const check = () => {
      if (cancel.cancelled || this._closed) throw Object.assign(Error('Login por QR cancelado'), { cancelled: true });
    };
    let scanned = false, wake;
    const handler = update => {
      if (update instanceof Api.UpdateLoginToken) {
        scanned = true;
        wake?.();
      }
    };
    this.client.addEventHandler(handler);
    try {
      for (;;) {
        check();
        scanned = false;
        let r = await this.client.invoke(new Api.auth.ExportLoginToken({
          apiId: this.apiId, apiHash: this.apiHash, exceptIds: [],
        }));
        check();
        if (r instanceof Api.auth.LoginTokenMigrateTo) {
          await this.client._switchDC(r.dcId);
          check();
          r = await this.client.invoke(new Api.auth.ImportLoginToken({ token: r.token }));
          check();
        }
        if (r instanceof Api.auth.LoginTokenSuccess) return { needPassword: false };
        if (!(r instanceof Api.auth.LoginToken) || !r.token?.length || !Number.isFinite(r.expires)) {
          throw Error('Não foi possível gerar o código QR. Tenta novamente.');
        }
        const expires = r.expires * 1000;
        await onQr('tg://login?token=' + Buffer.from(r.token).toString('base64url'), expires);
        check();
        if (scanned) continue;
        await new Promise(resolve => {
          const ms = Math.max(1000, Math.min(expires - Date.now() - 1000, 30000));
          const timer = setTimeout(() => wake(), ms);
          wake = () => { clearTimeout(timer); resolve(); };
          this._wakeQr = cancel.wake = wake;
        });
        this._wakeQr = cancel.wake = wake = null;
      }
    } catch (e) {
      check();
      if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') return { needPassword: true };
      throw e;
    } finally {
      wake?.();
      this._wakeQr = cancel.wake = null;
      this.client.removeEventHandler(handler);
    }
  }

  async checkPassword(password) {
    const pwd = await this.client.invoke(new Api.account.GetPassword());
    const srp = await computeCheck(pwd, password);
    await this.client.invoke(new Api.auth.CheckPassword({ password: srp }));
    return true;
  }

  async logout() {
    this._login = null;
    try {
      await this.client.invoke(new Api.auth.LogOut());
      return true;
    } catch (e) { return sessionExpired(e); }
  }

  // ---------- Canal privado ----------
  async _checkChannel(peer, mark, optional = false) {
    if (!peer?.channelId || peer.accessHash == null) throw channelError('Canal privado indisponível.');
    const channel = new Api.InputChannel({ channelId: peer.channelId, accessHash: peer.accessHash });
    let full;
    try { full = await this.client.invoke(new Api.channels.GetFullChannel({ channel })); }
    catch (e) {
      if (/CHANNEL_PRIVATE|CHANNEL_INVALID|CHANNEL_PUBLIC_GROUP_NA/.test(e.errorMessage || '')) {
        throw channelError('O canal privado já não está acessível. Verifica o canal na tua conta do Telegram.');
      }
      throw e;
    }
    const info = full.fullChat;
    const entity = full.chats?.find(c => String(c.id) === String(peer.channelId));
    if (optional && !hasMark(info?.about, mark)) return false;
    if (!entity?.creator || !entity.broadcast || entity.left || publicChannel(entity) ||
        !hasMark(info?.about, mark) || String(info.id) !== String(peer.channelId) ||
        info.linkedChatId || info.participantsCount > 1 || info.adminsCount > 1 || entity.participantsCount > 1) {
      throw channelError('O canal deixou de ser exclusivo da tua conta ou perdeu a identificação do TeleDisk. Verifica a descrição, os membros e a privacidade no Telegram.');
    }
    if (info.ttlPeriod > 0) throw channelError('Desativa a eliminação automática de mensagens no canal do TeleDisk.');
    if ((info.participantsCount ?? entity.participantsCount) !== 1) {
      const members = await this.client.invoke(new Api.channels.GetParticipants({
        channel, filter:new Api.ChannelParticipantsRecent(), offset:0, limit:2, hash:bigInt.zero,
      }));
      if (members.count !== 1) throw channelError('Não foi possível confirmar que só tu tens acesso ao canal do TeleDisk.');
    }
    return true;
  }

  async validarCanalPasta(ref) {
    if (ref?.type !== 'channel') throw Error('A pasta não está associada a um canal privado.');
    return this._checkChannel(this._peerDe(ref), FOLDER_MARK);
  }

  async _destination(ref) {
    if (ref) await this.validarCanalPasta(ref);
    else await this._checkChannel(this.peer, CHANNEL_MARK);
    if (this._closed) throw cancelled();
    return this._peerDe(ref);
  }

  async ensureChannel(saved) {
    this.peer = null;
    if (saved) {
      if (!/^[1-9]\d{0,18}$/.test(String(saved.id)) || !/^-?\d{1,19}$/.test(String(saved.hash))) {
        throw channelError('Referência do canal privado incompleta.');
      }
      const peer = new Api.InputPeerChannel({ channelId: bigInt(saved.id), accessHash: bigInt(saved.hash) });
      await this._checkChannel(peer, CHANNEL_MARK);
      this.peer = peer;
      return { ...saved, created: false };
    }
    // A first login must also find a long-idle or archived Web channel.
    let match;
    for await (const d of this.client.iterDialogs({})) {
      const e = d.entity;
      if (!(e instanceof Api.Channel) || !e.creator || !e.broadcast || e.title !== CHANNEL_TITLE || e.accessHash == null) continue;
      const peer = new Api.InputPeerChannel({ channelId: e.id, accessHash: e.accessHash });
      if (!await this._checkChannel(peer, CHANNEL_MARK, true)) continue;
      if (match && String(match.channelId) !== String(e.id)) {
        throw channelError('Há vários canais privados do TeleDisk. Confirma o canal correto antes de continuar.');
      }
      match = peer;
    }
    if (match) {
      this.peer = match;
      return { id: String(match.channelId), hash: String(match.accessHash), title: CHANNEL_TITLE, created: false };
    }
    const res = await this.client.invoke(new Api.channels.CreateChannel({
      title: CHANNEL_TITLE,
      about: `Armazenamento da unidade TeleDisk. Não apague as mensagens daqui. ${CHANNEL_MARK}`,
      broadcast: true,
    }));
    const ch = res.chats.find(c => c instanceof Api.Channel && c.creator && c.broadcast && !publicChannel(c));
    if (!ch?.id || ch.accessHash == null) throw Error('O Telegram não confirmou a criação do canal privado.');
    this.peer = new Api.InputPeerChannel({ channelId: ch.id, accessHash: ch.accessHash });
    return { id: String(ch.id), hash: String(ch.accessHash), title: ch.title, created: true };
  }

  // ---------- Envio ----------
  /** Envia um arquivo local como documento. Retorna {msgId, size}. */
  async uploadFile(localPath, displayName, caption, onProgress, ref, gate) {
    const memory=Buffer.isBuffer(localPath);
    const stat = memory?{size:localPath.length,isFile:()=>true}:await fs.promises.stat(localPath);
    const size = stat.size;
    if (!stat.isFile() || size < 1) throw Error('O ficheiro de envio está vazio ou não existe.');
    if (ref && ref.type !== 'channel') throw Error('Destino de envio inválido.');
    const name = displayName || (memory?"file":path.basename(localPath));
    const client = this.client;
    const check = async n => {
      if (this._closed) throw cancelled();
      if (gate) await gate(n);
      if (this._closed) throw cancelled();
    };
    // Use bounded batches and require a positive Telegram acknowledgement for every part.
    const block=512*1024, count=Math.ceil(size/block), large=size>10*1024*1024
    const id=bigInt(crypto.randomBytes(8).readBigInt64LE().toString())
    const handle=memory?null:await fs.promises.open(localPath,'r')
    const md5=large?null:crypto.createHash('md5')
    let done=0
    try {
      onProgress?.(0)
      for(let base=0;base<count;base+=PARALLEL){
        const batch=[]
        for(let i=base;i<Math.min(base+PARALLEL,count);i++){
          await check(0)
          const offset=i*block,n=Math.min(block,size-offset)
          const bytes=memory?localPath.subarray(offset,offset+n):Buffer.alloc(n)
          if(handle) {
            let at=0
            while(at<n) {
              const {bytesRead}=await handle.read(bytes,at,n-at,offset+at)
              if(!bytesRead) throw badData()
              at+=bytesRead
            }
          }
          md5?.update(bytes)
          const fields={fileId:id,filePart:i,bytes}
          batch.push(large?new Api.upload.SaveBigFilePart({...fields,fileTotalParts:count}):new Api.upload.SaveFilePart(fields))
        }
        const results=await Promise.allSettled(batch.map(async req=>{
          await check(req.bytes.length)
          const sender=await client.getSender(client.session.dcId)
          await check(0)
          if (await sender.send(req)!==true) throw Error('O Telegram não confirmou um bloco do ficheiro.')
          await check(0)
          onProgress?.(++done/count)
        }))
        const err=results.find(r=>r.status==='rejected')
        if(err)throw err.reason
      }
    } finally {await handle?.close()}
    const file=large?new Api.InputFileBig({id,parts:count,name}):new Api.InputFile({id,parts:count,name,md5Checksum:md5.digest('hex')})
    await check(0);
    const after = memory?stat:await fs.promises.stat(localPath);
    if (after.size !== size || after.mtimeMs !== stat.mtimeMs) throw badData();
    const peer = await this._destination(ref);
    await check(0);
    const msg = await client.sendFile(peer, {
      file, caption: (caption || '').slice(0, 1000), parseMode: false,
      attributes: [new Api.DocumentAttributeFilename({ fileName: name })],
      forceDocument: true,
    });
    if (!Number.isSafeInteger(msg?.id) || msg.id <= 0 || Number(msg.media?.document?.size) !== size ||
        (msg.peerId?.channelId != null && String(msg.peerId.channelId) !== String(peer.channelId))) {
      throw Error('O Telegram não confirmou o documento enviado.');
    }
    remember(this._msgCache, (ref ? 'channel' + ref.id : 'tdc') + ':' + msg.id, { msg, at: Date.now() });
    return { msgId: msg.id, size };
  }

  async deleteMessages(ids, ref) {
    const list = [...new Set(ids)].filter((x) => Number.isInteger(x));
    if (ref && ref.type !== 'channel') return;
    await this._destination(ref);
    const canal = ref ? new Api.InputChannel({ channelId: bigInt(ref.id), accessHash: bigInt(ref.hash || 0) }) : this.peer;
    const pre = ref ? `channel${ref.id}` : 'tdc';
    for (let i = 0; i < list.length; i += 100) {
      const slice = list.slice(i, i + 100);
      await this.client.invoke(new Api.channels.DeleteMessages({ channel: canal, id: slice }));
      slice.forEach((id) => this._msgCache.delete(pre + ':' + id));
    }
  }

  // ---------- Pastas = canais privados ----------
  async criarCanal(titulo) {
    const res = await this.client.invoke(new Api.channels.CreateChannel({
      title: String(titulo).slice(0, 128),
      about: 'Pasta da unidade TeleDisk. O que você enviar aqui aparece na pasta do computador. #teledisco-pasta',
      broadcast: true,
    }));
    const ch = res.chats.find(c => c instanceof Api.Channel && c.creator && c.broadcast && !publicChannel(c));
    if (!ch?.id || ch.accessHash == null) throw Error('O Telegram não confirmou a criação do canal privado.');
    return { type: 'channel', id: ch.id.toString(), hash: ch.accessHash.toString() };
  }

  async renomearCanal(ref, titulo) {
    await this.validarCanalPasta(ref);
    await this.client.invoke(new Api.channels.EditTitle({ channel: new Api.InputChannel({ channelId: bigInt(ref.id), accessHash: bigInt(ref.hash || 0) }), title: String(titulo).slice(0, 128) }));
  }

  /** Encaminha mensagens (sem reenviar o arquivo). Retorna os novos ids na mesma ordem. */
  async encaminhar(deRef, ids, paraRef) {
    const r = await this.client.forwardMessages(await this._destination(paraRef), { messages: ids, fromPeer: deRef ? this._peerDe(deRef) : this.peer, dropAuthor: true, silent: true });
    return ids.map((_, i) => (r[i] && r[i].id) || null);
  }

  // A receipt is reusable only for the original unedited document, including GCM tags.
  async mensagensExistem(ref, ids, expectedSizes) {
    const msgs = await this.client.getMessages(this._peerDe(ref), { ids });
    const docs = new Map(msgs.filter(m => m?.media?.document && !m.editDate)
      .map(m => [m.id, Number(m.media.document.size)]));
    return ids.map((id,i) => docs.has(id) && docs.get(id)===expectedSizes[i]);
  }

  async canalExiste(ref) {
    try {
      const r = await this.client.invoke(new Api.channels.GetChannels({ id: [new Api.InputChannel({ channelId: bigInt(ref.id), accessHash: bigInt(ref.hash || 0) })] }));
      const c = r.chats && r.chats[0];
      return !!c && !(c instanceof Api.ChannelForbidden) && !c.left;
    } catch (e) {
      const m = e.errorMessage || '';
      if (/CHANNEL_INVALID|CHANNEL_PRIVATE|CHANNEL_PUBLIC_GROUP_NA/.test(m)) return false;
      return true; // erro de rede: na dúvida, não mexe
    }
  }

  /** Canais privados (não grupos) criados por você, menos o canal principal do TeleDisk. */
  async meusCanais() {
    const principal = this.peer && this.peer.channelId ? this.peer.channelId.toString() : null;
    const lista = [];
    for await (const d of this.client.iterDialogs({ limit: 2000 })) {
      const e = d.entity;
      if (!(e instanceof Api.Channel) || !e.broadcast || !e.creator || publicChannel(e) || e.left || e.accessHash == null) continue;
      if (e.id.toString() === principal) continue;
      lista.push({ id: e.id.toString(), hash: e.accessHash.toString(), title: e.title || 'Canal' });
    }
    return lista;
  }

  /** Todas as mensagens com arquivo de um canal, com id > minId. Gera {msg, info}. */
  async *varrerCanal(ref, minId) {
    for await (const msg of this.client.iterMessages(this._peerDe(ref), { minId: minId || 0, waitTime: 1 })) {
      if (!msg || !msg.media) continue;
      yield { msg, info: infoMidia(msg) };
    }
  }

  // ---------- Leitura ----------
  /** InputPeer de uma conversa (ref salvo no índice) ou o canal do TeleDisk. */
  _peerDe(ref) {
    if (!ref) return this.peer;
    if (ref.type === 'self') return new Api.InputPeerSelf();
    if (ref.type === 'channel') return new Api.InputPeerChannel({ channelId: bigInt(ref.id), accessHash: bigInt(ref.hash || 0) });
    if (ref.type === 'chat') return new Api.InputPeerChat({ chatId: bigInt(ref.id) });
    if (ref.type === 'user') return new Api.InputPeerUser({ userId: bigInt(ref.id), accessHash: bigInt(ref.hash || 0) });
    throw new Error('Conversa desconhecida');
  }

  /** Aceita o número da mensagem (canal do TeleDisk) ou a parte do índice {msgId, chat, thumb}. */
  async _message(part, fresh) {
    const ref = typeof part === 'object' ? part.chat : null;
    const msgId = typeof part === 'object' ? part.msgId : part;
    const ck = (ref ? `${ref.type}${ref.id || ''}` : 'tdc') + ':' + msgId;
    const c = this._msgCache.get(ck);
    if (!fresh && c && Date.now() - c.at < 30 * 60 * 1000) return c.msg;
    const [msg] = await this.client.getMessages(this._peerDe(ref), { ids: [msgId] });
    if (!msg || msg.id !== msgId || !msg.media || !(msg.media.document || msg.media.photo)) {
      throw Object.assign(new Error(`Mensagem ${msgId} não encontrada (foi apagada no Telegram?)`), { code: 'ENOENT' });
    }
    remember(this._msgCache, ck, { msg, at: Date.now() });
    return msg;
  }

  _localizacao(msg, part) {
    if (msg.media.document) {
      const doc = msg.media.document;
      return { dcId: doc.dcId, loc: new Api.InputDocumentFileLocation({ id: doc.id, accessHash: doc.accessHash, fileReference: doc.fileReference, thumbSize: '' }) };
    }
    const ph = msg.media.photo;
    const thumb = (typeof part === 'object' && part.thumb) || maiorFoto(ph).type;
    return { dcId: ph.dcId, loc: new Api.InputPhotoFileLocation({ id: ph.id, accessHash: ph.accessHash, fileReference: ph.fileReference, thumbSize: thumb }) };
  }

  _checkRead(state) {
    if (state.cancelled || state.signal?.aborted || this._closed ||
        (state.background && state.epoch !== this._epoch)) throw cancelled();
  }

  async _getChunk(part, offset, state) {
    for (let attempt = 0; attempt < 5; attempt++) {
      this._checkRead(state);
      const pending = state.message ??= this._message(part, state.fresh);
      try {
        const msg = await pending;
        this._checkRead(state);
        if (msg.editDate && (!part.chat || part.dono)) throw badData();
        if (part.size != null && msg.media.document && Number(msg.media.document.size) !== part.size) throw badData();
        const { dcId, loc } = this._localizacao(msg, part);
        const sender = await this.client.getSender(state.dcId || dcId);
        this._checkRead(state);
        const r = await this.client.invokeWithSender(new Api.upload.GetFile({
          location: loc, offset: bigInt(offset), limit: CHUNK, precise: false, cdnSupported: false,
        }), sender);
        if (!r?.bytes) throw badData();
        return Buffer.from(r.bytes);
      } catch (e) {
        this._checkRead(state);
        const m = e.errorMessage || '';
        if (attempt === 4 || e.seconds || ['ENOENT', 'EBADMSG', 'ECANCELED'].includes(e.code) ||
            sessionExpired(e) || /CHANNEL_PRIVATE|FLOOD_WAIT|LOCATION_INVALID/.test(m)) throw e;
        if (state.message === pending && (m.startsWith('FILE_REFERENCE') || m === 'FILEREF_UPGRADE_NEEDED')) {
          state.message = null;
          state.fresh = true;
          continue;
        }
        const nextDc = e.newDc || Number(/^FILE_MIGRATE_(\d+)$/.exec(m)?.[1]);
        if (nextDc) { state.dcId = nextDc; continue; }
        if (state.message === pending) state.message = null;
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
  }

  // ---------- Cache de carregamento (prévias) ----------
  _chavePrev(part) {
    const ref = typeof part === 'object' ? part.chat : null;
    const id = typeof part === 'object' ? part.msgId : part;
    const scope = this.owner || this.peer?.channelId || '';
    return [scope, ref?.type || 'tdc', ref?.id || '', id, part.thumb || '', part.size || ''].join(':');
  }

  /** O 1º trecho de todo arquivo e o último (se o tamanho é conhecido) são elegíveis para a cache em memória. */
  _cacheavel(part, offset) {
    if (!this.previas) return false;
    if (offset === 0) return true;
    const size = typeof part === 'object' ? part.size : 0;
    if (size && offset === Math.floor((size - 1) / CHUNK) * CHUNK) return true;
    const r = this._regioes.get(this._chavePrev(part));
    return !!r && r.has(offset);
  }

  /** Trechos com os ícones de um .exe (até 6 MB), a partir do 1º trecho. */
  _anotarRegiao(part, buf0) {
    const r = regiaoIconesPE(buf0);
    if (!r) return [];
    const size = typeof part === 'object' ? part.size : 0;
    const offs = [];
    for (let o = Math.floor(r.inicio / CHUNK) * CHUNK; o < r.inicio + r.tam && offs.length < 6; o += CHUNK) {
      if (o > 0 && (!size || o < size)) offs.push(o);
    }
    if (offs.length) remember(this._regioes, this._chavePrev(part), new Set(offs));
    return offs;
  }

  async _trecho(part, offset, state) {
    this._checkRead(state);
    const key = this._chavePrev(part);
    const valid = buf => buf?.length && buf.length <= CHUNK &&
      (part.size == null || buf.length === Math.min(CHUNK, part.size - offset));
    if (this.previas && !state.fresh) {
      const b = await this.previas.ler(key, offset);
      this._checkRead(state);
      if (valid(b)) {
        if (offset === 0 && state.epoch === this._epoch) this._anotarRegiao(part, b);
        return b;
      }
    }
    const buf = await this._getChunk(part, offset, state);
    this._checkRead(state);
    if (!valid(buf)) throw badData();
    if (!state.fresh && state.epoch === this._epoch && this.previas) {
      if (offset === 0) this._anotarRegiao(part, buf);
      if (this._cacheavel(part, offset)) this.previas.gravar(key, offset, buf).catch(() => {});
    }
    return buf;
  }

  _stopPreviews() {
    this._epoch++;
    this._filaPrev.length = 0;
    this._naFila.clear();
    this._regioes.clear();
    this._msgCache.clear();
  }

  async limparPrevias() {
    this._stopPreviews();
    await this.previas?.limpar();
  }

  /**
   * Ao abrir uma pasta: busca de uma vez os dados das mensagens e baixa em segundo plano o começo
   * dos arquivos que o sistema lê para miniaturas/propriedades (fotos, vídeos, músicas, PDF, Office, .exe).
   */
  preaquecer(arquivos) {
    if (this._closed || !this.previas) return;
    const RE = /\.(jpe?g|png|gif|webp|bmp|heic|tiff?|mp4|mkv|mov|avi|wmv|webm|m4v|3gp|mp3|m4a|flac|wav|ogg|opus|pdf|docx?|xlsx?|pptx?|exe|dll|epub|psd|zip|apk)$/i;
    const FIM = /\.(mp4|mov|m4v|3gp|mkv|webm|avi|pdf|docx|xlsx|pptx|epub|zip|apk)$/i; // índice/sumário no fim do arquivo
    const novos = [];
    for (const f of arquivos.slice(0, 300)) {
      if (!RE.test(f.path) || !f.parts || !f.parts.length) continue;
      const pts = [{ part: f.parts[0], o: 0 }];
      const ult = f.parts[f.parts.length - 1];
      if (FIM.test(f.path) && ult.size > CHUNK) pts.push({ part: ult, o: Math.floor((ult.size - 1) / CHUNK) * CHUNK });
      for (const x of pts) {
        const k = this._chavePrev(x.part) + '@' + x.o;
        if (this._naFila.has(k)) continue;
        this._naFila.add(k);
        novos.push({ ...x, k });
      }
    }
    if (!novos.length) return;
    const joined=novos.concat(this._filaPrev);
    for(const it of joined.slice(600))this._naFila.delete(it.k);
    this._filaPrev = joined.slice(0,600); // pasta aberta agora tem prioridade
    this._aquecerMensagens(novos.map((x) => x.part)).catch(() => {}).finally(() => this._rodarFila());
  }

  async _aquecerMensagens(partes, epoch = this._epoch) {
    const grupos = new Map();
    for (const pt of partes) {
      const ref = pt.chat || null;
      const ck = (ref ? `${ref.type}${ref.id || ''}` : 'tdc') + ':' + pt.msgId;
      const c = this._msgCache.get(ck);
      if (c && Date.now() - c.at < 30 * 60 * 1000) continue;
      const g = JSON.stringify(ref);
      if (!grupos.has(g)) grupos.set(g, { ref, ids: new Set() });
      grupos.get(g).ids.add(pt.msgId);
    }
    for (const { ref, ids: unique } of grupos.values()) {
      const ids = [...unique];
      for (let i = 0; i < ids.length; i += 100) {
        if (this._closed || epoch !== this._epoch) return;
        const lote = ids.slice(i, i + 100);
        const msgs = await this.client.getMessages(this._peerDe(ref), { ids: lote });
        if (this._closed || epoch !== this._epoch) return;
        msgs.forEach((m) => {
          if (m && unique.has(m.id) && m.media && (m.media.document || m.media.photo)) remember(this._msgCache, (ref ? `${ref.type}${ref.id || ''}` : 'tdc') + ':' + m.id, { msg: m, at: Date.now() });
        });
      }
    }
  }

  _rodarFila() {
    const epoch = this._epoch;
    while (!this._closed && this._trabalhando < 3 && this._filaPrev.length) {
      const x = this._filaPrev.shift();
      this._trabalhando++;
      (async () => {
        const buf = await this._trecho(x.part, x.o, { epoch, background: true });
        if (epoch !== this._epoch) return;
        if (x.o === 0) { // .exe: já busca também o pedaço onde ficam os ícones
          const extra = this._anotarRegiao(x.part, buf).map((o) => ({ part: x.part, o, k: this._chavePrev(x.part) + '@' + o }))
            .filter((y) => !this._naFila.has(y.k)).slice(0, 600 - this._filaPrev.length);
          extra.forEach((y) => this._naFila.add(y.k));
          this._filaPrev = extra.concat(this._filaPrev);
        }
      })().catch(() => {}).finally(() => { this._trabalhando--; if (epoch === this._epoch) this._naFila.delete(x.k); this._rodarFila(); });
    }
  }

  /** Lê bytes [start, end] (inclusivo) de uma parte. Gerador assíncrono de Buffers, com downloads em paralelo. */
  async *readRange(part, start, end, { fresh = false, signal } = {}) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start ||
        (part.size != null && (!Number.isSafeInteger(part.size) || end >= part.size))) {
      throw new RangeError('Intervalo de leitura inválido.');
    }
    const state = { fresh, signal, epoch: this._epoch };
    let next = Math.floor(start / CHUNK) * CHUNK;
    const pending = [];
    let parallel = 1, read = 0;
    const launch = () => {
      this._checkRead(state);
      while (pending.length < parallel && next <= end) {
        const offset = next;
        next += CHUNK;
        pending.push({ offset, promise: this._trecho(part, offset, state).then(buf => ({ buf }), err => ({ err })) });
      }
    };
    try {
      launch();
      while (pending.length) {
        const { offset, promise } = pending.shift();
        const { buf, err } = await waitFor(promise, signal);
        if (err) throw err;
        this._checkRead(state);
        const from = Math.max(start - offset, 0), until = Math.min(end - offset + 1, CHUNK);
        if (buf.length < until) throw badData();
        if (++read >= 2) parallel = PARALLEL;
        launch();
        yield buf.subarray(from, until);
      }
    } finally { state.cancelled = true; }
  }

  // ---------- Sincronização: conversas e mídia ----------
  /** Mensagens Salvas + canais e grupos da conta (menos o canal do próprio TeleDisco). */
  async listarConversas() {
    const meuCanal = this.peer && this.peer.channelId ? this.peer.channelId.toString() : null;
    const lista = [{ key: 'self', title: 'Mensagens Salvas', kind: 'salvas', ref: { type: 'self' }, criador: true }];
    for await (const d of this.client.iterDialogs({ limit: 2000 })) {
      const e = d.entity;
      if (e instanceof Api.Channel) {
        if (e.left || e.accessHash == null || e.id.toString() === meuCanal) continue;
        lista.push({ key: 'c' + e.id, title: e.title || 'Sem nome', kind: e.megagroup ? 'grupo' : 'canal', ref: { type: 'channel', id: e.id.toString(), hash: e.accessHash.toString() }, criador: !!e.creator, admin: !!e.adminRights, privado: !publicChannel(e) });
      } else if (e instanceof Api.Chat) {
        if (e.deactivated || e.left || e.migratedTo) continue;
        lista.push({ key: 'g' + e.id, title: e.title || 'Sem nome', kind: 'grupo', ref: { type: 'chat', id: e.id.toString() }, criador: !!e.creator, admin: !!e.adminRights, privado: true });
      }
    }
    return lista;
  }

  /** Percorre fotos, vídeos, arquivos e músicas de uma conversa com id > minId. Gera {msg, info}. */
  async *varrerMidia(ref, minId) {
    const peer = ref.type === 'self' ? 'me' : this._peerDe(ref);
    const vistos = new Set();
    const filtros = [new Api.InputMessagesFilterPhotoVideo(), new Api.InputMessagesFilterDocument(), new Api.InputMessagesFilterMusic()];
    for (const filter of filtros) {
      for await (const msg of this.client.iterMessages(peer, { filter, minId: minId || 0, waitTime: 1 })) {
        if (!msg || vistos.has(msg.id)) continue;
        vistos.add(msg.id);
        yield { msg, info: infoMidia(msg) };
      }
    }
  }

  // ---------- Backup do índice dentro do próprio canal ----------
  async backupIndex(json, tmpDir) {
    if (!this.owner || json?.owner !== this.owner) throw Error('Índice de outra conta.');
    require('./index-store').validate(json);
    const content = this.catalogPass?Buffer.from(await require('./vault').crypt(json,this.owner,this.catalogPass,false)):Buffer.from(JSON.stringify(json));
    if (content.length > MAX_INDEX) throw Error('Índice demasiado grande.');
    const caption = [CHANNEL_MARK, this.owner, sha256(content)].join(' ');
    const {msgId}=await this.uploadFile(content,INDEX_FILE_NAME,caption);
    if(!Number.isSafeInteger(msgId)||msgId<=0)throw Error('Envio sem confirmação.');
    return msgId;
  }

  async findLatestIndex(known) {
    if (!this.owner) throw Error('Conta de armazenamento indisponível.');
    const prefix = CHANNEL_MARK + ' ' + this.owner + ' ';
    const matches = m => m?.message?.startsWith(prefix) &&
      m.media?.document?.attributes?.some(a => a.fileName === INDEX_FILE_NAME);
    const recent = await this.client.getMessages(this.peer, { limit: 25 });
    const msgs = recent.some(matches) ? recent :
      await this.client.getMessages(this.peer, { limit: 100, search: INDEX_FILE_NAME });
    const latest = msgs.filter(matches).sort((a, b) => b.id - a.id)[0];
    if (!latest) {
      if (known) throw Error('Cópia remota indisponível. Verifica o canal.');
      return null;
    }
    if (!Number.isSafeInteger(latest.id) || latest.id <= 0 || !/^[\da-f]{64}$/.test(latest.message.slice(prefix.length))) {
      throw Error('Identificação da cópia remota inválida. Cópias anteriores preservadas.');
    }
    if (known && latest.id < known) throw Error('O índice remoto é mais antigo. Aguarda a sincronização.');
    const size = Number(latest.media.document.size);
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_INDEX) throw Error('Tamanho do índice remoto inválido.');
    if (!this.initialCatalog && known === latest.id && !latest.editDate) return { igual: true, msgId: latest.id };
    const bytes = await this.client.downloadMedia(latest, {});
    if (!Buffer.isBuffer(bytes) || bytes.length !== size || prefix + sha256(bytes) !== latest.message) {
      throw Error('Índice remoto danificado. Cópias anteriores preservadas.');
    }
    const vault=require('./vault');
    const locked=vault.sealed(bytes);
    if(locked&&!this.catalogPass)throw Object.assign(Error('Índice cifrado.'),{code:'EVAULT'});
    if(!locked&&this.expectVault)throw Error('O índice remoto perdeu a proteção. Verifica o canal.');
    const data=locked?await vault.crypt(bytes,this.owner,this.catalogPass,true):JSON.parse(bytes.toString('utf8'));
    if(locked)this.expectVault=true;
    this.initialCatalog=false;
    if (data?.owner !== this.owner) throw Error('Índice de outra conta.');
    require('./index-store').validate(data);
    if(known===latest.id&&!latest.editDate)return {igual:true,msgId:latest.id};
    return { msgId: latest.id, data };
  }

  async disconnect() {
    this._login = null;
    this._closed = true;
    this._wakeQr?.();
    this._stopPreviews();
    try {
      if (this.client.destroy) await this.client.destroy();
      else await this.client.disconnect();
    } catch { /* Ligação já encerrada. */ }
  }
}

function maiorFoto(ph) {
  let melhor = { type: 'x', size: 0 };
  for (const sz of ph.sizes || []) {
    if (sz instanceof Api.PhotoStrippedSize || sz instanceof Api.PhotoPathSize || sz instanceof Api.PhotoCachedSize) continue;
    const tam = sz.sizes ? Math.max(...sz.sizes) : sz.size || 0;
    if (sz.type && tam >= melhor.size) melhor = { type: sz.type, size: tam };
  }
  return melhor;
}

const EXT_MIME = { 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/x-matroska': '.mkv', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/x-flac': '.flac', 'audio/flac': '.flac', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf', 'application/zip': '.zip', 'application/vnd.android.package-archive': '.apk' };

function dataNome(msg) {
  const d = new Date((msg.date || 0) * 1000);
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}

/** Nome, tamanho e tipo do arquivo de uma mensagem; null se não for arquivo (figurinha, GIF, voz, vídeo redondo). */
function infoMidia(msg) {
  const m = msg.media;
  if (!m) return null;
  if (m.photo && m.photo.sizes) {
    const f = maiorFoto(m.photo);
    if (!f.size) return null;
    return { name: `foto_${dataNome(msg)}_${msg.id}.jpg`, size: f.size, mime: 'image/jpeg', thumb: f.type };
  }
  const doc = m.document;
  if (!doc || !doc.attributes) return null;
  const at = (cls) => doc.attributes.find((a) => a instanceof cls);
  if (at(Api.DocumentAttributeSticker) || at(Api.DocumentAttributeAnimated)) return null;
  const audio = at(Api.DocumentAttributeAudio);
  if (audio && audio.voice) return null;
  const video = at(Api.DocumentAttributeVideo);
  if (video && video.roundMessage) return null;
  const mime = doc.mimeType || '';
  let name = at(Api.DocumentAttributeFilename)?.fileName;
  if (!name && audio && (audio.performer || audio.title)) name = [audio.performer, audio.title].filter(Boolean).join(' - ') + (EXT_MIME[mime] || '.mp3');
  if (!name) name = `${video ? 'video' : audio ? 'audio' : 'arquivo'}_${dataNome(msg)}_${msg.id}${EXT_MIME[mime] || ''}`;
  return { name, size: Number(doc.size), mime };
}

module.exports = { regiaoIconesPE, infoMidia, TelegramStorage, CHANNEL_TITLE, INDEX_FILE_NAME };
