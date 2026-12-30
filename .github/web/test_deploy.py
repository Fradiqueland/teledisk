"""Run the real updater in a temporary beta 14 layout without external writes."""
import hashlib, os, shutil, subprocess, tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as tmp:
    site=Path(tmp)
    (site/'private/mailer').mkdir(parents=True)
    (site/'public_html/assets').mkdir(parents=True)
    files=['private/config.php','private/data.dat','private/.htaccess','public_html/.htaccess','public_html/assets/bundle-12345678.js']
    for f in files:(site/f).write_bytes(os.urandom(96))
    (site/'public_html/index.php').write_bytes(b'old installation')
    (site/'private/mailer/SMTP.php').write_bytes(b'old mailer')
    shutil.copy(root/'TeleDiskWeb/private/web-update.php',site/'private')
    shutil.copy(root/'web-package/package.gz',site)
    saved={f:hashlib.sha256((site/f).read_bytes()).digest() for f in files}
    (site/'test.php').write_text(r"""<?php
require __DIR__.'/private/web-update.php';
function reject(callable $run):void{
    try{$run();}catch(Throwable){return;}throw new Exception('Should have been rejected');
}
mkdir(UPDATES,0700);
$blob=file_get_contents('package.gz');
$data=decode(gzdecode($blob));
$c=['run'=>123,'attempt'=>1,'sha'=>str_repeat('a',40),'revision'=>$data['release']['id'],'digest'=>hash('sha256',$blob)];
$run=['id'=>123,'run_attempt'=>1,'head_sha'=>$c['sha'],'repository'=>['full_name'=>REPO],'head_repository'=>['full_name'=>REPO],
    'head_branch'=>'main','event'=>'schedule','path'=>'.github/workflows/web.yml','status'=>'completed','conclusion'=>'success'];
$j=['run_id'=>123,'head_sha'=>$c['sha'],'conclusion'=>'success'];
$jobs=['jobs'=>[$j+['name'=>'test'],$j+['name'=>'Web package '.$c['digest']]]];
validateRun($c,$run,$jobs);
reject(fn()=>validateRun($c,array_replace($run,['head_branch'=>'other']),$jobs));
reject(fn()=>validateRun($c,$run,['jobs'=>[$j+['name'=>'test']]]));
reject(fn()=>unpackRelease($c,$blob.'!'));
foreach(['private/config.php','public_html/.htaccess','../oops.php','private/web-update.php','public_html/assets/a.php'] as $name){
    $bad=$data;$bad['files'][$name]=base64_encode('unsafe');$body=gzencode(json_encode($bad));
    reject(fn()=>unpackRelease(array_replace($c,['digest'=>hash('sha256',$body)]),$body));
}
reject(fn()=>applyRelease($c,$blob,fn()=>throw new Exception('Failed health check')));
ensure(file_get_contents('public_html/index.php')==='old installation' && file_get_contents('private/mailer/SMTP.php')==='old mailer'
    && !file_exists('public_html/assets/release.json'),'Rollback broken');
ensure(decode(file_get_contents(UPDATES.'/state.json'))['blocked']===true,'Failed build not blocked');
$c['run']++;
applyRelease($c,$blob,function($meta){
    ensure(str_contains(file_get_contents('public_html/index.php'),'beta15-'.$meta['id']),'Old application');
});
ensure(decode(file_get_contents(UPDATES.'/history.json'))[0]['status']==='installed','History');
reject(fn()=>applyRelease($c,$blob,fn()=>null));
symlink('config.php','private/test-link');
reject(fn()=>target('private/test-link'));
echo "Verified source, digest, restricted paths, upgrade, history, rollback and replay protection\n";
""")
    subprocess.run([os.environ.get('PHP','php'),'test.php'],cwd=site,check=True)
    assert all(hashlib.sha256((site/f).read_bytes()).digest()==h for f,h in saved.items())
    print('Configuration, user data, access rules and lazy-loaded chunks preserved')
