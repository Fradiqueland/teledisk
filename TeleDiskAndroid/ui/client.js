import {defaults,prefs,setup,progress as report,transfer,transferRemote,networkError,finishing,gate} from './transfer.js'
import {destinations,edit,exportIndex,importIndex,media} from './tools.js'
import {mount,mounted,publish,unmount,writable,providerChange} from './mount.js'
import {batch} from './batch.js'
import {syncFolder} from './folder.js'
import {countdown,waitForRead} from './countdown.js'
import {floodSeconds} from '../../TeleDiskWeb/src/flood.js'
import {mobile,preferredLanguage} from './mobile.js'
import {apkUrl,readChannel,isUpgrade} from './update.js'
import QRCode from 'qrcode'
import {creator,infoButton,showConnectionHelp} from '../../TeleDiskWeb/src/creator.js'
import {TelegramDisk} from '../../TeleDiskWeb/src/telegram.js'
import {Drive,child} from '../../TeleDiskWeb/src/drive.js'
import {parentOf,baseOf} from '../../TeleDiskWeb/src/catalog.js'
import {$,esc,ic,lang,langs,language,T,bytes,field,check,opt,errorText} from '../../TeleDiskWeb/src/view.js'
import {native,writeBlock,onProvider} from './native.js'

const version=__TELEDISK_ANDROID_VERSION__
const installed={version,code:typeof __TD_CODE__==='number'?__TD_CODE__:0,
 revision:typeof __TD_REVISION__==='number'?__TD_REVISION__:0}
const label=build=>build.version+(build.revision?' r'+build.revision:'')
const main=$('#main'), dlg=$('#dialog'), about=$('#about'), progress=$('#progress')

const portrait='assets/antonio-fradique.webp'
const author=()=>mobile('about')
const button=(id,label,icon='',cls='soft')=>`<button type="button" class="${cls}" id="${id}">${icon?ic(icon):''}${esc(label)}</button>`
let idleWaiters=[],drafts=[],providerBusy=false
let active,controller,folder='/',timer,page=0,stored=false
language(preferredLanguage())

function notice(text){
 clearTimeout(timer)
 $('#notice').textContent=text
 $('#notice').hidden=false
 timer=setTimeout(()=>$('#notice').hidden=true,5500)
}
function update(label,fraction){
 report(label,fraction)
 $('#progress span').textContent=label
 if(fraction==null)$('#progress progress').removeAttribute('value')
 else $('#progress progress').value=fraction
}
async function run(label,fn){
 if(controller)return
 controller=new AbortController()
 $('#notice').hidden=true
 main.inert=true
 $('#top').inert=true
 $('#stop').hidden=false
 $('#stop').textContent=T('cancel')
 progress.hidden=false
 update(label)
 try{await fn(controller.signal)}
 catch(e){
   if(e.name!=='AbortError'&&e.message!=='cancelled'){
     const msg=['planLoad','planEnroll','planSave','planForget','forget'].includes(e.message)?mobile('keyFailure'):
       ['wifi','charging','offline','restricted'].includes(e.message)?mobile(e.message):
       ['tree','treeRead','treeScan'].includes(e.message)?mobile('treeError'):
       e.message?.startsWith('batch')?mobile('batchError'):['empty','nameCollision'].includes(e.message)?T(e.message):
       e.code==='EEXIST'?T('nameCollision'):e.code==='EINVAL'?T('invalid'):({remember:mobile('sessionError'),save:mobile('saveError'),resume:T('restoreError'),disconnect:mobile('sessions')})[e.message]
     if(/^(SESSION_REVOKED|SESSION_EXPIRED|AUTH_KEY_UNREGISTERED|AUTH_KEY_DUPLICATED|USER_DEACTIVATED)$/.test(e.text)){
       notice(T('tgLost')+(stored?' · '+mobile('forget'):''))
     }else if(/^(FLOOD|PHONE_NUMBER_FLOOD|PHONE_PASSWORD_FLOOD)/.test(e.text)){
       notice(T('tgWait')+(Number.isSafeInteger(e.seconds)?' · '+e.seconds+' s':''))
     }else notice(msg||errorText(e))
   }
 }finally{
   if(mounted()){
     try{await publish()}catch{await unmount().catch(()=>{});notice(T('error'));render()}
   }
   controller=null;for(const done of idleWaiters.splice(0))done()
   progress.hidden=true;main.inert=false;$('#top').inert=false
 }
}
$('#stop').onclick=()=>controller?.abort()

