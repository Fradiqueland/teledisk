import {languages} from '../../TeleDiskWeb/src/i18n.js'
import {lang} from '../../TeleDiskWeb/src/view.js'

// Android-only strings in the same locale order as the desktop and web clients.
const rows=`
about|About & links|Autor e ligações|Autor y enlaces|Auteur et liens|लेखक और लिंक|المؤلف والروابط|作者与链接|লেখক ও লিঙ্ক|Автор и ссылки|Pembuat dan tautan
saveError|Could not save this file.|Não foi possível guardar o ficheiro.|No se pudo guardar el archivo.|Impossible d’enregistrer ce fichier.|फ़ाइल सहेजी नहीं जा सकी।|تعذّر حفظ الملف.|无法保存此文件。|ফাইলটি সংরক্ষণ করা যায়নি।|Не удалось сохранить файл.|File tidak dapat disimpan.
sessions|Check active sessions in Telegram → Settings → Devices.|Confirma as sessões em Telegram → Definições → Dispositivos.|Revisa las sesiones activas en Telegram → Ajustes → Dispositivos.|Vérifie les sessions actives dans Telegram → Paramètres → Appareils.|Telegram → सेटिंग्स → डिवाइस में सक्रिय सत्र देखें।|تحقّق من الجلسات النشطة في تيليجرام ← الإعدادات ← الأجهزة.|请在 Telegram → 设置 → 设备中检查活跃会话。|Telegram → সেটিংস → ডিভাইস থেকে সক্রিয় সেশন দেখুন।|Проверьте активные сеансы в Telegram → Настройки → Устройства.|Periksa sesi aktif di Telegram → Pengaturan → Perangkat.
licenses|Licenses|Licenças|Licencias|Licences|लाइसेंस|التراخيص|许可证|লাইসেন্স|Лицензии|Lisensi
releases|TeleDisk releases|Versões do TeleDisk|Versiones de TeleDisk|Versions de TeleDisk|TeleDisk के संस्करण|إصدارات TeleDisk|TeleDisk 版本|TeleDisk সংস্করণ|Версии TeleDisk|Rilis TeleDisk
intro|Manage your files in a private Telegram channel.|Gere os teus ficheiros num canal privado do Telegram.|Gestiona tus archivos en un canal privado de Telegram.|Gère tes fichiers dans un canal privé Telegram.|निजी Telegram चैनल में अपनी फ़ाइलें व्यवस्थित करें।|أدِر ملفاتك في قناة تيليجرام خاصة.|在私人 Telegram 频道中管理文件。|ব্যক্তিগত Telegram চ্যানেলে আপনার ফাইল পরিচালনা করুন।|Управляйте файлами в закрытом канале Telegram.|Kelola file di kanal Telegram pribadi.
forget|Forget saved session|Esquecer sessão guardada|Olvidar sesión guardada|Oublier la session enregistrée|सहेजा गया सत्र हटाएँ|حذف الجلسة المحفوظة|清除已保存的会话|সংরক্ষিত সেশন মুছুন|Удалить сохранённый сеанс|Hapus sesi tersimpan
credentials|Get your API credentials at|Obtém as tuas chaves em|Obtén tus claves de API en|Obtiens tes clés API sur|यहाँ अपनी API कुंजियाँ पाएँ|احصل على بيانات API من|获取 API 凭据|API তথ্য সংগ্রহ করুন|Получите ключи API на сайте|Dapatkan kredensial API di
stay|Stay connected on this device|Manter a sessão neste dispositivo|Mantener la sesión en este dispositivo|Rester connecté sur cet appareil|इस डिवाइस पर लॉग इन रहें|البقاء متصلاً على هذا الجهاز|在此设备上保持登录|এই ডিভাইসে লগইন করে রাখুন|Оставаться в системе на этом устройстве|Tetap masuk di perangkat ini
privacy|TeleDisk gets access to your Telegram account. Files go directly to Telegram. Only save a session on a personal device.|O TeleDisk acede à tua conta Telegram. Os ficheiros vão diretamente para o Telegram. Guarda a sessão apenas num dispositivo pessoal.|TeleDisk accede a tu cuenta de Telegram. Los archivos se envían directamente a Telegram. Guarda la sesión solo en un dispositivo personal.|TeleDisk accède à ton compte Telegram. Les fichiers sont envoyés directement à Telegram. Enregistre ta session uniquement sur un appareil personnel.|TeleDisk को आपके Telegram खाते का ऐक्सेस मिलता है। फ़ाइलें सीधे Telegram पर जाती हैं। सत्र केवल निजी डिवाइस पर सहेजें।|يصل TeleDisk إلى حسابك على تيليجرام. تُرسَل الملفات مباشرة إلى تيليجرام. احفظ الجلسة على جهازك الشخصي فقط.|TeleDisk 将访问你的 Telegram 账号。文件直接发送到 Telegram。请仅在个人设备上保存会话。|TeleDisk আপনার Telegram অ্যাকাউন্টে প্রবেশাধিকার পায়। ফাইল সরাসরি Telegram-এ যায়। শুধু ব্যক্তিগত ডিভাইসে সেশন সংরক্ষণ করুন।|TeleDisk получает доступ к вашей учётной записи Telegram. Файлы отправляются прямо в Telegram. Сохраняйте сеанс только на личном устройстве.|TeleDisk mendapat akses ke akun Telegram Anda. File dikirim langsung ke Telegram. Simpan sesi hanya di perangkat pribadi.
revoke|Remove this local session. Revoke access in Telegram → Devices.|Remove a sessão local. Revoga o acesso em Telegram → Dispositivos.|Elimina esta sesión local. Revoca el acceso en Telegram → Dispositivos.|Supprime cette session locale. Révoque l’accès dans Telegram → Appareils.|स्थानीय सत्र हटाएँ। Telegram → डिवाइस में ऐक्सेस रद्द करें।|احذف الجلسة المحلية وألغِ الوصول في تيليجرام ← الأجهزة.|清除此设备上的会话，并在 Telegram → 设备中撤销访问权限。|স্থানীয় সেশন মুছুন। Telegram → ডিভাইস থেকে অনুমতি বাতিল করুন।|Удалите локальный сеанс. Отзовите доступ в Telegram → Устройства.|Hapus sesi lokal ini. Cabut akses di Telegram → Perangkat.
`
const codes=Object.keys(languages)
const messages={}
for(const row of rows.trim().split('\n')){
  const [key,...values]=row.split('|')
  if(values.length!==codes.length||values.some(v=>!v.trim()))throw Error(key)
  messages[key]=Object.fromEntries(codes.map((code,i)=>[code,values[i]]))
}
export const mobile=key=>messages[key][lang]
export function preferredLanguage(){
  try{
    const saved=localStorage.getItem('td-language')
    if(codes.includes(saved))return saved
  }catch{}
  for(const tag of navigator.languages||[navigator.language]){
    const code=tag.toLowerCase().split('-')[0]
    if(codes.includes(code))return code
    if(code==='in')return 'id'
  }
  return 'en'
}
