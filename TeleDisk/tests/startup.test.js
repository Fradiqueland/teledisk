'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {loginController,migrateMount,unixDriver}=require('../src/startup');
const {desktopEntry,xdgLogin}=require('../src/unix-login');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

test('XDG startup on volumes without hard links preserves concurrent entries',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'td-xdg-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const startup=xdgLogin('/opt/TeleDisk',dir);
  let race=false, target;
  t.mock.method(fs,'linkSync',(_,file)=>{
    target=file;
    if(race) fs.writeFileSync(file,'another user entry',{flag:'wx'});
    throw Object.assign(Error('no hardlinks'),{code:'EOPNOTSUPP'});
  });
  startup.set(true);
  assert.equal(startup.read().enabled,true);
  startup.set(false);
  race=true;
  assert.throws(()=>startup.set(true),{code:'EEXIST'});
  assert.equal(fs.readFileSync(target,'utf8'),'another user entry');
  assert.deepEqual(fs.readdirSync(path.dirname(target)),[path.basename(target)]);
});

function setup(initial, options={}) {
  const executable='C:/TeleDisk/TeleDisk.exe';
  const changes=[];
  let enabled=initial;
  const app={isPackaged:true,
    getLoginItemSettings(q){
      assert.deepEqual(q,{path:executable,args:['--hidden']});
      return {openAtLogin:enabled===true,executableWillLaunchAtLogin:enabled===true,
        launchItems:enabled===undefined?[]:[{name:'net.antoniofradique.teledisk',scope:'user',path:executable,enabled}]};
    },
    setLoginItemSettings(value){changes.push(value);enabled=value.openAtLogin||undefined}
  };
  const controller=loginController({app,platform:'win32',executable,...options});
  return {controller,changes,app};
}
test('upgrade profiles without a mount preference, preserving true, false and account data',()=>{
  const profile={letter:'Z',name:'test'};
  assert.equal(migrateMount(profile,'win32',()=>false),false);
  assert.equal(migrateMount(profile,'win32',()=>true),true);
  assert.deepEqual(profile,{letter:'Z',name:'test',autoMount:true});
  assert.equal(migrateMount(profile,'win32',()=>true),false);
  profile.autoMount=false;
  assert.equal(migrateMount(profile,'win32',()=>true),false);
  assert.equal(profile.autoMount,false);
  for(const platform of ['darwin','linux']){
    const old={name:'old',letter:'W'};
    assert.equal(migrateMount(old,platform,()=>false),false);
    assert.equal(migrateMount(old,platform,()=>true),true);
    assert.deepEqual(old,{name:'old',letter:'W',autoMount:true});
    old.autoMount=false;
    assert.equal(migrateMount(old,platform,()=>true),false);
    assert.equal(old.autoMount,false);
  }
});
test('first Windows launch registers hidden startup once, opt-out survives restarts',()=>{
  for(const portable of [false,true]){
    const {controller,changes}=setup(undefined,{portable}),data={};
    assert(controller.init(data));assert.equal(data.autoStart,true);
    assert.deepEqual(changes[0],{name:'net.antoniofradique.teledisk'+(portable?'.portable':''),path:'C:/TeleDisk/TeleDisk.exe',args:['--hidden'],openAtLogin:true,enabled:true});
    assert.equal(controller.init(data),false);assert.equal(changes.length,1);
    controller.set(false);data.autoStart=false;
    assert.equal(controller.init(data),false);assert.equal(changes.length,2);
    controller.set(true);assert.equal(changes.length,3);
  }
});
test('previous TeleDisk opt-out, Windows Task Manager opt-out and existing registration are respected',()=>{
  for(const [saved,os,want] of [[false,undefined,false],[true,false,false],[undefined,false,false],[undefined,true,true],[true,true,true],[true,undefined,false]]){
    const {controller,changes}=setup(os),data={autoStart:saved};
    controller.init(data);assert.equal(data.autoStart,want);assert.equal(changes.length,0);
  }
});
test('test mode, development and unsupported systems never auto-register',()=>{
  for(const options of [{test:true},{platform:'linux',test:true},{platform:'darwin',test:true},{platform:'freebsd'},{app:{isPackaged:false}}]){
    const {controller,changes}=setup(undefined,options);
    assert.equal(controller.init({}),false);assert.equal(changes.length,0);
  }
});
test('Linux and macOS check their own FUSE drivers',()=>{
  const files=new Set(['/dev/fuse','/bin/fusermount3','/Library/Filesystems/macfuse.fs']);
  for(const platform of ['linux','darwin'])assert(unixDriver(platform,p=>files.has(p)));
  files.delete('/dev/fuse');assert(!unixDriver('linux',p=>files.has(p)));
  assert(!unixDriver('darwin',()=>false));
  assert(!unixDriver('linux',p=>p==='/dev/fuse'));
});
function tempConfig(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'td-xdg-'));
  t.after(()=>{
    const sub=path.join(dir,'autostart');
    if(fs.existsSync(sub)){
      for(const n of fs.readdirSync(sub)){
        assert.equal(n,'net.antoniofradique.teledisk.desktop');fs.unlinkSync(path.join(sub,n));
      }
      fs.rmdirSync(sub);
    }
    fs.rmdirSync(dir);
  });
  return dir;
}
test('Linux XDG registers a quoted executable, rereads it and respects both opt-outs',t=>{
  const configHome=tempConfig(t), executable='/home/user/My Apps/TeleDisk';
  const options={platform:'linux',app:{isPackaged:true},configHome,executable};
  const controller=loginController(options),saved={};
  assert(controller.init(saved));assert(saved.autoStart);
  const file=path.join(configHome,'autostart','net.antoniofradique.teledisk.desktop');
  assert(fs.readFileSync(file,'utf8').includes('Exec="'+executable+'" --hidden'));
  assert.equal(loginController(options).init(saved),false);
  fs.appendFileSync(file,'X-GNOME-Autostart-enabled=false\n');
  assert(controller.refresh(saved));assert(!saved.autoStart);
  assert(!loginController(options).init(saved));
  controller.set(true);saved.autoStart=true;
  fs.appendFileSync(file,'Hidden=true\n');
  assert(loginController(options).init(saved));assert(!saved.autoStart);
  controller.set(true);controller.set(false);
  assert(!fs.existsSync(file));assert(!loginController(options).init(saved));assert(!fs.existsSync(file));
});
test('Linux leaves unrelated autostart entries alone and refuses unsafe filenames',t=>{
  const configHome=tempConfig(t),item=xdgLogin('/opt/Test',configHome);
  const dir=path.join(configHome,'autostart');fs.mkdirSync(dir);
  const file=path.join(dir,'net.antoniofradique.teledisk.desktop');
  fs.writeFileSync(file,'[Desktop Entry]\nExec=/opt/other\n');
  for(const on of [false,true])assert.throws(()=>item.set(on),/TD_START_FAILED/);
  assert.equal(fs.readFileSync(file,'utf8'),'[Desktop Entry]\nExec=/opt/other\n');
  for(const p of ['relative','/tmp/one\nExec=two','/tmp/one\r'])assert.throws(()=>desktopEntry(p));
  assert(desktopEntry('/my path/%u/$a').includes('%%u/\\\\$a'));
});
test('Linux corrects the managed startup path after moving the application',t=>{
  const configHome=tempConfig(t);
  xdgLogin('/old/TeleDisk',configHome).set(true);
  const opts={platform:'linux',app:{isPackaged:true},configHome,executable:'/new/TeleDisk'};
  const saved={autoStart:true};
  loginController(opts).init(saved);
  assert(saved.autoStart);assert(xdgLogin(opts.executable,configHome).read().enabled);
});
function mac(initial,mode){
  let status=initial;const changes=[];
  const app={isPackaged:true,getLoginItemSettings:()=>({openAtLogin:status==='enabled',status,wasOpenedAtLogin:true}),
    setLoginItemSettings:({openAtLogin:on})=>{changes.push(on);status=mode||(on?'enabled':'not-registered')}};
  return {controller:loginController({app,platform:'darwin',executable:'/Applications/TeleDisk.app/Contents/MacOS/Electron'}),
    changes,approve:()=>{status='enabled'},deny:()=>{status='not-registered'}};
}
test('macOS confirms registration, detects login launch and follows system changes',()=>{
  const {controller,changes,deny}=mac('not-registered'),data={};
  assert(controller.init(data));assert(controller.atLogin);assert(data.autoStart);assert.deepEqual(changes,[true]);
  assert(!controller.init(data));deny();assert(controller.refresh(data));assert(!data.autoStart);
  assert(!controller.init(data));assert.deepEqual(changes,[true]);controller.set(true);controller.set(false);
  assert.deepEqual(changes,[true,true,false]);
});
test('macOS never claims success after silent rejection or pending approval',()=>{
  for(const mode of ['not-registered','not-found','requires-approval']){
    const {controller,approve}=mac('not-registered',mode),data={};
    controller.init(data);assert(!data.autoStart);
    assert.equal(controller.warning,mode==='requires-approval'?'TD_START_APPROVAL':'TD_START_FAILED');
    assert.throws(()=>controller.set(true),/TD_START_/);
    approve();assert(controller.refresh(data));assert(data.autoStart);assert.equal(controller.warning,'');
  }
  const pending=mac('requires-approval'),old={autoStart:true};pending.controller.init(old);
  assert(!old.autoStart);assert.deepEqual(pending.changes,[]);
  const off=mac('not-registered');off.controller.init({autoStart:false});assert.deepEqual(off.changes,[]);
});
test('a rejected Windows startup registration is not reported as successful',()=>{
  const {controller,app}=setup(undefined),data={};
  app.setLoginItemSettings=()=>{};
  assert.throws(()=>controller.init(data),/Windows/);
  assert.equal(data.autoStart,undefined);
});
