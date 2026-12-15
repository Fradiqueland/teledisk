'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { checkUpdate, verify } = require('../src/updates');
const config = require('../updates.json');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const archive = Buffer.from('pacote de teste local');
const manifestUrl = 'https://example.invalid/manifest';
const packageUrl = 'https://example.invalid/package';
function signed(overrides = {}) {
  const m = { version:'1.10.0', url:packageUrl, sha256:sha(archive), target:'win32-x64', ...overrides };
  m.signature = crypto.sign(null, Buffer.from([m.version, m.url, m.sha256, m.target].join('\n')), privateKey).toString('base64');
  return m;
}
function environment(t, { portable = true, platform = process.platform } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-updates-'));
  const saved = { ...config };
  const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => {
    Object.defineProperty(process, 'platform', platformDescriptor);
    Object.assign(config, saved);
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.match(path.basename(root), /^td-updates-[a-z0-9]+$/i);
    fs.rmSync(root, { recursive:true, force:true });
  });
  Object.defineProperty(process, 'platform', { ...platformDescriptor, value:platform });
  const actions = [];
  const target = platform + '-' + process.arch + (portable ? '-portable' : '');
  config.url = manifestUrl;
  config.publicKey = publicKey.export({ type:'spki', format:'pem' });
  const fake = {
    app:{ getVersion:() => '1.9.1' },
    dialog:{ showMessageBox:async () => { actions.push('confirmar'); return { response:0 }; } },
    shell:{
      showItemInFolder:p => actions.push(['revelar', p]),
      openPath:async p => { actions.push(['abrir', p]); return ''; },
    },
  };
  const Module = require('node:module'), load = Module._load;
  t.mock.method(Module, '_load', function (name, ...args) {
    return name === 'electron' ? fake : load.call(this, name, ...args);
  });
  const options = {
    root, portable, lang:'pt', win:{}, quit:async () => { actions.push('sair'); },
    finish:()=>actions.push('finish'),
    prepare:async file=>{actions.push(['prepared',file]);return {commit:async()=>actions.push('commit'),abort:async()=>actions.push('abort')}},
    engine:{ shutdown:async () => { actions.push('encerrar'); } },
  };
  const calls = [];
  const state = { options, actions, fake, target, root, calls, m:signed({ target }), body:() => new Response(archive) };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    calls.push(url);
    if (url === manifestUrl) return state.manifest ? state.manifest() : Response.json({ [target]:state.m });
    assert.equal(url, packageUrl);
    return state.body();
  });
  options.expected=state.m;
  return state;
}

test('atualização sem origem ou chave não acede à rede nem precisa de Electron', async t => {
  const saved = { ...config };
  t.after(() => Object.assign(config, saved));
  t.mock.method(globalThis, 'fetch', () => assert.fail('pedido inesperado'));
  config.url = ''; config.publicKey = '';
  assert.equal(await checkUpdate({}), 'unconfigured');
  config.url = manifestUrl;
  assert.equal(await checkUpdate({}), 'unconfigured');
});
test('só aceita assinatura Ed25519 canónica, URL HTTPS e versão numérica válidas', () => {
  const m = signed();
  verify(m, publicKey);
  const ec = crypto.generateKeyPairSync('ec', { namedCurve:'prime256v1' }).publicKey;
  for (const k of [ec, privateKey, '', null]) assert.throws(() => verify(m, k));
  for (const prop of ['version','url','sha256','target','signature']) assert.throws(() => verify({ ...m, [prop]:m[prop]+'x' }, publicKey));
  for (const url of ['http://example.invalid/', 'https://user:pw@example.invalid/', 'https://example.invalid/#x',
    'https://example.invalid/\nsecond', 'https:///wrong', 'file:///tmp/test']) {
    assert.throws(() => verify(signed({ url }), publicKey));
  }
  for (const version of ['v2.0.0', '1.01.1', '1.1', '1.0.0-beta', '9999999999.0.0']) {
    assert.throws(() => verify(signed({ version }), publicKey));
  }
  assert.throws(() => verify({ ...m, signature:m.signature.replace(/==$/, '__') }, publicKey));
  assert.throws(() => verify(signed({ target:'win32-x64\nother' }), publicKey));
});
test('versões mais antigas e iguais não transferem pacotes e o alvo é conferido', async t => {
  const env = environment(t);
  for (const version of ['1.8.100', '1.9.1']) {
    env.m = signed({ target:env.target, version });
    assert.equal(await checkUpdate(env.options), 'latest');
  }
  env.m = signed({ target:'darwin-arm64' });
  await assert.rejects(checkUpdate(env.options), /Plataforma/);
  env.m = { ...signed({ target:env.target }), version:'1.11.1' };
  await assert.rejects(checkUpdate(env.options), /Assinatura/);
  assert.ok(env.calls.every(url => url === manifestUrl));
  assert.deepEqual(env.actions, []);
});

