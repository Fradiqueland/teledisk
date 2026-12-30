const test=require("node:test"),assert=require("node:assert/strict"),crypto=require('node:crypto')
const {TelegramStorage}=require('../src/telegram'),{Api}=require('teleproto'),int=require('big-integer')
const {Socket}=require("node:net")
Socket.prototype.connect=()=>{throw Error('offline test')}
const id=int(33),accessHash=int('-9007199254740997')
const KiB=1024, MiB=1024*KiB
function fixture(t,action){
 const storage=new TelegramStorage({apiId:123,apiHash:'1'.repeat(32)})
 const c=storage.client
 t.after(()=>c.destroy())
 c.session.setDC(2,"192.0.2.3",443)
 storage.peer=new Api.InputPeerChannel({channelId:id,accessHash})
 c.invoke=async r=>{assert.ok(r.getBytes().length);return {chats:[new Api.Channel({id,accessHash,creator:true,broadcast:true})],fullChat:{about:'#teledisk-v2',id,participantsCount:1,adminsCount:1}}}
 const state={storage,parts:[],published:0}
 c.getSender=async dc=>({send:async r=>{
 assert.equal(dc,2)
 const bytes=r.getBytes()
 assert.ok(bytes.length>=r.bytes.length)
 state.parts[r.filePart]=r
 return action?await action(state,r):true
 }})
 c.sendFile=async(p,o)=>{
 state.published++
 state.file=o.file;assert.ok(state.file.getBytes().length)
 return {id:123,peerId:p,media:{document:{size:state.parts.reduce((n,r)=>n+r.bytes.length,0)}}}
 }
 return state
}
test('candidate dependency tree',()=>{
 const lock=require('../package-lock.json').packages
 assert.equal(lock['node_modules/teleproto'].version,require('../package.json').dependencies.teleproto)
 assert.ok(!Object.keys(lock).some(s=>/node_modules\/(websocket|yaeti|telegram)$/.test(s)))
})
for(const size of [1,512*KiB,512*KiB+1,10*MiB,10*MiB+1,21*MiB+3]){
 test('TL part serialization + reconstruct '+size,async t=>{
  const data=crypto.randomBytes(size),state=fixture(t),progress=[]
  const result=await state.storage.uploadFile(data,'demo.bin','',n=>progress.push(n))
  assert.equal(result.size,size)
  assert.equal(progress.at(-1),1)
  assert.equal(state.published,1)
  const big=size>10*MiB
  assert.ok(state.file instanceof (big?Api.InputFileBig:Api.InputFile))
  assert.equal(state.file.parts,Math.ceil(size/(512*KiB)))
  assert.ok(state.parts.every((r,i)=>r.filePart===i && String(r.fileId)===String(state.file.id) && (big?r instanceof Api.upload.SaveBigFilePart && r.fileTotalParts===state.file.parts:r instanceof Api.upload.SaveFilePart)))
  if(!big) assert.equal(state.file.md5Checksum,crypto.createHash('md5').update(data).digest('hex'))
  assert.ok(data.equals(Buffer.concat(state.parts.map(r=>r.bytes))))
 })
}
for (const [title,action,pattern] of [
 ['cancel',state=>{state.storage._closed=true;return true},/cancelada/],
 ['missing confirmation',()=>false,/bloco/],
 ['wait',()=>{throw Object.assign(Error('FLOOD_WAIT_26'),{seconds:26})},/FLOOD_WAIT_26/],
 ['lost connection',()=>{throw Error('offline')},/offline/]
])test(title+' prevents publish',async t=>{
 const state=fixture(t,action)
 await assert.rejects(state.storage.uploadFile(Buffer.alloc(3*MiB),'example.bin',''),pattern)
 assert.equal(state.published,0);assert.ok(state.parts.length<=4)
})

test('Teleproto round-trips the former StringSession format without a connection',async()=>{
 const {StringSession}=require('teleproto/sessions')
 for(const ip of ['192.0.2.3','2001:db8::1','203.0.113.55']){
  const encoded=Buffer.from(ip)
  const legacy='1'+Buffer.concat([Buffer.from([2,0,encoded.length]),encoded,Buffer.from([1,187]),crypto.randomBytes(256)]).toString('base64')
  const s=new StringSession(legacy)
  await s.load()
  assert.ok(s.save()===legacy)
 }
})
