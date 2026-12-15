const identity=typeof __TELEDISK_ANDROID__!=='undefined'&&__TELEDISK_ANDROID__?{deviceModel:'TeleDisk Android',appVersion:__TELEDISK_ANDROID_VERSION__}:{deviceModel:'TeleDisk Web',appVersion:'1.0.0-beta.14'}
import {openingReads} from './flood.js'
import {ownedChannels} from './channels.js'
import {sealed,crypt} from './vault.js'
import {TelegramClient,MemoryStorage,InputMedia,networkMiddlewares} from '@mtcute/web'
import {hash,utf,decode,BLOCK} from './drive.js'
const MARK='#teledisk-v2',NAME='teledisk-catalog-v2.json'
const marked=f=>(f.bio||'').split(/\s+/).includes(MARK)
const reject=()=>{throw Error('unsafe')}
export class TelegramDisk{
  constructor(client,user){this.client=client;this.user=user;this.label=user.displayName;this.id=String(user.id)}
  static client(apiId,apiHash){
    if(!Number.isSafeInteger(apiId)||apiId<1||apiId>2147483647||!/^[a-f0-9]{32}$/i.test(apiHash))throw Error('invalid')
    const middlewares=[openingReads(()=>client.openingDrive,typeof __TELEDISK_ANDROID__!=='undefined'&&__TELEDISK_ANDROID__),...networkMiddlewares.basic()]
    const client=new TelegramClient({apiId,apiHash,network:{middlewares},storage:new MemoryStorage(),initConnectionOptions:{...identity}})
    return client
  }
  static async signInPhone(client,phone,code,password,abortSignal){
    let sent
    try{
      sent=await client.sendCode({phone,abortSignal})
      if(!sent.phoneCodeHash){
        if(sent.id)return sent
        throw Error('tgQr')
      }
      if(['email_required','firebase','flash_call'].includes(sent.type))throw Error('tgQr')
      for(;;){
        abortSignal.throwIfAborted()
        const raw=(await code(sent.type)).trim()
        const phoneCode=/^[\d\s-]+$/.test(raw)?raw.replace(/[\s-]/g,''):raw
        if(!phoneCode)continue
        try{return await client.signIn({phone,phoneCode,phoneCodeHash:sent.phoneCodeHash,abortSignal})}
        catch(e){
          if(['PHONE_CODE_INVALID','PHONE_CODE_EMPTY'].includes(e.text))continue
          if(['PHONE_CODE_EXPIRED','PHONE_CODE_HASH_EMPTY'].includes(e.text))throw Error('tgExpired')
          throw e
        }
      }
    }catch(e){if(e.text!=='SESSION_PASSWORD_NEEDED')throw e}
    for(;;){
      abortSignal.throwIfAborted()
      const value=await password()
      try{return await client.checkPassword({password:value,abortSignal})}
      catch(e){if(e.text!=='PASSWORD_HASH_INVALID')throw e}
    }
  }
  static async connect(apiId,apiHash,onUrlUpdated,password,abortSignal,phone,code){
    const client=this.client(apiId,apiHash)
    try{
      const user=phone?await this.signInPhone(client,phone,code,password,abortSignal):await client.signInQr({onUrlUpdated,password,abortSignal})
      if(abortSignal.aborted){await client.logOut();abortSignal.throwIfAborted()}
      return new TelegramDisk(client,user)
    }catch(e){await client.destroy().catch(()=>{});throw e}
  }
  static async resume(data,signal){
    const client=this.client(data.apiId,data.apiHash)
    try{
      await client.importSession(data.session)
      signal.throwIfAborted()
      await client.connect()
      const user=await client.getMe()
      signal.throwIfAborted()
      if(String(user.id)!==data.user)throw Error('unsafe')
      return new TelegramDisk(client,user)
    }catch(e){await client.destroy().catch(()=>{});throw e}
  }
  async suspend(){
    this.catalogPass='';this.requestPass=null
    try{await this.client.destroy()}finally{this.saved?.release()}
  }
  async close(){
    this.catalogPass='';this.requestPass=null
    let timer
    try{await Promise.race([this.client.logOut(),new Promise((_,fail)=>timer=setTimeout(()=>fail(Error('disconnect')),10000))])}
    finally{clearTimeout(timer);await this.suspend()}
  }
  async opening(signal,wait,run){
    this.client.openingDrive={signal,wait}
    try{return await run()}finally{delete this.client.openingDrive}
  }
  async locate(allowCreate,signal){
    const found=new Map()
    for await(const peer of ownedChannels(this.client,signal)){
      const full=await this.client.getFullChat(peer)
      if(full.raw.id!==peer.channelId)throw Error('channelRead')
      if(marked(full))found.set(String(full.raw.id),full)
    }
    signal?.throwIfAborted()
    const matches=[...found.values()]
    if(matches.length>1)throw Error('duplicate')
    if(!matches.length&&!await allowCreate())throw Error('cancelled')
    signal?.throwIfAborted()
    this.peer=matches[0]??await this.client.createChannel({title:'TeleDisk',description:'TeleDisk · Private file storage. Keep this channel private. '+MARK})
    this.owner=this.id+'_'+this.peer.raw.id
    if(matches.length)await this.verifyChannel(matches[0])
    else await this.check()
  }
  async check(){await this.verifyChannel(await this.client.getFullChat(this.peer))}
  async verifyChannel(f){
    if(!marked(f)||f.chatType!=='channel'||!f.isCreator||f.raw.left||f.username||f.usernames?.some(x=>x.active)||
      f.full.linkedChatId||f.ttlPeriod||f.membersCount>1||f.adminsCount>1||f.raw.participantsCount>1||
      this.owner!==this.id+'_'+f.raw.id)reject()
    if(f.membersCount!==1){
      const m=await this.client.getChatMembers(f,{limit:2})
      if(m.total!==1||m.length!==1||String(m[0].user.id)!==this.id)reject()
    }
  }
  async catalogs(count){
    const out=[]
    for await(const m of this.client.iterHistory(this.peer,{chunkSize:40})){
      if(m.media?.fileName!==NAME)continue
      if(!m.text.startsWith(MARK+' '+this.owner+' ')||!/^[a-f0-9]{64}$/.test(m.text.split(' ')[2])||m.raw?.editDate)throw Error('corrupt')
      out.push(m);if(out.length===count)break
    }
    return out
  }
  async recent(){return (await this.catalogs(2)).map(m=>m.id)}
  async latest(onlyId=false){
    const [m]=await this.catalogs(1)
    if(onlyId)return m?.id||0
    if(!m)return null
    if(!(m.media.fileSize>0&&m.media.fileSize<=128*BLOCK))throw Error('corrupt')
    const bytes=await this.client.downloadAsBuffer(m.media)
    if(bytes.length!==m.media.fileSize||m.text!==MARK+' '+this.owner+' '+hash(bytes))throw Error('corrupt')
    const locked=sealed(bytes)
    if(!locked&&this.protectedIndex)throw Error('corrupt')
    if(locked&&!this.catalogPass)this.catalogPass=await this.requestPass?.()
    let data
    try{data=locked?await crypt(bytes,this.owner,this.catalogPass,true):JSON.parse(decode(bytes))}
    catch(err){this.catalogPass='';throw err}
    if(locked)this.protectedIndex=true
    if(data.owner!==this.owner)throw Error('corrupt')
    return {id:m.id,data}
  }
  async send(bytes,fileName,caption,abortSignal){
    const msg=await this.client.sendMedia(this.peer,InputMedia.document(bytes,{fileName,fileMime:'application/octet-stream',caption}),{silent:true,abortSignal})
    if(!Number.isSafeInteger(msg.id)||msg.id<1||msg.media?.fileSize!==bytes.length||msg.media?.fileName!==fileName)throw Error('corrupt')
    return msg.id
  }
  async exists(part){
    const [m]=await this.client.getMessages(this.peer,part.msgId)
    return m?.id===part.msgId&&!m.raw?.editDate&&m.media?.fileSize===part.size+(part.seal?16*Math.ceil(part.size/BLOCK):0)
  }
  async put(bytes,signal){
    await this.check()
    return this.send(bytes,'td-'+crypto.randomUUID()+'.bin','',signal)
  }
  async save(doc){
    if(this.protectedIndex&&!this.catalogPass)throw Error('key')
    const bytes=this.catalogPass?await crypt(doc,this.owner,this.catalogPass,false):utf.encode(JSON.stringify(doc))
    if(bytes.length>128*BLOCK||doc.owner!==this.owner)throw Error('limit')
    return this.send(bytes,NAME,MARK+' '+this.owner+' '+hash(bytes))
  }
  async media(pt,signal){
    signal?.throwIfAborted()
    let peer=this.peer
    if(pt.chat){
      const ref=pt.chat
      if(ref.type==='self')peer='me'
      else{
        const target=Number(ref.id)
        if(!Number.isSafeInteger(target))throw Error('invalid')
        peer=ref.type==='channel'?-1000000000000-target:ref.type==='chat'?-target:target
      }
    }
    const [msg]=await this.client.getMessages(peer,pt.msgId)
    const size=pt.size+(pt.seal?16*Math.ceil(pt.size/BLOCK):0)
    if(!msg?.media||msg.media.fileSize!==size)throw Error('corrupt')
    if(msg.raw?.editDate&&!pt.chat)throw Error('corrupt')
    return msg.media
  }
  async *get(pt,signal){
    yield* this.client.downloadAsIterable(await this.media(pt,signal),{abortSignal:signal})
  }
  async segment(pt,pos,length,signal){
    // Read complete aligned Telegram windows, including the short final one.
    // An encrypted block may straddle a 1 MiB boundary because of its GCM tag.
    this.refs??=new WeakMap()
    const size=pt.size+(pt.seal?16*Math.ceil(pt.size/BLOCK):0)
    if(pos<0||length<1||pos+length>size)throw Error('corrupt')
    const bytes=new Uint8Array(length)
    for(let offset=Math.floor(pos/BLOCK)*BLOCK;offset<pos+length;offset+=BLOCK){
      signal?.throwIfAborted()
      for(let attempt=0;;attempt++){
        let ref=this.refs.get(pt)
        if(!ref||ref.until<Date.now()){
          ref={media:await this.media(pt,signal),until:Date.now()+120000};this.refs.set(pt,ref)
        }
        try{
          const first=Math.max(pos,offset),last=Math.min(pos+length,offset+BLOCK)
          const start=Math.floor(first/1024)*1024
          const limit=Math.ceil((last-start)/1024)*1024
          const data=await this.client.downloadChunk({location:ref.media,dcId:ref.media.dcId,offset:start,limit,abortSignal:signal})
          if(data.length<last-start)throw Error('corrupt')
          bytes.set(data.subarray(first-start,last-start),first-pos)
          break
        }catch(e){
          if(attempt||!/^FILE_REFERENCE/.test(e.text||''))throw e
          this.refs.delete(pt)
        }
      }
    }
    return bytes
  }
}
