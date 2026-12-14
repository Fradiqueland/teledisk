// Recalculate from the deadline. WebView can delay or suspend timer callbacks
// while another app is visible or the phone is asleep.
export function countdown(until,paint){
 let timer
 function stop(){
   clearTimeout(timer)
   document.removeEventListener('visibilitychange',tick)
   window.removeEventListener('pageshow',tick)
 }
 function tick(){
   clearTimeout(timer)
   const ms=Math.max(0,until-Date.now())
   const seconds=Math.ceil(ms/1000)
   if(seconds)timer=setTimeout(tick,ms-(seconds-1)*1000)
   else stop()
   paint(seconds)
 }
 document.addEventListener('visibilitychange',tick)
 window.addEventListener('pageshow',tick)
 tick()
 return stop
}

export function waitForRead(seconds,signal,paint){
 signal.throwIfAborted()
 return new Promise((resolve,reject)=>{
   function cancel(){
     stop()
     reject(signal.reason)
   }
   const stop=countdown(Date.now()+seconds*1000,left=>{
     if(left){paint(left);return}
     signal.removeEventListener('abort',cancel)
     resolve()
   })
   signal.addEventListener('abort',cancel,{once:true})
 })
}
