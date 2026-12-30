// Never cache private data, Telegram sessions, password links or responses from PHP.
self.addEventListener('install',()=>self.skipWaiting())
const staticCache='td-static-7'
self.addEventListener('activate',e=>e.waitUntil(Promise.all([
 self.clients.claim(),
 ...['td-static-1','td-static-2','td-static-3','td-static-4','td-static-5','td-static-6'].map(async name=>{
   try{await caches.delete(name)}catch{}
 })
])))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 const prefix=new URL('_td/',self.registration.scope).pathname
 if(u.origin===location.origin&&u.pathname.startsWith(prefix)){
   const m=/^([^/]+)\/([a-f0-9-]{36})$/.exec(u.pathname.slice(prefix.length))
   let id
   try{if(m)id=decodeURIComponent(m[1])}catch{}
   e.respondWith(id&&['HEAD','GET'].includes(e.request.method)?serveStream(e.request,id,m[2]):new Response(null,{status:404,headers:{'Cache-Control':'no-store'}}))
   return
 }
 const assets=new URL('assets/',self.registration.scope).pathname
 if(e.request.method!=='GET'||u.origin!==location.origin||!u.pathname.startsWith(assets))return
 if(!/^(?:app\.js|bundle-[A-Z0-9]{8}\.js|(?:creator|style)\.css|(?:latin|latin-ext|cyrillic)\.woff2|mtcute(?:-simd)?\.wasm|icon(?:-192\.png|-512\.png|\.svg)|antonio-fradique\.webp)$/.test(u.pathname.slice(assets.length)))return
 if(u.search&&!/^\?v=beta15(?:-[a-f0-9]{16})?$/.test(u.search))return
 e.respondWith((async()=>{
   let cache
   try{cache=await caches.open(staticCache)}catch{}
   try{
     const r=await fetch(e.request)
     if(cache&&r.status===200&&!r.redirected&&!/no-store|private/i.test(r.headers.get('Cache-Control')||''))await cache.put(e.request,r.clone()).catch(()=>{})
     return r
   }catch{return (await cache?.match(e.request).catch(()=>{}))||Response.error()}
 })())
})

// Per-page, unguessable, transient routes. Never forward to PHP or Cache Storage.
self.addEventListener('message',e=>{
 if(e.data==='td-stream-probe'&&e.source?.id)e.ports[0]?.postMessage(e.source.id)
})
function bounds(value,size){
 if(!value)return [0,size-1]
 const match=/^bytes=(\d*)-(\d*)$/i.exec(value)
 if(!match||(!match[1]&&!match[2])||!size)return null
 let start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]))
 let end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1
 return Number.isSafeInteger(start)&&start<=end&&start<size?[start,end]:null
}
async function serveStream(req,clientId,token){
 const client=await self.clients.get(clientId)
 const gone=()=>new Response(null,{status:410,headers:{'Cache-Control':'no-store'}})
 if(!client||req.signal?.aborted)return gone()
 const {port1:port,port2}=new MessageChannel()
 let pending,closed=false
 function stop(){
   if(closed)return
   closed=true;req.signal?.removeEventListener('abort',stop);port.postMessage({stop:true});port.close()
   pending?.({error:true})
 }
 function receive(){
   return new Promise((resolve,reject)=>{
     if(closed)return reject(Error('closed'))
     const timer=setTimeout(stop,60000)
     pending=data=>{clearTimeout(timer);pending=null;data.error?reject(Error('read')):resolve(data)}
   })
 }
 port.onmessage=e=>{if(pending)pending(e.data);else if(e.data.error)stop()}
 req.signal?.addEventListener('abort',stop,{once:true})
 const info=receive()
 let meta
 try{client.postMessage({type:'td-stream',token},[port2]);meta=await info}
 catch{info.catch(()=>{});stop();return gone()}
 const {name,mime,size}=meta
 const r=req.headers.get('Range'),range=bounds(r,size)
 if(!range){stop();return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size,'Cache-Control':'no-store'}})}
 const [start,end]=range
 const headers={'Cache-Control':'no-store, private','Content-Type':mime,'Accept-Ranges':'bytes',
   'X-Content-Type-Options':'nosniff','Content-Length':String(end-start+1),'Cross-Origin-Resource-Policy':'same-origin',
   'Content-Disposition':(mime==='application/octet-stream'?'attachment':'inline')+"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}
 if(r)headers['Content-Range']='bytes '+start+'-'+end+'/'+size
 const init={status:r?206:200,headers}
 if(req.method==='HEAD'||!size){stop();return new Response(null,init)}
 let pos=start
 return new Response(new ReadableStream({
   async pull(controller){
     try{
       const count=Math.min(262144,end-pos+1)
       const reply=receive()
       port.postMessage({pos,count})
       const {bytes}=await reply
       if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>count)throw Error('read')
       pos+=bytes.length;controller.enqueue(bytes)
       if(pos>end){controller.close();stop()}
     }catch(e){stop();controller.error(e)}
   },cancel:stop
 },{highWaterMark:0}),init)
}
