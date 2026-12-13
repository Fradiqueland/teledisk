'use strict';
const crypto = require('crypto');
const fs = require('fs');

const { promisify } = require('util');
const { performance } = require('perf_hooks');
const scrypt = promisify(crypto.scrypt);
const BLOCK = 1024 * 1024;
const TAG = 16;
const interrupted = () => Object.assign(Error('Transferência cancelada.'), { code: 'ECANCELED' });
const corrupt = () => Object.assign(Error('A verificação do conteúdo falhou.'), { code: 'EBADMSG' });
const failKey = () => Object.assign(Error('Frase secreta incorreta ou conteúdo cifrado danificado.'), { code: 'EKEYREJECTED' });

async function keyFor(password, salt) {
  if (typeof password !== 'string' || password.length < 10) {
    throw Object.assign(Error('Introduz a frase secreta de pelo menos 10 caracteres.'), {code: 'EKEYREJECTED'});
  }
  if (!/^[\da-f]{32}$/i.test(salt)) throw corrupt();
  return scrypt(password, Buffer.from(salt, 'hex'), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * BLOCK });
}

function iv(nonce, i) {
  const value = Buffer.alloc(12);
  if (!/^[\da-f]{16}$/i.test(nonce)) throw corrupt();
  Buffer.from(nonce, 'hex').copy(value);
  value.writeUInt32BE(i, 8);
  return value;
}

function encrypt(buf, key, nonce, i) {
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv(nonce, i));
  return Buffer.concat([cipher.update(buf), cipher.final(), cipher.getAuthTag()]);
}

// Never release plaintext until the whole block's authentication tag has passed.
// A transport may return several blocks together or split a tag across chunks.
async function* decryptRange(storage, pt, start, end, password, options) {
  const { salt, nonce } = pt.seal;
  const first = Math.floor(start / BLOCK), last = Math.floor(end / BLOCK);
  const total = pt.size + TAG * Math.ceil(pt.size / BLOCK);
  const raw = { ...pt, size: total };
  delete raw.seal;
  delete raw.sha256;
  const firstByte = first * (BLOCK + TAG), lastByte = Math.min(total, (last + 1) * (BLOCK + TAG)) - 1;
  const block = Buffer.allocUnsafe(BLOCK + TAG);
  const key = await keyFor(password, salt);
  let i = first, cursor = 0;
  try {
    for await (const chunk of storage.readRange(raw, firstByte, lastByte, options)) {
      let offset = 0;
      while (offset < chunk.length) {
        if (i > last) throw corrupt();
        const n = Math.min(BLOCK, pt.size - i * BLOCK);
        const take = Math.min(chunk.length - offset, n + TAG - cursor);
        block.set(chunk.subarray(offset, offset + take), cursor);
        cursor += take;
        offset += take;
        if (cursor < n + TAG) continue;
        const dec = crypto.createDecipheriv('aes-256-gcm', key, iv(nonce, i));
        dec.setAuthTag(block.subarray(n, n + TAG));
        let plain;
        try {
          plain = dec.update(block.subarray(0, n));
          dec.final();
        } catch {
          plain?.fill(0);
          throw failKey();
        }
        yield plain.subarray(Math.max(0, start - i * BLOCK), Math.min(n, end - i * BLOCK + 1));
        cursor = 0;
        i++;
      }
    }
    if (cursor || i !== last + 1) throw corrupt();
  } finally {
    key.fill(0);
  }
}

// The last chunk stays private until both the byte count and digest are checked.
async function* read(storage, pt, start, end, password, options = {}) {
  if (![start, end, pt.size].every(Number.isSafeInteger) || start < 0 || end >= pt.size || end < start) throw corrupt();
  const source = pt.seal ? decryptRange(storage, pt, start, end, password, options)
    : storage.readRange(pt, start, end, options);
  const digest = pt.sha256 && start === 0 && end + 1 === pt.size ? crypto.createHash('sha256') : null;
  let left = end - start + 1, tail;
  for await (const data of source) {
    if (!(data instanceof Uint8Array) || data.length > left) throw corrupt();
    if (!data.length) continue;
    left -= data.length;
    digest?.update(data);
    if (tail) yield tail;
    tail = data;
  }
  if (left || (digest && digest.digest('hex') !== pt.sha256.toLowerCase())) throw corrupt();
  yield tail;
}

// One budget per direction. Share it between workers and requests, discard
// cancelled debt and re-read limits every tick, including while a job is paused.
class Control {
  constructor(options = {}) {
    this.options = options;
    this.queues = { up: [], down: [] };
    this.timers = {};
    this.last = {};
  }

