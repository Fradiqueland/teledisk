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
 const backup=!!process.env.TD_NO_SW
 const ctx=await b.newContext({viewport:{width:1360,height:850},serviceWorkers:backup?'block':'allow'})
 if(backup)await ctx.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:undefined}))
 p=await ctx.newPage();p.setDefaultTimeout(12000)
 p.on('response',async r=>{if(!r.ok()&&r.url().includes('api.php'))console.log('HTTP',r.status(),new URL(r.url()).searchParams.get('a'),(await r.json()).error)})
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',e=>{if(e.type()==='error'&&!e.text().includes('Failed to load resource'))errors.push(e.text().slice(0,160))})
 p.on('dialog',d=>d.accept())
 await p.routeWebSocket(/wss:.*telegram\.org/,ws=>ws.close())
 await p.goto(host);await visible('form[data-form=setup]');assert.equal(await p.locator('#lang').inputValue(),'en')
 assert.equal((await request(p,'setup',{email:'bad@example.net',password:pw,secret:'bad'})).ok,false)
 await fill('secret',secret);await fill('email','admin@example.net');await fill('password',pw);await submit('setup');await visible('[data-form=options]')
 const ff=process.env.FFMPEG||'ffmpeg'
 const vid=execFileSync(ff,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=duration=5:size=256x144:rate=15','-vcodec','libvpx-vp9','-threads','2','-f','webm','pipe:1'],{windowsHide:true})
 const mp4=join(dir,'clip.mp4')
 execFileSync(ff,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=duration=40:size=384x216:rate=24','-f','lavfi','-i','sine=duration=40','-c:v','libx264','-threads','2','-preset','ultrafast','-g','48','-pix_fmt','yuv420p','-c:a','aac',mp4],{windowsHide:true})
 const pdf=await p.pdf()
 await p.evaluate(async ({file,bytes})=>{
   const {TelegramDisk}=await import('./assets/'+file)
   const docs=bytes.map(b=>Uint8Array.from(atob(b),c=>c.charCodeAt(0)))
   const now=Date.now(),nodes=[{path:'/',type:'dir',ctime:now,mtime:now},...docs.map((d,i)=>({path:['/clip.webm','/test.pdf','/A Noite é Nossa.mp4'][i],type:'file',size:d.length,mtime:now,ctime:now,parts:[{msgId:i+1,size:d.length}]}))]
   window.testFailure=false
   TelegramDisk.connect=async()=>({
     id:'11',owner:'11_22',label:'Test',async locate(){},async check(){if(window.testFailure)throw Error('network')},async close(){},
     async latest(){return {id:32,data:{owner:'11_22',app:'teledisk',version:2,rev:1,meta:{},nodes}}},
     async segment(pt,pos,len){return docs[pt.msgId-1].slice(pos,pos+len)}
   })
 },{file:js,bytes:[vid,pdf,readFileSync(mp4)].map(b=>b.toString('base64'))})
 await action('nav','files');await action('connect');await fill('apiId','12345');await fill('apiHash','a'.repeat(32));await ok()
 await visible('[title="/clip.webm"]')
 await p.evaluate(()=>window.testFailure=true)
 await p.locator('[title="/A Noite é Nossa.mp4"]').click()
 await visible('dialog .error')
 assert.match(await p.locator('dialog .error').innerText(),/Telegram/)
 await p.evaluate(()=>window.testFailure=false)
 await p.getByRole('button',{name:'Try again'}).click()
 await visible('video')
 await p.waitForFunction(()=>document.querySelector('video')?.duration>39)
 assert.equal(await p.locator('video').evaluate(el=>el.src.startsWith('blob:')),backup)
 await p.locator('video').evaluate(async el=>{el.muted=true;await el.play();el.currentTime=31})
 await p.waitForFunction(()=>{const v=document.querySelector('video');return v&&!v.seeking&&v.currentTime>31.1&&v.videoWidth===384})
 await p.locator('video').evaluate(el=>el.currentTime=1)
 await p.waitForFunction(()=>{const v=document.querySelector('video');return v&&!v.seeking&&v.currentTime>1.1&&v.currentTime<3})
 console.log('PASS MP4 H.264 + AAC, moov at end, retry and seek both ways',backup?'direct MSE':'worker')
 await p.keyboard.press('Escape');await p.locator('video').waitFor({state:'detached'})
 if(!backup){
 await p.locator('[title="/clip.webm"]').click()
 await visible('video')
 await p.locator('video').evaluate(async el=>{el.muted=true;await el.play();el.currentTime=3})
 await p.waitForFunction(()=>document.querySelector('video')?.currentTime>3.1)
 await p.locator('video').evaluate(el=>el.currentTime=1)
 await p.waitForFunction(()=>{const v=document.querySelector('video');return !v.seeking&&v.currentTime>=1&&v.currentTime<2})
 console.log('PASS WebM decode, play and seek both ways')
 await p.keyboard.press('Escape');await p.locator('video').waitFor({state:'detached'})
 const response=p.waitForResponse(r=>r.url().includes('/_td/')&&r.headers()['content-type']==='application/pdf',{timeout:12500})
 await p.locator('[title="/test.pdf"]').click()
 await visible('dialog iframe')
 const res=await response
 assert(res.ok()&&res.fromServiceWorker())
 const actual=await p.locator('dialog iframe').evaluate(async el=>Array.from(new Uint8Array(await (await fetch(el.src)).arrayBuffer())))
 assert.deepEqual(Buffer.from(actual),pdf)
 await wait(600);await screen('pdf-preview')
 console.log('PASS PDF inline response and exact bytes',res.status(),pdf.length)
 await p.keyboard.press('Escape')
 }
 assert.deepEqual(errors,[])
}catch(e){
 console.error(e,errors,log.split('\n').filter(l=>/Fatal|Warning|TeleDisk Web/.test(l)).slice(-8))
 if(p)console.log('host status',await p.locator('#toast').innerText(),await p.locator('dialog .error').allTextContents())
 process.exitCode=1
}finally{
 await b?.close();server.kill()
 await wait(350)
 if(dirname(dir)===resolve(tmpdir())&&dir.split(/[\\/]/).at(-1).startsWith('tdweb-'))rmSync(dir,{recursive:true,force:true,maxRetries:4})
}
