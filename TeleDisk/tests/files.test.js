'use strict';
const test=require('node:test'),eq=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {sample}=require('./fixture.cjs'),{upload,download,mutate,list,handleFiles}=require('../src/files');
const {syncLocal,checkSource}=require('../src/locals');
const create=async t=>{const f=await sample();t.after(f.dispose);return f};
test('gestor sem controlador, montagem, porta local ou executável externo',async t=>{
 const {e,local,backups}=await create(t);eq.equal(e.status,'conectado');eq(!e.server.port);eq(!e.mounter.proc);
 const src=path.join(local,'Ação #1.txt'),dest=path.join(local,'cópia.txt');fs.writeFileSync(src,'ação • teste');
 const dialog={showOpenDialog:async()=>({filePaths:[src,src]}),showSaveDialog:async()=>({filePath:dest})};
 const run=x=>handleFiles(e,{path:'/',...x},dialog,{},()=>true);
 eq.equal(await run({op:'upload'}),2);eq.deepEqual((await run({op:'list'})).items.map(f=>f.name).sort(),['Ação #1 (2).txt','Ação #1.txt']);
 const {sha256,verified}=await run({op:'verify',path:'/Ação #1.txt'});eq(verified);eq.equal(await run({op:'download',path:'/Ação #1.txt'}),sha256);eq.deepEqual(fs.readFileSync(src),fs.readFileSync(dest));
 await e.shutdown();eq.equal(backups.at(-1).nodes.filter(n=>n.type==='file').length,2);eq(!e.server);
});
test('mesmo nome, tamanho e data com conteúdo alterado e remoção local',async t=>{
 const {e,local}=await create(t),src=path.join(local,'d.txt'),entry={path:local,name:'Mesa',active:true};
 const job=async data=>{fs.writeFileSync(src,data);fs.utimesSync(src,100000,100000);await syncLocal(e,entry)};
 await job('111');await job('111');eq(!e.index.meta.history);await job('222');eq.equal(Object.keys(e.index.meta.history).length,1);
 fs.unlinkSync(src);await syncLocal(e,entry);eq.equal(e.index.stats().files,1)
});
test('escolha cancelada ou sessão alterada não importa ficheiros',async t=>{
 const {e}=await create(t);
 for(const canceled of [true,false]){
  const d={showOpenDialog:async()=>({canceled,filePaths:['inexistente']})};
  eq.equal(await handleFiles(e,{op:'upload',path:'/'},d,{},()=>canceled),undefined);
 }
 eq.equal(e.index.stats().files,0);
});
test('paginação, pesquisa, acentos e metadados privados',async t=>{
 const {e}=await create(t);e.index.commit(()=>{for(let i=1;i<=217;i++)e.index.mkdir('/Fotografia '+i)});
 const all=list(e.index,'/','foto',100);eq.equal(all.total,217);eq.equal(all.items[0].name,'Fotografia 101');
 eq.equal(list(e.index,'/','',10000).items.length,17);eq.equal(list(e.index,'/','Photograph').total,0);
 eq(!Object.hasOwn(all.items[0],'parts'));eq.throws(()=>list(e.index,'/../'));
});
test('destino intacto e sem restos se dados cifrados forem adulterados',async t=>{
 const {e,local,blocks}=await create(t),src=path.join(local,'segredo.txt'),dst=path.join(local,'destino');
 e.server.encrypt=true;fs.writeFileSync(src,'privado');fs.writeFileSync(dst,'original');
 await eq.rejects(upload(e,'/',src));e.server.password='frase secreta';const p=await upload(e,'/',src);eq(list(e.index,'/').items[0].sealed);
 blocks[0][0]^=1;await eq.rejects(download(e,p,dst));await eq.rejects(e.server.verify(p));
 eq.equal(fs.readFileSync(dst,'utf8'),'original');eq.equal(fs.readdirSync(local).length,2);eq.equal(e.server.active.size,0)
});
test('criar, copiar, mover, mudar nome, reciclar e repor com controlo de revisão',async t=>{
 const {e}=await create(t),run=(op,p,params)=>mutate(e,{op,path:p,rev:e.index.rev,...params});
 run('mkdir','/',{name:'A'});run('mkdir','/',{name:'B'});run('mkdir','/A',{name:'C'});
 eq.throws(()=>run('trash','/A',{rev:0}));eq.throws(()=>run('rename','/A',{name:'../x'}));eq.throws(()=>run('trash','/'));
 run('copy','/A/C',{to:'/B'});run('rename','/B/C',{name:'X'});run('move','/B/X',{to:'/A'});
 run('trash','/A');eq(!e.index.get('/A'));e.index.commit(()=>e.index.restore(Object.keys(e.index.meta.history)[0]));eq(e.index.get('/A/X'));eq(e.index.get('/A/C'));
});
test('origem privada, unidade e respetivas pastas superiores são recusadas',async t=>{
 const {e,root,local}=await create(t);await eq.rejects(checkSource(e,e.rootDir));await eq.rejects(checkSource(e,root));
 e.mounter.letter='T';e.mounter.location=local;await eq.rejects(checkSource(e,local));
});
test('escrita de ficheiros privados e recolha do perfil são bloqueadas',async t=>{
 const {e,local}=await create(t);const p=path.join(local,'a');fs.writeFileSync(p,'ok');
 await eq.rejects(upload(e,'/',path.join(e.dataDir,'indice.json')));
 await upload(e,'/',p);await eq.rejects(download(e,'/a',path.join(e.dataDir,'indice.json')));
});
test('falha de cópia ao encerrar é visível, a sessão permanece ativa e pode repetir',async t=>{
 const {e}=await create(t);e.index.mkdir('/Importante');const fn=e.tg.backupIndex;e.tg.backupIndex=async()=>{throw Error('sem rede')};
 await eq.rejects(e.shutdown(),/sem rede/);eq(e.server&&!e.server.closing);eq(e.state().backupError,'sem rede');eq(e.dirty);
 e.tg.backupIndex=fn;await e.backupNow();eq(!e.dirty);eq(!e.state().backupError);await e.shutdown();eq(e.closed)
});
test('falha na revogação Telegram sinalizada ao sair, sessão local removida',async t=>{
 const {e}=await create(t);eq.equal(await e.logout(),false);eq.equal(e.config.session,'')
});
test('conversas com referência errada não alteram o catálogo',async t=>{
 const {e}=await create(t);const chat={ref:{type:'user',id:'3'},key:'u3',title:'Ana',on:true};
 eq.throws(()=>e.salvarSync({conversas:[chat,{...chat,key:'__proto__'}]}));eq(!e.index.meta.sync);e.salvarSync({conversas:[chat]});eq.equal(e.state().sync.marcadas,1)
});
test('cancelar autenticação invalida uma resposta atrasada sem afetar novo perfil',async t=>{
 const {e}=await create(t);e.user=null;e.status='aguardando-codigo';let done;
 e.tg.signIn=()=>new Promise(r=>done=r);const waiting=e.signIn('12345');e.cancelQr();done({needPassword:true});await waiting;eq.equal(e.status,'desconectado');eq.equal(e.tg,null);
});
test('saída com índice pendente exige gravação local e assinala repetição',async t=>{
 const {e}=await create(t);e.index.mkdir('/Pendente');e.tg.backupIndex=async()=>{throw Error('offline')};
 await eq.rejects(e.shutdown(),err=>err.pendingRemote);await e.shutdown({allowLocal:true});eq(e.config.pendingBackup);eq(e.closed);
 eq(JSON.parse(fs.readFileSync(e.index.file)).nodes.some(n=>n.path==='/Pendente'));
});
test('reconexão interrompida quando o canal perdeu privacidade',async t=>{
 const {e}=await create(t);e._pararTimers();e._parando=false;e.user=null;
 e._newClient=()=>{e.tg={connect:async()=>{},sessaoValida:async()=>true,sessionString:()=>'*',me:async()=>({id:'42'}),ensureChannel:async()=>{throw Object.assign(Error('canal privado'),{code:'ECHANNEL'})}}};
 eq.equal(await e.resume(),false);eq.equal(e.status,'desconectado');eq.match(e.state().authError,/privado/);
});
test('mudança de perfil ou saída impedida em plena operação do gestor',async t=>{
 const {e}=await create(t);e._operations=1;await eq.rejects(e.shutdown());eq(!e.closed);e._operations=0;
 e._mounting=true;await eq.rejects(e.unmount());await eq.rejects(e.shutdown());e._mounting=false;
 if(process.platform==='win32'){for(const l of ['C',['T'],'A',0])await eq.rejects(e.mount(l));eq(!e.server.port)}
});

