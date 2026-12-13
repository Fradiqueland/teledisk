'use strict';
const Direct=require('./direct');
// Liga tudo: Telegram + índice + servidor local + montagem da unidade.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { IndexStore,validateRef } = require('./index-store');
const { TelegramStorage } = require('./telegram');
const { DriveServer } = require('./webdav');
const { Mounter, winfspInstalled, freeLetters } = require('./mount');
const {syncLocal}=require('./locals');
const QRCode = require('qrcode');
const { importarConversas, mesclarIndices, chaveDoRef } = require('./sync');
const { Pastas } = require('./pastas');
const { Miniaturas } = require('./miniaturas');

function normalizaTelefone(value){
 let n=String(value).trim().replace(/[\s().-]/g,'').replace(/^00/,'+');
 if(/^\d{9}$/.test(n))n='+351'+n;
 if(!/^\+[1-9]\d{7,14}$/.test(n)) throw Error('Usa o indicativo internacional, por exemplo +351.');
 return n;
}
const comTempo=async(p,ms)=>{
 let timer;
 try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Tempo esgotado')),ms)})])}
 finally{clearTimeout(timer)}
};

class Engine {
  /**
   * @param {object} o
   * @param {string} o.dataDir  pasta de dados (índice, cache, temporários)
   * @param {string} o.rclonePath
   * @param {(cfg:object)=>void} o.saveConfig  persiste config (segredos já cifrados pelo main)
   * @param {object} o.config   config atual {apiId, apiHash, session, channel, letter, cacheSizeGB, lastBackupMsgId}
   */
  constructor({ dataDir, rclonePath, config, saveConfig, log, onState }) {
    this.rootDir=this.dataDir=dataDir;
    this.config = config || {};
    this.saveConfig = saveConfig || (() => {});
    this.logLines = [];
    this.log = (...a) => {
      const line = `[${new Date().toLocaleTimeString('pt-PT')}] ` + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
      this.logLines.push(line); if (this.logLines.length > 300) this.logLines.shift();
      if (log) log(line);
      this._emit();
    };
    this.onState = onState || (() => {});
    this.tg = null;
    this.index = new IndexStore(path.join(dataDir, 'indice.json'));
    this.server = null;
    this.mounter = new Mounter({ rclonePath, cacheDir: path.join(dataDir, 'cache'), log: this.log });
    this.mounter.onUnexpectedExit = () => { this.mountError='A unidade foi desmontada inesperadamente.';this.status='conectado';this.miniaturas.parar(); this.log('A unidade foi desmontada inesperadamente.'); this._emit(); };
    this.miniaturas = new Miniaturas({ dir: dataDir, index: this.index, letra: () => (this.mounter.mode === 'rclone' ? this.mounter.letter : null), log: this.log, onChange: () => this._emit() });
    this.user = null;
    // reconectando | desconectado | aguardando-qr | aguardando-codigo | aguardando-senha | conectado | montado
    this.status = this.config.session && this._api() ? 'reconectando' : 'desconectado';
    this._backupTimer = null;
    this._backingUp = false;
    this._attach();
    this.pastas = new Pastas(this);
  }

  async refreshLetters() { this._letters = await freeLetters(this.mounter.letter); this._emit(); return this._letters; }

  _attach(){
    this.index.onChange=()=>{this.dirty=true;this._scheduleBackup();this._emit()};
    this.index.onError=err=>{this.backupError=err.message;this.log(err.message)};
  }
  _emit(){if(!this._emitT)this._emitT=setTimeout(()=>{this._emitT=null;if(!this.closed)this.onState()},180)}

