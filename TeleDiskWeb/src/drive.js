import {IndexStore,validate,assertPath,parentOf,baseOf,keyOf} from './catalog.js'
import {sha256} from '@noble/hashes/sha2.js'
import {scryptAsync} from '@noble/hashes/scrypt.js'
import {bytesToHex as hex,hexToBytes as unhex} from '@noble/hashes/utils.js'
export const utf=new TextEncoder(), decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b)
export const hash=b=>hex(sha256(b)), random=n=>crypto.getRandomValues(new Uint8Array(n))
export const child=(dir,name)=>{
  if(!name||name.includes('/')||!name.trim())throw Error('invalid')
  return assertPath((dir==='/'?'':dir)+'/'+name)
}
export const BLOCK=1048576, PART=16*BLOCK
const fail=()=>{throw Error('corrupt')}
async function key(pass,salt){
  if(!pass||pass.length<10)throw Error('key')
  const b=await scryptAsync(utf.encode(pass),unhex(salt),{N:32768,r:8,p:1,dkLen:32,maxmem:64*BLOCK})
  try{return await crypto.subtle.importKey('raw',b,'AES-GCM',false,['encrypt','decrypt'])}finally{b.fill(0)}
}
function block(k,nonce,i,bytes,method){
  const iv=new Uint8Array(12);iv.set(unhex(nonce));new DataView(iv.buffer).setUint32(8,i)
  return crypto.subtle[method]({name:'AES-GCM',iv},k,bytes).then(b=>new Uint8Array(b))
}
export async function encryptPart(data,pass){
  const seal={salt:hex(random(16)),nonce:hex(random(8))},k=await key(pass,seal.salt)
  const out=new Uint8Array(data.length+16*Math.ceil(data.length/BLOCK))
  for(let off=0,i=0;off<data.length;off+=BLOCK,i++){
    out.set(await block(k,seal.nonce,i,data.subarray(off,off+BLOCK),'encrypt'),off+16*i)
  }
  return {bytes:out,seal}
}
async function* unpack(pt,source,pass){
  const s=pt.seal,k=s&&await key(pass,s.salt)
  let left=pt.size,i=0,pos=0
  const buf=new Uint8Array(BLOCK+16)
  for await(const bytes of source){
    for(let off=0;off<bytes.length;){
      if(left<=0)fail()
      const n=Math.min(left,BLOCK),want=n+(s?16:0),take=Math.min(bytes.length-off,want-pos)
      buf.set(bytes.subarray(off,off+take),pos);pos+=take;off+=take
      if(pos===want){
        try{yield s?await block(k,s.nonce,i,buf.subarray(0,want),'decrypt'):buf.slice(0,n)}
        catch{throw Error('key')}
        left-=n;pos=0;i++
      }
    }
  }
  if(left||pos)fail()
}
// Compare bounded slices even when the editor preserves size and modification time.
export async function sameContent(file,old,signal,onCheck=()=>{}){
 if(!old?.sha256||old.type!=='file'||old.size!==file.size)return false
 const digest=sha256.create()
 signal?.throwIfAborted()
 for(let off=0;off<file.size;off+=BLOCK){
   const b=new Uint8Array(await file.slice(off,off+BLOCK).arrayBuffer())
   signal?.throwIfAborted()
   if(b.length!==Math.min(BLOCK,file.size-off))fail()
   digest.update(b)
   onCheck(off+b.length)
   signal?.throwIfAborted()
 }
 return hex(digest.digest())===old.sha256.toLowerCase()
}

