import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
test('service worker never caches API responses and returns network assets even when storage fails',async()=>{
 for(const broken of ['open','put','match']){
  let listener
  const io=async(name)=>{if(name===broken)throw Error('storage unavailable')}
  const origin='https://demo.test'
  const ctx={URL,Response,location:{origin},fetch:async()=>new Response('fresh'),caches:{async open(){await io('open');return {put:()=>io('put'),match:()=>io('match')}}},
   self:{location:{origin},registration:{scope:origin+'/app/'},addEventListener:(k,fn)=>{if(k==='fetch')listener=fn}}}
  vm.runInNewContext(readFileSync(new URL('../public_html/sw.js',import.meta.url),'utf8'),ctx)
  function dispatch(path){let response;listener({request:{method:'GET',url:origin+path},respondWith:r=>{response=r}});return response}
  for(const path of ['/app/api.php','/external/assets/file','/app/other/assets/x'])assert.equal(dispatch(path),undefined)
  assert.equal(await (await dispatch('/app/assets/app.js')).text(),'fresh')
  ctx.fetch=async()=>{throw Error('offline')}
  assert.equal((await dispatch('/app/assets/app.js')).type,'error')
 }
})
