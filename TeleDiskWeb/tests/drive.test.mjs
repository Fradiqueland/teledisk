import test from 'node:test'
import assert from 'node:assert/strict'
import {createDecipheriv,scryptSync,randomBytes} from 'node:crypto'
import {Drive,hash,child,encryptPart,BLOCK} from '../src/drive.js'
import {IndexStore,validate} from '../src/catalog.js'
import {labels,languages} from '../src/i18n.js'
const pass='a secret that stays local'
class Store{
 owner='81_29';history=[];files=new Map()
 async check(){if(this.unsafe)throw Error('unsafe')}
 async latest(head){return head?this.history[0]?.id||0:this.history[0]}
 async save(data){const id=this.history.length+1;this.history.unshift({id,data});return id}
 async recent(){return this.history.slice(0,2).map(x=>x.id)}
 async put(b){const id=this.files.size+1;this.files.set(id,b);return id}
 async *get(pt){const b=this.files.get(pt.msgId);for(let i=0;i<b.length;i+=11539)yield b.slice(i,i+11539)}
}
async function start(){const s=new Store(),d=new Drive(s);await d.refresh();return d}
test('refresh cannot race a write or another refresh, and releases the lock on failure',async()=>{
 const d=await start()
 let release
 const pending=new Promise(r=>{release=r})
 d.remote.latest=async()=>{await pending;throw Error('offline')}
 const updating=d.refresh()
 await assert.rejects(d.refresh(),/busy/)
 await assert.rejects(d.change(i=>i.mkdir('/blocked')),/busy/)
 release();await assert.rejects(updating,/offline/)
 assert.equal(d.busy,false)
 assert.equal(d.index.get('/blocked')==null,true)
})
test('a truncated source never publishes a part, a late cancellation stops the final write',async()=>{
 const d=await start()
 await assert.rejects(d.upload({size:2,slice:()=>new Blob(['x'])},'/partial'),/corrupt/)
 assert.equal(d.remote.files.size,0)
 await d.upload(new File(['A'],'a'),'/complete')
 const stop=new AbortController()
 await assert.rejects(d.read(d.index.get('/complete'),'',()=>stop.abort(),undefined,stop.signal),{name:'AbortError'})
})
test('ten complete locale tables',()=>{
 assert.equal(Object.keys(languages).length,10)
 for(const label of Object.values(labels))for(const lang of Object.keys(languages))assert.ok(label[lang])
})
test('portable file names and path traversal',()=>{
 for(const n of ['..','.','a/b','a\\b','NUL','COM1.txt','name.','x:y','<>',''])assert.throws(()=>child('/',n))
 assert.equal(child('/中文','avó 👋.png'),'/中文/avó 👋.png')
})
test('history, nested copy, move, restore with collision',async()=>{
 const d=await start()
 await d.change(i=>{i.mkdirp('/A/B');i.putFile('/A/B/f',{size:0,parts:[]});i.copy('/A','/C');i.move('/C','/D');i.remove('/D');i.mkdir('/D')})
 const id=Object.keys(d.index.meta.history)[0];await d.change(i=>i.restore(id))
 assert.equal(d.index.stats().files,2);assert.ok(d.index.get('/D (recuperado 1)/B/f'))
 await assert.rejects(()=>d.change(i=>i.copy('/A','/A/B/test')))
 await assert.rejects(()=>d.change(i=>i.restore(id)))
})
test('stale client is stopped and failed save never commits locally',async()=>{
 const d=await start(),e=new Drive(d.remote);await e.refresh()
 await d.change(i=>i.mkdir('/A'));await assert.rejects(()=>e.change(i=>i.mkdir('/B')),/conflict/)
 await e.refresh();d.remote.save=async()=>{throw Error('offline')}
 await assert.rejects(()=>e.change(i=>i.mkdir('/B')),/offline/);assert.equal(e.index.get('/B'),null)
})
test('ownership, unsafe channel and corrupted structure are rejected',async()=>{
 const d=await start();await d.change(i=>i.mkdir('/A'))
 const snap=d.remote.history[0];snap.data.owner='99_55';await assert.rejects(()=>d.refresh(),/conflict/)
 d.remote.unsafe=true;await assert.rejects(()=>d.change(i=>i.mkdir('/B')),/unsafe/)
 const bad=d.index.toJSON();bad.nodes.push({type:'file',size:4,path:'/A/a',parts:[]});assert.throws(()=>validate(bad))
})
test('empty, multipart and version history',async()=>{
 const d=await start()
 for(const size of [0,16*BLOCK+7]){
   const data=randomBytes(size);await d.upload(new File([data],'file'),'/a')
   await d.refresh();const n=d.index.get('/a');assert.equal(n.sha256,hash(data))
   assert.deepEqual(Buffer.from(await (await d.blob(n)).arrayBuffer()),data)
 }
 assert.equal(Object.values(d.index.meta.history)[0].kind,'version')
})
test('Desktop-compatible scrypt + AES-GCM, 1 MiB tags, wrong passphrase and corruption',async()=>{
 const d=await start(),data=randomBytes(BLOCK+502);await d.upload(new File([data],'x'),'/x',pass)
 const n=d.index.get('/x'),pt=n.parts[0],bytes=d.remote.files.get(1),seal=pt.seal
 const key=scryptSync(pass,Buffer.from(seal.salt,'hex'),32,{N:32768,r:8,p:1,maxmem:64*BLOCK})
 const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(seal.nonce+'00000001','hex'))
 decipher.setAuthTag(bytes.slice(-16));assert.deepEqual(Buffer.concat([decipher.update(bytes.slice(BLOCK+16,-16)),decipher.final()]),data.subarray(BLOCK))
 assert.deepEqual(Buffer.from(await (await d.blob(n,pass)).arrayBuffer()),data)
 await assert.rejects(()=>d.blob(n,'wrong secret'),/key/)
 bytes[7]^=1;await assert.rejects(()=>d.blob(n,pass),/key/)
})
test('cancel stays out of catalogue',async()=>{
 const d=await start();await assert.rejects(()=>d.upload(new File(['x'],'x'),'/x','',undefined,AbortSignal.abort()));assert.equal(d.index.stats().files,0)
})

