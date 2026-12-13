'use strict';
// Electron's virtual fs sees app.asar as a directory. Verify its actual bytes on disk.
const fs=process.type==='browser'?require('original-fs'):require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const io=fs.promises;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function active(e){
 return !!(e.server?.active?.size || e._localRun || e._operations || e._sync || e._mounting ||
   e._loginPending || e._recover || e._saving || e.mounter?.starting || e.mounter?.stopping ||
   /^aguardando-/.test(e.status||''));
}
async function waitIdle(ctx){
 const sleep=ctx.sleep||delay;
 for(;;){
   if(ctx.engine.closed||ctx.stopped?.()) throw Error('Update cancelled');
   if(!active(ctx.engine)&&!ctx.busy?.())return;
   ctx.progress?.('waiting');
   await sleep(1200);
 }
}
// The signed setup unpacks before the app exits. EOF without INSTALL is a cancellation.
async function windows(file,ctx,launch=spawn) {
 const child=launch(file,[ctx.portable?'--background-portable':'--background',String(process.pid),
   ctx.win?.isVisible?.()?'show':'hidden'],{cwd:path.dirname(file),windowsHide:true,detached:true,stdio:['pipe','pipe','ignore']});
 child.stdin.on('error',()=>{});
 let closed=false;
 const abort=()=>{if(!child.stdin.destroyed)child.stdin.end()};
 try{
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>fail(Error('Setup timeout')),180000);
    const fail=err=>{clearTimeout(timer);reject(err)};
    child.once('error',fail);
    child.once('exit',()=>{closed=true;fail(Error('Setup stopped'))});
    let text='';
    child.stdout.on('error',fail);
    child.stdout.on('data',chunk=>{
      text+=chunk.toString();
      if(text.length>100)return fail(Error('Unexpected setup response'));
      if(/^READY\r?\n$/.test(text)){clearTimeout(timer);resolve()}
    });
  });
 }catch(e){abort();throw e}
 return {abort,async commit(){
   if(closed||!child.stdin.writable)throw Error('Setup unavailable');
   await new Promise((ok,no)=>child.stdin.end('INSTALL\n',err=>err?no(err):ok()));
   child.stdout.destroy();child.unref();
 }};
}
async function digest(file){
 const h=crypto.createHash('sha256');
 for await(const b of fs.createReadStream(file))h.update(b);
 return h.digest('hex');
}
async function tree(root,mac){
 const rel=mac?'Contents/Resources/td-files.json':'resources/td-files.json';
 const items=new Map();
 async function visit(dir){
   for(const name of await io.readdir(dir)){
     const full=path.join(dir,name),stat=await io.lstat(full);
     if(stat.isDirectory())await visit(full);
     else if(stat.isFile()||stat.isSymbolicLink())items.set(path.relative(root,full).split(path.sep).join('/'),stat);
     else throw Error('Unexpected file type');
   }
 }
 await visit(root);
 if(!items.get(rel)?.isFile())throw Error('Missing inventory');
 items.delete(rel);
 const data=JSON.parse(await io.readFile(path.join(root,rel),'utf8'));
 if(items.size!==Object.keys(data).length||!items.has(mac?'Contents/MacOS/Electron':'TeleDisk'))throw Error('Unknown application files');
 for(const [name,st] of items){
   const f=path.join(root,name);
   const v=st.isSymbolicLink()?'link:'+await io.readlink(f):await digest(f);
   if(v!==data[name])throw Error('File verification failed');
 }
}
async function unix(file,ctx,run=exec){
 const mac=process.platform==='darwin',exe=process.execPath;
 const target=mac?path.resolve(path.dirname(exe),'../..'):path.dirname(exe);
 const name=mac?'TeleDisk.app':'TeleDisk';
 if(path.basename(target)!==name || await io.realpath(target)!==target ||
    (mac?path.join(target,'Contents/MacOS/Electron'):path.join(target,'TeleDisk'))!==exe)
    throw Error('Unsupported install location');
 const parent=path.dirname(target);
 const stage=await io.mkdtemp(path.join(parent,'.td-update-'));
 const candidate=path.join(stage,name),backup=path.join(stage,'previous');
 const abort=async()=>{
   try {await io.lstat(backup);return} catch(e){if(e.code!=='ENOENT')throw e}
   await io.rm(stage,{recursive:true,force:true});
 };
 try{
   const opts={timeout:180000,maxBuffer:65536,env:{PATH:'/usr/bin:/bin',LANG:'C'}};
   if(mac)await run('/usr/bin/ditto',['-x','-k',file,stage],opts);
   else await run('/usr/bin/unzip',['-q',file,'-d',stage],opts);
   if(!(await io.lstat(candidate)).isDirectory())throw Error('Invalid application');
   await tree(candidate,mac);
   await io.access(path.join(candidate,mac?'Contents/MacOS/Electron':'TeleDisk'),fs.constants.X_OK);
   await tree(target,mac);
 }catch(e){await abort();throw e}
 return {abort,async commit(){
   await io.rename(target,backup);
   try{await io.rename(candidate,target)}
   catch(e){await io.rename(backup,target);throw e}
   try{ctx.relaunch()}catch(e){await io.rename(target,candidate);await io.rename(backup,target);throw e}
   // Delete only the old verified application. Preserve unexpected files on disk.
   try{await tree(backup,mac);await io.rm(stage,{recursive:true,force:true})}catch{}
 }};
}
async function apply(file,ctx){
 ctx.progress?.('preparing');
 const task=await (ctx.prepare|| (process.platform==='win32'?windows:unix))(file,ctx);
 let locked=false,committed=false;
 try{
   await waitIdle(ctx);
   if(ctx.stopped?.()||ctx.engine.closed)throw Error('Update cancelled');
   ctx.lock?.(true);locked=true;
   ctx.progress?.('installing');
   await ctx.engine.shutdown();
   await ctx.engine.tg?.disconnect().catch(()=>{});
   await task.commit();committed=true;
   ctx.finish();
 } catch(e){
   if(locked)ctx.lock?.(false);
   if(ctx.engine.closed&&!committed)ctx.recover?.();
   throw e;
 } finally{if(!committed)await task.abort()}
}
module.exports={apply,windows,unix,tree,active,waitIdle};