function ask(title,content='',label=T('confirm')){
 return new Promise((resolve,reject)=>{
   dlg.innerHTML=`<form><h2>${esc(title)}</h2>${content}<div class="actions">${button('cancel',T('cancel'))}${label?`<button class="primary">${esc(label)}</button>`:''}</div></form>`
   const form=dlg.querySelector('form')
   let result
   form.onsubmit=e=>{e.preventDefault();result=Object.fromEntries(new FormData(form));dlg.close()}
   $('#cancel').onclick=()=>dlg.close()
   dlg.onclose=()=>{
     dlg.replaceChildren()
     if(result)resolve(result);else reject(Error('cancelled'))
   }
   dlg.showModal()
 })
}
async function phrase(title,confirm=false,warning=T('warning')){
 const extra='required minlength="10" maxlength="4096" autocomplete="off"'
 const v=await ask(title,field('pass','phrase','password','',extra)+(confirm?field('repeat','confirm','password','',extra)+'<p>'+warning+'</p>':''))
 if(confirm&&v.pass!==v.repeat)throw Error('key')
 return v.pass
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a')
 if(!a)return
 e.preventDefault()
 native('link',a.href).catch(()=>notice(T('error')))
})
let checking,installing=false,updateFound=false
try{
 const cached=JSON.parse(localStorage.getItem('td-offer'))
 if(cached&&dailyEnabled())updateFound=isUpgrade(cached,installed)
}catch{}
function channel(){
 checking??=native('update').then(data=>{
   return readChannel(JSON.parse(data))
 }).finally(()=>{checking=null})
 return checking
}
function dailyEnabled(){try{return localStorage.getItem('td-check-updates')==='yes'}catch{return false}}
async function dailyCheck(){
 try{
   if(document.hidden||!dailyEnabled()||Date.now()-Number(localStorage.getItem('td-checked')||0)<86400000)return
   const info=await channel()
   if(!dailyEnabled())return
   localStorage.setItem('td-checked',String(Date.now()))
   localStorage.setItem('td-offer',JSON.stringify(info))
   updateFound=isUpgrade(info,installed)
   $('#quickUpdate')?.classList.toggle('available',updateFound)
 }catch{}
}
document.addEventListener('visibilitychange',dailyCheck)
setInterval(dailyCheck,3600000)
async function installUpdate(info){
 if(installing)return
 const status=$('#updateStatus'), apply=$('#installUpdate'), check=$('#checkUpdates')
 if(controller||providerBusy){status.textContent=mobile('retryUpdate');return}
 installing=true
 apply.disabled=check.disabled=true
 status.textContent=mobile('verifyApk')
 try{
   await native('installUpdate',JSON.stringify(info))
   status.textContent=mobile('confirmUpdate')
 }catch{status.textContent=mobile('retryUpdate')}
 finally{installing=false;apply.disabled=check.disabled=false}
}
async function checkUpdates(){
 if(installing)return
 const apply=$('#installUpdate')
 apply.hidden=true
 const btn=$('#checkUpdates'), status=$('#updateStatus'), link=$('#getUpdate')
 btn.disabled=true
 link.hidden=true
 status.textContent=mobile('checking')
 try{
   const info=await channel()
   updateFound=isUpgrade(info,installed)
   $('#quickUpdate')?.classList.toggle('available',updateFound)
   if(updateFound){
     status.textContent=mobile('available')+' · '+label(info)+'. '+mobile('confirmUpdate')
     apply.hidden=link.hidden=false
     apply.onclick=()=>installUpdate(info)
   }else status.textContent=mobile('current')
 }catch{
   status.textContent=mobile('updateError')
 }finally{
   btn.disabled=false
 }
}
function showAuthor(){
 about.innerHTML=`<div class="bar"><h2>${author()}</h2>${button('closeAbout','', 'cancel','')}</div>
 <div class="updates">
   <small dir="ltr">TeleDisk Android · ${label(installed)}</small>
   ${button('checkUpdates',mobile('check'),'refresh')}
   <p role="status" id="updateStatus"></p>
   <button id="installUpdate" type="button" class="primary" hidden>${mobile('allUpdates')}</button>
   <a id="getUpdate" href="${apkUrl}" hidden>${T('download')} APK ↗</a>
   <label class="daily"><input type="checkbox" id="dailyUpdates" ${dailyEnabled()?'checked':''}>${mobile('autoUpdates')}</label>
   <details id="parts"><summary>${mobile('components')}</summary><div dir="ltr"></div></details>
 </div>
 <aside>${creator(lang,{platform:'android'})}</aside>
 <a class="extra" href="https://github.com/Fradiqueland/teledisk/releases">GitHub · ${mobile('releases')} ${ic('external')}</a>
 <div class="center">${button('licenses',mobile('licenses'),'','')}</div>
 `
 $('#dailyUpdates').onchange=e=>{
   try{
     localStorage.setItem('td-check-updates',e.target.checked?'yes':'no')
     if(e.target.checked)dailyCheck()
     else{localStorage.removeItem('td-offer');localStorage.removeItem('td-checked')}
   }catch{e.target.checked=false}
 }
 $('#parts').ontoggle=async e=>{
   const box=e.target.lastElementChild
   if(!e.target.open||box.childElementCount)return
   try{
     const items=await (await fetch('components.json')).json()
     box.innerHTML=Object.entries(items).map(([id,v])=>'<div><span>'+esc(id)+'</span><b>'+esc(v)+'</b></div>').join('')
   }catch{box.textContent=T('error')}
 }
 $('#checkUpdates').onclick=checkUpdates
 $('#closeAbout').ariaLabel=T('cancel')
 $('#closeAbout').onclick=()=>about.close()
 $('#licenses').onclick=async()=>{
   const text=await (await fetch('licenses.txt')).text()
   about.close()
   await ask(mobile('licenses'),'<pre>'+esc(text)+'</pre>',null).catch(()=>{})
 }
 about.showModal()
 about.scrollTop=0
}
function changeLanguage(event){
 const form=$('#login')
 const draft=form&&[...form.elements].filter(el=>el.name).map(el=>[el.name,el.value,el.checked])
 const query=$('#query')?.value
 language(event.target.value)
 $('#notice').hidden=true
 render()
 if(draft){
   const fields=$('#login').elements
   for(const [name,value,checked] of draft){
     fields[name].value=value
     if(fields[name].type==='checkbox')fields[name].checked=checked
   }
   fields.method.dispatchEvent(new Event('change'))
 }
 if(query){$('#query').value=query;list()}
}
function render(){
 $('#top').innerHTML=`<img alt="" src="icon.png"><b>TeleDisk</b>${button('quickUpdate',mobile('updateApp'),'refresh',updateFound?'soft available':'soft')}${langs()}${infoButton(lang)}
 <button class="by" aria-label="${author()}"><img alt="Antonio Fradique" src="${portrait}"></button>`
 $('#quickUpdate').ariaLabel=mobile('check')
 $('#quickUpdate').onclick=()=>{showAuthor();checkUpdates()}
 $('.by').onclick=showAuthor
 $('.td-info').onclick=()=>showConnectionHelp(lang,{android:{
   start:mobile('setup'),keys:mobile('keys'),scan:mobile('scan'),
   files:mobile('filesHelp')+'<br><br>'+mobile('manageHelp'),session:mobile('sessionHelp')
 }})
 $('#lang').onchange=changeLanguage
 if(active){
   if(active.index.get(folder)?.type!=='dir')folder='/'
   files()
 }else login()
 main.insertAdjacentHTML('beforeend',`<div class="center">${button('author','Antonio Fradique · '+author(),'external','')}</div>`)
 $('#author').onclick=showAuthor
}
// A Telegram code request needs a new user action after the wait.
// Keep the deadline when changing language or switching to QR and back.
let codeDeadline=0,stopCodeTimer
function showCodeWait(){
 stopCodeTimer?.()
 const form=$('#login')
 if(!form)return
 const btn=form.querySelector('button.primary'),message=$('#codeWait')
 const phone=form.elements.method.value==='phone'
 function paint(left){
   btn.disabled=left>0
   message.hidden=!left
   $('#codeSeconds').textContent=left+' s'
   $('#connectLabel').textContent=T(phone&&codeDeadline?'tgRetry':'connect')
 }
 if(phone&&codeDeadline)stopCodeTimer=countdown(codeDeadline,paint)
 else paint(0)
}
function login(){
 stopCodeTimer?.()
 main.innerHTML=`<section class="hero"><small>ANDROID · ${version}</small><h1>${T('tag')}</h1>
 <p>${mobile('intro')}</p></section>
 ${stored?`<section class="card stack">${button('resume',T('connect'),'connect','primary')}${button('forget',mobile('forget'))}${button('eraseKeys',mobile('eraseKeys'),'trash','danger')}</section>`:
 `<form class="card" id="login"><h2>${T('connect')}</h2>
 <p>${mobile('credentials')} <a href="https://my.telegram.org/apps"><bdi>my.telegram.org/apps ${ic('external')}</bdi></a></p>
 ${field('apiId','API ID','text','','required inputmode="numeric" pattern="[0-9]{1,10}" autocomplete="off"')}
 ${field('apiHash','API hash','password','','required pattern="[0-9a-fA-F]{32}" autocomplete="off"')}
 ${opt('method',[['phone',T('phone')],['qr',T('qrLabel')]],'phone')}
 <div id="number">${field('phone','phone','tel','','required pattern="[+][1-9][0-9]{6,14}" placeholder="+…" autocomplete="tel"')}</div>
 ${check('remember',mobile('stay'),false)}
 <p>${mobile('privacy')}</p>
 <div id="codeWait" hidden><p>${T('tgWait')}</p><strong id="codeSeconds" role="timer" dir="ltr"></strong></div>
 <button class="primary">${ic('connect')}<span id="connectLabel">${T('connect')}</span></button></form>`}`
 if(stored){
   $('#eraseKeys').onclick=()=>run(mobile('eraseKeys'),eraseLocal)
   $('#resume').onclick=()=>run(T('connect'),async signal=>connect(JSON.parse(await native('resume')),signal,true))
   $('#forget').onclick=()=>run(T('disconnect'),async()=>{
     await ask(T('disconnect'),'<p>'+mobile('revoke')+'</p>')
     await native('forget');stored=false;render()
   })
   return
 }
 const form=$('#login')
 form.elements.method.onchange=e=>{
   form.elements.phone.disabled=$('#number').hidden=e.target.value==='qr'
   showCodeWait()
 }
 showCodeWait()
 form.onsubmit=e=>{
   e.preventDefault()
   const data=Object.fromEntries(new FormData(form))
   if(data.phone&&Date.now()<codeDeadline)return
   data.apiId=Number(data.apiId)
   if(data.apiId<1||data.apiId>2147483647){form.elements.apiId.focus();notice('API ID · 1–2147483647');return}
   run(T('connect'),signal=>connect(data,signal,false))
 }
}

