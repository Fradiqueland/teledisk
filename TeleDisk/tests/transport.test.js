'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { Readable, Writable, PassThrough } = require('node:stream');
const { setTimeout: wait } = require('node:timers/promises');
const { DriveServer } = require('../src/webdav');
const { IndexStore } = require('../src/index-store');
const T = require('../src/transfers');

const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const source = data => Readable.from([Buffer.from(data)]);
const consume = async it => {const list=[];for await (const d of it) list.push(d);return Buffer.concat(list)};
function fixture(t) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'td-transport-'));
  const index=new IndexStore(path.join(tmp,'index.json'));
  const data=[],reads=[];
  const storage={
    async uploadFile(file,name,caption,progress,ref,gate) {
      const bytes=Buffer.from(file);
      await gate(bytes.length);
      progress(1);
      return {msgId:data.push(bytes),size:bytes.length};
    },
    async *readRange(part,start,end,opts) {
      reads.push({part,start,end,opts});
      yield data[part.msgId-1].subarray(start,end+1);
    },
  };
  const dav=new DriveServer({storage,index,tmpDir:tmp,token:'test'});
  async function request(method,url,body='',headers={}) {
    if (!dav.port) await dav.listen();
    return new Promise((resolve,reject)=>{
      const req=http.request({host:'127.0.0.1',port:dav.port,path:url,method,
        headers:{authorization:'Bearer test','content-length':Buffer.byteLength(body),...headers}},
      async res=>{
        try {resolve({status:res.statusCode,headers:res.headers,body:(await consume(res)).toString()})}
        catch (err) {reject(err)}
      });
      req.on('error',reject);
      req.setTimeout(6000,()=>req.destroy(Error('Timeout')));
      req.end(body);
    });
  }
  const parts=()=>fs.readdirSync(tmp).filter(p=>p.endsWith('.part'));
  t.after(async()=>{
    for (const item of dav.active.values()) if (!item.cancelled) dav.control.action(item,'cancel');
    await dav.close();
    clearTimeout(index._saveTimer);
    if (path.dirname(tmp)===os.tmpdir() && path.basename(tmp).startsWith('td-transport-')) {
      fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});
    }
  });
  return {tmp,index,data,storage,dav,reads,request,parts};
}

test('WebDAV valida caminhos antes de os normalizar e rejeita destinos externos',async t=>{
  const {request,index}=fixture(t);
  assert.equal((await request('PUT','/a','old')).status,201);
  for (const p of ['/x/%2e%2E/a','/x/../a','/x%2fa','/x%5ca','/a%00','/x//a','/x%20','/NUL.txt','/%ff','/x:stream']) {
    assert.equal((await request('PUT',p,'new')).status,400,p);
  }
  const move=destination=>request('MOVE','/a','',{destination});
  assert.equal((await move('http://example.invalid/a')).status,403);
  assert.equal((await move('/b/../c')).status,400);
  assert.equal((await move('/missing/c')).status,409);
  assert.equal((await request('DELETE','/')).status,403);
  assert.equal(index.get('/a').sha256,sha('old'));
  assert.equal(index.stats().files,1);
});

