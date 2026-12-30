import {supported,remember,savedSessions,unlock,forget,forgetAll} from './remember.js'
import {floodSeconds} from './flood.js'
import {api,log,endSession} from './api.js'
import {streamURL,player,registerWorker} from './stream.js'
import {Drive,child,BLOCK,openSource,sameContent,batchPaths,syncStamp} from './drive.js'
import {sealed,crypt} from './vault.js'
import {baseOf,parentOf,keyOf,validate} from './catalog.js'
import {languages} from './i18n.js'
import {ic,esc,$,lang,language,T,logo,langs,btn,field,check,opt,submit,date,bytes,art,errorText} from './view.js'
import {creator,versions,infoButton,showConnectionHelp} from './creator.js'
import {adminPage} from './admin.js'
const app=$('#app'),dlg=$('#dialog'),toast=$('#toast'),transfer=$('#transfer')
let user,cfg,setup,mode='login',page='files',folder='/',term='',drives=[],active=null,items=[],adminPageNo=0,job,watch,timer,renderId=0,pager=0
let lastActivity=Date.now()
for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>{lastActivity=Date.now()},{passive:true})
const fragment=location.hash.slice(1)
if(fragment)history.replaceState(null,'',location.pathname)
let token=fragment.match(/^(verify|reset)=([a-f0-9]{48})$/)
const authField=(name='password',label='password',isNew=false)=>field(name,label,'password','',`required minlength="${isNew?12:1}" maxlength="72" autocomplete="${isNew?'new-password':'current-password'}"`)
function notify(text){
 clearTimeout(timer);toast.hidden=false;toast.textContent=text;timer=setTimeout(()=>toast.hidden=true,6000)
}
function report(e){
 if(e.name==='AbortError'||e.message==='cancelled')return
 if(e.message==='expired'&&user){void clearSession();auth()}
 if(e.message==='corrupt')log('integrity_error')
 if(e.message==='otp'&&$('[data-form=login]')&&!$('[name=otp]')){
   const slot=$('[data-form=login] [type=submit]')
   slot.insertAdjacentHTML('beforebegin',field('otp','otp','text','','required maxlength="64" autocomplete="one-time-code"'))
   $('[name=otp]').focus()
 }
 const message=errorText(e)
 if(dlg.open&&dlg.querySelector('.error'))dlg.querySelector('.error').textContent=message
 else notify(message)
}
function session(s){
 setup=s.setup;user=s.user;cfg=s.settings
 language(lang,cfg?.langs||Object.keys(languages))
}
function auth(){
 let m=setup?'setup':token?token[1]:mode
 const title=m==='login'?'welcome':m
 const needsMail=['login','register','forgot','resend','setup'].includes(m)
 const needsPass=['login','register','setup','reset','verify'].includes(m)
 app.innerHTML=`<div class="entry"><div class="hero">${logo}<div class="intro"><h1>${T('tag')}</h1><p>${T('lead')}</p></div>${art}<small>TeleDisk Web &nbsp; · &nbsp; ${T('client')}</small></div>
 <main class="access"><div class="entryhead">${logo}${infoButton(lang)}${langs()}</div>
 <form data-form="${m}" class="auth stack"><div class="badge">${ic(m==='setup'?'key':'layers')}</div><h1>${T(title)}</h1>
 ${m==='setup'?field('secret','secret','password','','required minlength="32" autocomplete="off"'):''}
 ${needsMail?field('email','email','email','','required maxlength="190" autocomplete="email"'):''}
 ${needsPass?authField('password',m==='reset'?'reset':'password',!['login','verify'].includes(m)):''}
 ${needsPass&&m!=='login'?'<small>'+T('password')+' · 12–72 bytes</small>':''}
 ${m==='login'?btn('auth','forgot','','text end','forgot'):''}
 ${submit(m==='forgot'?'next':m)}
 ${m==='login'&&cfg?.register?btn('auth','register','','soft','register'):''}
 ${m==='login'&&cfg?.verify?btn('auth','resend','','text minor','resend'):''}
 ${!['login','setup'].includes(m)?btn('auth','login','back','text','login'):''}
 </form><footer>${m==='login'?versions(lang):''}© Antonio Fradique &nbsp; · &nbsp; TeleDisk Web 1.0 β15</footer></main></div>`
}
function modal(title,body,action='next',after){
 if(dlg.open)dlg.close()
 dlg.innerHTML=`<form method="dialog" class="stack"><header><h2>${esc(T(title))}</h2>${btn('dismiss','cancel','cancel','square')}</header>${body}<div class="error" role="alert"></div>${action?`<div class="bar right">${btn('dismiss','cancel')}${submit(action)}</div>`:''}</form>`
 dlg.showModal()
 return new Promise(resolve=>{
   const form=dlg.firstElementChild
   let result=null
   form.onsubmit=e=>{e.preventDefault();result=Object.fromEntries(new FormData(form));dlg.close()}
   dlg.addEventListener('close',()=>{form.remove();resolve(result)},{once:true})
   after?.(form)
 })
}
const ask=async(title,body,action,after)=>{
 const v=await modal(title,body,action,after)
 if(!v)throw Error('cancelled')
 return v
}
const confirmAction=(title,label)=>ask(title,'<p class="wrap">'+esc(label)+'</p>','confirm')
const sectionTitle=()=>page==='files'&&folder!=='/'?baseOf(folder):T(page)
function panel(){
 const nav=['files','recent','version','trash','settings',...(user.role==='admin'?['admin']:[])]
 app.innerHTML=`<div class="shell"><aside id="navigation">${logo}
 <button type="button" class="mobile square close" aria-label="${T('cancel')}" data-act="menu">${ic('cancel')}</button>
 <div class="menu-scroll"><nav>${nav.map(k=>btn('nav',k,k,page===k?'selected':'',k)).join('')}</nav>${creator(lang)}</div>
 <div class="asidefoot">${active?`<div class="profile">${ic('disk')}<span>${bytes(active.index.stats().bytes)} / ${cfg.telegramMiB?bytes(cfg.telegramMiB*BLOCK):T('unlimited')}<small>${active.index.stats().files} · ${T('files')}</small></span></div>`:''}
 <div class="profile"><b>${esc(user.email[0].toUpperCase())}</b><span title="${esc(user.email)}">${esc(user.email)}<small>${user.plan==='premium'?'Premium':T('free')}</small></span></div>${btn('logout','logout','logout','text')}</div></aside>
 <main class="main"><header class="top">${btn('menu','menu','menu','square mobile')}<div class="crumbs" id="crumbs"></div>${langs()}${active?opt('account',drives.map(d=>[d.remote.id,d.remote.label]),active.remote.id):''}</header>
 <div class="content"><div class="heading"><h1>${esc(sectionTitle())}</h1><div class="bar" id="actions"></div></div><div id="body"></div></div></main></div>`
 const toggle=$('header [data-act=menu]')
 toggle.setAttribute('aria-controls','navigation')
 toggle.setAttribute('aria-expanded','false')
 $('nav .selected')?.setAttribute('aria-current','page')
 $('#crumbs').innerHTML=`<span>TeleDisk</span>${ic('chev')}<b>${T(page)}</b>`
}
const compact=matchMedia('(max-width:760px)')
function setMenu(open,focus=true){
 const shell=$('.shell')
 if(!shell)return
 const toggle=$('header [data-act=menu]')
 shell.classList.toggle('expanded',open)
 toggle.setAttribute('aria-expanded',String(open))
 $('.shell main').inert=open
 if(focus)(open?$('aside [data-act=menu]'):toggle).focus({preventScroll:true})
}
compact.addEventListener('change',()=>setMenu(false,false))
const retryButton=()=>retrySaved?btn('retrySession','tgRetry','refresh','soft'):''
const empty=()=>`<div class="empty">${ic('layers')}<p>${T('empty')}</p></div>`
async function render(){
 const id=++renderId;items=[]
 if(!user||token||setup){auth();return}
 panel();const body=$('#body')
 if(page==='admin'){const data=await api('admin',{page:adminPageNo});if(id===renderId)body.innerHTML=adminPage(data,adminPageNo);return}
 if(page==='settings'){
   body.innerHTML=`<section class="panel stack"><h2>${T('accounts')}</h2><p>${T('consent')}</p>
   ${drives.map(d=>`<div class="member"><b>${esc(d.remote.label)}${d.remote.saved?'<small> ✓ '+esc(T('remember'))+'</small>':''}</b>${btn('disconnect','disconnect','disconnect','danger',d.remote.id)}</div>`).join('')}
   <div class="td-connect-row">${retryButton()}${btn('connect','add','add','soft')}${infoButton(lang)}</div></section>
   ${active?`<form data-form="encryption" class="panel stack"><h2>${T('encrypt')}</h2><p>${T('warning')}</p>${check('encrypt','encrypt',!!active.pass)}
   <div class="grid2">${field('pass','phrase','password','','minlength="10" autocomplete="new-password"')}${field('repeat','confirm','password','','minlength="10" autocomplete="new-password"')}</div><div>${submit()}</div><p>${T('vaultNote')}</p><div>${active.remote.protectedIndex?'✓ '+T('protectIndex'):btn('protectIndex','protectIndex','security')} ${btn('exportIndex','exportIndex','download','soft')} ${btn('importIndex','importIndex','upload','soft')}</div></form>`:''}
   <section class="panel stack"><h2>TeleDisk · 2FA ${user.mfa?'✓':''}</h2><div>${btn('mfa',user.mfa?'disconnect':'2FA · '+T('next'),'security','soft')}</div></section>
   <form data-form="password" class="panel stack"><h2>${T('reset')}</h2><div class="grid2">${authField('current')}${authField('password','reset',true)}</div><div>${submit()}</div></form>`;return
 }
 if(!active){
   body.innerHTML=`<section class="connect"><div><div class="badge">${ic('connect')}</div><h2>${T('connect')}</h2><p>${T('consent')}</p><div class="td-connect-row">${retryButton()}${btn('connect','connect','qr','lime')}${infoButton(lang)}</div></div>${art}</section>`;return
 }
 const idx=active.index
 if(idx.get(folder)?.type!=='dir')folder='/'
 $('#actions').innerHTML=btn('refresh','refresh','refresh','square')+(page==='files'?btn('folder','folder','folder')+btn('upload','upload','upload','primary'):'')
 if(['trash','version'].includes(page)){
   const h=Object.values(idx.meta.history||{}).filter(h=>h.kind===page&&!h.restored).sort((a,b)=>b.time-a.time)
   const trash=page==='trash'
   const tools=trash&&h.length?'<div class="bar">'+btn('pickAll')+'<span id="deleteSelection"></span></div>':''
   body.innerHTML=`<div class="panel">${tools}${h.map(n=>`<div class="member">${trash?`<input type="checkbox" class="trashPick" data-trash="${esc(n.id)}" aria-label="${esc(n.path)}">`:''}<span class="wrap">${esc(n.path)}<small>${date(n.time)}</small></span>${btn('restore','restore','restore','',n.id)}</div>`).join('')||empty()}</div>`;return
 }
 const crumbs=['/',...folder.split('/').slice(1).filter(Boolean).map((_,i)=>folder.split('/').slice(0,i+2).join('/'))]
 body.innerHTML=`<div class="tools"><label class="search">${ic('search')}<input type="search" id="search" placeholder="${T('search')}" value="${esc(term)}"></label>
 ${page==='files'?btn('sync',watch?'stopSync':'sync','sync',watch?'danger':'text'):''}${active.pass?ic('password'):''}</div>
 ${watch&&page==='files'?'<div class="sync-status" role="status">'+ic('sync')+'<span>'+T('syncActive')+' · <bdi>'+esc(watch.path)+'</bdi> · 5 min</span></div>':''}
 ${page==='files'&&folder!=='/'?`<div class="bar trail">${crumbs.map(p=>btn('goto',p==='/'?T('files'):baseOf(p),'','text',p)).join(ic('chev'))}</div>`:''}
 <input type="file" id="pick" multiple hidden><input type="file" id="tree" webkitdirectory multiple hidden>
 <div class="list" id="list"></div><div class="bar right" id="pages"></div>`
 draw()
}
function kind(n){
 if(n.type==='dir')return 'dir'
 const ext=baseOf(n.path).split('.').pop().toLowerCase()
 for(const [k,a] of Object.entries({image:['png','jpg','jpeg','gif','webp','avif'],audio:['mp3','wav','ogg','m4a','flac'],video:['mp4','webm','mov','m4v'],pdf:['pdf'],zip:['zip','rar','gz','7z']}))if(a.includes(ext))return k
 return 'file'
}
function draw(){
 const idx=active.index,q=term.trim().toLowerCase(),recent=page==='recent'
 items=(recent||q?[...idx.nodes.values()].filter(n=>n.path!=='/'&&(!recent||n.type==='file')&&baseOf(n.path).toLowerCase().includes(q)):idx.list(folder))
 items.sort((a,b)=>recent?b.mtime-a.mtime:a.type===b.type?baseOf(a.path).localeCompare(baseOf(b.path),lang,{numeric:true}):a.type==='dir'?-1:1)
 pager=Math.max(0,Math.min(pager,Math.ceil(items.length/60)-1))
 $('#list').innerHTML=`<div class="row head"><span>${T('name')}</span><span>${T('date')}</span><span>${T('size')}</span><span></span></div>`+(items.slice(pager*60,pager*60+60).map((n,o)=>{
   const i=o+pager*60,k=kind(n)
   return `<div class="row"><button data-act="open" data-val="${i}" class="item" title="${esc(n.path)}"><span class="kind ${k}">${ic(k)}</span><span>${esc(baseOf(n.path))}${q||recent?'<small>'+esc(parentOf(n.path))+'</small>':''}</span>${n.parts?.[0]?.seal?ic('password'):''}</button><span>${date(n.mtime||n.ctime||0)}</span><span>${n.type==='dir'?'—':bytes(n.size)}</span>${btn('more',baseOf(n.path),'more','square',i)}</div>`
 }).join('')||(page==='files'&&!q?`<button class="drop" data-act="upload">${ic('upload')}${T('drop')}<b>${T('upload')}</b></button>`:empty()))
 if(q&&!items.length)$('#list .empty p').textContent=T('noMatches')
 $('#pages').innerHTML=items.length>60?`${pager?btn('prev','back','back','square'):''}${pager+1} / ${Math.ceil(items.length/60)}${(pager+1)*60<items.length?btn('next','nextPage','next','square'):''}`:''
}
function stopWatch(){if(watch)clearInterval(watch.timer);watch=null}
function clearSession(explicit=false,announce=true){
 const account=user?.id;retrySaved=false
 endSession();renderId++;dlg.close();document.querySelector('.td-help[open]')?.close()
 user=null;mode='login';token=null;page='files';folder='/';term='';items=[];adminPageNo=0;pager=0
 cfg={register:cfg?.register,verify:cfg?.verify,langs:cfg?.langs}
 clearTimeout(timer);toast.hidden=true;toast.textContent=''
 const closing=dropAll(explicit)
 if(explicit&&account){
   if(announce)broadcast?.postMessage({account,event:'logout'})
   return Promise.all([closing,forgetAll(account).catch(()=>notify(T('rememberError')))])
 }
 return closing
}
function go(p){
 page='files';term='';folder=p;pager=0;return render()
}
async function dropAll(explicit){
 stopWatch();job?.abort();const old=drives;drives=[];active=null
 for(const d of old){d.pass='';d.pending=null}
 const results=await Promise.allSettled(old.map(d=>!explicit&&d.remote.saved?d.remote.suspend():d.remote.close()))
 if(results.some(r=>r.status==='rejected'))notify(T('disconnect')+' · Telegram → '+T('settings')+' → '+T('devices'))
}
async function task(title,fn){
 if(job)throw Error('busy')
 job=new AbortController()
 const meter=transfer.querySelector('progress'),stop=transfer.querySelector('button')
 stop.setAttribute('aria-label',T('cancel'));stop.title=T('cancel')
 meter.setAttribute('aria-label',title)
 const progress=n=>{meter.value=n;transfer.querySelector('output').textContent=Math.floor(100*meter.value)+'%'}
 transfer.querySelector('strong').textContent=title;progress(0);transfer.hidden=false
 try{return await fn(progress,job.signal)}finally{transfer.hidden=true;job=null}
}
async function waitForTelegram(seconds,automatic,signal){
 signal?.throwIfAborted()
 const until=performance.now()+seconds*1000
 let timer,finished=false,form
 const abort=()=>{if(form?.isConnected&&dlg.open)dlg.close()}
 const body='<p>'+esc(T(automatic?'tgResume':'tgWait'))+'</p><strong role="timer" dir="ltr"></strong>'
 try{
   const answer=await modal('connect',body,'tgRetry',f=>{
     form=f
     const submit=f.querySelector('[type=submit]'),clock=f.querySelector('[role=timer]')
     submit.disabled=true
     if(automatic)submit.hidden=true
     f.addEventListener('submit',ev=>{
       if(!finished){ev.preventDefault();ev.stopImmediatePropagation()}
     },true)
     signal.addEventListener('abort',abort,{once:true})
     function tick(){
       if(!dlg.open||!f.isConnected)return
       const left=Math.max(0,Math.ceil((until-performance.now())/1000))
       clock.textContent=left+' s'
       if(left>0){timer=setTimeout(tick,Math.min(1000,Math.max(1,until-performance.now())));return}
       finished=true
       if(automatic)dlg.close()
       else{submit.disabled=false;submit.focus()}
     }
     tick()
   })
   signal.throwIfAborted()
   if(!finished||(!automatic&&!answer))throw Error('cancelled')
 }finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
}
let connecting=false,retrySaved=false
const broadcast=typeof BroadcastChannel==='function'?new BroadcastChannel('td-logout'):null
broadcast?.addEventListener('message',({data})=>{
 if(data.event==='logout'&&data.account===user?.id){
   void clearSession(true,false);auth()
 }
})
function prepareDrive(remote,account){
 remote.requestPass=async()=>{
   if(!user||user.id!==account)throw Error('cancelled')
   return (await ask('unlockCatalog',field('pass','phrase','password','','required minlength="10" autocomplete="off"'))).pass
 }
 return new Drive(remote,()=>cfg.telegramMiB*BLOCK)
}
async function restore(wait=false){
 if(!user||token||setup||connecting||job||!supported())return
 const current=user,account=current.id
 connecting=true;retrySaved=false
 try{
   const ids=await savedSessions(account)
   if(!ids.length||current!==user)return
   for(const id of ids){
     if(current!==user||drives.some(d=>d.remote.saved?.id===id))continue
     let entry,remote
     try{
       await task(T('connect'),async(_,signal)=>{
         entry=await unlock(account,id,wait===true)
         const {TelegramDisk}=await import('./telegram.js')
         signal.throwIfAborted()
         if(current!==user)throw Error('cancelled')
         if(drives.some(d=>d.remote.id===entry.data.user))throw Error('duplicate')
         remote=await TelegramDisk.resume(entry.data,signal)
         const d=prepareDrive(remote,account)
         await remote.opening(signal,waitForTelegram,async()=>{
           await remote.locate(async()=>{throw Error('channelRead')},signal)
           if(remote.owner!==entry.data.owner)throw Error('unsafe')
           await d.refresh()
         })
         signal.throwIfAborted()
         if(current!==user)throw Error('cancelled')
         remote.saved=entry.saved
         drives.push(d);active??=d;remote=null;entry=null
       })
     }catch(e){
       if(remote)await remote.suspend().catch(()=>{})
       entry?.saved.release()
       if(current!==user)return
       if(e.message==='expired'){report(e);return}
       if(telegramIssue(e)==='tgLost'||e.name==='OperationError'){
         await forget(id);notify(T('tgLost'));continue
       }
       retrySaved=true
       if(e.name==='AbortError'||e.message==='cancelled')break
       notify(T(e.message==='busy'?'tabBusy':telegramIssue(e,'restoreError')))
     }
   }
 }catch(e){if(user===current)notify(T('rememberError'))}
 finally{connecting=false;if(user===current)await render()}
}

