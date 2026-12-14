import {crypt} from './vault.js'
export class TelegramDisk {
  static async connect(id,hash,qr,password,signal,phone,code){
    if(phone){
      window.phoneRequests=(window.phoneRequests||0)+1
      if(window.codeDelay){
        const seconds=window.codeDelay
        window.codeDelay=0
        throw Object.assign(Error('limited'),{text:'FLOOD_WAIT_%d',seconds})
      }
    }
    if(id===12346){
      await code()
      await code()
      await password()
      await password()
    }
    if(!phone){
      qr('tg://login?token=simulation')
      await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}))
    }
    return new TelegramDisk()
  }
  static async resume(){return new TelegramDisk()}
  async suspend(){window.closedRemote=true}
  owner='42_7'
  label='Demo'
  id='42'
  client={exportSession:async()=>'fixture'}
  constructor(){
    const cloud=window.cloud??={docs:[],blocks:[]}
    this.docs=cloud.docs
    this.blocks=cloud.blocks
  }
  async opening(signal,wait,run){
    if(window.readDelay)await wait(window.readDelay,true)
    return run()
  }
  async locate(confirm){if(window.confirmChannel)await confirm()}
  async check(){}
  async close(){window.cloud=null}
  async latest(head){
    const id=this.docs.length
    if(head)return id
    if(!id)return null
    const saved=this.docs.at(-1)
    if(saved instanceof Uint8Array){
      if(!this.catalogPass)throw Error('key')
      this.protectedIndex=true
      return {id,data:await crypt(saved,this.owner,this.catalogPass,true)}
    }
    return {id,data:saved}
  }
  async recent(){return this.docs.map((_,i)=>this.docs.length-i).slice(0,2)}
  async save(doc){return this.docs.push(this.catalogPass?await crypt(doc,this.owner,this.catalogPass,false):structuredClone(doc))}
  async put(chunk){
    if(window.holdNext){window.holdNext=false;await new Promise(r=>window.releaseTest=r)}
    if(window.breakNext){window.breakNext=false;throw Error('network timeout')}
    window.lastByte=chunk[0]
    return this.blocks.push(chunk)
  }
  async segment(pt,pos,length){
    window.positions?.push(pos)
    if(pos&&window.breakDownload){window.breakDownload=false;throw Error('network timeout')}
    return this.blocks[pt.msgId-1].slice(pos,pos+length)
  }
  async *get(pt){yield this.blocks[pt.msgId-1]}
}
