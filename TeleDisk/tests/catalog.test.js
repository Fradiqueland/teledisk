'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {IndexStore,validate,assertPath,suffixPath,validateRef}=require('../src/index-store');
const {importarConversas,mesclarIndices,nomeSeguro}=require('../src/sync');
const {Pastas}=require('../src/pastas');

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'td-catalog-'));
const stores=new Set();
function create(data){
  const i=new IndexStore(path.join(dir,stores.size+'.json'));
  stores.add(i);
  if(data)i.fromJSON(data);
  return i;
}
test.after(()=>{
  for(const i of stores)clearTimeout(i._saveTimer);
  if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('td-catalog-'))fs.rmSync(dir,{recursive:true,force:true});
});
const ref=id=>({type:'channel',id:String(id),hash:'-1234567'});
const file=(i,p,id=1,mtime=id)=>i.putFile(p,{parts:[{msgId:id,size:3}],size:3,mtime});
const snap=i=>structuredClone(i.toJSON());
const media=(id,message='',name='x.pdf')=>({msg:{id,date:1000,message},info:{size:3,name}});
const chat=id=>({title:'Teste',on:true,key:'c'+id,ref:ref(id),lastId:0});
function link(i,p='/P',id=1){
  i.mkdirp(p);
  const f={path:p,ref:ref(id),lastId:0,title:p.slice(1),at:10};
  (i.meta.pastas??={})[p.toLowerCase()]=f;
  return f;
}

test('nomes inválidos não passam pela normalização de caminhos',()=>{
  for(const p of ['','a','/..','/a/./b','/a/../b','//a','/a/','/a\\b','/AUX.txT','/NUL','/lpt¹ .png','/COM1','/nul .tmp','/a.','/x ','/a*','/a:b','/a|b','/a\x00','/a\uD800','/'+'a'.repeat(256)])
    assert.throws(()=>assertPath(p),{code:'EINVAL'},p);
  for(const p of ['/','/123/ação 🤖.pdf','/NULos','/.config'])assert.equal(assertPath(p),p);
  const p=suffixPath('/'+'🤖'.repeat(125)+'.jpg',' (cópia)');
  assert(p.length<=256);assert(p.endsWith(' (cópia).jpg'));assertPath(p);
});

test('nomes não fiáveis das mensagens nunca se tornam caminhos',()=>{
  for(const name of ['CON','AUX.txt','..','..\\..\\f','a/b','','  ...  ','\uD800','🤖'.repeat(217)+'.txt']){
    const out=nomeSeguro(name);
    assert(!/[\/\\]/.test(out));assertPath('/'+out);
    assert(out.length<=151);
  }
  assert(nomeSeguro('🤖'.repeat(217)+'.txt').endsWith('.txt'));
});

test('gravação falhada reverte árvore, estatísticas, histórico e notificações',()=>{
  const i=create();
  let events=0;i.onChange=()=>events++;
  i.commit(()=>{i.mkdir('/P');file(i,'/P/a')});
  assert.equal(events,1);
  const before=snap(i),save=i.saveNow;
  i.saveNow=()=>{throw Error('Disco cheio')};
  assert.throws(()=>i.commit(()=>{i.remove('/P');file(i,'/a')}),/Disco cheio/);
  assert.equal(i.rev,before.rev);assert.deepEqual(i.meta,before.meta);
  assert.deepEqual(i.stats(),{files:1,dirs:1,bytes:3});assert.equal(events,1);
  assert.equal(i.get('/a'),null);assert(i.get('/P/a'));
  i.saveNow=save;
  assert.throws(()=>i.commit(async()=>{}));
  assert.throws(()=>i.commit(()=>{i.mkdir('/novos');i.mkdir('/novos')}));
  assert.equal(i.get('/novos'),null);
  const old=create();old.file=i.file;assert(old.load());assert(old.get('/P/a'));
});

test('um índice corrompido não é sobrescrito nem tratado como um índice vazio',()=>{
  const i=create();assert.equal(i.load(),false);
  fs.writeFileSync(i.file,'incompleto');
  assert.throws(()=>i.load(),/preservado/);
  assert.equal(fs.readFileSync(i.file,'utf8'),'incompleto');
  const failing=create();fs.mkdirSync(failing.file);
  assert.throws(()=>failing.commit(()=>failing.mkdir('/P')));
  assert(!fs.readdirSync(dir).some(name=>name.endsWith('.tmp')));
  assert(!failing.get('/P'));
});