  state() {
    const s = this.index.stats();
    return {
      status: this.status,authError:this.authError||'',revision:this.index.rev,mountError:this.mountError||'',backupError:this.backupError||'',
      semRede: !!this._semRede,
      user: this.user,
      hasApi: !!this._api(),
      phone: this._phone || '',
      qr: this.qr,
      channel: this.config.channel ? { title: this.config.channel.title } : null,
      mounted: this.mounter.letter ? { letter: this.mounter.letter, mode: this.mounter.mode } : null,
      letter: this.config.letter || 'T',
      protectedIndex:!!this.tg?.expectVault,space:this.space,pendingCount:Object.keys(this.config.pendingParts||{}).length,
      freeLetters: this._letters || [],
      winfsp: winfspInstalled(),
      rclone: this.mounter.hasRclone(),
      stats: s,
      activity: this._atividadeVisivel(),
      log: this.logLines.slice(-80),
      dirty:!!this.dirty,locked:!this.server?.password,backupAt:this.config.backupAt,
      history:Object.values(this.index.meta.history||{}).filter(h=>!h.restored).map(({id,kind,time,path})=>({id,kind,time,path})).sort((a,b)=>b.time-a.time),
      locals:this.config.locals||[],localBusy:!!this._localRun,
      sync: this._syncInfo(),
      previas: this.tg && this.tg.previas ? this.tg.previas.info() : null,
      miniaturas: { ...this.miniaturas.info(), ligado: this.config.miniaturas===true&&!this.config.economy },
    };
  }

  /**
   * Transferências mostradas na tela. Leituras pequenas (o Windows montando ícones/miniaturas e o
   * pré-carregador) ficam ocultas: só aparece download de verdade (cópia, abrir arquivo grande).
   */
  _atividadeVisivel() {
    if (!this.server) return [];
    return [...this.server.active.values()].map(({abort,clearCheckpoint,...a})=>a);
  }

  _newClient(session) {
    if(this.tg)Promise.resolve(this.tg.disconnect()).catch(()=>{});
    const k = this._api();
    if (!k) throw new Error('Chave do app não configurada.');
    this.tg = new TelegramStorage({ apiId: k.apiId, apiHash: k.apiHash, session: session === undefined ? this.config.session : session, log: this.log, cacheDir:null });
  }

  /** Chave própria (avançado) tem prioridade; senão usa a embutida no app. */
  _api() {
    if (this.config.apiId && this.config.apiHash) return { apiId: this.config.apiId, apiHash: this.config.apiHash };
    return null;
  }

  // ---------- Login por QR Code ----------
  async startQr() {
    if(this.closed||this._qrCancel||this.user)return;
    if (this.status === 'reconectando') return; // ainda entrando com o login salvo
    const cancel = { cancelled: false };
    this._qrCancel = cancel;
    try {
      this._newClient('');
      const client=this.tg;await client.connect();if(cancel.cancelled||client!==this.tg)return;
      this.status = 'aguardando-qr';
      this._emit();
      const r = await this.tg.qrLogin(async (url, expires) => {
        if (cancel.cancelled) return;
        const dataUrl = await QRCode.toDataURL(url, { margin: 1, width: 320, color: { dark: '#04121a', light: '#ffffff' } });
        if(cancel.cancelled||client!==this.tg||this.closed)return;
        this.qr = { dataUrl, expires };
        this._emit();
      }, cancel);
      if(cancel.cancelled||client!==this.tg)return;
      this.qr = null;
      if (r.needPassword) { this.status = 'aguardando-senha'; this._emit(); return r; }
      await this._afterLogin();
      return r;
    } catch (e) {
      if(cancel.cancelled||this.closed)return { cancelled:true };
      this.qr = null;
      if(!this.server)this.status='desconectado';
      this._emit();
      throw e;
    } finally {
      if (this._qrCancel === cancel) this._qrCancel = null;
    }
  }

  cancelQr(){
    const c=this._qrCancel;
    if(c){c.cancelled=true;c.wake?.()}
    this._qrCancel=null;this.qr=null;
    if(!this.user&&this.status!=='reconectando'){
      const tg=this.tg;
      this.tg=null;this.status='desconectado';this._phone='';
      if(tg)Promise.resolve(tg.disconnect?.()).catch(()=>{});
    }
    this._emit()
  }

