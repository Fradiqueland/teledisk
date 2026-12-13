'use strict';
const crypto=require('node:crypto').webcrypto;
// TDC1 | 16-byte salt | 12-byte IV | AES-GCM payload and tag.
// Bind every envelope to the Telegram user, private channel and format.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true})
const marker=enc.encode('TDC1')
function sealed(b){return marker.every((n,i)=>b[i]===n)}
async function crypt(data,owner,phrase,open){
 if(!/^\d+_\d+$/.test(owner)||typeof phrase!=='string'||phrase.length<10||phrase.length>4096)throw Error('key')
 if(open&&(!sealed(data)||data.length<49))throw Error('corrupt')
 const salt=open?data.slice(4,20):crypto.getRandomValues(new Uint8Array(16))
 const iv=open?data.slice(20,32):crypto.getRandomValues(new Uint8Array(12))
 const base=await crypto.subtle.importKey('raw',enc.encode(phrase),'PBKDF2',false,['deriveKey'])
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,[open?'decrypt':'encrypt'])
 const params={name:'AES-GCM',iv,additionalData:enc.encode('TDC1:'+owner)}
 if(open){
   const value=await crypto.subtle.decrypt(params,key,data.subarray(32)).catch(()=>{throw Error('key')})
   const json=JSON.parse(dec.decode(value))
   if(json.owner!==owner)throw Error('corrupt')
   return json
 }
 const body=new Uint8Array(await crypto.subtle.encrypt(params,key,enc.encode(JSON.stringify(data))))
 const out=new Uint8Array(32+body.length);out.set(marker);out.set(salt,4);out.set(iv,20);out.set(body,32)
 return out
}
module.exports={sealed,crypt};
