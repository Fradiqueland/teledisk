import {native,onControl} from './native.js'
import {mobile} from './mobile.js'
import {$,T} from '../../TeleDiskWeb/src/view.js'
import {BLOCK} from '../../TeleDiskWeb/src/drive.js'

export const defaults={background:true,automatic:true,wifi:true,charging:false,reconnect:true,notify:true}
export const prefs={...defaults}
let job
export const networkError=e=>/network|disconnected|timed? ?out|timeout|fetch failed|ECONNRESET|websocket|offline/i.test(e.message)
export async function setup(scheduled){
 onControl(action=>{
   if(action==='scheduled'){scheduled();return}
   if(!job)return
   if(action==='online'){if(job.waiting)job.wake?.();return}
   if(action==='restricted'){job.restricted=true;status();return}
   if(action==='cancel'&&!job.controls)return
   if(['cancel','timeout','interrupted'].includes(action)){
     job.controller.abort();return
   }
   if(action==='pause'||action==='resume')toggle(action==='pause')
 })
 $('#pause').onclick=()=>toggle(!job?.paused)
 Object.assign(prefs,JSON.parse(await native('preferences')||'{}'))
 await native('engineReady')
}
function toggle(paused){
 if(!job||!job.controls)return
 job.paused=paused
 status()
 job.wake?.()
}
function message(){
 const label=job.paused?mobile('paused'):job.waiting?mobile(job.waiting):T(job.type)
 return {label,pause:mobile('pause'),resume:mobile('continue'),cancel:T('cancel'),
   percent:job.percent,paused:job.paused,waiting:Boolean(job.waiting),controls:job.controls,
   background:prefs.background,notify:prefs.notify}
}
function status(){
 const state=message()
 $('#pause').textContent=job.paused?mobile('continue'):mobile('pause')
 $('#pause').hidden=!job.controls
 $('#stop').hidden=!job.controls
 $('#progress span').textContent=(job.restricted?mobile('restricted')+' · ':'')+
   (job.paused||job.waiting?state.label:job.name||state.label)
 native('jobStatus',JSON.stringify(state)).catch(()=>{})
}
export function progress(name,fraction){
 if(!job)return
 const p=fraction==null?-1:Math.round(fraction*100)
 if(job.name===name&&p===job.percent)return
 job.percent=p;job.name=name
 if(job.paused||job.waiting||job.restricted||Date.now()-job.last>500||p===100){
   job.last=Date.now();status()
 }
}
function sleep(ms,signal){
 return new Promise((resolve,reject)=>{
   function done(){
     signal.removeEventListener('abort',done)
     if(job?.wake===done)job.wake=null
     if(signal.aborted)reject(signal.reason)
     else resolve()
   }
   job.wake=done
   signal.addEventListener('abort',done,{once:true})
   if(ms)native('delay',String(ms)).then(done,done)
   if(signal.aborted)done()
 })
}
export async function gate(){
 const current=job
 if(!current)return
 const signal=current.controller.signal
 for(;;){
   signal.throwIfAborted()
   if(current.paused){await sleep(0,signal);continue}
   const condition=await native('conditions',current.type)
   signal.throwIfAborted()
   if(current.paused)continue
   if(!condition)break
   if(condition!=='offline'||!prefs.reconnect||current.scheduled)throw Error(condition)
   current.waiting='offline';status()
   await sleep(5000,signal)
 }
 if(current.waiting){current.waiting='';status()}
}
async function retry(fn){
 const current=job
 if(!current)return fn()
 for(let n=0;;n++){
   await gate()
   try{return await fn()}
   catch(e){
     current.controller.signal.throwIfAborted()
     if(!networkError(e)||!prefs.reconnect||n>=6||current.scheduled)throw e
     current.waiting='offline';status()
     await sleep(Math.min(30000,1000*2**n),current.controller.signal)
   }
 }
}
// Keep the checked upload parts and the current download offset in this session.
// A catalog write with an unknown receipt must never be replayed automatically.
export function transferRemote(remote){
 const put=remote.put.bind(remote),check=remote.check.bind(remote),save=remote.save.bind(remote)
 const latest=remote.latest.bind(remote)
 remote.latest=(...args)=>retry(()=>latest(...args))
 remote.check=(...args)=>retry(()=>check(...args))
 remote.put=(...args)=>retry(()=>put(...args))
 remote.save=async(...args)=>{
   await gate()
   if(job){job.controls=false;status()}
   try{return await save(...args)}
   finally{if(job){job.controls=true;status()}}
 }
 const get=remote.get.bind(remote)
 remote.get=async function*(part,signal){
   if(!job){yield* get(part,signal);return}
   const length=part.size+(part.seal?16*Math.ceil(part.size/BLOCK):0)
   for(let pos=0;pos<length;pos+=BLOCK){
     const n=Math.min(BLOCK,length-pos)
     const bytes=await retry(()=>remote.segment(part,pos,n,signal))
     if(bytes.length!==n)throw Error('corrupt')
     yield bytes
   }
 }
 return remote
}
export async function transfer(type,controller,fn,scheduled=false){
 if(job)throw Error('busy')
 job={type,controller,scheduled,controls:true,percent:-1,last:0}
 try{
   if(!scheduled&&prefs.notify&&prefs.background)await native('notifyPermission')
   job.restricted=Boolean(await native('jobStart',JSON.stringify(message())))
   status()
   await gate()
   return await fn()
 }finally{
   job=null;$('#pause').hidden=true
   await native('jobEnd')
 }
}
export function finishing(){
 if(job){job.controls=false;status()}
}
