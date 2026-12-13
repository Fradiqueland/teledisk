// The Android host transfers a private message port only to the bundled page.
let seq=0
const waiting=new Map()
const ready=new Promise(resolve=>{
 window.addEventListener('message',e=>{
   if(e.data!=='teleDisk'||e.ports.length!==1)return
   const port=e.ports[0]
   port.onmessage=({data})=>{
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
export async function writeBlock(bytes){
 for(let off=0;off<bytes.length;off+=196608){
   const part=bytes.subarray(off,off+196608)
   let binary=''
   for(let p=0;p<part.length;p+=8192)binary+=String.fromCharCode(...part.subarray(p,p+8192))
   await native('write',btoa(binary))
 }
}
