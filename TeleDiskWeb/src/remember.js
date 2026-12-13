// Only the encrypted Telegram authorization is persisted. A non-exportable
// browser key and an authenticated, per-user server factor are both required.
import {api} from './api.js'
const utf=new TextEncoder(),name='td-remember-v1'
export function supported(){
 try{return !!(globalThis.indexedDB&&navigator.locks&&crypto.subtle&&crypto.randomUUID)}catch{return false}
}
async function store(mode,run){
 const db=await new Promise((resolve,reject)=>{
   const req=indexedDB.open(name,1)
   req.onupgradeneeded=()=>req.result.createObjectStore('sessions',{keyPath:'id'}).createIndex('account','account')
   req.onerror=()=>reject(req.error)
   req.onsuccess=()=>resolve(req.result)
 })
 try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction('sessions',mode)
   tx.onabort=()=>reject(tx.error||Error('storage'))
   const req=run(tx.objectStore('sessions'))
   tx.oncomplete=()=>resolve(req?.result)
 })}finally{db.close()}
}
const list=account=>store('readonly',s=>s.index('account').getAll(String(account)))
export const forget=id=>store('readwrite',s=>s.delete(id))
export async function forgetAll(account){
 if(!supported())return
 await store('readwrite',s=>{
   const req=s.index('account').openKeyCursor(String(account))
   req.onsuccess=()=>{const c=req.result;if(c){s.delete(c.primaryKey);c.continue()}}
 })
}
async function claim(id,wait=false){
 let release
 const held=new Promise(resolve=>{release=resolve})
 return new Promise((resolve,reject)=>{
   // Closing a tab and releasing its Web Lock are separate browser events.
   // Only an explicit retry queues for a handover, never steal a live lock.
   const ctrl=new AbortController()
   const timer=wait?setTimeout(()=>ctrl.abort(),3000):null
   navigator.locks.request(name+':'+id,wait?{signal:ctrl.signal}:{ifAvailable:true},lock=>{
     clearTimeout(timer)
     if(!lock){resolve(null);return}
     resolve(release);return held
   }).catch(err=>{
     clearTimeout(timer)
     if(ctrl.signal.aborted)resolve(null)
     else reject(err)
   })
 })
}
async function serverKey(account,id){
 const r=await api('deviceKey',{id})
 if(String(r.account)!==account||!/^[a-f0-9]{64}$/.test(r.factor))throw Error('expired')
 return crypto.subtle.importKey('raw',Uint8Array.from(r.factor.match(/../g),x=>parseInt(x,16)),'AES-GCM',false,['encrypt','decrypt'])
}
function params({account,id,iv}){
 return {name:'AES-GCM',iv,additionalData:utf.encode([name,account,id].join(':'))}
}
export async function remember(account,remote,apiId,apiHash,valid){
 const id=crypto.randomUUID(),release=await claim(id)
 if(!release)throw Error('busy')
 try{
   const entry={id,account:String(account),iv:crypto.getRandomValues(new Uint8Array(12))}
   const key=await serverKey(entry.account,id)
   entry.local=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
   const plain=utf.encode(JSON.stringify({apiId,apiHash,session:await remote.client.exportSession(),user:remote.id,owner:remote.owner}))
   const p=params(entry)
   const inner=await crypto.subtle.encrypt(p,key,plain)
   entry.body=await crypto.subtle.encrypt(p,entry.local,inner)
   if(!valid())throw Error('cancelled')
   await store('readwrite',s=>s.add(entry))
   if(!valid()){await forget(id);throw Error('cancelled')}
   remote.saved={id,release}
 }catch(e){release();throw e}
}
export async function savedSessions(account){
 if(!supported())return []
 return (await list(account)).map(({id})=>id)
}
export async function unlock(account,id,wait=false){
 const release=await claim(id,wait)
 if(!release)throw Error('busy')
 try{
   const entry=await store('readonly',s=>s.get(id))
   if(!entry||entry.account!==String(account))throw Error('cancelled')
   const key=await serverKey(entry.account,id),p=params(entry)
   const inner=await crypto.subtle.decrypt(p,entry.local,entry.body)
   const plain=await crypto.subtle.decrypt(p,key,inner)
   return {data:JSON.parse(new TextDecoder().decode(plain)),saved:{id,release}}
 }catch(e){release();throw e}
}