function telegramIssue(e,step){
 const tag=e?.text||''
 if(['SESSION_REVOKED','SESSION_EXPIRED','AUTH_KEY_UNREGISTERED','AUTH_KEY_DUPLICATED','USER_DEACTIVATED'].includes(tag))return 'tgLost'
 if(/^(?:FLOOD|PHONE_NUMBER_FLOOD|PHONE_PASSWORD_FLOOD)/.test(tag))return 'tgWait'
 if(['tgExpired','tgQr','tgCode','unsafe','duplicate','corrupt','key','locked','conflict','limit'].includes(e?.message))return e.message
 if(['PHONE_CODE_EXPIRED','PHONE_CODE_HASH_EMPTY'].includes(tag))return 'tgExpired'
 if(tag==='PHONE_CODE_INVALID')return 'tgCode'
 return step
}
function telegramMessage(e,key){
 const tag=e?.text||''
 const detail=key==='tgWait'&&Number.isSafeInteger(e.seconds)&&e.seconds>0?e.seconds+' s':
   /^(?:PHONE_NUMBER_INVALID|PHONE_NUMBER_BANNED|API_ID_INVALID|API_ID_PUBLISHED_FLOOD|CHANNEL_PRIVATE|CHANNEL_INVALID|CHANNELS_TOO_MUCH|USER_RESTRICTED|PASSWORD_HASH_INVALID|AUTH_RESTART|TIMEOUT)$/.test(tag)?tag:''
 return errorText(Error(key))+(detail?' · '+detail:'')
}
async function connect(){
 if(connecting)return
 connecting=true
 try{await openTelegram()}finally{connecting=false}
}
async function openTelegram(){
 const account=user?.id
 const keys=cfg.apiId?'':`<a href="https://my.telegram.org/apps" target="_blank" rel="noopener noreferrer">my.telegram.org/apps ${ic('external')}</a>${field('apiId','API ID','number','','min="1" required')}${field('apiHash','API hash','password','','required pattern="[0-9a-fA-F]{32}" autocomplete="off"')}`
 const data=await ask('connect','<p>'+T('consent')+'</p>'+keys+opt('method',[['qr',T('qrLabel')],['phone',T('phone')]],'qr')+(supported()?check('remember','remember',false):''),'connect')
 const phone=data.method==='phone'?(await ask('phone',field('phone','phone','tel','','required pattern="[+][1-9][0-9]{6,14}" placeholder="+351…" autocomplete="tel"'))).phone:''
 let repeated=false,step='tgAuth'
 const abort=new AbortController();let remote,qrClosed=false,passNeeded=false
 const wait=modal('connect',phone?'<p>'+T('phone')+' …</p>':`<canvas id="qr" width="246" height="246"></canvas><p>${T('qr')}</p>`,null).then(()=>{if(!qrClosed)abort.abort()})
 async function closeQr(){qrClosed=true;if(dlg.open)dlg.close();await wait}
 try{
   const [{TelegramDisk},{default:QRCode}]=await Promise.all([import('./telegram.js'),import('qrcode')])
   abort.signal.throwIfAborted()
   remote=await TelegramDisk.connect(cfg.apiId||Number(data.apiId),cfg.apiHash||data.apiHash,url=>{
     if($('#qr'))QRCode.toCanvas($('#qr'),url,{width:246,margin:2}).catch(()=>abort.abort())
   },async()=>{
     await closeQr()
     const v=await ask('Telegram · 2FA',(passNeeded?'<p>'+T('key')+'</p>':'')+field('two','password','password','','required autocomplete="off"'))
     passNeeded=true;return v.two
   },abort.signal,phone,async()=>{
     await closeQr()
     const v=await ask('Telegram',(repeated?'<p>'+T('tgCode')+'</p>':'')+field('code','code','text','','required autocomplete="one-time-code"'))
     repeated=true
     return v.code.trim()
   })
   await closeQr()
   if(!user||user.id!==account)throw Error('cancelled')
   if(drives.some(d=>d.remote.id===remote.id))throw Error('duplicate')
   const d=prepareDrive(remote,account)
   let located=false,waits=0
   for(;;){
     try{
       await task(T('connect'),async(_,signal)=>{
         const open=async()=>{
         if(!located){
           step='channelRead'
           await remote.locate(async()=>!!await modal('createChannel','<p>'+T('lead')+'</p>','confirm'),signal)
           located=true
         }
         signal.throwIfAborted()
         step='catalogRead'
         await d.refresh()
         signal.throwIfAborted()
         }
         if(remote.opening)await remote.opening(signal,waitForTelegram,open)
         else await open()
       })
       break
     }catch(e){
       if(!user||user.id!==account||e.name==='AbortError'||e.message==='cancelled')throw Error('cancelled')
       const issue=telegramIssue(e,step)
       if(['tgLost','duplicate','unsafe','corrupt','conflict','limit'].includes(issue))throw e
       const seconds=floodSeconds(e)
       if(seconds){
         await waitForTelegram(seconds+1,waits++<2&&seconds<=120,abort.signal)
         if(!user||user.id!==account)throw Error('cancelled')
         continue
       }
       const body='<p>'+esc(T('tgAccepted'))+'</p><p role="alert">'+esc(telegramMessage(e,issue))+'</p>'
       if(!await modal('connect',body,'tgRetry')||!user||user.id!==account)throw Error('cancelled')
     }
   }
   if(!user||user.id!==account)throw Error('cancelled')
   if(data.remember){
     try{await remember(account,remote,cfg.apiId||Number(data.apiId),cfg.apiHash||data.apiHash,()=>user?.id===account)}
     catch(e){if(e.message==='expired')throw e;notify(T('rememberError'))}
   }
   if(user?.id!==account)throw Error('cancelled')
   stopWatch();drives.push(d);active=d;remote=null;log('connected');await go('/')
 }catch(e){
   await closeQr()
   if(remote)await remote.close().catch(()=>notify(T('disconnect')+' · Telegram → '+T('settings')+' → '+T('devices')))
   if(abort.signal.aborted||e.message==='cancelled'||e.name==='AbortError'||!user||user.id!==account)return
   log('telegram_error')
   notify(telegramMessage(e,telegramIssue(e,step)))
 }
}
async function uploadList(list,dir=folder,tree=false,automatic=null,d=active){
 if(!list.length||!d||d!==active)return
 await task(T(tree?'sync':'upload'),async(progress,signal)=>{
   const paths=batchPaths(list,dir,tree),label=transfer.querySelector('strong')
   let sent=0,processed=0
   const start=performance.now(),total=list.reduce((n,f)=>n+f.size,0)
   for(const [i,file] of list.entries()){
     signal.throwIfAborted()
     const path=paths[i],key=keyOf(path),old=d.index.get(path)
     const update=p=>progress(total?(processed+p*file.size)/total:(i+p)/list.length)
     const advance=()=>{update(1);processed+=file.size}
     if(tree&&old){
       label.textContent=T('checkLocal')+' · '+file.name
       if(await sameContent(file,old,signal,n=>{label.textContent=T('checkLocal')+' · '+bytes(n)+' / '+bytes(file.size)})){
         automatic?.set(key,syncStamp(old));advance();continue
       }
     }
     if(automatic?.has(key)&&automatic.get(key)!==syncStamp(old))throw Error('syncChanged')
     if(old&&!automatic&&!await modal('replace','<p class="wrap">'+esc(path)+'</p>','confirm')){advance();continue}
     signal.throwIfAborted()
     if(!d.index.get(parentOf(path)))await d.change(idx=>idx.mkdirp(parentOf(path)),signal)
     label.textContent=T('upload')+' · '+file.name
     await d.upload(file,path,d.pass,p=>{
       const n=sent+p*file.size,rate=n/Math.max(1,(performance.now()-start)/1000)
       update(Math.min(p,.99))
       label.textContent=p===1?T('saveIndex'):T('confirmedTx')+' · '+bytes(n)+' · '+bytes(rate)+'/s'+(rate&&p<1?' · '+T('eta')+' '+Math.ceil((1-p)*file.size/rate)+' s':'')
     },signal)
     automatic?.set(key,syncStamp(d.index.get(path)))
     sent+=file.size;advance();log('uploaded')
   }
 }).finally(()=>{if(d===active&&['files','recent'].includes(page))return render()})
}
async function sync(){
 if(watch){stopWatch();await render();return}
 await confirmAction('sync',T(window.showDirectoryPicker?'syncNote':'once'))
 if(!window.showDirectoryPicker){$('#tree').click();return}
 const dest=folder,d=active,root=await window.showDirectoryPicker({mode:'read'})
 if(!d||d!==active||watch)return
 async function walk(handle,dir,list){
   for await(const h of handle.values()){
     if(watch!==w||d!==active)return
     if(h.name.startsWith('.')||h.name.startsWith('~$'))continue
     if(h.kind==='directory')await walk(h,dir+h.name+'/',list)
     else{const f=await h.getFile();f.tdPath=dir+h.name;list.push(f)}
   }
 }
 const w={path:child(dest,root.name),known:new Map()};watch=w
 const tick=async()=>{
   if(job||w.running||d!==active||watch!==w||dlg.open)return
   w.running=true
   try{
     const list=[];await walk(root,root.name+'/',list)
     if(watch!==w||d!==active||job||dlg.open)return
     await d.refresh()
     if(watch===w&&d===active&&!job&&!dlg.open)await uploadList(list,dest,true,w.known,d)
   }catch(e){if(watch===w){stopWatch();log('sync_error');report(e)}}
   finally{w.running=false;if(d===active&&page==='files'&&!job&&!dlg.open)await render()}
 }
 w.timer=setInterval(tick,300000);await tick()
}
function saveBlob(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function getPass(node){
 if(!node.parts?.[0]?.seal)return ''
 if(active.pass)return active.pass
 return (await ask('phrase',field('pass','phrase','password','','required minlength="10" autocomplete="off"'))).pass
}
async function preview(d,n,pass,name){
 let ctrl
 try{
   return !!await modal(name,'<div class="preview"></div><p role="status"></p><button type="button" class="soft" hidden>'+esc(T('tgRetry'))+'</button>','download',f=>{
     const box=f.querySelector('.preview'),status=f.querySelector('[role=status]'),retry=status.nextElementSibling
     const error=f.querySelector('.error')
     async function start(){
       ctrl?.abort()
       ctrl=new AbortController()
       const {signal}=ctrl
       const current=()=>!signal.aborted&&d===active&&dlg.open&&f.isConnected
       error.textContent='';retry.hidden=true;box.replaceChildren()
       status.hidden=false;status.textContent=T('previewLoad')
       let src,el,fallback=false,deadline
       const arm=()=>{
         clearTimeout(deadline)
         deadline=setTimeout(()=>{if(current()&&!status.hidden)void alternate(Error('previewRead'))},30000)
       }
       signal.addEventListener('abort',()=>clearTimeout(deadline),{once:true})
       const fail=e=>{
         if(!current())return
         const seconds=floodSeconds(e)
         status.hidden=true
         error.textContent=seconds?T('tgWait')+' · '+seconds+' s':
           ['unsafe','key','corrupt','tgLost','mediaFormat','streamUnavailable'].includes(e?.message)?T(e.message):T('previewRead')
         retry.hidden=false
         ctrl.abort()
       }
       const mount=url=>{
         const v=player(name,url)
         if(!v)throw Error('streamUnavailable')
         el=v
         const clear=()=>{if(current()&&el===v){clearTimeout(deadline);status.hidden=true}}
         v.onloadedmetadata=clear;v.onload=clear
         v.onerror=()=>{if(current()&&el===v)void alternate(Error('mediaFormat'))}
         signal.addEventListener('abort',()=>{v.onerror=null;v.removeAttribute('src');v.load?.();v.remove()},{once:true})
         box.replaceChildren(v)
         arm()
       }
       async function alternate(e){
         if(!current())return
         if(fallback||!/[.](mp4|m4v|mov)$/i.test(name))return fail(e)
         fallback=true
         status.hidden=false;status.textContent=T('previewLoad')
         if(el){el.onerror=null;el.removeAttribute('src');el.load()}
         try{
           const {playMp4}=await import('./mp4.js')
           if(!current())return
           mount(null)
           await playMp4(el,src,signal,fail)
         }catch(err){fail(err)}
       }
       try{
         // Only retry a throttled, read-only channel check. A closed modal cancels the wait.
         for(let attempt=0;;attempt++){
           try{src=await openSource(d,n,pass,signal);break}
           catch(e){
             const seconds=floodSeconds(e)
             if(!seconds||seconds>120||attempt>=2)throw e
             const until=performance.now()+(seconds+1)*1000
             while(current()&&performance.now()<until){
               status.textContent=T('tgResume')+' '+Math.ceil((until-performance.now())/1000)+' s'
               await new Promise(resolve=>setTimeout(resolve,500))
             }
             if(!current())return
             status.textContent=T('previewLoad')
           }
         }
         if(!current())return
         const url=await streamURL(src,name,signal,e=>{if(!fallback)fail(e)})
         if(current())mount(url)
       }catch(e){
         if(src)await alternate(e)
         else fail(e)
       }
     }
     retry.onclick=start
     void start()
   })
 }finally{ctrl?.abort()}
}
async function access(n,action){
 const name=baseOf(n.path),k=kind(n),d=active
 if(action==='download'&&window.showSaveFilePicker){
   const dest=await window.showSaveFilePicker({suggestedName:name})
   const pass=await getPass(n)
   await task(name,async(progress,signal)=>{
     const file=await dest.createWritable()
     try{await d.read(n,pass,b=>file.write(b),progress,signal);await file.close()}catch(e){await file.abort().catch(()=>{});throw e}
   });log('downloaded');return
 }
 const pass=await getPass(n)
 if(action==='preview'){
   if(await preview(d,n,pass,name)&&active===d)return access(n,'download')
   return
 }
 if(n.size>512*BLOCK)throw Error('directSave')
 const blob=await task(name,(p,s)=>d.blob(n,pass,p,s))
 if(active===d){saveBlob(blob,name);log('downloaded')}
}
async function more(n){
 const kinds=['image','audio','video','pdf']
 const actions=[...(n.type==='dir'?[]:[...(kinds.includes(kind(n))?['preview']:[]),'download']),'rename','copy','move','remove']
 const choice=await modal(baseOf(n.path),'<div class="choices actions">'+actions.map(a=>btn('choose',a,({remove:'trash'})[a]||a,a==='remove'?'danger':'',a)).join('')+'</div><input type="hidden" name="action">',null)
 if(!choice)return
 const a=choice.action
 if(['preview','download'].includes(a))return access(n,a)
 const d=active
 if(a==='remove'){
   await confirmAction('remove',n.path);await d.change(idx=>idx.remove(n.path))
 }else{
   const dirs=[...d.index.nodes.values()].filter(r=>r.type==='dir'&&!keyOf(r.path+'/').startsWith(keyOf(n.path)+'/')&&keyOf(r.path)!==keyOf(n.path)).map(r=>[r.path,r.path])
   const v=await ask(a,(a==='rename'?'':opt('dest',dirs,parentOf(n.path)))+field('name','name','text',baseOf(n.path),'required maxlength="255"'),a)
   await d.change(idx=>idx[a==='copy'?'copy':'move'](n.path,child(v.dest||parentOf(n.path),v.name),false))
 }
 await render()
}
export async function click(a,v){
 if(a==='dismiss'){dlg.close();return}
 if(a==='choose'){dlg.querySelector('[name=action]').value=v;dlg.querySelector('form').requestSubmit();return}
 if(a==='stop'){job?.abort();return}

 if(job)throw Error('busy')
 switch(a){
 case 'auth':token=null;mode=v;return render()
 case 'nav':page=v;term='';folder='/';pager=0;return render()
 case 'menu':setMenu(compact.matches&&!$('.shell.expanded'));return
 case 'adminPage':adminPageNo=+v;return render()
 case 'mfa':{
   const v=await ask('TeleDisk · 2FA',authField('current')+(user.mfa?field('otp','otp','text','','maxlength="64" autocomplete="one-time-code"'):''),'next')
   if(user.mfa)await api('mfaOff',v)
   else{
     const {base32}=await api('mfaStart',v)
     const {default:QR}=await import('qrcode')
     const uri='otpauth://totp/TeleDisk:'+encodeURIComponent(user.email)+'?secret='+base32+'&issuer=TeleDisk&digits=6&period=30'
     const code=await ask('TeleDisk · 2FA','<canvas id="qr"></canvas><code class="wrap">'+esc(base32)+'</code>'+field('otp','otp','text','','required pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code"'),'confirm',()=>QR.toCanvas($('#qr'),uri,{width:246,margin:2}).catch(report))
     const {backup}=await api('mfaOn',{...v,...code})
     await modal('TeleDisk · 2FA','<p>'+T('backup')+'</p><input readonly value="'+esc(backup)+'">','done')
   }
   session(await api('session'));return render()
 }
 case 'mailtest':await api('mailtest');notify(T('done'));return
 case 'retrySession':return restore(true)
 case 'connect':return connect()
 case 'disconnect':{
   const d=drives.find(d=>d.remote.id===v);await confirmAction('disconnect',d.remote.label)
   if(d.remote.saved)await forget(d.remote.saved.id)
   await d.remote.close().catch(()=>notify('Telegram → '+T('settings')+' → '+T('devices')))
   d.pass='';d.pending=null;drives=drives.filter(x=>x!==d);if(d===active){stopWatch();active=drives[0]||null;folder='/';term='';pager=0}
   return render()
 }
 case 'logout':{
   const closing=clearSession(v!=='idle')
   app.innerHTML='<div class="loading">TeleDisk …</div>'
   try{
     await api('logout')
     const fresh=await api('session')
     if(!fresh.user)session(fresh)
   }finally{await closing;auth()}return
 }
 case 'goto':return go(v)
 case 'prev':pager--;return draw()
 case 'next':pager++;return draw()
 case 'exportIndex':{
   const d=active,doc={...d.index.toJSON(),owner:d.remote.owner};validate(doc)
   const key=d.remote.catalogPass
   const data=key?await crypt(doc,doc.owner,key,false):JSON.stringify(doc)
   if(d===active&&user)saveBlob(new Blob([data],{type:'application/octet-stream'}),'TeleDisk-'+Date.now()+(key?'.tdc':'.json'))
   return
 }
 case 'importIndex':{
   const d=active
   const {file}=await ask('importIndex','<input type="file" name="file" accept=".tdc,.json" required>','confirm')
   if(!file||file.size>128*BLOCK||d!==active)throw Error('invalid')
   const raw=new Uint8Array(await file.arrayBuffer())
   const doc=sealed(raw)?await crypt(raw,d.remote.owner,d.remote.catalogPass||await d.remote.requestPass(),true):JSON.parse(new TextDecoder().decode(raw))
   if(!user||d!==active||doc.owner!==d.remote.owner)throw Error('invalid')
   validate(doc);const dest='/TeleDisk-'+Date.now()
   await task(T('importIndex'),()=>d.change(idx=>{
     if(idx.get(dest))throw Error('conflict')
     idx.mkdirp(dest)
     for(const n of doc.nodes.slice().sort((a,b)=>a.path.length-b.path.length)){
       if(n.path==='/')continue
       if(n.type==='dir')idx.mkdirp(dest+n.path);else idx.putFile(dest+n.path,n)
     }
   }))
   return go(dest)
 }
 case 'protectIndex':{
   const d=active
   if(!d||d.remote.protectedIndex||d.busy||job)throw Error('busy')
   const v=await ask('protectIndex','<p>'+T('vaultNote')+'</p>'+field('pass','phrase','password','','required minlength="10" autocomplete="new-password"')+field('repeat','confirm','password','','required minlength="10" autocomplete="new-password"'),'confirm')
   if(v.pass!==v.repeat||v.pass.length<10)throw Error('key')
   if(active!==d||!user)throw Error('cancelled')
   stopWatch()
   await task(T('protectIndex'),async()=>{
     d.remote.catalogPass=v.pass
     await d.change(idx=>{idx.rev++})
     d.remote.protectedIndex=true
   })
   return render()
 }
 case 'refresh':await task(T('refresh'),()=>active.refresh());return render()
 case 'folder':{const p=child(folder,(await ask('folder',field('name','name','text','','maxlength="255" required'),'save')).name);await active.change(idx=>idx.mkdir(p));return go(folder)}
 case 'upload':$('#pick').click();return
 case 'sync':return sync()
 case 'open':{
   const n=items[+v]
   if(n.type==='dir')return go(n.path)
   return ['image','audio','video','pdf'].includes(kind(n))?access(n,'preview'):more(n)
 }
 case 'more':return more(items[+v])
 case 'pickAll':{
   const boxes=trashBoxes(),all=boxes.every(box=>box.checked)
   for(const box of boxes)box.checked=!all
   return updateSelection()
 }
 case 'purgeTrash':{
   const drive=active,ids=trashBoxes().filter(box=>box.checked).map(box=>box.dataset.trash)
   if(!ids.length)return
   await confirmAction('purgeTrash',T('purgeWarn')+' ('+ids.length+')')
   if(active!==drive||page!=='trash')throw Error('cancelled')
   await drive.change(idx=>idx.purgeTrash(ids));notify(T('done'));return render()
 }
 case 'restore':await active.change(idx=>idx.restore(v));notify(T('done'));return render()

 }
}
async function formSubmit(form){
 const a=form.dataset.form,v=Object.fromEntries(new FormData(form))
 if(a==='encryption'){
   if(v.encrypt&&(!v.pass||v.pass.length<10||v.repeat!==v.pass))throw Error('key')
   stopWatch();active.pending=null;active.pass=v.encrypt?v.pass:'';notify(T('done'));return render()
 }
 if(a==='options'){
   v.langs=Object.keys(languages).filter(l=>v['l_'+l]).join(',')
   for(const k of ['register','verify','clearSmtp'])v[k]=!!v[k]
 }
 if(token)v.token=token[2]
 const res=await api(a,v)
 if(['login','setup','options'].includes(a)){session(res);if(a==='setup')page='admin'}
 if(['forgot','register','resend','reset','verify'].includes(a)){
   mode='login';token=null;notify(T(['forgot','resend'].includes(a)||a==='register'&&cfg.verify?'sent':'done'))
 }else if(a!=='login')notify(T('done'))
 await render()
 if(a==='login'){lastActivity=Date.now();await restore()}
}
document.addEventListener('submit',e=>{
 const form=e.target
 if(!form.dataset.form)return
 e.preventDefault();if(job||form.dataset.busy)return
 form.dataset.busy='1';const b=form.querySelector('[type=submit]');b.disabled=true
 formSubmit(form).catch(report).finally(()=>{b.disabled=false;delete form.dataset.busy})
})
document.addEventListener('click',e=>{
 if(e.target.closest('.td-info'))return showConnectionHelp(lang,{web:true,configured:Boolean(user&&cfg?.apiId)})
 const b=e.target.closest('[data-act]');if(!b)return
 e.preventDefault();b.disabled=true;click(b.dataset.act,b.dataset.val).catch(report).finally(()=>b.disabled=false)
})
document.addEventListener('input',e=>{if(e.target.id==='search'){term=e.target.value;pager=0;draw()}})
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]'))return
 if(e.key==='Escape'&&$('.shell.expanded')){
   e.preventDefault();setMenu(false);return
 }
 const search=$('#search')
 if(!search||job||$('.shell.expanded'))return
 if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='f'){
   e.preventDefault();search.focus();search.select()
 }else if(e.key==='Escape'&&e.target===search&&term){
   e.preventDefault();term=search.value='';pager=0;draw()
 }
})
const trashBoxes=()=>[...document.querySelectorAll('#body input[data-trash]')]
function updateSelection(){
 const boxes=trashBoxes(),count=boxes.filter(box=>box.checked).length
 $('#body [data-act="pickAll"]').outerHTML=btn('pickAll',count===boxes.length?'pickNone':'pickAll')
 $('#deleteSelection').innerHTML=count?btn('purgeTrash',T('purgeTrash')+' ('+count+')','trash','danger'):''
}
document.addEventListener('change',e=>{
 const el=e.target
 if(el.matches('input[data-trash]'))updateSelection()
 if(el.id==='lang'){language(el.value);render().catch(report)}
 if(el.name==='account'){
   if(job){el.value=active.remote.id;return}
   active=drives.find(d=>d.remote.id===el.value);stopWatch();go('/').catch(report)
 }
 if(el.id==='pick'||el.id==='tree'){const files=[...el.files];el.value='';uploadList(files,folder,el.id==='tree').catch(report)}
})
document.addEventListener('dragover',e=>{e.preventDefault();if(active&&page==='files'&&!dlg.open)$('#list')?.classList.add('over')})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('#list')?.classList.remove('over')})
document.addEventListener('drop',e=>{
 e.preventDefault();$('#list')?.classList.remove('over')
 if(active&&page==='files'&&!dlg.open&&!job)uploadList([...e.dataTransfer.files]).catch(report)
})
window.addEventListener('beforeunload',e=>{if(connecting||job||drives.some(d=>!d.remote.saved)){e.preventDefault();e.returnValue=''}})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
setInterval(async()=>{
 if(user)try{
   if(!job&&Date.now()-lastActivity>30*60*1000){dlg.close();await click('logout','idle');return}
   const s=await api('session')
   if(s.user?.id!==user?.id){await clearSession();location.reload()}
   else if(user&&s.settings.telegramMiB!==cfg.telegramMiB){cfg.telegramMiB=s.settings.telegramMiB;if(!job&&!dlg.open)await render()}
 }catch{}
},60000)
async function boot(){
 registerWorker().catch(()=>{})
 try{session(await api('session'));await render();await restore()}
 catch(e){app.innerHTML=`<div class="loading">${logo}<p>${esc(errorText(e))}</p></div>`}
}
boot()