test('uma mudança só da data não envia dados e uma edição remota não é substituída',async t=>{
 const {e,local,blocks}=await create(t),src=path.join(local,'doc.txt'),entry={path:local,name:'Docs',active:true};
 fs.writeFileSync(src,'abc');await syncLocal(e,entry);
 fs.utimesSync(src,1000,1000);await syncLocal(e,entry);eq.equal(blocks.length,1);
 const p='/Computador/Docs/doc.txt';
 await e.server.ingest(require('node:stream').Readable.from(['xyz']),p,3);
 const remote=e.index.get(p);
 await eq.rejects(syncLocal(e,entry),/remota mudou/);
 eq.equal(blocks.length,2);eq.equal(e.index.get(p),remote);
 fs.writeFileSync(src,'xyz');await syncLocal(e,entry);eq.equal(blocks.length,2)
});
test('a descarga não substitui ficheiros novos ou uma origem que mudou',async t=>{
 const {e,local}=await create(t),src=path.join(local,'a'),dest=path.join(local,'dest');
 fs.writeFileSync(src,'original');await upload(e,'/',src);
 const send=e.server.exportTo.bind(e.server);
 e.server.exportTo=async(...args)=>{const h=await send(...args);fs.writeFileSync(dest,'novo');return h};
 await eq.rejects(download(e,'/a',dest),/destino mudou/);
 e.server.exportTo=async(...args)=>{const h=await send(...args);e.index.remove('/a');return h};
 await eq.rejects(download(e,'/a',dest),/origem mudou/);
 eq.equal(fs.readFileSync(dest,'utf8'),'novo');eq.deepEqual(fs.readdirSync(local).sort(),['a','dest'])
});
