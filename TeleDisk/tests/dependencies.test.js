'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {inspect,latest,compare,monitor}=require('../src/dependencies');
const native=require('../src/native-text');
const base={platform:'win32',electron:'45.7.0',hasDriver:true,readDriver:async()=>'2.2.26323'};
const newer={name:'Electron',outdated:true,current:'45.7.0',next:'45.10.0'};
function fixture(extra={}){
 const log=[];
 const mock={context:()=>({...base,arch:'x64',lang:'pt',version:'1.4.1'}),enabled:()=>true,
  visible:()=>true,show:()=>log.push('show'),notify:(message,click)=>log.push({message,click}),
  ask:async opts=>{log.push(opts);return opts.cancelId},open:url=>log.push(url),
  driver:()=>log.push('driver'),scan:async()=>[newer],probe:async()=>null,download:async()=>log.push('download'),
  onError:assert.fail,...extra};
 return {log,...monitor(mock)};
}
test('numeric stable versions only, MSI selection ignores unknown URLs',()=>{
 assert.ok(compare('45.10.0','45.9.9')>0);
 assert.equal(compare('2.2.26323.0','2.2.26323'),0);
 for(const version of ['2.0.0-rc.2','2.3','2.1.1\n','01.1.1','2.3.4;exec',true,null])assert.equal(latest('Electron',{version}),null);
 assert.equal(latest('WinFsp',{assets:[{name:'winfsp-2.2.26323.msi'},{name:'winfsp-2.3.9.msi'},{name:'winfsp-2.4.0-rc.msi'}]}),'2.3.9');
 assert.equal(latest('rclone',{tag_name:'v2.0.0',prerelease:true}),null);
 assert.equal(latest('rclone',{tag_name:'v2.0.0'}),'2.0.0');
});
test('six fixed sources, network errors are not mistaken for success',async()=>{
 const urls=[];
 const rows=await inspect({...base,read:async u=>{urls.push(u);if(u.includes('electron'))return {version:'45.10.0',url:'file:///test'};throw Error('offline')}});
 assert.equal(rows.length,6);assert.equal(new Set(urls).size,6);
 assert.ok(urls.every(u=>/^https:\/\/(registry.npmjs.org|api.github.com)\//.test(u)));
 assert.deepEqual(rows.filter(r=>r.outdated).map(r=>r.name),['Electron']);
 assert.equal(rows.filter(r=>r.unknown).length,5);
 assert.equal(rows.find(r=>r.name==='Teleproto').current,require('../package.json').dependencies.teleproto);
});
test('driver release checked on Windows only, missing optional driver does not prompt',async()=>{
 for(const platform of ['darwin','linux','win32']){
 const rows=await inspect({...base,platform,hasDriver:platform!=='win32',read:async()=>({})});
 assert.equal(rows.length,platform==='win32'?6:5);if(platform==='win32')assert.ok(rows.find(r=>r.name==='WinFsp').absent);else assert.ok(!rows.some(r=>r.name==='WinFsp'));
 }
});
test('old driver can use verified packaged MSI even offline',async()=>{
 const rows=await inspect({...base,readDriver:async()=>'2.0.0',read:async()=>null});
 const {check,log}=fixture({scan:async()=>rows,ask:async opts=>{assert.equal(opts.buttons[0],'Atualizar WinFsp');return 0}});
 await check();assert.deepEqual(log,['driver']);
});
test('unverified driver update is not offered for installation',async()=>{
 const {log,check}=fixture({scan:async()=>[{name:'WinFsp',current:'2.2.26323',next:'2.3.0',outdated:true}]});
 await check();assert.equal(log.length,0);await check(true);assert.deepEqual(log[0].buttons,['OK']);
});
test('manual launch and Later cannot download or open anything',async()=>{
 const {log,check}=fixture({probe:async()=>({version:'1.4.3'})}); await check();
 assert.equal(log.length,1);assert.match(log[0].detail,/Electron +45.7.0 → 45.10.0/);
 assert.equal(log[0].buttons[log[0].defaultId],'Mais tarde');
});
test('autostart hidden, notification and window reveal share one review',async()=>{
 let view=false;
 const {log,review,check}=fixture({visible:()=>view,probe:async()=>({version:'1.4.3'})});
 await check();assert.equal(log.length,1);assert.equal(typeof log[0].click,'function');
 view=true;log[0].click();await review();
 assert.equal(log.length,3);assert.equal(log[1],'show');assert.equal(log[2].buttons[0],'Atualizar tudo');
});
test('concurrent checks run once and opt-out does not disable manual checks',async()=>{
 let count=0;
 const {check,log}=fixture({enabled:()=>false,scan:async()=>{count++;return []}});
 await check();assert.equal(count,0);
 await Promise.all([check(true),check(true)]);assert.equal(count,1);assert.equal(log.length,1);
});
test('unknown or unchanged components stay quiet unless asked',async()=>{
 const {check,log}=fixture({scan:async()=>[{unknown:true,name:'rclone',current:'1.76.1'}]});
 await check();assert.equal(log.length,0);await check(true);assert.equal(log.length,1);
 assert.match(log[0].detail,/Não foi possível/);assert.deepEqual(log[0].buttons,['OK']);
});
test('signed package is downloaded only on explicit choice',async()=>{
 for(const answer of [0,1]){
 const {check,log}=fixture({probe:async()=>({version:'1.4.2'}),ask:async opts=>{assert.equal(opts.buttons[0],'Atualizar tudo');return answer}});
 await check();assert.deepEqual(log,answer?[]:['download']);
 }
});
test('an upstream release alone cannot trigger a browser or download',async()=>{
 const {log,check}=fixture();await check();assert.equal(log.length,0);
 await check(true);assert.deepEqual(log[0].buttons,['OK']);assert.match(log[0].detail,/Ainda não há/);
});
test('switching off while checking prevents stale prompt',async()=>{
 let enabled=true;
 const {check,log}=fixture({probe:async()=>({version:'1.4.3'}),enabled:()=>enabled,scan:async()=>{enabled=false;return [newer]}});
 await check();assert.equal(log.length,0);
});


test('startup checks the same releases as Windows setup and reports every component independently',async()=>{
 const fs=require('node:fs'),path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'../build/Dependencies.cs'),'utf8');
 const urls=[...source.matchAll(/"(https:\/\/[^"]+\/latest)"/g)].map(m=>m[1]).sort();
 assert.equal(urls.length,6);
 for(const component of ['Electron','WinFsp','rclone','Teleproto','qrcode','big-integer']){
   const seen=[];
   const scan=()=>inspect({...base,read:async url=>{
     seen.push(url);
     const name=url.includes('winfsp')?'WinFsp':url.includes('rclone')?'rclone':url.split('/').at(-2);
     const version=component.toLowerCase()===name.toLowerCase()?'99.0.0':'1.0.0';
     return {version,tag_name:'v'+version,assets:[{name:'winfsp-'+version+'.msi'}]};
   }});
   const {check,log}=fixture({scan,probe:async()=>{throw Error('offline')}});
   await check();assert.deepEqual(log,[]);
   assert.deepEqual(seen.sort(),urls);
   await check(true);
   assert.equal(log.length,1);
   assert.ok(log[0].detail.includes(component+'   '));
   assert.ok(log[0].detail.includes('→ 99.0.0'));
   assert.deepEqual(log[0].buttons,['OK']);
 }
});

