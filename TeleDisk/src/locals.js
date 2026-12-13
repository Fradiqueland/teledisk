'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {nomeSeguro}=require('./sync');
const {assertPath,keyOf}=require('./index-store');
function nested(base,target){const r=path.relative(base,target);return r===''||(!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r))}
async function checkSource(e,src,recursive=true){
 const local=await fs.promises.realpath(src);
 for(const folder of [e.privateRoot,e.rootDir,e.dataDir,e.mounter?.letter&&e.mounter.location].filter(Boolean)){
   const dir=await fs.promises.realpath(folder).catch(err=>{if(err.code==='ENOENT')return path.resolve(folder);throw err});
   if(nested(dir,local)||(recursive&&nested(local,dir)))throw Error('Escolhe uma pasta fora da unidade e dos dados privados da aplicação.');
 }
 return local
}
async function changedSince(src,before){
 const st=await fs.promises.lstat(src);
 if(st.isSymbolicLink()||!st.isFile()||before.size!==st.size||before.mtimeMs!==st.mtimeMs||before.ino!==st.ino||before.dev!==st.dev)throw Error('O ficheiro mudou durante a cópia.');
}
// Scope conflict detection to this watched folder and the current application session.
const watched=new WeakMap();
function stamp(n){
 return n?JSON.stringify([n.type,n.size,n.mtime,n.sha256,n.parts?.map(p=>p.msgId)]):null
}
async function syncLocal(e,entry){
 let known=watched.get(entry);
 if(!known){known=new Map();watched.set(entry,known)}
 const index=e.index,root=assertPath('/Computador/'+entry.name),local=await checkSource(e,entry.path);
 if(entry.real&&entry.real!==local)throw Error('A pasta aponta para outro destino. Volta a associá-la.');
 const seen=new Set();
 async function walk(folder,target){
  const entries=await fs.promises.readdir(folder,{withFileTypes:true});
  if(!index.get(target))index.mkdirp(target);
  if(index.get(target)?.type!=='dir')throw Error('Já existe um ficheiro com o nome da pasta.');
  for(const f of entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
   if(e._parando||!entry.active)return;
   if(f.isSymbolicLink()||f.name.startsWith('.')||f.name.startsWith('~$'))continue;
   const src=path.join(folder,f.name),safe=nomeSeguro(f.name),suffix='-'+crypto.createHash('sha256').update(f.name).digest('hex').slice(0,12);
   let dst=assertPath(target+'/'+(safe===f.name?safe:safe+suffix));
   if(seen.has(keyOf(dst))||index.get(dst)&&index.get(dst).path!==dst)dst=assertPath(dst+suffix);
   if(seen.has(keyOf(dst)))throw Error('Nomes duplicados.');
   seen.add(keyOf(dst));
   if(f.isDirectory()){await walk(src,dst);continue}
   if(!f.isFile())continue;
   const st=await fs.promises.lstat(src),old=index.get(dst);
   if(!st.isFile()||st.isSymbolicLink())continue;
   const k=keyOf(dst);
   if(old?.type==='file'&&old.size===st.size&&old.sha256){
     const hash=crypto.createHash('sha256');
     for await(const chunk of fs.createReadStream(src)){if(!entry.active||e._parando)return;hash.update(chunk)}
     await changedSince(src,st);
     if(hash.digest('hex')===old.sha256.toLowerCase()){known.set(k,stamp(old));continue}
   }
   if(!entry.active||e._parando)return;
   if(stamp(index.get(dst))!==stamp(old)||known.has(k)&&known.get(k)!==stamp(old)){
     throw Error('A cópia remota mudou. Compara os ficheiros antes de voltar a sincronizar: '+dst);
   }
   if(e.server.encrypt&&!e.server.password)throw Error('Desbloqueia a cifragem nas definições.');
   const input=fs.createReadStream(src);
   try{await e.server.ingest(input,dst,st.size,{mtime:st.mtimeMs,check:async()=>{
    if(!entry.active||e._parando)throw Error('Cópia interrompida.');
    await changedSince(src,st)
   }});known.set(k,stamp(index.get(dst)))}finally{input.destroy()}
  }
 }
 await walk(local,root);
}
module.exports={syncLocal,checkSource,changedSince,nested};