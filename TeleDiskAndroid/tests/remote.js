export class TelegramDisk {
  static async connect(id,hash,qr,password,signal,phone,code){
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
  owner='42_7'
  label='Demo'
  docs=[]
  blocks=[]
  async opening(signal,wait,run){return run()}
  async locate(confirm){if(window.confirmChannel)await confirm()}
  async check(){}
  async close(){}
  async latest(head){
    const id=this.docs.length
    return head?id:id?{id,data:this.docs.at(-1)}:null
  }
  async recent(){return this.docs.map((_,i)=>this.docs.length-i).slice(0,2)}
  async save(doc){return this.docs.push(structuredClone(doc))}
  async put(chunk){
    if(window.holdNext){window.holdNext=false;await new Promise(r=>window.releaseTest=r)}
    if(window.breakNext){window.breakNext=false;throw Error('network timeout')}
    return this.blocks.push(chunk)
  }
  async segment(pt,pos,length){return this.blocks[pt.msgId-1].slice(pos,pos+length)}
  async *get(pt){yield this.blocks[pt.msgId-1]}
}
