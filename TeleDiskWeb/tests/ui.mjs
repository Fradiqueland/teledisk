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
 const ctx=await b.newContext({viewport:{width:1360,height:850},serviceWorkers:'block'})
 p=await ctx.newPage();p.setDefaultTimeout(12000)
 p.on('response',async r=>{if(!r.ok()&&r.url().includes('api.php'))console.log('HTTP',r.status(),new URL(r.url()).searchParams.get('a'),(await r.json()).error)})
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',e=>{if(e.type()==='error'&&!e.text().includes('Failed to load resource'))errors.push(e.text().slice(0,160))})
 p.on('dialog',d=>d.accept())
 await p.routeWebSocket(/wss:.*telegram\.org/,ws=>ws.close())
 await p.goto(host);await visible('form[data-form=setup]');assert.equal(await p.locator('#lang').inputValue(),'en')
 assert.equal((await request(p,'setup',{email:'bad@example.net',password:pw,secret:'bad'})).ok,false)
 await fill('secret',secret);await fill('email','admin@example.net');await fill('password',pw);await submit('setup');await visible('[data-form=options]')
 assert.match(await p.locator('#web-updates').innerText(),/1[.]0[.]0-beta[.]15/)
 assert.match(await p.locator('#web-updates details').textContent(),/PHPMailer/)
 assert.equal(await p.locator('[name=plan],[name=free],[name=premium],[name=days],[name=maxLinks],[data-val=links]').count(),0)
 const adminData=await request(p,'admin',{page:0})
 assert.equal(adminData.options.telegramFreeMiB,0);assert.equal(adminData.options.telegramPremiumMiB,0)
 assert.ok(!('usage' in adminData) && !('maxLinks' in adminData.options))
 const deviceId='adabe000-aaaa-4444-8888-123456789abc'
 const device=await request(p,'deviceKey',{id:deviceId})
 assert.match(device.factor,/^[a-f0-9]{64}$/)
 assert.equal((await request(p,'deviceKey',{id:deviceId})).factor,device.factor)
 assert.equal((await request(p,'deviceKey',{id:'bad'})).ok,false)
 assert.equal((await request(p,'deviceKey',{id:deviceId},true)).ok,false)
 console.log('PASS install + admin')
 await p.locator('[name=register]').check();await p.locator('[name=verify]').uncheck()
 await fill('apiId','12345');await fill('apiHash','a'.repeat(32))
 await fill('telegramFreeMiB','1')
 // Force the options response to arrive AFTER logout, even on fast hosts.
 let releaseOptions,ackOptions
 const gate=new Promise(r=>releaseOptions=r),received=new Promise(r=>ackOptions=r)
 await p.route('**/api.php?a=options',async route=>{
   const response=await route.fetch()
   assert.equal(response.status(),200)
   ackOptions();await gate;await route.fulfill({response})
 },{times:1})
 await submit('options');await received
 await action('logout');await visible('form[data-form=login]');await p.evaluate(()=>document.querySelector('#toast').hidden=true);await screen('login')
 const late=p.waitForResponse('**/api.php?a=options');releaseOptions();await late
 await p.waitForFunction(()=>!!document.querySelector('[data-form=login]'))
 const editions=['windows','windows-portable','linux','mac-apple-silicon','mac-intel','android'].map(x=>'https://antoniofradique.net/teledisk-for-'+x)
 const otherVersions=async()=>{
   const section=p.locator('.td-versions')
   await section.locator('summary').click()
   assert.deepEqual(await section.locator('a').evaluateAll(xs=>xs.map(a=>a.href)),editions)
   assert.ok(await section.evaluate(e=>e.open&&e.scrollWidth<=e.clientWidth+1))
   await section.locator('summary').click()
 }
 await otherVersions()
 await fill('email','member@example.net')
 await p.locator('.td-info').click();await visible('.td-help[open]')
 assert.equal(await p.locator('.td-help a').getAttribute('href'),'https://my.telegram.org/apps')
 await p.keyboard.press('Escape');await p.locator('.td-help').waitFor({state:'detached'})
 assert.equal(await p.locator('[name=email]').inputValue(),'member@example.net')
 assert.equal((await request(p,'session')).settings.apiHash,undefined)
 assert.equal((await request(p,'deviceKey',{id:deviceId})).ok,false)
 assert.equal((await request(p,'register',{email:'t@example.net',password:pw},true)).ok,false)
 assert.equal((await request(p,'admin',{page:0})).ok,false)
 await action('auth','register');await fill('email','member@example.net');await fill('password',pw);await submit('register')
 await visible('[data-form=login]');await fill('email','member@example.net');await fill('password',pw);await submit('login')
 await visible('.connect');assert.equal((await request(p,'admin',{page:0})).ok,false)
 const memberDevice=await request(p,'deviceKey',{id:deviceId})
 assert.ok(memberDevice.factor&&memberDevice.factor!==device.factor)
 console.log('PASS device key requires authenticated session, valid identifier and CSRF; different per user')
 await p.selectOption('#lang','pt');await p.evaluate(()=>document.querySelector('#toast').hidden=true);await screen('connect')
 for(const width of [360,1280]){
   await p.setViewportSize({width,height:780})
   for(const l of ['pt','es','fr','hi','ar','zh','bn','ru','id','en']){
     await p.selectOption('#lang',l)
     await p.locator('.connect .td-info').click()
     await visible('.td-help[open]')
     assert.equal(await p.locator('.td-help li').count(),5)
     assert.equal(await p.locator('.td-help a').count(),0)
     assert.ok(await p.locator('.td-help ol').evaluate(o=>o.clientWidth+1>=o.scrollWidth))
     if(width===360&&l==='pt')await screen('help')
     await p.locator('.td-help button').click();await p.locator('.td-help').waitFor({state:'detached'})
     if(width===360){
       const toggle=p.locator('header [data-act=menu]')
       await toggle.click()
       assert.equal(await toggle.getAttribute('aria-expanded'),'true')
       assert.equal(await p.locator('main').evaluate(el=>el.inert),true)
       assert.ok(await p.locator('aside [data-act=menu]').evaluate(el=>el===document.activeElement))
       await p.keyboard.press('Escape')
       assert.equal(await toggle.getAttribute('aria-expanded'),'false')
       assert.ok(await toggle.evaluate(el=>el===document.activeElement))
       assert.equal(await p.locator('main').evaluate(el=>el.inert),false)
       await toggle.click()
     }
     await visible('.creator .guide')
     await otherVersions()
     assert.equal(await p.locator('[data-val=links]').count(),0)
     assert.equal(await p.locator('html').getAttribute('dir'),l==='ar'?'rtl':'ltr')
     assert.equal(await p.locator('.socials a svg').count(),9)
     assert.equal(await p.locator('.creator .guide').getAttribute('href'),'https://antoniofradique.net/teledisk-pdf-tutorial')
     assert.ok(await p.locator('.creator .guide').innerText())
     await p.locator('.credit img').evaluate(img=>img.decode())
     assert.equal(await p.locator('aside').evaluate(a=>a.scrollWidth>a.clientWidth+1),false,'menu overflow '+l+width)
     assert.equal(await p.locator('.creator a').evaluateAll(a=>a.every(x=>x.target==='_blank'&&x.rel.includes('noopener'))),true)
     if(width===360)await p.locator('aside [data-act=menu]').click()
     assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'overflow '+l+width)
   }
 }
 console.log('PASS registration, CSRF, isolation, 10 languages × 2 sizes')
 const tg=await p.evaluate(async file=>{
   const mod=await import('./assets/'+file)
   const real=mod.TelegramDisk
   const m=new real({getFullChat:async()=>({bio:'#teledisk-v2',isCreator:true,chatType:'channel',membersCount:1,raw:{id:22},full:{}})},{id:11})
   m.owner='11_22';await m.check()
   m.client.getFullChat=async()=>({bio:'#teledisk-v2',isCreator:true,chatType:'channel',membersCount:2,raw:{id:22},full:{}})
   try{await m.check();return false}catch(e){if(e.message!=='unsafe')return false}
   const channel={bio:'TeleDisk #teledisk-v2',title:'TeleDisk',type:'chat',chatType:'channel',isCreator:true,membersCount:1,raw:{id:22},full:{}}
   let created=0,dialogs=[]
   const disk=new real({
      async call(){return {_: 'messages.dialogs',chats:dialogs.map(d=>({_: 'channel',id:d.raw.id,title:d.title,creator:true,broadcast:true,accessHash:123})),dialogs:dialogs.map(d=>({_: 'dialog',peer:{_: 'peerChannel',channelId:d.raw.id}}))}},
      async getFullChat(peer){return peer.raw?peer:dialogs.find(d=>d.raw.id===peer.channelId)},
      async createChannel(opts){if(opts.title!=='TeleDisk'||!opts.description.includes('#teledisk-v2'))throw Error('wrong marker');created++;return channel}
   },{id:11})
   await disk.locate(async()=>true)
   dialogs=[{...channel,raw:{id:21},bio:'personal'},channel,channel]
   await disk.locate(async()=>{throw Error('must reuse')})
   if(created!==1||disk.owner!=='11_22')return false
   dialogs.push({...channel,raw:{id:23}})
   try{await disk.locate(async()=>false);return false}catch(e){if(e.message!=='duplicate')return false}
   const c=real.client(12345,'a'.repeat(32))
   await c.prepare()
   await c.destroy()
   return true
 },js)
 assert(tg)
 await p.evaluate(async file=>{
  const {TelegramDisk}=await import('./assets/'+file)
  let id=0
  TelegramDisk.connect=async(apiId,apiHash,qr,pass,signal)=>{
   if(apiId!==12345||apiHash!=='a'.repeat(32))throw Error('test config')
   qr('tg://login?token=test');await new Promise(r=>setTimeout(r,200))
   if(await pass()!=='fake 2fa')throw Error('test password')
   return new class {
    id=String(++id);label='Testing '+id;owner=id+'_22';history=[];files=[]
    async locate(allow){if(!await allow())throw Error('cancelled')}
    async check(){}async close(){}
    async latest(only){return only?this.history[0]?.id||0:this.history[0]}
    async recent(){return this.history.map(m=>m.id)}
    async save(data){
     if(window.holdPublication)await new Promise(r=>{window.publishNow=r})
     window.testStore=this
     const id=this.history.length+1;this.history.unshift({data,id});return id}
    async put(b){return this.files.push(b)}
    async *get(pt){yield this.files[pt.msgId-1]}
   }
  }
 },js)
 async function link(){
   await action('connect');await ok();await visible('[name=two]');await fill('two','fake 2fa');await ok()
   await p.locator('dialog h2').filter({hasText:'private'}).waitFor();await ok();await visible('#list')
 }
 await link()
 await action('folder');await fill('name','Photos');await ok();await visible('[title="/Photos"]')
 const data=randomBytes(610000)
 await p.evaluate(()=>{window.holdPublication=true})
 await p.locator('#pick').setInputFiles({name:'résumé.txt',mimeType:'text/plain',buffer:data})
 await p.waitForFunction(()=>window.publishNow)
 assert.equal(await p.locator('#transfer output').innerText(),'99%')
 assert.equal(await p.locator('#transfer strong').innerText(),'Saving catalogue…')
 assert.ok(await p.locator('#transfer button').getAttribute('aria-label'))
 await p.evaluate(()=>{window.holdPublication=false;window.publishNow()})
 await visible('[title="/résumé.txt"]');await p.evaluate(()=>document.querySelector('#toast').hidden=true);await screen('files')
 await p.keyboard.press('Control+f');assert.equal(await p.evaluate(()=>document.activeElement.id),'search')
 await p.fill('#search','not-in-catalogue')
 await visible('.empty p');assert.equal(await p.locator('.empty p').textContent(),'No matching files or folders')
 await p.keyboard.press('Escape');await visible('[title="/résumé.txt"]')
 await p.evaluate(()=>{window.showSaveFilePicker=undefined})
 await action('more','1')
 assert.equal(await p.locator('[data-val=share]').count(),0)
 const [download]=await Promise.all([p.waitForEvent('download'),action('choose','download')])
 assert.deepEqual(readFileSync(await download.path()),data);assert.equal(download.suggestedFilename(),'résumé.txt')
 const member=await request(p,'session')
 assert.ok(!('maxLinks' in member.settings) && member.settings.telegramMiB===1)
 const other=await b.newPage({serviceWorkers:'block'});other.setDefaultTimeout(8000)
 await other.goto(host+'/#s='+'a'.repeat(48)+'.'+'b'.repeat(64)+'.0')
 await other.waitForSelector('[data-form=login]')
 assert.ok(!other.url().includes('#'))
 for(const client of [other,p])for(const a of ['share','links','piece','finish','read','open','revoke']){
   assert.equal((await request(client,a,{days:1,bytes:100,id:'a'.repeat(48)})).error,'invalid')
 }
 console.log('PASS private download integrity, legacy links and sharing API disabled')
 await action('nav','files')
 await action('more','1');await action('choose','remove');await visible('dialog .wrap');await ok()
 await p.locator('[title="/résumé.txt"]').waitFor({state:'detached'})
 await action('nav','trash');await action('pickAll');assert.equal(await p.locator('[data-trash]:checked').count(),1)
 await action('purgeTrash');await visible('dialog .wrap');await p.keyboard.press('Escape')
 await action('pickAll');assert.equal(await p.locator('[data-trash]:checked').count(),0)
 await action('restore');await visible('.empty')
 await action('nav','settings');await link();assert.equal(await p.locator('.item').count(),0)
 await p.selectOption('[name=account]','1');await visible('[title="/résumé.txt"]')
 await p.setViewportSize({width:375,height:780});await p.evaluate(()=>document.querySelector('#toast').hidden=true);await screen('mobile')
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)
 await p.setViewportSize({width:1280,height:800})
 await action('nav','settings');await p.locator('[name=encrypt]').check()
 await fill('pass',pw);await fill('repeat',pw);await submit('encryption')
 await action('protectIndex')
 await p.locator('dialog [name=pass]').fill(pw);await p.locator('dialog [name=repeat]').fill(pw)
 await p.locator('dialog [type=submit]').click()
 await p.locator('[data-act=protectIndex]').waitFor({state:'detached'})
 await action('nav','files');await p.locator('#pick').setInputFiles({name:'secure.txt',mimeType:'text/plain',buffer:Buffer.from('test')})
 await visible('[title="/secure.txt"]')
 await p.evaluate(()=>{
   const interval=window.setInterval
   window.setInterval=(cb,ms,...a)=>{if(ms===300000)window.tickSync=cb;return interval(cb,ms,...a)}
   window.testBytes='ok'
   window.showDirectoryPicker=async()=>({name:'Sample',async *values(){
     for(const name of ['test.bin','.secret','~$draft.doc'])yield {name,kind:'file',getFile:async()=>new File([window.testBytes],name,{lastModified:1})}
   }})
 })
 await action('sync');await ok();await visible('.sync-status')
 assert.ok((await p.locator('.sync-status').textContent()).includes('/Sample'))
 await visible('[title="/Sample"]')
 const before=await p.evaluate(()=>window.testStore.files.length)
 await p.evaluate(async()=>{await window.tickSync()})
 assert.equal(await p.evaluate(()=>window.testStore.files.length),before)
 await p.evaluate(async()=>{window.testBytes='AB';await window.tickSync()})
 assert.equal(await p.evaluate(()=>window.testStore.files.length),before+1)
 await p.evaluate(async()=>{
   const r=window.testStore,doc=structuredClone(r.history[0].data)
   const f=doc.nodes.find(n=>n.path==='/Sample/test.bin')
   f.sha256='f'.repeat(64);doc.rev++
   await r.save(doc);await window.tickSync()
 })
 await p.locator('.sync-status').waitFor({state:'detached'})
 assert.equal(await p.evaluate(()=>window.testStore.files.length),before+1)
 assert.match(await p.locator('#toast').innerText(),/Sync stopped/)
 console.log('PASS progress waits for catalogue, same-metadata changes, no stale overwrite')
 await p.locator('[title="/Sample"]').click();await visible('[title="/Sample/test.bin"]')
 assert.equal(await p.locator('.item').count(),1)
 await action('refresh');await visible('[title="/Sample/test.bin"]')
 await action('more','0');await action('choose','remove');await visible('dialog .wrap');await ok()
 await p.locator('[title="/Sample/test.bin"]').waitFor({state:'detached'})
 await action('nav','trash');await action('pickAll');await action('purgeTrash');await visible('dialog .wrap');await ok()
 await visible('.empty');await action('refresh');await visible('.empty')
 console.log('PASS simulated QR + 2FA, two accounts, file operations, trash, encrypted upload')
 const adm=await b.newPage();await adm.goto(host);assert.ok((await request(adm,'login',{email:'admin@example.net',password:pw})).ok)
 assert.ok((await request(adm,'member',{id:member.user.id,plan:'premium',state:'blocked'})).ok)
 assert.equal((await request(p,'session')).user,null)
 assert.equal((await request(p,'login',{email:'member@example.net',password:pw})).ok,false)
 assert.ok((await request(adm,'member',{id:member.user.id,plan:'premium',state:'active'})).ok)
 assert.equal((await request(p,'login',{email:'member@example.net',password:pw})).user.email,'member@example.net')
 assert.equal((await request(p,'session')).settings.telegramMiB,0)
 assert.deepEqual(errors,[])
 console.log('PASS suspension, session invalidation, no browser errors',mysql?'MariaDB':'SQLite')
 const config=(await request(adm,'admin',{page:0})).options
 assert.ok((await request(adm,'options',{...config,verify:true,langs:config.langs.join(',')})).ok)
 const addr='verify@example.net'
 assert.ok((await request(other,'register',{email:addr,password:pw})).ok)
 const getToken=kind=>readFileSync(join(dir,'private/mail-test.txt'),'utf8').split('#'+kind+'=')[1].slice(0,48)
 const verify=getToken('verify')
 assert.equal((await request(other,'login',{email:addr,password:pw})).error,'pending')
 assert.equal((await request(other,'verify',{token:verify,password:'incorrect'})).error,'credentials')
 assert.ok((await request(other,'verify',{token:verify,password:pw})).ok)
 assert.equal((await request(other,'verify',{token:verify,password:pw})).error,'expired')
 assert.ok((await request(other,'forgot',{email:addr})).ok)
 const token=getToken('reset')
 assert.ok((await request(other,'reset',{token,password:pw+'!'})).ok)
 assert.equal((await request(other,'reset',{token,password:pw})).error,'expired')
 assert.equal((await request(other,'login',{email:addr,password:pw})).ok,false)
 assert.equal((await request(other,'login',{email:addr,password:pw+'!'})).user.email,addr)
 console.log('PASS email verification and reset (local mail sink), password change, single-use tokens')
 execFileSync(php,[...flags,join(dir,'private/cleanup.php')],{cwd:dir})
 const verifySchema=join(dir,'schema.php')
 writeFileSync(verifySchema,`<?php require __DIR__.'/private/core.php';$cfg=require __DIR__.'/private/config.php';$db=connectDB($cfg);
 foreach(['td_pieces','td_shares'] as $table){
   try{one("SELECT COUNT(*) FROM ".$table); exit(1);}catch(PDOException $e){if(!in_array($e->getCode(),['42S02','HY000'],true))throw $e;}
 }`)
 execFileSync(php,[...flags,verifySchema],{cwd:dir})
 console.log('PASS no file storage tables, cleanup')
 const creds={email:addr,password:pw+'!'},current=creds.password
 const start=await request(other,'mfaStart',{current});assert.equal(start.base32.length,32)
 const bits=[...start.base32].map(c=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('')
 const raw=Buffer.from(bits.match(/.{8}/g).map(s=>parseInt(s,2)))
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)))
 const mac=createHmac('sha1',raw).update(counter).digest()
 const otp=String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0')
 const {backup}=await request(other,'mfaOn',{current,otp});assert.equal(backup.length,32)
 await request(other,'logout')
 assert.equal((await request(other,'login',creds)).error,'otp')
 assert.equal((await request(other,'login',{...creds,otp})).error,'otp')
 assert.equal((await request(other,'login',{...creds,otp:backup})).user.mfa,true)
 const testPage=await b.newPage();await testPage.goto(host)
 assert.equal((await request(testPage,'login',{...creds,otp:backup})).error,'otp')
 assert.equal((await request(other,'mfaOff',{current})).ok,true)
 console.log('PASS independent TOTP, replay rejected, single-use recovery and deactivation')
 
} catch(e){
 console.error(e,errors,log.split('\n').filter(l=>/Fatal|Warning|TeleDisk Web/.test(l)).slice(-8))
 if(p){console.log((await p.locator('body').innerText()).slice(-550));await screen('failure')}
 process.exitCode=1
}finally{
 await b?.close();server.kill()
 await wait(350)
 if(dirname(dir)===resolve(tmpdir())&&dir.split(/[\\/]/).at(-1).startsWith('tdweb-'))rmSync(dir,{recursive:true,force:true,maxRetries:4})
}