  /**
   * Ao abrir o app: entra com o login salvo. Sem internet (PC acabou de ligar), tenta de novo sozinho
   * até conseguir. Só pede login de novo se o Telegram disser que a sessão foi encerrada.
   */
  async resume() {
    if (!this._api() || !this.config.session) { this.log(`Sem login salvo (chave: ${this._api() ? 'ok' : 'falta'}, sessão: ${this.config.session ? 'ok' : 'vazia'}). Mostrando login.`); this.status = 'desconectado'; this._emit(); return false; }
    this.log('Entrando com o login salvo...');
    this.authError='';this.status='reconectando';
    this._emit();
    for (let t = 0; this.status === 'reconectando'; t++) {
      try {
        this._newClient();
        const client=this.tg;
        await comTempo(client.connect(),25000);
        if(this.tg!==client||this.closed||this.status!=='reconectando')return false;
        const r = await comTempo(this.tg.sessaoValida(), 25000);
        if(this.tg!==client||this.closed||this.status!=='reconectando')return false;
        if (r === false) {
          this.log('O Telegram encerrou esta sessão (removida em Dispositivos?). Entre de novo.');
          this.config.session = ''; this.saveConfig(this.config);
          this.status = 'desconectado'; this._emit();
          return false;
        }
        if (this.status !== 'reconectando') return false;
        await this._afterLogin();
        return true;
      } catch (e) {
        if (this.status !== 'reconectando') return false;
        if(['ECHANNEL','EINVAL','EACCES','EPERM','ENOSPC','ECATALOG','EOWNER','EBADMSG'].includes(e.code)||/índice|cópia remota|pasta privada|canal privado|outra conta/i.test(e.message)){
          this.status='desconectado';this._semRede=false;this.authError=e.message;
          this.cancelQr();this.log(e.message);return false;
        }
        const seg = Math.min(5 * (t + 1), 30);
        this._semRede = true;
        this.log(`Sem conexão com o Telegram (${e.errorMessage || e.message}). Tentando de novo em ${seg}s...`);
        this._emit();
        await new Promise(resolve=>{const timer=setTimeout(resolve,seg*1000);this._acordar=()=>{clearTimeout(timer);resolve()}});
      } finally { this._semRede = this.status === 'reconectando' && this._semRede; }
    }
    return false;
  }

  /** "Entrar com outra conta" enquanto reconecta. */
  pararReconexao() {
    if (this.status !== 'reconectando') return;
    this.status = 'desconectado';
    if (this._acordar) this._acordar();
    this._semRede=false;this.cancelQr();
    this._emit();
  }

  async sendCode(phone) {
    phone = normalizaTelefone(phone);
    this.cancelQr();
    this._newClient('');
    const tg=this.tg;await tg.connect();
    if(this.closed||tg!==this.tg)return;
    const r=await tg.sendCode(phone);
    if(this.closed||tg!==this.tg)return;
    this._phone=phone;
    this.status = 'aguardando-codigo';
    this.log('Consulta o código enviado pelo Telegram.');
    this._emit();
    return r;
  }

  async signIn(code) {
    const tg=this.tg,r=await tg.signIn(code);
    if(this.closed||tg!==this.tg)return;
    if (r.needPassword) { this.status = 'aguardando-senha'; this._emit(); return r; }
    await this._afterLogin();
    return r;
  }

  async checkPassword(pw) {
    const tg=this.tg;await tg.checkPassword(pw);
    if(this.closed||tg!==this.tg)return;
    await this._afterLogin();
    return { ok: true };
  }

