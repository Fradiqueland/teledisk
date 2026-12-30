'use strict';
const {app,ipcMain,BrowserWindow,Tray,Menu,Notification,safeStorage,dialog,shell}=require('electron');
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {handleFiles}=require('./src/files');
const {checkSource}=require('./src/locals');
const {Engine}=require('./src/engine');
const {winfspInstalled}=require('./src/mount');
const {migrateMount,loginController,unixDriver}=require('./src/startup');
const hasDriver=()=>process.platform==='win32'?winfspInstalled():unixDriver(process.platform);
const native=require('./src/native-text');
const {names}=require('./renderer/locales');
const {destinations}=require('./renderer/creator');
const {monitor}=require('./src/dependencies');
const {spawn}=require('child_process');
const portable=!!process.env.PORTABLE_EXECUTABLE_DIR||fs.existsSync(path.join(process.resourcesPath,'portable.flag'));
const test=process.argv.includes('--test-interface');
const login=loginController({app,platform:process.platform,portable,executable:(process.platform==='win32'&&process.env.PORTABLE_EXECUTABLE_FILE)||process.execPath,test});
app.setName('TeleDisk');if(process.platform==='win32')app.setAppUserModelId('net.antoniofradique.teledisk');
const root=test?fs.mkdtempSync(path.join(app.getPath('temp'),'td-ui-')):portable?path.join(process.env.PORTABLE_EXECUTABLE_DIR||path.dirname(process.execPath),'TeleDisk-data'):path.join(app.getPath('appData'),'TeleDisk');
fs.mkdirSync(root,{recursive:true,mode:0o700});app.setPath('userData',root);
if(!app.requestSingleInstanceLock()){app.quit();process.exit(0)}
const settings=path.join(root,'profiles.json'),vendor=path.join(process.resourcesPath,'vendor');
const icon=path.join(__dirname,'assets','icon.png');
let data={profiles:{},active:null,lang:'en'},engine,win,tray,quitting=false,busy=false,changing=false;
let notification,updateProgress=null,availableVersion=null;
function progress(phase,pct){
 const label=phase?native(data.lang,phase):'';
 updateProgress=phase?{label,pct}:null;
 if(!win?.isDestroyed())win?.setProgressBar(!phase?-1:pct==null?2:pct/100);
 tray?.setToolTip(phase?'TeleDisk · '+label+(pct==null?'':' '+pct+'%'):'TeleDisk');
 if(engine)emit();
}
const reportCheck=err=>{if(!quitting)engine?.log(err.message)};
const checks=monitor({
 onVersion:v=>{if(availableVersion!==v){availableVersion=v;if(engine)emit()}},
 context:()=>({root,portable,win,quit,engine,lang:data.lang,platform:process.platform,
   arch:process.arch,version:app.getVersion(),hasDriver:process.platform==='win32'&&hasDriver()}),
 enabled:()=>!test&&!quitting&&data.autoUpdate!==false,
 visible:()=>!!win&&!win.isDestroyed()&&win.isVisible()&&!win.isMinimized(),
 show:()=>{if(!quitting&&!win.isDestroyed()){win.show();win.focus()}},
 notify:(body,click)=>{
   if(!Notification.isSupported())return;
   notification?.close();
   notification=new Notification({title:'TeleDisk',body,icon});
   notification.on('click',click);notification.show();
 },
 ask:async options=>{
   notification?.close();
   if(quitting||win.isDestroyed())return options.cancelId;
   return (await dialog.showMessageBox(win,{title:'TeleDisk',...options})).response;
 },
 download:async ctx=>{
   const own=ctx.engine;
   const stopped=()=>quitting||engine!==own||own.closed;
   const restart=()=>app.relaunch({args:win.isVisible()?[]:['--hidden']});
   const finish=()=>{quitting=true;app.quit()};
   try{
     return await require('./src/updates').checkUpdate({...ctx,progress,stopped,
       busy:()=>changing||busy,lock:value=>{busy=value},finish,relaunch:restart,
       recover:()=>{restart();finish()}});
   }catch(error){
     reportCheck(error);
     if(!quitting&&!win.isDestroyed())await dialog.showMessageBox(win,{type:'error',message:native(data.lang,'updateFailed')});
   }finally{if(!quitting)progress(null)}
 },
 driver:async()=>{
   if(engine.mounter?.letter||engine._mounting||engine.server?.active.size)
     return dialog.showMessageBox(win,{message:native(data.lang,'stopDrive')});
   return installDriver();
 },onError:reportCheck
});
function updateTray(){
 if(tray)tray.setContextMenu(Menu.buildFromTemplate([{label:'TeleDisk',click:()=>win.show()},{label:native(data.lang,'quit'),click:quit}]));
}
function protect(){
 if(!safeStorage.isEncryptionAvailable()||(process.platform==='linux'&&safeStorage.getSelectedStorageBackend?.()==='basic_text'))throw Error('Ativa o cofre de credenciais do sistema para guardar a sessão.');
}
function persist(){
 protect();
 const buf=safeStorage.encryptString(JSON.stringify(data));
 const tmp=settings+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(tmp,buf,{mode:0o600,flag:'wx',flush:true});fs.renameSync(tmp,settings)}
 finally{try{fs.unlinkSync(tmp)}catch{}}
}
function state(){
 const c=engine.config;
 return {...engine.state(),updateProgress,availableVersion,revision:require('./src/revision.json').revision,version:app.getVersion(),portable,platform:process.platform,arch:process.arch,lang:data.lang,active:data.active,
  startupWarning:login.warning||'',driverAvailable:engine.driverAvailable,
  profiles:Object.entries(data.profiles).map(([id,v])=>({id,name:v.name||native(data.lang,'profile')+' '+id.slice(0,4)})),
  options:{up:c.up||0,down:c.down||0,encrypt:!!c.encrypt,miniaturas:c.miniaturas===true,folderChannels:!!c.folderChannels,economy:!!c.economy,autoMount:!!c.autoMount,autoStart:!!data.autoStart,autoUpdate:data.autoUpdate!==false},
  updateReady:!!(require('./updates.json').url&&require('./updates.json').publicKey)};
}
function emit(){if(!win||win.isDestroyed()||changing)return;win.webContents.send('state',state())}
async function profile(id){
 if(changing)throw Error('A mudar de perfil…');
 if(id&&!Object.hasOwn(data.profiles,id))throw Error('Perfil inválido');
 changing=true;
 try{
  id=id||crypto.randomUUID();
  if(!/^[a-f0-9-]{36}$/i.test(id))throw Error('Perfil inválido.');
  const dir=path.join(root,'profiles',id);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(engine){await engine.shutdown();await engine.tg?.disconnect().catch(()=>{})}
  const cfg=data.profiles[id]??={};
  const driverAvailable=hasDriver();
  migrateMount(cfg,process.platform,()=>driverAvailable);
  data.active=id;
  cfg.apiId=data.apiId;cfg.apiHash=data.apiHash;
  const own=engine=new Engine({dataDir:dir,rclonePath:path.join(vendor,process.platform==='win32'?'rclone.exe':'rclone'),config:cfg,saveConfig:()=>{if(engine===own&&!own.closed)persist()},onState:()=>{if(engine===own)emit()}});
  own.privateRoot=root;
  own.driverAvailable=driverAvailable;
  own.codec={encode(v){protect();return Buffer.concat([Buffer.from('TDL1'),safeStorage.encryptString(v)])},
    read(file){const b=fs.readFileSync(file);if(b.subarray(0,4).toString()!=='TDL1')return b.toString('utf8');protect();return safeStorage.decryptString(b.subarray(4))}};

  own.onLoggedIn=()=>{
   if(own!==engine||own.closed)return;
   cfg.name=own.user.name||own.user.username||own.user.id;persist();
   if(cfg.autoMount===true)own.mount().catch(e=>own.log(e.message));
  };
  if(data.apiId)try{persist()}catch(err){own.authError=err.message;own.log(err.message)}
  own.refreshLetters().catch(e=>own.log(e.message));
  if(!test&&cfg.session)own.resume().catch(e=>{if(own===engine&&!own.closed)own.log(e.message)});
 }finally{changing=false;emit()}
}
async function quit(){
 if(busy||changing)return;busy=true;
 try{
  try{await engine?.shutdown()}
  catch(err){
   if(!err.pendingRemote)throw err;
   const copy=['pending','back','local'].map(key=>native(data.lang,key));
   const ans=await dialog.showMessageBox(win,{type:'warning',message:copy[0],buttons:copy.slice(1),defaultId:0,cancelId:0});
   if(ans.response!==1)return;
   await engine.shutdown({allowLocal:true});
  }
  await engine?.tg?.disconnect();quitting=true;app.quit()
 }
 catch(e){win?.show();dialog.showErrorBox('TeleDisk',e.message)}finally{busy=false}
}
async function options(o){
 const c=engine.config;
 if(!o||typeof o!=='object')throw Error('Definições inválidas.');
 for(const k of ['up','down'])if(k in o&&(!Number.isFinite(o[k])||o[k]>500||o[k]<0||(o[k]>0&&o[k]<0.001)))throw Error('Usa 0 ou um valor entre 0,001 e 500 MiB/s.');
 const keyChange='secret' in o,modeChange='encrypt' in o&&o.encrypt!==!!c.encrypt;
 if(modeChange||keyChange){
   if(!engine.server)throw Error('Sem ligação.');
   if(engine.server.active.size||engine._localRun||engine._operations)throw Error('Aguarda as transferências.');
   if((engine.mounter.letter||engine._mounting||engine.mounter.stopping||engine.mounter.starting)&&
     (modeChange||engine.server.password||!o.secret))throw Error('Desmonta a unidade antes de alterar a cifragem.');
   if(keyChange&&(typeof o.secret!=='string'||o.secret.length>4096||o.secret&&o.secret.length<10))throw Error('Usa entre 10 e 4096 caracteres.');
   if(o.encrypt&&!c.encrypt&&!engine.server.password&&!o.secret)throw Error('Define a frase secreta.');
 }
 const before={...c},prefs={autoStart:data.autoStart,autoUpdate:data.autoUpdate,lang:data.lang};
 const changeStart='autoStart' in o&&!!o.autoStart!==!!data.autoStart;
 let applied=false;
 try{
  for(const k of ['encrypt','miniaturas','folderChannels','economy'])if(k in o)c[k]=!!o[k];
  // Saving other preferences without a driver must not create an implicit opt-out.
  if('autoMount' in o && (c.autoMount!=null || engine.driverAvailable || o.autoMount))c.autoMount=!!o.autoMount;
  for(const k of ['down','up'])if(k in o)c[k]=o[k];
  if(Object.hasOwn(names,o.lang))data.lang=o.lang;
  if(changeStart){login.set(!!o.autoStart);applied=true;data.autoStart=!!o.autoStart}
  if('autoUpdate' in o)data.autoUpdate=!!o.autoUpdate;
  persist();
 }catch(err){
  for(const k of Object.keys(c))if(!Object.hasOwn(before,k))delete c[k];
  Object.assign(c,before);Object.assign(data,prefs);
  if(applied)try{login.set(!!data.autoStart)}catch{}
  if(changeStart && login.warning==='TD_START_APPROVAL'){
   data.autoStart=null;
   try{persist()}catch{}
  }
  if(changeStart)emit();
  throw err
 }
 if(o.lang)updateTray();
 if(engine.server){engine.server.encrypt=!!c.encrypt;if(keyChange)engine.server.password=o.secret||null}
 if('economy' in o&&engine.tg?.previas){
   const ram=engine.tg.previas;ram.limit=(c.economy?2:8)*1024**2;await ram.limpar()
 }
 if('miniaturas' in o&&process.platform==='win32')engine.setMiniaturas(!c.economy&&c.miniaturas);
 if(o.secret&&engine.user)require('./src/direct').recover(engine).catch(err=>engine.log(err.message));
 emit()
}
async function installDriver(){
 if(process.platform!=='win32')return;
 const msi=path.join(vendor,'winfsp.msi');
 if(!fs.existsSync(msi))throw Error('WinFsp indisponível');
 if(crypto.createHash('sha256').update(fs.readFileSync(msi)).digest('hex')!=='36ce01f9eedbbe6842b7fb4bedc79d7d4f71983e8aceb6877b46a07b331c7e19')throw Error('O instalador do WinFsp está danificado.');
 await new Promise((ok,no)=>{
 const p=spawn(path.join(process.env.SystemRoot,'System32','msiexec.exe'),['/i',msi,'/passive','/norestart'],{windowsHide:false});
 p.once('exit',n=>[0,3010].includes(n)?ok():no(Error('WinFsp '+n)));p.once('error',no)
 });
 if(migrateMount(engine.config,process.platform,winfspInstalled)){
  engine.driverAvailable=true;
  persist();
  if(engine.server&&!engine.mounter.letter&&!engine._mounting)await engine.mount();
 }
 emit()
}
async function run(k,x){
 const e=engine;
 if(changing||busy||!e||e.closed)throw Error('A mudar de conta.');
 if(k==='unlockCatalog'){
   if(e.status!=='catalog'||!e.tg||typeof x!=='string'||x.length<10||x.length>4096||e._loginPending)throw Error('Frase secreta inválida.');
   e._loginPending={};e.tg.catalogPass=x;
   try{await e._afterLogin();if(!e.user)throw Error('Frase secreta incorreta.')}finally{e._loginPending=null}
   return
 }
 if(['qr','phone','code','password'].includes(k)){
  const allowed={qr:'desconectado',phone:'desconectado',code:'aguardando-codigo',password:'aguardando-senha'};
  if(e.status!==allowed[k]||!e._api()||e._loginPending)throw Error('Início de sessão indisponível.');
  e.authError='';const attempt=e._loginPending={};
  try{return await e[({qr:'startQr',phone:'sendCode',code:'signIn',password:'checkPassword'})[k]](x)}
  catch(err){if(attempt!==e._loginPending)return;if(!e.user&&(/PHONE_CODE_EXPIRED|PHONE_CODE_HASH_EMPTY/.test(err.errorMessage||err.message)||e.config.session&&!/PHONE_CODE_INVALID|PASSWORD_HASH_INVALID/.test(err.errorMessage||err.message))){e.cancelQr();e.authError=err.errorMessage||err.message}throw err}
  finally{if(e._loginPending===attempt)e._loginPending=null}
 }
 switch(k){
 case 'state':return state();
 case 'options':return options(x);
 case 'accounts':return profile(x);
 case 'credentials':
   if(e.status!=='desconectado'||e._loginPending)throw Error('Termina o início de sessão.');
   if(!/^[1-9]\d{3,11}$/.test(x.id)||!/^[0-9a-f]{32}$/i.test(x.hash))throw Error('API ID / API hash inválidos.');
   protect();data.apiId=e.config.apiId=x.id;data.apiHash=e.config.apiHash=x.hash;persist();emit();return;
 case 'creatorLink':
   if(!destinations.includes(x))throw Error('Invalid link');
   return shell.openExternal(x);
 case 'portal':return shell.openExternal('https://my.telegram.org/apps');
 case 'stopQr':e._loginPending=null;e.pararReconexao();return e.cancelQr();
 case 'winfsp':return installDriver();
 case 'components': {
   const versions={...require('./src/components.json')};
   if(process.platform!=='win32') delete versions.WinFsp;
   return versions;
 }
 case 'update':if(!updateProgress)return checks.check(true,x==='install');return 'busy';
 case 'logout':{
   if(!e.user)throw Error('Sem ligação.');
   changing=true;
   try{
    const revoked=await e.logout();
    delete data.profiles[data.active];data.active=null;engine=null;
    try{persist()}catch(err){dialog.showErrorBox('TeleDisk',err.message)}
    if(!revoked)await dialog.showMessageBox(win,{type:'warning',message:native(data.lang,'revoke')});
   }finally{changing=false}
   return profile(Object.keys(data.profiles)[0])
 }
 }
 if(!e.server||!e.user)throw Error('Sem ligação');
 switch(k){
 case 'files':{
  e._operations=(e._operations||0)+1;
  try{return await handleFiles(e,x,dialog,win,()=>engine===e&&!e.closed&&!changing)}
  finally{e._operations--;e._emit()}
 }
 case 'open':{if(!e.mounter.letter)throw Error('A unidade está desmontada.');const err=await shell.openPath(e.mounter.location);if(err)throw Error(err);return}
 case 'mount':return e.mount(x);
 case 'unmount':return e.unmount();
 case 'backup':return e.backupNow();
 case 'protectIndex':{
  if(e.tg.expectVault||e._saving||e.server.active.size||e._operations||e._sync||e.mounter.letter||typeof x!=='string'||x.length<10||x.length>4096)throw Error('Verifica a frase e desmonta a unidade.');
  e.tg.catalogPass=x;e.dirty=true;await e.backupNow();emit();return
 }
 case 'exportIndex':case 'importIndex':{
   if(e._operations||e.server.active.size||e._sync||e._localRun||e.mounter.letter)throw Error('Desmonta a unidade e aguarda as transferências.');
   e._operations=1;
   try{return await require('./src/snapshot').action(e,k,dialog,win,x)}finally{e._operations=0;emit()}
 }
 case 'list':return e.listarConversas();
 case 'sync':await e.salvarSync({conversas:x});return e.sincronizar();
 case 'autoSync':return e.salvarSync({auto:!!x});
 case 'purgeTrash':{
  const count=e.index.commit(()=>e.index.purgeTrash(x));
  e.backupNow().catch(err=>e.log(err.message));return count}
 case 'restore':{
  const p=e.index.commit(()=>e.index.restore(x));
  e.backupNow().catch(err=>e.log(err.message));return p}
 case 'transfer':e.server.control.action(e.server.active.get(x.id),x.cmd);emit();return;
 case 'clear':return e.limparPrevias();
 case 'retry':return require('./src/direct').recover(e);
 case 'forget':if(e._recover||e.server.active.size)throw Error('Aguarda as transferências.');delete e.config.pendingParts;persist();emit();return;
 case 'folder':{
  const r=await dialog.showOpenDialog(win,{properties:['openDirectory']});
  if(r.canceled||e!==engine)return;
  const src=r.filePaths[0],real=await checkSource(e,src),list=e.config.locals??=[];
  if(e!==engine||e.closed||changing||busy)return;
  if(!list.some(a=>a.path===src||a.real===real)){const id=crypto.randomUUID();list.push({id,path:src,real,name:require('./src/sync').nomeSeguro(path.basename(src),'Pasta')+' '+id.slice(0,5),active:true})}
  persist();emit();return e.runLocal()}
 case 'local':return e.runLocal();
 case 'removeFolder':{
  const a=e.config.locals?.find(a=>a.id===x);if(a)a.active=false;
  e.config.locals=(e.config.locals||[]).filter(a=>a.id!==x);persist();emit();return}
 default:throw Error('Comando desconhecido');
 }
}
ipcMain.handle('action',async(event,k,x)=>{
 if(!win||win.isDestroyed()||event.senderFrame!==win.webContents.mainFrame)throw Error('Origem inválida');
 try{return {ok:true,value:await run(k,x)}}catch(err){return {ok:false,error:err.errorMessage||err.message}}
});
app.on('before-quit',ev=>{if(!quitting){ev.preventDefault();quit()}});
app.on('second-instance',()=>{win?.show();win?.focus();if(engine)checks.check().catch(reportCheck)});app.on('activate',()=>win?.show());
app.whenReady().then(async()=>{
 if(fs.existsSync(settings)){protect();data=JSON.parse(safeStorage.decryptString(fs.readFileSync(settings)))}
 if(!Object.hasOwn(names,data.lang))data.lang='en';
 let startupError;
 try{if(login.init(data))persist()}catch(err){startupError=err}
 win=new BrowserWindow({width:1150,height:775,minWidth:820,minHeight:620,backgroundColor:'#f5f7fb',title:'TeleDisk',icon,show:!test&&!process.argv.includes('--hidden')&&!login.atLogin,autoHideMenuBar:true,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,preload:path.join(__dirname,'preload.js')}});
 win.webContents.session.setPermissionRequestHandler((_wc,_permission,answer)=>answer(false));
 win.webContents.session.setPermissionCheckHandler(()=>false);
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
 win.on('close',ev=>{if(!quitting){ev.preventDefault();win.hide()}});
 if(!test){
  tray=new Tray(icon);tray.setToolTip('TeleDisk');
  tray.on('click',()=>win.show());updateTray();
 }
 await profile(data.active);
 if(login.refresh)win.on('focus',()=>{
  if(!engine||changing||busy)return;
  try{if(login.refresh(data))persist()}catch(err){engine.log(err.message)}
  emit();
 });
 if(startupError)engine.log(startupError.message);
 await win.loadFile(path.join(__dirname,'renderer','index.html'));
 if(test){setTimeout(async()=>{try{const title=await win.webContents.executeJavaScript('document.body.innerText');console.log('UI',title.slice(0,300));app.exit(title.includes('API')?0:2)}catch(e){console.error(e);app.exit(3)}},1300);return}
 require('./src/updates').cleanPackages(root,app.getVersion()).catch(reportCheck);
 const update=()=>checks.check().catch(reportCheck);
 win.on('show',()=>checks.review().catch(reportCheck));
 win.on('restore',()=>checks.review().catch(reportCheck));
 update();setInterval(update,24*60*60*1000);
}).catch(err=>{console.error(err);if(!test)dialog.showErrorBox('TeleDisk',err.message);app.exit(1)});
