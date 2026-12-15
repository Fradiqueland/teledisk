const types={mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',flac:'audio/flac',m4a:'audio/mp4',aac:'audio/aac',opus:'audio/ogg',mp4:'video/mp4',mov:'video/quicktime',m4v:'video/mp4',webm:'video/webm',pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',png:'image/png',avif:'image/avif',webp:'image/webp'}
function typeOf(name){
 const ext=name.split('.').pop().toLowerCase()
 return Object.hasOwn(types,ext)?types[ext]:'application/octet-stream'
}
const sources=new Map()
let worker
try{worker=navigator.serviceWorker}catch{}
// A CDN may still have the pre-streaming worker cached under the unversioned URL.
let registration
export async function registerWorker(){
 if(!worker)throw Error('streamUnavailable')
 registration??=worker.register('./sw.js?v=beta14',{updateViaCache:'none'}).catch(e=>{registration=null;throw e})
 return registration
}
worker?.addEventListener('message',e=>{
 if(e.data?.type!=='td-stream'||e.source!==worker.controller)return
 const port=e.ports[0],src=sources.get(e.data.token)
 if(!port)return
 if(!src){port.postMessage({error:true});return}
 const {source,signal,name}=src
 const close=()=>{port.postMessage({error:true});done()}
 const done=()=>{signal.removeEventListener('abort',close);port.close()}
 signal.addEventListener('abort',close,{once:true})
 port.onmessage=async({data})=>{
   if(data.stop)return done()
   try{
     signal.throwIfAborted()
     const bytes=await source.read(data.pos,data.count)
     signal.throwIfAborted()
     port.postMessage({bytes},[bytes.buffer])
   }catch(e){close();src.error?.(e)}
 }
 port.postMessage({name,size:source.size,mime:typeOf(name)})
})
export async function streamURL(source,name,signal,error){
 const sw=worker
 if(!sw)throw Error('streamUnavailable')
 const probeCtrl=new AbortController(),ports=new Set()
 let timer
 try{
   const id=await new Promise((resolve,reject)=>{
     signal.throwIfAborted()
     const opts={signal:probeCtrl.signal}
     const fail=()=>reject(Error('streamUnavailable'))
     timer=setTimeout(fail,4000)
     signal.addEventListener('abort',()=>reject(signal.reason),opts)
     const probe=()=>{
       const active=sw.controller
       if(!active||probeCtrl.signal.aborted)return
       const {port1,port2}=new MessageChannel()
       ports.add(port1)
       port1.onmessage=e=>{if(active===sw.controller&&e.data)resolve(e.data)}
       try{active.postMessage('td-stream-probe',[port2])}catch{port1.close()}
     }
     sw.addEventListener('controllerchange',probe,opts)
     probe()
     registerWorker().then(probe,()=>{if(!sw.controller)fail()})
   })
   signal.throwIfAborted()
   if(!id)throw Error('streamUnavailable')
   const token=crypto.randomUUID()
   sources.set(token,{source,name,signal,error})
   signal.addEventListener('abort',()=>sources.delete(token),{once:true})
   return new URL('./_td/'+encodeURIComponent(id)+'/'+token,location.href).href
 }finally{clearTimeout(timer);probeCtrl.abort();for(const p of ports)p.close()}
}
export function player(name,url,label){
 const type=typeOf(name)
 const tag=type.startsWith('audio/')?'audio':type.startsWith('video/')?'video':type.startsWith('image/')?'img':type==='application/pdf'?'iframe':null
 if(!tag)return null
 const el=document.createElement(tag)
 if(tag==='audio'||tag==='video'){el.controls=true;el.preload='metadata';el.playsInline=true}
 if(tag==='img')el.alt=name
 el.title=label||name;if(url)el.src=url
 return el
}