  async _afterLogin() {
    this.qr = null;
    const client=this.tg,session=client.sessionString();
    const stale=()=>this.closed||client!==this.tg||this._parando;
    // com tempo limite: se o Telegram não responder (ex.: app fechado à força há pouco), tenta de novo
    const user=await comTempo(client.me(),30000);
    if(stale())return;
    if(!/^[1-9]\d{0,18}$/.test(user.id))throw Error('Conta inválida.');
    if(this.config.owner&&this.config.owner!==user.id)throw Error('Este perfil pertence a outra conta. Adiciona um perfil.');
    this.config.owner=user.id;this.config.session=session;
    this.saveConfig(this.config);
    this.log('Ligação estabelecida.');
    const ch = await comTempo(this.tg.ensureChannel(this.config.channel), 60000);
    if(stale())return;
    if(!/^[1-9]\d{0,18}$/.test(ch.id))throw Error('Canal inválido.');
    if (ch.created) this.log('Canal privado criado:', ch.title);
    else this.log('Usando canal:', ch.title || this.config.channel?.title);
    this.config.channel = { id: ch.id, hash: ch.hash, title: ch.title || this.config.channel?.title || 'TeleDisk' };
    this.saveConfig(this.config);
    if(this.closed)return;
    this.dataDir=path.join(this.rootDir,String(user.id),String(ch.id));
    fs.mkdirSync(this.dataDir,{recursive:true,mode:0o700});
    this.tg.owner=user.id+'_'+ch.id;
    this.tg.previas=new Direct.MemoryPreview(this.config.economy?2*1024**2:8*1024**2);
    this.catalogReady=false;this.index=new IndexStore(path.join(this.dataDir,'indice.json'));this._attach();
    this.pastas=new Pastas(this);
    this.mounter.cacheDir=path.join(this.dataDir,'cache');
    this.miniaturas=new Miniaturas({dir:this.dataDir,index:this.index,letra:()=>this.mounter.mode==='rclone'?this.mounter.letter:null,log:this.log,onChange:()=>this._emit()});
    this.tg.initialCatalog=true;
    this.index.codec=this.codec;
    try{await this._loadIndex(ch.created,client)}
    catch(err){
      if(err.code!=='EVAULT'&&err.message!=='key')throw err;
      if(stale())return;
      this.tg.catalogPass='';this.status='catalog';this.authError=err.message==='key'?'Frase secreta incorreta.':'';
      this._emit();return
    }
    if(stale())return;
    this.catalogReady=true;
    await Direct.inspect(this,true).catch(err=>this.log(err.message));
    if(stale())return;
    await this._startServer();
    this.user=user;this._phone='';this._semRede=false;
    this.status = 'conectado';
    this._iniciarTimers();
    this._emit();
    if(Object.values(this.config.pendingParts||{}).some(x=>x.source))Direct.recover(this).catch(err=>this.log(err.message));
    try{this.onLoggedIn?.()}catch(err){this.log(err.message)}
  }

  async _loadIndex(fresh,client=this.tg){
    let has;try{has=this.index.load()}catch(err){err.code='ECATALOG';throw err}
    if(fresh){if(!has)this.index.saveNow();return}
    const remote=await this.tg.findLatestIndex(has?this.config.lastBackupMsgId:null);
    if(client!==this.tg||this.closed||this._parando)return;
    if(remote&&!remote.igual){
      if(has)this._aplicarRemoto(remote);
      else{
        this.index.fromJSON(remote.data);this.index.saveNow();this._gravarBase(remote.data);
        this.config.lastBackupMsgId=remote.msgId;this.saveConfig(this.config)
      }
    }
    if(has&&(this.config.pendingBackup||this.index.rev!==this._lerBase()?.rev)){this.dirty=true;this._scheduleBackup()}
  }

