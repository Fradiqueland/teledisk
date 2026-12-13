// Font Awesome Free 7.3.1 by Fonticons, Inc. (CC BY 4.0). See licenses.txt.
import {faInstagram,faFacebook,faXTwitter,faTiktok,faPinterest,faLinkedin,faSpotify,faWhatsapp,faTelegram} from '@fortawesome/free-brands-svg-icons'
export {infoButton,showConnectionHelp} from './connection-help.js'
const names=['Instagram','Facebook','X','TikTok','Pinterest','LinkedIn','Spotify','WhatsApp','Telegram']
const paths=['instagram','facebook','twitterx','TikTok','pinterest','linkedin','Spotify','whatsapp','telegram']
const marks=[faInstagram,faFacebook,faXTwitter,faTiktok,faPinterest,faLinkedin,faSpotify,faWhatsapp,faTelegram]
const words={
 en:['Created by:', 'More products at:', 'Download the PDF tutorial','Social media'],
 pt:['Criado por:', 'Mais Produtos em:', 'Download do Tutorial em PDF','Redes sociais'],
 es:['Creado por:', 'Más productos en:', 'Descargar el tutorial en PDF','Redes sociales'],
 fr:['Créé par :','Plus de produits sur :','Télécharger le tutoriel en PDF','Réseaux sociaux'],
 hi:['निर्माता:', 'और उत्पाद यहाँ देखें:', 'PDF ट्यूटोरियल डाउनलोड करें','सोशल मीडिया'],
 ar:['من إعداد:', 'المزيد من المنتجات على:', 'تنزيل الدليل بصيغة PDF','شبكات التواصل الاجتماعي'],
 zh:['创作者：','更多产品请访问：','下载 PDF 教程','社交媒体'],
 bn:['নির্মাতা:', 'আরও পণ্য দেখুন:', 'পিডিএফ টিউটোরিয়াল ডাউনলোড করুন','সামাজিক মাধ্যম'],
 ru:['Автор:', 'Другие продукты на сайте:', 'Скачать руководство в PDF','Социальные сети'],
 id:['Dibuat oleh:', 'Produk lainnya di:', 'Unduh tutorial PDF','Media sosial']
}
const base='https://antoniofradique.net/'
const url=path=>path?base+path:'https://AntonioFradique.net'
const tutorial='teledisk-pdf-tutorial'
const editionLabels={
 en:['Other versions','Windows Portable'],
 pt:['Outras versões','Windows portátil'],
 es:['Otras versiones','Windows portátil'],
 fr:['Autres versions','Windows portable'],
 hi:['अन्य संस्करण','Windows पोर्टेबल'],
 ar:['إصدارات أخرى','Windows المحمول'],
 zh:['其他版本','Windows 便携版'],
 bn:['অন্যান্য সংস্করণ','Windows পোর্টেবল'],
 ru:['Другие версии','Windows без установки'],
 id:['Versi lain','Windows portabel']
}
const editions=[
 ['web','TeleDisk Web','https://teledisk.antoniofradique.net/'],
 ['windows','Windows',url('teledisk-for-windows')],
 ['portable',null,url('teledisk-for-windows-portable')],
 ['linux','Linux',url('teledisk-for-linux')],
 ['arm64','Mac · Apple Silicon',url('teledisk-for-mac-apple-silicon')],
 ['intel','Mac · Intel',url('teledisk-for-mac-intel')],
 ['android','Android (APK)',url('teledisk-for-android')]
]
export const destinations=Object.freeze([url(''),url(tutorial),...paths.map(url),...editions.map(e=>e[2])])
function currentEdition(device){
 if(!device)return 'web'
 if(device.platform==='win32')return device.portable?'portable':'windows'
 if(device.platform==='darwin')return device.arch==='arm64'?'arm64':'intel'
 return device.platform
}
export function versions(lang,device){
 const [label,portable]=editionLabels[lang]||editionLabels.en
 const current=currentEdition(device)
 const links=editions.filter(([id])=>id!==current).map(([id,name,href])=>
   `<a href="${href}" target="_blank" rel="noopener noreferrer"><bdi>${name||portable}</bdi><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 15 15 5M6 5h9v9"/></svg></a>`
 ).join('')
 return `<details class="td-versions"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="15" height="12" rx="2"/><path d="M9 16v4M5 20h8"/><rect x="15" y="9" width="7" height="12" rx="1.5"/></svg><span>${label}</span><svg class="td-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg></summary><div>${links}</div></details>`
}
export function creator(lang,desktop){
 const [by,more,pdf,social]=words[lang]||words.en
 const link=path=>`href="${url(path)}" target="_blank" rel="noopener noreferrer"`
 const icons=marks.map(({icon:[w,h,,,d]},i)=>`<a ${link(paths[i])} aria-label="${names[i]}" title="${names[i]}"><svg viewBox="0 0 ${w} ${h}" width="17" height="17" aria-hidden="true"><path d="${d}"/></svg></a>`).join('')
 return `<div class="creator">${versions(lang,desktop)}<a class="guide" ${link(tutorial)}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg><span>${pdf}</span></a>
 <div class="credit"><span>${by}</span><a class="author" dir="ltr" ${link('')}>Antonio Fradique</a>
 <img src="${desktop?'../':''}assets/antonio-fradique.webp" width="68" height="68" alt="Antonio Fradique">
 <span>${more}</span><a class="products" dir="ltr" ${link('')}>AntonioFradique.net</a></div>
 <div class="socials" role="group" aria-label="${social}" dir="ltr">${icons}</div></div>`
}
