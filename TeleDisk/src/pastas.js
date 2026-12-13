'use strict';
// Apenas canais de pastas criados pela aplicação e escolhidos através das definições.
// Uma eliminação local conserva os originais e o manifesto de todas as partes.
const {keyOf,parentOf,baseOf,norm,assertPath,suffixPath,validateRef,tagParte:tag}=require('./index-store');
const {nomeSeguro,caminhoLivre,PASTA_RAIZ}=require('./sync');

const WAIT=10*60*1000;
const same=(a,b)=>keyOf(a)===keyOf(b);
class Pastas {
  constructor(engine){
    this.e=engine;
    this.pendentes=new Set();
    this._criando=new Map();
    this._timer=null;
  }
  get index(){return this.e.index}
  get tg(){return this.e.tg}
  log(...args){this.e.log?.(...args)}
  mapa(){return this.index.meta.pastas??={}}
  topo(p){
    const seg=norm(p).split('/')[1];
    if(!seg||same('/'+seg,PASTA_RAIZ))return null;
    return '/'+seg;
  }
  entrada(top){return top?this.index.meta.pastas?.[keyOf(top)]||null:null}
  porCanal(id){return Object.values(this.index.meta.pastas||{}).find(x=>String(x.ref?.id)===String(id))||null}
  _preservarCanal(folder){
    // Não se perde o identificador do canal antigo ao reutilizar o nome da pasta.
    const old=folder.path;
    for(let i=1;;i++){
      const dest=suffixPath(old,' (canal '+folder.ref.id+(i===1?'':' '+i)+')',true);
      if(this.index.get(dest)||this.entrada(dest))continue;
      this.mapa()[keyOf(dest)]={...folder,path:dest,off:true,at:Date.now()};
      return;
    }
  }
  _enabled(){return !this.e.closed&&!this.e._parando&&this.e.config?.folderChannels!==false}
  async canalPara(p){
    const top=this.topo(p);
    if(!top||same(p,top)||this.index.get(top)?.type!=='dir'||!this._enabled())return null;
    const existing=this.entrada(top);
    const folder=existing&&!existing.off?existing:await this._criar(top);
    validateRef(folder.ref);
    if(this.tg.validarCanalPasta)await this.tg.validarCanalPasta(folder.ref);
    if(!this._enabled()||this.entrada(top)?.off||this.entrada(top)?.ref.id!==folder.ref.id||
       this.index.get(top)?.type!=='dir')throw Error('A pasta foi alterada durante o envio.');
    return folder.ref;
  }
  _criar(top){
    const key=keyOf(top);
    if(this._criando.has(key))return this._criando.get(key);
    const request=(async()=>{
      const active=this.entrada(top);
      if(active&&!active.off)return active;
      const prior=this.index.get(top);
      if(!this._enabled()||prior?.type!=='dir')throw Error('Pasta indisponível.');
      // Uma pasta nova com o mesmo nome não ganha acesso automático ao canal anterior.
      const title=baseOf(prior.path);
      const ref=await this.tg.criarCanal(title);
      if(validateRef(ref).type!=='channel')throw Error('O Telegram não devolveu um canal.');
      const current=this.index.get(top);
      const off=!this._enabled()||current!==prior||current?.type!=='dir';
      const folder={path:prior.path,title,ref,lastId:0,at:Date.now(),off};
      const latest=this.entrada(top);
      if(latest&&String(latest.ref.id)!==String(ref.id)){
        if(!latest.off){
          this._preservarCanal(folder);this.index.changed();
          throw Error('A pasta já foi associada por outro dispositivo.');
        }
        this._preservarCanal(latest);
      }
      this.mapa()[key]=folder;
      this.index.changed();
      if(off)throw Error('A pasta mudou durante a criação do canal. O canal criado foi desligado.');
      this.log('Canal privado criado para '+folder.path+'.');
      return folder;
    })().finally(()=>this._criando.delete(key));
    this._criando.set(key,request);return request;
  }

