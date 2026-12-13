import {openSource,syncStamp} from '../../TeleDiskWeb/src/drive.js'
import {baseOf,parentOf} from '../../TeleDiskWeb/src/catalog.js'
import {native,onRead} from './native.js'

let state
export const mounted=()=>Boolean(state)
export async function unmount(){
 if(!state)return
 state.abort.abort()
 state=null
 await native('unmount')
}
export async function mount(d){
 await d.refresh()
 state={d,abort:new AbortController(),byPath:new Map(),byId:new Map(),cache:new Map()}
 try{await publish()}catch(e){await unmount();throw e}
}
export async function publish(){
 const s=state
 if(!s||s.index===s.d.index)return
 const index=s.d.index
 const byPath=new Map(),byId=new Map(),rows=[]
 for(const n of index.nodes.values()){
   if(n.parts?.some(p=>p.seal))continue
   const old=s.byPath.get(n.path),stamp=syncStamp(n)
   const id=old&&old.stamp===stamp?old.id:crypto.randomUUID()
   byPath.set(n.path,{id,stamp});byId.set(id,n)
 }
 for(const [id,n] of byId)rows.push({id,parent:n.path==='/'?'':byPath.get(parentOf(n.path)).id,
   name:n.path==='/'?'TeleDisk':baseOf(n.path),size:n.size,mtime:n.mtime,dir:n.type==='dir'})
 s.byId=byId;s.byPath=byPath;s.index=index
 for(const id of s.cache.keys())if(!byId.has(id))s.cache.delete(id)
 await native('mount',JSON.stringify(rows))
}
onRead(async({id,offset,count})=>{
 const s=state,n=s?.byId.get(id)
 if(!n||n.type!=='file'||count<1||count>131072||offset<0||offset+count>n.size)throw Error('invalid')
 if(!s.cache.has(id)){
   if(s.cache.size>=2)s.cache.delete(s.cache.keys().next().value)
   s.cache.set(id,openSource(s.d,n,'',s.abort.signal))
 }
 try{
   const source=await s.cache.get(id)
   const out=new Uint8Array(count)
   for(let p=0;p<count;){
     const chunk=await source.read(offset+p,count-p)
     if(!chunk.length)throw Error('corrupt')
     out.set(chunk,p);p+=chunk.length
   }
   if(s!==state||!s.byId.has(id))throw Error('closed')
   return out
 }catch(e){s.cache.delete(id);throw e}
})
