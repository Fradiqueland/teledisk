import test from 'node:test'
import assert from 'node:assert/strict'
import {openSource,hash,BLOCK,encryptPart} from '../src/drive.js'
import {randomBytes} from 'node:crypto'
const pass='private example phrase'
test('encrypted random reads align GCM tags, reject tampering, honour cancellation',async()=>{
 const plain=randomBytes(BLOCK*2+7),{bytes,seal}=await encryptPart(plain,pass)
 const node={size:plain.length,parts:[{size:plain.length,seal,sha256:hash(plain)}]}
 const d={remote:{async check(){},async segment(pt,pos,n){return bytes.slice(pos,pos+n)}}}
 const c=new AbortController()
 const source=await openSource(d,node,pass,c.signal)
 for(const offset of [BLOCK*2+3,0,BLOCK+8,1]){
   const data=await source.read(offset,100)
   assert.deepEqual(Buffer.from(data),plain.subarray(offset,offset+100))
 }
 await assert.rejects(openSource(d,node,'invalid passphrase',c.signal),/key/)
 bytes[0]^=1
 await assert.rejects(openSource(d,node,pass,c.signal),/key/)
 c.abort()
 await assert.rejects(source.read(0,1),{name:'AbortError'})
})
test('seek past 4 GiB touches only the requested block',async()=>{
 const parts=Array.from({length:350},(_,i)=>({msgId:i+1,size:16*BLOCK}))
 const calls=[]
 const d={remote:{async check(){},async segment(pt,pos,n){calls.push([pt.msgId,pos,n]);return new Uint8Array(n)}}}
 const s=await openSource(d,{size:350*16*BLOCK,parts},'',new AbortController().signal)
 assert.equal((await s.read(4500*BLOCK+2,200)).length,200)
 assert.deepEqual(calls,[[282,4*BLOCK,BLOCK]])
 await assert.rejects(s.read(-1,2),/corrupt/)
 await assert.rejects(s.read(s.size,1),/corrupt/)
 await assert.rejects(s.read(0,BLOCK+1),/corrupt/)
})

test('a transferred range cannot detach or disclose adjacent bytes of the cached preview',async()=>{
 const data=Buffer.from([1,2,3,4]),c=new AbortController()
 let reads=0
 const d={remote:{async check(){},async segment(){reads++;return data}}}
 const src=await openSource(d,{size:4,parts:[{size:4}]},'',c.signal)
 const range=await src.read(1,2)
 assert.equal(range.buffer.byteLength,2)
 structuredClone(range,{transfer:[range.buffer]})
 assert.deepEqual([...await src.read(0,4)],[1,2,3,4]);assert.equal(reads,1)
 c.abort();await assert.rejects(src.read(0,1),{name:'AbortError'})
})
