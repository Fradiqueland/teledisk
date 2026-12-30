'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const config = require('../updates.json');

const MAX_MANIFEST = 256 * 1024;
const MAX_PACKAGE = 1024 ** 3;
const inProgress = new Map();

function validateUrl(url) {
  if (typeof url !== 'string' || url.length > 4096 || !/^https:\/\/[^/]/.test(url) ||
      /[\s\\#\x00-\x1f\x7f]/.test(url)) throw Error('URL de atualização HTTPS inválido.');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw Error('URL de atualização HTTPS inválido.');
}

function versionParts(version) {
  if (typeof version !== 'string' || !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version)) {
    throw Error('Versão de atualização inválida.');
  }
  return version.split('.').map(Number);
}
function newer(candidate, installed) {
  const a = versionParts(candidate), b = versionParts(installed);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function verify(m, key) {
  if (!m || typeof m !== 'object' || Array.isArray(m) ||
      typeof m.target !== 'string' || !/^(win32|darwin|linux)-(x64|arm64|ia32|arm)(-portable)?$/.test(m.target) ||
      typeof m.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(m.sha256)) throw Error('Manifesto inválido.');
  versionParts(m.version);
  validateUrl(m.url);
  const publicKey = typeof key === 'string' && key.trimStart().startsWith('-----BEGIN PUBLIC KEY-----')
    ? crypto.createPublicKey(key) : key;
  if (publicKey?.type !== 'public' || publicKey.asymmetricKeyType !== 'ed25519') {
    throw Error('É necessária uma chave pública Ed25519.');
  }
  const signature = typeof m.signature === 'string' && m.signature.length === 88
    ? Buffer.from(m.signature, 'base64') : Buffer.alloc(0);
  // Keep the original payload signature. Authenticate the optional component list separately.
  if(m.components!==undefined){
    const c=m.components;
    if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length>1024||
      Object.entries(c).some(([k,v])=>!/^[@A-Za-z0-9._/-]{1,180}$/.test(k)||typeof v!=='string'||!/^\d+[.]\d+[.]\d+([.][0-9]+)?$/.test(v))||
      typeof m.componentsSignature!=='string'||!crypto.verify(null,Buffer.from(JSON.stringify([m.signature,c])),publicKey,Buffer.from(m.componentsSignature,'base64')))
      throw Error('Invalid component inventory');
  }
  const signed = Buffer.from([m.version, m.url, m.sha256, m.target].join('\n'));
  if (signature.length !== 64 || signature.toString('base64') !== m.signature ||
      !crypto.verify(null, signed, publicKey, signature)) throw Error('Assinatura inválida.');
}

// O prazo cobre também o corpo da resposta. O limite é aplicado aos bytes
// descomprimidos, mesmo na ausência de Content-Length.
async function* receive(url, limit, timeout, progress) {
  validateUrl(url);
  const signal = AbortSignal.timeout(timeout);
  const github=url.startsWith('https://github.com/Fradiqueland/teledisk/releases/download/');
  const headers={'Accept-Encoding':'identity','User-Agent':'TeleDisk/'+require('../package.json').version,'Accept':'*/*'};
  const options={signal,headers,credentials:'omit',redirect:github?'manual':'error'};
  let response=await fetch(url,options);
  if(github && [301,302,303,307,308].includes(response.status)){
    const location=response.headers.get('location');
    await response.body?.cancel().catch(()=>{});
    validateUrl(location);
    const dst=new URL(location);
    if(dst.origin!=='https://release-assets.githubusercontent.com' || !dst.pathname.startsWith('/github-production-release-asset/'))
      throw Error('Invalid GitHub release redirect');
    response=await fetch(location,{...options,redirect:'error'});
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(Error('Resposta de atualização inválida. HTTP ' + response.status),{status:response.status});
  }
  const length = response.headers.get('content-length');
  const encoded = response.headers.get('content-encoding');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) < 1 || Number(length) > limit)) {
    await response.body.cancel().catch(() => {});
    throw Error('Tamanho da atualização inválido.');
  }
  let total = 0;
  for await (const chunk of Readable.fromWeb(response.body, { signal })) {
    total += chunk.length;
    if (total > limit) throw Error('A atualização excede o tamanho máximo.');
    if(progress)progress(total,length&&!encoded?Number(length):null);
    yield chunk;
  }
  if (!total || (length !== null && (!encoded || encoded === 'identity') && total !== Number(length))) {
    throw Error('Transferência de atualização incompleta.');
  }
}

async function storedFileMatches(file, sha256) {
  let st;
  try { st = await fs.promises.lstat(file); }
  catch (e) { if (e.code === 'ENOENT') return false; throw e; }
  if (!st.isFile() || st.size < 1 || st.size > MAX_PACKAGE) return false;
  const hash = crypto.createHash('sha256');
  let total = 0;
  for await (const chunk of fs.createReadStream(file)) {
    total += chunk.length;
    if (total > st.size) return false;
    hash.update(chunk);
  }
  return total === st.size && hash.digest('hex') === sha256;
}

