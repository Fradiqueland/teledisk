'use strict';
// Sincronização:
//  1) importa arquivos que já estão no Telegram (Mensagens Salvas, grupos, canais) para a unidade,
//     organizados em \Telegram\<conversa>\<Fotos|Vídeos|...>. Nada é reenviado: a unidade só aponta
//     para a mensagem original. Apagar na unidade NÃO apaga a mensagem original.
//  2) mescla o índice entre computadores (merge de 3 vias: base, local, remoto).
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { keyOf, assertPath, parentOf, baseOf, suffixPath, validateRef, validate } = require('./index-store');

const PASTA_RAIZ = '/Telegram';

const CATEGORIAS = [
  ['Fotos', /^(jpe?g|png|gif|webp|bmp|heic|heif|tiff?|svg|ico|raw|cr2|nef|dng|psd)$/],
  ['Vídeos', /^(mp4|mkv|avi|mov|wmv|flv|webm|m4v|3gp|ts|mts|m2ts|mpe?g|vob)$/],
  ['Músicas', /^(mp3|wav|flac|aac|ogg|oga|opus|m4a|wma|aiff?|mid|midi)$/],
  ['Documentos', /^(pdf|docx?|xlsx?|xlsm|pptx?|txt|rtf|odt|ods|odp|csv|epub|mobi|azw3?|md|json|xml|html?|srt|ass)$/],
  ['Programas', /^(exe|msi|msix|appx|apk|apks|xapk|apkm|aab|dmg|pkg|deb|rpm|appimage|bat|cmd|ps1|jar|sh|reg)$/],
  ['Compactados', /^(zip|rar|7z|tar|gz|tgz|bz2|xz|zst|iso|img|cab)$/],
];