test('validação rejeita árvores, manifestos e metadados adulterados antes de os aplicar',()=>{
  const i=create();link(i);i.meta.sync={chats:{c7:chat(7)}};
  file(i,'/P/a');file(i,'/P/b');i.remove('/P/b');
  const valid=snap(i);validate(valid);
  assert.equal(validateRef(ref(20)).hash,'-1234567');
  for(const adjust of [
    d=>d.nodes.push({type:'dir',path:'/p'}),
    d=>d.nodes[0].parts={falso:true},
    d=>d.meta.pastas['/q']={...d.meta.pastas['/p'],path:'/q'},
    d=>d.nodes.push({type:'dir',path:'/P/a/filho'}),
    d=>d.nodes.push({type:'dir',path:'/missing/filho'}),
    d=>d.nodes.at(-1).parts[0].size++,
    d=>d.nodes.at(-1).parts[0].msgId=0,
    d=>d.nodes.at(-1).parts[0].sha256='f',
    d=>d.nodes.at(-1).parts[0].seal={salt:'1',nonce:'2'},
    d=>d.nodes.at(-1).sha256='texto',
    d=>d.meta.pastas['/p'].ref.id='-21',
    d=>d.meta.pastas['/p'].ref.hash='9223372036854775808',
    d=>d.meta.pastas['/p'].ref.type='chat',
    d=>d.meta.pastas['/p'].path='/X',
    d=>d.meta.sync.chats.c7.ref.id='9',
    d=>d.meta.sync.chats.c7.folder='/P/cópia',
    d=>d.meta.sync.chats.c7.lastId=-1,
    d=>Object.values(d.meta.history)[0].nodes.push({path:'/',type:'dir'},{path:'/fora',type:'dir'}),
    d=>Object.values(d.meta.history)[0].nodes[0].parts[0].size++,
  ]){
    const bad=structuredClone(valid);adjust(bad);
    assert.throws(()=>i.fromJSON(bad),{code:'EINVAL'});
    assert.deepEqual(i.toJSON().nodes,valid.nodes);assert.deepEqual(i.meta,valid.meta);
  }
  i.fromJSON(valid);
  valid.meta.pastas['/p'].title='fora';valid.nodes.at(-1).size=99;
  assert.equal(i.get('/p/A').size,3);assert.equal(i.meta.pastas['/p'].title,'P');
});

test('substituir uma pasta preserva toda a versão anterior sem duplicar referências',()=>{
  const i=create();
  i.mkdirp('/Um/sub');i.mkdirp('/Dois/sub');
  file(i,'/Um/sub/a',1);file(i,'/Dois/sub/b',2);
  i.copy('/Um','/Dois',true);
  const h=Object.values(i.meta.history)[0];
  assert.equal(h.kind,'version');assert.equal(h.nodes.length,3);
  assert.deepEqual([...i.usedTags()].sort(),['tdc:1','tdc:2']);
  assert.equal(i.restore(h.id),'/Dois (recuperado 1)');
  assert.equal(i.get('/Dois (recuperado 1)/sub/b').parts[0].msgId,2);
  assert.equal(i.get('/Dois/sub/a').parts[0].msgId,1);
  assert.throws(()=>i.restore(h.id));validate(i.toJSON());
});

test('recuperação preserva um novo ficheiro que ocupa a antiga pasta',()=>{
  const i=create();i.mkdirp('/P/A');file(i,'/P/A/x.txt',5);
  i.remove('/P/A/x.txt');const [id]=Object.keys(i.meta.history);
  i.remove('/P');file(i,'/P',6);
  assert.equal(i.restore(id),'/P (recuperado 1)/A/x.txt');assert.equal(i.get('/P').parts[0].msgId,6);
  validate(i.toJSON());
});

test('manifestos cifrados conservam hashes, posição e identidade das partes',()=>{
  const i=create(),parts=[1,2].map(msgId=>({msgId,size:10,sha256:'a'.repeat(64),seal:{salt:'0'.repeat(32),nonce:'1'.repeat(16)},chat:ref(1)}));
  i.putFile('/v',{size:20,parts,sha256:'b'.repeat(64)});
  assert.throws(()=>i.putFile('/v',{size:20,parts:[parts[0],parts[0]]}));
  assert.throws(()=>i.putFile('/v',{size:20,parts:[parts[0],{...parts[1],seal:null}]}));
  assert.equal(i.meta.history,undefined);i.remove('/v');i.saveNow();i.load();
  assert.deepEqual([...i.usedTags()],['c1:1','c1:2']);
  i.restore(Object.keys(i.meta.history)[0]);assert.deepEqual(i.get('/v').parts,parts);
});