test('WebDAV protege o caminho nativo e escapa nomes em XML e HTML',async t=>{
  const {request,dav}=fixture(t);
  dav.nativePath='secret';
  assert.equal((await request('GET','/secret2/')).status,403);
  assert.equal((await request('OPTIONS','/')).status,200);
  const p='/secret/'+encodeURIComponent("João & Ana's #1.txt");
  assert.equal((await request('PUT',p,'abc')).status,201);
  for (const method of ['GET','PROPFIND']) {
    const {body}=await request(method,'/secret/');
    assert.match(body,/João &amp; Ana&apos;s #1.txt/);
    assert.match(body,/\/secret\/Jo%C3%A3o%20%26%20Ana&apos;s%20%231\.txt/);
  }
  assert.equal((await request('MOVE',p,'',{destination:'/b'})).status,403);
  assert.equal((await request('MOVE',p,'',{destination:'http://localhost:'+dav.port+'/secret/b'})).status,201);
  assert.equal((await request('GET','/secret/b')).body,'abc');
});

test('WebDAV aplica ETag, pré-condições, intervalo, datas e HEAD',async t=>{
  const {request,index,reads}=fixture(t);
  const now=Date.now();
  const result=await request('PUT','/a','0123456789');
  const etag=result.headers.etag;
  assert.equal(result.status,201);
  assert(index.get('/a').mtime>=now);
  const head=await request('HEAD','/a');
  assert.equal(head.headers['content-length'],'10');
  assert.equal(head.body,'');
  assert.equal((await request('GET','/a','',{'if-none-match':etag})).status,304);
  assert.equal((await request('PUT','/a','x',{'if-none-match':'*'})).status,412);
  assert.equal((await request('DELETE','/a','',{'if-match':'"old"'})).status,412);
  assert.equal(reads.length,0);
  for (const [range,expect] of [['bytes=-2','89'],['bytes=8-999','89'],['bytes=0-0','0'],['bytes=5-','56789']]) {
    const res=await request('GET','/a','',{range});
    assert.equal(res.status,206);
    assert.equal(res.body,expect);
  }
  for (const range of ['bytes=10-','bytes=-0','bytes=3-1','bytes=-','bytes=1-2,4-6']) {
    const res=await request('GET','/a','',{range});
    assert.equal(res.status,416);
    assert.equal(res.headers['content-range'],'bytes */10');
  }
  const stale=await request('GET','/a','',{range:'bytes=1-2','if-range':'"outdated"'});
  assert.equal(stale.status,200);
  assert.equal(stale.body,'0123456789');
  const rewrite=await request('PUT','/a','abc',{'if-match':etag,'x-oc-mtime':'1234567890'});
  assert.equal(rewrite.status,204);
  assert.equal(rewrite.headers['x-oc-mtime'],'accepted');
  assert.equal(index.get('/a').mtime,1234567890000);
});

test('ficheiro vazio tem hash e tamanho válidos sem envio ao Telegram',async t=>{
  const {request,dav,data}=fixture(t);
  assert.equal((await request('PUT','/empty')).status,201);
  assert.equal((await request('GET','/empty')).status,200);
  assert.equal((await request('GET','/empty','',{range:'bytes=0-0'})).status,416);
  assert.deepEqual(await dav.verify('/empty'),{size:0,verified:true,sha256:sha('')});
  assert.equal(data.length,0);
});

test('LOCK, renovação, bloqueio de descendentes, UNLOCK e expiração',async t=>{
  const {request,dav}=fixture(t);
  await request('MKCOL','/a');
  await request('PUT','/a/b','abc');
  const lock=await request('LOCK','/a','<exclusive/>',{depth:'infinity'});
  assert.equal(lock.status,200);
  const token=lock.headers['lock-token'];
  assert.match(token,/^<opaquelocktoken:/);
  assert.equal((await request('LOCK','/a','',{if:'('+token+')'})).status,200);
  assert.equal((await request('LOCK','/a/b','<exclusive/>')).status,423);
  assert.equal((await request('DELETE','/a/b')).status,423);
  assert.equal((await request('PUT','/a/b','123',{if:'(Not '+token+')'})).status,423);
  assert.equal((await request('PUT','/a/b','123',{if:'('+token+')'})).status,204);
  assert.equal((await request('UNLOCK','/a','',{'lock-token':'<wrong>'})).status,409);
  assert.equal((await request('UNLOCK','/a','',{'lock-token':token})).status,204);
  assert.equal((await request('LOCK','/a/b','<exclusive/>')).status,200);
  assert.equal((await request('MOVE','/a','',{destination:'/c'})).status,423);
  dav.locks.get('/a/b').until=0;
  assert.equal((await request('MOVE','/a','',{destination:'/c'})).status,201);
});

test('MKCOL, COPY, MOVE e PROPPATCH preservam conteúdos e datas',async t=>{
  const {request,index}=fixture(t);
  assert.equal((await request('MKCOL','/a','data')).status,415);
  assert.equal((await request('MKCOL','/missing/a')).status,409);
  assert.equal((await request('MKCOL','/a')).status,201);
  assert.equal((await request('PUT','/a/b','abc')).status,201);
  assert.equal((await request('COPY','/a','',{destination:'/empty',depth:'0'})).status,201);
  assert.equal(index.list('/empty').length,0);
  assert.equal((await request('COPY','/a','',{destination:'/c'})).status,201);
  assert.equal((await request('MOVE','/a/b','',{destination:'/c/b',overwrite:'F'})).status,412);
  assert.equal((await request('MOVE','/a/b','',{destination:'/c/b'})).status,204);
  const date='Sun, 10 Nov 2024 12:01:00 GMT';
  const patch=await request('PROPPATCH','/c/b','<Z:Win32LastModifiedTime>'+date+'</Z:Win32LastModifiedTime>');
  assert.equal(patch.status,207);
  assert.equal(index.get('/c/b').mtime,Date.parse(date));
  assert.equal((await request('GET','/c/b')).body,'abc');
  assert.equal((await request('PROPFIND','/c','',{depth:'unexpected'})).status,400);
});

test('dois envios e uma alteração da pasta não podem concorrer sobre o mesmo destino',async t=>{
  const {request,dav,storage,index,parts}=fixture(t);
  await request('MKCOL','/dir');
  const started=Promise.withResolvers(), release=Promise.withResolvers();
  const upload=storage.uploadFile;
  storage.uploadFile=async(...args)=>{started.resolve();await release.promise;return upload(...args)};
  const pending=dav.ingest(source('abc'),'/dir/a',3);
  await started.promise;
  try {
    await assert.rejects(dav.ingest(source('b'),'/DIR/A',1),{code:'ELOCKED'});
    assert.equal((await request('MOVE','/dir','',{destination:'/dir2'})).status,423);
    assert.equal((await request('DELETE','/dir')).status,423);
    assert.equal((await request('MKCOL','/dir/new')).status,201);
  } finally {release.resolve()}
  assert.equal(await pending,sha('abc'));
  assert.equal(index.get('/dir/a').sha256,sha('abc'));
  assert.deepEqual(parts(),[]);
  assert.equal(dav.active.size,0);
});

test('a versão que chegou durante o envio é preservada e os temporários são removidos',async t=>{
  const {dav,index,parts}=fixture(t);
  await dav.ingest(source('abc'),'/file',3);
  await assert.rejects(dav.ingest(source('xyz'),'/file',3,{check:()=>{
    index.putFile('/file',{size:1,parts:[{msgId:302,size:1}]});
  }}),{code:'ECONFLICT'});
  assert.equal(index.get('/file').parts[0].msgId,302);
  assert.deepEqual(parts(),[]);
});

test('um envio curto, excessivo ou com resposta inválida mantém a versão anterior',async t=>{
  const {dav,index,parts,storage}=fixture(t);
  await dav.ingest(source('abc'),'/a',3);
  for (const n of [0,1,4]) await assert.rejects(dav.ingest(source('xyz'),'/a',n));
  for (const result of [{msgId:0},{msgId:2,size:2},null,{}]) {
    storage.uploadFile=async()=>result;
    await assert.rejects(dav.ingest(source('xyz'),'/a',3),{code:'EBADMSG'});
  }
  assert.equal(index.get('/a').sha256,sha('abc'));
  assert.deepEqual(parts(),[]);
  assert.equal(dav.active.size,0);
  assert.equal(dav.writes.size,0);
});

test('exportação espera pelo fim da escrita e valida uma cópia local sem leituras em excesso',async t=>{
  const {dav,index,data,reads,request}=fixture(t);
  const bytes=['123','4567','89'];
  const parts=bytes.map(s=>({msgId:data.push(Buffer.from(s)),size:s.length,sha256:sha(s)}));
  index.putFile('/file',{size:9,sha256:sha('123456789'),parts});
  const res=await request('GET','/file','',{range:'bytes=2-7'});
  assert.equal(res.status,206);
  assert.equal(res.body,'345678');
  assert.deepEqual(reads.map(r=>[r.start,r.end]),[[2,2],[0,3],[0,0]]);
  const chunks=[];
  let finished=false;
  const out=new Writable({
    highWaterMark:1,
    write(chunk,enc,cb) {chunks.push(chunk);setImmediate(cb)},
    final(cb) {setImmediate(()=>{finished=true;cb()})},
  });
  assert.equal(await dav.exportTo('/file',out),sha('123456789'));
  assert(finished);
  assert(out.writableFinished);
  assert.equal(Buffer.concat(chunks).toString(),'123456789');
  assert.equal(dav.active.size,0);
  const fail=new Writable({write(_c,_e,cb){cb(Error('Disco cheio'))}});
  await assert.rejects(dav.exportTo('/file',fail),/Disco cheio/);
  assert(fail.destroyed);
  assert.equal(dav.active.size,0);
});

test('verificação solicita dados sem cache e distingue um ficheiro sem SHA-256 do índice',async t=>{
  const {dav,data,index,reads}=fixture(t);
  index.putFile('/legacy',{size:3,parts:[{msgId:data.push(Buffer.from('abc')),size:3}]});
  const legacy=await dav.verify('/legacy');
  assert.deepEqual(legacy,{size:3,verified:false,sha256:sha('abc')});
  assert.equal(reads[0].opts.fresh,true);
  assert(reads[0].opts.signal instanceof AbortSignal);
  await dav.ingest(source('abc'),'/new',3);
  assert.deepEqual(await dav.verify('/new'),{size:3,verified:true,sha256:sha('abc')});
  await assert.rejects(dav.verify('/'),{code:'EISDIR'});
  await assert.rejects(dav.verify('/missing'),{code:'ENOENT'});
  assert.equal(dav.active.size,0);
});

test('leituras truncadas, adulteradas, excessivas ou com SHA completo incorreto falham',async t=>{
  const {dav,index,data,storage,request}=fixture(t);
  await dav.ingest(source('abc'),'/file',3);
  for (const bad of ['a','adc','']) {
    data[0]=Buffer.from(bad);
    await assert.rejects(dav.verify('/file'),{code:'EBADMSG'});
    assert.equal((await request('GET','/file')).status,502);
  }
  data[0]=Buffer.from('abc');
  index.get('/file').sha256=sha('adc');
  await assert.rejects(dav.verify('/file'),{code:'EBADMSG'});
  storage.readRange=async function*(){yield Buffer.from('abc');yield Buffer.from('!')};
  await assert.rejects(dav.verify('/file'),{code:'EBADMSG'});
  assert.equal(dav.active.size,0);
});

test('AES-GCM processa partes desalinhadas e etiquetas interrompidas entre blocos',async t=>{
  const {tmp}=fixture(t);
  const input=crypto.randomBytes(T.BLOCK+100);
  const secret='teste muito longo';
  const files=[];const staged=await T.pump(source(input),T.BLOCK+13,secret,new T.Control(),{total:input.length},(file,part)=>files.push({...part,file}));staged.files=files;
  try {
    assert.equal(staged.files.length,2);
    assert.equal(staged.sha256,sha(input));
    let cursor=0;
    for (const part of staged.files) {
      const cipher=part.file;
      const plain=input.subarray(cursor,cursor+part.size);
      cursor+=part.size;
      assert.equal(part.sha256,sha(plain));
      assert(Buffer.isBuffer(cipher));
      assert.equal(cipher.length,part.size+16*Math.ceil(part.size/T.BLOCK));
      assert(!cipher.includes(plain));
      const storage={
        async *readRange(raw,start,end) {
          assert.equal(raw.size,cipher.length);
          assert.equal(raw.seal,undefined);
          assert.equal(raw.sha256,undefined);
          for (let i=start;i<=end;i+=32769) yield cipher.subarray(i,Math.min(i+32769,end+1));
        },
      };
      const read=(a=0,b=part.size-1)=>consume(T.read(storage,part,a,b,secret));
      assert.deepEqual(await read(),plain);
      if (part.size>T.BLOCK) {
        assert.deepEqual(await read(T.BLOCK-1,T.BLOCK+2),plain.subarray(T.BLOCK-1,T.BLOCK+3));
        assert.deepEqual(await read(T.BLOCK,T.BLOCK+2),plain.subarray(T.BLOCK,T.BLOCK+3));
      }
    }
  } finally {assert.equal(fs.readdirSync(tmp).filter(p=>p.endsWith(".part")).length,0)}
});

test('uma chave ausente, uma etiqueta inválida ou a última parte incompleta bloqueiam a leitura',async t=>{
  const {dav,request,storage,index,data,parts}=fixture(t);
  dav.encrypt=true;
  await assert.rejects(dav.ingest(source('abc'),'/file',3),{code:'EKEYREJECTED'});
  dav.password='teste-com-chave';
  await dav.ingest(source('abc'),'/file',3);
  assert.equal(await dav.exportTo('/file',new PassThrough()),sha('abc'));
  const wire=data[0];
  dav.password=null;
  assert.equal((await request('GET','/file')).status,403);
  dav.password='teste-com-chave';
  wire[wire.length-1]^=1;
  await assert.rejects(dav.verify('/file'),{code:'EKEYREJECTED'});
  data[0]=wire.subarray(0,-1);
  await assert.rejects(dav.verify('/file'),{code:'EBADMSG'});
  await assert.rejects(consume(T.read(storage,index.get('/file').parts[0],0,4,dav.password)),{code:'EBADMSG'});
  assert.deepEqual(parts(),[]);
});

test('limites em cada direção, pausa independente e cancelamento libertam a fila',async()=>{
  const ctl=new T.Control({up:1,down:0});
  const first={},second={},download={type:'baixando'};
  ctl.action(first,'pause');
  const pending=ctl.wait(first,T.BLOCK);
  let ready=false;
  const next=ctl.wait(second,T.BLOCK*20).then(()=>{ready=true});
  await ctl.wait(download,T.BLOCK*20);
  assert(!ready);
  ctl.options.up=0;
  await next;
  assert(ready);
  ctl.action(first,'cancel');
  await assert.rejects(pending,{code:'ECANCELED'});
  assert.equal(ctl.queues.up.length,0);
  assert.throws(()=>ctl.action(first,'resume'));
  assert.throws(()=>ctl.action(second,'invalid'));
  await assert.rejects(ctl.wait(second,-1));
});

test('cancelamento durante a leitura interrompe a origem e retira a tarefa do painel',async t=>{
  const {dav,storage}=fixture(t);
  await dav.ingest(source('abc'),'/a',3);
  const entered=Promise.withResolvers();
  storage.readRange=async function* (part,a,b,{signal}) {
    entered.resolve();
    await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  };
  const pending=dav.verify('/a');
  await entered.promise;
  dav.control.action([...dav.active.values()][0],'cancel');
  await assert.rejects(pending,{code:'ECANCELED'});
  assert.equal(dav.active.size,0);
});

test('cancelamento durante a receção fecha o ficheiro e elimina apenas as partes da tarefa',async t=>{
  const {dav,index,tmp,parts}=fixture(t);
  const stream=new PassThrough();
  const pending=dav.ingest(stream,'/a',2*T.BLOCK);
  stream.write(Buffer.alloc(T.BLOCK));
  for (let i=0;i<100 && ![...dav.active.values()][0]?.received;i++) await wait(10);
  assert.equal(parts().length,0);
  fs.writeFileSync(path.join(tmp,'outra.part'),'outra tarefa');
  const task=[...dav.active.values()][0];
  dav.control.action(task,'pause');
  dav.control.action(task,'cancel');
  await assert.rejects(pending,{code:'ECANCELED'});
  assert(stream.destroyed);
  assert.deepEqual(parts(),['outra.part']);
  assert(!index.get('/a'));
  assert.equal(dav.active.size,0);
});

test('cancelar depois do envio e antes da confirmação não publica dados no índice',async t=>{
  const {dav,parts,index}=fixture(t);
  await assert.rejects(dav.ingest(source('abc'),'/a',3,{check(){
    dav.control.action([...dav.active.values()][0],'cancel');
  }}),{code:'ECANCELED'});
  assert(!index.get('/a'));
  assert.deepEqual(parts(),[]);
  assert.equal(dav.active.size,0);
});

test('PROPFIND distingue profundidade, limita o XML e não devolve ficheiros de outros níveis',async t=>{
  const {index,request}=fixture(t);
  index.mkdirp('/a/subdir');
  index.putFile('/a/subdir/deep',{size:0,parts:[]});
  const depth=async d=>(await request('PROPFIND','/a','',{depth:d})).body;
  assert.doesNotMatch(await depth('0'),/subdir/);
  assert.doesNotMatch(await depth('1'),/deep/);
  assert.match(await depth('infinity'),/\/a\/subdir\/deep/);
  assert.equal((await request('PROPFIND','/a','x'.repeat(T.BLOCK+1))).status,413);
});

test('uma falha ao guardar o índice não publica a nova versão e liberta o destino',async t=>{
  const {dav,index,parts}=fixture(t);
  await dav.ingest(source('abc'),'/file',3);
  const before=index.rev;
  const original=index.saveNow;
  index.saveNow=()=>{throw Object.assign(Error('Sem espaço'),{code:'ENOSPC'})};
  try {await assert.rejects(dav.ingest(source('def'),'/file',3),{code:'ENOSPC'})}
  finally {index.saveNow=original}
  assert.equal(index.rev,before);
  assert.equal(index.get('/file').sha256,sha('abc'));
  assert.deepEqual(parts(),[]);
  assert.doesNotThrow(()=>dav.assertWritable('/file'));
});

test('os bloqueios do WebDAV também se aplicam ao gestor integrado',async t=>{
  const {request,dav}=fixture(t);
  await request('MKCOL','/dir');
  await request('LOCK','/dir/file','<exclusive/>');
  assert.throws(()=>dav.assertWritable('/DIR/file'),{code:'ELOCKED'});
  assert.throws(()=>dav.assertWritable('/dir',true),{code:'ELOCKED'});
  assert.doesNotThrow(()=>dav.assertWritable('/dir/file2'));
  await assert.rejects(dav.ingest(source('x'),'/dir/file',1),{code:'ELOCKED'});
});

test('a limpeza continua quando um temporário não pode ser removido',async t=>{
  const {tmp}=fixture(t);
  const file=path.join(tmp,'removable.part');
  fs.writeFileSync(file,'abc');
  const dir=path.join(tmp,'directory');
  fs.mkdirSync(dir);
  await assert.rejects(T.cleanup([{file:dir},{file}]));
  assert(fs.existsSync(dir));
  assert(!fs.existsSync(file));
});

test('o sinal de uma ligação interrompida impede a publicação após receber o corpo',async t=>{
  const {dav,index,parts,storage}=fixture(t);
  const controller=new AbortController();
  storage.uploadFile=async()=>{
    controller.abort();
    return {msgId:1,size:3};
  };
  await assert.rejects(dav.ingest(source('abc'),'/a',3,{signal:controller.signal}),{code:'ECANCELED'});
  assert.deepEqual(parts(),[]);
  assert.equal(dav.active.size,0);
  assert(!index.get('/a'));
});

test('WebDAV aceita PUT sem tamanho conhecido e calcula o tamanho real',async t=>{
  const {dav,index}=fixture(t);
  await dav.listen();
  const status=await new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port:dav.port,path:'/stream',method:'PUT',
      headers:{authorization:'Bearer test','transfer-encoding':'chunked'}},res=>{
      res.resume();
      res.once('end',()=>resolve(res.statusCode));
    });
    req.on('error',reject);
    req.write('ab');
    req.end('c');
  });
  assert.equal(status,201);
  assert.equal(index.get('/stream').size,3);
  assert.equal(index.get('/stream').sha256,sha('abc'));
});
