'use strict';
const {chromium}=require('playwright');
const {sample}=require('./fixture.cjs'),{handleFiles}=require('../src/files');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const executablePath=process.env.CHROME||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(f=>fs.existsSync(f));
async function run(){
 const browser=await chromium.launch({executablePath,headless:true});
 const {e,local,dispose}=await sample(),errors=[],actions=new Set();
 const page=await browser.newPage({viewport:{width:1150,height:775}});page.setDefaultTimeout(4500);
 const clicks=k=>page.locator('[data-action="'+k+'"]').first(),click=async k=>{actions.add(k);await clicks(k).click()};
 const row=n=>page.locator('[data-entry="/'+n+'"]'),wait=async n=>row(n).waitFor({state:'visible'});
 const look=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const output=process.env.TD_SCREENSHOTS;
 const shot=async n=>{if(output){fs.mkdirSync(output,{recursive:true});await page.screenshot({path:path.join(output,n+'.png')})}};
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 let lang='pt';const state=()=>({...e.state(),lang,version:'1.1.0',active:'a',profiles:[{id:'a',name:'António'}],options:{},platform:'win32'});
 const file=path.join(local,'Relatório de dezembro.txt'),dst=path.join(local,'descarga.txt');
 const dialog={showOpenDialog:async()=>({filePaths:[file]}),showSaveDialog:async()=>({filePath:dst})};
 const ready=()=>page.waitForFunction(()=>document.querySelector('#explorer')?.getAttribute('aria-busy')==='false');
 const create=async name=>{await click('fs-mkdir');await page.fill('#fsName',name);await page.press('#fsName','Enter');await ready()};
 try{
   fs.writeFileSync(file,'TeleDisk • dados de teste');
   await page.exposeFunction('runAction',async(k,x)=>{
     try{
      if(k==='state')return {ok:true,value:state()};
      if(k==='options'){lang=x.lang;return {ok:true}}
      assert.equal(k,'files');return {ok:true,value:await handleFiles(e,x,dialog,{},()=>true)};
     }catch(e){return {ok:false,error:e.message}}
   });
   await page.addInitScript(()=>{window.td={run:(k,x)=>window.runAction(k,x),listen:f=>window.renderState=f}});
   await page.goto(process.env.TD_TEST_PAGE||pathToFileURL(path.resolve(__dirname,'../renderer/index.html')).href);
   await click('nav-files');await ready();await page.waitForSelector('#fsItems .empty');
   await create('Reservado?');await page.waitForSelector('#fsError:visible');await click('fs-cancel');
   await create('Documentos');await wait('Documentos');await create('Fotografias');await wait('Fotografias');
   await click('fs-upload');await wait('Relatório de dezembro.txt');await ready();
   await row('Relatório de dezembro.txt').click();await click('fs-verify');await page.waitForFunction(()=>document.getElementById('fsResult').textContent.includes('SHA-256'));
   await click('fs-download');await ready();assert.deepEqual(fs.readFileSync(file),fs.readFileSync(dst));
   await click('fs-copy');await row('Documentos').click();await waitForEmpty();await click('fs-paste');await wait('Documentos/Relatório de dezembro.txt');
   await row('Documentos/Relatório de dezembro.txt').click();await click('fs-rename');await page.fill('#fsName','Cópia.txt');await click('fs-confirm');await wait('Documentos/Cópia.txt');
   await row('Documentos/Cópia.txt').click();await click('fs-move');await click('fs-crumb-0');await wait('Documentos');await click('fs-paste');await wait('Cópia.txt');
   await row('Cópia.txt').click();await click('fs-trash');await click('fs-cancel');assert(e.index.get('/Cópia.txt'));
   await row('Cópia.txt').click();await click('fs-trash');await click('fs-confirm');await row('Cópia.txt').waitFor({state:'detached'});assert(Object.keys(e.index.meta.history).length);
   await click('fs-more-0');await click('fs-deselect');await click('fs-refresh');await ready();
   e.index.commit(()=>{for(const name of ['Recibos','Projetos & ideias','Música'])e.index.mkdir('/'+name);
     for(const name of ['Viagem a Lisboa.jpg','Orçamento.xlsx','Calendário de eventos.pdf'])e.index.putFile('/'+name,{parts:[{msgId:2,size:146055}],size:146055});
   });
   await page.evaluate(s=>window.renderState(s),state());await wait('Música');await look();
   await page.evaluate(()=>document.getElementById('toast').hidden=true);await shot('TeleDisk-Ficheiros');
   await page.fill('#fsFilter','orçamento');await row('Documentos').waitFor({state:'detached'});await wait('Orçamento.xlsx');
   await page.fill('#fsFilter','');await wait('Documentos');
   e.index.commit(()=>{for(let i=0;i<100;i++)e.index.mkdir('/Teste '+i);e.index.mkdir('/'+'Á'.repeat(248))});
   await page.evaluate(s=>window.renderState(s),state());await click('fs-next');await clicks('fs-prev').waitFor();await click('fs-prev');await wait('Documentos');
   await page.keyboard.press('Control+f');assert.equal(await page.evaluate(()=>document.activeElement.id),'fsFilter');
   await page.fill('#fsFilter','orçamento');await row('Documentos').waitFor({state:'detached'});
   await page.keyboard.press('Escape');await wait('Documentos');
   await row('Documentos').click();await row('Documentos').waitFor({state:'detached'});
   await page.keyboard.press('Alt+ArrowUp');await wait('Documentos');
   await page.keyboard.press('F5');await ready();await wait('Documentos');
   for(const [lng,w,h] of [['en',820,620],['es',980,680],['pt',1440,890],...['fr','hi','ar','zh','bn','ru','id'].map(l=>[l,820,640])]){
     await page.setViewportSize({width:w,height:h});await page.selectOption('#language',lng);await page.waitForFunction(lng=>document.documentElement.lang.startsWith(lng),lng);await ready();
     await page.fill('#fsFilter','Relatório');await row('Documentos').waitFor({state:'detached'});await row('Relatório de dezembro.txt').click();
     await clicks('fs-verify').waitFor();await look();await click('fs-deselect');await page.fill('#fsFilter','');await wait('Documentos')
   }
   await click('nav-home');await click('nav-files');await wait('Documentos');await look();assert.deepEqual(errors,[]);
   console.log('FILES PASS | '+actions.size+' button actions | 10 languages | native engine, simulated Telegram and system dialogs, SHA-256, upload, download, search, folders, clipboard, rename, recycle, pagination, shortcuts');
   async function waitForEmpty(){await page.waitForSelector('#fsItems .empty')}
 }catch(err){console.error(errors,await page.locator('#fsError').textContent().catch(()=>''));await shot('fs-failure');throw err}
 finally{await browser.close();await dispose()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