  aoCriarPasta(p) {
    const top=this.topo(p);
    if(top&&this._enabled()){
      this.pendentes.add(top);this._agendar();
    }
  }
  aoMover(from,to,copy){
    const src=this.topo(from),dst=this.topo(to);
    const source=this.entrada(src),target=this.entrada(dst),node=this.index.get(to);
    if(dst&&same(to,dst)&&target&&target!==source&&!target.off){
      target.off=true;target.at=Date.now();this.index.changed();
    }
    if(!copy&&source&&!source.off&&same(from,src)){
      if(dst&&same(to,dst)&&node?.type==='dir'){
        if(target&&target!==source)this._preservarCanal(target);
        delete this.mapa()[keyOf(src)];
        source.path=node.path;source.title=baseOf(node.path);source.at=Date.now();
        this.mapa()[keyOf(dst)]=source;
        this.index.changed();
        // Não alterar um canal se a gravação local tiver falhado ou sido revertida.
        Promise.resolve().then(async()=>{
          if(!this._enabled()||this.entrada(dst)!==source||source.off)return;
          await this.tg.renomearCanal(source.ref,source.title);
          this.log('Canal renomeado para '+source.title+'.');
        }).catch(err=>this.log('Não foi possível renomear o canal.',err.errorMessage||err.message));
        return;
      }
      source.off=true;source.at=Date.now();this.index.changed();
    }
    if(dst&&this.index.get(dst)?.type==='dir')this.aoCriarPasta(dst);
  }
  antesDeApagar(p){
    const top=this.topo(p),folder=this.entrada(top);
    if(!folder||!same(p,top)||folder.off||this.index.get(p)?.type!=='dir')return false;
    folder.off=true;folder.at=Date.now();this.index.changed();
    this.log('A pasta '+top+' pode ser recuperada na reciclagem. Os originais foram preservados.');
    return true;
  }
  _agendar(){
    clearTimeout(this._timer);
    this._timer=setTimeout(()=>{
      if(!this._enabled())return;
      const run=()=>this.processarPendentes();
      (this.e._serial?this.e._serial(run):run()).catch(err=>this.log(err.message));
    },8000);
    this._timer.unref?.();
  }
  async processarPendentes(){
    for(const top of [...this.pendentes]){
      if(!this._enabled())break;
      this.pendentes.delete(top);
      if(this.index.get(top)?.type!=='dir')continue;
      const folder=this.entrada(top);
      if(folder&&!folder.off)continue;
      try{await this._criar(top)}
      catch(err){
        if(this.index.get(top)?.type==='dir')this.pendentes.add(top);
        this.log('A criação do canal ficou pendente.',err.errorMessage||err.message);
      }
    }
  }