test('a dependency-only release offers the signed bundle even if npm is unavailable',async()=>{
 const pkg={version:'1.4.5',components:{teleproto:'1.238.0',buffer:'7.0.0'}};
 const {log,check}=fixture({scan:async()=>[],probe:async()=>pkg,ask:async opts=>{
  assert.equal(opts.buttons[0],'Atualizar tudo');assert.match(opts.detail,/buffer +6.0.3 → 7.0.0/);return 0;
 }});
 await check(true);assert.deepEqual(log,['download']);
});
test('unreachable release feed cannot appear as current',async()=>{
 const {log,check}=fixture({scan:async()=>[],probe:async()=>{throw Error('offline')}});
 await check(true);assert.ok(log[0].detail.includes(native('pt','feedOffline')));
 assert.notEqual(log[0].message,native('pt','currentDeps'));
});

test('one click installs exactly the signed package without another prompt',async()=>{
 const pkg={version:'1.4.6',signature:'verified',components:{teleproto:'1.237.2'}};
 const versions=[],downloads=[];
 const {check,log}=fixture({probe:async()=>pkg,onVersion:v=>versions.push(v),
   download:async ctx=>{downloads.push(ctx.expected);return 'installing'}});
 const results=await Promise.all([check(),check(true,true),check(true,true)]);
 assert.deepEqual(versions,[pkg.version]);assert.deepEqual(downloads,[pkg]);assert.deepEqual(log,[]);
 assert.equal(results[1],'installing');
});
test('upstream-only changes never trigger an automatic alert or install',async()=>{
 for(const visible of [true,false]){
  const {check,log}=fixture({visible:()=>visible});
  await check();assert.equal(await check(true,true),'latest');assert.deepEqual(log,[]);
  await check(true);assert.equal(log.length,1);assert.deepEqual(log[0].buttons,['OK']);
 }
});
test('a failed signed feed never reports up to date or downloads',async()=>{
 const {check,log}=fixture({probe:async()=>{throw Error('offline')}});
 await check();assert.deepEqual(log,[]);
 assert.notEqual(await check(true,true),'latest');
 assert.equal(log.length,1);assert.deepEqual(log[0].buttons,['OK']);
 assert.ok(log[0].detail.includes(native('pt','feedOffline')));
});
test('one-click approval is not carried over to a future update',async()=>{
 let pkg=null;
 const {check,log}=fixture({probe:async()=>pkg});
 await check(true,true);pkg={version:'1.4.6'};
 await check();assert.equal(log.length,1);assert.equal(log[0].buttons[0],'Atualizar tudo');
});
