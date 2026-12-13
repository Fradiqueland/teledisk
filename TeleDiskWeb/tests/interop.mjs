// Run from a checkout containing both clients. Only Telegram transport is simulated.
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {Readable,Writable} from 'node:stream'
import {sample} from '../../TeleDisk/tests/fixture.cjs'
import {Drive,hash,BLOCK} from '../src/drive.js'

test('Desktop → Web → Desktop on one private catalogue, encrypted, multipart, restore and stale writer',async t=>{
 const {e,blocks,backups,dispose}=await sample()
 t.after(dispose)
 assert.equal(e.tg.owner,'42_7')
 const remote={
   owner:e.tg.owner,async check(){},
   async latest(head){const id=backups.length;return head?id:id?{id,data:structuredClone(backups.at(-1))}:null},
   async recent(){return backups.map((_,i)=>backups.length-i).slice(0,2)},
   async save(doc){return backups.push(structuredClone(doc))},
   async put(chunk){return blocks.push(Buffer.from(chunk))},
   async *get(pt){yield blocks[pt.msgId-1]}
 }
 e.tg.findLatestIndex=async known=>known&&known===backups.length?{igual:true,msgId:known}:backups.length?{msgId:backups.length,data:structuredClone(backups.at(-1))}:null
 const pass='interop test passphrase'
 e.server.encrypt=true;e.server.password=pass
 const bytes=randomBytes(BLOCK+37),p='/Relatório 文档.bin'
 await e.server.ingest(Readable.from([bytes]),p,bytes.length)
 await e.backupNow()
 const web=new Drive(remote);await web.refresh()
 const n=web.index.get(p);assert.ok(n.parts[0].seal)
 assert.deepEqual(Buffer.from(await (await web.blob(n,pass)).arrayBuffer()),bytes)
 const second=randomBytes(16*BLOCK+17)
 await web.upload(new File([second],'Demo.bin'),'/Demo.bin',pass)
 assert.equal(web.index.get('/Demo.bin').parts.length,2)
 assert.equal(await e.buscarMudancas(),true)
 const result=[]
 assert.equal(await e.server.exportTo('/Demo.bin',new Writable({write(chunk,enc,cb){result.push(Buffer.from(chunk));cb()}})),hash(second))
 assert.deepEqual(Buffer.concat(result),second)
 e.index.commit(()=>e.index.remove(p));await e.backupNow()
 await assert.rejects(web.change(idx=>idx.mkdir('/stale')),/conflict/)
 await web.refresh();assert.ok(!web.index.get(p))
 const item=Object.values(web.index.meta.history).find(x=>x.path===p)
 await web.change(idx=>idx.restore(item.id));await e.buscarMudancas()
 assert.equal(e.index.get(p).sha256,hash(bytes))
 assert.equal(e.index.get('/Demo.bin').sha256,hash(second))
})

test('sealed catalogue Desktop to Web and Web to Desktop',async()=>{
 const web=await import('../src/vault.js')
 const desktop=(await import('../../TeleDisk/src/vault.js')).default
 const doc={owner:'112_78',description:'Relatório diário'},key='testing the vault'
 for(const [a,b] of [[web,desktop],[desktop,web]]){
   const bytes=await a.crypt(doc,doc.owner,key,false)
   assert.deepEqual(await b.crypt(bytes,doc.owner,key,true),doc)
 }
})
