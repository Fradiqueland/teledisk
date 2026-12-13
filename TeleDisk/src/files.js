'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {assertPath,baseOf,parentOf,keyOf,suffixPath}=require('./index-store');
const {nomeSeguro}=require('./sync');
const {checkSource,changedSince}=require('./locals');
const fsp=fs.promises;
function child(folder,name){
 if(typeof name!=='string'||!name.trim()||/[\\/]/.test(name))throw Error('Nome inválido.');
 return assertPath((folder==='/'?'':assertPath(folder))+'/'+name);
}
function requireNode(index,p){
 const node=index.get(assertPath(p));if(!node)throw Error('O item já não existe. Atualiza a pasta.');return node;
}
function list(index,folder,filter,offset=0){
 const dir=requireNode(index,folder);
 if(dir.type!=='dir')throw Error('Escolhe uma pasta.');
 const q=String(filter||'').trim().toLocaleLowerCase();
 const items=index.list(folder).filter(n=>!q||baseOf(n.path).toLocaleLowerCase().includes(q));
 items.sort((a,b)=>a.type!==b.type?(a.type==='dir'?-1:1):a.path.localeCompare(b.path,undefined,{numeric:true,sensitivity:'base'}));
 const start=Math.min(Math.max(0,Math.floor((Number(offset)||0)/100)*100),Math.max(0,Math.floor((items.length-1)/100)*100));
 return {path:dir.path,rev:index.rev,total:items.length,start,items:items.slice(start,start+100).map(n=>({name:baseOf(n.path),path:n.path,type:n.type,size:n.size,mtime:n.mtime,sealed:!!n.parts?.some(p=>p.seal)}))};
}
async function upload(e,folder,src){
 const idx=e.index;
 if(requireNode(idx,folder).type!=='dir')throw Error('Pasta inválida');
 await checkSource(e,src);
 const st=await fsp.lstat(src);
 if(!st.isFile()||st.isSymbolicLink())throw Error('Seleciona um ficheiro regular.');
 if(e.server.encrypt&&!e.server.password)throw Error('Introduz a frase secreta nas definições.');
 const name=nomeSeguro(path.basename(src),'ficheiro');
 
 let dst=child(folder,name),counter=2;
 while(idx.get(dst))dst=suffixPath(child(folder,name),' ('+(counter++)+')');
 const source={src,real:await fsp.realpath(src),stat:{size:st.size,mtimeMs:st.mtimeMs,ino:st.ino,dev:st.dev}};
 const stream=fs.createReadStream(src);
 try{await e.server.ingest(stream,dst,st.size,{source,mtime:st.mtimeMs,check:()=>changedSince(src,st)});return dst}
 finally{stream.destroy()}
}
async function download(e,p,dest){
 const n=requireNode(e.index,p);
 if(n.type!=='file')throw Error('Escolhe um ficheiro.');
 await checkSource(e,path.dirname(dest),false);
 await require('./direct').space(path.dirname(dest),n.size);
 const existing=await fsp.lstat(dest).catch(err=>{if(err.code!=='ENOENT')throw err;return null});
 if(existing&&(!existing.isFile()||existing.isSymbolicLink()))throw Error('Destino inválido.');
 const tmp=path.join(path.dirname(dest),'.teledisk-'+crypto.randomUUID()+'.part');
 let stream;
 try{
   const h=await fsp.open(tmp,'wx',0o600);
   stream=h.createWriteStream({autoClose:true});
   const closed=new Promise(resolve=>stream.once('close',resolve));stream.on('error',()=>{});
   const sha=await e.server.exportTo(p,stream);
   await closed;
   if(stream.errored)throw stream.errored;
   if(!stream.writableFinished||(await fsp.stat(tmp)).size!==n.size||n.sha256&&n.sha256.toLowerCase()!==sha)throw Error('A cópia está incompleta.');
   const now=await fsp.lstat(dest).catch(err=>{if(err.code!=='ENOENT')throw err;return null});
   if(now?.ino!==existing?.ino||now?.mtimeMs!==existing?.mtimeMs||now?.size!==existing?.size)throw Error('O destino mudou durante a transferência.');
   if(!require('node:util').isDeepStrictEqual(e.index.get(p),n))throw Error('O ficheiro de origem mudou durante a transferência.');
   if(!existing){
     // Publish without replacing a file another process created while downloading.
     try{await fsp.link(tmp,dest);return sha}
     catch(err){
       if(!['ENOTSUP','EOPNOTSUPP','EPERM','ENOSYS','EXDEV','EINVAL'].includes(err.code))throw err;
       await fsp.copyFile(tmp,dest,fs.constants.COPYFILE_EXCL);return sha
     }
   }
   await fsp.rename(tmp,dest);return sha
 }finally{
   if(stream){if(!stream.closed)await new Promise(resolve=>{stream.once('close',resolve);stream.destroy()});await fsp.rm(tmp,{force:true})}
 }
}
function mutate(e,x){
 const idx=e.index,p=assertPath(x.path);
 if(x.rev!==idx.rev)throw Error('O conteúdo mudou. Atualiza a pasta antes de continuar.');
 const node=requireNode(idx,p);
 if(x.op!=='mkdir'&&p==='/')throw Error('A raiz está protegida.');
 const pa=e.pastas;
 if(x.op==='mkdir'){
  const dst=child(p,x.name);
  e.server?.assertWritable?.(dst,true);
  idx.commit(()=>idx.mkdir(dst));if(e.config.folderChannels)pa.aoCriarPasta(dst);return dst;
 }
 if(x.op!=='copy')e.server?.assertWritable?.(p,true);
 if(x.op==='trash'){
   idx.commit(()=>{pa.antesDeApagar(p);idx.remove(p)});return parentOf(p)
 }
 if(!['copy','move','rename'].includes(x.op))throw Error('Operação desconhecida.');
 const dst=x.op==='rename'?child(parentOf(p),x.name):child(assertPath(x.to),baseOf(node.path));
 if(x.op!=='rename'&&keyOf(p)===keyOf(dst))throw Error('Escolhe outra pasta.');
 e.server?.assertWritable?.(dst,true);
 const copy=x.op==='copy';
 idx.commit(()=>{idx[copy?'copy':'move'](p,dst,false);pa.aoMover(p,dst,copy)});
 return dst;
}
async function handleFiles(e,x,dialog,win,isCurrent){
 if(!x||typeof x!=='object')throw Error('Pedido inválido.');
 const p=assertPath(x.path);
 if(x.op==='list')return list(e.index,p,x.q,x.offset);
 if(x.op==='refresh'){await e.buscarMudancas();return}
 if(['verify','download'].includes(x.op)&&x.rev!==undefined&&x.rev!==e.index.rev)throw Error('O conteúdo mudou. Atualiza a pasta.');
 if(x.op==='verify')return e.server.verify(p);
 if(x.op==='upload'){
  const choice=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections']});
  if(choice.canceled||!isCurrent())return;
  const sent=[];
  for(const f of choice.filePaths){
   if(!isCurrent())throw Error('O perfil mudou.');
   sent.push(await upload(e,p,f));
  }
  return sent.length
 }
 if(x.op==='download'){
   const n=requireNode(e.index,p);
   const result=await dialog.showSaveDialog(win,{defaultPath:baseOf(n.path),properties:['showOverwriteConfirmation','createDirectory']});
   if(result.canceled||!result.filePath||!isCurrent())return;
   if(e.index.get(p)!==n)throw Error('O ficheiro mudou. Tenta novamente.');
   return download(e,p,result.filePath)
 }
 return mutate(e,x)
}
module.exports={handleFiles,list,upload,download,mutate,child};