  // ---------- Vários computadores: o índice no canal é mesclado com o local ----------
  _arqBase() { return path.join(this.dataDir, 'indice-base.json'); }
  _lerBase() { try { return JSON.parse(this.codec?this.codec.read(this._arqBase()):fs.readFileSync(this._arqBase(), 'utf8')); } catch { return null; } }
  _gravarBase(json) {
    const f=this._arqBase(),tmp=f+'.'+crypto.randomUUID()+'.tmp';
    try{fs.writeFileSync(tmp,this.codec?this.codec.encode(JSON.stringify(json)):JSON.stringify(json),{flag:'wx',mode:0o600,flush:true});fs.renameSync(tmp,f)}
    finally{try{fs.unlinkSync(tmp)}catch{}}
  }

  /** Junta o índice que outro computador salvou no canal com o deste computador. */
  _aplicarRemoto(remoto) {
    const { json, igualAoRemoto } = mesclarIndices(this._lerBase(), this.index.toJSON(), remoto.data);
    const antes = this.index.stats().files;
    if(json.nodes.some(n=>n.path.includes('(conflito ')))this.log('Foram preservadas versões em conflito.');
    const before=structuredClone(this.index.toJSON());
    try{this.index.fromJSON(json);this.index.saveNow()}catch(err){this.index.fromJSON(before);throw err}
    this._gravarBase(remoto.data);
    this.config.lastBackupMsgId = remoto.msgId;
    this.saveConfig(this.config);
    if (!igualAoRemoto) this.index.changed(); // envia a versão juntada
    const depois = this.index.stats().files;
    this.log(`Mudanças de outro computador aplicadas (${depois - antes >= 0 ? '+' : ''}${depois - antes} arquivos).`);
    this._emit();
  }

  _serial(fn) {
    const r = (this._fila || Promise.resolve()).then(fn, fn);
    this._fila = r.catch(() => {});
    return r;
  }

  /** Procura no canal um índice mais novo salvo por outro computador. */
  buscarMudancas() {
    return this._serial(async () => {
      if (this._parando||!this.tg||!this.tg.peer) return false;
      const remoto = await this.tg.findLatestIndex(this.config.lastBackupMsgId);
      this._ultimaBusca = Date.now();
      if (!remoto || remoto.igual) { this._emit(); return false; }
      this._aplicarRemoto(remoto);
      return true;
    });
  }

  // ---------- Sincronização com as conversas do Telegram ----------
  _syncInfo() {
    const sy = this.index.meta.sync || {};
    const chats = Object.values(sy.chats || {});
    return {
      rodando: !!this._sync, progresso: this._syncProg || null, ultimo: sy.ultimo || null,
      marcadas: chats.filter((c) => c.on).length, auto: this.config.syncAuto !== false, ultimaBusca: this._ultimaBusca || null,
      pastas: this.pastas.lista(),
    };
  }

  async listarConversas() {
    if (!this.tg) throw new Error('Conecte ao Telegram primeiro.');
    const pastaIds = new Set(Object.values(this.index.meta.pastas || {}).map((e) => String(e.ref.id)));
    const lista = (await this.tg.listarConversas()).filter((c) => !(c.ref.type === 'channel' && (pastaIds.has(String(c.ref.id)))));
    const salvas = this.index.meta.sync?.chats;
    for (const c of lista) {
      const s = salvas?.[c.key];
      c.on = s ? !!s.on : false; // 1ª vez: Mensagens Salvas + o que é seu
      c.jaSincronizada = !!(s && s.lastId);
    }
    return lista;
  }

  salvarSync({ conversas, auto }) {
    if(conversas===undefined){if(auto!==undefined){this.config.syncAuto=!!auto;this.saveConfig(this.config);this._emit()}return this._syncInfo()}
    if(!Array.isArray(conversas)||conversas.length>10000)throw Error('Lista de conversas inválida.');
    for(const c of conversas)if(!c||c.key!==chaveDoRef(validateRef(c.ref))||typeof c.title!=='string'||typeof c.on!=='boolean')throw Error('Conversa inválida.');
    this.index.commit(()=>{
    const meta = this.index.meta;
    meta.sync = meta.sync || {};
    meta.sync.chats = meta.sync.chats || {};
    for (const c of conversas || []) {
      const old = meta.sync.chats[c.key];
      if (old && !!old.on === !!c.on && old.title === c.title) continue;
      if (!old && !c.on) continue;
      meta.sync.chats[c.key] = { ...(old || {}), key: c.key, title: c.title, kind: c.kind, ref: c.ref, on: !!c.on, at: Date.now() };
    }
    this.index.changed();
    });
    if (auto !== undefined) { this.config.syncAuto = !!auto; this.saveConfig(this.config); }
    return this._syncInfo();
  }

