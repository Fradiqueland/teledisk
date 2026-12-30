'use strict';
const pkg = require('../package.json');
const { execFile } = require('node:child_process');
const path = require('node:path');
const { receive, availableUpdate, checkUpdate } = require('./updates');
const native = require('./native-text');
const github = 'https://api.github.com/repos/';
const npm = 'https://registry.npmjs.org/';
const inventory = require('./components.json');
const bundledDriver = inventory.WinFsp;
const valid = value => typeof value === 'string' && value.length < 41 &&
  /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2,3}$/.test(value) && !/\s/.test(value);
function compare(a,b) {
  if (!valid(a) || !valid(b)) throw Error('Invalid version');
  const x=a.split('.').map(Number), y=b.split('.').map(Number);
  for(let i=0;i<4;i++) if((x[i]||0)!==(y[i]||0)) return (x[i]||0)-(y[i]||0);
  return 0;
}
function latest(name,data) {
  if (!data || data.draft || data.prerelease) return null;
  let v=data.version;
  if (name==='rclone') v=typeof data.tag_name==='string' && data.tag_name.replace(/^v/,'');
  if (name==='WinFsp') {
    v=null;
    for(const entry of data.assets||[]) {
      const match=/^winfsp-(\d+\.\d+\.\d+)\.msi$/i.exec(entry?.name);
      if(match && valid(match[1]) && (!v||compare(match[1],v)>0)) v=match[1];
    }
  }
  return valid(v)?v:null;
}
async function request(url) {
  const chunks=[];
  for await (const chunk of receive(url,1024*1024,12000)) chunks.push(chunk);
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
}
function driverVersion() {
  // Read only the metadata of the installed DLL. No downloaded commands.
  const exe=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const script="foreach($dir in @(${env:ProgramFiles(x86)},$env:ProgramW6432,$env:ProgramFiles)){if($dir){$dll=Get-Item -LiteralPath (Join-Path $dir 'WinFsp\\bin\\winfsp-x64.dll') -ErrorAction SilentlyContinue; if($dll){$dll.VersionInfo.FileVersion; break}}}";
  return new Promise(resolve=>execFile(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,timeout:6000,maxBuffer:16384},(err,out)=>{
      const v=!err&&/^(\d+\.\d+\.\d+)(?:\.[\da-f]+)?$/i.exec(out.trim())?.[1];
      resolve(valid(v)?v:null);
    }));
}
async function inspect({platform=process.platform,electron=process.versions.electron,hasDriver=false,
                         readDriver=driverVersion,read=request}={}) {
  const withDriver=platform==='win32';
  const items=[
    ['Electron',electron,npm+'electron/latest'],
    ['rclone',inventory.rclone,github+'rclone/rclone/releases/latest'],
    ...Object.entries(pkg.dependencies).filter(([id])=>!id.startsWith('@sigstore/')).map(([id,v])=>[id==='teleproto'?'Teleproto':id,v,npm+id+'/latest'])
  ];
  if(withDriver) items.push(['WinFsp',hasDriver?Promise.resolve().then(readDriver).catch(()=>null):null,github+'winfsp/winfsp/releases/latest']);
  return Promise.all(items.map(async ([name,installed,url])=>{
    const [current,remote]=await Promise.all([installed,Promise.resolve().then(()=>read(url)).then(data=>latest(name,data)).catch(()=>null)]);
    const next=name==='WinFsp' && (!remote || compare(remote,bundledDriver)<0)?bundledDriver:remote;
    const absent=name==='WinFsp'&&!hasDriver;
    return {name,current:valid(current)?current:null,next,absent,unknown:!remote||(!absent&&!valid(current)),
      outdated:!!(valid(current)&&next&&compare(next,current)>0)};
  }));
}
function monitor({context,enabled,visible,show,notify,ask,driver,scan=inspect,probe=availableUpdate,download=checkUpdate,onVersion=()=>{},onError}) {
  let running, pending, manualRequested=false, installRequested=false, showing=false;
  const localDriver=r=>r.name==='WinFsp'&&r.outdated&&valid(r.current)&&compare(r.current,bundledDriver)<0;
  async function review() {
    if(!pending || showing) return;
    if(!pending.manual&&!enabled()){pending=null;return}
    const {rows,signed,manual,feedFailed}=pending;
    pending=null; showing=true;
    try {
      const ctx=context(),t=k=>native(ctx.lang,k);
      const old=rows.filter(r=>r.outdated);
      const win=old.find(r=>r.name==='WinFsp');
      const list=(manual?rows:old).map(r=>r.name+'   '+(r.absent?t('optionalDriver'):(r.current||'?'))+
        (r.absent?'':r.outdated?' → '+r.next:r.unknown?'  ?':'  ✓'));
      if(signed) {
        const changes=Object.entries(signed.components||{}).filter(([id,v])=>inventory[id]!==v);
        const packaged=Object.entries(signed.components||{}).length;
        if(packaged){
          // Do not present upstream versions as the contents of the approved package.
          list.length=0;
          list.push(t('included')+' ('+packaged+')');
          for(const [id,v] of changes.slice(0,10))list.push(id.split('/node_modules/').pop()+'   '+(inventory[id]?inventory[id]+' → ':'')+v);
          if(changes.length>10)list.push('… +'+(changes.length-10));
        }
        list.unshift(signed.revision?'TeleDisk '+ctx.version+'   r'+require('./revision.json').revision+' → r'+signed.revision:
          'TeleDisk   '+ctx.version+' → '+signed.version);
      }
      const actions=[],buttons=[];
      if(signed){
        list.push('\n'+t('autoExplain'));
        buttons.push(t('updateAll'));
        actions.push(()=>download({...context(),expected:signed}));
        if(win&&localDriver(win)){
          buttons.push(t('updateDriver'));actions.push(driver);
        }
      } else {
        const local=win&&localDriver(win);
        if(!feedFailed&&old.some(r=>r.name!=='WinFsp'||!local))list.push('\n'+t('noPackage'));
        if(local){buttons.push(t('updateDriver'));actions.push(driver)}
      }
      const partial=rows.some(r=>r.unknown);
      if(feedFailed&&!signed)list.push(t('feedOffline'));
      if(partial)list.push('\n'+t('partial'));
      const cancelId=buttons.length;
      buttons.push(cancelId?t('later'):'OK');
      const message=t(cancelId?'updateNow':old.length||partial||feedFailed?'checkDeps':'currentDeps');
      const index=await ask({message,detail:list.join('\n'),buttons,cancelId,defaultId:cancelId,type:'info',noLink:true});
      if(index>=0&&index<actions.length)await actions[index]();
    } finally { showing=false }
  }
  function check(manual=false,install=false){
    if(!manual&&!enabled())return Promise.resolve();
    if(showing)return Promise.resolve();
    if(manual)manualRequested=true;
    if(manual&&install)installRequested=true;
    if(running)return running;
    if(pending&&!manual)return visible()?review():Promise.resolve();
    running=(async()=>{
      const ctx=context();
      const [rows,signed]=await Promise.all([scan(ctx),probe(ctx).catch(()=>false)]);
      const requested=manualRequested;
      if(!requested&&!enabled())return;
      onVersion(signed?.revision?'r'+signed.revision:signed?.version||null);
      // Only a deliberate top-bar click authorizes this exact verified package.
      if(installRequested&&signed){
        pending=null;
        return download({...context(),expected:signed});
      }
      if(!requested&&!signed&&!rows.some(localDriver))return;
      if(installRequested&&signed===null&&!rows.some(localDriver)){
        pending=null;
        return 'latest';
      }
      pending={rows,signed,manual:requested,feedFailed:signed===false};
      if(requested||visible())await review();
      else notify(native(ctx.lang,'newDeps'),()=>{show();review().catch(onError)});
    })().finally(()=>{running=null;manualRequested=false;installRequested=false});
    return running;
  }
  return {check,review};
}
module.exports={inspect,monitor,driverVersion,latest,compare};