test('conflitos simultâneos são determinísticos e evitam nomes já ocupados',()=>{
  const b=create();file(b,'/a.txt',1);file(b,'/a (conflito 1).txt',4);
  const left=create(snap(b)),right=create(snap(b));
  file(left,'/a.txt',2,100);file(right,'/a.txt',3,100);
  const merge=(l,r)=>mesclarIndices(snap(b),snap(l),snap(r)).json;
  const a=merge(left,right),c=merge(right,left);assert.deepEqual(a.nodes,c.nodes);
  const result=create(a);
  assert.equal(result.get('/a (conflito 1).txt').parts[0].msgId,4);
  assert.deepEqual([result.get('/a.txt'),result.get('/a (conflito 2).txt')].map(n=>n.parts[0].msgId).sort(),[2,3]);
  assert.equal(mesclarIndices(a,snap(result),a).igualAoRemoto,true);
});

test('uma edição concorrente sobrevive à eliminação ou substituição dos pais',()=>{
  const b=create();b.mkdirp('/P/sub');file(b,'/P/sub/a',1);file(b,'/P/sub/b',2);
  const left=create(snap(b)),right=create(snap(b));
  left.remove('/P');file(right,'/P/sub/b',3);
  for(const replaced of [false,true]){
    if(replaced)file(left,'/P',4);
    const result=create(mesclarIndices(snap(b),snap(left),snap(right)).json);
    assert(!result.get('/P/sub/a'));assert.equal(result.get('/P/sub/b').parts[0].msgId,3);
    assert.equal(result.get('/P').type,'dir');assert.equal(result.get('/P/sub').type,'dir');
    if(replaced)assert.equal(result.get('/P (conflito 1)').parts[0].msgId,4);
  }
});

test('fusão preserva restauros, escolhas e cursores e bloqueia misturas de contas',()=>{
  const b=create();file(b,'/x');b.remove('/x');const [id]=Object.keys(b.meta.history);
  b.meta.sync={chats:{c1:chat(1)}};
  const r=create(snap(b)),l=create(snap(b));r.restore(id);
  Object.assign(r.meta.sync.chats.c1,{lastId:100,at:9});Object.assign(l.meta.sync.chats.c1,{on:false,at:10,lastId:80});
  const merged=mesclarIndices(snap(b),snap(l),snap(r)).json;
  assert(merged.meta.history[id].restored);assert.equal(merged.meta.sync.chats.c1.lastId,100);
  assert.equal(merged.meta.sync.chats.c1.on,false);
  assert.throws(()=>mesclarIndices(null,{...snap(l),owner:'a'},{...snap(r),owner:'b'}),/contas diferentes/);
});

test('conversas homónimas e mensagens repetidas ficam separadas, incluindo após remoção',async()=>{
  const i=create(),chats={c1:chat(1),c2:chat(2)};i.meta.sync={chats};
  const tg={async *varrerMidia(){yield media(2);yield media(1);yield media(1)}};
  assert.equal(await importarConversas(tg,i,Object.values(chats)),4);
  assert.notEqual(chats.c1.folder,chats.c2.folder);
  for(const c of Object.values(chats)){
    const dir=c.folder+'/Documentos';
    assert(i.get(dir+'/x.pdf'));assert(i.get(dir+'/x (2).pdf'));assert.equal(c.lastId,2);
    i.remove(dir+'/x.pdf');
  }
  assert.equal(await importarConversas(tg,i,Object.values(chats)),0);
  assert.equal(i.stats().files,2);validate(i.toJSON());
});

test('uma importação interrompida não salta as mensagens mais antigas ao retomar',async()=>{
  const i=create(),c=chat(1);i.meta.sync={chats:{c1:c}};
  let stop=false;
  const tg={async *varrerMidia(){yield media(3);stop=true;yield media(2);yield media(1)}};
  assert.equal(await importarConversas(tg,i,[c],{cancelado:()=>stop}),1);assert.equal(c.lastId,0);
  assert.equal(await importarConversas(tg,i,[c]),2);assert.equal(c.lastId,3);
  assert.equal(i.stats().files,3);
});