  /** Traz para a unidade os arquivos novos das conversas marcadas. */
  sincronizar() {
    if (this._sync) return this._sync;
    this._sync = (async () => {
      try {
        await this.buscarMudancas().catch((e) => this.log('Não consegui buscar mudanças:', e.message));
        await this.cicloPastas(true).catch((e) => this.log('Pastas:', e.errorMessage || e.message));
        const chats = Object.values(this.index.meta.sync?.chats || {}).filter((c) => c.on);
        if (!chats.length) { this.index.meta.sync = this.index.meta.sync || {}; this.index.meta.sync.ultimo = Date.now(); this.index.changed(); return 0; }
        this.log(`Sincronizando ${chats.length} conversa(s)...`);
        this._emit();
        const n = await this._serial(()=>importarConversas(this.tg, this.index, chats, {
          log: this.log,
          progresso: (pr) => { this._syncProg = pr; this._emit(); },
          cancelado: () => this._parando,
        }));
        this.index.meta.sync.ultimo = Date.now();
        this.index.changed();
        this.log(`Sincronização concluída: ${n} arquivo(s) novo(s) na unidade (pasta Telegram).`);
        return n;
      } catch (e) {
        this.log('Falha na sincronização:', e.errorMessage || e.message);
        throw e;
      } finally { this._sync = null; this._syncProg = null; this._emit(); }
    })();
    return this._sync;
  }

  _iniciarTimers() {
    this._pararTimers();
    this._parando = false;
    this._tBusca = setInterval(() => { if (!this._sync) this.buscarMudancas().catch((e) => this.log('Busca de mudanças falhou:', e.message)); }, 60 * 1000);
    const auto = () => { if (this.config.syncAuto !== false && this._syncInfo().marcadas) this.sincronizar().catch(() => {}); };
    this._tSync = setInterval(auto, 15 * 60 * 1000);
    this._tSync1 = setTimeout(auto, 20 * 1000);
    const pastas = () => { if (!this._sync) this.cicloPastas(false).catch((e) => this.log('Pastas:', e.errorMessage || e.message)); };
    this._tPastas = setInterval(pastas, 2 * 60 * 1000);
    this._tPastas1 = setTimeout(pastas, 10 * 1000);
    const local=()=>{if(this.config.locals?.some(x=>x.active)&&(!this.config.encrypt||this.server.password))this.runLocal().catch(e=>this.log(e.message))};
    this._localTimer=setInterval(local,5*60*1000);this._firstLocal=setTimeout(local,30000);
  }

  /** Pastas = canais: cria canais de pastas novas, detecta canais novos, traz o que chegou nos canais. */
  cicloPastas(completo) {
    return this._serial(async () => {
      if (!this.tg || !this.tg.peer) return;
      if(!this.config.folderChannels)return;
      await this.pastas.processarPendentes();
      await this.pastas.importar();
      this._emit();
    });
  }

  reativarPasta(chave) {
    const e = this.index.commit(()=>this.pastas.reativar(chave));
    this.log(`Pasta ${e.path} de volta na unidade (canal "${e.title}").`);
    this.cicloPastas(false).catch(() => {});
    return this._syncInfo();
  }

  /** Apaga do Telegram as mensagens que nenhum arquivo usa mais (só nos canais do TeleDisco). */
  async apagarOrfas(partes) { if (this.server && partes && partes.length) await this.server._deleteOrphans(partes); }

