import QRCode from 'qrcode'
import {creator,infoButton,showConnectionHelp} from '../../TeleDiskWeb/src/creator.js'
import {TelegramDisk} from '../../TeleDiskWeb/src/telegram.js'
import {Drive,child} from '../../TeleDiskWeb/src/drive.js'
import {parentOf,baseOf} from '../../TeleDiskWeb/src/catalog.js'
import {$,esc,ic,lang,language,T,bytes,field,check,opt,errorText} from '../../TeleDiskWeb/src/view.js'
import {native,writeBlock} from './native.js'

const main=$('#main'), dlg=$('#dialog'), about=$('#about'), progress=$('#progress')
const tr=(en,pt)=>lang==='pt'?pt:en
const portrait='assets/antonio-fradique.webp'
const author=()=>tr('About & links','Autor e ligações')
const button=(id,label,icon='',cls='soft')=>`<button type="button" class="${cls}" id="${id}">${icon?ic(icon):''}${esc(label)}</button>`
let active,controller,folder='/',timer,page=0,stored=false
language(navigator.language.startsWith('pt')?'pt':'en',['en','pt'])

function notice(text){
 clearTimeout(timer)
 $('#notice').textContent=text
 $('#notice').hidden=false
 timer=setTimeout(()=>$('#notice').hidden=true,5500)
}
function update(label,fraction){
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
     const msg=({remember:T('rememberError'),save:tr('Could not save this file.','Não foi possível guardar o ficheiro.'),resume:T('restoreError'),disconnect:tr('Check active sessions in Telegram → Settings → Devices.','Confirma as sessões em Telegram → Definições → Dispositivos.')})[e.message]
     notice(msg||errorText(e))
   }
 }finally{
   controller=null;progress.hidden=true;main.inert=false;$('#top').inert=false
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
async function phrase(title,confirm=false){
 const extra='required minlength="10" maxlength="4096" autocomplete="off"'
 const v=await ask(title,field('pass','phrase','password','',extra)+(confirm?field('repeat','confirm','password','',extra)+'<p>'+T('warning')+'</p>':''))
 if(confirm&&v.pass!==v.repeat)throw Error('key')
 return v.pass
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a')
 if(!a)return
 e.preventDefault()
 native('link',a.href).catch(()=>notice(T('error')))
})
function showAuthor(){
 about.innerHTML=`<div class="bar"><h2>${author()}</h2>${button('closeAbout','', 'cancel','')}</div>
 <aside>${creator(lang,{platform:'android'})}</aside>
 <a class="extra" href="https://github.com/Fradiqueland/teledisk/releases">GitHub · TeleDisk Releases ↗</a>
 <div class="center">${button('licenses',tr('Licenses','Licenças'),'','')}</div>
 <p class="center">TeleDisk Android · 0.1.0 preview</p>`
 $('#closeAbout').ariaLabel=T('cancel')
 $('#closeAbout').onclick=()=>about.close()
 $('#licenses').onclick=async()=>{
   const text=await (await fetch('licenses.txt')).text()
   about.close()
   await ask(tr('Licenses','Licenças'),'<pre>'+esc(text)+'</pre>',null).catch(()=>{})
 }
 about.showModal()
}
function render(){
 $('#top').innerHTML=`<img alt="" src="icon.png"><b>TeleDisk</b>${button('lang',lang==='en'?'PT':'EN','','')}${infoButton(lang)}
 <button class="by" aria-label="${author()}"><img alt="Antonio Fradique" src="${portrait}"></button>`
 $('.by').onclick=showAuthor
 $('.td-info').onclick=()=>showConnectionHelp(lang)
 $('#lang').onclick=()=>{language(lang==='en'?'pt':'en',['en','pt']);render()}
 if(active)files();else login()
 main.insertAdjacentHTML('beforeend',`<div class="center">${button('author','Antonio Fradique · '+author(),'external','')}</div>`)
 $('#author').onclick=showAuthor
}
function login(){
 main.innerHTML=`<section class="hero"><small>ANDROID · PREVIEW</small><h1>${T('tag')}</h1>
 <p>${tr('Manage your files in a private Telegram channel.','Gere os teus ficheiros num canal privado do Telegram.')}</p></section>
 ${stored?`<section class="card stack">${button('resume',T('connect'),'connect','primary')}${button('forget',tr('Forget saved session','Esquecer sessão guardada'))}</section>`:
 `<form class="card" id="login"><h2>${T('connect')}</h2>
 <p>${tr('Get your API credentials at','Obtém as tuas chaves em')} <a href="https://my.telegram.org/apps">my.telegram.org/apps ↗</a></p>
 ${field('apiId','API ID','text','','required inputmode="numeric" pattern="[0-9]{1,10}" autocomplete="off"')}
 ${field('apiHash','API hash','password','','required pattern="[0-9a-fA-F]{32}" autocomplete="off"')}
 ${opt('method',[['phone',T('phone')],['qr',T('qrLabel')]],'phone')}
 <div id="number">${field('phone','phone','tel','','required pattern="[+][1-9][0-9]{6,14}" placeholder="+351…" autocomplete="tel"')}</div>
 ${check('remember',tr('Stay connected on this device','Manter a sessão neste dispositivo'),false)}
 <p>${tr('TeleDisk gets access to your Telegram account. Files go directly to Telegram. Only save a session on a personal device.','O TeleDisk acede à tua conta Telegram. Os ficheiros vão diretamente para o Telegram. Guarda a sessão apenas num dispositivo pessoal.')}</p>
 <button class="primary">${ic('connect')}${T('connect')}</button></form>`}`
 if(stored){
   $('#resume').onclick=()=>run(T('connect'),async signal=>connect(JSON.parse(await native('resume')),signal,true))
   $('#forget').onclick=()=>run(T('disconnect'),async()=>{
     await ask(T('disconnect'),'<p>'+tr('Remove this local session. Revoke access in Telegram → Devices.','Remove a sessão local. Revoga o acesso em Telegram → Dispositivos.')+'</p>')
     await native('forget');stored=false;render()
   })
   return
 }
 const form=$('#login')
 form.elements.method.onchange=e=>{form.elements.phone.disabled=$('#number').hidden=e.target.value==='qr'}
 form.onsubmit=e=>{
   e.preventDefault()
   const data=Object.fromEntries(new FormData(form))
   data.apiId=Number(data.apiId)
   run(T('connect'),signal=>connect(data,signal,false))
 }
}

