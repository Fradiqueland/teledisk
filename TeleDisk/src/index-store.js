'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function norm(p) {
  const parts = [];
  for (const seg of String(p || '/').replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return '/' + parts.join('/');
}
const keyOf = p => norm(p).toLowerCase();
const parentOf = p => { const n = norm(p); return n.slice(0, n.lastIndexOf('/')) || '/'; };
const baseOf = p => { const n = norm(p); return n.slice(n.lastIndexOf('/') + 1); };
const join = (parent, name) => (parent === '/' ? '' : parent) + '/' + name;
const refKey = r => r.type === 'self' ? 'self' : ({ channel: 'c', chat: 'g', user: 'u' })[r.type] + r.id;
const tagParte = pt => (pt.chat ? refKey(pt.chat) : 'tdc') + ':' + pt.msgId;
const fail = (message, code='EINVAL') => { throw Object.assign(new Error(message), { code }); };
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i;
const isRecord = o => !!o && typeof o==='object' && !Array.isArray(o);
const count = n => Number.isSafeInteger(n) && n>=0;
const validDate = n => Number.isFinite(n) && Math.abs(n)<=8640000000000000;
const validHash = h => typeof h === 'string' && /^[0-9a-f]{64}$/i.test(h);
function assertPath(p) {
  if(typeof p!=='string'||!p.startsWith('/')||p.length>32760||/[\\<>:"|?*\x00-\x1f\uD800-\uDFFF]/u.test(p))
    fail('Caminho inválido.');
  if(p==='/')return p;
  const segments=p.slice(1).split('/');
  if(segments.length>512||segments.some(s=>!s||s.length>255||/[. ]$/.test(s)||reserved.test(s)))
    fail('Nome de ficheiro inválido ou reservado.');
  return p;
}

// Preserva a extensão e nunca corta um par substituto UTF-16.
function suffixPath(original, suffix, isDir=false) {
  const name=baseOf(original);
  const ext=isDir?'':path.posix.extname(name);
  const tail=ext.length<64?ext:'';
  const max=255-tail.length-suffix.length;
  const stem=name.slice(0,name.length-tail.length).slice(0,max).replace(/[\uD800-\uDBFF]$/,'');
  return assertPath(join(parentOf(original),stem+suffix+tail));
}

function validateRef(ref) {
  const decimal=(v,negative=false)=>{
    if(typeof v!=='string' && !Number.isSafeInteger(v))return false;
    if(!(negative?/^-?\d{1,19}$/:/^[1-9]\d{0,18}$/).test(String(v)))return false;
    return BigInt(v)>=-(1n<<63n) && BigInt(v)<(1n<<63n);
  };
  if(!isRecord(ref)||!['chat','channel','user','self'].includes(ref.type)||
     (ref.type!=='self'&&!decimal(ref.id))||(ref.hash!=null&&!decimal(ref.hash,true)))fail('Referência Telegram inválida.');
  return ref;
}
function validateFile(n) {
  if(!count(n.size)||!Array.isArray(n.parts)||n.sha256!=null&&!validHash(n.sha256))fail('Ficheiro inválido.');
  let total=0;
  const seen=new Set();
  for(const pt of n.parts) {
    if(!isRecord(pt)||!count(pt.msgId)||!pt.msgId||!count(pt.size)||(!pt.size&&n.size)||
       pt.sha256!=null&&!validHash(pt.sha256)||pt.thumb!=null&&(typeof pt.thumb!=='string'||pt.thumb.length>32)||
       pt.dono!=null&&typeof pt.dono!=='boolean')fail('Parte inválida.');
    if(pt.chat!=null)validateRef(pt.chat);
    if(pt.seal!=null&&(!isRecord(pt.seal)||typeof pt.seal.salt!=='string'||typeof pt.seal.nonce!=='string'||
      !/^[0-9a-f]{32}$/i.test(pt.seal.salt)||!/^[0-9a-f]{16}$/i.test(pt.seal.nonce)))fail('Parâmetros de cifragem inválidos.');
    const tag=tagParte(pt);
    if(seen.has(tag)||!!pt.seal!==!!n.parts[0].seal)fail('Partes duplicadas ou incompatíveis.');
    seen.add(tag);total+=pt.size;
  }
  if(total!==n.size)fail('O tamanho total das partes não corresponde ao ficheiro.');
}

function tree(nodes, root='/') {
  const seen=new Map();
  for(const n of nodes) {
    if(!isRecord(n)||!['file','dir'].includes(n.type)||n.path==='/'&&n.type!=='dir'||
       n.mtime!=null&&!validDate(n.mtime)||n.ctime!=null&&!validDate(n.ctime))fail('Entrada inválida no índice.');
    const k=keyOf(assertPath(n.path));
    if(root!=='/'&&n.path!==root&&!n.path.startsWith(root+'/'))fail('O histórico contém caminhos externos.');
    if(seen.has(k))fail('Caminho repetido no índice.');
    if(n.type==='file')validateFile(n);
    else if(n.parts!=null||n.sha256!=null)fail('Uma pasta não pode conter partes de ficheiros.');
    seen.set(k,n);
  }
  // A raiz pode estar implícita em índices produzidos pela fusão de dois computadores.
  for(const n of nodes) {
    if(n.path===root)continue;
    const parent=parentOf(n.path);
    if(parent==='/'&&root==='/')continue;
    if(seen.get(keyOf(parent))?.type!=='dir')fail('O índice contém uma pasta em falta ou um pai que não é uma pasta.');
  }
}
function validate(data){
  if(data?.app!=='teledisk'||data.version!==2||!count(data.rev)||!Array.isArray(data.nodes)||!isRecord(data.meta))fail('Formato do índice inválido.');
  tree(data.nodes);
  const removed=data.meta.purgedTrash;
  if(removed!==undefined&&(!Array.isArray(removed)||new Set(removed).size!==removed.length||
    removed.some(id=>typeof id!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(id)||Object.hasOwn(Object.prototype,id))))fail('Histórico inválido.');
  const { history={},pastas={},sync={} }=data.meta;
  if(![history,pastas,sync].every(isRecord)||!isRecord(sync.chats??{})||!validDate(sync.ultimo??0))fail('Metadados inválidos.');
  for(const [id,h] of Object.entries(history)){
    if(!/^[a-z0-9_-]{1,128}$/i.test(id)||Object.hasOwn(Object.prototype,id)||h?.id!==id||
      !['trash','version'].includes(h.kind)||!validDate(h.time)||h.restored!=null&&!validDate(h.restored)||
      !Array.isArray(h.nodes)||h.path==='/'||!h.path||h.nodes[0]?.path!==h.path)fail('Histórico inválido.');
    tree(h.nodes,h.path);
  }
  const canais=new Set();
  for(const [key,folder] of Object.entries(pastas)){
    if(!isRecord(folder)||key!==keyOf(assertPath(folder.path))||key==='/'||key==='/telegram'||
       parentOf(folder.path)!=='/'||validateRef(folder.ref).type!=='channel'||typeof folder.title!=='string'||
       folder.off!=null&&typeof folder.off!=='boolean'||folder.apagado!=null&&typeof folder.apagado!=='boolean'||!count(folder.lastId??0)||!validDate(folder.at??0))fail('Ligação de pasta inválida.');
    if(canais.has(String(folder.ref.id)))fail('O canal já está associado a outra pasta.');
    canais.add(String(folder.ref.id));
  }
  for(const [key,chat] of Object.entries(sync.chats||{})){
    if(!isRecord(chat)||chat.key!==key||key!==refKey(validateRef(chat.ref))||typeof chat.title!=='string'||
       typeof chat.on!=='boolean'||!count(chat.lastId??0)||!validDate(chat.at??0)||!validDate(chat.sinc??0))fail('Referência de conversa inválida.');
    if(chat.folder!=null&&(parentOf(assertPath(chat.folder))!=='/Telegram'))fail('Destino de conversa inválido.');
  }
}

class IndexStore {
  constructor(file) {
    this.file=file;
    this.nodes=new Map();
    this.children=new Map();
    this._reset();
  }
  _reset() {
    this.nodes.clear();this.children.clear();this.rev=0;this.meta={};
    const now=Date.now();
    this.nodes.set('/',{path:'/',type:'dir',mtime:now,ctime:now});
    this.children.set('/',new Set());this._stats=null;
  }
  load() {
    try {
      this.fromJSON(JSON.parse(this.codec?this.codec.read(this.file):fs.readFileSync(this.file,'utf8')));
      return true;
    } catch(err) {
      if(err.code==='ENOENT')return false;
      throw new Error('O índice local está ilegível e foi preservado para recuperação. '+err.message);
    }
  }
  fromJSON(data) {
    validate(data);
    const copy=structuredClone(data), temp=new IndexStore(this.file);
    temp.rev=copy.rev;temp.meta=copy.meta;
    for(const node of copy.nodes.sort((a,b)=>a.path.length-b.path.length)){
      if(node.path==='/')temp.nodes.set('/',node);
      else temp._insert(node);
    }
    for(const k of ['nodes','children','meta','rev'])this[k]=temp[k];
    this._stats=null;
  }
  toJSON() {
    return {app:'teledisk',version:2,rev:this.rev,savedAt:Date.now(),nodes:[...this.nodes.values()],meta:this.meta};
  }
  get(p) {return this.nodes.get(keyOf(p))||null}
  list(p) {return [...(this.children.get(keyOf(p))||[])].map(k=>this.nodes.get(k))}
  _insert(node) {
    const parent=this.get(parentOf(node.path));
    if(parent?.type!=='dir')fail('A pasta de destino não existe.','ENOENT');
    node.path=join(parent.path,baseOf(node.path));
    const key=keyOf(node.path);
    if(this.nodes.has(key))fail('O destino já existe.','EEXIST');
    this.nodes.set(key,node);
    this.children.get(keyOf(parent.path)).add(key);
    if(node.type==='dir')this.children.set(key,new Set());
    this._stats=null;
  }
  _scheduleSave(){
    clearTimeout(this._saveTimer);
    this._saveTimer=setTimeout(()=>{
      try{this.saveNow()}catch(err){this.lastError=err;this.onError?.(err)}
    },300);
  }
  changed(){
    this.rev++;this._stats=null;
    if(this._committing)return;
    this._scheduleSave();
    this.onChange?.();
  }
  // Não publica uma revisão que não chegou ao disco. fn deve ser síncrona.
  commit(fn){
    if(this._committing||fn?.constructor?.name==='AsyncFunction')fail('Transação inválida.');
    const before=structuredClone(this.toJSON()), wasPending=!!this._saveTimer;
    this._committing=true;
    let result;
    try{
      result=fn();
      if(result && typeof result.then==='function')fail('A transação deve ser síncrona.');
      this.saveNow();
    }catch(err){
      this.fromJSON(before);
      if(wasPending)this._scheduleSave();
      throw err;
    }finally{this._committing=false}
    if(this.rev!==before.rev)this.onChange?.();
    return result;
  }
  saveNow(){
    clearTimeout(this._saveTimer);this._saveTimer=null;
    fs.mkdirSync(path.dirname(this.file),{recursive:true});
    const tmp=this.file+'.'+crypto.randomUUID()+'.tmp';
    try{
      const data=this.toJSON();
      validate(data);
      fs.writeFileSync(tmp,this.codec?this.codec.encode(JSON.stringify(data)):JSON.stringify(data),{mode:0o600,flag:'wx',flush:true});
      fs.renameSync(tmp,this.file);this.lastError=null;
    }catch(err){
      this.lastError=err;
      try{fs.rmSync(tmp,{force:true})}catch{}
      throw err;
    }
  }
  mkdirp(p,silent=false){
    const n=assertPath(p);
    if(n==='/')return this.get('/');
    let current='',node,created=false;
    for(const name of n.slice(1).split('/')){
      current+='/'+name;
      node=this.get(current);
      if(node){if(node.type!=='dir')fail('Já existe um ficheiro com esse nome.','ENOTDIR');continue}
      const now=Date.now();node={path:current,type:'dir',mtime:now,ctime:now};
      this._insert(node);created=true;
    }
    if(created){if(silent)this.rev++;else this.changed()}
    return node;
  }
  mkdir(p){
    assertPath(p);
    if(this.get(p))fail('O destino já existe.','EEXIST');
    if(this.get(parentOf(p))?.type!=='dir')fail('Pasta de destino inexistente.','ENOENT');
    return this.mkdirp(p);
  }
  putFile(p,{size,parts,mtime,sha256}){
    assertPath(p);
    const parent=this.get(parentOf(p)),old=this.get(p);
    if(parent?.type!=='dir')fail('Pasta de destino inexistente.','ENOENT');
    if(old?.type==='dir')fail('O destino é uma pasta.','EISDIR');
    const now=Date.now();
    const node={path:old?.path??join(parent.path,baseOf(p)),type:'file',size,parts:structuredClone(parts),mtime:mtime??now,ctime:old?.ctime??now};
    if(sha256!=null)node.sha256=sha256;
    validateFile(node);
    if(!validDate(node.mtime))fail('Data inválida.');
    if(old){this.archive(p,'version');this.nodes.set(keyOf(p),node)}
    else this._insert(node);
    this.changed();return old?.parts||[];
  }
  _subtree(p){
    const list=[this.get(p)];
    if(!list[0])fail('Origem inexistente.','ENOENT');
    for(let i=0;i<list.length;i++){
      if(list[i].type==='dir')for(const child of this.children.get(keyOf(list[i].path)))list.push(this.nodes.get(child));
    }
    return list;
  }
  _detach(nodes){
    const first=nodes[0].path;
    this.children.get(keyOf(parentOf(first))).delete(keyOf(first));
    for(const n of nodes){
      const k=keyOf(n.path);
      this.nodes.delete(k);this.children.delete(k);
    }
    this._stats=null;
  }
  archive(p,kind,nodes=this._subtree(p)){
    const id=crypto.randomUUID();
    (this.meta.history??={})[id]={id,kind,time:Date.now(),path:nodes[0].path,nodes:structuredClone(nodes)};
    return id;
  }
  remove(p){
    if(assertPath(p)==='/')fail('Não podes apagar a raiz.','EPERM');
    const items=this._subtree(p);
    this.archive(p,'trash',items);this._detach(items);this.changed();
    return items.flatMap(n=>n.parts||[]);
  }
  purgeTrash(ids){
    const history=this.meta.history||{};
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||
      ids.some(id=>typeof id!=='string'||!Object.hasOwn(history,id)||history[id].kind!=='trash'||history[id].restored!=null))
      fail('A seleção da reciclagem mudou.','EINVAL');
    // Keep only IDs to prevent a stale desktop catalogue from restoring deleted records.
    const removed=new Set(this.meta.purgedTrash||[]);
    for(const id of ids){delete history[id];removed.add(id)}
    this.meta.purgedTrash=[...removed];
    this.changed();return ids.length;
  }
  restore(id){
    const h=this.meta.history?.[id];
    if(!h?.nodes||h.path==='/'||h.nodes[0]?.path!==h.path||h.restored!=null)fail('Versão indisponível.');
    tree(h.nodes,h.path);
    let dst='';
    const parts=h.path.slice(1).split('/');
    for(const [i,seg] of parts.entries()){
      let next=dst+'/'+seg;
      const existing=this.get(next);
      if(existing&&(i===parts.length-1||existing.type==='file')){
        const orig=next;let v=1;
        do{next=suffixPath(orig,' (recuperado '+v+')',i<parts.length-1||h.nodes[0].type==='dir');v++}while(this.get(next));
      }
      dst=next;
    }
    const copies=structuredClone(h.nodes).sort((a,b)=>a.path.length-b.path.length);
    for(const n of copies)n.path=assertPath(dst+n.path.slice(h.path.length));
    this.mkdirp(parentOf(dst),true);
    for(const n of copies)this._insert(n);
    h.restored=Date.now();
    const top=this.meta.pastas?.[keyOf(dst)];
    if(top&&copies[0].type==='dir'&&top.off&&!top.apagado){top.off=false;top.at=Date.now()}
    this.changed();return copies[0].path;
  }
  move(from,to,overwrite){return this._transaction(from,to,overwrite,false)}
  copy(from,to,overwrite){return this._transaction(from,to,overwrite,true)}
  _transaction(from,to,overwrite,copy){
    const a=keyOf(assertPath(from)),b=keyOf(assertPath(to));
    if(a==='/'||b==='/'||(a===b&&copy)||a.startsWith(b+'/')||b.startsWith(a+'/'))fail('Origem e destino sobrepostos.');
    const src=this.get(from),parent=this.get(parentOf(to));
    if(!src||parent?.type!=='dir')fail('Origem ou pasta de destino inexistente.','ENOENT');
    const dst=join(parent.path,baseOf(to));
    if(!copy&&src.path===dst)return [];
    const replacing=a!==b&&this.get(dst);
    if(replacing&&!overwrite)fail('O destino já existe.','EEXIST');
    // Prepara e verifica todos os novos caminhos antes de retirar a primeira entrada.
    const source=this._subtree(from), moved=structuredClone(source);
    for(const n of moved)n.path=assertPath(dst+n.path.slice(src.path.length));
    const removed=replacing?this._subtree(dst):[];
    if(replacing){this.archive(dst,'version',removed);this._detach(removed)}
    if(!copy)this._detach(source);
    for(const n of moved)this._insert(n);
    this.changed();return removed.flatMap(n=>n.parts||[]);
  }
  usedTags(){
    const seen=new Set();
    const add=n=>{for(const pt of n.parts||[])seen.add(tagParte(pt))};
    for(const n of this.nodes.values())add(n);
    for(const h of Object.values(this.meta.history||{}))for(const n of h.nodes)add(n);
    return seen;
  }
  stats(){
    if(this._stats)return {...this._stats};
    let files=0,bytes=0;
    for(const n of this.nodes.values())if(n.type==='file'){files++;bytes+=n.size}
    this._stats={files,bytes,dirs:this.nodes.size-files-1};
    return {...this._stats};
  }
}
module.exports={validate,validateRef,assertPath,suffixPath,IndexStore,norm,keyOf,parentOf,baseOf,tagParte};
