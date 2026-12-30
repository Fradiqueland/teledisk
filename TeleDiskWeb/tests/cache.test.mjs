import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'

test('offline storage is optional and restricted to public UI assets',async()=>{
 const events={},writes=[],deleted=[]
 let claimed=false
 const origin='https://demo.test'
 const ctx={URL,Response,location:{origin},fetch:async r=>new Response('ok',{headers:{'Cache-Control':r.policy}}),
  caches:{async delete(name){deleted.push(name);throw Error('disabled')},async open(){return {async put(req){writes.push(req.url)}}}},
  self:{clients:{async claim(){claimed=true}},registration:{scope:origin+'/app/'},addEventListener:(k,fn)=>events[k]=fn}}
 vm.runInNewContext(readFileSync(new URL('../public_html/sw.js',import.meta.url),'utf8'),ctx)
 let ready
 events.activate({waitUntil:r=>ready=r})
 await ready
 assert.ok(claimed&&deleted.includes('td-static-3'))
 function dispatch(path,policy='public'){
   let response
   events.fetch({request:{method:'GET',url:origin+'/app/'+path,policy},respondWith:r=>response=r})
   return response
 }
 for(const path of ['api.php','assets/report.pdf','assets/app.js?token=abc','assets/private/data'])assert.equal(dispatch(path),undefined)
 for(const policy of ['no-store','PRIVATE','public'])await dispatch('assets/app.js',policy)
 assert.deepEqual(writes,[origin+'/app/assets/app.js'])
 const tag='?v=beta'+JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version.split('.').at(-1)
 for(const name of ['public_html/index.php','src/stream.js','public_html/assets/app.js']){
   const text=readFileSync(new URL('../'+name,import.meta.url),'utf8')
   const urls=text.match(/[?]v=beta[0-9]+/g)||[]
   assert.ok(urls.length&&urls.every(v=>v===tag),name)
 }
 await dispatch('assets/app.js'+tag+'-0123456789abcdef')
 assert.equal(writes.at(-1),origin+'/app/assets/app.js'+tag+'-0123456789abcdef')
 await dispatch('assets/app.js'+tag)
 assert.equal(writes.at(-1),origin+'/app/assets/app.js'+tag)
 assert.equal((await dispatch('_td/%ZZ/'+'0'.repeat(36))).status,404)
})