async function connect(data,signal,resume){
 let remote,qr,restored,closing=false
 try{
   if(resume){
     restored=await loadPlan(data.owner,true)
     if(restored?.locked)throw Error('planLoad')
     signal.throwIfAborted()
     remote=await TelegramDisk.resume(data,signal)
     applyCatalog(remote,restored)
   }
   else{
     const closeQR=async()=>{if(qr){dlg.close();await qr;qr=null}}
     if(!data.phone){
       qr=ask(T('qrLabel'),'<canvas></canvas><p>'+mobile('scan')+'</p>',null).catch(()=>{if(!closing)controller?.abort()})
     }
     async function finish(){closing=true;await closeQR()}
     let codeAttempts=0,passwordAttempts=0
     try{
       remote=await TelegramDisk.connect(data.apiId,data.apiHash,url=>{
         if($('canvas'))QRCode.toCanvas($('canvas'),url,{width:240,margin:2}).catch(()=>controller.abort())
       },async()=>{await finish();return (await ask('Telegram · 2FA',(passwordAttempts++?'<p>'+T('key')+'</p>':'')+field('two','password','password','','required autocomplete="off"'))).two},
       signal,data.phone,async()=>(await ask('Telegram',(codeAttempts++?'<p>'+T('tgCode')+'</p>':'')+'<p>'+mobile('codeHint')+'</p>'+field('code','code','text','','required autocomplete="one-time-code"'))).code.trim())
     }catch(e){
       const seconds=floodSeconds(e)
       if(!data.phone||!seconds||signal.aborted)throw e
       codeDeadline=Date.now()+seconds*1000
       showCodeWait()
       $('#codeWait').scrollIntoView({block:'nearest'})
       return
     }finally{await finish()}
     codeDeadline=0
   }
   signal.throwIfAborted()
   remote.requestPass=()=>phrase(T('unlockCatalog'))
   const drive=new Drive(transferRemote(remote))
   await remote.opening(signal,async(seconds,canRetry)=>{
     if(!canRetry)throw Error('tgWait')
     await waitForRead(seconds,signal,left=>update('Telegram · '+left+' s'))
     update(T('connect'))
   },async()=>{
     await remote.locate(async()=>{
       if(resume)throw Error('channelRead')
       await ask(T('createChannel'),'<p>'+mobile('channelHint')+'</p>');return true
     },signal)
     if(resume&&remote.owner!==data.owner)throw Error('unsafe')
     await drive.refresh()
   })
   signal.throwIfAborted()
   if(!resume&&data.remember){
     await native('remember',JSON.stringify({apiId:data.apiId,apiHash:data.apiHash,session:await remote.client.exportSession(),user:remote.id,owner:remote.owner}))
     stored=true
   }
   active=drive;remote=null;folder='/';drafts=[];render();await loadDrafts()
   if(resume){
     try{
       watch=restored
       if(watch){startTimer(watch);await native('schedule');render()}
     }catch{await stopSync();notice(mobile('treeError'))}
   }
 }finally{
   if(remote)await (resume?remote.suspend():remote.close()).catch(()=>{})
 }
}