test('zero means unlimited, quotas are per catalogue and checked before the first byte',async()=>{
 let quota=0
 const store=new Store(),d=new Drive(store,()=>quota);await d.refresh()
 const send=(n,path='/a')=>d.upload(new File([new Uint8Array(n)],'a'),path)
 await send(12);quota=10
 await assert.rejects(()=>send(1,'/b'),/quotaExceeded/);assert.equal(store.files.size,1)
 await send(10);assert.equal(d.index.stats().bytes,10)
 await assert.rejects(()=>d.change(i=>i.copy('/a','/b')),/quotaExceeded/)
 await d.change(i=>i.remove('/a'));await send(6,'/b')
 const id=Object.keys(d.index.meta.history).find(k=>d.index.meta.history[k].kind==='trash')
 await assert.rejects(()=>d.change(i=>i.restore(id)),/quotaExceeded/)
 quota=0;await d.change(i=>i.restore(id));assert.equal(d.index.stats().bytes,16)
})

test('same date and size do not hide changed content, hash reads stay bounded and cancellable',async()=>{
 const {sameContent,batchPaths,syncStamp}=await import('../src/drive.js')
 const a=new Uint8Array(BLOCK+11),file=new File([a],'a',{lastModified:1})
 const old={type:'file',size:file.size,mtime:1,sha256:hash(a)},reads=[]
 assert(await sameContent(file,old,undefined,n=>reads.push(n)))
 assert.deepEqual(reads,[BLOCK,file.size]);a[BLOCK]=1
 assert.equal(await sameContent(new File([a],'a',{lastModified:1}),old),false)
 assert.notEqual(syncStamp(old),syncStamp({...old,sha256:hash(a)}))
 const stop=new AbortController()
 await assert.rejects(sameContent(file,old,stop.signal,()=>stop.abort()),{name:'AbortError'})
 assert.throws(()=>batchPaths([file,new File(['x'],'A')],'/',true),/nameCollision/)
 assert.deepEqual(batchPaths([{tdPath:'a/test'},{tdPath:'b/test'}],'/',true),['/a/test','/b/test'])
})
test('cancel during the final remote head check never publishes a previous upload',async()=>{
 const d=await start(),stop=new AbortController()
 let checks=0
 d.remote.latest=async()=>{if(++checks===2)stop.abort();return 0}
 await assert.rejects(d.upload(new File(['ok'],'a'),'/a','',undefined,stop.signal),{name:'AbortError'})
 assert.equal(d.pending,null);assert.equal(d.remote.history.length,0);assert.equal(d.index.get('/a'),null)
})
