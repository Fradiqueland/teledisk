<?php
declare(strict_types=1);
// Install outside the document root. This is a CLI updater, never an HTTP upload endpoint.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
const SITE='https://teledisk.antoniofradique.net';
const REPO='Fradiqueland/teledisk';
const API='https://api.github.com/repos/'.REPO;
const RAW='https://raw.githubusercontent.com/'.REPO;
const CHANNEL=RAW.'/build/web-stable/';
const UPDATES=__DIR__.'/web-updates';
const ROOT=__DIR__.'/..';
const VERSION='1.0.0-beta.15';
const REQUIRED=[
    'public_html/index.php','public_html/api.php','public_html/sw.js',
    'private/mailer/PHPMailer.php','private/mailer/SMTP.php','private/mailer/Exception.php','private/mailer/LICENSE',
    'public_html/assets/app.js','public_html/assets/style.css','public_html/assets/creator.css',
    'public_html/assets/latin.woff2','public_html/assets/latin-ext.woff2','public_html/assets/cyrillic.woff2',
    'public_html/assets/mtcute.wasm','public_html/assets/mtcute-simd.wasm',
    'public_html/assets/licenses.txt','public_html/assets/release.json'
];
function ensure(bool $cond,string $why): void {
    if (!$cond) throw new RuntimeException($why);
}
function decode(string $s): array {
    $out=json_decode($s,true,32,JSON_THROW_ON_ERROR);
    ensure(is_array($out),'Invalid metadata');
    return $out;
}
function download(string $url,int $limit=2097152): string {
    $ch=curl_init($url);
    $body='';
    curl_setopt_array($ch,[CURLOPT_FOLLOWLOCATION=>false,CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,CURLOPT_CONNECTTIMEOUT=>10,
        CURLOPT_TIMEOUT=>35,CURLOPT_USERAGENT=>'TeleDisk-Web-Update/15',
        CURLOPT_WRITEFUNCTION=>static function($ch,$buf)use(&$body,$limit){
            if(strlen($body)+strlen($buf)>$limit)return 0;
            $body.=$buf;return strlen($buf);
        }]);
    ensure(curl_exec($ch)!==false && curl_getinfo($ch,CURLINFO_RESPONSE_CODE)===200,'HTTPS check failed for '.parse_url($url,PHP_URL_HOST));
    return $body;
}
function validateRun(array $c,array $run,array $jobs): void {
    ensure($run['id']===$c['run'] && $run['run_attempt']===$c['attempt'] &&
        $run['repository']['full_name']===REPO && $run['head_repository']['full_name']===REPO &&
        $run['head_branch']==='main' && $run['head_sha']===$c['sha'] &&
        $run['path']==='.github/workflows/web.yml' && $run['status']==='completed' &&
        $run['conclusion']==='success' && in_array($run['event'],['schedule','push','workflow_dispatch'],true),'Unexpected workflow');
    $expected=['test','Web package '.$c['digest']];
    foreach($jobs['jobs'] as $j){
        if($j['run_id']===$c['run'] && $j['head_sha']===$c['sha'] && $j['conclusion']==='success'){
            $expected=array_diff($expected,[$j['name']]);
        }
    }
    ensure(!$expected,'Digest does not match GitHub Actions');
}
function allowed(string $file): bool {
    return in_array($file,REQUIRED,true) || preg_match('~^public_html/assets/bundle-[A-Z0-9]{8}\.js$~D',$file)===1;
}
function target(string $file): string {
    ensure(allowed($file),'Unexpected file');
    $path=ROOT.'/'.$file;
    $folder=realpath(ROOT).'/'.dirname($file);
    ensure(realpath(dirname($path))===$folder && !is_link($path) && (!file_exists($path)||is_file($path)),'Unsafe file path');
    return $path;
}
function unpackRelease(array $c,string $blob): array {
    ensure(hash_equals($c['digest'],hash('sha256',$blob)),'Archive checksum mismatch');
    $doc=decode(gzdecode($blob,16777216));
    $meta=$doc['release'];$files=$doc['files'];
    ensure($doc['site']===SITE && $meta['version']===VERSION && $meta['id']===$c['revision'] &&
        is_array($meta['components']) && count($files)<=100 && !array_diff(REQUIRED,array_keys($files)),'Invalid release');
    foreach ($files as $name=>$value) {
        target($name);
        $bytes=base64_decode($value,true);
        ensure($bytes!==false && $bytes!=='','Invalid file');
        $files[$name]=$bytes;
    }
    $embedded=decode($files['public_html/assets/release.json']);
    ensure($embedded==$meta && str_contains($files['public_html/index.php'],'beta15-'.$meta['id']),'Release mismatch');
    return [$meta,$files];
}
function putFile(string $path,string $bytes,int $mode=0600): void {
    $tmp=tempnam(dirname($path),'.td-');
    ensure($tmp!==false && dirname($tmp)===realpath(dirname($path)),'Cannot stage file');
    try{
        ensure(file_put_contents($tmp,$bytes)===strlen($bytes) && chmod($tmp,$mode) && rename($tmp,$path),'Cannot replace file');
        if(str_ends_with($path,'.php') && function_exists('opcache_invalidate')) @opcache_invalidate($path,true);
    }finally{if(is_file($tmp))unlink($tmp);}
}
function record(string $status,array $meta,array $changes): void {
    $p=UPDATES.'/history.json';
    $list=is_file($p)?decode(file_get_contents($p)):[];
    array_unshift($list,['time'=>time(),'status'=>$status,'version'=>$meta['version'],'id'=>$meta['id'],'changes'=>$changes]);
    putFile($p,json_encode(array_slice($list,0,30),JSON_THROW_ON_ERROR));
}
function restore(string $backup): void {
    $data=decode(file_get_contents($backup));
    foreach($data['files'] as $file=>$item){
        $path=target($file);
        if($item===null){
            if(is_file($path))ensure(unlink($path),'Cannot remove new file');
        }else putFile($path,base64_decode($item[0],true),$item[1]);
    }
    record('rollback',$data['meta'],[]);
}
function health(array $meta): void {
    $marker='beta15-'.$meta['id'];$nonce=bin2hex(random_bytes(6));
    $page=download(SITE.'/?check='.$nonce);
    ensure(str_contains($page,'assets/app.js?v='.$marker),'Incorrect home page');
    $session=decode(download(SITE.'/api.php?a=session&check='.$nonce));
    ensure(($session['ok']??false)===true && empty($session['setup']) && isset($session['settings']),'Session check failed');
    $app=download(SITE.'/assets/app.js?v='.$marker,4194304);
    ensure(hash_equals(hash_file('sha256',target('public_html/assets/app.js')),hash('sha256',$app)),'Incorrect browser bundle');
}
function applyRelease(array $c,string $blob,callable $probe): void {
    [$meta,$files]=unpackRelease($c,$blob);
    $state=UPDATES.'/state.json';
    $previous=is_file($state)?decode(file_get_contents($state)):[];
    ensure($c['run']>($previous['run']??0),'Stale revision');
    $oldMeta=target('public_html/assets/release.json');
    $old=is_file($oldMeta)?decode(file_get_contents($oldMeta))['components']:[];
    $changes=[];
    foreach($meta['components'] as $k=>$v){
        ensure(is_string($v) && (!isset($old[$k])||version_compare($v,$old[$k],'>=')),'Dependency downgrade');
        if(($old[$k]??null)!==$v)$changes[]=$k.' '.$v;
    }
    // Never touch config.php, access rules, database files, sessions or older lazy-loaded chunks.
    $ordered=['private/mailer/PHPMailer.php'=>2,'public_html/api.php'=>3,'public_html/assets/app.js'=>4,
              'public_html/sw.js'=>5,'public_html/assets/release.json'=>6,'public_html/index.php'=>7];
    uksort($files,fn($a,$b)=>($ordered[$a]??1)<=>($ordered[$b]??1));
    $before=[];
    foreach($files as $file=>$bytes){
        $path=target($file);
        ensure(is_writable(dirname($path)),'Cannot write release');
        $before[$file]=is_file($path)?[base64_encode(file_get_contents($path)),fileperms($path)&0777]:null;
    }
    $snapshot=UPDATES.'/backup-'.$c['run'].'.json';
    putFile($snapshot,json_encode(['meta'=>$meta,'files'=>$before],JSON_THROW_ON_ERROR));
    $journal=UPDATES.'/pending.json';
    putFile($journal,json_encode($c,JSON_THROW_ON_ERROR));
    try{
        foreach($files as $file=>$bytes){
            putFile(target($file),$bytes,$before[$file][1]??(str_starts_with($file,'private/')?0600:0644));
        }
        $probe($meta);
        record('installed',$meta,$changes);
        putFile($state,json_encode($c,JSON_THROW_ON_ERROR));
        ensure(unlink($journal),'Could not finish transaction');
    }catch(Throwable $e){
        restore($snapshot);
        putFile($state,json_encode($c+['blocked'=>true],JSON_THROW_ON_ERROR));
        unlink($journal);
        throw $e;
    }
    $snapshots=glob(UPDATES.'/backup-*.json');
    rsort($snapshots,SORT_NATURAL);
    foreach(array_slice($snapshots,3) as $p)if(preg_match('~/backup-\d+\.json$~D',$p))unlink($p);
}
function runUpdate(string $action): void {
    umask(0077);
    ensure(!is_link(UPDATES) && (is_dir(UPDATES)||mkdir(UPDATES,0700)),'Cannot open private updates folder');
    $lock=fopen(UPDATES.'/lock','c');
    ensure(flock($lock,LOCK_EX|LOCK_NB),'Another update is running');
    $config=require __DIR__.'/config.php';
    ensure(($config['url']??'')===SITE && !empty($config['secret']),'Unexpected installation');
    unset($config);
    $state=UPDATES.'/state.json';$journal=UPDATES.'/pending.json';
    $pending=is_file($journal);
    if($pending||$action==='--rollback'){
        $c=decode(file_get_contents($pending?$journal:$state));
        ensure(is_int($c['run']) && !isset($c['blocked']),'No rollback available');
        restore(UPDATES.'/backup-'.$c['run'].'.json');
        putFile($state,json_encode($c+['blocked'=>true],JSON_THROW_ON_ERROR));
        if($pending)unlink($journal);
        echo "Previous files restored\n";return;
    }
    $c=decode(download(CHANNEL.'channel.json',4096));
    ensure(is_int($c['run']) && is_int($c['attempt']) && preg_match('/^[a-f0-9]{40}$/D',$c['sha']) &&
        preg_match('/^[a-f0-9]{16}$/D',$c['revision']) && preg_match('/^[a-f0-9]{64}$/D',$c['digest']),'Bad channel');
    $last=is_file($state)?decode(file_get_contents($state)):[];
    if($c['run']<=($last['run']??0)){echo "No newer package\n";return;}
    $api=API.'/actions/runs/'.$c['run'].'/attempts/'.$c['attempt'];
    validateRun($c,decode(download($api)),decode(download($api.'/jobs')));
    $body=download(CHANNEL.'package.gz',8388608);
    if($action==='--check'){unpackRelease($c,$body);echo "Verified ".$c['revision']."\n";return;}
    ensure($action==='--apply','Invalid mode');
    applyRelease($c,$body,'health');
    echo "Installed ".$c['revision']."\n";
}
if(realpath($_SERVER['SCRIPT_FILENAME'])===__FILE__){
    try{runUpdate($argv[1]??'--check');}
    catch(Throwable $e){fwrite(STDERR,"TeleDisk update failed at line ".$e->getLine()."\n");exit(1);}
}
