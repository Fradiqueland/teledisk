'use strict';
// Local WebDAV endpoint shared by native WebClient, rclone and the in-app browser.
const T = require('./transfers');
const http = require('http');

const path = require('path');
const crypto = require('crypto');
const { Writable } = require('stream');
const { pipeline } = require('stream/promises');
const { assertPath, keyOf, parentOf, baseOf } = require('./index-store');

const PART_SIZE = 16 * 1024 * 1024;
const MAX_XML = 1024 * 1024;
const METHODS = 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, MOVE, COPY, LOCK, UNLOCK';
const XML = { 'Content-Type': 'application/xml; charset=utf-8' };
const DECL = '<?xml version="1.0" encoding="utf-8"?>';
const ESCAPES = { '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' };
const esc = value => String(value).replace(/[<>&'"]/g, c => ESCAPES[c]);
const fault = (code, message) => Object.assign(Error(message), {code});
const invalid = () => fault('EINVAL','Pedido ou caminho inválido.');
const MIME = { '.txt':'text/plain', '.html':'text/html', '.json':'application/json', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.gif':'image/gif', '.webp':'image/webp', '.mp4':'video/mp4', '.mkv':'video/x-matroska', '.mp3':'audio/mpeg', '.pdf':'application/pdf', '.zip':'application/zip' };
const mime = n => MIME[path.extname(n.path).toLowerCase()] || 'application/octet-stream';
const etag = n => '"' + (n.sha256 || crypto.createHash('sha256').update(JSON.stringify([n.type,n.mtime,n.size,n.parts])).digest('hex')) + '"';
const contains = (parent, child) => parent === child || child.startsWith(parent === '/' ? '/' : parent + '/');
const sameOrigin = (url, port) => url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname) &&
  Number(url.port || 80) === port && !url.username && !url.password;

function rangeFor(value, size) {
  if (!value) return [0,size-1];
  const m = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!m || !size || (!m[1] && !m[2])) return null;
  const left = m[1] ? Number(m[1]) : Math.max(size - Number(m[2]), 0);
  const right = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return left > right ? null : [left,right];
}

class DriveServer {
  constructor({index, storage, tmpDir, token, log, onActivity, ganchos}) {
    this.index = index;
    this.ganchos = ganchos || {};
    this.storage = storage;
    this.tmpDir = tmpDir;
    this.token = token || crypto.randomBytes(24).toString('hex');
    this.log = log || (() => {});
    this.onActivity = onActivity || (() => {});
    this.server = null;
    this.port = 0;
    this.control = new T.Control();
    this.active = new Map();
    this.locks = new Map();
    this.writes = new Set();
    this.failedPuts=new Map();
  }

  listen(port = 0) {
    this.closing = false;
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req,res) => {
        res.setHeader('Cache-Control','no-store');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
        this._handle(req,res).catch(err => this._fail(res,err));
      });
      this.server.requestTimeout = 0;
      this.server.headersTimeout = 30000;
      this.server.keepAliveTimeout = 10000;
      this.server.on('error', reject);
      this.server.listen(port,'127.0.0.1',() => {
        this.port = this.server.address().port;
        resolve(this.port);
      });
    });
  }

  async close() {
    this.closing = true;
    this.locks.clear();
    for (const task of this.active.values()) if (!task.cancelled) this.control.action(task,'cancel');
    if (this.server?.listening) {
      await new Promise(resolve => {
        this.server.close(resolve);
        this.server.closeAllConnections?.();
      });
    }
  }

  _fail(res, err) {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) return res.destroy();
    const code = { ENOSPC:507,ECANCELED:409,ECONFLICT:409,ENOENT:404,EEXIST:412,EISDIR:405,
      ENOTDIR:409,EPERM:403,EINVAL:400,ELOCKED:423,EBADMSG:502,EKEYREJECTED:403,E2BIG:413,
      EUNSUPPORTED:415,EAGAIN:503 }[err.code] || 500;
    if (code >= 500) this.log('WebDAV', code, err.message);
    res.writeHead(code, { 'Content-Type':'text/plain; charset=utf-8' });
    res.end(code===500 ? 'Falha no servidor local.' : http.STATUS_CODES[code]);
  }

  _track(type,name,total) {
    const t = {id:crypto.randomBytes(12).toString('hex'),type,name,done:0,total,started:Date.now()};
    this.active.set(t.id,t);
    this.onActivity();
    return t;
  }
  _untrack(t) { this.active.delete(t.id); this.onActivity(); }
  _progress(t,done) {
    t.done = done;
    if (!t.aviso || Date.now() - t.aviso >= 250 || done === t.total) {
      t.aviso = Date.now();
      this.onActivity();
    }
  }
  _href(n) {
    let href = n.path.split('/').map(encodeURIComponent).join('/');
    if (n.type === 'dir' && !href.endsWith('/')) href += '/';
    return (this.nativePath ? '/' + this.nativePath : '') + href;
  }
  _parsePath(value) {
    // Validate raw segments before URL parsing can silently remove "..".
    if (!value || value.includes('\\') || value.startsWith('//')) throw invalid();
    let raw = value.split(/[?#]/,1)[0];
    if (!raw.startsWith('/')) {
      let u;
      try {u = new URL(value)} catch {throw invalid()}
      if (!sameOrigin(u, this.port)) throw fault('EPERM','Destino externo.');
      raw = raw.replace(/^https?:\/\/[^/]+/i,'') || '/';
    }
    if (this.nativePath) {
      const prefix = '/' + this.nativePath;
      if (!contains(prefix,raw)) throw fault('EPERM','Acesso negado.');
      raw = raw.slice(prefix.length) || '/';
    }
    if (/%2f|%5c/i.test(raw)) throw invalid();
    let p;
    try {p = decodeURIComponent(raw)} catch {throw invalid()}
    if (p.length>1 && p.endsWith('/')) p = p.slice(0,-1);
    if (p.includes('//') || p.split('/').some(x=>x==='.'||x==='..')) throw invalid();
    try {assertPath(p)} catch {throw invalid()}
    return p;
  }

  assertWritable(p,tree=false) {
    this._assertAvailable(assertPath(p),{},tree);
  }
  _assertAvailable(p, headers = {}, tree = false) {
    const key = keyOf(p);
    for (const busy of this.writes) {
      if (contains(busy,key) || contains(key,busy)) throw fault('ELOCKED','Transferência em curso.');
    }
    for (const [root,lock] of this.locks) {
      if (lock.until<=Date.now()) {this.locks.delete(root); continue}
      if (root!==key && !(lock.deep && contains(root,key)) && !(tree && contains(key,root))) continue;
      if (!this._ownsLock(headers,lock)) throw fault('ELOCKED','Ficheiro bloqueado.');
    }
  }

  _ownsLock(headers,lock) {
    const token = '<' + lock.token + '>';
    return headers['lock-token']===token || ((headers.if||'').includes(token) && !/\bNot\s*</i.test(headers.if));
  }

  _conditional(req,res,p) {
    const node=this.index.get(p);
    const matches = list => !!node && list.split(',').map(s=>s.trim()).some(t=>t==='*'||t===etag(node));
    const match=req.headers['if-match'], none=req.headers['if-none-match'];
    if (match && !matches(match)) {res.writeHead(412);res.end();return true}
    if (none && matches(none)) {
      res.writeHead(['GET','HEAD'].includes(req.method)?304:412, {ETag:etag(node)});
      res.end();return true;
    }
    return false;
  }

  async _handle(req,res) {
    if (this.closing) {res.writeHead(503);return res.end()}
    if (this.nativePath) {
      if (req.method==='OPTIONS' && req.url==='/') req.url='/'+this.nativePath+'/';
    } else if (req.headers.authorization!=='Bearer '+this.token) {
      res.writeHead(401, {'WWW-Authenticate':'Bearer'});return res.end();
    }
    const p=req.method==='OPTIONS' && req.url==='*' ? '/' : this._parsePath(req.url);
    if (this._conditional(req,res,p)) return;
    res.setHeader('DAV','1,2');
    res.setHeader('MS-Author-Via','DAV');
    switch(req.method) {
      case 'OPTIONS': res.writeHead(200,{Allow:METHODS});return res.end();
      case 'PROPFIND': return this._propfind(req,res,p);
      case 'PROPPATCH': return this._proppatch(req,res,p);
      case 'GET': case 'HEAD': return this._get(req,res,p);
      case 'PUT': {
        // rclone WebDAV issues DELETE after a failed PUT. Keep the previous revision.
        const key=keyOf(p);
        try{await this._put(req,res,p);return}
        catch(err){
          if(this.index.get(p)){
            const until=Date.now()+60000;this.failedPuts.set(key,until);
            setTimeout(()=>{if(this.failedPuts.get(key)===until)this.failedPuts.delete(key)},61000).unref();
          }
          throw err
        }
      }
      case 'DELETE': return this._delete(req,res,p);
      case 'MKCOL': return this._mkcol(req,res,p);
      case 'MOVE': case 'COPY': return this._moveCopy(req,res,p);
      case 'LOCK': return this._lock(req,res,p);
      case 'UNLOCK': return this._unlock(req,res,p);
      default: res.writeHead(405,{Allow:METHODS});return res.end();
    }
  }

  async _readBody(req) {
    if (Number(req.headers['content-length']) > MAX_XML) throw fault('E2BIG','Pedido excessivo.');
    const chunks=[];
    let length=0;
    for await(const c of req.iterator({destroyOnReturn:false})) {
      length+=c.length;
      if (length>MAX_XML) {req.resume();throw fault('E2BIG','Pedido excessivo.')}
      chunks.push(c);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  _propXml(n) {
    const dir=n.type==='dir';
    const mtime=new Date(n.mtime ?? Date.now()).toUTCString(),ctime=new Date(n.ctime ?? n.mtime ?? Date.now()).toISOString();
    const name=n.path==='/'?'TeleDisk':baseOf(n.path);
    let props='<D:displayname>'+esc(name)+'</D:displayname><D:getlastmodified>'+mtime+'</D:getlastmodified><D:creationdate>'+ctime+'</D:creationdate>';
    if (dir) {
      props+='<D:resourcetype><D:collection/></D:resourcetype>';
      if (n.path==='/') props+='<D:quota-used-bytes>'+this.index.stats().bytes+'</D:quota-used-bytes>';
    } else {
      props+='<D:resourcetype/><D:getcontentlength>'+n.size+'</D:getcontentlength><D:getcontenttype>'+mime(n)+'</D:getcontenttype><D:getetag>'+etag(n)+'</D:getetag>';
    }
    props+='<D:supportedlock><D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry></D:supportedlock>';
    const lock=this.locks.get(keyOf(n.path));
    if (lock && lock.until>Date.now()) props+=this._lockXml(lock);
    return '<D:response><D:href>'+esc(this._href(n))+'</D:href><D:propstat><D:prop>'+props+'</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
  }

  *_descendants(children,recursive) {
    const stack=[children.values()];
    while (stack.length) {
      const item=stack.at(-1).next();
      if (item.done) {stack.pop();continue}
      yield item.value;
      if (recursive && item.value.type==='dir') stack.push(this.index.list(item.value.path).values());
    }
  }

  async _propfind(req,res,p) {
    await this._readBody(req);
    const node=this.index.get(p);
    if (!node) {res.writeHead(404);return res.end()}
    const depth=req.headers.depth ?? '1';
    if (!['0','1','infinity'].includes(depth)) throw invalid();
    const children=depth!=='0' && node.type==='dir' ? this.index.list(p):[];
    if (children.length) {
      try {this.ganchos.aoListar?.(children.filter(c=>c.type==='file'))} catch(err) {this.log(err.message)}
    }
    res.writeHead(207,XML);
    let xml=DECL+'<D:multistatus xmlns:D="DAV:">'+this._propXml(node);
    for (const child of this._descendants(children,depth==='infinity')) {
      if (res.destroyed) return;
      xml+=this._propXml(child);
      if (xml.length>=65536) {
        if (!res.write(xml)) await this._drain(res);
        xml='';
      }
    }
    res.end(xml+'</D:multistatus>');
  }

  async _proppatch(req,res,p) {
    const body=await this._readBody(req);
    this._assertAvailable(p,req.headers);
    const node=this.index.get(p);
    if (!node) {res.writeHead(404);return res.end()}
    const time=/<(?:[\w-]+:)?(?:Win32LastModifiedTime|getlastmodified)>([^<]*)</i.exec(body);
    if (time) {
      const mtime=Date.parse(time[1]);
      if (!Number.isFinite(mtime)) throw invalid();
      this.index.commit(()=>{node.mtime=mtime;this.index.changed()});
    }
    const names = [...body.matchAll(/<(?:[\w-]+:)?([a-zA-Z_][\w-]*)\s*(?:xmlns[^>]*)?>/g)].map(m=>m[1]).filter(n=>!['propertyupdate','set','prop','remove'].includes(n));
    const props = [...new Set(names)].map(n=>'<Z:'+n+' xmlns:Z="urn:schemas-microsoft-com:"/>').join('');
    res.writeHead(207,XML);
    res.end(DECL+'<D:multistatus xmlns:D="DAV:"><D:response><D:href>'+esc(this._href(node))+'</D:href><D:propstat><D:prop>'+props+'</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>');
  }

  _drain(res) {
    if (res.destroyed || res.writableFinished || !res.writableNeedDrain) return Promise.resolve();
    return new Promise(resolve=>{
      const done=()=>{res.off('close',done);res.off('drain',done);resolve()};
      res.once('close',done);res.once('drain',done);
    });
  }

  _download(node,bytes) {
    const task=this._track('baixando',baseOf(node.path),bytes);
    const controller=new AbortController();
    task.abort=()=>controller.abort(T.interrupted());
    return {task,signal:controller.signal};
  }

  async *_blocks(node,start,end,job,fresh) {
    const {task,signal}=job;
    const secret=this.password;
    const full=start===0 && end===node.size-1;
    const hash=full?crypto.createHash('sha256'):null;
    let position=0,tail=null;
    await this.control.wait(task);
    if (node.type!=='file') throw fault('EISDIR','Escolhe um ficheiro.');
    if (!Number.isSafeInteger(node.size) || node.size<0 || !Array.isArray(node.parts)) throw T.corrupt();
    for (const part of node.parts) {
      if (!Number.isSafeInteger(part.size) || part.size<0) throw T.corrupt();
      const a=Math.max(0,start-position),b=Math.min(part.size-1,end-position);
      position+=part.size;
      if (a>b) continue;
      await this.control.wait(task);
      for await (const data of T.read(this.storage,part,a,b,secret,{fresh,signal})) {
        await this.control.wait(task,data.length);
        hash?.update(data);
        if (task.done + data.length > task.total) throw T.corrupt();
        this._progress(task, task.done + data.length);
        if (task.done===task.total) tail=data;
        else yield data;
      }
    }
    await this.control.wait(task);
    if (task.done!==task.total || position!==node.size) throw T.corrupt();
    job.sha256=hash?.digest('hex');
    if (full && node.sha256 && job.sha256!==node.sha256.toLowerCase()) throw T.corrupt();
    if (tail) yield tail;
  }

  async _toStream(p,stream,fresh) {
    let job;
    try {
      const node=this.index.get(p);
      if (!node) throw fault('ENOENT','Ficheiro não encontrado.');
      job=this._download(node,node.size || 0);
      await pipeline(this._blocks(node,0,node.size-1,job,fresh),stream,{signal:job.signal});
      if (job.task.cancelled) throw T.interrupted();
      return {sha256:job.sha256,size:node.size,verified:!!node.sha256};
    } catch(err) {
      if (!stream.destroyed) stream.destroy();
      throw job?.task.cancelled ? T.interrupted() : err;
    } finally {
      if (job) this._untrack(job.task);
    }
  }

  async exportTo(p,stream) {
    return (await this._toStream(p,stream,false)).sha256;
  }

  verify(p) {
    return this._toStream(p,new Writable({write(_c,_enc,cb){cb()}}),true);
  }

  async _get(req,res,p) {
    const node=this.index.get(p);
    if (!node) {res.writeHead(404);return res.end()}
    if (node.type==='dir') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      if (req.method==='HEAD') return res.end();
      const items=this.index.list(p).map(c=>'<li><a href="'+esc(this._href(c))+'">'+esc(baseOf(c.path))+(c.type==='dir'?'/':'')+'</a></li>').join('');
      return res.end('<!doctype html><meta charset="utf-8"><h3>'+esc(p)+'</h3><ul>'+items+'</ul>');
    }
    const size=node.size, tag=etag(node);
    const range=!req.headers['if-range'] || req.headers['if-range']===tag ? req.headers.range : null;
    const bounds=rangeFor(range,size);
    if (!bounds) {res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}
    const [start,end]=bounds;
    const headers={
      'Content-Type':mime(node),'Content-Length':end-start+1,'Accept-Ranges':'bytes',
      'Last-Modified':new Date(node.mtime ?? node.ctime ?? Date.now()).toUTCString(),ETag:tag,
    };
    const status=range?206:200;
    if (range) headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    if (req.method==='HEAD') {res.writeHead(status,headers);return res.end()}
    const job=this._download(node,end-start+1);
    const stopReading=job.task.abort;
    job.task.abort=()=>{
      stopReading();
      if (res.headersSent && !res.destroyed) res.destroy();
    };
    const close=()=>{if (!job.task.cancelled) this.control.action(job.task,'cancel')};
    res.once('close',close);
    try {
      for await (const data of this._blocks(node,start,end,job,false)) {
        if (res.destroyed || job.task.cancelled) throw T.interrupted();
        if (!res.headersSent) res.writeHead(status,headers);
        if (!res.write(data)) await this._drain(res);
      }
      if (!res.headersSent) res.writeHead(status,headers);
      res.end();
    } catch(err) {
      if (!job.task.cancelled) this.log('Falha de leitura',node.path,err.message);
      throw job.task.cancelled ? T.interrupted() : err;
    } finally {
      res.off('close',close);
      this._untrack(job.task);
    }
  }

  async _put(req,res,p) {
    if (p==='/' || req.headers['content-range']) throw invalid();
    const existing=this.index.get(p);
    const len=req.headers['content-length'];
    const mtime=req.headers['x-oc-mtime'] ? Number(req.headers['x-oc-mtime'])*1000 : 0;
    if (!Number.isSafeInteger(mtime) || mtime<0 || mtime>8.64e15) throw invalid();
    const controller=new AbortController();
    const disconnected=()=>controller.abort();
    res.once('close',disconnected);
    let digest;
    try {
      digest=await this.ingest(req,p,len===undefined?0:Number(len),{
        headers:req.headers,unknownLength:len===undefined,signal:controller.signal,
        mtime:req.headers['x-oc-mtime']!==undefined?mtime:undefined
      });
    } finally {res.off('close',disconnected)}
    const headers={ETag:'"'+digest+'"'};
    if (req.headers['x-oc-mtime']!==undefined) headers['X-OC-MTime']='accepted';
    res.writeHead(existing?204:201,headers);res.end();
  }

  async ingest(input,p,total,opts={}) {
    // Reject conflicting writes before staging or sending anything. The final
    // comparison also catches changes merged from another PC during an upload.
    let task,staged,writeKey;
    const cancel=()=>{if (task && !task.cancelled) this.control.action(task,'cancel')};
    try {
      if (opts.signal?.aborted) throw T.interrupted();
      if (this.closing) throw fault('EAGAIN','A unidade está a fechar.');
      try {assertPath(p)} catch {throw invalid()}
      if (!Number.isSafeInteger(total) || total<0) throw invalid();
      this._assertAvailable(p,opts.headers);
      const previous=JSON.stringify(this.index.get(p));
      const parent=this.index.get(parentOf(p));
      if (!parent || parent.type!=='dir') throw fault('ENOTDIR','A pasta de destino não existe.');
      const folder={path:parent.path,ctime:parent.ctime};
      if (this.index.get(p)?.type==='dir') throw fault('EISDIR','O destino é uma pasta.');
      if (this.encrypt && !this.password) throw fault('EKEYREJECTED','Desbloqueia a cifragem antes de enviar.');
      const secret=this.encrypt?this.password:null;
      writeKey=keyOf(p);
      this.writes.add(writeKey);
      const name=baseOf(p);
      task=this._track('recebendo',name,total);
      if (!opts.unknownLength) task.expected=total;
      task.abort=()=>input.destroy();
      opts.signal?.addEventListener('abort',cancel,{once:true});
      const parts=[];
      const ref=await this.ganchos.canalPara?.(p)||null;
      let sent=0;
      const checkpoint=await this.ganchos.checkpoint?.(p,previous,ref,secret,opts,task);
      staged=await T.pump(input,PART_SIZE,secret,this.control,task,async (bytes,f,i)=>{
        task.type='enviando';this.onActivity();
        const label=secret||this.storage.catalogPass?crypto.randomUUID()+'.tdx':name+((total>PART_SIZE||opts.unknownLength)?'.parte'+String(i+1).padStart(3,'0'):'');
        let receipt=await checkpoint?.reuse(i,f);
        await this.control.wait(task);
        if(!receipt){
          const uploaded=await this.storage.uploadFile(bytes,label,'TeleDisk '+(i+1),frac=>{
            if(Number.isFinite(frac))this._progress(task,sent+Math.round(Math.max(0,Math.min(1,frac))*f.size));
          },ref,n=>this.control.wait(task,n));
          if(!Number.isSafeInteger(uploaded?.msgId)||uploaded.msgId<1||
            (uploaded.size!==undefined&&uploaded.size!==bytes.length))throw T.corrupt();
          receipt={msgId:uploaded.msgId,...f,...(ref?{chat:ref,dono:true}:{})};
          await checkpoint?.record(i,receipt);
        }
        parts.push(receipt);sent+=f.size;task.confirmed=sent;
        this._progress(task,sent);
      });
      task.total=staged.size;
      if (opts.check) await opts.check();
      await this.control.wait(task);
      const current=this.index.get(parentOf(p));
      if (this.closing || JSON.stringify(this.index.get(p))!==previous ||
          current?.type!=='dir' || current.path!==folder.path || current.ctime!==folder.ctime) {
        throw fault('ECONFLICT','O destino mudou durante a transferência.');
      }
      this.index.commit(()=>this.index.putFile(p,{size:staged.size,parts,sha256:staged.sha256,mtime:opts.mtime}));
      checkpoint?.done();
      return staged.sha256;
    } finally {
      opts.signal?.removeEventListener('abort',cancel);
      if (!task) {
        if (input instanceof http.IncomingMessage) input.resume();
        else input.destroy?.();
      }
      if(task?.cancelled)task.clearCheckpoint?.();
      if (writeKey) this.writes.delete(writeKey);
      if (task) this._untrack(task);
    }
  }

  // Eliminações e substituições mantêm as mensagens para permitir recuperação.
  async _deleteOrphans() {}
  _delete(req,res,p) {
    if(this.failedPuts.get(keyOf(p))>Date.now())throw fault('ELOCKED','A versão anterior foi preservada.');
    this._assertAvailable(p,req.headers,true);
    if (!this.index.get(p)) throw fault('ENOENT','Caminho inexistente.');
    if (p==='/') throw fault('EPERM','Não é possível eliminar a raiz.');
    this.index.commit(()=>{
      this.ganchos.antesDeApagar?.(p);
      this.index.remove(p);
    });
    for (const k of this.locks.keys()) if (contains(keyOf(p),k)) this.locks.delete(k);
    res.writeHead(204);res.end();
  }

  async _mkcol(req,res,p) {
    if (await this._readBody(req)) throw fault('EUNSUPPORTED','A pasta não aceita conteúdo.');
    this._assertAvailable(p,req.headers);
    if (this.index.get(p)) {res.writeHead(405);return res.end()}
    if (this.index.get(parentOf(p))?.type!=='dir') throw fault('ENOTDIR','Pasta não encontrada.');
    this.index.commit(()=>this.index.mkdir(p));
    this.ganchos.aoCriarPasta?.(p);
    res.writeHead(201);res.end();
  }

  _moveCopy(req,res,p) {
    const dest=this._parsePath(req.headers.destination);
    const replace=(req.headers.overwrite || 'T').toUpperCase();
    if (!['T','F'].includes(replace)) throw invalid();
    const copying=req.method==='COPY';
    if (!copying) this._assertAvailable(p,req.headers,true);
    this._assertAvailable(dest,req.headers,true);
    const existed=!!this.index.get(dest);
    const from=this.index.get(p);
    if (!from) throw fault('ENOENT','Origem inexistente.');
    if (this.index.get(parentOf(dest))?.type!=='dir') throw fault('ENOTDIR','Pasta de destino inexistente.');
    if (copying && from.type==='dir' && req.headers.depth==='0') {
      if (existed) throw fault('EEXIST','O destino já existe.');
      if (contains(keyOf(p),keyOf(dest))) throw invalid();
      this.index.commit(()=>this.index.mkdir(dest));
    } else {
      this.index.commit(()=>{
        if (copying) this.index.copy(p,dest,replace==='T');
        else this.index.move(p,dest,replace==='T');
        this.ganchos.aoMover?.(p,dest,copying);
      });
    }
    if (!copying) for (const k of this.locks.keys()) if (contains(keyOf(p),k)) this.locks.delete(k);
    res.writeHead(existed?204:201);res.end();
  }

  _lockXml(lock) {
    return '<D:lockdiscovery><D:activelock><D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope><D:depth>'+
      (lock.deep?'infinity':'0')+'</D:depth><D:timeout>Second-'+Math.ceil((lock.until-Date.now())/1000)+
      '</D:timeout><D:locktoken><D:href>'+lock.token+'</D:href></D:locktoken></D:activelock></D:lockdiscovery>';
  }
  async _lock(req,res,p) {
    const body=await this._readBody(req);
    if (/<(?:\w+:)?shared\b/i.test(body)) throw fault('EUNSUPPORTED','Bloqueio partilhado não suportado.');
    const key=keyOf(p),deep=req.headers.depth!=='0';
    this._assertAvailable(p,req.headers,deep);
    let lock=this.locks.get(key);
    if (lock && body) throw fault('ELOCKED','Já existe um bloqueio.');
    const create=!this.index.get(p);
    if (create) {
      if (this.index.get(parentOf(p))?.type!=='dir') throw fault('ENOTDIR','Pasta inexistente.');
      this.index.commit(()=>this.index.putFile(p,{size:0,parts:[]}));
    }
    if (!lock) lock={token:'opaquelocktoken:'+crypto.randomUUID(),deep};
    const seconds=Number(/^Second-(\d+)/i.exec(req.headers.timeout||'')?.[1]) || 3600;
    lock.until=Date.now()+Math.min(seconds,3600)*1000;
    this.locks.set(key,lock);
    res.writeHead(create?201:200,{...XML,'Lock-Token':'<'+lock.token+'>'});
    res.end(DECL+'<D:prop xmlns:D="DAV:">'+this._lockXml(lock)+'</D:prop>');
  }
  _unlock(req,res,p) {
    const key=keyOf(p),lock=this.locks.get(key);
    if (!lock || lock.until<=Date.now() || req.headers['lock-token']!=='<'+lock.token+'>') {
      throw fault('ECONFLICT','Bloqueio inválido.');
    }
    this.locks.delete(key);
    res.writeHead(204);res.end();
  }
}

module.exports={ DriveServer, PART_SIZE };
