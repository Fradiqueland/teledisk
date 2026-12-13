import {chromium} from 'playwright'
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,basename} from 'node:path'
import assert from 'node:assert/strict'
const exe=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const dir=mkdtempSync(join(tmpdir(),'td-reopen-')),url='http://127.0.0.1/'
const err=[]
let context,user=1,revoked=false,requests=0
function simulated(TelegramDisk){
 const user={id:11,displayName:'Test'},chat={_: 'channel',id:22,creator:true,broadcast:true,accessHash:4,title:'TeleDisk'}
 TelegramDisk.client=()=>({
  async signInQr(){window.qr=true;return user},
  async exportSession(){return 'private-session-xyz'},
  async importSession(value){if(value!=='private-session-xyz')throw Error('bad import');window.imported=true},
  async connect(){},async getMe(){if(window.revoked)throw Object.assign(Error(),{text:'SESSION_REVOKED'});return user},
  async call(){return {_: 'messages.dialogs',chats:[chat],dialogs:[{_: 'dialog',peer:{_: 'peerChannel',channelId:22}}]}},
  async getFullChat(){return {raw:chat,full:{},bio:'#teledisk-v2',chatType:'channel',isCreator:true,membersCount:1}},
  async *iterHistory(){},async logOut(){window.closedRemote=true},async destroy(){}
 })
}
async function start(){
 context=await chromium.launchPersistentContext(dir,{...(existsSync(exe)?{executablePath:exe}:{}),serviceWorkers:'block',headless:true})
 context.setDefaultTimeout(8000)
 context.on('page',p=>p.on('pageerror',e=>err.push(e.message)))
 await context.routeWebSocket(/.*/,ws=>{err.push('unexpected socket');ws.close()})
 await context.route('**/*',async route=>{
  const r=route.request(),{pathname,searchParams}=new URL(r.url())
  if(pathname==='/')return route.fulfill({contentType:'text/html',body:readFileSync('public_html/index.php','utf8').split('?>').pop()})
  if(pathname==='/api.php'){
   const a=searchParams.get('a')
   if((r.postData()||'').includes('private-session-xyz'))err.push('secret sent')
   if(a==='deviceKey'){
    requests++
    assert.deepEqual(Object.keys(r.postDataJSON()),['id'])
    return route.fulfill({json:{ok:true,account:String(user),factor:String(user).repeat(64)}})
   }
   if(a==='logout')user=null
   if(a==='login')user=1
   return route.fulfill({json:{ok:true,user:user?{id:user,email:'test@example.invalid'}:null,settings:{langs:['pt','en'],apiId:12345,apiHash:'a'.repeat(32),telegramMiB:0}}})
  }
  if(/^\/assets\/[\w.-]+$/.test(pathname)){
   const path='public_html'+pathname
   if(path.endsWith('.js')){
    const js=readFileSync(path,'utf8'),match=js.match(/export\{([\w$]+) as TelegramDisk\}/)
    if(match)return route.fulfill({contentType:'text/javascript',body:js+'\nwindow.revoked='+revoked+';('+simulated.toString()+')('+match[1]+')'})
   }
   return route.fulfill({path})
  }
  return route.abort()
 })
 return tab()
}
async function tab(){const p=await context.newPage();await p.goto(url);return p}
async function entries(p){
 return p.evaluate(()=>new Promise((resolve,reject)=>{
   const r=indexedDB.open('td-remember-v1')
   r.onsuccess=()=>{
    const db=r.result,q=db.transaction('sessions').objectStore('sessions').getAll()
    q.onsuccess=()=>{resolve(q.result.map(e=>[e.local.extractable,Object.keys(e).sort(),new TextDecoder().decode(e.body).includes('private-session-xyz')]));db.close()}
    q.onerror=()=>reject(q.error)
   }
 }))
}
async function open(p,save){
 await p.locator('[data-act=connect]').click()
 assert.equal(await p.locator('[name=remember]').isChecked(),false)
 if(save)await p.locator('[name=remember]').check()
 await p.locator('dialog [type=submit]').click()
 await p.locator('#list').waitFor()
}
try{
 let p=await start()
 await open(p,true)
 assert.deepEqual(await entries(p),[[false,['account','body','id','iv','local'],false]])
 await context.close()
 user=null;p=await start()
 await p.locator('[name=email]').fill('test@example.invalid')
 await p.locator('[name=password]').fill('fake password')
 await p.locator('[data-form=login] [type=submit]').click()
 await p.locator('#list').waitFor()
 assert(await p.evaluate(()=>window.imported&&!window.qr))
 console.log('PASS full Chrome restart and fresh TeleDisk login, encrypted session restored without QR')
 const second=await tab()
 await second.locator('[data-act=retrySession]').waitFor()
 await second.locator('[data-act=retrySession]').click()
 // Wait until the browser has actually queued the request behind the first tab.
 await second.waitForFunction(async()=>{
   const {pending,held}=await navigator.locks.query()
   return pending.some(a=>held.some(b=>a.name===b.name&&a.clientId!==b.clientId))
 })
 assert.equal(await second.evaluate(()=>!!window.imported),false)
 await p.close()
 await second.locator('#list').waitFor()
 console.log('PASS parallel tab excluded, successful retry after tab closes')
 await second.locator('[data-val=settings]').click()
 await second.locator('[data-act=disconnect]').click()
 await second.locator('dialog [type=submit]').click()
 await second.locator('[data-act=disconnect]').waitFor({state:'detached'})
 assert.deepEqual(await entries(second),[])
 assert(await second.evaluate(()=>window.closedRemote))
 await second.reload();await open(second,false);assert.deepEqual(await entries(second),[])
 await second.reload();await open(second,true)
 await second.locator('[data-act=logout]').click()
 await second.locator('[data-form=login]').waitFor()
 assert.deepEqual(await entries(second),[])
 console.log('PASS disconnect, opt-out and explicit logout')
 user=1;await second.reload();await open(second,true)
 user=2;const before=requests;await second.reload()
 await second.locator('.connect').waitFor();await second.waitForLoadState('networkidle')
 assert.equal(requests,before)
 user=1;revoked=true;await second.reload();await second.locator('#toast:not([hidden])').waitFor()
 assert.deepEqual(await entries(second),[])
 assert.deepEqual(err,[])
 console.log('PASS isolated accounts, revoked session removed, no Telegram authorization sent to PHP')
}finally{
 await context?.close()
 if(dirname(dir)===tmpdir()&&basename(dir).startsWith('td-reopen-'))rmSync(dir,{force:true,recursive:true,maxRetries:5})
}