// Only keep fingerprints for the lifetime of a directory watch.
export function syncStamp(node){
 return node?JSON.stringify([node.type,node.size,node.mtime,node.sha256,node.parts?.map(p=>p.msgId)]):null
}
export function batchPaths(list,dir,tree){
 const names=new Set()
 return list.map(file=>{
   const full=(file.webkitRelativePath&&tree?file.webkitRelativePath:file.tdPath||file.name).split('/').reduce(child,dir)
   const k=keyOf(full)
   if(names.has(k))throw Error('nameCollision')
   names.add(k)
   return full
 })
}
export class Drive {
  constructor(remote,limitBytes=()=>0){this.limitBytes=limitBytes;this.remote=remote;this.head=0;this.index=new IndexStore();this.opened=false;this.busy=false}
  async refresh(){
    if(this.busy)throw Error('busy')
    this.busy=true
    try{
      await this.remote.check()
      const snapshot=await this.remote.latest()
      if(!snapshot&&this.head)throw Error('conflict')
      if(snapshot){
        if(snapshot.id<this.head||snapshot.data.owner!==this.remote.owner)throw Error('conflict')
        this.index.fromJSON(snapshot.data);this.head=snapshot.id
      }
      this.opened=true
    }finally{this.busy=false}
  }
  checkGrowth(before,after){
    // Count live files only. An over-limit account can still shrink or rename files.
    const limit=this.limitBytes()
    if(limit>0&&after>limit&&after>before)throw Error('quotaExceeded')
  }
  async change(fn,signal){
    if(!this.opened||this.busy)throw Error('busy')
    this.busy=true
    const run=async()=>{
      signal?.throwIfAborted()
      await this.remote.check()
      const head=this.head
      const verify=async()=>{if((await this.remote.latest(true))!==head)throw Error('conflict')}
      await verify()
      signal?.throwIfAborted()
      const next=new IndexStore();next.fromJSON(this.index.toJSON())
      const result=await fn(next)
      if(next.rev===this.index.rev)return result
      this.checkGrowth(this.index.stats().bytes,next.stats().bytes)
      const doc={...next.toJSON(),owner:this.remote.owner};validate(doc)
      await this.remote.check();await verify()
      // Last cancellable point. Once sent, always reconcile the Telegram receipt.
      signal?.throwIfAborted()
      const id=await this.remote.save(doc)
      // Compare the immediate predecessor too, to detect another writer during publication.
      const chain=await this.remote.recent()
      if(chain[0]!==id||(chain[1]||0)!==head){this.opened=false;throw Error('conflict')}
      this.index=next;this.head=id;return result
    }
    try{return await (globalThis.navigator?.locks?navigator.locks.request('td-'+this.remote.owner,run):run())}
    finally{this.busy=false}
  }
  async upload(file,path,pass,progress=()=>{},signal){
    assertPath(path)
    const prior=this.pending
    const matched=prior&&prior.path===path&&prior.head===this.head&&prior.pass===pass&&prior.size===file.size
    const pending={path,head:this.head,pass,size:file.size,parts:matched?prior.parts:[]}
    try{return await this.change(async idx=>{
      this.pending=pending
      if(idx.get(parentOf(path))?.type!=='dir'||idx.get(path)?.type==='dir')throw Error('invalid')
      const used=idx.stats().bytes
      this.checkGrowth(used,used-(idx.get(path)?.size??0)+file.size)
      const digest=sha256.create(),parts=[]
      for(let off=0;off<file.size;off+=PART){
        signal?.throwIfAborted()
        const data=new Uint8Array(await file.slice(off,off+PART).arrayBuffer())
        if(data.length!==Math.min(PART,file.size-off))fail()
        digest.update(data)
        const sha=hash(data),i=parts.length,old=pending.parts[i]
        if(old&&old.sha256===sha&&old.size===data.length&&await this.remote.exists?.(old)){
          parts.push(old)
        }else{
          const {bytes,seal}=pass?await encryptPart(data,pass):{bytes:data}
          signal?.throwIfAborted()
          let msgId
          for(let retry=0;;retry++){
            try{msgId=await this.remote.put(bytes,signal);break}
            catch(err){
              signal?.throwIfAborted()
              if(retry>=2||!/network|disconnected|timed? ?out|fetch failed|ECONNRESET/i.test(err.message))throw err
              await new Promise(r=>setTimeout(r,1000*(retry+1)))
              signal?.throwIfAborted()
            }
          }
          if(!Number.isSafeInteger(msgId)||msgId<1)fail()
          const pt={msgId,size:data.length,sha256:sha,...(seal?{seal}:{})}
          pending.parts.length=i;pending.parts.push(pt);parts.push(pt)
        }
        progress((off+data.length)/file.size)
      }
      signal?.throwIfAborted()
      idx.putFile(path,{size:file.size,parts,sha256:hex(digest.digest()),mtime:file.lastModified??Date.now()})
    },signal).then(r=>{this.pending=null;return r})}
    finally{if(signal?.aborted&&this.pending===pending)this.pending=null}
  }
  async read(node,pass,write,progress=()=>{},signal){
    signal?.throwIfAborted()
    await this.remote.check()
    const all=sha256.create();let n=0
    for(const part of node.parts){
      signal?.throwIfAborted()
      const sha=sha256.create()
      for await(const b of unpack(part,this.remote.get(part,signal),pass)){
        signal?.throwIfAborted();sha.update(b);all.update(b);n+=b.length;await write(b);progress(n/node.size)
      }
      if(part.sha256&&hex(sha.digest())!==part.sha256.toLowerCase())fail()
    }
    signal?.throwIfAborted()
    if(n!==node.size||node.sha256&&hex(all.digest())!==node.sha256.toLowerCase())fail()
  }
  async blob(node,pass,progress,signal){
    const chunks=[];await this.read(node,pass,b=>{chunks.push(b)},progress,signal)
    return new Blob(chunks)
  }
}

