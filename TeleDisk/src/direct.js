'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const fsp=fs.promises,M=1024*1024, reserve=64*M;
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const missing=e=>{if(e.code!=='ENOENT')throw e;return null};
class MemoryPreview {
 constructor(limit=8*M){this.limit=limit;this.items=new Map();this.total=0}
 async ler(k,i){return this.items.get(k+'@'+i)}
 async gravar(k,i,bytes){
   const name=k+'@'+i;if(!bytes?.length||bytes.length>this.limit||this.items.has(name))return;
   while(this.total+bytes.length>this.limit){
     const first=this.items.keys().next().value;this.total-=this.items.get(first).length;this.items.delete(first);
   }
   this.items.set(name,Buffer.from(bytes));this.total+=bytes.length;
 }
 async limpar(){this.items.clear();this.total=0}
 info(){return {arquivos:this.items.size,bytes:this.total,limite:this.limit}}
}
async function space(dir,need=0){
 const st=await fsp.statfs(dir);
 const free=st.bavail*st.bsize;
 if(free<need+reserve)throw Object.assign(Error('Espaço livre insuficiente. Reserva de segurança: 64 MiB.'),{code:'ENOSPC'});
 return free;
}
// Only remove recognised scratch files from pre-streaming releases. Never
// discard a dirty VFS file: it may be the only copy after a failed shutdown.
async function inspect(e,clean=false){
 const out={free:0,legacy:0,temp:0,protected:0};
 const root=e.dataDir;
 if(!e.tg?.owner||e.rootDir===root)return out;
 out.free=await fsp.statfs(root).then(s=>s.bavail*s.bsize);
 async function visit(dir,handle){
   const st=await fsp.lstat(dir).catch(missing);if(!st?.isDirectory()||st.isSymbolicLink())return;
   for(const entry of await fsp.readdir(dir,{withFileTypes:true})){
     const file=path.join(dir,entry.name);
     if(entry.isSymbolicLink())continue;
     if(entry.isDirectory()){await visit(file,handle);continue}
     if(entry.isFile())await handle(file,entry.name,await fsp.lstat(file));
   }
 }
 for(const area of ['temp','previas']){
   const dir=path.join(root,area);
   await visit(dir,async(file,name,st)=>{
     if(path.dirname(file)!==dir||st.isSymbolicLink())return;
     const ours=area==='temp'?/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(part|json)$/i.test(name):
       /^(?:[a-f0-9]{40}|[a-f0-9]{64}\.[a-f0-9]{64})\.bin(?:\.[a-f0-9-]{36})?(?:\.tmp)?$/i.test(name);
     if(!ours)return;
     if(clean&&st.nlink===1&&(area==='previas'||Date.now()-st.mtimeMs>86400000)){
       try{await fsp.unlink(file);return}catch{}
     }
     out[area==='temp'?'temp':'legacy']+=st.size;
   })
 }
 const cache=path.join(root,'cache');
 const cacheStat=await fsp.lstat(cache).catch(missing);
 if(cacheStat?.isDirectory()&&!cacheStat.isSymbolicLink()){
   const base=path.join(cache,'vfs');
   await visit(base,async(file,name,st)=>{
     if(st.isSymbolicLink())return;
     const rel=path.relative(base,file).split(path.sep);
     const key='/'+rel.slice(1).join('/');
     let n;try{n=e.index.get(key)}catch{}
     // Require a current index and an exact content match before eviction.
     if(clean&&rel[0]==='teledisk'&&st.nlink===1&&n?.sha256&&n.size===st.size&&!e.dirty&&e.config.lastBackupMsgId){
       try{
         const h=crypto.createHash('sha256');
         for await(const b of fs.createReadStream(file))h.update(b);
         const after=await fsp.lstat(file);
         if(!after.isSymbolicLink()&&after.ino===st.ino&&after.mtimeMs===st.mtimeMs&&h.digest('hex')===n.sha256&&e.index.get(key)===n&&!e.dirty){
           await fsp.unlink(file);return
         }
       }catch{}
     }
     out.protected+=st.size;
   });
 }
 e.space=out;return out;
}
// The only durable journal is part of the existing encrypted profile. Never
// persist file bytes or passphrases. Validate source, account and each block.
const derive=require('node:util').promisify(crypto.scrypt);
async function passwordProof(secret,salt){
 const key=await derive(secret,salt,32,{N:32768,r:8,p:1,maxmem:64*M});
 try{return key.toString('hex')}finally{key.fill(0)}
}
async function checkpoint(e,p,previous,ref,secret,opts,task){
 const current=e.config.pendingParts??={};
 const id=digest(JSON.stringify([e.tg.owner,p,ref||null]));
 const previousHash=digest(previous||'');
 const previousJob=current[id];
 const now=Date.now();
 for(const [k,j] of Object.entries(current))if(now-j.time>30*86400000)delete current[k];
 const salt=previousJob?.salt||crypto.randomBytes(16).toString('hex');
 const proof=secret?await passwordProof(secret,salt):'';
 if(task.cancelled)throw require('./transfers').interrupted();
 const resume=previousJob&&current[id]&&previousJob.proof===proof&&previousJob.previousHash===previousHash;
 const job=current[id]={owner:e.tg.owner,path:p,source:opts.source||null,previousHash,proof,salt,time:now,parts:resume?previousJob.parts:[]};
 const save=()=>e.saveConfig(e.config);
 const done=()=>{if(current[id]===job){delete current[id];try{save()}catch(err){e.log(err.message)}}};
 task.clearCheckpoint=done;
 try{if(job.source)save()}catch(err){delete current[id];throw err}
 return {
   async reuse(i,f){
     const old=job.parts[i];
     if(!old||old.size!==f.size||old.sha256!==f.sha256||!!old.seal!==!!secret)return null;
     const size=old.size+(old.seal?16*Math.ceil(old.size/M):0);
     if(!e.tg.mensagensExistem||!(await e.tg.mensagensExistem(ref,[old.msgId],[size]))[0])return null;
     return old;
   },
   record(i,part){job.parts.length=i;job.parts.push(part);job.time=Date.now();save()},
   done
 };
}
async function recover(e){
 if(e._recover||e.closed||!e.server||e._parando)return;
 e._recover=true;e._operations=(e._operations||0)+1;
 try{
  const {checkSource,changedSince}=require('./locals');
  for(const job of Object.values(e.config.pendingParts||{})){
   if(!job.source||job.owner!==e.tg.owner||e.closed||e._parando||Date.now()-job.time>30*86400000)continue;
   const {src,stat}=job.source;
   try{
    if(!!job.proof!==!!e.config.encrypt||job.proof&&!e.server.password)continue;
    if(job.proof&&await passwordProof(e.server.password,job.salt)!==job.proof)continue;
    if(e.closed||e._parando||!e.server)break;
    if(digest(JSON.stringify(e.index.get(job.path))||'')!==job.previousHash)continue;
    await checkSource(e,src);await changedSince(src,stat);
    if(await fsp.realpath(src)!==job.source.real)continue;
    const stream=fs.createReadStream(src);
    try{await e.server.ingest(stream,job.path,stat.size,{mtime:stat.mtimeMs,source:job.source,check:()=>changedSince(src,stat)})}finally{stream.destroy()}
   }catch(err){e.log('Retoma pendente.',err.message)}
  }
 }finally{e._recover=false;e._operations--;e._emit()}
}
module.exports={MemoryPreview,inspect,space,checkpoint,recover};