  _pararTimers() {
    this._parando = true; clearTimeout(this._firstLocal);clearInterval(this._localTimer);
    clearInterval(this._tBusca); clearInterval(this._tSync); clearTimeout(this._tSync1); clearInterval(this._tPastas); clearTimeout(this._tPastas1);
  }

  async _startServer() {
    if (this.server) return;
    this.token = crypto.randomBytes(24).toString('hex');
    const pa = this.pastas;
    this.server = new DriveServer({
      index: this.index, storage: this.tg, tmpDir: path.join(this.dataDir, 'temp'), token: this.token, log: this.log, onActivity: () => this._emit(),
      ganchos:{
        checkpoint:async(...args)=>{
          if(this.user){const free=await Direct.space(this.dataDir);if(this.space)this.space.free=free}
          return Direct.checkpoint(this,...args)
        },
        canalPara:p=>this.config.folderChannels?pa.canalPara(p):null,
        aoCriarPasta:p=>{if(this.config.folderChannels)pa.aoCriarPasta(p)},
        aoMover:(a,b,c)=>pa.aoMover(a,b,c),
        antesDeApagar:p=>pa.antesDeApagar(p),
        aoListar:files=>{if(this.config.miniaturas===true&&!this.config.economy){const plain=files.filter(f=>!f.parts?.some(p=>p.seal));this.tg.preaquecer(plain)}},
      }
    });
    this.server.control.options=this.config;
    this.server.encrypt=!!this.config.encrypt;
    
  }

  async mount(letter){
    if(this._mounting||this.mounter.stopping||this._parando)throw Error('A unidade está ocupada.');
    this._mounting=true;
    try{this.mountError='';return await this._mount(letter)}
    catch(err){this.mountError=err.message;throw err}
    finally{this._mounting=false;this._emit()}
  }
  async _mount(letter) {
    if (!this.server) throw new Error('Conecte ao Telegram primeiro.');
    if (this.mounter.letter) return this.state();
    if(process.platform!=='win32')letter=undefined;
    if(letter!=null&&(typeof letter!=='string'||!/^[D-Z]$/.test(letter)))throw Error('Letra inválida.');
    if(!this.server.server?.listening)await this.server.listen(0);
    if (letter) { this.config.letter = letter; this.saveConfig(this.config); }
    else if(process.platform==='win32'){
      // automático: usa a letra salva (padrão T) ou a primeira livre a partir do fim
      const livres = await freeLetters();
      const pref = this.config.letter || 'T';
      if (!livres.includes(pref) && livres.length) { this.config.letter = livres.includes('T') ? 'T' : livres[livres.length - 1]; this.saveConfig(this.config); }
    }
    const r = await this.mounter.mount({ letter: this.config.letter || 'T', port: this.server.port, token: this.token, server:this.server,label:'TeleDisk' });
    this.status = 'montado';
    this.log(`Unidade ${r.letter}: montada (${r.mode === 'rclone' ? 'modo direto' : 'modo nativo'}).`);
    this._emit();
    return this.state();
  }

  async unmount() {
    if(this._mounting||this.mounter.starting)throw Error('A unidade está ocupada.');
    if(this.server?.active.size)throw Error('Conclui ou cancela as transferências.');
    this.miniaturas.parar();
    try{await this.mounter.unmount();this.mountError=''}
    catch(err){this.mountError=err.message;this._emit();throw err}
    if(this.server)this.server.nativePath=null;
    if (this.status === 'montado') this.status = 'conectado';
    this.log('Unidade desmontada.');
    this._emit();
  }

  async limparPrevias() {
    if(this.tg?.limparPrevias)await this.tg.limparPrevias();else await this.tg?.previas?.limpar();
    if(this.server?.active.size||this._localRun||this._recover||this._mounting||this.mounter.letter)throw Error('Desmonta a unidade antes de limpar.');
    await Direct.inspect(this,true);
    this.log('Cache de carregamento limpo.');this._emit();
    this._emit();
  }

