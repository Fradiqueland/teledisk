'use strict'
// Windows only. Real WinFsp, local WebDAV, synthetic bytes and no Telegram session.
const path=require('node:path'),fs=require('node:fs'),fsp=fs.promises
const crypto=require('node:crypto'),os=require('node:os'),assert=require('node:assert/strict')
const {DriveServer}=require('../src/webdav'),{IndexStore}=require('../src/index-store'),{Mounter,freeLetters}=require('../src/mount')
const sleep=n=>new Promise(r=>setTimeout(r,n))
const size=93718826,M=1024*1024
async function test(){
 const letter=(await freeLetters()).find(l=>l==='Q')
 if(!letter||process.platform!=='win32')throw Error('Requires Windows, WinFsp and an unused Q: drive')
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'td-stream-'))
 const index=new IndexStore(path.join(dir,'index.json')),data=[]
 const srv=new DriveServer({index,tmpDir:dir,storage:{
   async uploadFile(b){data.push(Buffer.from(b));return {msgId:data.length,size:b.length}},
   async *readRange(p,s,e){yield data[p.msgId-1].subarray(s,e+1)}
 }})
 const rclonePath=process.env.TD_RCLONE||path.resolve(__dirname,'../../Distribuicao/TeleDisk-'+require('../package.json').version+'/resources/vendor/rclone.exe')
 const m=new Mounter({rclonePath,cacheDir:dir,log:console.log})
 try{
   await srv.listen()
   await m.mount({letter,port:srv.port,token:srv.token,server:srv})
   const b=crypto.randomBytes(size)
   const verify=async name=>{
     for(let i=0;i<80&&!index.get('/'+name);i++)await sleep(100)
     assert.equal(index.get('/'+name)?.size,size)
     assert.equal(index.get('/'+name).sha256,crypto.createHash('sha256').update(b).digest('hex'))
     assert((await fsp.readFile('Q:\\'+name)).equals(b))
   }
   async function broken(name,preallocate){
     const h=await fsp.open('Q:\\'+name,'wx')
     try{
       if(preallocate)await h.truncate(size)
       await h.write(b,0,M,0)
       if(!preallocate)await h.write(b,2*M,M,2*M)
     }finally{await h.close().catch(()=>{})}
   }
   await broken('gap.mp4',false)
   await broken('partial.mp4',true)
   const h=await fsp.open('Q:\\order.mp4','wx')
   try{
     await h.truncate(size)
     await h.write(b,0,M,0)
     await h.write(b,2*M,M,2*M)
     await h.write(b,M,M,M)
     for(let i=3*M;i<size;i+=M)await h.write(b,i,Math.min(M,size-i),i)
   }finally{await h.close()}
   await verify('order.mp4')
   await fsp.writeFile(path.join(dir,'source.mp4'),b)
   await fsp.copyFile(path.join(dir,'source.mp4'),'Q:\\copy.mp4',fs.constants.COPYFILE_EXCL)
   await verify('copy.mp4')
   assert(!index.get('/gap.mp4')&&!index.get('/partial.mp4'))
   console.log('PASS WinFsp copy and reordered blocks, 93718826 bytes, SHA-256 and byte comparison, no incomplete entries')
 }finally{
   if(m.proc)await m.unmount()
   await srv.close()
   if(path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('td-stream-'))await fsp.rm(dir,{recursive:true,force:true,maxRetries:4})
 }
}
test().catch(e=>{console.error(e);process.exitCode=1})
