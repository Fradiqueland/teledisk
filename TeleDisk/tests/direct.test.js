'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Readable}=require('node:stream'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {sample}=require('./fixture.cjs'),D=require('../src/direct'),{upload}=require('../src/files');
const {PART_SIZE}=require('../src/webdav'),{action}=require('../src/snapshot');
const {Mounter}=require('../src/mount');
const bytes=()=>crypto.randomBytes(PART_SIZE+31);
test('direct upload backpressure, no staging, integrity, preview RAM only',async t=>{
 const {e,dispose}=await sample();t.after(dispose);
 const a=bytes();let sends=0;
 async function *source(){yield a.subarray(0,PART_SIZE);assert.equal(sends,1);yield a.subarray(PART_SIZE)}
 e.tg.uploadFile=async data=>{
  assert(Buffer.isBuffer(data));assert(data.length<=16*1024*1024);
  assert.equal(fs.existsSync(e.server.tmpDir),false);
  assert.equal(fs.existsSync(e.mounter.cacheDir),false);
  assert(!e.index.get('/direct'));return {msgId:++sends,size:data.length}
 };
 const digest=await e.server.ingest(Readable.from(source(),{highWaterMark:0}),'/direct',a.length);
 assert.equal(sends,2);assert.equal(digest,crypto.createHash('sha256').update(a).digest('hex'));
 assert.equal(Object.keys(e.config.pendingParts).length,0);
 const ram=new D.MemoryPreview(8);await ram.gravar('a',0,Buffer.from('123456'));await ram.gravar('b',0,Buffer.from('789'));
 assert.equal(ram.info().bytes,3);assert(!await ram.ler('a',0));await ram.limpar();assert.equal(ram.info().bytes,0)
});
test('resume from unchanged original, reuse only confirmed Telegram parts, never store bytes',async t=>{
 const {e,local,dispose}=await sample();t.after(dispose);
 const file=path.join(local,'resume.bin'),a=bytes();fs.writeFileSync(file,a);
 let attempts=0;const sent=[];
 e.tg.uploadFile=async b=>{attempts++;if(attempts===2)throw Error('offline');sent.push(b.length);return {msgId:attempts,size:b.length}};
 e.tg.mensagensExistem=async(ref,ids)=>ids.map(id=>id===1);
 await assert.rejects(upload(e,'/',file),/offline/);assert(!e.index.get('/resume.bin'));
 const saved=JSON.stringify(e.config.pendingParts);assert(saved.length<2000);
 e.config.pendingParts=JSON.parse(saved);await D.recover(e);
 assert.deepEqual(sent,[PART_SIZE,31]);assert.equal(e.index.get('/resume.bin').size,a.length);
 assert.equal(Object.keys(e.config.pendingParts).length,0)
});
test('resume skips modified originals and excludes cancelled transfers',async t=>{
 const {e,local,dispose}=await sample();t.after(dispose);
 const file=path.join(local,'changed.bin');fs.writeFileSync(file,'before');
 let calls=0;e.tg.uploadFile=async()=>{calls++;throw Error('offline')};
 await assert.rejects(upload(e,'/',file),/offline/);fs.writeFileSync(file,'after');
 await D.recover(e);assert.equal(calls,1);assert(!e.index.get('/changed.bin'));
 e.tg.uploadFile=async()=>{e.server.control.action([...e.server.active.values()][0],'cancel');return {msgId:2}};
 await assert.rejects(upload(e,'/',file),{code:'ECANCELED'});assert.equal(Object.keys(e.config.pendingParts).length,0)
});
test('expired scratch cleaned, unknown files and unconfirmed cached uploads retained',async t=>{
 const {e,dispose}=await sample();t.after(dispose);
 const dir=e.server.tmpDir;fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,crypto.randomUUID()+'.part');fs.writeFileSync(file,'discard');fs.utimesSync(file,1,1);
 const other=path.join(dir,'my.part');fs.writeFileSync(other,'other');
 const dir2=path.join(e.mounter.cacheDir,'vfs','teledisk');fs.mkdirSync(dir2,{recursive:true});
 fs.writeFileSync(path.join(dir2,'new'),'pending');
 fs.writeFileSync(path.join(dir2,'ok'),'ok');
 await e.server.ingest(Readable.from(['ok']),'/ok',2);await e.backupNow();
 const info=await D.inspect(e,true);
 assert.equal(info.protected,7);assert(fs.existsSync(other));assert(!fs.existsSync(file));
 assert(!fs.existsSync(path.join(dir2,'ok')));assert(fs.existsSync(path.join(dir2,'new')))
});
test('failed replacement cannot be deleted by WebDAV rollback',async t=>{
 const {e,dispose}=await sample();t.after(dispose);
 await e.server.ingest(Readable.from(['ok']),'/keep',2);await e.server.listen();
 const url='http://127.0.0.1:'+e.server.port+'/keep',headers={authorization:'Bearer '+e.server.token};
 e.tg.uploadFile=async()=>{throw Error('offline')};
 const r=await fetch(url,{method:'PUT',headers,body:'replace'});assert(!r.ok);
 assert.equal((await fetch(url,{method:'DELETE',headers})).status,423);
 assert.equal(e.index.get('/keep').size,2)
});
test('encrypted export and non-destructive import, wrong key rejected',async t=>{
 const {e,local,dispose}=await sample();t.after(dispose);
 e.tg.catalogPass='index passphrase';
 await e.server.ingest(Readable.from(['ok']),'/secret-name',2);
 const file=path.join(local,'index.tdc'),dlg={showSaveDialog:async()=>({filePath:file}),showOpenDialog:async()=>({filePaths:[file]})};
 await action(e,'exportIndex',dlg);assert(!fs.readFileSync(file).includes('secret-name'));
 await assert.rejects(action(e,'importIndex',dlg,null,'wrong-password'),/key/);
 await action(e,'importIndex',dlg);assert.equal(e.index.stats().files,2);assert(e.index.get('/secret-name'))
});
test('diskless VFS stats do not require diskCache and block early unmount',async()=>{
 const m=new Mounter({log:()=>{}});m.proc={exitCode:0,kill:()=>true};m.mode='rclone';
 m.os.sleep=async()=>{};let checks=0;
 m.rc=async method=>method==='vfs/stats'?{fs:'teledisk:',metadataCache:{}}:{transferring:++checks===1?[{}]:[]};
 await m.unmount();assert.equal(checks,3)
});


test('retoma cifrada confirma etiquetas GCM sem bloquear o ciclo de eventos',async t=>{
 const {e,dispose}=await sample();t.after(dispose);
 const f={size:1048577,sha256:'b'.repeat(64),msgId:28,seal:{salt:'a'.repeat(32),nonce:'1'.repeat(16)}};
 const init=()=>D.checkpoint(e,'/a',undefined,null,'sample secret',{},{});let tick=false;
 setImmediate(()=>{tick=true});
 const one=await init();assert(tick);one.record(0,f);
 const two=await init();
 e.tg.mensagensExistem=async(ref,ids,sizes)=>{assert.deepEqual(sizes,[1048577+32]);return [true]};
 assert.equal(await two.reuse(0,f),f);two.done()
});