let view='files',watch
const selectedTrash=new Set()
const historyView=()=>view==='trash'||view==='version'
const title=k=>['toDisk','toDevice','mount','unmount','verifyFile','discardDraft','transfers','keysTitle','keyMode','eraseKeys'].includes(k)?mobile(k):T(k)
function choices(heading,actions,details=''){
 const result=ask(heading,(details?'<p>'+esc(details)+'</p>':'')+'<div class="choices">'+actions.map(([key,icon])=>`<button type="submit" class="${['remove','eraseKeys'].includes(key)?'danger':'soft'}" data-action="${key}">${ic(icon||key)}${esc(title(key))}</button>`).join('')+'</div><input type="hidden" name="choice">',null)
 dlg.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>dlg.querySelector('[name=choice]').value=b.dataset.action)
 return result.then(v=>{if(!v.choice)throw Error('cancelled');return v.choice})
}
function files(){
 selectedTrash.clear()
 const stats=active.index.stats()
 const here=view==='files',history=Object.values(active.index.meta.history||{}).filter(h=>!h.restored)
 const tabs=['files','recent','trash','version']
 main.innerHTML=`<section class="hero"><small>TELEGRAM · ${esc(active.remote.label)}</small><h1>${bytes(stats.bytes)}</h1><p>${stats.files} · ${T('files')}</p></section>
 <div class="tabs">${tabs.map(k=>`<button data-tab="${k}" aria-pressed="${k===view}">${ic(k)}<span>${T(k)}${history.some(h=>h.kind===k)?' · '+history.filter(h=>h.kind===k).length:''}</span></button>`).join('')}</div>
 ${here?`<div class="actions">${button('add',T('upload'),'upload','primary')}${button('mkdir',T('folder'),'folder')}</div>`:''}
 ${here?button('batch','Android ⇄ TeleDisk','sync','status'):''}
 <div class="tools">${here||watch?button('sync',T(watch?'stopSync':'sync'),'sync',watch?'danger':'soft'):''}${button('tools',T('settings'),'settings')}</div>
 ${watch?`<p class="status">${T('syncActive')} · <bdi>${esc(watch.path)}</bdi></p>`:''}
 ${mounted()?`<button id="unmount" class="status">${ic('disk')}${writable()?mobile('writing')+' · ':''}${mobile('unmount')}</button>`:''}
 <div id="drafts"></div>
 <input id="query" type="search" placeholder="${T('search')}" aria-label="${T('search')}">
 <div class="bar">${!here||folder!=='/'?button('up','','back',''):''}<h2>${here&&folder!=='/'?esc(folder):T(view)}</h2>${button('refresh','','refresh','')}</div>
 <div id="trashTools"></div>
 <div id="list" class="card"></div><div class="actions" id="pages"></div>
 <div class="center">${button('logout',T('disconnect'),'disconnect','')}</div>`
 for(const b of main.querySelectorAll('[data-tab]'))b.onclick=()=>go(b.dataset.tab==='files'?'/':folder,b.dataset.tab)
 if($('#up')){$('#up').ariaLabel=T('back');$('#up').onclick=()=>go(here?parentOf(folder):folder)}
 $('#query').oninput=()=>{selectedTrash.clear();page=0;list()}
 if(here){
   $('#batch').onclick=()=>run('Android ⇄ TeleDisk',async()=>{
     try{await batch(active,folder,controller,{ask,choices,phrase,update});notice(T('done'))}
     finally{render()}
   })
   $('#add').onclick=()=>$('#upload').click()
   $('#mkdir').onclick=()=>run(T('folder'),async signal=>{
     const {name}=await ask(T('folder'),field('name','name','text','','required maxlength="255"'))
     await active.change(index=>index.mkdir(child(folder,name)),signal);render()
   })
 }
 showDrafts()
 $('#tools').onclick=()=>run(T('settings'),settings)
 if($('#sync'))$('#sync').onclick=()=>run(T('sync'),watch?stopSync:startSync)
 if($('#unmount'))$('#unmount').onclick=()=>run(mobile('unmount'),async()=>{await unmount();render()})
 $('#refresh').ariaLabel=T('refresh')
 $('#refresh').onclick=()=>run(T('refresh'),async()=>{
   await active.refresh();render()
 })
 $('#logout').onclick=()=>run(T('disconnect'),async()=>{
   await ask(T('disconnect')+'?')
   if(watch)await stopSync()
   await unmount()
   await native('forget')
   const current=active;active=null;stored=false;view='files';page=0;render()
   await current.remote.close()
 })
 list()
}
function go(path,tab='files'){folder=path;view=tab;page=0;render();window.scrollTo(0,0)}
function list(){
 const q=$('#query').value.trim().toLowerCase(),idx=active.index
 const history=historyView(),recent=view==='recent'
 let rows
 if(history)rows=Object.values(idx.meta.history||{}).filter(h=>!h.restored&&h.kind===view).sort((a,b)=>b.time-a.time)
 else if(recent)rows=[...idx.nodes.values()].filter(n=>n.type==='file').sort((a,b)=>b.mtime-a.mtime)
 else{
   rows=q?[...idx.nodes.values()].filter(n=>n.path!=='/'):idx.list(folder)
   rows.sort((a,b)=>a.type===b.type?baseOf(a.path).localeCompare(baseOf(b.path),lang):a.type==='dir'?-1:1)
 }
 if(q)rows=rows.filter(n=>baseOf(n.path).toLowerCase().includes(q))
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/50)-1))
 const trash=view==='trash',tools=$('#trashTools')
 function selection(){
   tools.innerHTML=trash&&rows.length?'<div class="actions">'+button('pickAll',T(selectedTrash.size===rows.length?'pickNone':'pickAll'))+
     (selectedTrash.size?button('purgeTrash',T('purgeTrash')+' ('+selectedTrash.size+')','trash','danger'):'')+'</div>':''
   if($('#pickAll'))$('#pickAll').onclick=()=>{
     const all=selectedTrash.size===rows.length
     selectedTrash.clear();if(!all)for(const h of rows)selectedTrash.add(h.id)
     list()
   }
   if($('#purgeTrash'))$('#purgeTrash').onclick=()=>run(T('purgeTrash'),async signal=>{
     const ids=[...selectedTrash]
     await ask(T('purgeTrash')+' · '+ids.length,'<p>'+esc(T('purgeWarn'))+'</p>',T('purgeTrash'))
     await active.change(index=>index.purgeTrash(ids),signal);render();notice(T('done'))
   })
 }
 selection()
 $('#list').onchange=e=>{
   const box=e.target
   if(!trash||!box.matches('input[data-trash]'))return
   if(box.checked)selectedTrash.add(box.dataset.trash);else selectedTrash.delete(box.dataset.trash)
   selection()
 }
 const slice=rows.slice(page*50,page*50+50)
 $('#list').innerHTML=slice.map((item,i)=>{
   const n=history?item.nodes[0]:item,dir=n.type==='dir'
   const detail=history?new Date(item.time).toLocaleString(lang):dir?idx.list(n.path).length:bytes(n.size)
   const name=esc(baseOf(n.path))
   return `<div class="entry">${trash?`<label class="trashMark"><input type="checkbox" data-trash="${esc(item.id)}" aria-label="${esc(item.path)}" ${selectedTrash.has(item.id)?'checked':''}></label>`:''}<button class="row" data-id="${i}">${ic(dir?'dir':media(n.path)||'file')}<span><bdi>${name}</bdi><small>${q||recent||history?esc(parentOf(n.path))+' · ':''}${detail}</small></span>${n.parts?.[0]?.seal?ic('password'):''}${ic(history?'restore':dir?'chev':'download')}</button>${history?'':`<button class="more" data-id="${i}" aria-label="${T('menu')} · ${name}">${ic('more')}</button>`}</div>`
 }).join('')||`<p class="empty">${T(q?'noMatches':'empty')}</p>`
 $('#list').onclick=e=>{
   const b=e.target.closest('button')
   if(!b)return
   const n=slice[+b.dataset.id]
   if(history)return run(T('restore'),async signal=>{
     await ask(T('restore'),'<p>'+esc(n.path)+' · '+new Date(n.time).toLocaleString(lang)+'</p>')
     const path=await active.change(idx=>idx.restore(n.id),signal)
     go(parentOf(path));notice(T('done')+' · '+path)
   })
   if(b.classList.contains('more'))return run(T('menu'),signal=>manage(n,signal))
   if(n.type==='dir')go(n.path)
   else run(T('download'),signal=>download(n,signal))
 }
 $('#pages').innerHTML=(page?button('prev',T('back')):'')+((page+1)*50<rows.length?button('next',T('nextPage')):'')
 if($('#prev'))$('#prev').onclick=()=>{page--;list()}
 if($('#next'))$('#next').onclick=()=>{page++;list()}
}