// Per-open source. Only a small working set is retained, never a whole-file Blob.
export async function openSource(d,node,pass,signal){
 const {remote}=d
 signal.throwIfAborted()
 await remote.check()
 signal.throwIfAborted()
 const offsets=[];let size=0
 for(const part of node.parts){offsets.push(size);size+=part.size}
 if(size!==node.size||!Number.isSafeInteger(size))fail()
 const blocks=new Map(),keys=new Map()
 signal.addEventListener('abort',()=>{blocks.clear();keys.clear()},{once:true})
 function cached(map,id,fn,max){
   if(!map.has(id)){
     const p=fn().catch(e=>{if(map.get(id)===p)map.delete(id);throw e})
     map.set(id,p)
     if(map.size>max)map.delete(map.keys().next().value)
   }
   return map.get(id)
 }
 async function read(pos,count){
   signal.throwIfAborted()
   if(!Number.isSafeInteger(pos)||!Number.isSafeInteger(count)||pos<0||pos>=size||count<1||count>BLOCK)fail()
   let lo=0,hi=offsets.length
   while(lo+1<hi){const mid=Math.floor((lo+hi)/2);if(offsets[mid]<=pos)lo=mid;else hi=mid}
   const part=node.parts[lo],within=pos-offsets[lo],i=Math.floor(within/BLOCK)
   const start=i*BLOCK,len=Math.min(BLOCK,part.size-start),seal=part.seal
   const data=await cached(blocks,lo+':'+i,async()=>{
     let b=await remote.segment(part,start+(seal?16*i:0),len+(seal?16:0),signal)
     signal.throwIfAborted()
     if(seal){
       const k=await cached(keys,lo,()=>key(pass,seal.salt),3)
       signal.throwIfAborted()
       try{b=await block(k,seal.nonce,i,b,'decrypt')}catch{throw Error('key')}
     }
     if(b.length!==len||(start===0&&len===part.size&&part.sha256&&hash(b)!==part.sha256.toLowerCase()))fail()
     return b
   },4)
   signal.throwIfAborted()
   return new Uint8Array(data.subarray(within-start,within-start+count))
 }
 if(size&&node.parts[0]?.seal)await read(0,1)
 return {size,read}
}