  /** Liga/desliga o pré-carregamento de ícones e miniaturas. */
  setMiniaturas(ligado) {
    this.config.miniaturas = !!ligado;
    if (!ligado) this.miniaturas.parar();
    this._emit();
  }



  _scheduleBackup(){
    if(this._backupTimer||this._parando)return;
    this._backupTimer=setTimeout(()=>{this._backupTimer=null;this.backupNow().catch(e=>this.log('Cópia pendente',e.message))},30000);
  }
  backupNow(){
    if(this._saving)return this._saving;
    if(!this.tg?.peer)return Promise.reject(Error('Sem ligação.'));
    clearTimeout(this._backupTimer);this._backupTimer=null;
    this._saving=this._serial(async()=>{
      do{
        const remote=await this.tg.findLatestIndex(this.config.lastBackupMsgId);
        if(remote&&!remote.igual)this._aplicarRemoto(remote);
        this.index.saveNow();
        const json=structuredClone({...this.index.toJSON(),owner:this.tg.owner});
        require('./index-store').validate(json);
        const id=await this.tg.backupIndex(json,path.join(this.dataDir,'temp'));
        this._gravarBase(json);this.config.lastBackupMsgId=id;
        if(this.tg.catalogPass)this.tg.expectVault=true;this.config.backupAt=Date.now();delete this.config.pendingBackup;this.saveConfig(this.config);
        this.backupError='';this.dirty=this.index.rev!==json.rev;
        this.log('Índice guardado, revisão '+json.rev);
      }while(this.dirty)
    }).catch(e=>{this.dirty=true;this.backupError=e.message;throw e}).finally(()=>{
      this._saving=null;clearTimeout(this._backupTimer);this._backupTimer=null;
      if(this.dirty)this._scheduleBackup();this._emit();
    });
    return this._saving;
  }
  runLocal(){
    if(this._localRun)return this._localRun;
    this._localRun=(async()=>{
     for(const folder of this.config.locals||[])if(folder.active)await syncLocal(this,folder);
     if(this.dirty)await this.backupNow();
    })().finally(()=>{this._localRun=null;this._emit()});this._emit();return this._localRun;
  }
  async logout(){
    await this.shutdown();
    let revoked=true;
    if(this.tg){try{revoked=(await this.tg.logout())!==false}catch{revoked=false}finally{await this.tg.disconnect().catch(()=>{})}}
    this.config.session='';this.saveConfig(this.config);return revoked;
  }
  async shutdown({allowLocal=false}={}){
    if(this.closed)return;
    if(this._mounting||this.mounter.starting||this.mounter.stopping||this._operations||this._localRun||this.server?.active.size||this._sync)throw Error('Ainda há transferências ou sincronizações em curso.');
    this.cancelQr();this.pararReconexao();this._pararTimers();
    clearTimeout(this.pastas._timer);clearTimeout(this._backupTimer);this._backupTimer=null;
    try{
      if(this.mounter.letter)await this.unmount();
      await this._fila;
      if(this.server)await this.server.close();
      if(this.user&&this.tg?.peer&&this.dataDir!==this.rootDir&&this.catalogReady){
        this.index.saveNow();
        if(this.dirty&&allowLocal&&!this._saving){
          this.config.pendingBackup=true;this.saveConfig(this.config)
        }else{
          try{if(this._saving)await this._saving;else if(this.dirty)await this.backupNow()}
          catch(err){this.index.saveNow();throw Object.assign(Error(err.message),{pendingRemote:true})}
        }
      }
      this.closed=true;this.server=null;
    }catch(err){
      if(this.user&&!this.server&&this.tg?.peer)await this._startServer();
      if(this.server){this.server.closing=false;this._iniciarTimers();if(this.dirty)this._scheduleBackup()}
      throw err;
    }
  }
}
module.exports={Engine,normalizaTelefone};