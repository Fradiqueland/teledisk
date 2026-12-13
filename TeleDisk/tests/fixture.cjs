'use strict';
const {Engine}=require('../src/engine');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
async function sample(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'td-files-'));
 const privateRoot=path.join(root,'app'),local=path.join(root,'local');fs.mkdirSync(local);
 const blocks=[],backups=[];
 const e=new Engine({dataDir:privateRoot,rclonePath:'unused',config:{apiId:'12345',apiHash:'a'.repeat(32)}});
 e.tg={peer:{},sessionString:()=>'TEST',me:async()=>({name:'António',id:'42'}),
  ensureChannel:async()=>({id:'7',title:'TeleDisk',created:true}),findLatestIndex:async()=>null,
  backupIndex:async json=>{backups.push(json);return backups.length},
  async uploadFile(file,name,caption,cb,ref,gate){await gate(1);blocks.push(Buffer.from(file));cb(1);return {msgId:blocks.length}},
  async *readRange(part,a,b){yield blocks[part.msgId-1].subarray(a,b+1)},disconnect:async()=>{},logout:async()=>false};
 await e._afterLogin();
 const dispose=async()=>{
   e._pararTimers();clearTimeout(e.index._saveTimer);clearTimeout(e._backupTimer);clearTimeout(e._emitT);clearTimeout(e.pastas._timer);
   await e.server?.close();
   if(path.dirname(root)===path.resolve(os.tmpdir())&&/^td-files-[\da-zA-Z]{6}$/.test(path.basename(root)))fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
 };
 return {root,e,blocks,backups,local,dispose};
}
module.exports={sample};