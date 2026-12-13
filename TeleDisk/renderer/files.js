'use strict';
(()=>{
 let session={},current;
 const $=id=>document.getElementById(id);
 function render({call,tx:t,toast,esc,icon,btn,s}){
  if(session.id!==s.active)session={id:s.active,path:'/',q:'',offset:0};
  const here=session;
  const content=$('content'),area=document.createElement('div');
  area.id='explorer';content.replaceChildren(area);
  const live=()=>area.isConnected&&session===here;
  const labels={
    upload:t('Enviar ficheiros','Upload files','Subir archivos'),mkdir:t('Nova pasta','New folder','Nueva carpeta'),
    refresh:t('Atualizar','Refresh','Actualizar'),download:t('Guardar como','Save as','Guardar como'),
    verify:t('Verificar','Verify','Verificar'),rename:t('Mudar nome','Rename','Renombrar'),
    copy:t('Copiar','Copy','Copiar'),move:t('Mover','Move','Mover'),cancel:t('Cancelar','Cancel','Cancelar'),
    trash:t('Para a reciclagem','Move to trash','A la papelera'),root:t('Os meus ficheiros','My files','Mis archivos'),
    prev:t('Anterior','Previous','Anterior'),next:t('Seguinte','Next','Siguiente'),save:t('Guardar','Save','Guardar'),
    folder:t('Pasta','Folder','Carpeta'),sealed:t('Cifrado','Encrypted','Cifrado'),
    search:t('Procurar nesta pasta','Search this folder','Buscar en esta carpeta')
  };
  const button=(op,ic='',kind='',label=labels[op])=>btn('fs-'+op,label,ic,kind);
  const send=(op,x={})=>call('files',{path:here.path,op,...x});
  let data,request=0,timer,selected,editor,busy=false,invalid=false;
  const showError=err=>{if(live()&&!err.stale){$('fsError').hidden=false;$('fsError').textContent=err.message}};
  area.innerHTML='<div class="actions fsToolbar">'+button('upload','cloud','primary')+button('mkdir','plus')+button('refresh','sync')+
   '</div><section class="fsPanel"><div class="spread fsPath"><div id="crumbs"></div><input id="fsFilter" type="search" maxlength="255" aria-label="'+labels.search+'" placeholder="'+labels.search+'" autocomplete="off"></div>'+
   '<div id="fsClip" hidden></div><div id="fsError" role="alert" hidden></div><div id="fsEdit"></div><div id="fsSelected"></div>'+
   '<div id="fsResult" role="status"></div><div id="fsItems" aria-live="polite"></div><div id="fsPager" class="spread"></div></section><div id="fsProgress"></div>';
  const filter=$('fsFilter');filter.value=here.q;
  filter.setAttribute('aria-keyshortcuts','Control+F Meta+F');
  filter.title=labels.search+' · '+(s.platform==='darwin'?'⌘ F':'Ctrl+F');
  area.querySelector('[data-action="fs-refresh"]').setAttribute('aria-keyshortcuts','F5');
  function pathbar(){
   const bits=here.path.split('/').filter(Boolean);
   $('crumbs').innerHTML=[labels.root,...bits].map((n,i)=>button('crumb-'+i,i?'':'folder','',esc(n))).join('<span aria-hidden="true">›</span>');
   const clip=here.clip;
   $('fsClip').hidden=!clip;
   $('fsClip').innerHTML=clip?'<strong>'+labels[clip.op]+' · '+esc(clip.name)+'</strong><div class="actions">'+button('paste','check','primary',clip.op==='copy'?t('Copiar aqui','Copy here','Copiar aquí'):t('Mover para aqui','Move here','Mover aquí'))+button('cancel')+'</div>':'';
  }
  function lock(){
   for(const b of area.querySelectorAll('button,input'))b.disabled=busy;
   area.setAttribute('aria-busy',String(busy));
  }
  function select(n){
   selected=n;editor=null;$('fsEdit').replaceChildren();$('fsResult').replaceChildren();
   $('fsSelected').innerHTML=n?'<strong>'+esc(n.name)+'</strong><div class="actions">'+(n.type==='file'?button('download','transfer','primary')+button('verify','check'):'')+button('rename')+button('copy')+button('move')+button('trash','trash','danger')+button('deselect','x','',t('Fechar','Close','Cerrar'))+'</div>':'';
   for(const b of area.querySelectorAll('[data-entry]'))b.setAttribute('aria-pressed',String(b.dataset.entry===n?.path));
  }
  function paint(){
   pathbar();select(null);
   $('fsItems').innerHTML=data.items.map((n,i)=>{
    const dir=n.type==='dir',details=dir?labels.folder:size(n.size)+(n.sealed?' · '+labels.sealed:'');
    return '<div class="fsItem"><button type="button" data-action="fs-item-'+i+'" data-entry="'+esc(n.path)+'" aria-pressed="false">'+icon(dir?'folder':'logs')+'<span>'+esc(n.name)+'</span></button><small>'+details+'</small><small class="fsStamp">'+stamp(n.mtime)+'</small><button type="button" class="fsDots" data-action="fs-more-'+i+'" aria-label="'+t('Opções','Options','Opciones')+' · '+esc(n.name)+'">•••</button></div>';
   }).join('')||'<div class="empty">'+icon('folder')+'<span>'+(here.q?t('Sem resultados nesta pasta.','No matches in this folder.','Sin resultados en esta carpeta.'):t('Pasta vazia. Envia ficheiros ou cria uma pasta.','This folder is empty. Upload files or create a folder.','Carpeta vacía. Sube archivos o crea una carpeta.'))+'</span></div>';
   $('fsPager').innerHTML='<small>'+(data.total?(data.start+1)+'–'+(data.start+data.items.length)+' / ':'')+data.total+'</small><div class="actions">'+(data.start?button('prev'):'')+(data.start+data.items.length<data.total?button('next'):'')+'</div>';
   lock()
  }
  async function load(path=here.path,offset=here.offset,reset=false){
    const seq=++request,q=reset?'':filter.value;
    clearTimeout(timer);
    try{
      const r=await send('list',{path,q,offset});
      if(!live()||seq!==request)return;
      data=r;here.path=r.path;here.offset=r.start;here.q=q;filter.value=q;invalid=false;paint()
    }catch(err){
      if(!live()||seq!==request)return;
      if(path!=='/'&&path===here.path)await load('/',0,true);
      showError(err)
    }
  }
  function edit(op){
    editor=op;const trash=op==='trash';
    $('fsSelected').replaceChildren();
    $('fsEdit').innerHTML='<form><label>'+labels[op]+(trash?' · '+esc(selected.name):'<input required maxlength="255" id="fsName" value="'+esc(op==='rename'?selected.name:'')+'" autocomplete="off">')+'</label>'+
    (trash?'<p>'+t('Podes recuperar este item em Recuperação. O original fica no Telegram.','Restore this item in Recovery. The original stays on Telegram.','Puedes recuperarlo en Recuperación. El original se conserva en Telegram.')+'</p>':'')+
    '<div class="actions"><button type="submit" class="'+(trash?'danger':'primary')+'" data-action="fs-confirm">'+(trash?labels.trash:labels.save)+'</button>'+button('cancel')+'</div></form>';
    $('fsName')?.select();if(trash)area.querySelector('[data-action="fs-confirm"]').focus()
  }
  async function act(op){
    if(busy||!live())return;
    $('fsError').hidden=true;
    if(op==='cancel'||op==='deselect'){
     if(!editor&&op==='cancel')here.clip=null;
     pathbar();select(null);if(invalid)await load();return
    }
    if(op.startsWith('crumb-'))return load('/'+here.path.split('/').filter(Boolean).slice(0,Number(op.slice(6))).join('/'),0,true);
    if(op==='prev'||op==='next')return load(here.path,here.offset+(op==='prev'?-100:100));
    if(op.startsWith('item-')||op.startsWith('more-')){
      const n=data.items[Number(op.slice(5))];
      if(n.type==='dir'&&op.startsWith('item-'))return load(n.path,0,true);
      select(n);$('fsSelected').scrollIntoView({block:'nearest'});return
    }
    if(['mkdir','rename','trash'].includes(op)){
      clearTimeout(timer);request++;
      edit(op);return
    }
    if(op==='copy'||op==='move'){here.clip={op,path:selected.path,name:selected.name,rev:data.rev};select(null);pathbar();return}
    busy=true;lock();clearTimeout(timer);request++;
    const n=selected,rev=data?.rev;
    try{
      let result;
      if(op==='confirm'){
        const name=$('fsName')?.value;
        await send(editor,{path:editor==='mkdir'?here.path:n.path,rev,name});editor=null;
      }else if(op==='paste'){
        const c=here.clip;
        try{await send(c.op,{path:c.path,to:here.path,rev:c.rev})}finally{if(c.rev!==data.rev)here.clip=null}
        here.clip=null
      }else if(op==='verify'||op==='download'){
        const r=await send(op,{path:n.path,rev});if(!live()||!r)return;
        if(op==='verify'){
         const msg=r.verified?t('Integridade confirmada','Integrity verified','Integridad verificada'):t('Leitura concluída. Não há hash original para comparar.','Read complete. No original hash to compare.','Lectura completada. Sin hash original para comparar.');
         $('fsResult').textContent=msg+' · SHA-256 '+r.sha256;
        }else toast(t('Ficheiro guardado','File saved','Archivo guardado'));
        return
      }else{
        result=await send(op,{rev});
        if(op==='upload'&&result)toast(t('Ficheiros enviados','Files uploaded','Archivos enviados')+' · '+result)
      }
      if(live())await load(here.path,op==='upload'||op==='confirm'?0:here.offset,op==='upload'||op==='confirm')
    }catch(err){
      if(live()&&(!editor||invalid))await load();
      showError(err)
    }finally{busy=false;if(live()){lock();if(invalid&&!editor)await load()}}
  }
  area.addEventListener('submit',ev=>{ev.preventDefault();act('confirm').catch(showError)});
  area.addEventListener('click',ev=>{
   const b=ev.target.closest('button[data-action]');
   if(b&&b.type!=='submit')act(b.dataset.action.slice(3)).catch(showError)
  });
  window.fileManager.shortcut=ev=>{
   if(!live()||ev.defaultPrevented||ev.isComposing||ev.repeat||document.querySelector('dialog[open]'))return;
   if(ev.key==='Escape'&&(editor||selected||here.clip)){ev.preventDefault();act('cancel').catch(showError);return}
   if(editor||busy)return;
   if((ev.ctrlKey||ev.metaKey)&&!ev.altKey&&ev.key.toLowerCase()==='f'){
     ev.preventDefault();filter.focus();filter.select()
   }else if(ev.key==='F5'&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey){
     ev.preventDefault();act('refresh').catch(showError)
   }else if(ev.altKey&&ev.key==='ArrowUp'&&here.path!=='/'){
     ev.preventDefault();load(here.path.slice(0,here.path.lastIndexOf('/'))||'/',0,true)
   }else if(ev.key==='Escape'&&ev.target===filter&&filter.value){
     ev.preventDefault();filter.value='';load(here.path,0,true)
   }
  };
  filter.oninput=()=>{clearTimeout(timer);request++;timer=setTimeout(()=>{if(live()&&!busy)load(here.path,0)},140)};
  current=state=>{
    if(!live())return;
    const jobs=state.activity||[];
    $('fsProgress').innerHTML=jobs.length?'<div class="notice">'+esc(jobs[0].name)+' · '+size(jobs[0].done||0)+' / '+size(jobs[0].total||0)+'<span>'+t('Controlos em Unidade','Controls in Drive','Controles en Unidad')+'</span></div>':'';
    if(data&&state.revision!==undefined&&state.revision!==data.rev){
      if(busy||editor||selected)invalid=true;else load();
    }
  };
  current(s);return load()
 }
 window.fileManager={render,update(s){current?.(s)}};
 document.addEventListener('keydown',ev=>window.fileManager.shortcut?.(ev));
})();
