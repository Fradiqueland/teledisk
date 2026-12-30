'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {select,attest,verified}=require('../src/component-channel');
const fixture={payload:'{"type":"teledisk-test","revision":0}',bundle:require('./component-attestation.json')};
const version=require('../package.json').version;
const components=require('../src/components.json');
const files=Object.fromEntries(['Setup.exe','Windows-x64.zip','Linux-x64.zip','macOS-Intel.zip','macOS-Apple-Silicon.zip'].map((s,i)=>[s,String(i).repeat(64)]));
const channel={type:'teledisk-components-v1',version,revision:3,components,files,history:'a'.repeat(64)};
test('a live GitHub signature authenticates only the exact workflow output',()=>{
 assert.equal(attest(fixture).type,'teledisk-test');
 assert.throws(()=>verified(fixture,'win32-x64',version,0));
 assert.throws(()=>attest({...fixture,payload:JSON.stringify(channel)}));
 const forged=structuredClone(fixture);
 forged.bundle.dsseEnvelope.signatures[0].sig='AAAA';
 assert.throws(()=>attest(forged));
});
test('revisions include dependencies for every platform and cannot cross app versions',()=>{
 for(const t of ['win32-x64','win32-x64-portable','linux-x64','darwin-arm64','darwin-x64']){
  const item=select(channel,t,version,0);
  assert.equal(item.version,version);assert.equal(item.revision,3);
  assert.equal(item.components.teleproto,components.teleproto);
  assert.equal(!!item.components.WinFsp,t.startsWith('win32'));
  assert.ok(item.url.endsWith(Object.keys(files).find(k=>files[k]===item.sha256)));
  for(const current of [3,4])assert.equal(select(channel,t,version,current),null);
  assert.throws(()=>select(channel,t,'9.0.0',0));
 }
 assert.throws(()=>select(channel,'other',version,0));
 for(const changes of [{revision:0},{revision:1.5},{revision:'2'},{revision:65535},{files:{}},{components:{}},{history:'bad'}])
  assert.throws(()=>select({...channel,...changes},'darwin-x64',version,0));
});
test('component offers display the revision, including indirect changes, with one-click installation',async()=>{
 const {monitor}=require('../src/dependencies');
 const item=select(channel,'linux-x64',version,0);
 let clicked,shown,badge;
 const checks=monitor({context:()=>({version,lang:'en'}),enabled:()=>true,visible:()=>true,
  probe:async()=>item,scan:async()=>[],onVersion:v=>badge=v,
  ask:async opts=>{shown=opts;return opts.cancelId},download:ctx=>clicked=ctx.expected});
 await checks.check(true);
 assert.equal(badge,'r3');assert.match(shown.detail,/→ r3/);assert.equal(clicked,undefined);
 await checks.check(true,true);assert.equal(clicked,item);
});
