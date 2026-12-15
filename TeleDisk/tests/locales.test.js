'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {names,translate,phrases}=require('../renderer/locales');
const {creator,destinations}=require('../renderer/creator');
const native=require('../src/native-text');
test('All desktop messages, menus and native dialogs have 10 languages',()=>{
 const locales=Object.keys(names);
 assert.deepEqual(locales,['en','pt','es','fr','hi','ar','zh','bn','ru','id']);
 const source=['app','files'].map(n=>fs.readFileSync(path.join(__dirname,'../renderer/'+n+'.js'),'utf8')).join('\n');
 const matches=[...source.matchAll(/(?:\bt[x]?\(|^\s*\[\/.*?\/[a-z]*,)\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'/gm)];
 assert.equal(new Set(matches.map(m=>m[2])).size,164);
 const guides=new Set();
 for(const lang of locales){
  for(const [,pt,en,es] of matches){
   assert.equal(phrases[en]?.length,7,en);
   assert.ok(translate(lang,pt,en,es).trim(),lang+' '+en);
  }
  for(const key of ['back','local','pending','revoke','later','show','open','quit','profile','newDeps','checkDeps','currentDeps','partial','getUpdate','getBuild','bundle','updateDriver','stopDrive','updateNow','included','updateAll','feedOffline','noPackage','optionalDriver','autoExplain','downloading','verifying','preparing','waiting','installing','updateFailed'])assert.ok(native(lang,key));
  const html=creator(lang,{platform:'win32',portable:false});
  assert.equal((html.match(/aria-label="(?:Instagram|Facebook|X|TikTok|Pinterest|LinkedIn|Spotify|WhatsApp|Telegram)"/g)||[]).length,9);
  guides.add(html.match(/class="guide".*?<span>([^<]+)<\/span>/)[1]);
  for(const dest of destinations)assert.equal(html.includes('href="'+dest+'"'),!dest.endsWith('/teledisk-for-windows'));
 }
 assert.equal(guides.size,10);
 assert.deepEqual(destinations.slice(1).map(s=>new URL(s).pathname),['/teledisk-pdf-tutorial','/instagram','/facebook','/twitterx','/TikTok','/pinterest','/linkedin','/Spotify','/whatsapp','/telegram','/','/teledisk-for-windows','/teledisk-for-windows-portable','/teledisk-for-linux','/teledisk-for-mac-apple-silicon','/teledisk-for-mac-intel','/teledisk-for-android']);
 assert.equal(destinations[11],'https://teledisk.antoniofradique.net/');
});
