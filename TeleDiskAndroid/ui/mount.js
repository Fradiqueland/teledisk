import {openSource,syncStamp,child,sameContent} from '../../TeleDiskWeb/src/drive.js'
import {baseOf,parentOf,keyOf} from '../../TeleDiskWeb/src/catalog.js'
import {native,onRead} from './native.js'

let state
export const mounted=()=>Boolean(state)
export async function unmount(){
 if(!state)return
 for(const entry of state.cache.values())entry.abort.abort()
 state=null
 await native('unmount')
}
export const writable=()=>Boolean(state?.write)
export async function mount(d,write=false){
 await d.refresh()
 state={d,write,byPath:new Map(),byId:new Map(),cache:new Map()}
 try{await publish()}catch(e){await unmount();throw e}
}
export async function publish(savedPath,savedId){
 const s=state
 if(!s||s.nodes===s.d.index.nodes)return
 const index=s.d.index
 const byPath=new Map(),byId=new Map(),rows=[],hidden=new Set()
 for(const n of index.nodes.values()){
   if(n.parts?.some(p=>p.seal)){
     // Do not let a picker move or trash files the user cannot see.
     for(let p=parentOf(n.path);p!=='/'&&!hidden.has(p);p=parentOf(p))hidden.add(p)
     continue
   }
   const old=s.byPath.get(n.path),stamp=syncStamp(n)
   const id=savedPath===n.path?savedId:old&&old.stamp===stamp?old.id:crypto.randomUUID()
   const revision=old&&old.stamp===stamp?old.revision:crypto.randomUUID()
   byPath.set(n.path,{id,stamp,revision});byId.set(id,n)
 }
 for(const [id,n] of byId)rows.push({id,revision:byPath.get(n.path).revision,parent:n.path==='/'?'':byPath.get(parentOf(n.path)).id,
   protectedChildren:hidden.has(n.path),name:n.path==='/'?'TeleDisk':baseOf(n.path),size:n.size,mtime:n.mtime,dir:n.type==='dir'})
 s.byId=byId;s.byPath=byPath;s.nodes=index.nodes
 if(savedId)s.cache.delete(savedId)
 for(const id of s.cache.keys())if(!byId.has(id))s.cache.delete(id)
 await native('mount',JSON.stringify({rows,write:s.write,owner:s.d.remote.owner}))
}
// A source owns its own cancellation signal. Dropping it releases its small
// memory cache without retaining blocks on a session-long abort listener.
onRead(async({id,offset,count,revision,release})=>{
 const s=state,n=s?.byId.get(id)
 if(release){s?.cache.delete(id);return}
 if(!n||(revision&&s.byPath.get(n.path).revision!==revision)||n.type!=='file'||count<1||count>131072||offset<0||offset+count>n.size)throw Error('invalid')
 if(!s.cache.has(id)){
   if(s.cache.size>=2)s.cache.delete(s.cache.keys().next().value)
   const abort=new AbortController()
   s.cache.set(id,{abort,source:openSource(s.d,n,'',abort.signal)})
 }
 try{
   const source=await s.cache.get(id).source
   const out=new Uint8Array(count)
   for(let p=0;p<count;){
     const chunk=await source.read(offset+p,count-p)
     if(!chunk.length)throw Error('corrupt')
     out.set(chunk,p);p+=chunk.length
   }
   if(s!==state||s.byPath.get(n.path)?.id!==id||(revision&&s.byPath.get(n.path).revision!==revision))throw Error('closed')
   return out
 }catch(e){s.cache.delete(id);throw e}
})

// SAF creates local files before opening the writer. Resolve the parent and
// destination again on close. Drive.change verifies the Telegram head twice.
export async function providerChange(req,signal,progress){
 const s=state,parent=s?.byId.get(req.parent)
 if(!s?.write||parent?.type!=='dir')throw Error('closed')
 if(['move','copy','rename','trash'].includes(req.action)){
   const n=s.byId.get(req.id),from=s.byId.get(req.source)
   if(!n||n.path==='/'||from?.path!==parentOf(n.path)||s.byPath.get(n.path)?.revision!==req.revision||
      syncStamp(s.d.index.get(n.path))!==syncStamp(n))throw Error('conflict')
   if(n.type==='dir'){
     for(const file of s.d.index.nodes.values()){
       if(keyOf(file.path).startsWith(keyOf(n.path)+'/')&&file.parts?.some(p=>p.seal))throw Error('key')
     }
   }
   if(req.action==='trash'){
     await s.d.change(index=>index.remove(n.path),signal)
     await publish()
     return req.id
   }
   const target=child(parent.path,req.name)
   if(req.action==='rename'&&req.source!==req.parent)throw Error('invalid')
   if(s.d.index.get(target)&&(req.action==='copy'||keyOf(target)!==keyOf(n.path)))throw Error('nameCollision')
   await s.d.change(idx=>idx[req.action==='copy'?'copy':'move'](n.path,target,false),signal)
   await publish()
   return s.byPath.get(target).id
 }
 const path=child(parent.path,req.name),old=s.d.index.get(path)
 if(req.action==='mkdir'){
   await s.d.change(index=>index.mkdir(path),signal)
   await publish()
   return s.byPath.get(path).id
 }
 if(req.action!=='save'||!Number.isSafeInteger(req.size)||req.size<0)throw Error('invalid')
 if(req.fresh){
   if(old||s.byId.has(req.id))throw Error('nameCollision')
 }else if(!old||old.type!=='file'||s.byId.get(req.id)!==old||old.parts.some(p=>p.seal)){
   throw Error('conflict')
 }
 const file={size:req.size,slice:(start,limit)=>({async arrayBuffer(){
   const end=Math.min(limit,req.size),out=new Uint8Array(end-start)
   for(let offset=start;offset<end;){
     signal.throwIfAborted()
     const count=Math.min(196608,end-offset)
     const raw=atob(await native('draftRead',JSON.stringify({
       owner:s.d.remote.owner,token:req.token,offset,count
     })))
     if(raw.length!==count)throw Error('corrupt')
     for(let i=0;i<count;i++)out[offset-start+i]=raw.charCodeAt(i)
     offset+=count
   }
   return out.buffer
 }})}
 if(old&&await sameContent(file,old,signal))return req.id
 try{await s.d.upload(file,path,'',progress,signal)}
 finally{s.d.pending=null}
 await publish(path,req.id)
 return req.id
}
