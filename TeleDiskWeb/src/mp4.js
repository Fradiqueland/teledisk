// Private MP4 playback for browsers without a working service worker.
// Read the movie index first, then remux short runs of samples without transcoding.
import {createFile} from 'mp4box'
const MiB=1048576
const invalid=()=>{throw Error('mediaFormat')}
async function bytes(src,pos,n,signal){
 if(!Number.isSafeInteger(pos)||!Number.isSafeInteger(n)||n<1||n>16*MiB||pos<0||pos+n>src.size)invalid()
 const out=new Uint8Array(n)
 for(let i=0;i<n;){
   signal.throwIfAborted()
   const b=await src.read(pos+i,Math.min(n-i,MiB))
   if(!b.length||b.length>n-i)invalid()
   out.set(b,i);i+=b.length
 }
 return out
}
async function movie(src,signal){
 const file=createFile(false)
 let info,used=0,pos=0
 file.onReady=i=>{info=i}
 file.onError=invalid
 while(!info&&pos<src.size){
   // Skip mdat, including when the moov index is at the very end of the file.
   const data=await bytes(src,pos,Math.min(256*1024,src.size-pos),signal)
   used+=data.length
   if(used>16*MiB)invalid()
   const next=file.appendBuffer(Object.assign(data.buffer,{fileStart:pos}))
   if(!info&&(!Number.isSafeInteger(next)||next<=pos))invalid()
   pos=next
 }
 if(!info?.videoTracks.length||!info.duration||!info.timescale||info.isFragmented)invalid()
 const tracks=[info.videoTracks[0],info.audioTracks[0]].filter(Boolean)
 const mime='video/mp4; codecs="'+tracks.map(t=>t.codec).join(',')+'"'
 if(!MediaSource.isTypeSupported(mime))invalid()
 const runs=tracks.map(t=>{
   file.setSegmentOptions(t.id,null,{nbSamples:60})
   const samples=file.getTrackSamplesInfo(t.id)
   if(!samples?.length||!t.timescale)invalid()
   return {id:t.id,samples,scale:t.timescale,index:0}
 })
 const init=file.initializeSegmentation().buffer
 return {file,runs,mime,init,duration:info.duration/info.timescale}
}
function once(target,event,signal,run){
 return new Promise((resolve,reject)=>{
   signal.throwIfAborted()
   const c=new AbortController(),opts={signal:c.signal}
   const end=err=>{c.abort();err?reject(err):resolve()}
   target.addEventListener(event,()=>end(),opts)
   target.addEventListener('error',()=>end(Error('mediaFormat')),opts)
   signal.addEventListener('abort',()=>end(signal.reason),opts)
   try{run?.()}catch(e){end(e)}
 })
}
function position(track,time,keyframe){
 const {samples,scale}=track
 let low=0,high=samples.length
 while(low+1<high){
   const mid=(low+high)>>1
   if(samples[mid].dts<=time*scale)low=mid
   else high=mid
 }
 if(keyframe)while(low&&!samples[low].is_sync)low--
 track.index=low
 return samples[low].dts/scale
}
async function fragment(src,file,track,signal){
 const {samples,id,scale,index}=track
 let end=index,size=0
 try{
   while(end<samples.length&&end-index<240){
     const s=samples[end]
     if(end>index&&(s.dts-samples[index].dts>=scale||size+s.size>4*MiB))break
     s.data=await bytes(src,s.offset,s.size,signal)
     s.alreadyRead=s.size;size+=s.size;end++
   }
   const result=file.createFragment(id,index,end-1)
   if(!result)invalid()
   track.index=end
   return result.buffer
 }finally{
   for(let i=index;i<end;i++){samples[i].data=undefined;samples[i].alreadyRead=0}
 }
}
export async function playMp4(el,src,signal,onError){
 if(!globalThis.MediaSource)invalid()
 const {file,runs,mime,init,duration}=await movie(src,signal)
 signal.throwIfAborted()
 const ms=new MediaSource(),url=URL.createObjectURL(ms)
 signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true})
 await once(ms,'sourceopen',signal,()=>{el.src=url})
 const sb=ms.addSourceBuffer(mime)
 ms.duration=duration
 const update=fn=>once(sb,'updateend',signal,fn)
 await update(()=>sb.appendBuffer(init))
 let busy=false,seek=false,failed=false
 const buffered=t=>{
   for(let i=0;i<sb.buffered.length;i++)if(t>=sb.buffered.start(i)-0.05&&t<sb.buffered.end(i))return true
   return false
 }
 async function pump(){
   if(busy||failed||signal.aborted)return
   busy=true
   try{
     while(!signal.aborted){
       const t=el.currentTime
       if(seek){
         seek=false
         if(!buffered(t)){
           if(sb.buffered.length)await update(()=>sb.remove(0,duration+1))
           const start=position(runs[0],t,true)
           if(runs[1])position(runs[1],start,false)
         }
       }
       if(sb.buffered.length&&t-sb.buffered.start(0)>20)await update(()=>sb.remove(0,t-10))
       const at=r=>r.samples[r.index]?.dts/r.scale
       const track=runs.filter(r=>r.index<r.samples.length).sort((a,b)=>at(a)-at(b))[0]
       if(!track){
         if(ms.readyState==='open')ms.endOfStream()
         break
       }
       if(at(track)>t+10)break
       const data=await fragment(src,file,track,signal)
       if(!seek)await update(()=>sb.appendBuffer(data))
     }
   }catch(e){failed=true;if(!signal.aborted)onError(e)}
   finally{busy=false}
 }
 el.addEventListener('seeking',()=>{if(!buffered(el.currentTime)){seek=true;void pump()}},{signal})
 el.addEventListener('timeupdate',pump,{signal})
 void pump()
}