async function download(m, destination, progress) {
  if (await storedFileMatches(destination, m.sha256)) return;
  const tmp = destination + '.' + crypto.randomUUID() + '.part';
  const hash = crypto.createHash('sha256');
  // Nunca publicar nem abrir um pacote parcial.
  const file = await fs.promises.open(tmp, 'wx', 0o600);
  try {
    try {
      await pipeline(receive(m.url, MAX_PACKAGE, 300000,progress), async function* (chunks) {
        for await (const chunk of chunks) { hash.update(chunk); yield chunk; }
      }, file.createWriteStream());
    } finally { await file.close(); }
    if (hash.digest('hex') !== m.sha256) throw Error('SHA-256 da atualização inválido.');
    await fs.promises.rename(tmp, destination);
  } finally { await fs.promises.rm(tmp, { force:true }); }
}

async function availableUpdate({portable}) {
  if(!config.url || !config.publicKey) return null;
  const { app } = require('electron');
  const target = process.platform + '-' + process.arch + (portable ? '-portable' : '');
  const chunks = [];
  for await (const chunk of receive(config.url, MAX_MANIFEST, 15000)) chunks.push(chunk);
  const manifest = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(Buffer.concat(chunks)));
  const m = manifest?.[target];
  if (!m || m.target !== target) throw Error('Plataforma indisponível.');
  verify(m, config.publicKey);
  const version=app.getVersion();
  if(newer(m.version,version))return m;
  if(m.version!==version||version!==require('../package.json').version)return null;
  const channel=require('./component-channel');
  const current=require('./revision.json').revision;
  const proof=[];
  try {
    const url=channel.base+'components-'+version+'.json?day='+Math.floor(Date.now()/86400000);
    for await(const part of receive(url,MAX_MANIFEST,15000))proof.push(part);
  } catch(e){
    // A new app release has no revision feed until the first compatible rebuild.
    if(!current&&e.status===404)return null;
    throw e;
  }
  return channel.verified(JSON.parse(Buffer.concat(proof).toString('utf8')),target,version,current);
}
function packageName(m){
  return 'TeleDisk-'+m.version+(m.revision?'-r'+m.revision:'')+(m.target.startsWith('win32-')?'.exe':'.zip');
}
async function cleanPackages(root,version){
  const dir=path.join(root,'updates');
  if(!config.publicKey)return;
  const st=await fs.promises.lstat(dir).catch(()=>null);
  if(!st?.isDirectory())return;
  for(const name of await fs.promises.readdir(dir)){
    if(!/^TeleDisk-\d+\.\d+\.\d+(?:-r\d+)?\.(exe|zip)\.json$/.test(name))continue;
    try{
      const meta=path.join(dir,name),file=meta.slice(0,-5);
      const stat=await fs.promises.lstat(meta);
      if(!stat.isFile()||stat.size>MAX_MANIFEST)continue;
      let m=JSON.parse(await fs.promises.readFile(meta,'utf8'));
      if(m.proof){
        m=require('./component-channel').verified(m.proof,m.target,m.version,0);
        if(m.version===version&&m.revision>require('./revision.json').revision)continue;
      }else verify(m,config.publicKey);
      if(newer(m.version,version)||path.basename(file)!==packageName(m))continue;
      if(await storedFileMatches(file,m.sha256))await fs.promises.unlink(file);
      if(!fs.existsSync(file))await fs.promises.unlink(meta);
    }catch{}
  }
}
async function run(ctx) {
  const { root,portable,engine,win,expected,progress }=ctx;
  if(!expected)throw Error('Update approval required');
  const m=await availableUpdate({portable});
  if (!m) return 'latest';
  if (expected.signature!==m.signature) throw Error('A atualização mudou. Volta a verificar.');
  if (engine.closed || win?.isDestroyed?.()) return 'cancelled';
  const dir=path.join(root,'updates');
  await fs.promises.mkdir(dir,{recursive:true,mode:0o700});
  if(!(await fs.promises.lstat(dir)).isDirectory())throw Error('Invalid update folder');
  const file=path.join(dir,packageName(m));
  let prior=-1;
  try {
    progress?.('downloading',0);
    await download(m,file,(bytes,size)=>{
      const pct=size?Math.min(99,Math.floor(100*bytes/size)):null;
      if(prior!==pct){prior=pct;progress?.('downloading',pct)}
    });
    progress?.('verifying');
    if(!await storedFileMatches(file,m.sha256))throw Error('A atualização foi alterada.');
    if(engine.closed || win?.isDestroyed?.() || ctx.stopped?.())return 'cancelled';
    const meta=file+'.json',temp=meta+'.'+crypto.randomUUID();
    try{
      await fs.promises.writeFile(temp,JSON.stringify(m),{flag:'wx',mode:0o600});
      await fs.promises.rename(temp,meta);
    }finally{await fs.promises.rm(temp,{force:true})}
    await require('./background-update').apply(file,ctx);
    return 'installing';
  }catch(e){
    if(!fs.existsSync(file))await fs.promises.rmdir(dir).catch(()=>{});
    throw e;
  }
}

async function checkUpdate(options) {
  if (!config.url || !config.publicKey) return 'unconfigured';
  const key = path.resolve(options.root);
  if (!inProgress.has(key)) {
    inProgress.set(key, run(options).finally(() => inProgress.delete(key)));
  }
  return inProgress.get(key);
}

module.exports = { checkUpdate, verify, availableUpdate, receive, cleanPackages };
