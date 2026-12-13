import Long from 'long'

// Read channel records directly. An unrelated deleted account can have no
// access hash, and some dialogs have no peer entry at all. Neither is a
// reason to dereference a user, nor evidence that our channel is missing.
export async function* ownedChannels(client,signal){
  const cursors=new Set(),seen=new Set()
  let offsetPeer={_:'inputPeerEmpty'},offsetId=0,offsetDate=0,excludePinned=false
  for(;;){
    signal?.throwIfAborted()
    const page=await client.call({_: 'messages.getDialogs',offsetPeer,offsetDate,offsetId,
      excludePinned,limit:100,hash:Long.ZERO},{abortSignal:signal})
    if(!['messages.dialogs','messages.dialogsSlice'].includes(page._))throw Error('channelRead')
    const chats=new Map(page.chats.map(c=>[c.id,c]))
    const dialogs=page.dialogs.filter(d=>d._==='dialog')
    for(const {peer} of dialogs){
      if(peer._!=='peerChannel'||seen.has(peer.channelId))continue
      const c=chats.get(peer.channelId)
      if(!c)throw Error('channelRead')
      if(c._!=='channel'||c.title!=='TeleDisk'||!c.broadcast||!c.creator)continue
      if(!c.accessHash||c.min)throw Error('channelRead')
      seen.add(c.id)
      yield {_: 'inputPeerChannel',channelId:c.id,accessHash:c.accessHash}
    }
    if(page._==='messages.dialogs'||!dialogs.length)return
    // A slice can contain pinned dialogs, folders and several messages
    // with the same id. Match the peer as well as the message id.
    const next=dialogs.filter(d=>!d.pinned)
    if(!next.length&&!excludePinned){excludePinned=true;continue}
    let advanced=false
    for(const {peer,topMessage} of next.reverse()){
      const key=peer._==='peerChannel'?'channelId':peer._==='peerChat'?'chatId':'userId'
      const msg=page.messages.find(m=>m.id===topMessage&&m.peerId?._===peer._&&m.peerId[key]===peer[key])
      if(!msg?.date)continue
      const cursor=[key,peer[key],topMessage,msg.date].join('/')
      if(cursors.has(cursor))break
      if(key==='channelId'){
        const c=chats.get(peer.channelId)
        if(!c?.accessHash||c.min)continue
        offsetPeer={_: 'inputPeerChannel',channelId:c.id,accessHash:c.accessHash}
      }else if(key==='chatId')offsetPeer={_: 'inputPeerChat',chatId:peer.chatId}
      else{
        const u=page.users.find(u=>u.id===peer.userId)
        if(!u?.self&&(!u?.accessHash||u.min))continue
        offsetPeer=u.self?{_: 'inputPeerSelf'}:{_: 'inputPeerUser',userId:u.id,accessHash:u.accessHash}
      }
      cursors.add(cursor)
      offsetId=topMessage;offsetDate=msg.date;excludePinned=true;advanced=true
      break
    }
    // Never propose creating a new channel after an incomplete search.
    if(!advanced)throw Error('channelRead')
  }
}

