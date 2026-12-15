import {gate} from './transfer.js'
import {child,syncStamp,sameContent} from '../../TeleDiskWeb/src/drive.js'
import {keyOf} from '../../TeleDiskWeb/src/catalog.js'
import {native} from './native.js'

export function localFile(item,signal,operation='treeRead'){
 const {id,size,mtime}=item
 return {size,lastModified:mtime,slice:(start,limit)=>({async arrayBuffer(){
   const end=Math.min(limit,size),bytes=new Uint8Array(end-start)
   for(let offset=start;offset<end;){
     signal.throwIfAborted()
     await gate()
     const count=Math.min(196608,end-offset)
     const raw=atob(await native(operation,JSON.stringify({id,offset,count,end:offset+count===size})))
     if(raw.length!==count)throw Error('corrupt')
     for(let i=0;i<count;i++)bytes[offset-start+i]=raw.charCodeAt(i)
     offset+=count
   }
   return bytes.buffer
 }})}
}

// A watch is bound to the selected root, account and catalogue snapshot.
// Stop before changing any path a second writer has modified since the last scan.
export async function syncFolder(d,w,signal,progress,replace){
 const rows=JSON.parse(await native('treeScan')),paths=new Set(),dirs=[w.path],files=[]
 await d.refresh()
 signal.throwIfAborted()
 if(d.index.get(w.parent)?.type!=='dir')throw Error('syncChanged')
 for(const item of rows){
   const path=item.path.split('/').reduce(child,w.path),k=keyOf(path)
   if(paths.has(k))throw Error('nameCollision')
   paths.add(k)
   if(item.dir)dirs.push(path)
   else files.push({...item,path})
 }
 for(const [path,stamp] of w.known)if(syncStamp(d.index.get(path))!==stamp)throw Error('syncChanged')
 for(const path of dirs)if(d.index.get(path)?.type==='file')throw Error('nameCollision')
 for(const item of files){
   const old=d.index.get(item.path)
   if(old?.type==='dir')throw Error('nameCollision')
   if(w.started&&old&&!w.known.has(item.path))throw Error('syncChanged')
 }
 if(dirs.some(path=>!d.index.get(path)))await d.change(idx=>{for(const path of dirs)idx.mkdirp(path)},signal)
 for(const path of dirs)w.known.set(path,syncStamp(d.index.get(path)))
 for(const item of files){
   signal.throwIfAborted()
   await gate()
   const file=localFile(item,signal),old=d.index.get(item.path)
   progress(item.path,0)
   if(!file.size)await native('treeRead',JSON.stringify({id:item.id,count:0,offset:0,end:true}))
   const needsEncryption=w.pass&&old?.parts.some(p=>!p.seal)
   const same=!needsEncryption&&await sameContent(file,old,signal,n=>progress(item.path,n/file.size))
   if(!same){
     if(old&&!w.started)await replace(item.path)
     if(!w.pass&&old?.parts.some(p=>p.seal))throw Error('key')
     await d.upload(file,item.path,w.pass,p=>progress(item.path,p),signal)
   }
   w.known.set(item.path,syncStamp(d.index.get(item.path)))
 }
 w.started=true
}