  async importar(){
    const known=this.index.usedTags(),counters=new Map();
    let total=0;
    for(const folder of Object.values(this.index.meta.pastas||{})){
      if(!this._enabled())break;
      if(folder.off||this.index.get(folder.path)?.type!=='dir')continue;
      const active=()=>this._enabled()&&!folder.off&&this.entrada(folder.path)===folder&&this.index.get(folder.path)?.type==='dir';
      const key='c'+folder.ref.id+':', groups=new Map();
      let largest=folder.lastId||0,firstPending=Infinity,added=0;
      const add=(dest,items)=>{
        // Uma legenda antiga pode conter uma sequência de pastas que entretanto
        // passou a incluir um ficheiro. Mantém esse ficheiro e cria um ramo livre.
        let dir=folder.path;
        for(const name of dest.slice(folder.path.length+1).split('/').slice(0,-1)){
          const original=dir+'/'+name;
          dir=original;
          for(let i=2;this.index.get(dir)?.type==='file';i++)dir=suffixPath(original,' ('+i+')',true);
        }
        try{dest=assertPath(dir+'/'+baseOf(dest))}
        catch{dest=folder.path+'/'+baseOf(dest)}
        this.index.mkdirp(parentOf(dest),true);
        const parts=items.map(({msg,info})=>({msgId:msg.id,size:info.size,chat:folder.ref,dono:false,...(info.thumb?{thumb:info.thumb}:{})}));
        this.index.putFile(caminhoLivre(this.index,dest,counters),{
          size:parts.reduce((sum,pt)=>sum+pt.size,0),parts,mtime:items[0].msg.date*1000||Date.now()
        });
        for(const part of parts)known.add(tag(part));
        added++;total++;
      };
      for await(const {msg,info} of this.tg.varrerCanal(folder.ref,folder.lastId||0)){
        if(!active())break;
        largest=Math.max(largest,msg.id);
        if(!info||known.has(key+msg.id))continue;
        const caption=String(msg.message||'');
        // Os envios do TeleDisk são publicados por manifesto. Não criar cópias
        // desencriptadas ou ficheiros parciais a partir das partes avulsas.
        if(/^TeleDisk \d+\/\d+$/.test(caption))continue;
        let dest=folder.path+'/'+nomeSeguro(info.name,'ficheiro_'+msg.id);
        if(caption.startsWith('📁 ')){
          if(Date.now()-msg.date*1000<WAIT){firstPending=Math.min(firstPending,msg.id);continue}
          const match=caption.match(/ \(parte (\d+)\/(\d+)\)$/);
          const original=norm(caption.slice('📁 '.length,match?.index).trim());
          const relative=original.split('/').slice(2);
          if(relative.length)dest=folder.path+'/'+relative.map(s=>nomeSeguro(s)).join('/');
          if(match){
            const pos=Number(match[1]),count=Number(match[2]);
            if(!Number.isSafeInteger(count)||!Number.isSafeInteger(pos)||pos<1||pos>count||count>100000)continue;
            const k=keyOf(dest);
            const group=groups.get(k)||{dest,count,items:new Map()};
            if(group.count!==count||group.items.has(pos))group.ambiguous=true;
            group.items.set(pos,{msg,info});groups.set(k,group);continue;
          }
        }
        add(dest,[{msg,info}]);
      }
      if(!active())continue;
      for(const group of groups.values()){
        if(group.ambiguous||group.items.size!==group.count){
          // Se a parte em falta for mais antiga do que as visíveis, avançar o cursor
          // até à primeira visível impediria recuperá-la na próxima leitura.
          firstPending=Math.min(firstPending,(folder.lastId||0)+1);
          this.log('Ficheiro com partes em falta ou repetidas. Mantido pendente.',group.dest);
          continue;
        }
        add(group.dest,Array.from({length:group.count},(_,i)=>group.items.get(i+1)));
      }
      const cursor=Math.max(folder.lastId||0,Math.min(largest,firstPending-1));
      if(cursor!==folder.lastId){folder.lastId=cursor;this.index.changed()}
      if(added)this.log('Ficheiros importados para '+folder.path+': '+added+'.');
    }
    return total;
  }
  reativar(key){
    const folder=this.index.meta.pastas?.[key];
    if(!folder?.ref||folder.apagado)throw Error('Canal indisponível.');
    const p=folder.path;
    const existing=this.index.get(p);
    if(existing&&folder.off)throw Error('Já existe um elemento com esse nome.');
    const history=Object.values(this.index.meta.history||{}).reverse().find(h=>!h.restored&&h.kind==='trash'&&same(h.path,p)&&h.nodes[0]?.type==='dir');
    if(history&&!existing)this.index.restore(history.id);
    else this.index.mkdirp(p,true);
    folder.off=false;folder.at=Date.now();
    this.index.changed();return folder;
  }
  lista(){
    const folders=this.index.meta.pastas;
    if(!folders||!Object.keys(folders).length)return [];
    if(this._rev!==this.index.rev||this._nodes!==this.index.nodes||this._size!==this.index.nodes.size){
      const totals=new Map();
      for(const n of this.index.nodes.values())if(n.type==='file'){
        const key='/'+n.path.split('/')[1].toLowerCase();
        totals.set(key,1+(totals.get(key)||0));
      }
      this._totals=totals;this._rev=this.index.rev;this._nodes=this.index.nodes;this._size=this.index.nodes.size;
    }
    return Object.entries(folders).map(([chave,e])=>({chave,path:e.path,title:e.title,off:!!e.off,arquivos:this._totals.get(chave)||0}));
  }
}
module.exports={Pastas,tag};