for (const [platform, portable] of [['darwin', false], ['linux', false], ['win32', true], ['win32',false]]) {
  test('signed upgrade, one click with no browser or second prompt '+platform+' '+portable, async t => {
    const env=environment(t,{platform,portable});
    const file=path.join(env.root,'updates','TeleDisk-1.10.0'+(platform==='win32'?'.exe':'.zip'));
    const events=[];
    env.options.progress=(label,n)=>events.push(label);
    const result=await Promise.all([checkUpdate(env.options),checkUpdate(env.options)]);
    assert.deepEqual(result,['installing','installing']);
    assert.deepEqual(env.calls,[manifestUrl,packageUrl]);
    assert.deepEqual(env.actions,[['prepared',file],'encerrar','commit','finish']);
    assert.deepEqual([...new Set(events)],['downloading','verifying','preparing','installing']);
    assert.deepEqual(fs.readFileSync(file),archive);
    await require('../src/updates').cleanPackages(env.root,'1.10.0');
    assert.equal(fs.existsSync(file),false);
  });
}
test('unsigned approval missing and tampered package fail closed',async t=>{
  const env=environment(t);
  await assert.rejects(checkUpdate({...env.options,expected:null}),/approval/);
  assert.equal(env.calls.length,0);
  env.body=()=>new Response('modified');
  await assert.rejects(checkUpdate(env.options),/SHA-256/);assert.deepEqual(env.actions,[]);
});
test('wait for upload, sync and mount, then finish once',async t=>{
 const env=environment(t),e=env.options.engine;
 e.server={active:new Set([1])};e._sync=true;e._mounting=true;
 const log=[];env.options.progress=(x)=>log.push(x);
 env.options.sleep=async()=>{if(e.server.active.size)e.server.active.clear();else if(e._sync)e._sync=false;else e._mounting=false};
 await checkUpdate(env.options);
 assert.equal(log.filter(v=>v==='waiting').length,3);
 assert.deepEqual(env.actions.slice(1),['encerrar','commit','finish']);
});
test('shutdown failure cancels staging and never exits',async t=>{
 const env=environment(t);env.options.engine.shutdown=async()=>{throw Error('backup')};
 await assert.rejects(checkUpdate(env.options),/backup/);
 assert.equal(env.actions.at(-1),'abort');assert.ok(!env.actions.includes('commit'));
});
test('cancellation while waiting preserves the active account',async t=>{
 const env=environment(t);env.options.engine._localRun=true;
 let stop=false;env.options.stopped=()=>stop;env.options.sleep=async()=>{stop=true};
 await assert.rejects(checkUpdate(env.options),/cancelled/);
 assert.equal(env.actions.at(-1),'abort');assert.ok(!env.actions.includes('encerrar'));
});
test('o manifesto recusa redirecionamentos, tamanho excessivo, resposta vazia e JSON truncado', async t => {
  const env = environment(t);
  for (const response of [
    () => new Response('trap', { status:302 }),
    () => new Response('{}', { headers:{ 'content-length':'1000000' } }),
    () => new Response(Buffer.alloc(256*1024+1)),
    () => new Response(''),
    () => new Response('{'),
  ]) {
    env.manifest = response;
    await assert.rejects(checkUpdate(env.options));
  }
  assert.deepEqual(fs.readdirSync(env.root), []);
});
test('transferências truncadas, interrompidas, excessivas ou adulteradas não deixam resíduos', async t => {
  const env = environment(t);
  for (const body of [
    () => new Response('outro'),
    () => new Response(archive, { headers:{ 'content-length':'1099511627776' } }),
    () => new Response(archive, { headers:{ 'content-length':'50' } }),
    () => new Response('', { status:500 }),
    () => new Response(new ReadableStream({ start(c) { c.enqueue(archive); c.error(Error('interrompido')); } })),
  ]) {
    env.body = body;
    await assert.rejects(checkUpdate(env.options));
    assert.deepEqual(fs.readdirSync(env.root), []);
  }
  assert.deepEqual(env.actions, []);
});
test('limites de tempo abrangem o corpo da resposta e limpam o ficheiro parcial', { timeout:3000 }, async t => {
  const env = environment(t);
  const timeouts = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    timeouts.push(ms);
    const ctrl = new AbortController();
    if (ms === 300000) setImmediate(() => ctrl.abort());
    return ctrl.signal;
  });
  env.body = () => new Response(new ReadableStream({ start(c) { c.enqueue(archive); } }));
  await assert.rejects(checkUpdate(env.options), /abort/i);
  assert.deepEqual(timeouts, [15000, 300000]);
  assert.deepEqual(fs.readdirSync(env.root), []);
});
test('a transferência não precisa de carregar o pacote completo na memória', async t => {
  const env = environment(t);
  const part = crypto.randomBytes(4096), digest = crypto.createHash('sha256');
  let remaining = 300;
  for (let n = 0; n < remaining; n++) digest.update(part);
  env.m = signed({ target:env.target, sha256:digest.digest('hex') });
  env.options.expected=env.m;
  env.body = () => {
    const response = new Response(new ReadableStream({
      pull(c) { if (remaining-- > 0) c.enqueue(part); else c.close(); },
    }));
    response.arrayBuffer = () => assert.fail('pacote lido de uma vez');
    return response;
  };
  await checkUpdate(env.options);
  const file = env.actions[0][1];
  assert.equal(fs.statSync(file).size, part.length*300);
});
test('a change of signed package after the prompt requires a new approval',async t=>{
  const env=environment(t);
  const expected=await require('../src/updates').availableUpdate(env.options);
  assert.deepEqual(env.calls,[manifestUrl]);
  env.m=signed({target:env.target,version:'1.11.0'});
  await assert.rejects(checkUpdate({...env.options,expected}),/mudou/);
  assert.deepEqual(env.calls,[manifestUrl,manifestUrl]);
  assert.deepEqual(env.actions,[]);
});