async function connect(data,signal,resume){
 let remote,qr,closing=false
 try{
   if(resume)remote=await TelegramDisk.resume(data,signal)
   else{
     const closeQR=async()=>{if(qr){dlg.close();await qr;qr=null}}
     if(!data.phone){
       qr=ask(T('qrLabel'),'<canvas></canvas><p>'+T('qr')+'</p>',null).catch(()=>{if(!closing)controller?.abort()})
     }
     async function finish(){closing=true;await closeQR()}
     try{
       remote=await TelegramDisk.connect(data.apiId,data.apiHash,url=>{
         if($('canvas'))QRCode.toCanvas($('canvas'),url,{width:240,margin:2}).catch(()=>controller.abort())
       },async()=>{await finish();return (await ask('Telegram · 2FA',field('two','password','password','','required autocomplete="off"'))).two},
       signal,data.phone,async()=>(await ask('Telegram',field('code','code','text','','required autocomplete="one-time-code"'))).code.trim())
     }finally{await finish()}
   }
   signal.throwIfAborted()
   remote.requestPass=()=>phrase(T('unlockCatalog'))
   const drive=new Drive(remote)
   await remote.opening(signal,async(seconds,canRetry)=>{
     if(!canRetry)throw Error('tgWait')
     update('Telegram · '+seconds+' s')
     await new Promise((resolve,reject)=>{
       const id=setTimeout(resolve,seconds*1000)
       signal.addEventListener('abort',()=>{clearTimeout(id);reject(Error('cancelled'))},{once:true})
     })
   },async()=>{
     await remote.locate(async()=>{
       if(resume)throw Error('channelRead')
       await ask(T('createChannel'));return true
     },signal)
     if(resume&&remote.owner!==data.owner)throw Error('unsafe')
     await drive.refresh()
   })
   signal.throwIfAborted()
   if(!resume&&data.remember){
     await native('remember',JSON.stringify({apiId:data.apiId,apiHash:data.apiHash,session:await remote.client.exportSession(),user:remote.id,owner:remote.owner}))
     stored=true
   }
   active=drive;remote=null;folder='/';render()
 }finally{
   if(remote)await (resume?remote.suspend():remote.close()).catch(()=>{})
 }
}

