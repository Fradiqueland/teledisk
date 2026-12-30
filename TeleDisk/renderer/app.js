'use strict';
const $=id=>document.getElementById(id);
const api=window.td;
let editAPI=false, activeEpoch=0, stateRevision=0, listLoaded=false, formChanged=false;
let loginNumber='', loginPath='', filter='', historyFilter='';
const pending=new Set();
let s,lang='en',page='home',view='',chats=[],qr=false,group='trash';
const directText={"ramOnly": ["Direct transfers · no file cache on disk", "Transferências diretas · sem cache de ficheiros no disco", "Transferencias directas · sin caché de archivos en disco", "Transferts directs · aucun cache de fichiers sur disque", "सीधा ट्रांसफ़र · डिस्क पर फ़ाइल कैश नहीं", "نقل مباشر دون تخزين الملفات مؤقتًا على القرص", "直接传输 · 不在磁盘缓存文件", "সরাসরি স্থানান্তর · ডিস্কে ফাইল ক্যাশ নেই", "Прямая передача без кеша файлов на диске", "Transfer langsung tanpa cache berkas di disk"], "directHelp": ["0 MiB/s = unlimited. Copy files sequentially. For editing, download a copy and upload it again.", "0 MiB/s = sem limite. Copia os ficheiros sequencialmente. Para editar, descarrega uma cópia e volta a enviá-la.", "0 MiB/s = sin límite. Copia en secuencia. Para editar, descarga y vuelve a subir el archivo.", "0 MiB/s = illimité. Copiez en séquence. Pour modifier, téléchargez puis renvoyez le fichier.", "0 MiB/s = असीमित। क्रम से कॉपी करें। संपादन के लिए डाउनलोड करके फिर भेजें।", "٠ يعني بلا حد. انسخ بالتسلسل. للتعديل نزّل نسخة ثم أعد رفعها.", "0 MiB/s 表示不限速。请顺序复制。编辑前请下载，完成后重新上传。", "0 MiB/s = সীমাহীন। ক্রমানুসারে কপি করুন। সম্পাদনার জন্য ডাউনলোড করে আবার পাঠান।", "0 МиБ/с — без лимита. Копируйте последовательно. Для правки скачайте и загрузите заново.", "0 MiB/dtk = tanpa batas. Salin berurutan. Untuk mengedit, unduh dan unggah kembali."], "economy": ["Low memory mode", "Poupar memória", "Ahorrar memoria", "Économiser la mémoire", "कम मेमोरी मोड", "توفير الذاكرة", "低内存模式", "মেমরি সাশ্রয়", "Экономия памяти", "Hemat memori"], "freeDisk": ["Free space", "Espaço livre", "Espacio libre", "Espace libre", "खाली जगह", "المساحة المتاحة", "可用空间", "খালি স্থান", "Свободно", "Ruang kosong"], "oldCache": ["Previous cache", "Cache anterior", "Caché anterior", "Ancien cache", "पुराना कैश", "ذاكرة مؤقتة سابقة", "旧缓存", "পুরোনো ক্যাশ", "Старый кеш", "Cache lama"], "pendingTx": ["Pending uploads", "Envios pendentes", "Envíos pendientes", "Envois en attente", "लंबित अपलोड", "عمليات رفع معلقة", "待上传", "অপেক্ষমাণ আপলোড", "Ожидают отправки", "Unggahan tertunda"], "confirmedTx": ["Confirmed by Telegram", "Confirmado pelo Telegram", "Confirmado por Telegram", "Confirmé par Telegram", "Telegram द्वारा पुष्टि", "أكده تيليجرام", "Telegram 已确认", "Telegram নিশ্চিত করেছে", "Подтверждено Telegram", "Dikonfirmasi Telegram"], "eta": ["Remaining", "Tempo restante", "Tiempo restante", "Temps restant", "शेष", "المتبقي", "剩余时间", "বাকি সময়", "Осталось", "Tersisa"], "tmp": ["Temporary files", "Temporários", "Temporales", "Fichiers temporaires", "अस्थायी फ़ाइलें", "ملفات مؤقتة", "临时文件", "অস্থায়ী ফাইল", "Временные файлы", "Berkas sementara"], "cleanSafe": ["Clear verified cache", "Limpar cache verificada", "Limpiar caché verificada", "Vider le cache vérifié", "सत्यापित कैश हटाएँ", "مسح التخزين المؤقت المتحقق منه", "清理已验证的缓存", "যাচাইকৃত ক্যাশ মুছুন", "Очистить проверенный кеш", "Bersihkan cache terverifikasi"], "retryTx": ["Resume from originals", "Retomar dos originais", "Reanudar desde originales", "Reprendre depuis les originaux", "मूल से फिर शुरू करें", "استئناف من الأصل", "从源文件继续", "মূল ফাইল থেকে চালান", "Продолжить из исходников", "Lanjutkan dari berkas asli"], "forgetTx": ["Forget pending transfers?", "Esquecer transferências pendentes?", "¿Olvidar transferencias pendientes?", "Oublier les transferts en attente ?", "लंबित ट्रांसफ़र भूलें?", "نسيان عمليات النقل المعلقة؟", "忘记待处理传输？", "অপেক্ষমাণ স্থানান্তর ভুলে যাবেন?", "Забыть ожидающие передачи?", "Lupakan transfer tertunda?"], "protectIndex": ["Encrypt catalogue and names", "Cifrar índice e nomes", "Cifrar índice y nombres", "Chiffrer le catalogue et les noms", "सूची और नाम एन्क्रिप्ट करें", "تشفير الفهرس والأسماء", "加密索引和名称", "সূচি ও নাম এনক্রিপ্ট করুন", "Зашифровать каталог и имена", "Enkripsi indeks dan nama"], "vaultNote": ["Use only updated clients. Keep this passphrase. Older messages stay unchanged. File content has its own encryption setting.", "Usa apenas versões atualizadas. Guarda esta frase. As mensagens antigas mantêm-se. A cifragem do conteúdo é uma opção separada.", "Usa versiones actualizadas. Guarda la frase. Los mensajes anteriores se conservan. El contenido se cifra por separado.", "Utilisez les versions à jour. Gardez la phrase. Les anciens messages restent inchangés. Chiffrez le contenu séparément.", "नए संस्करण ही उपयोग करें। पासफ़्रेज़ रखें। पुराने संदेश नहीं बदलेंगे। सामग्री का एन्क्रिप्शन अलग है।", "استخدم الإصدارات المحدثة واحفظ العبارة. تبقى الرسائل القديمة. تشفير المحتوى منفصل.", "仅使用新版本。请保存口令。旧消息不变，文件内容需单独加密。", "হালনাগাদ সংস্করণ ব্যবহার করুন। বাক্যাংশ রাখুন। পুরোনো বার্তা অপরিবর্তিত। বিষয়বস্তুর এনক্রিপশন আলাদা।", "Используйте новые версии. Сохраните фразу. Старые сообщения не меняются. Содержимое шифруется отдельно.", "Gunakan versi terbaru. Simpan frasa sandi. Pesan lama tetap ada. Enkripsi isi diatur terpisah."], "unlockCatalog": ["Unlock catalogue", "Desbloquear índice", "Desbloquear índice", "Déverrouiller le catalogue", "सूची अनलॉक करें", "فتح الفهرس", "解锁索引", "সূচি খুলুন", "Открыть каталог", "Buka indeks"], "exportIndex": ["Export catalogue", "Exportar índice", "Exportar índice", "Exporter le catalogue", "सूची निर्यात करें", "تصدير الفهرس", "导出索引", "সূচি রপ্তানি", "Экспорт каталога", "Ekspor indeks"], "importIndex": ["Recover in a new folder", "Recuperar numa nova pasta", "Recuperar en otra carpeta", "Récupérer dans un nouveau dossier", "नए फ़ोल्डर में पुनर्प्राप्त करें", "استعادة في مجلد جديد", "恢复到新文件夹", "নতুন ফোল্ডারে পুনরুদ্ধার", "Восстановить в новую папку", "Pulihkan di folder baru"], "mountDriver": ["Files works without installation. Mounting a drive requires WinFsp.", "O gestor de ficheiros funciona sem instalação. Montar a unidade requer o WinFsp.", "Archivos funciona sin instalación. Montar requiere WinFsp.", "Fichiers fonctionne sans installation. Le montage exige WinFsp.", "फ़ाइलों के लिए इंस्टॉलेशन नहीं चाहिए। ड्राइव हेतु WinFsp चाहिए।", "الملفات تعمل دون تثبيت. يتطلب تحميل القرص WinFsp.", "文件管理无需安装。挂载需要 WinFsp。", "ফাইল ব্যবহার করতে ইনস্টল লাগে না। মাউন্টে WinFsp লাগে।", "Файлы доступны без установки. Для диска нужен WinFsp.", "Berkas dapat digunakan tanpa instalasi. Memasang drive memerlukan WinFsp."]};
Object.assign(directText,{
 updateApp:['Update','Atualizar','Actualizar','Mettre à jour','अपडेट करें','تحديث','更新','আপডেট','Обновить','Perbarui'],
 checking:['Checking…','A verificar…','Comprobando…','Vérification…','जाँच जारी…','جارٍ التحقق…','正在检查…','যাচাই চলছে…','Проверка…','Memeriksa…'],
 included:['Bundled components','Componentes incluídos','Componentes incluidos','Composants inclus','शामिल घटक','المكونات المضمنة','包含的组件','অন্তর্ভুক্ত উপাদান','Включённые компоненты','Komponen yang disertakan'],
 pickAll:["Select all", "Selecionar tudo", "Seleccionar todo", "Tout sélectionner", "सभी चुनें", "تحديد الكل", "全选", "সব নির্বাচন করুন", "Выбрать всё", "Pilih semua"],
 pickNone:["Clear selection", "Limpar seleção", "Borrar selección", "Tout désélectionner", "चयन हटाएँ", "إلغاء التحديد", "取消全选", "নির্বাচন বাতিল করুন", "Снять выделение", "Batalkan pilihan"],
 purgeTrash:["Delete selected", "Eliminar seleção", "Eliminar selección", "Supprimer la sélection", "चयनित हटाएँ", "حذف المحدد", "删除所选项", "নির্বাচিতগুলি মুছুন", "Удалить выбранное", "Hapus pilihan"],
 purgeWarn:["Permanently delete these items from TeleDisk? This cannot be undone. Original Telegram messages will be kept.", "Eliminar definitivamente estes itens do TeleDisk? Esta ação é irreversível. As mensagens originais do Telegram serão mantidas.", "¿Eliminar estos elementos de TeleDisk para siempre? No se puede deshacer. Se conservarán los mensajes originales de Telegram.", "Supprimer définitivement ces éléments de TeleDisk ? Cette action est irréversible. Les messages Telegram originaux seront conservés.", "इन आइटम को TeleDisk से स्थायी रूप से हटाएँ? यह बदलाव वापस नहीं लिया जा सकता। मूल Telegram संदेश सुरक्षित रहेंगे।", "هل تريد حذف هذه العناصر نهائيًا من TeleDisk؟ لا يمكن التراجع عن ذلك. ستبقى رسائل Telegram الأصلية.", "要从 TeleDisk 永久删除这些项目吗？此操作无法撤销。原始 Telegram 消息将保留。", "TeleDisk থেকে এই আইটেমগুলি স্থায়ীভাবে মুছবেন? এটি ফেরানো যাবে না। মূল Telegram বার্তাগুলি থাকবে।", "Удалить эти элементы из TeleDisk навсегда? Это действие необратимо. Исходные сообщения Telegram сохранятся.", "Hapus item ini secara permanen dari TeleDisk? Tindakan ini tidak dapat dibatalkan. Pesan Telegram asli tetap tersimpan."],
 checkStartup:["Check components at startup and daily","Verificar componentes ao iniciar e diariamente","Comprobar componentes al iniciar y a diario","Vérifier les composants au démarrage et chaque jour","आरंभ होने पर और रोज़ घटक जाँचें","تحقق من المكونات عند بدء التشغيل ويوميًا","启动时及每天检查组件","চালুর সময় এবং প্রতিদিন উপাদান যাচাই করুন","Проверять компоненты при запуске и ежедневно","Periksa komponen saat mulai dan setiap hari"],
 checkNote:["Checks npm and GitHub. Downloads require your approval.","Consulta o npm e o GitHub. Só descarrega com a tua autorização.","Consulta npm y GitHub. Solo descarga con tu permiso.","Vérifie npm et GitHub. Chaque téléchargement nécessite votre accord.","npm और GitHub की जाँच होती है। डाउनलोड के लिए अनुमति ज़रूरी है।","يتحقق من npm وGitHub. يتطلب التنزيل موافقتك.","查询 npm 和 GitHub。经你同意后才会下载。","npm ও GitHub যাচাই করে। ডাউনলোড করতে আপনার অনুমতি প্রয়োজন।","Проверяет npm и GitHub. Загрузка только с вашего согласия.","Memeriksa npm dan GitHub. Unduhan memerlukan persetujuan Anda."],
 startApproval:['Approve TeleDisk in System Settings → General → Login Items.','Autoriza o TeleDisk em Definições do Sistema → Geral → Itens de início de sessão.','Autoriza TeleDisk en Ajustes del Sistema → General → Ítems de inicio.','Autorisez TeleDisk dans Réglages Système → Général → Ouverture.','सिस्टम सेटिंग्स → सामान्य → लॉगिन आइटम में TeleDisk को अनुमति दें।','اسمح بتشغيل TeleDisk في إعدادات النظام ← عام ← عناصر الدخول.','在系统设置 → 通用 → 登录项中允许 TeleDisk。','সিস্টেম সেটিংস → সাধারণ → লগইন আইটেমে TeleDisk অনুমোদন করুন।','Разрешите TeleDisk в системных настройках → Основные → Объекты входа.','Izinkan TeleDisk di Pengaturan Sistem → Umum → Item Masuk.'],
 startFailed:['Could not confirm startup. Check your system login settings.','Não foi possível confirmar o arranque. Verifica as opções de início de sessão do sistema.','No se pudo confirmar el arranque. Revisa las opciones de inicio del sistema.','Démarrage non confirmé. Vérifiez les réglages de connexion du système.','स्टार्टअप की पुष्टि नहीं हुई। सिस्टम की लॉगिन सेटिंग्स देखें।','تعذر تأكيد التشغيل التلقائي. تحقق من إعدادات الدخول في النظام.','无法确认自动启动。请检查系统登录设置。','স্বয়ংক্রিয়ভাবে চালু হওয়া নিশ্চিত করা যায়নি। সিস্টেমের লগইন সেটিংস দেখুন।','Автозапуск не подтверждён. Проверьте настройки входа в систему.','Mulai otomatis belum dikonfirmasi. Periksa pengaturan masuk sistem.'],
 fuseHint:['Mounting requires %s. You can still use Files.','A montagem requer %s. Podes continuar a usar Ficheiros.','El montaje requiere %s. Puedes seguir usando Archivos.','Le montage nécessite %s. Fichiers reste disponible.','माउंट करने के लिए %s चाहिए। फ़ाइलें उपलब्ध हैं।','يتطلب التركيب %s. يمكنك استخدام الملفات.','挂载需要 %s。仍可使用文件功能。','মাউন্ট করতে %s প্রয়োজন। ফাইল ব্যবহার করতে পারবেন।','Для подключения требуется %s. Раздел файлов доступен.','Perlu %s untuk memasang drive. Berkas tetap tersedia.']
});
const dt=k=>directText[k][Object.keys(DiskLocale.names).indexOf(lang)]||directText[k][0];
const tx=(pt,en,es)=>DiskLocale.translate(lang,pt,en,es);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={files:'M3 5h7l2 2h9v12H3zM3 10h18',home:'M3 12V5h18v7M2 12h20v7H2zM6 15.5h2m3 0h1',sync:'M3 11a9 9 0 0115-6l2 2M20 2v5h-5m6 6a9 9 0 01-15 6l-2-2m0 5v-5h5',history:'M3 12a9 9 0 109-9 9 9 0 00-8 5M3 3v6h6m3-2v6l4 2',settings:'M4 6h6m4 0h6M4 12h12m4 0h0M4 18h3m4 0h9M10 4h4v4h-4zm6 6h4v4h-4zM7 16h4v4H7z',logs:'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3',folder:'M3 6h7l2 2h9v11H3z',arrow:'M5 12h14m-6-6 6 6-6 6',unlock:'M7 10V7a5 5 0 019.5-2M4 10h16v11H4zM12 14v3',user:'M8 7a4 4 0 1 1 8 0 4 4 0 1 1-8 0M4 21a8 8 0 0 1 16 0',transfer:'M7 4v16l-4-4m4 4 4-4m6 4V4l-4 4m4-4 4 4',plus:'M12 5v14M5 12h14',cloud:'M7 18a5 5 0 0 1-1-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8z',check:'M4 12l5 5 11-11',pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8z',x:'M6 6l12 12M18 6 6 18',trash:'M4 6h16M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7'};
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+(icons[k]||icons.folder)+'"/></svg>';
const btn=(id,label,ic='',kind='')=>'<button type="button" class="'+esc(kind)+'" data-action="'+esc(id)+'">'+(ic?icon(ic):'')+label+'</button>';
const input=(id,label,type='text',value='',extra='')=>'<label>'+label+'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
const toggle=(id,label,checked)=>'<label class="toggle"><input type="checkbox" id="'+id+'" '+(checked?'checked':'')+'>'+label+'</label>';
function size(n){let i=0;while(n>=1024&&i<5){i++;n/=1024}return n.toLocaleString(document.documentElement.lang,{maximumFractionDigits:1})+' '+['B','KiB','MiB','GiB','TiB','PiB'][i]}
const stamp=d=>d?new Date(d).toLocaleString(lang==='pt'?'pt-PT':lang,{dateStyle:'short',timeStyle:'short'}):'—';
const nav=()=>({home:tx('Unidade','Drive','Unidad'),files:tx('Ficheiros','Files','Archivos'),sync:tx('Sincronização','Sync','Sincronización'),history:tx('Recuperação','Recovery','Recuperación'),settings:tx('Definições','Settings','Ajustes'),logs:tx('Atividade','Activity','Actividad')});
const connected=()=>['montado','conectado'].includes(s.status);
const languages=()=>'<select id="language" aria-label="'+tx('Idioma','Language','Idioma')+'">'+Object.entries(DiskLocale.names).map(([k,v])=>'<option value="'+k+'" '+(lang===k?'selected':'')+'>'+v+'</option>').join('')+'</select>';
function toast(m){if(!m)return;$('toast').textContent=m;$('toast').hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>$('toast').hidden=true,6500)}
function message(error){
 const raw=String(error?.message||error||'').trim();
 if(raw==='TD_START_APPROVAL')return dt('startApproval');
 if(raw==='TD_START_FAILED')return dt('startFailed');
 const rules=[
  [/Desmonta a unidade antes de alterar a cifragem/,'Desmonta a unidade antes de alterar a cifragem.','Unmount the drive before changing encryption.','Desmonta la unidad antes de cambiar el cifrado.'],
  [/AUTH_TOKEN_EXPIRED|AUTH_TOKEN_INVALID/,'O código QR expirou ou é inválido. Pede um novo código.','The QR code is expired or invalid. Request a new one.','El código QR ha caducado o no es válido. Solicita otro.'],
  [/PHONE_NUMBER_BANNED/,'O Telegram bloqueou este número. Contacta o suporte do Telegram.','Telegram has blocked this number. Contact Telegram support.','Telegram ha bloqueado este número. Contacta con el soporte de Telegram.'],
  [/SRP_ID_INVALID/,'A verificação expirou. Volta atrás e inicia sessão novamente.','Verification expired. Go back and sign in again.','La verificación ha caducado. Vuelve atrás e inicia sesión de nuevo.'],
  [/PHONE_NUMBER_INVALID|indicativo internacional/i,'Confirma o número e o indicativo do país.','Check your phone number and country code.','Comprueba el número y el prefijo del país.'],
  [/PHONE_CODE_INVALID|PHONE_CODE_EMPTY/,'Código incorreto. Tenta de novo.','Incorrect code. Try again.','Código incorrecto. Inténtalo de nuevo.'],
  [/PHONE_CODE_EXPIRED/,'Código expirado. Volta atrás e pede outro.','Code expired. Go back and request a new one.','Código caducado. Vuelve atrás y solicita otro.'],
  [/PASSWORD_HASH_INVALID/,'Palavra-passe incorreta.','Incorrect password.','Contraseña incorrecta.'],
  [/API_ID_INVALID|API ID \/ API hash/,'Confirma o API ID e o API hash.','Check the API ID and API hash.','Comprueba el API ID y el API hash.'],
  [/FLOOD_WAIT|FLOOD_PREMIUM_WAIT|PHONE_NUMBER_FLOOD/,'Muitas tentativas. Aguarda antes de voltar a tentar.','Too many attempts. Wait before trying again.','Demasiados intentos. Espera antes de intentarlo de nuevo.'],
  [/ENOSPC/,'Espaço insuficiente no disco.','Insufficient disk space.','Espacio insuficiente en disco.'],
  [/NETWORK_ERROR|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|Sem ligação|Tempo esgotado/i,'Verifica a ligação à Internet e tenta de novo.','Check your Internet connection and try again.','Comprueba la conexión a Internet e inténtalo de nuevo.'],
  [/WebClient indisponível/,'O WebClient não está disponível. Usa Ficheiros ou instala o WinFsp.','WebClient is unavailable. Use Files or install WinFsp.','WebClient no disponible. Usa Archivos o instala WinFsp.'],
  [/Aguarda as transferências|transferências .*em curso|Conclui ou cancela|pendentes.*Tenta novamente/i,'Aguarda a conclusão das transferências ou sincronizações.','Wait for the transfers or sync to finish.','Espera a que terminen las transferencias o la sincronización.'],
  [/Desbloqueia a cifragem/i,'Introduz a frase secreta nas Definições.','Enter your passphrase in Settings.','Introduce la frase secreta en Ajustes.'],
 ];
 const matched=rules.find(([pattern])=>pattern.test(raw));
 return matched?tx(...matched.slice(1)):raw||tx('Não foi possível concluir a operação.','The operation failed.','No se pudo completar la operación.');
}
async function call(k,x){
 const epoch=activeEpoch;
 const r=await api.run(k,x);
 if(epoch!==activeEpoch&&!['accounts','logout','state'].includes(k))throw Object.assign(Error(''),{stale:true});
 if(!r?.ok)throw Error(message(r?.error));
 if(k==='open'&&typeof r.value==='string'&&r.value)throw Error(r.value);
 return r.value;
}
function shell(){
 const on=connected();
 document.body.classList.toggle('login',!on);
 $('side').innerHTML='<div class="logo"><img src="../assets/icon.png" alt="">TeleDisk</div><nav>'+Object.entries(nav()).map(([id,label])=>btn('nav-'+id,label,id,page===id?'selected':'')).join('')+'</nav>'+(on?TeleDiskCreator.creator(lang,s):'')+'<div class="bottom">'+icon('user')+'<b>'+esc(s.user?.name||'Telegram')+'</b><span>'+esc(s.version?'v'+s.version+(s.revision?' r'+s.revision:'')+' ':'')+(s.portable?tx('Portátil','Portable','Portátil'):'')+'</span></div>';
 $('top').innerHTML=(on?'<h1>'+nav()[page]+'</h1>':'<div class="logo"><img src="../assets/icon.png" alt="">TeleDisk</div>')+'<div class="actions">'+btn('updateApp',dt('updateApp')+'<span class="td-release"></span>','sync','td-update')+(on?'':TeleDiskCreator.infoButton(lang))+(s.profiles.length>1?'<select id="profile" aria-label="'+tx('Conta ativa','Active account','Cuenta activa')+'">'+s.profiles.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===s.active?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select>':'')+languages()+(on?btn('new',tx('Adicionar conta','Add account','Añadir cuenta'),'plus'):'')+'</div>';
}
function login(){
 const t=tx;
 let form='';
 if(!s.hasApi||editAPI){
 form='<h2>'+t('Configurar o Telegram','Set up Telegram','Configurar Telegram')+'</h2><p>'+t('Cria uma aplicação em my.telegram.org e copia os dois valores de API development tools.','Create an app at my.telegram.org and copy both values from API development tools.','Crea una aplicación en my.telegram.org y copia los dos valores de API development tools.')+'</p>'+input('id','API ID','text','','inputmode="numeric" autocomplete="off"')+input('hash','API hash','password','','autocomplete="off"')+'<div class="actions">'+btn('portal',t('Obter chaves','Get keys','Obtener claves'))+btn('credentials',t('Continuar','Continue','Continuar'),'arrow','primary')+'</div>'+(s.hasApi?btn('endAPI',t('Voltar','Back','Volver')):'');
 }else if(s.status==='reconectando')form='<h2>'+t('A restabelecer ligação…','Reconnecting…','Reconectando…')+'</h2>'+'<p id="network"></p>'+btn('new',t('Usar outra conta','Another account','Otra cuenta'));
 else if(s.status==='catalog')form=input('unlockCatalog',dt('unlockCatalog'),'password','','autocomplete="off" required minlength="10"')+'<div class="actions">'+btn('unlockCatalog',dt('unlockCatalog'),'unlock','primary')+btn('new',t('Usar outra conta','Another account','Otra cuenta'))+'</div>';
 else if(s.status==='aguardando-senha')form=input('password',t('Palavra-passe de verificação em dois passos','Two-step verification password','Contraseña de dos pasos'),'password','','autocomplete="current-password" required')+'<div class="actions">'+btn('password',t('Entrar','Sign in','Entrar'),'arrow','primary')+btn('phoneTab',t('Voltar','Back','Volver'))+'</div>';
 else if(s.status==='aguardando-codigo')form='<p>'+esc(loginPath==='app'?t('Consulta a mensagem na aplicação Telegram.','Check the message in the Telegram app.','Consulta el mensaje en la aplicación de Telegram.'):t('Consulta o código enviado pelo Telegram.','Check the code sent by Telegram.','Consulta el código enviado por Telegram.'))+'</p>'+input('code',t('Código do Telegram','Telegram code','Código de Telegram'),'text','','inputmode="numeric" autocomplete="one-time-code" required')+'<div class="actions">'+btn('code',t('Validar','Verify','Verificar'),'check','primary')+btn('phoneTab',t('Voltar','Back','Volver'))+'</div>';
 else if(qr)form='<h2>'+t('Ler o código QR','Scan the QR code','Escanear el código QR')+'</h2><p>'+t('No Telegram, abre Definições → Dispositivos → Associar dispositivo.','In Telegram open Settings → Devices → Link device.','En Telegram abre Ajustes → Dispositivos → Vincular dispositivo.')+'</p><div class="qr"><img id="qr" alt="QR" hidden><p id="qrWait" role="status">'+t('A preparar o código…','Preparing the code…','Preparando el código…')+'</p></div>'+btn('phoneTab',t('Usar telefone','Use phone','Usar teléfono'));
 else form='<h2>'+t('Entrar no Telegram','Sign in to Telegram','Entrar en Telegram')+'</h2><p>'+t('Ao entrar, o TeleDisk cria ou abre o canal privado TeleDisk. Escolhe depois as conversas a importar.','Signing in creates or opens your private TeleDisk channel. You can then choose chats to import.','Al entrar se crea o abre el canal privado TeleDisk. Después elige los chats que quieres importar.')+'</p>'+input('phone',t('Telemóvel com indicativo','Phone with country code','Teléfono con prefijo'),'tel',loginNumber||(lang==='pt'?'+351 ':'+'),'autocomplete="tel" required')+'<div class="actions">'+btn('phone',t('Receber código','Send code','Enviar código'),'arrow','primary')+btn('qr',t('Usar QR','Use QR','Usar QR'))+'</div>'+btn('editAPI',t('Configurar API','API settings','Configurar API'));
 const startup=toggle('loginStart',t('Iniciar com o sistema','Start at login','Iniciar con el sistema'),s.options.autoStart)+'<small id="startupInfo" role="status" hidden></small>';
 $('content').innerHTML='<div class="welcome"><div><img src="drive.svg" alt=""><h1>'+t('O teu disco no Telegram','Your Telegram drive','Tu disco en Telegram')+'</h1><p>'+t('Organiza ficheiros, acompanha transferências e recupera versões anteriores.','Organise files, track transfers and restore older versions.','Organiza archivos, sigue transferencias y recupera versiones anteriores.')+'</p>'+startup+'</div><section>'+form+'<p id="loginError" role="alert" hidden></p><small>'+t('As credenciais ficam protegidas pelo sistema operativo.','Credentials are protected by your operating system.','El sistema operativo protege tus credenciales.')+'</small>'+TeleDiskCreator.versions(lang,s)+'</section></div>';
}
function home(){
 const m=s.mounted,t=tx;
 return '<div class="hero"><div><span class="pill">'+(m?'● '+t('Ligada','Mounted','Conectada'):t('Ligado ao Telegram','Telegram connected','Conectado a Telegram'))+'</span><h2>TeleDisk '+(m&&s.platform==='win32'?'('+esc(m.letter)+':)':'')+'</h2><p id="backupInfo"></p><div class="actions">'+btn('browse',t('Abrir ficheiros','Browse files','Abrir archivos'),'files','primary')+(m?btn('open',t('Abrir unidade','Open drive','Abrir unidad'),'folder')+btn('unmount',t('Desmontar','Unmount','Desmontar')):(s.platform==='win32'?'<select id="letter" aria-label="'+t('Letra da unidade','Drive letter','Letra de unidad')+'">'+(s.freeLetters||[]).filter(l=>/^[A-Z]$/.test(l)).map(l=>'<option value="'+l+'" '+(s.letter===l?'selected':'')+'>'+l+':</option>').join('')+'</select>':'')+btn('mount',t('Montar unidade','Mount drive','Montar unidad'),'home'))+'</div></div><img src="drive.svg" alt=""></div>'+
 '<div id="alerts" role="status"></div>'+(s.platform==='win32'&&!s.winfsp?'<div class="notice optional">'+dt('mountDriver')+btn('winfsp',t('Instalar WinFsp','Install WinFsp','Instalar WinFsp'))+'</div>':'')+
 '<div class="stats">'+[['cloud',t('Dados indexados','Indexed data','Datos indexados')],['home',t('Ficheiros','Files','Archivos')],['folder',t('Pastas','Folders','Carpetas')]].map(([i,label],n)=>'<section>'+icon(i)+'<div><small>'+label+'</small><b id="stat'+n+'"></b></div></section>').join('')+'</div><section><div class="spread"><h2>'+t('Transferências','Transfers','Transferencias')+'</h2>'+btn('backup',t('Guardar índice','Back up index','Guardar índice'),'cloud')+'</div><div id="tasks"></div></section>';
}
const syncPage=()=>'<section><div class="spread"><h2>'+tx('Pastas do computador','Computer folders','Carpetas del ordenador')+'</h2>'+btn('folder',tx('Adicionar pasta','Add folder','Añadir carpeta'),'plus','primary')+'</div><p>'+tx('Cópia para /Computador a cada 5 minutos. As eliminações locais não apagam ficheiros no disco virtual. São ignorados os nomes que começam por ponto e as ligações simbólicas.','Copies to /Computador every 5 minutes. Local deletions do not delete remote files. Dotfiles and symlinks are skipped.','Copia en /Computador cada 5 minutos. Las eliminaciones locales se ignoran, al igual que los archivos con punto inicial y los enlaces simbólicos.')+'</p><div id="localList"></div>'+btn('local',tx('Copiar agora','Copy now','Copiar ahora'),'sync')+'</section><section><div class="spread"><h2>Telegram</h2>'+btn('list',tx('Listar conversas','List chats','Listar chats'),'sync')+'</div><p>'+tx('Importa referências aos ficheiros das conversas escolhidas. Os originais permanecem no Telegram.','Import references to files in selected chats. Originals stay in Telegram.','Importa referencias a archivos de chats seleccionados. Los originales permanecen en Telegram.')+'</p>'+toggle('auto',tx('Sincronizar a cada 15 minutos','Sync every 15 minutes','Sincronizar cada 15 minutos'),s.sync.auto)+'<div id="chatTools" hidden>'+input('chatSearch',tx('Procurar conversas','Search chats','Buscar chats'),'search')+'<small id="chatCount" role="status"></small></div><div id="chats"></div><div class="actions">'+btn('sync',tx('Sincronizar agora','Sync now','Sincronizar ahora'),'check','primary')+'<small id="syncStat"></small></div></section>';
function settings(){
 const c=s.options,t=tx;
 return '<section><h2>'+t('Funcionamento','General','General')+'</h2>'+'<p>'+dt('ramOnly')+'</p>'+toggle('economy',dt('economy'),c.economy)+toggle('autoMount',t('Montar ao iniciar','Mount on startup','Montar al iniciar'),c.autoMount)+toggle('autoStart',t('Iniciar com o sistema','Start at login','Iniciar con el sistema'),c.autoStart)+'<small id="startupInfo" role="status" hidden></small>'+toggle('miniaturas',t('Pré-carregar miniaturas','Preload thumbnails','Precargar miniaturas'),c.miniaturas)+toggle('folderChannels',t('Criar um canal privado por nova pasta de raiz','Create a private channel for each new top-level folder','Crear un canal privado por cada nueva carpeta raíz'),c.folderChannels)+'<div class="fields">'+[input('up',t('Envio','Upload','Subida')+' (MiB/s)','number',c.up,'min="0" max="500" step="any" required'),input('down',t('Descarga','Download','Descarga')+' (MiB/s)','number',c.down,'min="0" max="500" step="any" required')].join('')+'</div><small>'+dt('directHelp')+'</small></section>'+
 '<section><h2>'+t('Privacidade','Privacy','Privacidad')+'</h2>'+toggle('encrypt',t('Cifrar novos ficheiros antes de enviar','Encrypt new uploads','Cifrar archivos nuevos antes de enviar'),c.encrypt)+'<p>'+t('Guarda a frase secreta em segurança. É necessária em cada sessão para abrir os ficheiros cifrados. Os nomes, o índice e a cache local não são cifrados por esta opção.','Keep your passphrase safe. Enter it each session to open encrypted files. Names, index and local cache remain unencrypted.','Guarda la frase en un lugar seguro. Se necesita en cada sesión. Los nombres, el índice y la caché local no se cifran.')+'</p>'+input('secret',t('Frase secreta (mínimo 10 caracteres)','Passphrase (10+ characters)','Frase secreta (mínimo 10 caracteres)'),'password','','autocomplete="new-password"')+input('repeatSecret',t('Repetir frase','Repeat passphrase','Repetir frase'),'password','','autocomplete="new-password"')+'<div class="spread"><small id="lockState" role="status"></small>'+btn('lock',t('Bloquear agora','Lock now','Bloquear ahora'),'unlock')+'</div></section>'+
 '<section><h2>'+t('Atualizações','Updates','Actualizaciones')+'</h2>'+toggle('autoUpdate',dt('checkStartup'),c.autoUpdate)+'<p>'+dt('checkNote')+'</p><div class="actions">'+btn('update',t('Verificar','Check','Verificar'),'sync')+'</div><details id="components"><summary>'+dt('included')+'</summary><div></div></details></section><section><h2>'+t('Conta e dados locais','Account and local data','Cuenta y datos locales')+'</h2><p id="cacheInfo"></p><div id="resumes" class="actions">'+btn('retry',dt('retryTx'))+btn('forget',dt('forgetTx'))+'</div><p>'+dt('vaultNote')+'</p><div class="actions">'+(s.protectedIndex?'✓ '+dt('protectIndex'):btn('protectIndex',dt('protectIndex'),'lock'))+'</div><div class="actions">'+btn('clear',dt('cleanSafe'))+btn('exportIndex',dt('exportIndex'))+btn('importIndex',dt('importIndex'))+btn('logout',t('Terminar sessão','Sign out','Cerrar sesión'),'user','danger')+'</div></section><div class="save">'+btn('save',t('Guardar alterações','Save changes','Guardar cambios'),'check','primary')+'</div>';
}


const actionButton=k=>document.querySelector('button[data-action="'+CSS.escape(k)+'"]');
function disable(k,flag){
 const button=actionButton(k);
 if(button)button.disabled=Boolean(flag||pending.has(k));
}
function report(e){
 if(e?.stale)return;
 const m=message(e);
 if($('loginError')){$('loginError').textContent=m;$('loginError').hidden=false}
 else toast(m);
}
function replace(id,html){
 const el=$(id);
 if(el && el._content!==html){
  const prev=el.contains(document.activeElement)?document.activeElement.dataset.action:null;
  el.innerHTML=html;el._content=html;
  if(prev)actionButton(prev)?.focus({preventScroll:true});
 }
}
function historyPage(){
 const t=tx;
 return '<section><div class="actions">'+btn('trash',t('Reciclagem','Trash','Papelera'),'trash',group==='trash'?'primary':'')+btn('version',t('Versões anteriores','Version history','Versiones anteriores'),'history',group==='version'?'primary':'')+'</div><p>'+t('Ao restaurar, se o nome já existir, será criada uma cópia.','Restoring creates a copy if a file with the same name exists.','Al restaurar, se creará una copia si el nombre ya existe.')+'</p>'+input('historySearch',t('Filtrar por nome ou pasta','Filter by name or folder','Filtrar por nombre o carpeta'),'search',historyFilter)+'<div id="timeline"></div></section>';
}
const pickedTrash=new Set();
function renderHistory(){
 const t=tx;
 const filtered=s.history.filter(h=>h.kind===group&&h.path.toLocaleLowerCase().includes(historyFilter.toLocaleLowerCase()));
 const trash=group==='trash',visible=new Set(filtered.map(h=>h.id));
 for(const id of pickedTrash)if(!trash||!visible.has(id))pickedTrash.delete(id);
 const controls=trash&&filtered.length?'<div class="actions">'+btn('pickAll',dt(pickedTrash.size===filtered.length?'pickNone':'pickAll'))+
   (pickedTrash.size?btn('purgeTrash',dt('purgeTrash')+' ('+pickedTrash.size+')','trash','danger'):'')+'</div>':'';
 replace('timeline',controls+filtered.map(h=>'<div class="row">'+(trash?'<input type="checkbox" data-trash="'+esc(h.id)+'" aria-label="'+esc(h.path)+'"'+(pickedTrash.has(h.id)?' checked':'')+'>':'')+'<div><b>'+esc(h.path)+'</b><small>'+stamp(h.time)+'</small></div>'+btn('restore-'+h.id,t('Restaurar','Restore','Restaurar'),'history')+'</div>').join('')||'<div class="empty">'+icon('history')+(historyFilter?t('Sem resultados','No results','Sin resultados'):t('Sem elementos para recuperar','No items to recover','Sin elementos para recuperar'))+'</div>');
}
function renderHome(){
 const t=tx;
 $('backupInfo').textContent=s.dirty?t('Alterações por guardar','Changes pending','Cambios pendientes'):s.backupAt?t('Índice guardado em ','Index saved on ','Índice guardado el ')+stamp(s.backupAt):t('Canal privado do Telegram','Private Telegram channel','Canal privado de Telegram');
 const alerts=[
  s.startupWarning&&[t('Iniciar com o sistema','Start at login','Iniciar con el sistema'),message(s.startupWarning)],
  !s.mounted&&!s.mountError&&s.platform!=='win32'&&s.driverAvailable===false&&[t('Montar unidade','Mount drive','Montar unidad'),dt('fuseHint').replace('%s',s.platform==='darwin'?'macFUSE':'FUSE 3')],
  s.backupError&&[t('Falha ao guardar o índice','Index backup failed','Error al guardar el índice'),message(s.backupError)],
  !s.mounted&&s.mountError&&[t('Falha ao montar a unidade','Drive mount failed','Error al montar la unidad'),message(s.mountError)],
  s.locked&&s.options.encrypt&&[t('Envios cifrados bloqueados','Encrypted uploads locked','Envíos cifrados bloqueados'),t('Introduz a frase secreta nas Definições.','Enter your passphrase in Settings.','Introduce la frase secreta en Ajustes.')],
  $('letter')&&!$('letter').value&&[t('Não há letras disponíveis','No drive letters available','No quedan letras de unidad'),t('Podes continuar a usar Ficheiros.','You can still use Files.','Puedes seguir usando Archivos.')]
 ].filter(Boolean);
 replace('alerts',alerts.map(([label,description])=>'<div class="notice"><div><b>'+esc(label)+'</b><br>'+esc(description)+'</div></div>').join(''));
 disable('mount',$('letter')&&!$('letter').value);
 [size(s.stats.bytes),s.stats.files.toLocaleString(document.documentElement.lang),s.stats.dirs.toLocaleString(document.documentElement.lang)].forEach((v,i)=>$('stat'+i).textContent=v);
 const tasks=s.activity.map(a=>{
    const title=a.paused?t('Em pausa','Paused','En pausa'):a.type==='baixando'?t('A descarregar','Downloading','Descargando'):a.type==='recebendo'?t('A preparar','Preparing','Preparando'):t('A enviar','Uploading','Enviando');
    const total=Number(a.total)||0,done=Math.max(0,Number(a.done)||0);
    const rate=done/Math.max(1,(Date.now()-a.started)/1000);
    const detail=(a.type==='baixando'?'':' · '+dt('confirmedTx')+' '+size(a.confirmed||0))+
      (rate>0&&!a.paused?' · '+size(rate)+'/s'+(total>done?' · '+dt('eta')+' '+Math.ceil((total-done)/rate)+' s':''):'');
    return '<div class="row"><div><b>'+esc(a.name)+'</b><small>'+esc(title)+' · '+size(done)+(total?' / '+size(total):'')+esc(detail)+'</small><progress aria-label="'+esc(a.name)+'" max="'+(total||1)+'" '+(total?'value="'+Math.min(done,total)+'"':'')+'></progress></div>'+btn('task-'+(a.paused?'resume':'pause')+'-'+a.id,a.paused?t('Retomar','Resume','Reanudar'):t('Pausa','Pause','Pausa'),a.paused?'play':'pause')+btn('task-cancel-'+a.id,t('Cancelar','Cancel','Cancelar'),'x')+'</div>';
 });
 replace('tasks',tasks.join('')||'<div class="empty">'+icon('transfer')+t('Sem transferências em curso','No transfers in progress','Sin transferencias activas')+'</div>');
}
function showUpdateVersion(){
 const badge=actionButton('updateApp')?.querySelector('.td-release');
 if(badge)badge.textContent=s?.availableVersion?' '+s.availableVersion:'';
}
function render(state,force=false){
 if(!state)return;
 const banner=$('upgrade'),notice=state.updateProgress;
 for(const id of ['updateApp','update'])disable(id,!!notice||pending.has('updateApp')||pending.has('update'));
 banner.hidden=!notice;
 if(notice){
   banner.firstElementChild.textContent=notice.label+(notice.pct==null?'':' · '+notice.pct+'%');
   const bar=banner.lastElementChild;
   bar.setAttribute('aria-label',notice.label);
   if(notice.pct==null)bar.removeAttribute('value');else bar.value=notice.pct;
 }
 const t=tx;
 if(s&&state.active!==s.active){
   pickedTrash.clear();activeEpoch++;chats=[];qr=false;editAPI=false;page='home';group='trash';loginNumber=loginPath=filter=historyFilter='';listLoaded=formChanged=false;force=true;pending.clear();$('toast').hidden=true;
 }
 s=state;lang=Object.hasOwn(DiskLocale.names,s.lang)?s.lang:'en';document.documentElement.dir=lang==='ar'?'rtl':'ltr';document.documentElement.lang=lang==='pt'?'pt-PT':lang;
 const on=connected();
 if(on){qr=false;editAPI=false;loginNumber=loginPath=''}
 const key=[on?page:'login',on?'connected':s.status==='aguardando-qr'?'desconectado':s.status,s.hasApi,qr,editAPI,lang,group,s.platform,s.arch,s.portable,on&&page==='home'?[!!s.mounted,s.mounted?.mode,s.mounted?.letter,s.winfsp,(s.freeLetters||[]).join()].join('/'):''].join('|');
 const rebuild=force||key!==view;
 if(rebuild){
   view=key;shell();
   document.querySelector('nav button.selected')?.setAttribute('aria-current','page');
   if(!on)login();
   else{
     $('content').innerHTML=page==='home'?home():page==='sync'?syncPage():page==='settings'?settings():page==='logs'?'<section><pre id="log"></pre></section>':page==='history'?historyPage():'';
     if(page==='sync')renderChats();
     if(page==='settings'){
       formChanged=false;
     }
     if(page==='history')for(const g of ['version','trash'])actionButton(g).setAttribute('aria-pressed',String(group===g));
     if(page==='files'){
       const mgr=window.fileManager;
       if(mgr)Promise.resolve(mgr.render({call,tx,toast,esc,icon,btn,s})).catch(report);
       else $('content').textContent=t('Gestor indisponível.','File manager unavailable.','Gestor no disponible.');
     }
   }
 }
 showUpdateVersion();
 if($('startupInfo')){
   $('startupInfo').hidden=!s.startupWarning;
   $('startupInfo').textContent=s.startupWarning?message(s.startupWarning):'';
   const box=$('loginStart')||$('autoStart');
   if(box&&!box.disabled&&(!formChanged||!on))box.checked=!!s.options.autoStart;
 }
 if(!on){
   if(s.authError&&rebuild&&$('loginError')){$('loginError').textContent=message(s.authError);$('loginError').hidden=false}
   if($('network'))$('network').textContent=s.semRede?t('Sem ligação ao Telegram. A tentar novamente…','Telegram unavailable. Retrying…','Telegram no disponible. Reintentando…'):'';
   if($('qr')){
    $('qr').hidden=!s.qr?.dataUrl;$('qrWait').hidden=!$('qr').hidden;
    if(s.qr?.dataUrl)$('qr').src=s.qr.dataUrl;else $('qr').removeAttribute('src');
   }
 }else if(page==='files'){
   if(!rebuild)window.fileManager?.update?.(s);
 }else if(page==='home')renderHome();
 else if(page==='logs')$('log').textContent=s.log.join('\n')||t('Sem atividade registada.','No activity yet.','Sin actividad.');
 else if(page==='settings'){
   $('lockState').textContent=s.locked?t('Sem frase nesta sessão','No passphrase in this session','Sin frase en esta sesión'):t('Frase ativa nesta sessão','Passphrase active for this session','Frase activa en esta sesión');
   const disk=s.space||{};
   $('cacheInfo').textContent=['RAM · '+size(s.previas?.bytes||0),dt('freeDisk')+' · '+(disk.free==null?'—':size(disk.free)),dt('oldCache')+' · '+size((disk.legacy||0)+(disk.protected||0)),dt('tmp')+' · '+size(disk.temp||0),dt('pendingTx')+' · '+(s.pendingCount||0)].join('  /  ');
   $('resumes').hidden=!s.pendingCount;
   disable('clear',!!s.mounted||s.activity.length>0);
   disable('lock',s.locked);
 }else if(page==='history')renderHistory();
 else if(page==='sync'){
   replace('localList',s.locals.map(a=>'<div class="row"><div>'+esc(a.path)+'</div>'+btn('remove-'+a.id,t('Desligar','Disconnect','Desconectar'),'x')+'</div>').join(''));
   const p=s.sync.progresso;
   $('syncStat').textContent=s.localBusy||s.sync.rodando?t('A sincronizar…','Syncing…','Sincronizando…')+(p?.conversa?' '+p.conversa+' · '+p.novos:''):s.sync.ultimo?t('Última sincronização','Last sync','Última sincronización')+' · '+stamp(s.sync.ultimo):t('Ainda sem sincronizações','Not synced yet','Aún sin sincronizaciones');
   disable('local',s.localBusy||!s.locals.length);disable('sync',s.sync.rodando||pending.has('list'));disable('folder',s.localBusy);
   if(!pending.has('autoSync'))$('auto').checked=!!s.sync.auto;
 }
 if(rebuild)for(const k of pending)if(!k.startsWith('nav-'))disable(k,true);
}
function renderChats(){
 if(!$('chats'))return;
 $('chatTools').hidden=!listLoaded;
 $('chatSearch').value=filter;
 const rows=chats.map((c,i)=>{
  const title=c.kind==='salvas'?tx('Mensagens guardadas','Saved messages','Mensajes guardados'):c.title;
  return String(title).toLocaleLowerCase().includes(filter.toLocaleLowerCase())?toggle('c'+i,esc(title),c.on):'';
 });
 $('chats').innerHTML=rows.join('')||(listLoaded?'<small>'+tx('Sem resultados','No results','Sin resultados')+'</small>':'');
 updateChatCount();
}
function updateChatCount(){
 $('chatCount').textContent=tx('Conversas selecionadas','Selected chats','Chats seleccionados')+' · '+chats.filter(c=>c.on).length+' / '+chats.length;
 const save=actionButton('sync');
 save.lastChild.textContent=listLoaded?tx('Guardar e sincronizar','Save and sync','Guardar y sincronizar'):tx('Sincronizar agora','Sync now','Sincronizar ahora');
}

async function refresh(force=false){
 const revision=stateRevision,epoch=activeEpoch;
 const next=await call('state');
 if(revision===stateRevision&&epoch===activeEpoch)render(next,force);
 else if(force&&epoch===activeEpoch)render(s,true);
}
function discard(){
 return !(formChanged&&connected()&&page==='settings')||confirm(tx('Descartar as alterações por guardar?','Discard unsaved changes?','¿Descartar los cambios sin guardar?'));
}
function resetLoginErrors(){
 if($('loginError')){$('loginError').textContent='';$('loginError').hidden=true}
}
async function act(k){
 const t=tx;
 if(k==='updateApp'||k==='update'){
   if(s.updateProgress||pending.has(k==='update'?'updateApp':'update'))return;
   const b=actionButton(k),label=b?.innerHTML;
   if(b)b.textContent=dt('checking');
   try{const result=await call('update',k==='updateApp'?'install':'review');if(result==='latest')toast(t('Versão atual','Up to date','Versión actual'))}
   finally{if(b)b.innerHTML=label;showUpdateVersion()}
   return;
 }
 if(k==='browse')k='nav-files';
 if(k.startsWith('nav-')){
   const dest=k.slice(4);if(dest===page||!Object.hasOwn(nav(),dest)||!discard())return;
   pickedTrash.clear();page=dest;render(s,true);window.scrollTo(0,0);document.querySelector('nav button.selected')?.focus({preventScroll:true});return
 }
 if(k==='version'||k==='trash'){pickedTrash.clear();group=k;render(s,true);actionButton(k)?.focus();return}
 if(k==='new'){if(discard())await call('accounts',null);return}
 if(k==='editAPI'||k==='endAPI'){if($('phone'))loginNumber=$('phone').value;editAPI=k==='editAPI';render(s,true);return}
 if(k==='unlockCatalog'){const pass=$('unlockCatalog').value;$('unlockCatalog').value='';await call(k,pass);return refresh(true)}
 if(k==='protectIndex'){
   const pass=$('secret').value;
   if(pass.length<10||pass!==$('repeatSecret').value)throw Error(t('As frases não coincidem.','Passphrases do not match.','Las frases no coinciden.'));
   if(!confirm(dt('protectIndex')+'?\n'+dt('vaultNote')))return;
   await call(k,pass);return refresh(true)
 }
 if(k==='importIndex'||k==='exportIndex'){
   if(k==='importIndex'&&!confirm(dt('importIndex')+'?'))return;
   if(await call(k,k==='importIndex'?$('secret').value:undefined))toast(t('Concluído','Done','Completado'));return refresh()
 }
 if(k==='forget'&&!confirm(dt('forgetTx')))return;
 if(k==='credentials'){
   const id=$('id').value.trim(),hash=$('hash').value.trim();
   if(!/^[1-9]\d{3,11}$/.test(id)||!/^[a-f0-9]{32}$/i.test(hash))throw Error(message('API_ID_INVALID'));
   await call(k,{id,hash});editAPI=false;return refresh(true)
 }
 if(k==='qr'){
   loginNumber=$('phone').value;qr=true;render(s,true);
   try{await call('qr');await refresh()}catch(e){if(e.stale)return;qr=false;await refresh(true);throw e}
   return
 }
 if(k==='phoneTab'){qr=false;await call('stopQr');render({...s,qr:null,status:'desconectado'},true);return}
 if(['phone','code','password'].includes(k)){
   const field=$(k),val=k==='password'?field.value:field.value.trim();
   if(!val||!field.reportValidity())return;
   if(k==='phone'){
     loginNumber=val;
     const number=val.replace(/[\s().-]/g,'').replace(/^00/,'+');
     if(!/^\+[1-9]\d{7,14}$/.test(number)&&!(lang==='pt'&&/^\d{9}$/.test(number)))throw Error(message('PHONE_NUMBER_INVALID'));
   }
   const r=await call(k,val);if(k==='phone')loginPath=r?.viaApp?'app':'other';
   await refresh(true);if(!connected())($('password')||$('code'))?.focus();return
 }
 if(k==='mount'){await call(k,$('letter')?.value);return refresh()}
 if(k==='save'){
  const o={};
  for(const id of ['autoStart','autoMount','economy','miniaturas','folderChannels','encrypt','autoUpdate'])if($(id)&&!$(id).disabled)o[id]=$(id).checked;
  for(const id of ['up','down']){if(!$(id).reportValidity())return;o[id]=Number($(id).value)}
  if([o.up,o.down].some(v=>v>0&&v<0.001))throw Error(t('Usa 0 ou um limite de pelo menos 0,001 MiB/s.','Use 0 or at least 0.001 MiB/s.','Usa 0 o un mínimo de 0,001 MiB/s.'));
  const secret=$('secret').value,repeat=$('repeatSecret').value;
  if(secret!==repeat)throw Error(t('As frases não coincidem.','Passphrases do not match.','Las frases no coinciden.'));
  if(secret&&secret.length<10)throw Error(t('Usa pelo menos 10 caracteres.','Use at least 10 characters.','Usa al menos 10 caracteres.'));
  if(!secret&&o.encrypt&&!s.options.encrypt&&s.locked)throw Error(t('Define a frase secreta para ativar a cifragem.','Set a passphrase to enable encryption.','Establece una frase secreta para activar el cifrado.'));
  if(secret)o.secret=secret;
  try{await call('options',o)}catch(err){if($('autoStart'))$('autoStart').checked=!!s.options.autoStart;throw err}
  formChanged=false;
  if($('secret')){$('secret').value='';$('repeatSecret').value=''}
  await refresh(true);toast(t('Alterações guardadas','Changes saved','Cambios guardados'));return
 }
 if(k==='lock'){
  await call('options',{secret:''});
  if($('secret')){$('secret').value='';$('repeatSecret').value=''}
  await refresh();toast(t('Frase removida da sessão.','Passphrase cleared from this session.','Frase eliminada de la sesión.'));return
 }
 if(k==='list'){
   const old=new Map(chats.map(c=>[c.key,c.on]));
   const result=await call('list');chats=result.map(c=>({...c,on:old.get(c.key)??c.on}));listLoaded=true;
   if($('chats'))renderChats();return
 }
 if(k==='sync'){
   await call('sync',chats.map(c=>({...c})));await refresh();toast(t('Sincronização concluída.','Sync complete.','Sincronización completa.'));return
 }
 if(k.startsWith('task-')){
   const [,cmd,id]=/^task-(pause|resume|cancel)-(.+)$/.exec(k)||[];
   if(id)await call('transfer',{cmd,id});return
 }
 if(k==='pickAll'){
   const boxes=$('timeline').querySelectorAll('input[data-trash]'),all=boxes.length===pickedTrash.size;
   pickedTrash.clear();if(!all)for(const box of boxes)pickedTrash.add(box.dataset.trash);
   return renderHistory()
 }
 if(k==='purgeTrash'){
   const ids=[...pickedTrash];
   if(!ids.length||!confirm(dt('purgeWarn')+' ('+ids.length+')'))return;
   await call('purgeTrash',ids);pickedTrash.clear();return refresh()
 }
 if(k.startsWith('restore-')){const target=await call('restore',k.slice(8));toast('✓ '+target);return refresh()}
 if(k.startsWith('remove-')){await call('removeFolder',k.slice(7));return refresh()}
 if(k==='logout'&&!confirm(t('Terminar a sessão desta conta?','Sign out of this account?','¿Cerrar esta sesión?')))return;
 const ret=await call(k);
 if(['backup','clear','local'].includes(k))toast(t('Concluído','Done','Completado'));
 if(k!=='portal')await refresh();
}
document.addEventListener('click',async event=>{
 if(event.target.closest('.td-info'))return TeleDiskCreator.showConnectionHelp(lang,{configured:s.hasApi&&!editAPI,openPortal:()=>call('portal').catch(report)});
 const link=event.target.closest('.creator a,.td-versions a');
 if(link){event.preventDefault();await call('creatorLink',link.getAttribute('href')).catch(report);return}
 const b=event.target.closest('button[data-action]');if(!b||(page==='files'&&$('content').contains(b)))return;
 const k=b.dataset.action;if(!k||pending.has(k))return;
 const epoch=activeEpoch;
 pending.add(k);b.disabled=true;b.setAttribute('aria-busy','true');resetLoginErrors();
 if(k==='list')disable('sync',true);
 try{await act(k)}catch(e){if(activeEpoch===epoch)report(e)}
 finally{
  if(epoch===activeEpoch){
   pending.delete(k);
   b.removeAttribute('aria-busy');b.disabled=false;
   if(!b.isConnected)disable(k,false);
   if(k==='updateApp'||k==='update')for(const id of ['updateApp','update'])disable(id,!!s.updateProgress||pending.has('updateApp')||pending.has('update'));
   if(k==='list')disable('sync',s.sync.rodando);
   if(k==='lock')disable('lock',s.locked);
   if(k==='local')disable(k,s.localBusy||!s.locals.length);
   if(k==='sync')disable(k,s.sync.rodando);
  }
 }
});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&connected()&&page==='settings'){
   e.preventDefault();if(!e.repeat)actionButton('save')?.click();return
 }
 if(e.key==='Enter'&&!e.isComposing&&!e.repeat&&['hash','id','phone','password','code','unlockCatalog'].includes(e.target.id)){
   e.preventDefault();actionButton(['hash','id'].includes(e.target.id)?'credentials':e.target.id)?.click()
 }
});
document.addEventListener('input',({target:x})=>{
 if(page==='settings'&&$('content').contains(x))formChanged=true;
 if(x.id==='chatSearch'){filter=x.value;renderChats()}
 if(x.id==='historySearch'){pickedTrash.clear();historyFilter=x.value;renderHistory()}
});
document.addEventListener('change',async({target:x})=>{
 if(x.matches('input[data-trash]')){
   const id=x.dataset.trash;
   if(x.checked)pickedTrash.add(id);else pickedTrash.delete(id);
   renderHistory();$('timeline').querySelector('input[data-trash="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});return
 }
 if(x.id==='loginStart'){
   x.disabled=true;
   try{await call('options',{autoStart:x.checked});await refresh()}
   catch(e){x.checked=!!s.options.autoStart;report(e)}
   finally{x.disabled=false}
   return
 }
 if(x.closest('#chats')){const entry=chats[Number(x.id.slice(1))];if(entry)entry.on=x.checked;updateChatCount();return}
 if(!['language','profile','auto'].includes(x.id))return;
 x.disabled=true;
 try{
  if(x.id==='language'){
    if(!discard()){x.value=lang;return}
    if($('phone'))loginNumber=$('phone').value;
    await call('options',{lang:x.value});await refresh();
  }
  if(x.id==='profile'){
    if(!discard()){x.value=s.active;return}
    await call('accounts',x.value);await refresh()
  }
  if(x.id==='auto'){pending.add('autoSync');await call('autoSync',x.checked);await refresh()}
 }catch(e){if(x.id==='profile')x.value=s.active;if(x.id==='language')x.value=lang;if(x.id==='auto')x.checked=!!s.sync.auto;report(e)}
 finally{x.disabled=false;if(x.id==='auto')pending.delete('autoSync')}
});
api.listen(state=>{stateRevision++;render(state)});refresh().catch(report);

document.addEventListener('toggle',async event=>{
 const box=event.target;
 if(box.id!=='components'||!box.open||box.lastElementChild.childElementCount)return;
 try{
   const data=await call('components');
   if(!box.isConnected||!data)return;
   box.lastElementChild.innerHTML=Object.entries(data).map(([id,v])=>'<div><span>'+esc(id.replaceAll('/node_modules/',' › '))+'</span><b>'+esc(v)+'</b></div>').join('');
 }catch(e){toast(e.message)}
},true);