test('Unix inventory reads a regular app.asar, rejects tampering and extra personal files',async t=>{
 const env=environment(t,{platform:'linux',portable:false});
 const {tree}=require('../src/background-update');
 const exe=path.join(env.root,'TeleDisk'),res=path.join(env.root,'resources');
 fs.mkdirSync(res);
 const asar=path.join(res,'app.asar');
 fs.writeFileSync(exe,'exe');fs.writeFileSync(asar,'content');
 fs.writeFileSync(path.join(res,'td-files.json'),JSON.stringify({TeleDisk:sha('exe'),'resources/app.asar':sha('content')}));
 await tree(env.root,false);
 fs.writeFileSync(asar,'modified');await assert.rejects(tree(env.root,false),/verification/);
 fs.writeFileSync(asar,'content');fs.writeFileSync(path.join(env.root,'personal'),'save');
 await assert.rejects(tree(env.root,false),/Unknown/);
 assert.equal(fs.readFileSync(path.join(env.root,'personal'),'utf8'),'save');
});

test('GitHub release assets use one HTTPS redirect to the release CDN only',async t=>{
  const {receive}=require('../src/updates');
  const url='https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/updates.json';
  const cdn='https://release-assets.githubusercontent.com/github-production-release-asset/42/x?sig=test';
  let location=cdn,calls=0;
  t.mock.method(globalThis,'fetch',async (u,opts)=>{
    calls++;
    assert.equal(opts.credentials,'omit');
    if(u===url){
      assert.equal(opts.redirect,'manual');
      return new Response(null,{status:302,headers:{location}});
    }
    assert.equal(u,cdn);
    assert.equal(opts.redirect,'error');
    return Response.json({ok:true});
  });
  const consume=async()=>{for await(const chunk of receive(url,2048,2000))assert.ok(chunk.length)};
  await consume();assert.equal(calls,2);
  for(location of ['http://release-assets.githubusercontent.com/a',cdn.replace('.com/','.com.evil.test/'),cdn.replace('github-production','other'),'https://example.org/a']){
    await assert.rejects(consume);
  }
  assert.equal(calls,6);
});
test('signed component list is bound to the specific release and platform',()=>{
  const m=signed();
  m.components={teleproto:'1.237.0','nested/node_modules/lib':'2.0.0'};
  m.componentsSignature=crypto.sign(null,Buffer.from(JSON.stringify([m.signature,m.components])),privateKey).toString('base64');
  verify(m,publicKey);
  m.components.teleproto='1.238.0';
  assert.throws(()=>verify(m,publicKey),/inventory/);
});
