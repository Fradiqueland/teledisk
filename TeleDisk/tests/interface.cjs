'use strict';
const { chromium }=require('playwright');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const base=path.resolve(__dirname,'../renderer');
const executablePath=process.env.CHROME||[
 'C:/Program Files/Google/Chrome/Application/chrome.exe',
 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
 '/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].find(p=>fs.existsSync(p));
const screenDir=process.env.TD_SCREENSHOTS;
if(screenDir)fs.mkdirSync(screenDir,{recursive:true});
async function run(){
 const browser=await chromium.launch({executablePath,headless:true});
 const page=await browser.newPage({viewport:{width:1100,height:760}});
 page.setDefaultTimeout(4000);
 const errors=[],buttons=new Set();let checks=0,layouts=0;
 const expect=(condition,name)=>{checks++;assert(condition,name)};
 const eq=(actual,expected,name)=>{checks++;assert.deepEqual(actual,expected,name)};
 const shot=async name=>{if(screenDir){await page.evaluate(()=>{document.getElementById('toast').hidden=true});await page.screenshot({path:path.join(screenDir,name+'.png'),fullPage:true})}};
 const button=k=>page.locator('button[data-action="'+k+'"]');
 const click=async k=>{buttons.add(k);await button(k).click()};
 const count=async k=>page.evaluate(k=>window.calls.filter(c=>c[0]===k).length,k);
 const arg=async k=>page.evaluate(k=>window.calls.filter(c=>c[0]===k).at(-1)?.[1],k);
 const patch=async obj=>page.evaluate(x=>{Object.assign(window.demo,x);window.emit()},obj);
 const fail=async(k,error)=>page.evaluate(([k,error])=>{window.fail[k]=error},[k,error]);
 const $=sel=>page.locator(sel);
 const field=(id,value)=>$('#'+id).fill(String(value));
 const visible=async sel=>$(sel).waitFor({state:'visible'});
 const noScroll=async context=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),context+' overflow');
 const lang=async v=>{await $('#language').selectOption(v);await page.waitForFunction(v=>document.documentElement.lang===(v==='pt'?'pt-PT':v),v)};
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 // Isolate the navigation contract. The native manager has its own integration test.
 await page.route('**/files.js',r=>r.fulfill({contentType:'text/javascript',body:'window.fileManager={render({s,btn}){const el=document.getElementById("content");if(el.innerHTML)throw Error("manager must be empty");el.innerHTML=btn("file-only","Test manager");window.fileActive=s.active;},update(s){window.fileActive=s.active;}}'}));
 if(!fs.existsSync(path.join(base,'files.css')))await page.route('**/files.css',r=>r.fulfill({contentType:'text/css',body:' '}));
 await page.addInitScript(()=>{
   const state=window.demo={
    user:{name:'António'},status:'desconectado',version:'1.4.5',hasApi:false,platform:'win32',profiles:[{id:'a',name:'A'}],active:'a',lang:'pt',freeLetters:['T','U'],letter:'T',mounted:null,winfsp:true,
    options:{economy:false,autoMount:false,miniaturas:true,autoStart:false,up:0,down:0,autoUpdate:false,folderChannels:false,encrypt:false},
    locked:true,updateReady:true,locals:[],stats:{bytes:31637382867,files:202,dirs:16},backupAt:Date.now(),
    activity:[{name:'Projetos.zip',type:'enviando',done:1000000,total:3000000,id:'task-1'}],log:['ok'],history:[...['x','y','z'].map(id=>({id,path:'/old-'+id,kind:'trash',time:Date.now()})),{id:'a',path:'/filme.mp4',kind:'trash',time:Date.now()},{id:'b',path:'/filme_outra.mp4',kind:'version',time:Date.now()}],sync:{auto:true,marcadas:0}
   };
   window.calls=[];window.fail={};window.accept=true;window.confirm=()=>window.accept;
   window.emit=()=>window.update(structuredClone(state));
   window.td={listen:f=>window.update=f,run:async(k,x)=>{
     window.calls.push([k,structuredClone(x)]);
     if(window.fail[k]){const error=window.fail[k];delete window.fail[k];return {ok:false,error}}
     let value;
     switch(k){
       case 'state':return {ok:true,value:structuredClone(state)};
       case 'options':{
         const {lang,secret,...rest}=x;
         if(lang)state.lang=lang;if(secret!==undefined)state.locked=!secret;Object.assign(state.options,rest);break
       }
       case 'credentials':state.hasApi=true;break;
       case 'phone':state.status='aguardando-codigo';value={viaApp:false};break;
       case 'code':state.status='aguardando-senha';break;
       case 'password':state.status='conectado';break;
       case 'qr':state.status='aguardando-qr';state.qr={dataUrl:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"></svg>'};break;
       case 'stopQr':state.status='desconectado';state.qr=null;break;
       case 'mount':state.mounted={letter:x,mode:'rclone'};state.status='montado';break;
       case 'unmount':state.mounted=null;state.status='conectado';break;
       case 'list':value=[{key:'a',kind:'salvas',on:false},{key:'b',kind:'canal',title:'Projetos & Sons',on:true},{key:'c',kind:'canal',title:'<img id=xss src=x>',on:false}];break;
       case 'folder':state.locals=[{id:'abc-123',path:'D:/A&B'}];break;
       case 'local':break;
       case 'removeFolder':state.locals=state.locals.filter(v=>v.id!==x);break;
       case 'sync':state.sync.ultimo=Date.now();break;
       case 'autoSync':state.sync.auto=x;break;
       case 'transfer':if(x.cmd==='cancel')state.activity=[];else state.activity[0].paused=x.cmd==='pause';break;
       case 'purgeTrash':state.history=state.history.filter(i=>!x.includes(i.id));break;
       case 'restore':value=state.history.find(i=>i.id===x).path;state.history=state.history.filter(i=>i.id!==x);break;
       case 'accounts':{
         const id=x??'b';if(!x)state.profiles.push({id,name:'B'});state.active=id;state.status=x?'conectado':'desconectado';break
       }
       case 'logout':state.status='desconectado';state.active='c';state.profiles=[{id:'c',name:'C'}];break;
       case 'components':value={teleproto:'1.237.1',buffer:'6.0.3'};break;
       case 'update':value='latest';break;
       case 'winfsp':state.winfsp=true;break;
       case 'backup':state.dirty=false;state.backupError='';break;
     }
     window.emit();return {ok:true,value};
   }};
 });
 try{
   await page.goto(process.env.TD_TEST_PAGE||pathToFileURL(path.join(base,'index.html')).href);
   await visible('#hash');await shot('login');
   await $('#loginStart').check();
   await page.waitForFunction(()=>window.demo.options.autoStart);
   eq(await arg('options'),{autoStart:true},'Windows startup before login');
   await $('#loginStart').uncheck();
   await page.waitForFunction(()=>!window.demo.options.autoStart);
   eq(await arg('options'),{autoStart:false},'Windows startup opt-out before login');
   eq(await $('.welcome .td-versions a').count(),6,'other versions on login');
   await $('.welcome .td-versions summary').click();
   await $('.welcome .td-versions a').first().click();
   eq(await arg('creatorLink'),'https://teledisk.antoniofradique.net/','web on login');
   await $('.welcome .td-versions summary').click();
   await click('portal');eq(await count('portal'),1,'API portal');
   await field('id','12345');
   const titles=new Set();
   for(const locale of Object.keys(require('../renderer/locales').names)){
     await lang(locale);await field('id','12345');await $('.td-info').click();await visible('.td-help[open]');
     titles.add(await $('#td-help-title').innerText());
     eq(await $('.td-help ol li').count(),6,'connection guide steps '+locale);
     eq(await $('.td-help a').getAttribute('href'),'https://my.telegram.org/apps','API help URL');
     eq(await $('.td-help ol').evaluate(o=>o.scrollWidth<=o.clientWidth+1),true,'help fits '+locale);
     if(locale==='pt'){await shot('help');await $('.td-help a').click();eq(await count('portal'),2,'guide launches portal')}
     await page.keyboard.press('Escape');await $('.td-help').waitFor({state:'detached'});
     eq(await $('#id').inputValue(),'12345','opening help preserves form data');
   }
   eq(titles.size,10,'localized help');await lang('pt');await field('id','');
   await click('credentials');eq(await count('credentials'),0,'invalid credentials stay local');
   await visible('#loginError');
   await field('id',123456);await field('hash','a'.repeat(32));await $('#hash').press('Enter');await visible('#phone');
   await $('.td-info').click();await visible('.td-help[open]');eq(await $('.td-help a').count(),0,'configured API');
   await $('.td-help button').click();await click('updateApp');eq(await count('update'),1,'update before login');eq(await arg('update'),'install','one click update');await $('.td-help').waitFor({state:'detached'});
   eq(await $('#phone').inputValue(),'+351 ','PT phone prefix');
   await patch({status:'reconectando',semRede:true});expect((await $('#network').innerText()).includes('Sem ligação'),'offline message');
   await patch({status:'desconectado',semRede:false});await visible('#phone');
   await fail('options','offline');await $('#language').selectOption('en');eq(await $('#language').inputValue(),'pt','failed language rollback');
   await click('editAPI');await click('endAPI');
   await click('qr');await visible('#qr');await click('phoneTab');await visible('#phone');
   await fail('qr','NETWORK_ERROR');await click('qr');await visible('#loginError');
   for(const err of ['AUTH_TOKEN_EXPIRED','AUTH_TOKEN_INVALID']){
     await fail('qr',err);await click('qr');expect((await $('#loginError').innerText()).includes('código QR'),'translated '+err);
   }
   await field('phone','123');await click('phone');eq(await count('phone'),0,'short phone');
   await field('phone','+351 912345678');
   for(const [err,hint] of [['PHONE_NUMBER_BANNED','bloqueou'],['PHONE_NUMBER_FLOOD','Muitas tentativas']]){
     await fail('phone',err);await click('phone');expect((await $('#loginError').innerText()).includes(hint),'translated '+err);
   }
   await click('phone');await visible('#code');
   expect((await $('.welcome section').innerText()).includes('Consulta o código enviado pelo Telegram.'),'viaApp=false does not assume SMS');
   await click('phoneTab');await visible('#phone');eq(await $('#phone').inputValue(),'+351 912345678','back preserves phone number');
   await click('phone');await field('code','1111');await fail('code','PHONE_CODE_INVALID');await click('code');
   expect((await $('#loginError').innerText()).includes('incorreto'),'translated code error');
   await click('code');await visible('#password');await click('phoneTab');await click('phone');await field('code','2222');await click('code');
   await field('password','temporary-test');await fail('password','PASSWORD_HASH_INVALID');await click('password');
   await visible('#loginError');await fail('password','SRP_ID_INVALID');await click('password');
   expect((await $('#loginError').innerText()).includes('verificação expirou'),'expired verification');
   await click('password');await visible('#tasks');
   await patch({availableVersion:'1.4.6'});expect((await button('updateApp').innerText()).includes('1.4.6'),'signed version visible');
   await patch({availableVersion:null});expect(!(await button('updateApp').innerText()).includes('1.4.6'),'release cleared');
   await patch({updateProgress:{label:'A descarregar a atualização',pct:37}});
   await visible('#upgrade');eq(await $('#upgrade progress').getAttribute('value'),'37','update progress');
   await patch({updateProgress:{label:'A aguardar',pct:null}});
   eq(await $('#upgrade progress').getAttribute('value'),null,'waiting');
   await patch({updateProgress:null});expect(await $('#upgrade').isHidden(),'update cleared');
   await shot('home');await noScroll('home');expect((await $('#side').innerText()).includes('1.4.5'),'version');
   await click('browse');await visible('[data-action=file-only]');await click('file-only');eq(await count('file-only'),0,'manager owns its actions');
   await click('nav-home');await patch({freeLetters:[],backupError:'test backup',mountError:'test mount',dirty:true});
   expect(await button('mount').isDisabled(),'drive letter unavailable');
   expect((await $('#alerts').innerText()).includes('test mount'),'mount error');
   expect((await $('#alerts').innerText()).includes('test backup'),'backup error');
   await patch({freeLetters:['T','U'],mountError:'',winfsp:false});await click('winfsp');await click('backup');eq(await count('backup'),1,'manual backup');
   await $('#letter').selectOption('U');await click('mount');eq(await arg('mount'),'U','drive letter');
   await click('open');await click('unmount');eq(await count('open'),1,'drive open');eq(await count('unmount'),1,'drive exit');
   await click('task-pause-task-1');eq(await arg('transfer'),{cmd:'pause',id:'task-1'},'transfer with hyphens');
   await click('task-resume-task-1');await click('task-cancel-task-1');eq(await count('transfer'),3,'all transfer controls');
   await click('nav-sync');expect(await button('local').isDisabled(),'copy disabled without folders');await click('folder');
   await click('local');await click('remove-abc-123');eq(await arg('removeFolder'),'abc-123','folder id');
   await fail('autoSync','offline');await $('#auto').click();expect(await $('#auto').isChecked(),'restore auto on failure');
   await $('#auto').uncheck();eq(await arg('autoSync'),false,'auto sync off');
   await click('list');eq(await $('#xss').count(),0,'escape external titles');
   await $('#c0').check();await field('chatSearch','proje');eq(await $('#chats label').count(),1,'chat filter');
   await $('#c1').uncheck();await click('nav-home');await click('nav-sync');await lang('es');
   await field('chatSearch','');expect(await $('#c0').isChecked(),'preserve pending checks');expect(!await $('#c1').isChecked(),'preserve hidden changes');
   await click('sync');eq((await arg('sync')).map(c=>c.on),[true,false,false],'sync payload');await shot('sync');
   await click('nav-history');await field('historySearch','none');eq(await button('restore-a').count(),0,'history filter');await field('historySearch','');
   await field('historySearch','old-');await click('pickAll');eq(await $('input[data-trash]:checked').count(),3,'all matches');
   await $('input[data-trash="z"]').uncheck();await page.evaluate(()=>window.accept=false);await click('purgeTrash');
   eq(await count('purgeTrash'),0,'cancel purge');await page.evaluate(()=>window.accept=true);await click('purgeTrash');
   eq(await $('input[data-trash]').count(),1,'only selected deleted');await field('historySearch','');
   await click('restore-a');await click('version');await click('restore-b');eq(await count('restore'),2,'restores');await click('trash');
   await click('nav-settings');await shot('settings');
   const beforeSettings=await count('options');
   await field('up','');await click('save');eq(await count('options'),beforeSettings,'empty number blocked');
   await field('up','0.00001');await click('save');eq(await count('options'),beforeSettings,'tiny rate blocked');
   await field('up','1.5');await field('down','501');await click('save');eq(await count('options'),beforeSettings,'invalid rate blocked');
   await field('down','2');await $('#economy').check();await $('#autoMount').check();await $('#autoStart').check();await $('#miniaturas').uncheck();await $('#folderChannels').check();await $('#autoUpdate').check();await $('#encrypt').check();
   await click('save');eq(await count('options'),beforeSettings,'no password blocked');
   await field('secret','abc');await field('repeatSecret','abc');await click('save');eq(await count('options'),beforeSettings,'short password blocked');
   await field('secret','test-password');await click('save');eq(await count('options'),beforeSettings,'mismatch blocked');
   await field('repeatSecret','test-password');await page.evaluate(()=>window.accept=false);await click('nav-home');
   await visible('#secret');await page.evaluate(()=>window.accept=true);await click('save');await visible('#lockState');
   eq(await arg('options'),{up:1.5,down:2,economy:true,autoMount:true,autoStart:true,miniaturas:false,folderChannels:true,autoUpdate:true,encrypt:true,secret:'test-password'},'all settings');
   eq(await $('#secret').inputValue(),'','wipe passphrase');await click('save');expect(!Object.hasOwn(await arg('options'),'secret'),'empty passphrase preserves key');
   await click('lock');eq(await arg('options'),{secret:''},'explicit lock');expect(await button('lock').isDisabled(),'locked state');
   await $('#autoStart').uncheck();await $('#autoMount').uncheck();await click('save');
   await page.waitForFunction(()=>!window.demo.options.autoStart && !window.demo.options.autoMount);
   await click('nav-home');await click('nav-settings');
   eq(await $('#autoStart').isChecked(),false,'Windows login opt-out persisted');
   eq(await $('#autoMount').isChecked(),false,'mount opt-out persisted');
   await click('update');await click('clear');eq(await count('update'),2,'update');eq(await arg('update'),'review','settings only checks');
   await $('#components summary').click();await $('#components b').first().waitFor();
   expect((await $('#components').innerText()).includes('1.237.1'),'bundled dependencies');eq(await count('clear'),1,'clear cache');
   await click('nav-logs');await patch({log:['<img src=x id=bad>']});eq(await $('#bad').count(),0,'log is escaped');
   await click('new');await visible('#phone');await $('#profile').selectOption('a');await click('nav-sync');eq(await $('#chats label').count(),0,'profile clears chats');
   await patch({updateReady:false,profiles:[{id:'a',name:'A'.repeat(200)},{id:'b',name:'B'}],user:{name:'Bob'.repeat(60)}});
   for(const [width,height] of [[820,620],[1150,775],[620,520]]){
     await page.setViewportSize({width,height});
     for(const locale of Object.keys(require('../renderer/locales').names)){
       await lang(locale);
       eq(await $('html').getAttribute('dir'),locale==='ar'?'rtl':'ltr','text direction');
       eq(await $('.td-versions a').count(),6,'other editions');
       await $('.td-versions summary').click();
       eq(await $('.td-versions').evaluate(e=>e.open&&e.scrollWidth<=e.clientWidth+1),true,'versions fit '+locale);
       await $('.td-versions summary').click();
       eq(await $('.socials a svg').count(),9,'brand icons');
       await $('.credit img').evaluate(img=>img.decode());
       eq(await $('.creator .guide').getAttribute('href'),'https://antoniofradique.net/teledisk-pdf-tutorial','PDF URL');
       eq(await $('aside').evaluate(a=>a.scrollWidth>a.clientWidth+1),false,'sidebar width '+locale+' '+width);
       for(const key of ['sync','files','history','settings','logs','home']){
         await click('nav-'+key);await noScroll(locale+' '+key+' '+width);layouts++;
         eq(await $('nav [aria-current=page]').getAttribute('data-action'),'nav-'+key,'nav state');
         expect(await page.evaluate(()=>[...document.querySelectorAll('input,select,button')].every(el=>el.disabled||el.getAttribute('aria-label')||el.closest('label')||el.textContent.trim())),'control name');
         if(key==='settings'){expect(await $('#autoUpdate').isEnabled(),'dependency check independent of signed feed');eq(await button('update').count(),1,'manual check independent of signed feed')}
       }
       if(locale==='pt'&&width===820)await shot('compact');
     }
   }
   const allowed=require('../renderer/creator').destinations;
   const seen=new Set(),baseURL='https://antoniofradique.net/teledisk-for-';
   const targets=['https://teledisk.antoniofradique.net/',...['windows','windows-portable','linux','mac-apple-silicon','mac-intel','android'].map(id=>baseURL+id)];
   for(const [platform,arch,portable,local] of [['win32','x64',false,1],['win32','x64',true,2],['linux','x64',false,3],['darwin','arm64',false,4],['darwin','x64',false,5]]){
     await patch({platform,arch,portable});
     await $('.td-versions summary').click();
     eq(await $('.td-versions a').evaluateAll(a=>a.map(x=>x.href)),targets.filter((_,i)=>i!==local),'other platforms '+platform+arch+portable);
     for(const a of await $('.creator a').all()){
       const url=await a.getAttribute('href');if(seen.has(url))continue;
       await a.click();eq(await arg('creatorLink'),url,'external link passed to desktop host');seen.add(url);
     }
   }
   eq([...seen].sort(),[...allowed].sort(),'desktop URL allow-list');
   await patch({platform:'win32',arch:'x64',portable:false});
   for(const platform of ['darwin','linux']){
     await patch({platform,winfsp:false,freeLetters:[]});
     eq(await $('#letter').count(),0,'no Windows drive letter on '+platform);
     eq(await button('winfsp').count(),0,'no Windows installer on '+platform);
     await click('mount');await click('open');await click('unmount');
     await click('nav-settings');eq(await $('#autoStart').count(),1,'native auto-start on '+platform);
     await $('#autoStart').check();await $('#autoMount').check();
     await page.keyboard.press('Control+s');await page.waitForFunction(()=>window.demo.options.autoStart && window.demo.options.autoMount);
     await patch({startupWarning:'TD_START_FAILED'});await visible('#startupInfo');
     expect((await $('#startupInfo').innerText()).length>15,'startup warning on '+platform);
     await patch({startupWarning:''});await $('#autoStart').uncheck();await $('#autoMount').uncheck();
     await page.keyboard.press('Control+s');await page.waitForFunction(()=>!window.demo.options.autoStart && !window.demo.options.autoMount);eq((await arg('options')).autoUpdate,await $('#autoUpdate').isChecked(),'component preference saved without signed feed');
     await click('nav-home');
   }
   await click('nav-settings');await page.evaluate(()=>window.accept=false);await click('logout');eq(await count('logout'),0,'logout cancellation');await page.evaluate(()=>window.accept=true);await click('logout');await visible('#phone');
   eq(errors,[],'console and page errors');
   console.log('UI PASS | '+checks+' assertions | '+layouts+' page/size/language combinations | '+buttons.size+' button actions | login, settings, sync, drive, recovery, profiles, simulated failures');
 }catch(e){console.error(errors);if(screenDir)await shot('failure');throw e}
 finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
