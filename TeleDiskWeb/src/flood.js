// Keep the library's own flood waiter and all other middleware. Only replay
// idempotent reads while opening a drive. Never replay login, writes or creates.
const reads=new Set(['messages.getDialogs','channels.getFullChannel','channels.getParticipants',
  'messages.getHistory','messages.getMessages','channels.getMessages','upload.getFile','upload.getCdnFile'])
export function floodSeconds(error){
 const tag=error?.errorMessage||error?.text||''
 const match=/^FLOOD_(?:PREMIUM_)?WAIT_(\d+|%d)$/.exec(tag)
 if(!match)return 0
 const seconds=match[1]==='%d'?error.seconds:Number(match[1])
 return Number.isSafeInteger(seconds)&&seconds>=0?Math.max(1,seconds):0
}
export function openingReads(getContext,manualCode=false){
 return async (ctx,next)=>{
   // The Android login form handles timed limits itself, including short ones.
   if(manualCode&&ctx.request._==='auth.sendCode'){
     return next({...ctx,params:{...ctx.params,floodSleepThreshold:0}})
   }
   const state=getContext()
   if(!state||!reads.has(ctx.request._))return next(ctx)
   const request={...ctx,params:{...ctx.params,floodSleepThreshold:0}}
   for(let n=0;;n++){
     state.signal.throwIfAborted()
     ctx.params?.abortSignal?.throwIfAborted()
     const response=await next(request)
     if(response?._!=='mt_rpc_error')return response
     const seconds=floodSeconds(response)
     if(!seconds||getContext()!==state)return response
     // Extra second covers rounding of Telegram's whole-second retry period.
     await state.wait(seconds+1,n<2&&seconds<=120,state.signal)
   }
 }
}

