'use strict';
// Maintainer utility. Only the public key and URL enter the application.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const app=path.resolve(__dirname,'..'),dist=path.resolve(app,'../Distribuicao');
const dir=path.resolve(process.env.TD_SIGNING_DIR||path.join(app,'../TeleDiskSigning'));
const file=path.join(dir,'update-key.dpapi'), conf=path.join(app,'updates.json');
const {version}=require('../package.json');
function protect(data,encrypt) {
 const cmd="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"+
 "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());"+
 "$v=[Security.Cryptography.ProtectedData]::"+(encrypt?'Protect':'Unprotect')+
 "($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Convert]::ToBase64String($v))";
 const r=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
 ['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,input:data.toString('base64'),timeout:25000});
 if(r.status!==0||!r.stdout.length)throw Error('Windows user key protection unavailable');
 return Buffer.from(r.stdout.toString(),'base64');
}
function load(){
 const der=protect(fs.readFileSync(file),false);
 try{return crypto.createPrivateKey({key:der,format:'der',type:'pkcs8'})}finally{der.fill(0)}
}
function pub(k){return crypto.createPublicKey(k).export({format:'pem',type:'spki'})}
if(process.argv[2]==='init'){
 if(require('../updates.json').publicKey||fs.existsSync(file))throw Error('Signing key already configured');
 const {privateKey}=crypto.generateKeyPairSync('ed25519');
 const bytes=privateKey.export({format:'der',type:'pkcs8'});
 const enc=protect(bytes,true);bytes.fill(0);
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(file,enc,{flag:'wx',mode:0o600});
 if(pub(load())!==pub(privateKey))throw Error('Key verification failed');
 fs.writeFileSync(conf,JSON.stringify({url:'https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/updates.json',publicKey:pub(privateKey)},null,2)+'\n');
 console.log('Public key ready');
}else if(process.argv[2]==='sign'){
 const config=require('../updates.json'),key=load(),manifest={};
 if(pub(key)!==config.publicKey)throw Error('Wrong key');
 // Optional digest file must be verified against all release assets by the maintainer.
 const checksums=process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3],'utf8')):null;
 const {verify}=require('../src/updates');
 for(const [target,suffix] of Object.entries({'win32-x64':'Setup.exe','win32-x64-portable':'Setup.exe','darwin-x64':'macOS-Intel.zip','darwin-arm64':'macOS-Apple-Silicon.zip','linux-x64':'Linux-x64.zip'})){
  const name='TeleDisk-'+version+'-'+suffix;
  const url=new URL('../v'+version+'/'+name,config.url).href;
  const sha256=checksums?checksums[name]:crypto.createHash('sha256').update(fs.readFileSync(path.join(dist,name))).digest('hex');
  if(!/^[a-f0-9]{64}$/.test(sha256))throw Error('Missing release checksum');
  const signature=crypto.sign(null,Buffer.from([version,url,sha256,target].join('\n')),key).toString('base64');
  const row=manifest[target]={version,url,sha256,target,signature};
  row.components={...require('../src/components.json')};
  if(!target.startsWith('win32-'))delete row.components.WinFsp;
  row.componentsSignature=crypto.sign(null,Buffer.from(JSON.stringify([signature,row.components])),key).toString('base64');
  verify(row,config.publicKey);
 }
 if(process.argv[3])process.stdout.write(JSON.stringify(manifest));
 else fs.writeFileSync(path.join(dist,'TeleDisk-'+version+'-latest.json'),JSON.stringify(manifest,null,2)+'\n');
 if(!checksums)console.log('Signed and verified',Object.keys(manifest).length,'platforms');
}else throw Error('Expected init or sign');

