import test from 'node:test'
import assert from 'node:assert/strict'
import {ownedChannels} from '../src/channels.js'
const dialog=(id,topMessage=42)=>({_: 'dialog',peer:{_: 'peerChannel',channelId:id},topMessage})
const channel=id=>({_: 'channel',id,creator:true,broadcast:true,title:'TeleDisk',accessHash:11})
const blank={_: 'messages.dialogs',users:[],chats:[],dialogs:[],messages:[]}
const scan=async(call,signal)=>Array.fromAsync(ownedChannels({call},signal))
test('Archived channels, pinned chats, duplicate peers and a deleted last user across pages',async()=>{
 let page=0
 const got=await scan(async q=>{
  assert.equal(q.folderId,undefined)
  assert(q.hash.isZero())
  if(page++===0)return {...blank,_:'messages.dialogsSlice',count:101,
    dialogs:[{...dialog(1),pinned:true},dialog(2),{_: 'dialog',peer:{_: 'peerUser',userId:10},topMessage:38}],
    chats:[channel(1),{...channel(2),creator:false}],users:[{_: 'user',id:10,deleted:true}],
    messages:[{peerId:dialog(1).peer,id:42,date:500},{peerId:dialog(2).peer,id:42,date:100}]}
  assert.equal(q.excludePinned,true)
  assert.equal(q.offsetPeer.channelId,2)
  assert.equal(q.offsetDate,100)
  return {...blank,dialogs:[dialog(1),dialog(3)],chats:[channel(1),channel(3)]}
 })
 assert.deepEqual(got.map(c=>c.channelId),[1,3])
})
test('Refuse incomplete channel metadata, incomplete pagination and a repeated cursor',async()=>{
 for(const d of [{dialogs:[dialog(4)]},{dialogs:[dialog(4)],chats:[{...channel(4),min:true}]},
 {_: 'messages.dialogsNotModified'},{_: 'messages.dialogsSlice',dialogs:[dialog(4)],chats:[channel(4)]},
 {_: 'messages.dialogsSlice',dialogs:[dialog(4)],chats:[channel(4)],messages:[{peerId:dialog(4).peer,id:42,date:42}]}]){
   let n=0
   await assert.rejects(scan(async()=>{assert(++n<=2);return {...blank,...d}}),/channelRead/)
 }
})
test('Abort never opens another page or proposes a new channel',async()=>{
 const ctrl=new AbortController()
 ctrl.abort()
 await assert.rejects(scan(()=>assert.fail(),ctrl.signal),{name:'AbortError'})
})