test('criações concorrentes reutilizam um canal e confirmam a autorização antes do envio',async()=>{
  const i=create();i.mkdir('/P');
  let count=0,verified=0;
  const tg={async criarCanal(){count++;return ref(42)},async validarCanalPasta(){verified++}};
  const p=new Pastas({index:i,tg});
  const result=await Promise.all([p.canalPara('/P/a'),p.canalPara('/p/b')]);
  assert.equal(count,1);assert.equal(verified,2);assert.deepEqual(result,[ref(42),ref(42)]);
  assert.equal(await p.canalPara('/Telegram/f'),null);assert.equal(await p.canalPara('/raiz.txt'),null);
  tg.validarCanalPasta=async()=>{throw Error('Acesso revogado')};
  await assert.rejects(p.canalPara('/P/c'),/revogado/);
});

test('a eliminação durante a criação de um canal impede o envio e desliga a associação',async()=>{
  const i=create();i.mkdir('/P');let done;
  const p=new Pastas({index:i,tg:{criarCanal:()=>new Promise(resolve=>{done=resolve})}});
  const pending=p.canalPara('/P/ficheiro');i.remove('/P');done(ref(2));
  await assert.rejects(pending,/desligado/);assert.equal(p.entrada('/P').off,true);
});

test('falha temporária na criação de um canal mantém a fila sem bloquear outras pastas',async()=>{
  const i=create();i.mkdir('/A');i.mkdir('/B');
  let online=false;
  const p=new Pastas({index:i,tg:{async criarCanal(title){
    if(!online&&title==='A')throw Error('Sem rede');
    return ref(title==='A'?1:2);
  }}});
  p.pendentes.add('/A');p.pendentes.add('/B');await p.processarPendentes();
  assert.deepEqual([...p.pendentes],['/A']);assert(p.entrada('/B'));
  online=true;await p.processarPendentes();assert.equal(p.pendentes.size,0);assert(p.entrada('/A'));
});

test('um movimento revertido em disco não altera o título do canal no Telegram',async()=>{
  const i=create();link(i);i.saveNow();let count=0;
  const p=new Pastas({index:i,tg:{async renomearCanal(){count++}}});
  const move=()=>i.commit(()=>{i.move('/P','/Z');p.aoMover('/P','/Z',false)});
  const save=i.saveNow;i.saveNow=()=>{throw Error('Disco cheio')};assert.throws(move);
  await Promise.resolve();assert.equal(count,0);assert(p.entrada('/P'));assert(!p.entrada('/Z'));
  i.saveNow=save;move();await Promise.resolve();assert.equal(count,1);assert(p.entrada('/Z'));
});

test('importação de partes antigas aguarda o conjunto completo e mantém a ordem correta',async()=>{
  const i=create(),folder=link(i);let ready=false;
  const p=new Pastas({index:i,tg:{async *varrerCanal(ref,minId){
    if(minId<8)yield media(8,'TeleDisk 1/2');
    if(minId<7)yield media(7,'TeleDisk anotação','entrada.pdf');
    if(minId<6)yield media(6,'📁 /P/video/a.mp4 (parte 1/2)');
    if(ready&&minId<5)yield media(5,'📁 /P/video/a.mp4 (parte 2/2)');
  }}});
  assert.equal(await p.importar(),1);assert.equal(folder.lastId,0);assert(!i.get('/P/video/a.mp4'));
  assert.equal(i.get('/P/entrada.pdf').size,3);
  ready=true;assert.equal(await p.importar(),1);
  const uploaded=i.get('/P/video/a.mp4');
  assert.deepEqual(uploaded.parts.map(pt=>pt.msgId),[6,5]);
  assert.equal(uploaded.size,6);assert.equal(folder.lastId,8);
  assert.equal(await p.importar(),0);assert.equal(p.lista()[0].arquivos,2);validate(i.toJSON());
});

test('reativar pasta ligada recupera o manifesto completo sem reimportar os originais',async()=>{
  const i=create(),folder=link(i),p=new Pastas({index:i,tg:{async *varrerCanal(){yield media(1);yield media(2)}}});
  i.putFile('/P/v',{size:6,parts:[1,2].map(msgId=>({msgId,chat:folder.ref,size:3}))});
  p.antesDeApagar('/P');i.remove('/P');assert.equal(await p.importar(),0);
  p.reativar('/p');assert.equal(i.get('/P/v').parts.length,2);assert.equal(await p.importar(),0);
  assert.equal(p.lista()[0].arquivos,1);
});