function files(){
 const stats=active.index.stats()
 main.innerHTML=`<section class="hero"><small>TELEGRAM · ${esc(active.remote.label)}</small><h1>${bytes(stats.bytes)}</h1><p>${stats.files} · ${T('files')}</p></section>
 <div class="actions">${button('add',T('upload'),'upload','primary')}${button('mkdir',T('folder'),'folder')}</div>
 <input id="query" type="search" placeholder="${T('search')}" aria-label="${T('search')}">
 <div class="bar">${folder==='/'?'':button('up','','back','')}<h2>${folder==='/'?T('files'):esc(folder)}</h2>${button('refresh','','refresh','')}</div>
 <div id="list" class="card"></div><div class="actions" id="pages"></div>
 <div class="center">${button('logout',T('disconnect'),'disconnect','')}</div>`
 if($('#up')){$('#up').ariaLabel=T('back');$('#up').onclick=()=>go(parentOf(folder))}
 $('#query').oninput=()=>{page=0;list()}
 $('#add').onclick=()=>$('#upload').click()
 $('#mkdir').onclick=()=>run(T('folder'),async signal=>{
   const {name}=await ask(T('folder'),field('name'))
   await active.change(index=>index.mkdir(child(folder,name)),signal);render()
 })
 $('#refresh').ariaLabel=T('refresh')
 $('#refresh').onclick=()=>run(T('refresh'),async()=>{
   await active.refresh();if(active.index.get(folder)?.type!=='dir')folder='/';render()
 })
 $('#logout').onclick=()=>run(T('disconnect'),async()=>{
   await ask(T('disconnect')+'?')
   await native('forget')
   const current=active;active=null;stored=false;render()
   await current.remote.close()
 })
 list()
}
function go(path){folder=path;page=0;render();window.scrollTo(0,0)}
function list(){
 const q=$('#query').value.trim().toLowerCase(),idx=active.index
 const rows=q?[...idx.nodes.values()].filter(n=>n.path!=='/'&&baseOf(n.path).toLowerCase().includes(q)):idx.list(folder)
 rows.sort((a,b)=>a.type===b.type?baseOf(a.path).localeCompare(baseOf(b.path),lang):a.type==='dir'?-1:1)
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/50)-1))
 const slice=rows.slice(page*50,page*50+50)
 $('#list').innerHTML=slice.map((n,i)=>`<button class="row" data-id="${i}">${ic(n.type==='dir'?'dir':'file')}<span>${esc(baseOf(n.path))}<small>${q?esc(parentOf(n.path))+' · ':''}${n.type==='dir'?idx.list(n.path).length:bytes(n.size)}</small></span>${n.parts?.[0]?.seal?ic('password'):''}${ic(n.type==='dir'?'chev':'download')}</button>`).join('')||`<p class="empty">${T(q?'noMatches':'empty')}</p>`
 $('#list').onclick=e=>{
   const b=e.target.closest('button')
   if(!b)return
   const n=slice[+b.dataset.id]
   if(n.type==='dir')go(n.path)
   else run(T('download'),signal=>download(n,signal))
 }
 $('#pages').innerHTML=(page?button('prev',T('back')):'')+((page+1)*50<rows.length?button('next',T('nextPage')):'')
 if($('#prev'))$('#prev').onclick=()=>{page--;list()}
 if($('#next'))$('#next').onclick=()=>{page++;list()}
}

$('#upload').onchange=e=>{
 const items=[...e.target.files]
 e.target.value=''
 if(!items.length)return
 run(T('upload'),async signal=>{
   const opts=await ask(T('upload'),'<p>'+items.length+' · '+bytes(items.reduce((v,f)=>v+f.size,0))+'</p>'+check('encrypt','encrypt',false))
   const pass=opts.encrypt?await phrase(T('encrypt'),true):''
   try{
     for(const file of items){
       signal.throwIfAborted()
       const path=child(folder,file.name)
       if(active.index.get(path))await ask(T('replace'),'<p>'+esc(path)+'</p>')
       await active.upload(file,path,pass,p=>update(p===1?T('saveIndex'):file.name,p),signal)
     }
     notice(T('done'))
   }finally{active.pending=null;render()}
 })
}

async function download(n,signal){
 const pass=n.parts.some(p=>p.seal)?await phrase(T('phrase')):''
 try{
   await native('begin')
   await active.read(n,pass,writeBlock,p=>update(baseOf(n.path),p),signal)
   signal.throwIfAborted()
   await native('ready')
   $('#stop').hidden=true
   await native('save',baseOf(n.path))
   notice(T('done'))
 }finally{await native('discard')}
}
window.goBack=()=>{
 const open=$('dialog[open]')
 if(open){open.close();return}
 if(controller)return
 if(active&&$('#query').value){$('#query').value='';list();return}
 if(active&&folder!=='/')go(parentOf(folder))
 else native('exit')
}
render()
native('resume').then(value=>{if(value&&!controller&&!active){stored=true;render()}}).catch(()=>{
 stored=true;render();notice(T('restoreError'))
})

