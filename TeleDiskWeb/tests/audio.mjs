import {chromium} from 'playwright'
import {createHmac,randomBytes} from 'node:crypto'
import {spawn,execFileSync} from 'node:child_process'
import {mkdtempSync,cpSync,writeFileSync,readFileSync,existsSync,rmSync,mkdirSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {createServer} from 'node:net'
const dir=mkdtempSync(join(tmpdir(),'tdweb-')),preview=resolve(process.env.TD_WEB_SCREENSHOTS||'tests/screens')
mkdirSync(preview,{recursive:true})
for(const f of ['private','public_html'])cpSync(f,join(dir,f),{recursive:true,filter:p=>!p.endsWith('config.php')})
// Test-only mail sink in the temporary copy. No message leaves the machine.
const mailPath=join(dir,'private/core.php')
writeFileSync(mailPath,readFileSync(mailPath,'utf8').replace('return $m->send();', "file_put_contents(__DIR__.'/mail-test.txt',$m->Body);return true;"))
const sock=createServer()
await new Promise(r=>sock.listen(0,'127.0.0.1',r))
const port=sock.address().port;await new Promise(r=>sock.close(r))
const host='http://127.0.0.1:'+port,secret=randomBytes(24).toString('hex')
const mysql=process.env.TD_TEST_MYSQL_PORT
const dsn=mysql?'mysql:host=127.0.0.1;port='+Number(mysql)+';dbname=tdtest;charset=utf8mb4':'sqlite:'.concat(join(dir,'site.db').replaceAll('\\','/'))
const php=process.env.PHP||'php'
const flags=process.platform==='win32'?['-d','extension_dir='+(process.env.PHP_EXT||'C:/PHP/ext'),'-d','extension=openssl','-d','extension=pdo_sqlite','-d','extension=pdo_mysql']:[]
writeFileSync(join(dir,'private/config.php'),`<?php return ['url'=>'${host}','secret'=>'${secret}','dsn'=>'${dsn}','user'=>'root','password'=>getenv('TD_TEST_MYSQL_PASS')?:'','from'=>'admin@example.net'];`)
const server=spawn(php,[...flags,'-S','127.0.0.1:'+port,'-t','public_html'],{cwd:dir,windowsHide:true})
let log='',b,p;server.stderr.on('data',d=>log+=d)
const js=JSON.parse(readFileSync('outputs.json')).find(x=>readFileSync(x,'utf8').includes('as TelegramDisk}')).split('/').pop()
const errors=[]
const pw='unique-test-1234'
const action=(a,v)=>p.locator(`[data-act="${a}"]${v===undefined?'':'[data-val="'+v+'"]'}`).first().click()
const fill=(n,v)=>p.locator('[name="'+n+'"]').first().fill(v)
const submit=(form)=>p.locator(`[data-form="${form}"] button[type=submit]`).click()
const ok=()=>p.locator('dialog[open] [type=submit]').click()
const screen=async n=>{await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:join(preview,n+'.png')})}
const request=async (page,a,body={},bad=false)=>page.evaluate(async({a,body,bad})=>{
 const {csrf}=await (await fetch('api.php?a=session')).json()
 const res=await fetch('api.php?a='+a,{method:'POST',headers:{'X-CSRF':bad?'bad':csrf,'Content-Type':'application/json'},body:JSON.stringify(body)})
 return res.json()
},{a,body,bad})
const visible=async s=>p.locator(s).first().waitFor({state:'visible'})
try{
 for(let i=0;i<50;i++){try{await fetch(host);break}catch{await wait(100)}}
 const exe=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
 b=await chromium.launch(existsSync(exe)?{executablePath:exe}:{})
 const ctx=await b.newContext({viewport:{width:1360,height:850},serviceWorkers:'allow'})
 p=await ctx.newPage();p.setDefaultTimeout(12000)
 p.on('response',async r=>{if(!r.ok()&&r.url().includes('api.php'))console.log('HTTP',r.status(),new URL(r.url()).searchParams.get('a'),(await r.json()).error)})
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',e=>{if(e.type()==='error'&&!e.text().includes('Failed to load resource'))errors.push(e.text().slice(0,160))})
 p.on('dialog',d=>d.accept())
 await p.routeWebSocket(/wss:.*telegram\.org/,ws=>ws.close())
 // Simulate a returning user whose CDN still serves the old, unversioned worker.
 writeFileSync(join(dir,'public_html/old.html'),'<title>Previous release</title>')
 writeFileSync(join(dir,'public_html/old.js'),"self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))")
 await p.goto(host+'/old.html')
 await p.evaluate(async()=>{await navigator.serviceWorker.register('./old.js');await navigator.serviceWorker.ready})
 await p.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/old.js'))
 await p.goto(host);await visible('form[data-form=setup]');assert.equal(await p.locator('#lang').inputValue(),'en')
 assert.equal((await request(p,'setup',{email:'bad@example.net',password:pw,secret:'bad'})).ok,false)
 await fill('secret',secret);await fill('email','admin@example.net');await fill('password',pw);await submit('setup');await visible('[data-form=options]')
 await p.evaluate(async file=>{
   const {TelegramDisk}=await import('./assets/'+file)
   const size=310*1048576+17,parts=[],now=Date.now()
   for(let n=0;n<size;n+=16777216)parts.push({size:Math.min(16777216,size-n),msgId:1+parts.length})
   const nodes=[{path:'/',type:'dir',ctime:now,mtime:now},{path:'/sample.wav',type:'file',ctime:now,mtime:now,size,parts}]
   window.received=0
   TelegramDisk.connect=async()=>({
     id:'11',owner:'11_22',label:'Test',async locate(){},async check(){},async close(){},
     async latest(){return {id:32,data:{owner:'11_22',app:'teledisk',version:2,rev:1,meta:{},nodes}}},
     async segment(pt,pos,len){
       const start=(pt.msgId-1)*16777216+pos
       const data=new Uint8Array(len)
       window.received+=len
       for(let i=0;i<len;i++)data[i]=(start+i)%251
       if(!start){
         const v=new DataView(data.buffer)
         for(const [i,s] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])data.set(new TextEncoder().encode(s),i)
         for(const [i,n] of [[4,size-8],[16,16],[24,44100],[28,88200],[40,size-44]])v.setUint32(i,n,true)
         for(const [i,n] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(i,n,true)
       }
       return data
     }
   })
 },js)
 await action('nav','files');await action('connect');await fill('apiId','12345');await fill('apiHash','a'.repeat(32));await ok()
 await visible('[title="/sample.wav"]')
 await action('open','0');await visible('audio')
 await p.waitForFunction(()=>document.querySelector('audio')?.duration>1000)
 assert.match(await p.evaluate(()=>navigator.serviceWorker.controller.scriptURL),/\/sw\.js\?v=.+/)
 const url=await p.locator('audio').getAttribute('src')
 const rangeTest=async(page,url)=>page.evaluate(async u=>{
   const h=await fetch(u,{method:'HEAD'}),size=Number(h.headers.get('Content-Length'))
   if(size!==310*1048576+17||h.headers.get('Cache-Control').indexOf('no-store')<0)throw Error('HEAD '+size)
   for(const [range,start,n] of [['bytes=-107',size-107,107],['bytes=16777175-16777283',16777175,109],['bytes=276824064-277348351',276824064,524288]]){
     const res=await fetch(u,{headers:{Range:range}})
     const b=new Uint8Array(await res.arrayBuffer())
     if(res.status!==206||b.length!==n||!b.every((v,i)=>v===(start+i)%251))throw Error('range '+range+' '+b.length)
   }
   const bad=await fetch(u,{headers:{Range:'bytes='+size+'-'}})
   if(bad.status!==416)throw Error('unsatisfied range')
   return true
 },url)
 await rangeTest(p,url)
 await p.locator('audio').evaluate(el=>{el.currentTime=3000})
 await p.waitForFunction(()=>{const a=document.querySelector('audio');return !a.seeking&&a.currentTime>=2999})
 const received=await p.evaluate(()=>window.received)
 assert(received<160*1048576,'too much data '+received)
 console.log('PASS 310 MiB WAV, playback metadata, seek to 3000 s, ranges across parts, suffix, 416, bytes fetched',received)
 await p.keyboard.press('Escape');await p.locator('audio').waitFor({state:'detached'})
 assert.equal(await p.evaluate(async u=>(await fetch(u,{signal:AbortSignal.timeout(5000)})).status,url),410)
}catch(e){
 console.error(e,errors,log.split('\n').filter(l=>/Fatal|Warning|TeleDisk Web/.test(l)).slice(-8))
 if(p)console.log('host status',await p.locator('#toast').innerText(),await p.locator('dialog .error').allTextContents())
 process.exitCode=1
}finally{
 await b?.close();server.kill()
 await wait(350)
 if(dirname(dir)===resolve(tmpdir())&&dir.split(/[\\/]/).at(-1).startsWith('tdweb-'))rmSync(dir,{recursive:true,force:true,maxRetries:4})
}