test('dez ciclos de escrita, movimento, cópia, remoção, recuperação e fusão mantêm todas as referências',()=>{
  const i=create();
  for(let k=1;k<=10;k++){
    const root='/Ciclo '+k;
    i.commit(()=>{
      i.mkdirp(root+'/Sub');file(i,root+'/Sub/a',k);
      i.copy(root+'/Sub',root+'/Cópia',false);
      i.move(root+'/Sub',root+'/pasta',false);i.move(root+'/pasta',root+'/Pasta',false);
      i.remove(root+'/Cópia');i.restore(Object.keys(i.meta.history).at(-1));
    });
    const data=snap(i);validate(data);assert.equal(i.stats().files,2*k);
    assert.equal(i.usedTags().size,k);assert.equal(i.stats().bytes,6*k);
    assert(i.load());assert.equal(i.get(root+'/Pasta/a').parts[0].msgId,k);
    assert(mesclarIndices(data,snap(i),data).igualAoRemoto);
  }
});

test('abortar a gravação de metadados inválidos conserva a última revisão no disco',()=>{
  const i=create();i.commit(()=>file(i,'/original'));
  const before=fs.readFileSync(i.file);
  assert.throws(()=>i.commit(()=>{i.meta.pastas={'/x':{path:'/x',ref:{type:'self'}}};i.changed()}));
  assert.deepEqual(fs.readFileSync(i.file),before);assert.equal(i.meta.pastas,undefined);
  assert.equal(i.get('/original').size,3);
});

test('substituir uma ligação ou recriar a pasta não reutiliza o canal privado anterior',async()=>{
  const i=create();link(i,'/A',1);link(i,'/B',2);
  const p=new Pastas({index:i,tg:{async renomearCanal(){},async criarCanal(){return ref(3)}}});
  i.commit(()=>{i.move('/A','/B',true);p.aoMover('/A','/B',false)});
  assert.equal(p.entrada('/B').ref.id,'1');assert(p.porCanal(2).off);
  i.commit(()=>{p.antesDeApagar('/B');i.remove('/B');i.mkdir('/B')});
  const dest=await p.canalPara('/B/exemplo.txt');
  assert.equal(dest.id,'3');assert(p.porCanal(1).off);assert(p.porCanal(2).off);
  assert.equal(p.lista().length,3);validate(i.toJSON());
});

test('uma legenda antiga com um ficheiro no caminho é importada sem bloquear a pasta',async()=>{
  const i=create();link(i);file(i,'/P/sub',40);
  const p=new Pastas({index:i,tg:{async *varrerCanal(){
    yield media(6,'📁 /P/sub/ano/a.pdf');
    yield media(5,'📁 /P/sub/ano/b.pdf');
  }}});
  assert.equal(await p.importar(),2);
  assert.equal(i.get('/P/sub').parts[0].msgId,40);
  assert.equal(i.get('/P/sub (2)/ano/a.pdf').parts[0].msgId,6);
  assert.equal(i.get('/P/sub (2)/ano/b.pdf').parts[0].msgId,5);
  validate(i.toJSON());
});

test('trash selection is atomic, preserves versions and survives offline merges',()=>{
  const i=create();
  file(i,'/keep');file(i,'/keep',2);
  for(const name of ['/a','/b','/c']){file(i,name);i.remove(name)}
  const [v,a,b,c]=Object.keys(i.meta.history),base=snap(i);
  for(const ids of [[a,v],[a,'gone'],[b,b],[],null]){
    assert.throws(()=>i.purgeTrash(ids));
    assert.deepEqual(i.meta,base.meta);
  }
  const offline=create(base);
  offline.restore(c);
  assert.throws(()=>offline.purgeTrash([a,c]));
  assert.equal(i.purgeTrash([a,b]),2);
  for(const [left,right] of [[i,offline],[offline,i]]){
    const result=create(mesclarIndices(base,snap(left),snap(right)).json);
    assert.deepEqual(Object.keys(result.meta.history).sort(),[v,c].sort());
    assert.equal(result.get('/keep').parts[0].msgId,2);
    assert.ok(result.get('/c'));
    assert.throws(()=>result.restore(a));
    assert.throws(()=>validate({...base,meta:{purgedTrash:['__proto__']}}));
  }
});
