<?php
declare(strict_types=1);
function sendJson(array $value=[],int $status=200): never {
    http_response_code($status);
    echo json_encode($value+['ok'=>true,'csrf'=>$_SESSION['csrf']??null],JSON_UNESCAPED_UNICODE|JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
function deny(string $e,int $status=400): never {
    global $db;
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    sendJson(['ok'=>false,'error'=>$e],$status);
}
function sql(string $s,array $args=[]): PDOStatement {
    global $db; $st=$db->prepare($s); $st->execute($args); return $st;
}
function one(string $s,array $args=[]): mixed { return sql($s,$args)->fetchColumn(); }
function row(string $s,array $args=[]): array|false { return sql($s,$args)->fetch(); }
function randomId(): string { return bin2hex(random_bytes(24)); }
function input(string $key,int $max=400): string {
    global $in; $v=$in[$key]??'';
    if(!is_string($v)||strlen($v)>$max||str_contains($v,"\0")) deny('invalid');
    return $v;
}
function number(string $key,int $lo,int $hi): int {
    global $in; $n=filter_var($in[$key]??null,FILTER_VALIDATE_INT);
    if ($n===false||$n<$lo||$n>$hi) deny('invalid');
    return $n;
}
function email(string $key='email'): string {
    $s=strtolower(trim(input($key,190)));
    if (!filter_var($s,FILTER_VALIDATE_EMAIL)) deny('invalid');
    return $s;
}
function passwordHash(): string {
    $p=input('password',72); if(strlen($p)<12) deny('weak');
    return password_hash($p,defined('PASSWORD_ARGON2ID')?PASSWORD_ARGON2ID:PASSWORD_DEFAULT);
}
function seal(string $data,bool $open=false): string {
    global $cfg;
    if($data==='')return '';
    $key=hash_hmac('sha256','smtp',$cfg['secret'],true);
    if($open){
        $raw=base64_decode($data,true);
        $out=openssl_decrypt(substr($raw,28),'aes-256-gcm',$key,OPENSSL_RAW_DATA,substr($raw,0,12),substr($raw,12,16));
        if($out===false)throw new RuntimeException(); return $out;
    }
    $iv=random_bytes(12);$body=openssl_encrypt($data,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag);
    if($body===false)throw new RuntimeException();return base64_encode($iv.$tag.$body);
}
function install(): void {
    global $mysql;
    $id=$mysql?'BIGINT PRIMARY KEY AUTO_INCREMENT':'INTEGER PRIMARY KEY AUTOINCREMENT';
    $end=$mysql?' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci':'';
    foreach([
        "users"=>"id $id,email VARCHAR(190) UNIQUE NOT NULL,pass VARCHAR(255) NOT NULL,role VARCHAR(10) DEFAULT 'user',plan VARCHAR(10) DEFAULT 'free',state VARCHAR(10) DEFAULT 'pending',epoch INT DEFAULT 1,created BIGINT,last_login BIGINT DEFAULT 0",
        'settings'=>'id INT PRIMARY KEY,body TEXT NOT NULL',
        'mfa'=>'uid BIGINT PRIMARY KEY,seed VARCHAR(255),last_step BIGINT,recovery CHAR(64)',
        'tokens'=>'digest CHAR(64) PRIMARY KEY,uid BIGINT,kind VARCHAR(10),expires BIGINT',
        'rates'=>'bucket CHAR(64) PRIMARY KEY,hits INT,until_at BIGINT',
        'events'=>"id $id,uid BIGINT,kind VARCHAR(48),at_time BIGINT",
    ] as $table=>$cols) sql("CREATE TABLE IF NOT EXISTS td_$table ($cols)$end");
}
function rate(string $what,int $limit,int $window=900): void {
    global $mysql,$cfg;
    $bucket=hash_hmac('sha256',$what.'|'.($_SERVER['REMOTE_ADDR']??'').'|'.intdiv(time(),$window),$cfg['secret']);
    sql('INSERT INTO td_rates(bucket,hits,until_at) VALUES (?,1,?) '.($mysql?'ON DUPLICATE KEY UPDATE hits=hits+1':'ON CONFLICT(bucket) DO UPDATE SET hits=hits+1'),[$bucket,time()+$window]);
    if((int)one('SELECT hits FROM td_rates WHERE bucket=?',[$bucket])>$limit)deny('slow',429);
}
function clean():void {
    $t=time();sql('DELETE FROM td_rates WHERE until_at<?',[$t]);sql('DELETE FROM td_tokens WHERE expires<?',[$t]);

    sql('DELETE FROM td_events WHERE at_time<?',[$t-30*86400]);
}
function eventLog(string $kind,int $uid=0):void {
    sql('INSERT INTO td_events(uid,kind,at_time) VALUES(?,?,?)',[$uid,$kind,time()]);
}
function sendMail(string $to,string $subject,string $body):bool {
    global $settings;
    foreach(['Exception','SMTP','PHPMailer'] as $f)require_once __DIR__."/mailer/$f.php";
    try{
        $m=new \PHPMailer\PHPMailer\PHPMailer(true); $m->CharSet='UTF-8';
        if($settings['host']!==''){
            $m->isSMTP(); $m->Host=$settings['host'];$m->Port=$settings['port'];$m->Timeout=12;
            $m->SMTPSecure=$settings['port']===465?'ssl':'tls';
            $m->SMTPAuth=$settings['username']!=='';
            $m->Username=$settings['username'];$m->Password=seal($settings['smtp'],true);
        }
        $m->setFrom($settings['from'],'TeleDisk');$m->addAddress($to);$m->Subject=$subject;$m->Body=$body;
        return $m->send();
    }catch(Throwable){eventLog('mail_failed');return false;}
}
function issue(array $u,string $kind):void {
    global $cfg;
    $token=randomId();
    sql('DELETE FROM td_tokens WHERE uid=? AND kind=?',[$u['id'],$kind]);
    sql('INSERT INTO td_tokens(digest,uid,kind,expires) VALUES(?,?,?,?)',[hash('sha256',$token),$u['id'],$kind,time()+1800]);
    $label=$kind==='verify'?'Confirmar o email / Verify email':'Repor palavra-passe / Reset password';
    sendMail($u['email'],'TeleDisk · '.$label,$label."\n\n".$cfg['url'].'/#'.$kind.'='.$token."\n\n30 min. Se não pediste esta mensagem, ignora-a. / If you didn't request this, ignore it.");
}
function rotate():void {
    session_regenerate_id(true); $_SESSION=['csrf'=>randomId()];
}
function signedIn(array $u):void {
    rotate();$_SESSION['uid']=$u['id'];$_SESSION['epoch']=$u['epoch'];$_SESSION['since']=time();
    sql('UPDATE td_users SET last_login=? WHERE id=?',[time(),$u['id']]); eventLog('login',(int)$u['id']);
}
function requireAdmin():void {
    global $me;if(($me['role']??'')!=='admin')deny('denied',403);
}
function publicSettings():array {
    global $settings,$me;
    $out=array_intersect_key($settings,array_flip($me?['register','verify','langs','apiId','apiHash']:['register','verify','langs']));
    if($me)$out['telegramMiB']=$settings[$me['plan']==='premium'?'telegramPremiumMiB':'telegramFreeMiB'];
    return $out;
}
function base32Key(string $raw):string {
    $alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';$bits='';$out='';
    foreach(unpack('C*',$raw) as $byte)$bits.=sprintf('%08b',$byte);
    foreach(str_split($bits,5) as $part)$out.=$alphabet[bindec(str_pad($part,5,'0'))];
    return $out;
}
function otpAt(string $seed,int $step):string {
    $mac=hash_hmac('sha1',pack('N2',0,$step),$seed,true);
    $n=unpack('N',substr($mac,ord($mac[19])&15,4))[1]&0x7fffffff;
    return sprintf('%06d',$n%1000000);
}
function matchOtp(string $seed,string $code):int {
    $now=intdiv(time(),30);
    foreach([$now,$now-1,$now+1] as $step)if(hash_equals(otpAt($seed,$step),$code))return $step;
    deny('otp',403);
}
function factor(int $uid,string $code):bool {
    $f=row('SELECT * FROM td_mfa WHERE uid=?',[$uid]);
    if(!$f)return false;
    if($f['recovery']&&hash_equals($f['recovery'],hash('sha256',$code))){
        if(sql("UPDATE td_mfa SET recovery='' WHERE uid=? AND recovery=?",[$uid,$f['recovery']])->rowCount()!==1)deny('otp',403);
        return true;
    }
    $step=matchOtp(hex2bin(seal($f['seed'],true)),$code);
    if(sql('UPDATE td_mfa SET last_step=? WHERE uid=? AND last_step<? AND seed=?',[$step,$uid,$step,$f['seed']])->rowCount()!==1)deny('otp',403);
    return false;
}
function info():never {
    global $me;
    if($me)$me['mfa']=(bool)one('SELECT uid FROM td_mfa WHERE uid=?',[$me['id']]);
    sendJson(['user'=>$me?array_intersect_key($me,array_flip(['id','email','role','plan','mfa'])):null,'settings'=>publicSettings()]);
}
function connectDB(array $cfg):PDO {
    $db=new PDO($cfg['dsn'],$cfg['user'],$cfg['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
    if($db->getAttribute(PDO::ATTR_DRIVER_NAME)==='sqlite'){$db->exec('PRAGMA foreign_keys=ON');$db->exec('PRAGMA busy_timeout=4000');}
    return $db;
}
