<?php
declare(strict_types=1);
ini_set('display_errors','0');
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: private, no-store'); header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
require __DIR__.'/../private/core.php';
set_exception_handler(function(Throwable $e){
    global $db;
    if(isset($db)&&$db->inTransaction())$db->rollBack();
    error_log('TeleDisk Web '.get_class($e).' '.basename($e->getFile()).' '.$e->getLine());
    deny('server',500);
});
$path=__DIR__.'/../private/config.php';
if(!is_file($path))deny('configuration',503);
$cfg=require $path;
if(strlen($cfg['secret']??'')<32)deny('configuration',503);
$local=preg_match('~^http://(127\.0\.0\.1|localhost):[0-9]+$~D',$cfg['url']);
if(!$local&&(!str_starts_with($cfg['url'],'https://')||empty($_SERVER['HTTPS'])||$_SERVER['HTTPS']==='off'))deny('https',403);
if(($_SERVER['HTTP_ORIGIN']??$cfg['url'])!==$cfg['url']||($_SERVER['HTTP_SEC_FETCH_SITE']??'same-origin')==='cross-site')deny('denied',403);
if(!in_array($_SERVER['REQUEST_METHOD'],['GET','POST'],true))deny('invalid',405);
session_name($local?'tdlocal':'__Host-tdweb');
ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');ini_set('session.gc_maxlifetime','7200');
session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>!$local,'httponly'=>true,'samesite'=>'Lax']);
session_start();
if(time()-($_SESSION['last']??time())>7200||time()-($_SESSION['since']??time())>43200)rotate();
$_SESSION['csrf']??=randomId();$_SESSION['last']=time();
$action=$_GET['a']??'session';$in=[];
if(!in_array($action,[
    'session','setup','login','logout','register','forgot','resend','reset','verify',
    'deviceKey','mfaStart','mfaOn','mfaOff','password','log','admin','member','options','mailtest'
],true))deny('invalid',404);
if($action!=='session'){
    if($_SERVER['REQUEST_METHOD']!=='POST'||!hash_equals($_SESSION['csrf'],$_SERVER['HTTP_X_CSRF']??''))deny('expired',403);
    if((int)($_SERVER['CONTENT_LENGTH']??0)>65536)deny('limit',413);
    if(!str_starts_with($_SERVER['CONTENT_TYPE']??'','application/json'))deny('invalid');
    $in=json_decode(file_get_contents('php://input',false,null,0,65536),true,10);
    if(!is_array($in))deny('invalid');
}
$db=connectDB($cfg);$mysql=$db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql';
$lock=$mysql?' FOR UPDATE':'';
try{$raw=one('SELECT body FROM td_settings WHERE id=1');}
catch(PDOException $e){
    if(!in_array($e->getCode(),['42S02','HY000'],true))throw $e;$raw=false;
}
if(!$raw){
    if($action==='session')sendJson(['setup'=>true]);
    if($action!=='setup'||!hash_equals($cfg['secret'],input('secret')))deny('denied',403);
    $email=email();$hash=passwordHash();install();
    $settings=['register'=>false,'verify'=>true,'langs'=>['en','pt','es','fr','hi','ar','zh','bn','ru','id'],'apiId'=>0,'apiHash'=>'','from'=>$cfg['from'],'host'=>'','username'=>'','smtp'=>'','port'=>587,'telegramFreeMiB'=>0,'telegramPremiumMiB'=>0];
    $db->beginTransaction();sql('INSERT INTO td_settings(id,body) VALUES(1,?)',[json_encode($settings)]);
    sql("INSERT INTO td_users(email,pass,role,state,plan,created) VALUES(?,?,'admin','active','premium',?)",[$email,$hash,time()]);$db->commit();
    $me=row('SELECT * FROM td_users WHERE email=?',[$email]);signedIn($me);info();
}
// Legacy link budgets must never limit a Telegram catalogue.
$settings=json_decode($raw,true,12,JSON_THROW_ON_ERROR)+['telegramFreeMiB'=>0,'telegramPremiumMiB'=>0];
$me=isset($_SESSION['uid'])?row('SELECT * FROM td_users WHERE id=?',[$_SESSION['uid']]):false;
if($me&&($me['state']!=='active'||(int)$me['epoch']!==(int)$_SESSION['epoch'])){$me=false;rotate();}
if($action==='session')info();
if($action==='logout'){rotate();sendJson();}
if(random_int(1,60)===1)clean();
if(in_array($action,['login','register','forgot','resend'],true)){
    rate('auth',35);$email=email();rate('auth'.$email,10);
    $u=row('SELECT * FROM td_users WHERE email=?',[$email]);
    if($action==='login'){
        $valid=password_verify(input('password',72),$u['pass']??'$2y$12$2bOz8Y8QFqvmeG91Ofn5muLmaIrHeZhT/GBeL9jeTf7oOQTRPKvUO');
        if(!$valid||!$u||$u['state']==='blocked')deny('credentials',401);
        if($u['state']==='pending')deny('pending',403);
        $recovery=factor((int)$u['id'],trim(input('otp',64)));
        signedIn($u);if($recovery)$_SESSION['recovered']=time();$me=$u;info();
    }
    rate('mail',10);rate('mail'.$email,4);
    if($action==='register'){
        if(!$settings['register'])deny('closed',403);
        $hash=passwordHash();
        if(!$u){
            sql('INSERT INTO td_users(email,pass,state,created) VALUES(?,?,?,?)',[$email,$hash,$settings['verify']?'pending':'active',time()]);
            $u=row('SELECT * FROM td_users WHERE email=?',[$email]);
            if($settings['verify'])issue($u,'verify');
            eventLog('registered',(int)$u['id']);
        }
    }elseif($u&&$action==='forgot'&&$u['state']==='active')issue($u,'reset');
    elseif($u&&$action==='resend'&&$u['state']==='pending')issue($u,'verify');
    sendJson();
}
if(in_array($action,['reset','verify'],true)){
    rate('tokens',20);$digest=hash('sha256',input('token',48));$db->beginTransaction();
    $uid=one('SELECT uid FROM td_tokens WHERE digest=? AND kind=? AND expires>?'.$lock,[$digest,$action,time()]);
    if(!$uid)deny('expired');
    if($action==='verify'){
        if(!password_verify(input('password',72),(string)one('SELECT pass FROM td_users WHERE id=?',[$uid])))deny('credentials',403);
        sql("UPDATE td_users SET state='active' WHERE id=? AND state='pending'",[$uid]);
    }
    else sql("UPDATE td_users SET pass=?,epoch=epoch+1 WHERE id=? AND state='active'",[passwordHash(),$uid]);
    sql('DELETE FROM td_tokens WHERE uid=?',[$uid]);$db->commit();rotate();sendJson();
}
if(!$me)deny('expired',401);
$uid=(int)$me['id'];
if($action==='deviceKey'){
    $id=input('id',36);
    if(!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$id))deny('invalid');
    // Per-user factor only. No Telegram authorization or file is sent to PHP.
    $context=implode('|',['td-remember-v1',$uid,(int)$me['epoch'],$id]);
    sendJson(['account'=>(string)$uid,'factor'=>hash_hmac('sha256',$context,$cfg['secret'])]);
}
if(in_array($action,['mfaStart','mfaOn','mfaOff'],true)){
    rate('mfa',12);
    if(!password_verify(input('current',72),$me['pass']))deny('credentials');
    $on=one('SELECT uid FROM td_mfa WHERE uid=?',[$uid]);
    if($action==='mfaOff'){
        if(!$on)deny('invalid');
        if(time()-($_SESSION['recovered']??0)>600)factor($uid,trim(input('otp',64)));
        $db->beginTransaction();sql('DELETE FROM td_mfa WHERE uid=?',[$uid]);
    }else{
        if($on)deny('invalid');
        if($action==='mfaStart'){
            $seed=random_bytes(20);$_SESSION['enrolling']=[bin2hex($seed),time()+600];
            sendJson(['base32'=>base32Key($seed)]);
        }
        if(($_SESSION['enrolling'][1]??0)<time())deny('expired');
        $seed=$_SESSION['enrolling'][0];$step=matchOtp(hex2bin($seed),trim(input('otp',6)));
        $backup=bin2hex(random_bytes(16));$db->beginTransaction();
        sql('INSERT INTO td_mfa (uid,seed,last_step,recovery) VALUES (?,?,?,?)',[$uid,seal($seed),$step,hash('sha256',$backup)]);
    }
    sql('UPDATE td_users SET epoch=epoch+1 WHERE id=?',[$uid]);$db->commit();
    $me['epoch']++;signedIn($me);eventLog($action,$uid);
    sendJson(['backup'=>$backup??null]);
}
if($action==='password'){
    rate('pass',10);if(!password_verify(input('current',72),$me['pass']))deny('credentials');
    $db->beginTransaction();sql('UPDATE td_users SET pass=?,epoch=epoch+1 WHERE id=?',[passwordHash(),$uid]);
    sql('DELETE FROM td_tokens WHERE uid=?',[$uid]);$db->commit();$me['epoch']++;signedIn($me);sendJson();
}
if($action==='log'){
    rate('events',80);$kind=input('kind',32);
    if(!in_array($kind,['connected','uploaded','downloaded','telegram_error','sync_error','integrity_error'],true))deny('invalid');
    eventLog($kind,$uid);sendJson();
}
requireAdmin();
if($action==='admin'){
    clean();$page=number('page',0,100000);$start=$page*50;
    sendJson(['users'=>sql("SELECT id,email,role,plan,state,created,last_login FROM td_users ORDER BY id DESC LIMIT 50 OFFSET $start")->fetchAll(),
    'count'=>(int)one('SELECT COUNT(*) FROM td_users'),
    'webRelease'=>json_decode((string)@file_get_contents(__DIR__.'/assets/release.json'),true)?:null,
    'webHistory'=>json_decode((string)@file_get_contents(__DIR__.'/../private/web-updates/history.json'),true)?:[],
    'events'=>sql('SELECT kind,uid,at_time FROM td_events ORDER BY id DESC LIMIT 50')->fetchAll(),
    'stats'=>sql('SELECT kind,COUNT(*) AS total FROM td_events GROUP BY kind')->fetchAll(),
    'options'=>array_intersect_key($settings,array_flip(['register','verify','langs','apiId','apiHash','from','host','username','port','telegramFreeMiB','telegramPremiumMiB'])),'hasSmtp'=>$settings['smtp']!=='']);
}
if($action==='member'){
    $target=number('id',1,PHP_INT_MAX);$plan=input('plan');$state=input('state');
    if(!in_array($plan,['free','premium'],true)||!in_array($state,['active','pending','blocked'],true))deny('invalid');
    if(!sql("UPDATE td_users SET plan=?,state=?,epoch=epoch+1 WHERE id=? AND role='user'",[$plan,$state,$target])->rowCount())deny('denied',403);
    eventLog('member_updated',$target);sendJson();
}
if($action==='options'){
    $host=trim(input('host',180));$hash=input('apiHash',32);$id=number('apiId',0,2147483647);
    if($host!==''&&(!filter_var($host,FILTER_VALIDATE_DOMAIN,FILTER_FLAG_HOSTNAME)||!str_contains($host,'.')))deny('invalid');
    if($id?!preg_match('/^[a-f0-9]{32}$/iD',$hash):$hash!=='')deny('invalid');
    $langs=array_values(array_intersect(['en','pt','es','fr','hi','ar','zh','bn','ru','id'],explode(',',input('langs'))));
    if(!$langs)deny('invalid');$port=number('port',1,65535);if(!in_array($port,[465,587,2525],true))deny('invalid');
    $settings=['apiId'=>$id,'apiHash'=>$hash,'langs'=>$langs,'register'=>($in['register']??false)===true,'verify'=>($in['verify']??false)===true,
        'telegramFreeMiB'=>number('telegramFreeMiB',0,2147483647),'telegramPremiumMiB'=>number('telegramPremiumMiB',0,2147483647),
        'host'=>$host,'port'=>$port,'username'=>input('username',190),'from'=>email('from'),
        'smtp'=>input('smtp')!==''?seal(input('smtp')):($host===$settings['host']&&empty($in['clearSmtp'])?$settings['smtp']:'')];
    sql('UPDATE td_settings SET body=? WHERE id=1',[json_encode($settings,JSON_THROW_ON_ERROR)]);eventLog('options_updated',$uid);info();
}
if($action==='mailtest'){
    rate('testmail',6);if(!sendMail($me['email'],'TeleDisk Web','SMTP OK · TeleDisk Web'))deny('mail');sendJson();
}
deny('invalid',404);