async function manage(n,signal){
 const actions=[['rename'],['copy'],['move'],['remove','trash']]
 if(n.type==='file'){
   actions.unshift(['download'],['verifyFile','security'])
   if(media(n.path))actions.unshift(['preview'])
 }
 const action=await choices(baseOf(n.path),actions)
 update(title(action))
 if(action==='download'||action==='preview')return download(n,signal,action==='preview')
 if(action==='verifyFile'){
   const pass=n.parts.some(p=>p.seal)?await phrase(T('phrase')):''
   await transfer('download',controller,()=>active.read(n,pass,gate,p=>update(baseOf(n.path),p),signal))
   notice(T('done')+' · '+(n.sha256?'SHA-256 · '+n.sha256:bytes(n.size)))
   return
 }
 if(action==='remove'){
   await ask(T('remove'),'<p>'+esc(n.path)+'</p>')
   await active.change(idx=>idx.remove(n.path),signal)
   go(active.index.get(folder)?folder:'/')
 }else{
   const dest=action==='rename'?'':`<label class="field">${T('dest')}${opt('dest',destinations(active.index,n),parentOf(n.path))}</label>`
   const data=await ask(T(action),dest+field('name','name','text',baseOf(n.path),'required maxlength="255"'))
   go(await edit(active,n,action,data,signal))
 }
 notice(T('done'))
}

