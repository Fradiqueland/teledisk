// The desktop build reuses this guide. Only the Web edition has a separate login.
const guides={
en:[
 "Connect your Telegram account","Close",
 "Sign in to TeleDisk Web with your email. If needed, register and verify your email first. Select “Connect Telegram”.",
 "Open Telegram on your phone and check that the correct account is active. If TeleDisk already shows the phone or QR option, skip the API setup.",
 "If API ID and API hash are requested, open my.telegram.org/apps. Enter your phone number with the country code and the code sent to Telegram.",
 "In API development tools, open your app or create one. Enter a title and short name, complete the required fields and save. Copy API ID and API hash into TeleDisk and continue.",
 "Choose one sign-in method",
 "QR code","In Telegram on your phone, open Settings → Devices → Link Desktop Device. Scan the QR code displayed by TeleDisk and approve the login.",
 "Phone number","Enter your number with the country code, request a code and enter it in TeleDisk. Check Telegram on your phone for the code.",
 "If prompted, enter your Telegram two-step verification password. Never share passwords, codes or API keys.",
 "TeleDisk opens your private channel or creates one. Confirm if asked, then open Files. Keep the channel private and leave its messages intact.",
 "TeleDisk can access your Telegram account. Files go directly to Telegram. If you choose to stay connected, this browser saves an encrypted session. Disconnect or sign out to remove it."
],
pt:[
 "Ligar a tua conta Telegram","Fechar",
 "Entra no TeleDisk Web com o teu email. Se precisares, regista-te e confirma o email primeiro. Escolhe «Ligar Telegram».",
 "Abre o Telegram no telemóvel e confirma que tens a conta certa ativa. Se já vês as opções de telefone ou QR no TeleDisk, passa diretamente à escolha do método.",
 "Se o TeleDisk pedir o API ID e o API hash, abre my.telegram.org/apps. Introduz o teu número com o indicativo do país e o código recebido no Telegram.",
 "Em «API development tools», abre a tua aplicação ou cria uma. Preenche o título, o nome curto e os restantes campos obrigatórios. Guarda, copia o API ID e o API hash para o TeleDisk e continua.",
 "Escolhe uma forma de entrar",
 "Código QR","No Telegram do telemóvel, abre Definições → Dispositivos → Ligar dispositivo. Lê o QR apresentado no TeleDisk e confirma o acesso.",
 "Telemóvel","Indica o número com o indicativo do país, pede o código e introduz o código no TeleDisk. Consulta a mensagem do Telegram no telemóvel.",
 "Se for pedida, introduz a palavra-passe da verificação em dois passos do Telegram. Nunca partilhes palavras-passe, códigos ou chaves da API.",
 "O TeleDisk abre ou cria o teu canal privado. Confirma a criação se te for pedido e abre «Ficheiros». Mantém o canal privado e conserva as mensagens internas.",
 "O TeleDisk pode aceder à tua conta Telegram. Os ficheiros seguem diretamente para o Telegram. Se optares por manter a ligação, o navegador guarda a sessão cifrada. Desliga a conta ou termina a sessão para a remover."
],
es:[
 "Conecta tu cuenta de Telegram","Cerrar",
 "Inicia sesión en TeleDisk Web con tu correo. Si es necesario, regístrate y verifica tu correo primero. Elige «Conectar Telegram».",
 "Abre Telegram en el móvil y comprueba que usas la cuenta correcta. Si ya ves las opciones de teléfono o QR en TeleDisk, omite la configuración de la API.",
 "Si se solicitan API ID y API hash, abre my.telegram.org/apps. Introduce tu número con el prefijo internacional y el código recibido en Telegram.",
 "En «API development tools», abre tu aplicación o crea una. Introduce el título, el nombre corto y los demás datos obligatorios. Guarda, copia API ID y API hash en TeleDisk y continúa.",
 "Elige cómo iniciar sesión",
 "Código QR","En Telegram en tu móvil, abre Ajustes → Dispositivos → Vincular dispositivo. Escanea el QR de TeleDisk y confirma el acceso.",
 "Teléfono","Introduce tu número con el prefijo internacional, solicita el código y escríbelo en TeleDisk. Revisa el mensaje de Telegram en el móvil.",
 "Si se solicita, introduce la contraseña de verificación en dos pasos de Telegram. Nunca compartas contraseñas, códigos ni claves de API.",
 "TeleDisk abre o crea tu canal privado. Confirma si se te pide y abre Archivos. Mantén el canal privado y conserva sus mensajes.",
 "TeleDisk accede a tu cuenta de Telegram. Los archivos van directamente a Telegram. Si mantienes la conexión, el navegador guarda la sesión cifrada. Desconecta la cuenta o cierra sesión para borrarla."
],
fr:[
 "Connecter votre compte Telegram","Fermer",
 "Connectez-vous à TeleDisk Web avec votre adresse e-mail. Si nécessaire, inscrivez-vous et confirmez votre adresse. Choisissez « Connecter Telegram ».",
 "Ouvrez Telegram sur votre téléphone et vérifiez le compte actif. Si TeleDisk propose déjà le téléphone ou le code QR, passez au choix de la méthode.",
 "Si TeleDisk demande API ID et API hash, ouvrez my.telegram.org/apps. Saisissez votre numéro avec l’indicatif international et le code reçu sur Telegram.",
 "Dans « API development tools », ouvrez votre application ou créez-en une. Renseignez le titre, le nom court et les champs obligatoires. Enregistrez, copiez API ID et API hash dans TeleDisk et continuez.",
 "Choisissez une méthode de connexion",
 "Code QR","Dans Telegram sur votre téléphone, ouvrez Paramètres → Appareils → Connecter un appareil. Scannez le code QR de TeleDisk et confirmez.",
 "Téléphone","Saisissez votre numéro avec l’indicatif du pays, demandez le code puis saisissez-le dans TeleDisk. Consultez vos messages Telegram sur le téléphone.",
 "Si nécessaire, saisissez le mot de passe de vérification en deux étapes de Telegram. Ne partagez jamais vos mots de passe, codes ou clés API.",
 "TeleDisk ouvre ou crée votre canal privé. Confirmez si nécessaire et ouvrez Fichiers. Gardez le canal privé et conservez ses messages.",
 "TeleDisk accède à votre compte Telegram. Les fichiers vont directement sur Telegram. Si vous restez connecté, ce navigateur conserve la session chiffrée. Déconnectez le compte ou quittez votre session pour la supprimer."
],
hi:[
 "अपना Telegram खाता जोड़ें","बंद करें",
 "ईमेल से TeleDisk Web में लॉग इन करें। ज़रूरत हो तो पहले पंजीकरण करें और ईमेल सत्यापित करें। फिर Telegram जोड़ने का विकल्प चुनें।",
 "फ़ोन पर Telegram खोलकर सही खाते की पुष्टि करें। अगर TeleDisk में फ़ोन या QR का विकल्प दिख रहा है, तो सीधे लॉगिन का तरीका चुनें।",
 "अगर API ID और API hash माँगे जाएँ तो my.telegram.org/apps खोलें। देश कोड के साथ अपना नंबर और Telegram में मिला कोड दर्ज करें।",
 "API development tools में अपना ऐप खोलें या नया बनाएँ। शीर्षक, छोटा नाम और ज़रूरी जानकारी भरकर सेव करें। API ID और API hash को TeleDisk में पेस्ट करके आगे बढ़ें।",
 "लॉगिन का एक तरीका चुनें",
 "QR कोड","फ़ोन पर Telegram में सेटिंग्स → डिवाइस → डेस्कटॉप डिवाइस जोड़ें खोलें। TeleDisk का QR कोड स्कैन करें और पुष्टि करें।",
 "फ़ोन","देश कोड के साथ अपना नंबर दर्ज करें और कोड माँगें। फ़ोन पर Telegram का संदेश देखें और कोड TeleDisk में दर्ज करें।",
 "माँगे जाने पर Telegram के दो-चरणीय सत्यापन का पासवर्ड दर्ज करें। पासवर्ड, कोड और API कुंजियाँ कभी साझा न करें।",
 "TeleDisk आपका निजी चैनल खोलता या बनाता है। ज़रूरत पड़ने पर पुष्टि करें और फ़ाइलें खोलें। चैनल निजी रखें और उसके संदेश न मिटाएँ।",
 "TeleDisk आपके Telegram खाते तक पहुँच सकता है। फ़ाइलें सीधे Telegram जाती हैं। जुड़े रहने पर ब्राउज़र एन्क्रिप्ट किया सत्र सहेजता है। इसे हटाने के लिए कनेक्शन तोड़ें या साइन आउट करें।"
],
ar:[
 "ربط حسابك على Telegram","إغلاق",
 "سجّل الدخول إلى TeleDisk Web ببريدك الإلكتروني. أنشئ حسابًا وأكّد بريدك إذا لزم الأمر، ثم اختر ربط Telegram.",
 "افتح Telegram على هاتفك وتحقق من الحساب النشط. إذا ظهر خيار الهاتف أو رمز QR في TeleDisk، انتقل مباشرة إلى اختيار طريقة الدخول.",
 "إذا طُلب منك API ID وAPI hash، فافتح my.telegram.org/apps وأدخل رقم هاتفك مع رمز الدولة ثم الرمز الذي وصلك عبر Telegram.",
 "في API development tools افتح تطبيقك أو أنشئ تطبيقًا. أدخل العنوان والاسم المختصر والحقول المطلوبة واحفظها. انسخ API ID وAPI hash إلى TeleDisk وتابع.",
 "اختر طريقة لتسجيل الدخول",
 "رمز QR","على هاتفك افتح Telegram ثم الإعدادات ← الأجهزة ← ربط جهاز كمبيوتر. امسح رمز QR المعروض في TeleDisk وأكّد الدخول.",
 "الهاتف","أدخل رقمك مع رمز الدولة واطلب الرمز. راجع رسالة Telegram على هاتفك وأدخل الرمز في TeleDisk.",
 "أدخل كلمة مرور التحقق بخطوتين في Telegram إذا طُلبت. لا تشارك كلمات المرور أو الرموز أو مفاتيح API مع أحد.",
 "يفتح TeleDisk قناتك الخاصة أو ينشئها. أكّد الإنشاء إذا لزم الأمر ثم افتح الملفات. أبقِ القناة خاصة ولا تحذف رسائلها.",
 "يمكن لـ TeleDisk الوصول إلى حساب تيليجرام. تُرسل الملفات مباشرة إلى تيليجرام. إذا اخترت البقاء متصلاً، يحفظ المتصفح الجلسة مشفّرة. افصل الحساب أو سجّل الخروج لإزالتها."
],
zh:[
 "连接你的 Telegram 账户","关闭",
 "用电子邮箱登录 TeleDisk 网页版。如有需要，请先注册并验证邮箱，然后选择“连接 Telegram”。",
 "在手机上打开 Telegram，确认当前账户正确。如果 TeleDisk 已显示手机号或二维码选项，请直接选择登录方式。",
 "如果需要 API ID 和 API hash，请打开 my.telegram.org/apps，输入带国家代码的手机号码和 Telegram 收到的验证码。",
 "在“API development tools”中打开已有应用或创建一个应用。填写标题、短名称和其他必填项并保存。将 API ID 和 API hash 复制到 TeleDisk 后继续。",
 "选择一种登录方式",
 "二维码","在手机上的 Telegram 中依次打开设置 → 设备 → 连接桌面设备。扫描 TeleDisk 显示的二维码并确认登录。",
 "手机号","输入带国家代码的手机号码，获取验证码。查看手机上的 Telegram 消息，将验证码输入 TeleDisk。",
 "如果系统提示，请输入 Telegram 两步验证密码。切勿与他人分享密码、验证码或 API 密钥。",
 "TeleDisk 会打开或创建你的私人频道。如有提示，请确认创建，然后打开“文件”。请保持频道私密，不要删除其中的消息。",
 "TeleDisk 可访问你的 Telegram 账户。文件直接发送至 Telegram。选择保持登录后，此浏览器会保存加密会话。断开连接或退出登录即可删除会话。"
],
bn:[
 "আপনার Telegram অ্যাকাউন্ট যুক্ত করুন","বন্ধ করুন",
 "ইমেল দিয়ে TeleDisk Web-এ লগইন করুন। প্রয়োজনে আগে নিবন্ধন করে ইমেল যাচাই করুন। তারপর Telegram সংযোগের বিকল্প বেছে নিন।",
 "ফোনে Telegram খুলে সঠিক অ্যাকাউন্টটি সক্রিয় আছে কি না দেখুন। TeleDisk-এ ফোন বা QR বিকল্প দেখা গেলে সরাসরি লগইন পদ্ধতি বেছে নিন।",
 "API ID ও API hash চাইলে my.telegram.org/apps খুলুন। দেশের কোডসহ ফোন নম্বর এবং Telegram-এ পাওয়া কোড লিখুন।",
 "API development tools-এ আপনার অ্যাপ খুলুন বা নতুন অ্যাপ তৈরি করুন। শিরোনাম, সংক্ষিপ্ত নাম ও প্রয়োজনীয় তথ্য দিয়ে সংরক্ষণ করুন। API ID ও API hash কপি করে TeleDisk-এ বসিয়ে এগিয়ে যান।",
 "লগইনের একটি পদ্ধতি বেছে নিন",
 "QR কোড","ফোনের Telegram-এ সেটিংস → ডিভাইস → ডেস্কটপ ডিভাইস যুক্ত করুন খুলুন। TeleDisk-এর QR কোড স্ক্যান করে অনুমোদন দিন।",
 "ফোন","দেশের কোডসহ নম্বর দিয়ে কোড চান। ফোনে Telegram-এর বার্তা দেখে কোডটি TeleDisk-এ লিখুন।",
 "চাইলে Telegram-এর দুই ধাপের যাচাইকরণের পাসওয়ার্ড দিন। পাসওয়ার্ড, কোড বা API কী কাউকে দেবেন না।",
 "TeleDisk আপনার ব্যক্তিগত চ্যানেল খোলে বা তৈরি করে। প্রয়োজনে অনুমোদন দিয়ে ফাইল খুলুন। চ্যানেলটি ব্যক্তিগত রাখুন এবং বার্তা মুছবেন না।",
 "TeleDisk আপনার Telegram অ্যাকাউন্টে প্রবেশ করতে পারে। ফাইল সরাসরি Telegram-এ যায়। সংযুক্ত থাকলে ব্রাউজারে এনক্রিপ্ট করা সেশন সংরক্ষিত হয়। মুছতে সংযোগ বিচ্ছিন্ন করুন বা সাইন আউট করুন।"
],
ru:[
 "Подключение аккаунта Telegram","Закрыть",
 "Войдите в TeleDisk Web с помощью электронной почты. При необходимости зарегистрируйтесь и подтвердите адрес. Нажмите «Подключить Telegram».",
 "Откройте Telegram на телефоне и проверьте активный аккаунт. Если TeleDisk уже предлагает вход по номеру или QR-коду, переходите к выбору способа входа.",
 "Если нужны API ID и API hash, откройте my.telegram.org/apps. Введите номер телефона с кодом страны и код из сообщения Telegram.",
 "В разделе API development tools откройте своё приложение или создайте новое. Укажите название, короткое имя и другие обязательные данные. Сохраните их, скопируйте API ID и API hash в TeleDisk и продолжите.",
 "Выберите способ входа",
 "QR-код","В Telegram на телефоне откройте Настройки → Устройства → Подключить устройство. Отсканируйте QR-код TeleDisk и подтвердите вход.",
 "Телефон","Введите номер с кодом страны и запросите код. Откройте сообщение Telegram на телефоне и введите код в TeleDisk.",
 "При запросе введите пароль двухэтапной аутентификации Telegram. Никому не сообщайте пароли, коды и ключи API.",
 "TeleDisk откроет или создаст ваш частный канал. При необходимости подтвердите создание и откройте «Файлы». Оставьте канал частным и не удаляйте сообщения.",
 "TeleDisk получает доступ к вашему аккаунту Telegram. Файлы отправляются прямо в Telegram. Если вы решите остаться в системе, браузер сохранит сеанс в зашифрованном виде. Для удаления отключите аккаунт или выйдите из системы."
],
id:[
 "Hubungkan akun Telegram","Tutup",
 "Masuk ke TeleDisk Web dengan email. Jika perlu, daftar dan verifikasi email terlebih dahulu. Pilih Hubungkan Telegram.",
 "Buka Telegram di ponsel dan periksa akun yang aktif. Jika TeleDisk sudah menampilkan pilihan ponsel atau QR, langsung pilih cara masuk.",
 "Jika diminta memasukkan API ID dan API hash, buka my.telegram.org/apps. Masukkan nomor dengan kode negara dan kode yang dikirim melalui Telegram.",
 "Di API development tools, buka aplikasi Anda atau buat aplikasi baru. Isi judul, nama singkat, dan kolom wajib lainnya. Simpan, salin API ID dan API hash ke TeleDisk, lalu lanjutkan.",
 "Pilih satu cara masuk",
 "Kode QR","Di Telegram pada ponsel, buka Pengaturan → Perangkat → Hubungkan Perangkat Desktop. Pindai kode QR di TeleDisk dan konfirmasi.",
 "Ponsel","Masukkan nomor dengan kode negara, lalu minta kode. Periksa pesan Telegram di ponsel dan masukkan kodenya di TeleDisk.",
 "Jika diminta, masukkan kata sandi verifikasi dua langkah Telegram. Jangan bagikan kata sandi, kode, atau kunci API.",
 "TeleDisk membuka atau membuat kanal pribadi Anda. Konfirmasikan jika diminta, lalu buka File. Jaga kerahasiaan kanal dan jangan hapus pesannya.",
 "TeleDisk dapat mengakses akun Telegram Anda. File dikirim langsung ke Telegram. Jika Anda memilih tetap terhubung, browser menyimpan sesi terenkripsi. Putuskan koneksi atau keluar untuk menghapusnya."
]
}
export function infoButton(lang){
 const [title]=guides[lang]||guides.en
 return `<button type="button" class="td-info" aria-haspopup="dialog" aria-label="${title}" title="${title}"><span aria-hidden="true">i</span></button>`
}
export function showConnectionHelp(lang,{web=false,configured=false,openPortal,android}={}){
 if(document.querySelector('.td-help[open]'))return
 const [title,close,webStart,desktopStart,keys,create,choose,qr,scan,phone,code,password,channel,disconnect]=guides[lang]||guides.en
 const dialog=document.createElement('dialog')
 dialog.className='td-help'
 dialog.setAttribute('aria-labelledby','td-help-title')
 const portal='<a href="https://my.telegram.org/apps" target="_blank" rel="noopener noreferrer" dir="ltr">my.telegram.org/apps</a>'
 const steps=[android?android.start:web?webStart:desktopStart]
 if(!configured)steps.push((android?android.keys:keys).replace('my.telegram.org/apps',portal),create)
 const byPhone=`<div class="td-method"><b>${phone}</b> ${code}</div>`
 const byQR=`<div class="td-method"><b>${qr}</b> ${android?android.scan:scan}</div>`
 steps.push(`<strong>${choose}</strong>`+(android?byPhone+byQR:byQR+byPhone),password,channel)
 if(android)steps.push(android.files,android.session)
 if(web)steps.push(disconnect)
 dialog.innerHTML=`<div class="td-help-head"><h2 id="td-help-title">${title}</h2><button type="button" aria-label="${close}" autofocus>×</button></div><ol tabindex="0">${steps.map(s=>'<li>'+s+'</li>').join('')}</ol>`
 dialog.querySelector('button').onclick=()=>dialog.close()
 if(openPortal&&dialog.querySelector('a'))dialog.querySelector('a').onclick=e=>{e.preventDefault();openPortal()}
 dialog.addEventListener('close',()=>dialog.remove(),{once:true})
 document.body.append(dialog)
 dialog.showModal()
}
