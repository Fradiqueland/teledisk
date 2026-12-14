import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openingReads,floodSeconds} from '../src/flood.js'
const pause={_:'mt_rpc_error',errorCode:420,errorMessage:'FLOOD_WAIT_26'}
test('26s Telegram limit pauses at the same page and resumes that read only',async()=>{
 const log=[],ctx={request:{_:'messages.getDialogs',offsetId:345}}
 const state={signal:new AbortController().signal,wait:async(s,auto)=>log.push([s,auto])}
 let i=0
 const response=await openingReads(()=>state)(ctx,async q=>{
   assert.equal(q.request,ctx.request)
   log.push(q.request.offsetId)
   return ++i===1?pause:'ok'
 })
 assert.equal(response,'ok')
 assert.deepEqual(log,[345,[27,true],345])
 assert.equal(floodSeconds({text:'FLOOD_WAIT_%d',seconds:26}),26)
})
test('Repeated waits require manual retry, cancellation stops before another request',async()=>{
 const waits=[],controller=new AbortController()
 const state={signal:controller.signal,wait:async(s,auto)=>{waits.push(auto);if(!auto)controller.abort()}}
 let count=0
 await assert.rejects(openingReads(()=>state)({request:{_:'messages.getHistory'}},async()=>{count++;return pause}),{name:'AbortError'})
 assert.deepEqual(waits,[true,true,false]);assert.equal(count,3)
})
test('Never automatically replay writes, authentication, unknown errors or reads outside opening',async()=>{
 for(const method of ['auth.sendCode','auth.signIn','channels.createChannel','messages.sendMedia','messages.deleteMessages','upload.saveFilePart']){
   const state={signal:new AbortController().signal,wait:()=>assert.fail()}
   assert.equal(await openingReads(()=>state)({request:{_:method}},async()=>pause),pause)
 }
 assert.equal(await openingReads(()=>null)({request:{_:'messages.getDialogs'}},async()=>pause),pause)
 assert.equal(floodSeconds({text:'FLOOD_WAIT_UNKNOWN'}),0)
})

test('Android surfaces a short code-request limit without automatic replay',async()=>{
 const signal=new AbortController().signal
 const ctx={request:{_:'auth.sendCode'},params:{abortSignal:signal}}
 const limited={_:'mt_rpc_error',errorCode:420,errorMessage:'FLOOD_WAIT_3'}
 let calls=0
 const result=await openingReads(()=>null,true)(ctx,async q=>{
   calls++
   assert.equal(q.params.abortSignal,signal)
   assert.equal(q.params.floodSleepThreshold,0)
   return limited
 })
 assert.equal(result,limited)
 assert.equal(calls,1)
 assert.equal(floodSeconds({text:'FLOOD_WAIT_%d',seconds:27}),27)
 await openingReads(()=>null)(ctx,async q=>assert.equal(q,ctx))
})