function option(key,value){
 return '<label class="check"><input type="checkbox" name="'+key+'" '+(value?'checked':'')+'>'+esc(mobile(key))+'</label>'
}
async function settings(signal){
 const remote=active.remote
 const actions=[['transfers','sync'],['keysTitle','security'],[mounted()?'unmount':'mount','disk'],['exportIndex','download'],['importIndex','upload']]
 if(!remote.protectedIndex)actions.push(['protectIndex','security'])
 const action=await choices(T('settings'),actions)
 update(title(action))
 if(action==='keysTitle')return manageKeys()
 if(action==='transfers'){
   const data=await ask(mobile('transfers'),Object.keys(defaults).map(k=>option(k,prefs[k])).join('')+
     '<p>'+mobile('scheduleHelp')+'</p>',T('save'))
   for(const k of Object.keys(defaults))prefs[k]=Boolean(data[k])
   if(!prefs.automatic&&watch)await stopSync()
   if(!prefs.background&&watch?.persist){await native('planForget');watch.persist=false;watch.mode='memory'}
   await native('configure',JSON.stringify({...prefs,watch:Boolean(watch)}))
   if(prefs.notify&&prefs.background)await native('notifyPermission','explicit')
   notice(T('done'));return
 }
 if(action==='mount'){
   const opts=await ask(mobile('mount'),'<p>'+mobile('mountHelp')+'</p>'+
     '<label class="check"><input type="checkbox" name="writable">'+mobile('write')+'</label><p>'+mobile('writeHelp')+'</p><p>'+mobile('accessNote')+'</p>')
   await mount(active,Boolean(opts.writable));render();return
 }
 if(action==='unmount'){await unmount();render();return}
 if(action==='exportIndex'){await exportIndex(active,signal)}
 if(action==='importIndex'){
   const {file}=await ask(T(action),'<input name="file" type="file" accept=".json,.tdc" required>')
   go(await importIndex(active,file,signal))
 }
 if(action==='protectIndex'){
   const pass=await phrase(T(action),true,T('vaultNote'))
   if(watch?.persist){await native('planForget');watch.persist=false;watch.mode='memory'}
   remote.catalogPass=pass
   try{await active.change(idx=>idx.changed(),signal);remote.protectedIndex=true}
   catch(e){remote.catalogPass='';throw e}
   render()
 }
 notice(T('done'))
}

