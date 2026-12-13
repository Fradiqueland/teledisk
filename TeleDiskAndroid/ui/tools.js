import {keyOf,parentOf,validate} from '../../TeleDiskWeb/src/catalog.js'
import {BLOCK,child,utf} from '../../TeleDiskWeb/src/drive.js'
import {crypt,sealed} from '../../TeleDiskWeb/src/vault.js'
import {native,writeBlock} from './native.js'

export function media(path){
 const ext=path.split('.').pop().toLowerCase()
 if(['jpeg','jpg','png','gif','webp','bmp','heic','avif'].includes(ext))return 'image'
 if(['mp3','m4a','aac','flac','ogg','wav','opus'].includes(ext))return 'audio'
 if(['mp4','m4v','webm','mkv','3gp'].includes(ext))return 'video'
 if(ext==='pdf')return 'pdf'
 return ''
}

export function destinations(idx,n){
 const key=keyOf(n.path)
 return [...idx.nodes.values()].filter(d=>d.type==='dir'&&keyOf(d.path)!==key&&!keyOf(d.path).startsWith(key+'/'))
   .map(d=>[d.path,d.path]).sort(([a],[b])=>a.localeCompare(b))
}

export async function edit(d,n,action,{name,dest},signal){
 const target=action==='rename'?parentOf(n.path):dest
 const path=child(target,name)
 if(d.index.get(path)&&(action==='copy'||keyOf(path)!==keyOf(n.path)))throw Error('nameCollision')
 await d.change(idx=>idx[action==='copy'?'copy':'move'](n.path,path,false),signal)
 return target
}

export async function exportIndex(d,signal){
 const doc={...d.index.toJSON(),owner:d.remote.owner}
 validate(doc)
 const pass=d.remote.catalogPass
 if(d.remote.protectedIndex&&!pass)throw Error('key')
 const raw=pass?await crypt(doc,doc.owner,pass,false):utf.encode(JSON.stringify(doc))
 try{
   await native('begin')
   signal.throwIfAborted()
   await writeBlock(raw)
   signal.throwIfAborted()
   await native('ready')
   await native('save','TeleDisk-'+Date.now()+(pass?'.tdc':'.json'))
 }finally{await native('discard')}
}

export async function importIndex(d,file,signal){
 if(!file?.size||file.size>128*BLOCK)throw Error('invalid')
 const raw=new Uint8Array(await file.arrayBuffer())
 const doc=sealed(raw)?await crypt(raw,d.remote.owner,await d.remote.requestPass(),true):JSON.parse(new TextDecoder().decode(raw))
 if(doc?.owner!==d.remote.owner)throw Error('invalid')
 validate(doc)
 const dest='/TeleDisk-'+Date.now()
 await d.change(idx=>{
   if(idx.get(dest))throw Error('conflict')
   idx.mkdir(dest)
   for(const n of doc.nodes.slice().sort((a,b)=>a.path.length-b.path.length)){
     if(n.path==='/')continue
     if(n.type==='dir')idx.mkdirp(dest+n.path)
     else idx.putFile(dest+n.path,n)
   }
 },signal)
 return dest
}
