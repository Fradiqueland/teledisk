// The Android host transfers a private message port only to the bundled page.
let reader,provider,drafts,controls
export function onControl(fn){controls=fn}
export function onProvider(fn,changed){provider=fn;drafts=changed}
export function onRead(fn){reader=fn}
let seq=0
const waiting=new Map()
const ready=new Promise(resolve=>{
 window.addEventListener('message',e=>{
   if(e.data!=='teleDisk'||e.ports.length!==1)return
   const port=e.ports[0]
   port.onmessage=({data})=>{
     if(data.startsWith('control:')){controls?.(data.slice(8));return}
     if(data.startsWith('release:')){reader({id:data.slice(8),release:true});return}
     if(data==='drafts'){drafts?.();return}
     if(data.startsWith('provider:')){
       const request=JSON.parse(data.slice(9))
       Promise.resolve().then(()=>provider(request)).catch(()=>'')
         .then(value=>port.postMessage(JSON.stringify({id:request.ticket,op:'range',data:value||''})))
       return
     }
     if(data.startsWith('read:')){
       const request=JSON.parse(data.slice(5))
       Promise.resolve().then(()=>reader(request)).then(encode,()=>null)
         .then(bytes=>port.postMessage(JSON.stringify({id:request.ticket,op:'range',data:bytes||''})))
       return
     }
     const [,id,status,value]=data.match(/^(\d+):(ok|error):([\s\S]*)$/)||[]
     const request=waiting.get(+id)
     if(!request)return
     waiting.delete(+id)
     if(status==='ok')request.resolve(value)
     else request.reject(Error(value))
   }
   resolve(port)
 },{once:true})
})
export async function native(op,data=''){
 const port=await ready
 return new Promise((resolve,reject)=>{
   const id=++seq
   if(op==='exit')resolve()
   else waiting.set(id,{resolve,reject})
   port.postMessage(JSON.stringify({id,op,data}))
 })
}
function encode(part){
 let binary=''
 for(let p=0;p<part.length;p+=8192)binary+=String.fromCharCode(...part.subarray(p,p+8192))
 return btoa(binary)
}
export async function writeBlock(bytes){
 for(let off=0;off<bytes.length;off+=196608){
   const part=bytes.subarray(off,off+196608)
   await native('write',encode(part))
 }
}