async function stopSync(){
 if(watch){
   clearInterval(watch.timer)
   watch.pass=''
   watch=null
 }
 await native('unschedule')
 await native('treeClose')
 render()
}
const labels=()=>({title:mobile('keysTitle'),cancel:T('cancel')})
const canPersist=()=>stored&&prefs.background&&prefs.automatic
const protectedWatch=()=>Boolean(watch&&(watch.pass||active.remote.protectedIndex))
function snapshot(drive,w){
 return {owner:drive.remote.owner,parent:w.parent,path:w.path,known:[...w.known],
   files:Boolean(w.pass),catalog:Boolean(drive.remote.protectedIndex)}
}
async function loadPlan(owner,interactive=false){
 const raw=await native('planLoad',JSON.stringify({owner,interactive,...labels()}))
 if(!raw)return null
 const plan=JSON.parse(raw)
 if(plan.locked)return {locked:true}
 if(plan.owner!==owner||!Array.isArray(plan.known))throw Error('unsafe')
 const {filePass='',catalogPass='',mode='plain',files=false,catalog=false}=plan
 if(files!==Boolean(filePass)||catalog!==Boolean(catalogPass)||
    (files||catalog)!==['bio','auto'].includes(mode)||(!interactive&&mode==='bio'))throw Error('unsafe')
 return {owner,parent:plan.parent,path:plan.path,mode,persist:true,pass:filePass,catalogPass,
   started:true,known:new Map(plan.known)}
}
function applyCatalog(remote,w){
 if(w?.catalogPass){
   remote.catalogPass=w.catalogPass
   remote.protectedIndex=true
   w.catalogPass=''
 }
}
async function eraseLocal(){
 await ask(mobile('eraseKeys'),'<p>'+esc(mobile('eraseWarning'))+'</p>',mobile('eraseKeys'))
 if(watch)await stopSync()
 await unmount()
 await native('forget')
 const old=active
 active=null;stored=false;view='files';folder='/';page=0;drafts=[]
 render()
 if(old){
   old.pending=null
   old.remote.catalogPass=''
   await old.remote.suspend().catch(()=>{})
 }
 notice(T('done'))
}
async function chooseProtection(selected='memory'){
 const supported=await native('bioAvailable')==='yes'
 const options=[['memory','memoryKey'],['auto','autoKey'],['bio','bioKey']]
 const content='<div class="keyOptions">'+options.map(([id,text])=>
   '<label><input type="radio" name="keyMode" value="'+id+'" '+(selected===id?'checked ':'')+
   (id==='bio'&&!supported?'disabled ':'')+'required><span>'+esc(mobile(text))+'</span></label>').join('')+
   '</div>'+(!supported?'<p>'+esc(mobile('bioMissing'))+'</p>':'')+'<p>'+esc(mobile('keyRisk'))+'</p>'
 const {keyMode}=await ask(mobile('keysTitle'),content,T('save'))
 if(!keyMode||keyMode==='bio'&&!supported)throw Error('cancelled')
 return keyMode
}
async function saveMode(mode){
 if(mode==='memory'){
   if(watch.persist)await native('planForget')
   watch.persist=false
 }else{
   if(!canPersist()||!protectedWatch())throw Error('unsafe')
   await native('planEnroll',JSON.stringify({...snapshot(active,watch),mode,...labels(),
     filePass:watch.pass,catalogPass:active.remote.catalogPass||''}))
   watch.persist=true
 }
 watch.mode=mode
 render()
}
async function manageKeys(){
 const canEdit=canPersist()&&protectedWatch()
 const actions=canEdit?[['keyMode','security']]:[]
 actions.push(['eraseKeys','trash'])
 const details=canEdit?mobile(({auto:'autoKey',bio:'bioKey'})[watch.mode]||'memoryKey'):mobile('keySetup')
 const choice=await choices(mobile('keysTitle'),actions,details)
 if(choice==='eraseKeys')return eraseLocal()
 await saveMode(await chooseProtection(watch.mode||'memory'))
 notice(T('done'))
}
function startTimer(w){
 clearInterval(w.timer)
 w.timer=setInterval(()=>{
   if(!prefs.automatic||watch!==w||controller||document.hidden||$('dialog[open]')||$('#query')?.value)return
   run(T('sync'),signal=>scan(signal,false,true))
 },300000)
}
async function scan(signal,scheduled=false,automatic=false){
 const w=watch
 try{
   if(automatic&&await native('conditions','sync'))return
   await transfer('sync',controller,async()=>{
     await syncFolder(active,w,signal,(path,p)=>update(path,p),path=>ask(T('replace'),'<p>'+esc(path)+'</p>'))
     if(w.persist)await native('planSave',JSON.stringify(snapshot(active,w)))
   },scheduled)
   render()
   notice(T('done')+' · '+w.path)
 }catch(e){
   if(!w.started||(!networkError(e)&&!signal.aborted&&!['wifi','charging'].includes(e.message))){
     await stopSync()
   }
   throw e
 }finally{active.pending=null}
}
async function startSync(signal){
 const root=await native('tree')
 let mode='memory'
 try{
   signal.throwIfAborted()
   const path=child(folder,root)
   const eligible=canPersist()
   const confirm=ask(T('sync'),'<p>'+T('dest')+' · <bdi>'+esc(path)+'</bdi></p><p>'+mobile('syncHelp')+'</p>'+
     check('encrypt','encrypt',false)+(eligible?option('persist',false):'<p>'+esc(mobile('keySetup'))+'</p>'))
   const {encrypt,persist}=await confirm
   const pass=encrypt?await phrase(T('encrypt'),true):''
   if(eligible&&persist)mode=pass||active.remote.protectedIndex?await chooseProtection():'plain'
   watch={parent:folder,path,pass,known:new Map(),persist:mode==='plain',mode:mode==='plain'?'plain':'memory'}
 }catch(e){await native('treeClose');throw e}
 await scan(signal)
 if(!prefs.automatic){await stopSync();return}
 startTimer(watch)
 await native('schedule')
 if(mode==='auto'||mode==='bio'){
   // An interrupted prompt leaves only a running, memory-only watch.
   await saveMode(mode)
   notice(T('done')+' · '+mobile(mode==='bio'?'bioKey':'autoKey'))
 }
}
// A worker can use a living session, or reopen only a separately authorized
// watch. A cold scan never signs the visible user in or prompts for a secret.
async function scheduledScan(){
 let outcome='retry'
 try{
   if(controller||$('dialog[open]'))return
   if(!prefs.automatic||!prefs.background){outcome='idle';return}
   if(await native('conditions','sync')){outcome='skip';return}
   if(active&&!watch){outcome='idle';return}
   await run(T('sync'),async signal=>{
     if(active){
       try{await scan(signal,true,true);outcome='ok'}
       catch(e){if(!watch)outcome='idle';throw e}
       return
     }
     let remote
     try{
       const raw=await native('resume')
       if(!raw){outcome='idle';return}
       const session=JSON.parse(raw),w=await loadPlan(session.owner)
       if(!w){outcome='idle';return}
       if(w.locked){outcome='skip';return}
       await transfer('sync',controller,async()=>{
         remote=await TelegramDisk.resume(session,signal)
         await remote.locate(async()=>false,signal)
         if(remote.owner!==w.owner)throw Error('unsafe')
         applyCatalog(remote,w)
         const drive=new Drive(transferRemote(remote))
         await syncFolder(drive,w,signal,(path,p)=>update(path,p),()=>{throw Error('syncChanged')})
         await native('planSave',JSON.stringify(snapshot(drive,w)))
       },true)
       outcome='ok'
     }catch(e){
       if(e.message==='planLoad'){outcome='skip';throw e}
       if(!signal.aborted&&!networkError(e)&&!['wifi','charging'].includes(e.message)){
         outcome='idle';await native('treeClose')
       }
       throw e
     }finally{if(remote)await remote.suspend().catch(()=>{})}
   })
 }finally{await native('scheduledDone',outcome)}
}

