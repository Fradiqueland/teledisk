import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Drive,PART} from '../src/drive.js'
import {crypt,sealed} from '../src/vault.js'
import {IndexStore} from '../src/catalog.js'
test('encrypted catalogue rejects wrong owners, passwords and altered bytes',async()=>{
 const idx=new IndexStore();idx.mkdir('/secret');const doc={...idx.toJSON(),owner:'41_9'}
 const b=await crypt(doc,doc.owner,'sample secret',false)
 assert(sealed(b));assert(!Buffer.from(b).includes('secret'))
 assert.deepEqual(await crypt(b,doc.owner,'sample secret',true),doc)
 await assert.rejects(crypt(b,'42_9','sample secret',true))
 await assert.rejects(crypt(b,doc.owner,'other secret',true))
 b[35]^=1;await assert.rejects(crypt(b,doc.owner,'sample secret',true))
})
test('reselecting after interruption reuses verified Telegram receipts in RAM',async()=>{
 let count=0,doc
 const remote={owner:'41_9',async latest(){return 0},async check(){},async put(){if(++count===2)throw Error('offline');return count},
   async save(d){doc=d;return 4},async recent(){return [4]},async exists(pt){return pt.msgId===1}}
 const d=new Drive(remote);await d.refresh()
 const file=new File([new Uint8Array(PART+1)],'x')
 await assert.rejects(d.upload(file,'/x',''),/offline/);assert(!d.index.get('/x'))
 assert(JSON.stringify(d.pending).length<1024)
 await d.upload(file,'/x','');assert.equal(count,3);assert.equal(d.pending,null)
 assert.deepEqual(doc.nodes.find(n=>n.path==='/x').parts.map(p=>p.msgId),[1,3])
})
