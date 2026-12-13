// Run from TeleDiskAndroid after "node bundle.mjs". No external service or accounts.
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {destinations} from '../../TeleDiskWeb/src/creator.js'
const requireWeb=createRequire(new URL('../../TeleDiskWeb/package.json',import.meta.url))
const {chromium}=requireWeb('playwright')
const {build}=requireWeb('esbuild')
const browser=await chromium.launch({executablePath:process.env.CHROME})
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true})
 page.setDefaultTimeout(7500)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 const base='https://appassets.androidplatform.net/'
 let mock=false
 const fake=await build({entryPoints:['ui/client.js'],bundle:true,format:'esm',write:false,
   nodePaths:[resolve('../TeleDiskWeb/node_modules')],plugins:[{name:'mock-telegram',setup(b){
     b.onLoad({filter:/\/src\/telegram\.js$/},()=>({contents:readFileSync('tests/remote.js','utf8')}))
   }}]})
 await page.route('**/*',async r=>{
   const url=r.request().url()
   if(!url.startsWith(base))return r.abort()
   if(mock&&url.endsWith('client.js'))return r.fulfill({contentType:'application/javascript',body:fake.outputFiles[0].text})
   return r.fulfill({path:'out/assets/'+new URL(url).pathname.slice(1)})
 })
 await page.addInitScript(()=>{
   window.links=[]
   const pair=new MessageChannel()
   pair.port1.onmessage=({data})=>{
     const m=JSON.parse(data)
     if(m.op==='link')window.links.push(m.data)
     if(m.op==='begin')window.chunks=[]
     if(m.op==='write')window.chunks.push(m.data)
     if(m.op==='save')window.saved=m.data
     pair.port1.postMessage(m.id+':ok:')
   }
   window.addEventListener('load',()=>window.postMessage('teleDisk',location.origin,[pair.port2]))
 })
 const click=s=>page.locator(s).click()
 const confirm=()=>click('#dialog .primary')
 const fits=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.goto(base+'index.html')
 await page.waitForSelector('#login')
 await fits()
 await page.screenshot({path:'out/login.png',fullPage:true})
 for(const width of [320,390,640]){
   await page.setViewportSize({width,height:760})
   await click('.by')
   await page.waitForSelector('.creator .credit img')
   assert(await page.locator('.credit img').evaluate(img=>img.naturalWidth>0))
   assert.equal(await page.locator('.socials a').count(),9)
   assert.equal(await page.locator('.td-versions a').count(),6)
   if(width===390)await page.screenshot({path:'out/author.png'})
   await click('.td-versions summary')
   assert(await page.locator('#about').evaluate(d=>d.scrollWidth<=d.clientWidth))
   await page.locator('#about a').evaluateAll(nodes=>nodes.forEach(a=>a.click()))
   await page.waitForFunction(()=>window.links.length>=19)
   const linked=await page.evaluate(()=>window.links.splice(0))
   const android='https://antoniofradique.net/teledisk-for-android'
   assert(destinations.includes(android))
   for(const url of destinations)assert.equal(linked.includes(new URL(url).href),url!==android,url)
   await click('#closeAbout')
   await click('.td-info')
   await click('.td-help a')
   await click('.td-help button')
   await page.waitForFunction(()=>window.links.includes('https://my.telegram.org/apps'))
   await page.evaluate(()=>window.links=[])
   await click('#lang')
   await fits()
 }
 assert.deepEqual(errors,[])
 console.log('Production bundle, English/Portuguese, creator photo, 9 social links, 6 editions, PDF and guide passed')
 mock=true
 await page.setViewportSize({width:375,height:812})
 await page.reload()
 await page.fill('[name=apiId]','12345')
 await page.fill('[name=apiHash]','0'.repeat(32))
 await page.fill('[name=phone]','+351900000000')
 await click('#login button')
 await click('#mkdir')
 await page.fill('[name=name]','Project files')
 await confirm()
 await click('.row')
 const data=randomBytes(1048576+123)
 await page.setInputFiles('#upload',{name:'Archive.bin',mimeType:'application/octet-stream',buffer:data})
 await page.check('[name=encrypt]')
 await confirm()
 await page.fill('[name=pass]','local-test-only')
 await page.fill('[name=repeat]','local-test-only')
 await confirm()
 await page.waitForSelector('.row')
 await page.screenshot({path:'out/files.png'})
 await click('#up')
 await page.fill('#query','Archive')
 await click('.row')
 await page.fill('[name=pass]','local-test-only')
 await confirm()
 await page.waitForFunction(()=>window.saved==='Archive.bin')
 const chunks=await page.evaluate(()=>window.chunks)
 assert.ok(Buffer.concat(chunks.map(s=>Buffer.from(s,'base64'))).equals(data))
 await click('#logout')
 await confirm()
 await page.waitForSelector('#login')
 assert.deepEqual(errors,[])
 console.log('Simulated Telegram transport, folder, encrypted upload, search, streamed download and sign-out passed')
}finally{await browser.close()}
