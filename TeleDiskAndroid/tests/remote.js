export class TelegramDisk {
  static async connect(){return new TelegramDisk()}
  owner='42_7'
  label='Demo'
  docs=[]
  blocks=[]
  async opening(signal,wait,run){return run()}
  async locate(){}
  async check(){}
  async close(){}
  async latest(head){
    const id=this.docs.length
    return head?id:id?{id,data:this.docs.at(-1)}:null
  }
  async recent(){return this.docs.map((_,i)=>this.docs.length-i).slice(0,2)}
  async save(doc){return this.docs.push(structuredClone(doc))}
  async put(chunk){return this.blocks.push(chunk)}
  async *get(pt){yield this.blocks[pt.msgId-1]}
}