function categoria(nome, mime) {
  const ext = path.extname(nome || '').slice(1).toLowerCase();
  for (const [cat, re] of CATEGORIAS) if (re.test(ext)) return cat;
  const m = String(mime || '');
  if (m.startsWith('image/')) return 'Fotos';
  if (m.startsWith('video/')) return 'Vídeos';
  if (m.startsWith('audio/')) return 'Músicas';
  if (/pdf|msword|officedocument|text\//.test(m)) return 'Documentos';
  if (/android\.package|msdownload|x-msi/.test(m)) return 'Programas';
  if (/zip|rar|7z|compressed|tar/.test(m)) return 'Compactados';
  return 'Outros';
}

/** Converte apenas nomes recebidos no Telegram. Nunca usa diretórios da mensagem. */
function nomeSeguro(s,padrao='sem nome'){
  const clean=value=>String(value??'').replace(/[<>:"/\\|?*\x00-\x1f\uD800-\uDFFF]/gu,'_')
    .replace(/\s+/g,' ').trim().replace(/[. ]+$/,'');
  let name=clean(s)||clean(padrao)||'sem nome';
  if(name.length>150){
    const ext=path.posix.extname(name);
    const tail=ext.length<=12?ext:'';
    name=name.slice(0,150-tail.length).replace(/[\uD800-\uDBFF]$/,'').replace(/[. ]+$/,'')+tail;
  }
  try{assertPath('/'+name)}catch{name='_'+name}
  return name||'sem nome';
}
const chaveDoRef = ref => ref.type==='self'?'self':({channel:'c',chat:'g',user:'u'})[ref.type]+ref.id;
const chaveDaParte = pt => pt.chat?chaveDoRef(pt.chat)+':'+pt.msgId:null;

function caminhoLivre(index,p,counters=new Map()){
  if(!index.get(p))return p;
  const key=keyOf(p);
  for(let i=counters.get(key)||2;;i++){
    const next=suffixPath(p,' ('+i+')');
    if(!index.get(next)){counters.set(key,i+1);return next}
  }
}
function pastaConversa(index,c,conversas){
  const key=chaveDoRef(c.ref);
  const inUse=new Set();
  for(const other of [...Object.values(index.meta.sync?.chats||{}),...conversas]){
    if(other.folder&&chaveDoRef(other.ref)!==key)inUse.add(keyOf(other.folder));
  }
  const title=nomeSeguro(c.title,'Conversa');
  let dir=c.folder||PASTA_RAIZ+'/'+title;
  const stem=PASTA_RAIZ+'/'+title+' ('+key+')';
  for(let i=1;inUse.has(keyOf(dir))||index.get(dir)?.type==='file';i++)dir=stem+(i>1?' '+i:'');
  return dir;
}

async function importarConversas(tg,index,conversas,{log,progresso,cancelado}={}){
  // Também reconhece mensagens já removidas localmente, mesmo após uma interrupção.
  const conhecidas=index.usedTags(), counters=new Map();
  let total=0;
  for(const c of conversas){
    if(cancelado?.())break;
    const ck=chaveDoRef(validateRef(c.ref));
    const pasta=pastaConversa(index,c,conversas);
    let maior=c.lastId||0,novos=0,vistos=0,stop=false;
    progresso?.({conversa:c.title,novos,vistos});
    for await(const {msg,info} of tg.varrerMidia(c.ref,c.lastId||0)){
      if(cancelado?.()||index.meta.sync?.chats?.[ck]?.on===false){stop=true;break}
      vistos++;
      maior=Math.max(maior,msg.id);
      if(!info||conhecidas.has(ck+':'+msg.id))continue;
      let dir=pasta+'/'+categoria(info.name,info.mime);
      const category=dir;
      for(let i=2;index.get(dir)?.type==='file';i++)dir=category+' ('+i+')';
      index.mkdirp(dir,true);
      const name=nomeSeguro(info.name,'ficheiro_'+msg.id);
      const target=caminhoLivre(index,dir+'/'+name,counters);
      const part={msgId:msg.id,size:info.size,chat:c.ref};
      if(info.thumb)part.thumb=info.thumb;
      index.putFile(target,{size:info.size,parts:[part],mtime:(msg.date||0)*1000||Date.now()});
      conhecidas.add(ck+':'+msg.id);novos++;total++;
      if(novos%10===0)progresso?.({conversa:c.title,novos,vistos});
    }
    if(cancelado?.())break;
    if(stop)continue;
    // Um restauro ou uma nova seleção pode substituir o objeto durante um pedido.
    const current=index.meta.sync?.chats?.[ck]||c;
    if(current.on===false)continue;
    if(current.lastId!==maior||current.folder!==pasta){
      current.lastId=Math.max(maior,current.lastId||0);current.folder=pasta;current.sinc=Date.now();
      index.changed();
    }
    log?.('Sincronização: '+c.title+' → '+novos+' ficheiro(s) novo(s).');
  }
  return total;
}

function newer(a,b){
  if(!a)return b;
  if(!b)return a;
  const diff=(a.at||0)-(b.at||0);
  return diff>0?a:diff<0?b:JSON.stringify(a)>=JSON.stringify(b)?a:b;
}
function mesclarMeta(base={},local={},remote={}){
  const out={...remote,...local};
  const history={...remote.history,...local.history};
  for(const [id,h] of Object.entries(remote.history||{})){
    const other=local.history?.[id];
    if(other&&!isDeepStrictEqual(h.nodes,other.nodes))throw Error('Conflito no histórico. Os registos originais foram preservados.');
    if((h.restored||0)>(other?.restored||0))history[id]=h;
  }
  const removed=new Set([...(base?.purgedTrash||[]),...(remote.purgedTrash||[]),...(local.purgedTrash||[])]);
  if(removed.size){
    out.purgedTrash=[...removed].sort();
    for(const id of removed)if(history[id]?.kind==='trash'&&history[id].restored==null)delete history[id];
  }
  if(removed.size||Object.keys(history).length)out.history=history;
  const cb=base.sync?.chats||{},cl=local.sync?.chats||{},cr=remote.sync?.chats||{};
  const chats={};
  for(const key of new Set([...Object.keys(cl),...Object.keys(cr)])){
    const l=cl[key],r=cr[key],picked=newer(l,r);
    const c=chats[key]={...picked};
    if(l?.lastId!=null||r?.lastId!=null||cb[key]?.lastId!=null)c.lastId=Math.max(l?.lastId||0,r?.lastId||0,cb[key]?.lastId||0);
    if(l?.sinc||r?.sinc)c.sinc=Math.max(l?.sinc||0,r?.sinc||0);
    if(l?.folder||r?.folder)c.folder=picked.folder||l?.folder||r?.folder;
  }
  if(local.sync||remote.sync){
    out.sync={...remote.sync,...local.sync,chats};
    if(local.sync?.ultimo||remote.sync?.ultimo)out.sync.ultimo=Math.max(local.sync?.ultimo||0,remote.sync?.ultimo||0);
  }
  const channels=new Map();
  for(const side of [remote.pastas,local.pastas]){
    for(const e of Object.values(side||{})){
      const id=String(e.ref.id),other=channels.get(id);
      const chosen=newer(other,e);
      const next={...chosen};
      if(other?.lastId!=null||e.lastId!=null)next.lastId=Math.max(other?.lastId||0,e.lastId||0);
      channels.set(id,next);
    }
  }
  if(channels.size||local.pastas||remote.pastas){
    out.pastas={};
    const reserved=new Set([...channels.values()].map(e=>keyOf(e.path)));
    for(const [id,e] of [...channels].sort(([a],[b])=>a.localeCompare(b))){
      if(out.pastas[keyOf(e.path)]){
        const original=e.path;
        for(let i=1;reserved.has(keyOf(e.path));i++)e.path=suffixPath(original,' (canal '+id+(i===1?'':' '+i)+')',true);
        reserved.add(keyOf(e.path));
      }
      out.pastas[keyOf(e.path)]=e;
    }
  }
  return out;
}

function sameFile(a,b){
  if(!a||!b)return a===b;
  if(a.type!==b.type)return false;
  if(a.type==='dir')return true;
  return a.size===b.size&&a.mtime===b.mtime&&a.sha256===b.sha256&&isDeepStrictEqual(a.parts,b.parts);
}
const sameNode=(a,b)=>sameFile(a,b)&&a?.path===b?.path;
function choose(l,r){
  const t=(l.mtime||0)-(r.mtime||0);
  if(t!==0)return t>0?l:r;
  return JSON.stringify(l)>=JSON.stringify(r)?l:r;
}

/** Fusão a três vias. Resolve conflitos sem colocar ficheiros no lugar de pastas com filhos. */
function mesclarIndices(base,local,remoto){
  validate(local);validate(remoto);if(base)validate(base);
  if(new Set([base?.owner,local.owner,remoto.owner].filter(Boolean)).size>1)throw Error('Os índices pertencem a contas diferentes.');
  const map=j=>new Map((j?.nodes||[]).filter(n=>n.path!=='/').map(n=>[keyOf(n.path),n]));
  const B=map(base),L=map(local),R=map(remoto),out=new Map();
  const keys=[...new Set([...L.keys(),...R.keys()])].sort();
  const conflicts=[];
  for(const k of keys){
    const b=B.get(k),l=L.get(k),r=R.get(k);
    let node;
    if(!l||!r){
      node=l||r;
      if(b&&sameNode(node,b))continue;
    }else if(sameNode(l,r))node=r;
    else if(sameNode(l,b))node=r;
    else if(sameNode(r,b))node=l;
    else if(sameFile(l,r))node=choose(l,r);
    else if(l.type!==r.type){
      node=l.type==='dir'?l:r;conflicts.push(node===l?r:l);
    }else{
      node=choose(l,r);conflicts.push(node===l?r:l);
    }
    out.set(k,node);
  }
  // Se um computador apagou a pasta e outro alterou um descendente, reconstrói os
  // pais necessários. Preserva também o ficheiro que possa ter ocupado esse nome.
  for(const node of [...out.values()]){
    for(let p=parentOf(node.path);p!=='/';p=parentOf(p)){
      const k=keyOf(p),current=out.get(k);
      if(current?.type==='dir')break;
      if(current)conflicts.push(current);
      const folder=[L.get(k),R.get(k),B.get(k)].find(n=>n?.type==='dir');
      out.set(k,folder||{type:'dir',path:p,mtime:node.mtime,ctime:node.ctime});
    }
  }
  for(const other of conflicts){
    for(let i=1;;i++){
      const dest=suffixPath(other.path,' (conflito '+i+')'),k=keyOf(dest);
      if(sameFile(out.get(k),other))break;
      if(out.has(k)||L.has(k)||R.has(k)||B.has(k))continue;
      out.set(k,{...other,path:dest});break;
    }
  }
  const meta=mesclarMeta(base?.meta,local.meta,remoto.meta);
  for(const e of Object.values(meta.pastas||{})){
    const item=out.get(keyOf(e.path));
    if(!item||item.type!=='dir')e.off=true;
  }
  const nodes=[...out.values()].sort((a,b)=>a.path.length-b.path.length).map(node=>{
    const parent=out.get(keyOf(parentOf(node.path)));
    if(!parent||parent.path===parentOf(node.path))return node;
    const updated={...node,path:parent.path+'/'+baseOf(node.path)};
    out.set(keyOf(updated.path),updated);return updated;
  });
  const equals=nodes.length===R.size&&nodes.every(n=>sameNode(R.get(keyOf(n.path)),n))&&isDeepStrictEqual(meta,remoto.meta);
  const json={app:'teledisk',version:2,rev:equals?remoto.rev:Math.max(local.rev,remoto.rev)+1,nodes,meta};
  validate(json);
  return {json,igualAoRemoto:equals};
}
module.exports={importarConversas,mesclarIndices,categoria,nomeSeguro,chaveDoRef,chaveDaParte,caminhoLivre,PASTA_RAIZ};