$('#upload').onchange=e=>{
 const items=[...e.target.files]
 e.target.value=''
 if(!items.length)return
 run(T('upload'),async signal=>{
   const opts=await ask(T('upload'),'<p>'+items.length+' · '+bytes(items.reduce((v,f)=>v+f.size,0))+'</p>'+check('encrypt','encrypt',false))
   const pass=opts.encrypt?await phrase(T('encrypt'),true):''
   try{await transfer('upload',controller,async()=>{
     for(const file of items){
       signal.throwIfAborted()
       const path=child(folder,file.name)
       if(active.index.get(path))await ask(T('replace'),'<p>'+esc(path)+'</p>')
       await active.upload(file,path,pass,p=>update(p===1?T('saveIndex'):file.name,p),signal)
     }
     notice(T('done'))
   })}finally{active.pending=null;render()}
 })
}

async function download(n,signal,preview=false){
 const pass=n.parts.some(p=>p.seal)?await phrase(T('phrase')):''
 try{
   if(!preview)await native('chooseSave',baseOf(n.path))
   await transfer('download',controller,async()=>{
     await native('begin')
     await active.read(n,pass,writeBlock,p=>update(baseOf(n.path),p),signal)
     signal.throwIfAborted()
     await native('ready')
     finishing()
     if(!preview)await native('saveTo')
   })
   $('#stop').hidden=true
   if(preview)await native('preview',JSON.stringify({name:baseOf(n.path),kind:media(n.path),
     back:T('back'),previous:mobile('previous'),next:T('nextPage')}))
   else{
     notice(T('done'))
   }
 }finally{await native('discard')}
}
window.goBack=()=>{
 const open=$('dialog[open]')
 if(open){open.close();return}
 if(controller)return
 if(active&&$('#query').value){$('#query').value='';list();return}
 if(active&&view!=='files'){go(folder);return}
 if(active&&folder!=='/')go(parentOf(folder))
 else native('exit')
}
render()
dailyCheck()
setup(scheduledScan).catch(()=>notice(T('error')))
native('resume').then(value=>{if(value&&!controller&&!active){stored=true;render()}}).catch(()=>{
 stored=true;render();notice(T('restoreError'))
})

function showDrafts(){
 const box=$('#drafts')
 if(!box)return
 box.replaceChildren()
 if(!drafts.length)return
 const note=document.createElement('p')
 note.textContent=mobile('unsent')
 box.append(note)
 for(const item of drafts){
   const b=document.createElement('button')
   b.className='status'
   b.textContent=item.name+' · '+bytes(item.size)+' · '+new Date(item.time).toLocaleString(lang)
   b.onclick=()=>run(item.name,async()=>{
     const args=JSON.stringify({owner:active.remote.owner,token:item.token})
     const action=await choices(item.name,[['download'],['discardDraft','trash']])
     if(action==='download'){
       try{
         await native('draftExport',args)
         await native('save',item.name)
       }finally{await native('discard')}
     }else{
       await ask(mobile('discardDraft')+'?','<p>'+esc(item.name)+'</p>')
       await native('draftDelete',args)
       await loadDrafts()
     }
   })
   box.append(b)
 }
}
async function loadDrafts(){
 const drive=active
 if(!drive)return
 try{
   const data=await native('draftList',JSON.stringify({owner:drive.remote.owner}))
   if(active===drive){drafts=JSON.parse(data||'[]');showDrafts()}
 }catch{notice(T('error'))}
}

onProvider(async req=>{
 const drive=active
 if(!drive||!writable())return ''
 // Never deadlock a directory request behind TeleDisk's own file picker.
 if(req.action!=='save'&&controller&&!providerBusy)return ''
 while(controller)await new Promise(resolve=>idleWaiters.push(resolve))
 if(drive!==active||!writable())return ''
 let receipt=''
 providerBusy=true
 try{
   await run(req.name,async signal=>{
     const change=()=>providerChange(req,signal,p=>update(req.name,p))
     receipt=req.action==='save'?await transfer('upload',controller,change):await change()
     render()
     notice(T('done')+' · '+req.name)
   })
 }finally{providerBusy=false}
 return receipt
},loadDrafts)
