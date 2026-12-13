const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {IndexStore,validate}=require('../src/index-store'),{Engine,normalizaTelefone}=require('../src/engine'),{mesclarIndices}=require('../src/sync'),{DriveServer}=require('../src/webdav'),{TelegramStorage,INDEX_FILE_NAME}=require('../src/telegram'),{Readable}=require('stream'),T=require('../src/transfers'),{Pastas}=require('../src/pastas');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'td-tests-'));
function build(){const dir=fs.mkdtempSync(path.join(root,'run-'));const index=new IndexStore(path.join(dir,'index.json'));const data=[];
 const tg={peer:{},owner:'1_2',uploadFile:async(file,name,caption,cb,ref,gate)=>{await gate(1);data.push(Buffer.from(file));cb(1);return {msgId:data.length}},async *readRange(part,a,b){yield data[part.msgId-1].subarray(a,b+1)}};
 const dav=new DriveServer({index,storage:tg,tmpDir:dir,token:'test'});return {index,tg,dir,dav,data}}
function file(i,p='/a',id=1){i.putFile(p,{size:3,parts:[{msgId:id,size:3}],mtime:id});}
test('indicativo português e internacional',()=>{assert.equal(normalizaTelefone('912 345 678'),'+351912345678');assert.equal(normalizaTelefone('0034678123456'),'+34678123456');assert.throws(()=>normalizaTelefone('123'))});
test('cópia e movimento inválidos preservam a árvore',()=>{const {index:i}=build();i.mkdir('/P');file(i,'/P/a');file(i,'/P/b');for(const [method,dest]of [['move','/P'],['copy','/P/A'],['copy','/P'],['move','/P/a/b']]){assert.throws(()=>i[method]('/P/a',dest,true));assert.equal(i.stats().files,2)}i.copy('/P','/Q',false);i.move('/Q','/q',true);assert.equal(i.stats().files,4)});
test('reciclagem da pasta com todas as partes',()=>{const {index:i}=build();i.mkdir('/Video');i.putFile('/Video/a',{size:3000,parts:[{msgId:1,size:1900},{msgId:2,size:1100}]});i.remove('/Video');i.saveNow();i.load();i.restore(Object.keys(i.meta.history)[0]);assert.equal(i.get('/Video/a').parts.length,2)});
test('versão anterior sem substituir a nova',()=>{const {index:i}=build();file(i);file(i,'/a',9);const p=i.restore(Object.keys(i.meta.history)[0]);assert.equal(i.get(p).parts[0].msgId,1);assert.equal(i.get('/a').parts[0].msgId,9)});
test('valida índice antes de substituir',()=>{const {index:i}=build();file(i);for(const bad of [{},{...i.toJSON(),nodes:[{type:'file',path:'/a',size:2,parts:[]}]},{...i.toJSON(),nodes:[{type:'dir',path:'/../x'}]}])assert.throws(()=>i.fromJSON(bad));assert(i.get('/a'))});
test('edições em dois computadores produzem duas versões',()=>{const ver=id=>{const {index:i}=build();file(i,'/a',id);return i.toJSON()};const {json}=mesclarIndices(ver(1),ver(2),ver(3));validate(json);assert.deepEqual(json.nodes.map(n=>n.parts[0].msgId).sort(),[2,3])});
test('documento pessoal com nome interno não é um índice',async()=>{const storage={owner:'1_2',client:{getMessages:async()=>[{message:'normal',media:{document:{attributes:[{fileName:INDEX_FILE_NAME}]}}}]}};assert.equal(await TelegramStorage.prototype.findLatestIndex.call(storage,null),null)});
test('isolamento de perfis e caches',async()=>{const {dir}=build();const e=new Engine({dataDir:dir,rclonePath:'x',config:{owner:'20'}});e.tg={me:async()=>({id:'21'}),sessionString:()=>''};await assert.rejects(e._afterLogin(),/perfil/);assert.equal(e.config.owner,'20');const {Previas}=require('../src/previas');const a=new Previas(path.join(dir,'20','cache')),b=new Previas(path.join(dir,'21','cache'));await a.gravar('tdc:1',0,Buffer.from('A'));assert.equal(await b.ler('tdc:1',0),null)});
test('WebDAV local autenticado, leitura parcial e eliminação sem pedido remoto',async t=>{
 const {dav,index,tg}=build();let count=0;tg.deleteMessages=async()=>count++;
 await dav.listen();t.after(()=>dav.close());const url='http://127.0.0.1:'+dav.port;
 const headers={authorization:'Bearer test'};
 assert.equal((await fetch(url)).status,401);
 assert.equal((await fetch(url+'/a',{method:'PUT',headers,body:'0123456789'})).status,201);
 assert.equal(await (await fetch(url+'/a',{headers:{...headers,range:'bytes=3-5'}})).text(),'345');
 assert.equal((await fetch(url+'/a',{method:'DELETE',headers})).status,204);
 index.putFile('/original',{size:1,parts:[{msgId:9,size:1,chat:{type:'channel',id:'55'},dono:true}]});
 assert.equal((await fetch(url+'/original',{method:'DELETE',headers})).status,204);assert.equal(count,0);
 dav.nativePath='temporary';assert.equal((await fetch(url+'/')).status,403);assert.equal((await fetch(url+'/temporary/',{method:'PROPFIND'})).status,207);
});
test('cifragem, leitura entre blocos, chave errada e adulteração',async()=>{
 const {dav,index,data,tg}=build();dav.password='test-only-key';dav.encrypt=true;
 const buf=crypto.randomBytes(T.BLOCK+54);await dav.ingest(Readable.from([buf]),'/dados',buf.length);
 const part=index.get('/dados').parts[0];assert(!data[0].equals(buf));const read=async pw=>{const list=[];for await(const b of T.read(tg,part,T.BLOCK-10,buf.length-1,pw))list.push(b);return Buffer.concat(list)};
 assert.deepEqual(await read(dav.password),buf.subarray(T.BLOCK-10));await assert.rejects(read('wrong-secret'));data[0][3]^=1;await assert.rejects(read(dav.password))
});
test('limite de partes menos um, exato, mais um e múltiplas partes',async()=>{
 const {dir}=build();
 for(const n of [T.BLOCK-1,T.BLOCK,T.BLOCK+1,3*T.BLOCK+1]){
  const input=crypto.randomBytes(n);let chunks=[];for(let i=0;i<n;i+=65536)chunks.push(input.subarray(i,i+65536));
  const files=[];await T.pump(Readable.from(chunks),T.BLOCK,null,new T.Control(),{total:n},b=>files.push(b));
  assert.equal(files.length,Math.ceil(n/T.BLOCK));assert.deepEqual(Buffer.concat(files),input)
 }
});
test('pausa, retoma, limite e cancelamento',async()=>{const ctl=new T.Control({up:1});const item={};ctl.action(item,'pause');let done=false;const start=Date.now();const p=ctl.wait(item,T.BLOCK/8).then(()=>done=true);await new Promise(r=>setTimeout(r,155));assert(!done);ctl.action(item,'resume');await p;assert(Date.now()-start>=125);ctl.action(item,'cancel');await assert.rejects(ctl.wait(item),/cancelada/)});
test('cópia concorrente guarda a revisão que chegou durante o envio',async()=>{
 const {dir}=build(),e=new Engine({dataDir:dir,rclonePath:'x',config:{}});let rev=[];
 e.tg={peer:{},owner:'1_2',findLatestIndex:async()=>null,backupIndex:async j=>{rev.push(j.rev);if(rev.length===1)file(e.index,'/late');return rev.length}};
 file(e.index);await e.backupNow();assert.deepEqual(rev,[1,2]);assert.equal(e.dirty,false);assert.equal(e._backupTimer,null)
});
test('cópia local unidirecional sem propagação de eliminação',async()=>{
 const {dir,dav,index}=build();const src=fs.mkdtempSync(path.join(root,'in-'));fs.writeFileSync(path.join(src,'doc.txt'),'teste');
 const job=()=>require('../src/locals').syncLocal({server:dav,index,dataDir:dir,mounter:{}},{path:src,name:'Pasta',active:true});await job();await job();fs.unlinkSync(path.join(src,'doc.txt'));await job();assert.equal(index.stats().files,1);assert.equal(index.meta.history,undefined)
});
test('assinatura de atualização rejeita manifesto alterado',()=>{
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519'),{verify}=require('../src/updates');const m={version:'1.1.0',url:'https://example.org/update',sha256:'a'.repeat(64),target:'win32-x64'};
 m.signature=crypto.sign(null,Buffer.from(Object.values(m).join('\n')),privateKey).toString('base64');verify(m,publicKey);assert.throws(()=>verify({...m,version:'2.0.0'},publicKey))
});
test('estatísticas para 10 mil ficheiros em 50 pastas',()=>{
 const {index}=build(),p=new Pastas({index});for(let i=0;i<50;i++){p.mapa()['/p'+i]={path:'/p'+i};for(let n=0;n<200;n++)index.nodes.set('/p'+i+'/'+n,{path:'/p'+i+'/'+n,type:'file',size:1})}
 const ms=performance.now();const list=p.lista();console.log('Tempo lista:',performance.now()-ms);assert.equal(list.length,50);assert(list.every(x=>x.arquivos===200))
});
test('aguarda a fila e recusa desmontagem com erros',async()=>{
 const {Mounter}=require('../src/mount');let killed=false;const m=new Mounter({log:()=>{}});m.proc={kill:()=>killed=true,exitCode:0};m.mode='rclone';m.rc=async()=>({diskCache:{erroredFiles:1}});await assert.rejects(m.unmount());assert(!killed);m.rc=async()=>({diskCache:{uploadsInProgress:0,uploadsQueued:0,erroredFiles:0}});await m.unmount();assert(killed)
});
test('falha de escrita não substitui a versão existente',async()=>{const {dav,index,dir}=build();file(index);dav.storage.uploadFile=async()=>{throw Error('offline')};await assert.rejects(dav.ingest(Readable.from([Buffer.from('xxx')]),'/a',3));assert.equal(index.get('/a').size,3);assert.equal(dav.active.size,0)});
test.after(async()=>{await new Promise(r=>setTimeout(r,450));if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('td-tests-'))fs.rmSync(root,{recursive:true,force:true})});