  action(t, cmd) {
    if (!t || t.cancelled) throw Error('A transferência já terminou.');
    if (cmd === 'cancel') {
      t.cancelled = true;
      t.paused = false;
      t.abort?.();
    } else if (cmd === 'pause' || cmd === 'resume') {
      t.paused = cmd === 'pause';
    } else throw Error('Comando de transferência inválido.');
    for (const dir of ['up', 'down']) if (this.queues[dir].length) this._tick(dir);
  }

  _tick(dir) {
    clearTimeout(this.timers[dir]);
    const queue = this.queues[dir];
    const now = performance.now(), rate = Number(this.options[dir]) * BLOCK;
    let budget = rate > 0 ? (now - this.last[dir]) * rate / 1000 : Infinity;
    this.last[dir] = now;
    for (let i = 0; i < queue.length;) {
      const job = queue[i];
      if (job.t.cancelled) job.reject(interrupted());
      else {
        if (job.t.paused) { i++; continue; }
        const use = Math.min(job.left, budget);
        budget -= use;
        job.left -= use;
        if (job.left > 0) { i++; continue; }
        job.resolve();
      }
      queue.splice(i, 1);
    }
    if (queue.length) {
      const next = queue.find(j => !j.t.paused);
      const delay = next && rate > 0 ? Math.min(50, Math.ceil(1000 * next.left / rate)) : 50;
      this.timers[dir] = setTimeout(() => this._tick(dir), Math.max(1, delay));
    }
  }

  async wait(t, bytes = 0) {
    if (t.cancelled) throw interrupted();
    const dir = t.type === 'baixando' ? 'down' : 'up';
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw corrupt();
    if (!t.paused && (!bytes || !(Number(this.options[dir]) > 0))) return;
    await new Promise((resolve, reject) => {
      const q = this.queues[dir];
      q.push({t, left: bytes, resolve, reject});
      if (q.length === 1) {
        this.last[dir] = performance.now();
        this._tick(dir);
      }
    });
    if (t.cancelled) throw interrupted();
  }
}

async function cleanup(files) {
  let failure;
  for (const {file} of files) {
    for (let retry = 0; ; retry++) {
      try {
        await fs.promises.rm(file, {force:true});
        break;
      } catch (err) {
        if (retry >= 3 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {failure ??= err; break;}
        await new Promise(resolve => setTimeout(resolve, 50 * (retry + 1)));
      }
    }
  }
  if (failure) throw failure;
}

// The callback owns one part until its Telegram receipt arrives. Backpressure
// reaches the reader before any bytes from the following part are requested.
async function pump(input,limit,password,control,t,send) {
  if (!Number.isSafeInteger(limit)||limit<1||limit>16*BLOCK) throw Error('Limite de parte inválido.');
  const hash=crypto.createHash('sha256'), expected=t.expected??(t.total||null);
  let buf,used=0,total=0,count=0;
  async function emit(){
    if(!used)return;
    await control.wait(t);
    const bytes=buf.subarray(0,used);
    const part={size:used,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
    let wire=bytes;
    if(password){
      part.seal={salt:crypto.randomBytes(16).toString('hex'),nonce:crypto.randomBytes(8).toString('hex')};
      const key=await keyFor(password,part.seal.salt);
      try{
        const blocks=[];
        for(let n=0;n<used;n+=BLOCK)blocks.push(encrypt(bytes.subarray(n,n+BLOCK),key,part.seal.nonce,n/BLOCK));
        wire=Buffer.concat(blocks);
      }finally{key.fill(0)}
    }
    await control.wait(t);
    await send(wire,part,count++);
    buf=undefined;used=0;
  }
  try{
    await control.wait(t);
    for await(const chunk of input){
      await control.wait(t);
      const data=typeof chunk==='string'?Buffer.from(chunk):chunk;
      if(!(data instanceof Uint8Array)||!Number.isSafeInteger(total+data.length)||(expected!==null&&total+data.length>expected))throw corrupt();
      for(let pos=0;pos<data.length;){
        buf??=Buffer.allocUnsafe(expected===null?limit:Math.min(limit,expected-total));
        const n=Math.min(data.length-pos,buf.length-used);
        const portion=data.subarray(pos,pos+n);buf.set(portion,used);hash.update(portion);
        used+=n;pos+=n;total+=n;t.received=total;
        if(used===limit)await emit();
      }
    }
    await control.wait(t);
    if(expected!==null&&expected!==total)throw Error('Transferência incompleta.');
    await emit();
    return {size:total,sha256:hash.digest('hex')};
  }catch(err){throw t.cancelled?interrupted():err}
}
module.exports={read,pump,cleanup,Control,BLOCK,interrupted,corrupt};
