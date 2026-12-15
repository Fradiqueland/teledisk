import {child} from '../../TeleDiskWeb/src/drive.js'
import {baseOf,keyOf} from '../../TeleDiskWeb/src/catalog.js'
import {$,esc,ic,check,T} from '../../TeleDiskWeb/src/view.js'
import {mobile} from './mobile.js'
import {native,writeBlock} from './native.js'
import {localFile} from './folder.js'
import {gate,transfer,finishing} from './transfer.js'

async function chooseItems(ask,title,items,upload){
 if(!items.length)throw Error('empty')
 const selection=ask(title,'<label class="check"><input type="checkbox" id="batchAll">'+esc(T('pickAll'))+'</label>'+
   '<div class="batchList">'+items.map((item,k)=>'<label class="check"><input type="checkbox" name="item'+k+'">'+
     ic(item.dir?'dir':'file')+'<bdi>'+esc(item.name)+'</bdi></label>').join('')+'</div>'+
   (upload?check('encrypt','encrypt',false):'')+check('move','move',false),T('next'))
 const all=$('#batchAll'),list=$('.batchList'),boxes=[...list.querySelectorAll('input')],ok=$('#dialog button.primary')
 ok.disabled=true
 all.onchange=()=>{for(const box of boxes)box.checked=all.checked;ok.disabled=!all.checked}
 list.onchange=()=>{
   const count=boxes.filter(b=>b.checked).length
   all.indeterminate=count>0&&count<boxes.length;all.checked=count===boxes.length;ok.disabled=!count
 }
 const result=await selection
 return {selected:items.filter((_,k)=>result['item'+k]),move:!!result.move,encrypt:!!result.encrypt}
}

function tree(index,selected){
 const rows=[]
 function add(n,path,depth){
   if(depth>64||rows.length>=10000)throw Error('invalid')
   const dir=n.type==='dir'
   rows.push({dir,path,n})
   if(dir)for(const sub of index.list(n.path))add(sub,path+'/'+baseOf(sub.path),depth+1)
 }
 for(const item of selected)add(item.n,item.name,0)
 return rows
}

export async function batch(d,folder,controller,{ask,choices,phrase,update}){
 const signal=controller.signal
 const upload=await choices('Android ⇄ TeleDisk',[['toDisk','upload'],['toDevice','download']],mobile('batchHelp'))==='toDisk'
 try{
   const local=JSON.parse(await native('batchPick'))
   const items=upload?local.items:d.index.list(folder).map(n=>({n,name:baseOf(n.path),dir:n.type==='dir'}))
   const route=upload?local.name+' → TeleDisk '+folder:'TeleDisk '+folder+' → '+local.name
   const {selected,move,encrypt}=await chooseItems(ask,route,items,upload)
   const rows=upload?JSON.parse(await native('batchScan',JSON.stringify(selected.map(i=>i.key)))):tree(d.index,selected)
   if(!rows.length)throw Error('invalid')
   const paths=new Set(),existing=new Set(local.items.map(i=>i.name.toLowerCase()))
   for(const row of rows){
     row.full=row.path.split('/').reduce(child,folder)
     const key=keyOf(row.full)
     if(paths.has(key)||(upload?d.index.get(row.full):existing.has(row.path.split('/')[0].toLowerCase())))throw Error('nameCollision')
     paths.add(key)
   }
   const locked=!upload&&rows.some(r=>r.n.parts?.some(p=>p.seal))
   const pass=encrypt||locked?await phrase(T('phrase'),encrypt):''
   const direction=upload?'upload':'download',hashes=[]
   const index=d.index
   await transfer(direction,controller,async()=>{
     if(upload&&rows.some(r=>r.dir))await d.change(idx=>{
       for(const row of rows)if(row.dir)idx.mkdir(row.full)
     },signal)
     for(const [k,row] of rows.entries()){
       signal.throwIfAborted();await gate()
       const progress=f=>update((k+1)+'/'+rows.length+' · '+row.path,(k+f)/rows.length)
       progress(0)
       if(upload){
         if(row.dir){hashes.push(null);progress(1);continue}
         if(!row.size)await native('batchRead',JSON.stringify({id:row.id,count:0,offset:0,end:true}))
         if(d.index.get(row.full))throw Error('nameCollision')
         await d.upload(localFile(row,signal,'batchRead'),row.full,pass,f=>progress(move?f/2:f),signal)
         const n=d.index.get(row.full)
         if(move)await d.read(n,pass,gate,f=>progress((1+f)/2),signal)
         hashes.push(n.sha256)
       }else{
         try{
           if(!row.dir){
             await native('begin')
             await d.read(row.n,pass,writeBlock,progress,signal)
             await native('ready')
           }
           signal.throwIfAborted()
           await native('batchWrite',JSON.stringify({dir:row.dir,path:row.path}))
         }finally{if(!row.dir)await native('discard')}
       }
       progress(1)
     }
   })
   if(move){
     signal.throwIfAborted()
     await ask(T('move')+' · '+selected.length,'<p>'+esc(route)+'</p><p>'+esc(upload?mobile('removeLocal'):T('remove')+' · TeleDisk')+'</p>'+
       '<ul>'+selected.map(i=>'<li><bdi>'+esc(i.name)+'</bdi></li>').join('')+'</ul>',upload?T('confirm'):T('remove'))
     await transfer(direction,controller,async()=>{
       await gate();signal.throwIfAborted()
       if(upload){
         if(!d.opened||await d.remote.latest(true)!==d.head)throw Error('conflict')
         signal.throwIfAborted();finishing()
         await native('batchRemove',JSON.stringify(hashes))
       }else{
         await native('batchVerify')
         if(d.index!==index)throw Error('conflict')
         await d.change(idx=>{for(const item of selected)idx.remove(item.n.path)},signal)
       }
     })
   }
 }finally{
   d.pending=null
   await native('batchClose')
 }
}
