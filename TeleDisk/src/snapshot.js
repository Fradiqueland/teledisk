'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {validate}=require('./index-store'),{crypt,sealed}=require('./vault');
const {checkSource}=require('./locals');
async function action(e,cmd,dialog,win,pass){
 const owner=e.tg.owner;
 const exporting=cmd==='exportIndex';
 if(exporting){
   const r=await dialog.showSaveDialog(win,{defaultPath:'TeleDisk-'+Date.now()+(e.tg.catalogPass?'.tdc':'.json')});
   if(r.canceled||!r.filePath)return false;
   await checkSource(e,path.dirname(r.filePath),false);
   const doc={...e.index.toJSON(),owner};validate(doc);
   const bytes=e.tg.catalogPass?await crypt(doc,owner,e.tg.catalogPass,false):JSON.stringify(doc);
   await fs.writeFile(r.filePath,bytes,{flag:'wx',mode:0o600,flush:true});return true;
 }
 const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'TeleDisk',extensions:['json','tdc']}]});
 if(r.canceled)return false;
 const file=r.filePaths[0];await checkSource(e,file);
 const st=await fs.lstat(file);if(!st.isFile()||st.size>128*1024**2)throw Error('Índice inválido.');
 const bytes=await fs.readFile(file);
 const doc=sealed(bytes)?await crypt(bytes,owner,pass||e.tg.catalogPass,true):JSON.parse(bytes.toString());
 if(doc.owner!==owner)throw Error('Índice de outra conta.');
 validate(doc);
 // Never replace a working catalogue. Imported paths live in a new folder.
 const dst='/TeleDisk-'+Date.now();
 if(e.index.get(dst))throw Error('Destino ocupado.');
 e.index.commit(()=>{
   e.index.mkdirp(dst);
   for(const n of doc.nodes.slice().sort((a,b)=>a.path.length-b.path.length)){
     if(n.path==='/')continue;
     if(n.type==='dir')e.index.mkdirp(dst+n.path);
     else e.index.putFile(dst+n.path,n);
   }
 });
 await e.backupNow();return true;
}
module.exports={action};

