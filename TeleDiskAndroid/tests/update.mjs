import test from 'node:test'
import assert from 'node:assert/strict'
import {apkUrl,newer,stableVersion} from '../ui/update.js'

const sum='0'.repeat(64)
const release={
  tag_name:'android-latest',draft:false,prerelease:false,
  body:'Current stable version: [0.1.10](https://github.com/Fradiqueland/teledisk/releases/tag/android-v0.1.10)\n\nSHA-256 · '+sum,
  assets:[{name:'TeleDisk.apk',state:'uploaded',browser_download_url:apkUrl,digest:'sha256:'+sum}]
}
test('only offer newer stable Android versions, comparing numbers',()=>{
  assert.equal(stableVersion(release),'0.1.10')
  for(const [a,b,result] of [
    ['0.1.10','0.1.9',true],['0.2.0','0.1.99',true],['1.0.0','0.99.99',true],
    ['0.1.1','0.1.2',false],['0.1.2','0.1.2',false],['1.2.1','2.1.0',false]
  ])assert.equal(newer(a,b),result)
  assert.throws(()=>newer('0.2.0-rc','0.1.1'))
})
test('unavailable, partial and inconsistent releases fail closed',()=>{
  for(const overrides of [
    {draft:true},{prerelease:true},{tag_name:'latest'},{body:''},{assets:[]},
    {body:release.body.replace('android-v0.1.10','android-v0.1.9')},
    ...[{name:'other.apk'},{state:'new'},{digest:'sha256:'+'1'.repeat(64)},
        {browser_download_url:'https://example.org/TeleDisk.apk'}]
       .map(change=>({assets:[{...release.assets[0],...change}]}))
  ])assert.throws(()=>stableVersion({...release,...overrides}))
})

import {readChannel,isUpgrade} from '../ui/update.js'
test('same release requires a higher revision on the identical versionCode baseline',()=>{
  const own={version:'0.1.10',code:13,revision:1}
  const entry=(code,rev)=>readChannel({...release,body:release.body+'\n<!-- teledisk-android code='+code+' revision='+rev+' -->'})
  assert.equal(isUpgrade(readChannel(release),own),false)
  for(const [code,rev,ok] of [[12,0,false],[13,1,false],[14,2,true],[14,1,false],[23,11,true]]){
    assert.equal(isUpgrade(entry(code,rev),own),ok)
  }
  assert.equal(isUpgrade({...entry(14,0),version:'0.2.0'},own),true)
  assert.equal(isUpgrade({...entry(14,2),version:'0.1.9'},own),false)
  for(const args of [[0,0],[12,-1],[12,12],[2100000001,2],['13x',1]])assert.throws(()=>entry(...args))
  assert.throws(()=>entry(12,'0 --><!-- teledisk-android code=13 revision=1'))
})
