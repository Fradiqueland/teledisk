import {languages,t,labels} from './i18n.js'
import {createElement,FolderOpen,Folder,File,FileText,FileImage,FileMusic,FileVideo,FileArchive,Clock3,Trash2,History,Settings2,Users,LogOut,CloudUpload,FolderPlus,ArrowRight,ArrowLeft,ArrowUpRight,ArrowDownToLine,Plus,Ellipsis,Globe2,LockKeyhole,ShieldCheck,Send,RefreshCw,Search,Menu,X,ChevronRight,Copy,Move,Eye,PenLine,RotateCcw,Unlink,FolderSync,Check,KeyRound,HardDrive,ChartNoAxesColumn,Mail,Layers,ArrowUp,Sun,ScanLine} from 'lucide'
const icons={files:FolderOpen,dir:Folder,file:File,pdf:FileText,image:FileImage,audio:FileMusic,video:FileVideo,zip:FileArchive,recent:Clock3,trash:Trash2,version:History,settings:Settings2,admin:Users,logout:LogOut,upload:CloudUpload,folder:FolderPlus,next:ArrowRight,back:ArrowLeft,external:ArrowUpRight,download:ArrowDownToLine,add:Plus,more:Ellipsis,language:Globe2,password:LockKeyhole,security:ShieldCheck,connect:Send,refresh:RefreshCw,search:Search,menu:Menu,cancel:X,chev:ChevronRight,copy:Copy,move:Move,preview:Eye,rename:PenLine,restore:RotateCcw,disconnect:Unlink,sync:FolderSync,save:Check,key:KeyRound,disk:HardDrive,stats:ChartNoAxesColumn,email:Mail,layers:Layers,up:ArrowUp,sun:Sun,qr:ScanLine}
const cache={}
export function ic(k){return cache[k]??=createElement(icons[k]||File,{width:19,height:19,'stroke-width':1.8,'aria-hidden':true}).outerHTML}
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const $=s=>document.querySelector(s)
export let lang='en',allowed=Object.keys(languages)
try{lang=localStorage.getItem('td-language')||'en'}catch{}
export function language(v,langs=allowed){
  allowed=langs;lang=allowed.includes(v)?v:allowed.includes('en')?'en':allowed[0]
  document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr'
  try{localStorage.setItem('td-language',lang)}catch{ /* Private browsing can disable persistence. */ }
}
export const T=k=>t(k,lang)
export const logo=`<div class="logo"><img src="assets/icon.svg" alt="" width="38" height="38">TeleDisk</div>`
export const langs=()=>`<label class="langs">${ic('language')}<select id="lang" aria-label="${T('language')}">${allowed.map(l=>`<option value="${l}" ${lang===l?'selected':''}>${languages[l]}</option>`).join('')}</select></label>`
export const btn=(act,key=act,icon='',cls='',val='')=>`<button type="button" class="${cls}" data-act="${act}" data-val="${esc(val)}" title="${esc(T(key))}" aria-label="${esc(T(key))}">${icon?ic(icon):''}${cls.includes('square')?'':esc(T(key))}</button>`
export const field=(name,label=name,type='text',value='',extra='required')=>`<label class="field"><span>${esc(T(label))}</span><input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`
export const check=(name,label,on)=>`<label class="check"><input type="checkbox" name="${name}" ${on?'checked':''}>${esc(T(label))}</label>`
export const opt=(name,list,value)=>`<select name="${name}" aria-label="${esc(T(name))}">${list.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(l)}</option>`).join('')}</select>`
export const submit=(text='save')=>`<button type="submit" class="primary">${esc(T(text))} ${ic('next')}</button>`
export const date=s=>new Date(Number(s)).toLocaleDateString(lang,{day:'numeric',month:'short',year:'numeric'})
export function bytes(n){
  let i=0;while(n>=1024&&i<4){n/=1024;i++}
  return n.toLocaleString(lang,{maximumFractionDigits:1})+' '+['B','KiB','MiB','GiB','TiB'][i]
}
export const art=`<div class="art" aria-hidden="true"><svg viewBox="0 0 480 326" fill="none">
<defs><linearGradient id="body" x1=".2" y1=".1" x2=".8" y2="1"><stop stop-color="#9ee8c3"/><stop offset="1" stop-color="#3eab85"/></linearGradient><linearGradient id="flap" x1=".5" y1="0" x2=".5" y2="1"><stop stop-color="#d8f59c"/><stop offset="1" stop-color="#a8e792"/></linearGradient><filter id="shadow" x="-50%" y="-50%" width="200%" height="220%"><feDropShadow dx="1" dy="15" stdDeviation="11" flood-color="#062e25" flood-opacity=".24"/></filter></defs>
<g stroke="#89c5ab" opacity=".34"><ellipse cx="239" cy="240" rx="191" ry="66"/><ellipse cx="239" cy="240" rx="222" ry="80"/><ellipse cx="239" cy="240" rx="162" ry="53"/></g>
<path d="M44 144q-15-57 43-52c47 4-1 57-9 19-10-50 74-64 128-29M316 115q95-22 92-85" stroke="#addec8" stroke-width="2" stroke-dasharray="5 6" stroke-linecap="round"/>
<g transform="rotate(-7 236 176)" filter="url(#shadow)"><path d="M117 104a15 15 0 0 1 15-15h67l24 24h126a16 16 0 0 1 16 16v114a19 19 0 0 1-19 19H139a22 22 0 0 1-22-22Z" fill="url(#body)"/>
<g transform="rotate(-9 184 143)"><rect x="148" y="67" width="114" height="136" rx="12" fill="#fdfcf4"/><rect x="163" y="82" width="84" height="69" rx="6" fill="#abd9f5"/><circle cx="222" cy="100" r="10" fill="#fff2c3"/><path d="m163 132 28-28 28 30 13-14 15 16v15h-84Z" fill="#2b8876"/><path d="m163 146 24-18 21 14 20-15 19 17v7h-84Z" fill="#76c9a1"/></g>
<g transform="rotate(17 282 116)"><rect x="233" y="46" width="104" height="132" rx="12" fill="#fffdf8"/><rect x="249" y="63" width="38" height="8" rx="4" fill="#6dc5a0"/><path d="M249 88h72m-72 13h72m-72 13h54" stroke="#cbdbd4" stroke-width="5" stroke-linecap="round"/></g>
<path d="M120 245l21-86q3-14 18-14h215q17 0 14 17l-23 88q-3 14-20 14H138q-22 0-18-19Z" fill="url(#flap)"/><path d="M144 154q4-9 16-9h214q12 0 14 10" stroke="#e6ffcb" stroke-width="3"/>
<path d="m222 201 53-22q7-3 6 3l-9 43q-1 5-7 2l-18-13 20-22-26 18-18-5q-6-2-1-4Z" fill="#226854"/></g>
<g transform="rotate(12 365 59)"><path d="m344 50 82-35-20 63-24-17-16 12-3-16Z" fill="#f8fff3"/><path d="m363 57 63-42-44 46-16 12Z" fill="#91d3bc"/><path d="m366 73 9-17 7 5Z" fill="#4eae92"/></g><path d="m74 187 4 12 12 4-12 4-4 12-4-12-12-4 12-4Zm206-174 3 9 9 3-9 3-3 9-3-9-9-3 9-3Z" fill="#ddfca4"/></svg></div>`
export function errorText(e){
 const k=e.message
 if(labels[k])return T(k)
 const maps={locked:'key',weak:'password',invalid:'error',busy:'slow',denied:'error',closed:'register',mail:'email',duplicate:'conflict',https:'HTTPS',configuration:'private/config.php',server:'PHP / MySQL'}
 return T(maps[k]||'error')+(['weak','invalid','mail','duplicate'].includes(k)?' · '+(k==='weak'?'12–72':k):'')+(/^[A-Z_0-9]{3,64}$/.test(e.text)?' · '+e.text:'')
}
