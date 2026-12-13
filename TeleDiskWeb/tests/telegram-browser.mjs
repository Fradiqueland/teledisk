// Exercise the shipped browser client and its real Telegram decoders without a live account.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
const exe=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch(existsSync(exe)?{executablePath:exe}:{})
try{
 const p=await browser.newPage({serviceWorkers:'block'})
 const file=JSON.parse(readFileSync('outputs.json')).find(x=>readFileSync(x,'utf8').includes('as TelegramDisk}')).split('/').pop()
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.routeWebSocket(/.*/,ws=>{errors.push('unexpected network');ws.close()})
 await p.route('**/*',route=>{
  const {pathname}=new URL(route.request().url())
  if(pathname==='/')return route.fulfill({contentType:'text/html',body:readFileSync('public_html/index.php','utf8').split('?>').pop()})
  if(pathname==='/api.php')return route.fulfill({json:{ok:true,user:{id:1,email:'test@example.invalid'},settings:{langs:['pt','en'],apiId:12345,apiHash:'a'.repeat(32),telegramMiB:0}}})
  if(/^\/assets\/[\w.-]+$/.test(pathname))return route.fulfill({path:'public_html'+pathname})
  return route.abort()
 })
 await p.goto('http://127.0.0.1/')
 const result=await p.evaluate(async file=>{
   const {TelegramDisk}=await import('./assets/'+file)
   const c=TelegramDisk.client(12345,'a'.repeat(32))
   await c.prepare()
   const user={_: 'user',id:11,self:true,firstName:'Test'}
   const chat={_: 'channel',creator:true,broadcast:true,id:22,accessHash:123,title:'TeleDisk',participantsCount:1}
   const dialog={_: 'dialog',peer:{_: 'peerChannel',channelId:22},topMessage:42}
   const replies=[]
   let variant
   c._client.call=async req=>{
     replies.push(req._)
     if(req._==='messages.getDialogs'){
       const blank={_: 'messages.dialogs',chats:[],dialogs:[],users:[],messages:[]}
       if(req.offsetId)return blank
       const d={...blank,chats:[chat],dialogs:[dialog],messages:[{_: 'message',peerId:dialog.peer,id:42,date:1600000000}]}
       if(variant==='deleted'){
         d.users.push({_: 'user',id:99,deleted:true})
         d.dialogs.push({_: 'dialog',peer:{_: 'peerUser',userId:99},topMessage:39})
       }
       if(variant==='missing')d.dialogs.unshift({_: 'dialog',peer:{_: 'peerUser',userId:100},topMessage:72})
       return d
     }
     if(req._==='channels.getFullChannel')return {_: 'messages.chatFull',chats:[chat],users:[user],fullChat:{_: 'channelFull',id:22,about:'#teledisk-v2',participantsCount:1,adminsCount:1}}
     if(req._==='messages.getHistory')return {_: 'messages.messages',chats:[chat],users:[],messages:[]}
     throw Error('unexpected '+req._)
   }
   // Exercise the actual segment reader across Telegram's 1 MiB boundaries.
   const one=1048576,part={msgId:42,size:one+15,seal:{}},length=one+15+32
   const calls=[]
   const fake=new TelegramDisk({
     async getMessages(){return [{media:{dcId:4,fileSize:length}}]},
     async downloadChunk({offset,limit,dcId}){
       if(dcId!==4||offset%1024||limit%1024||Math.floor(offset/one)!==Math.floor((offset+limit-1)/one))throw Error('bad range')
       calls.push(offset)
       return Uint8Array.from({length:Math.min(limit,length-offset)},(_,i)=>(offset+i)%249)
     }
   },{id:11})
   const a=await fake.segment(part,0,one+16),b=await fake.segment(part,one+16,31)
   if(calls.length!==3||!a.every((n,i)=>n===i%249)||!b.every((n,i)=>n===(one+16+i)%249))throw Error('unaligned encrypted range')
   const results=[]
   try{
     for(variant of ['normal','deleted','missing']){
       const d=new TelegramDisk(c,{id:11,displayName:'Test'})
       try{
         await d.locate(async()=>{throw Error('duplicate creation')})
         if(d.owner!=='11_22'||await d.latest()!==null)throw Error('bad drive')
         results.push(variant+' OK')
       }catch(e){results.push(variant+' '+e.message)}
     }
   }finally{await c.destroy()}
   return results
 },file)
 console.log(result)
 assert.deepEqual(result,['normal OK','deleted OK','missing OK'])
 p.setDefaultTimeout(6000)
 await p.selectOption('#lang','pt')
 await p.evaluate(async file=>{
   const {TelegramDisk}=await import('./assets/'+file)
   const stats=window.stats={sent:0,attempts:0,pw:0,scan:0,history:0,close:0}
   const chat={_: 'channel',id:22,creator:true,broadcast:true,accessHash:4,title:'TeleDisk'}
   const fail=text=>{throw Object.assign(Error('sensitive data not for display'),{text})}
   TelegramDisk.client=()=>({
     async sendCode(){stats.sent++;return {type:'app',phoneCodeHash:'opaque'}},
     async signIn({phoneCode,phoneCodeHash}){
       stats.attempts++
       if(phoneCodeHash!=='opaque')throw Error('wrong challenge')
       if(phoneCode==='00000')fail('PHONE_CODE_INVALID')
       if(phoneCode!=='12345')fail('PHONE_CODE_EXPIRED')
       fail('SESSION_PASSWORD_NEEDED')
     },
     async checkPassword({password}){
       stats.pw++
       if(password!=='test password')fail('PASSWORD_HASH_INVALID')
       return {id:11,displayName:'Test'}
     },
     async call(){
       if(++stats.scan===1)throw Object.assign(Error('limit'),{text:'FLOOD_WAIT_%d',seconds:1})
       if(stats.scan===2)throw Error('sensitive data not for display')
       return {_: 'messages.dialogs',chats:[chat],dialogs:[{_: 'dialog',peer:{_: 'peerChannel',channelId:22}}]}
     },
     async getFullChat(){return {raw:chat,full:{},bio:'#teledisk-v2',chatType:'channel',isCreator:true,membersCount:1}},
     async *iterHistory(){if(++stats.history===1)throw Error('sensitive data not for display')},
     async logOut(){stats.close++},async destroy(){}
   })
 },file)
 const ok=()=>p.locator('dialog[open] [type=submit]').click()
 const fill=async (name,v)=>{await p.locator('dialog[open] [name='+name+']').fill(v);await ok()}
 const phone=async()=>{
   await p.locator('[data-act=connect]').click()
   await p.selectOption('dialog [name=method]','phone')
   await ok()
   await fill('phone','+12025550123')
 }
 await phone()
 await fill('code','99999')
 await p.getByText(/código do Telegram expirou/i).waitFor()
 await phone()
 await fill('code','00000')
 await p.getByText(/Código do Telegram incorreto/).waitFor()
 await fill('code','12 345')
 await fill('two','no')
 await p.getByText(/Verifica a palavra-passe/).waitFor()
 await fill('two','test password')
 await p.getByText(/vai continuar automaticamente/).waitFor()
 const timer=p.locator('dialog [role=timer]')
 assert.equal(await timer.innerText(),'2 s')
 assert(await p.locator('dialog [type=submit]').isDisabled())
 await p.waitForFunction(()=>document.querySelector('dialog [role=timer]')?.textContent==='1 s')
 assert.equal(await p.evaluate(()=>window.stats.scan),1)
 await p.getByText(/Não foi possível abrir o canal privado/).waitFor()
 assert(!((await p.locator('dialog').innerText()).includes('sensitive')))
 await ok()
 await p.getByText(/Não foi possível ler o catálogo/).waitFor()
 await ok()
 await p.locator('#list').waitFor()
 assert.deepEqual(await p.evaluate(()=>window.stats),{sent:2,attempts:3,pw:2,scan:3,history:2,close:0})
 console.log('PASS phone, expired and invalid code, 2FA correction, channel and catalog retry without additional login')
 assert.deepEqual(errors,[])
}finally{await browser.close()}
