"""Build only in an isolated CI checkout. No credentials or site data in the payload."""
import base64, gzip, hashlib, io, json, os, re, subprocess, sys, zipfile
from pathlib import Path
from urllib.request import urlopen

APP=Path(__file__).resolve().parents[2]/'TeleDiskWeb'
OUT=APP.parent/'web-package'
def version(v):
    if not re.fullmatch(r'\d+[.]\d+[.]\d+',v): raise ValueError(v)
    return tuple(map(int,v.split('.')))
def get(*args):
    return subprocess.check_output(args,cwd=APP,text=True).strip()
def read(path):
    return json.loads((APP/path).read_bytes())
def resolve():
    if os.getenv('RUNNER_ENVIRONMENT')!='github-hosted': raise RuntimeError('Disposable checkout required')
    pkg=read('package.json')
    for name,pinned in pkg['dependencies'].items():
        latest=get('npm','view',name,'dist-tags.latest')
        if version(latest)>version(pinned): pkg['dependencies'][name]=latest
    (APP/'package.json').write_text(json.dumps(pkg,indent=2)+'\n')
    flags=['--no-fund','--ignore-scripts','--no-audit']
    get('npm','update','--package-lock-only',*flags)
    for name,dep in read('package-lock.json')['packages'].items():
        if name and (not dep['resolved'].startswith('https://registry.npmjs.org/') or not dep['integrity'].startswith('sha512-')):
            raise ValueError('Untrusted npm source: '+name)
    get('npm','ci',*flags)
    mail=APP/'private/mailer'
    current=re.search(r"const VERSION = '([0-9.]+)'",(mail/'PHPMailer.php').read_text())[1]
    repo='repos/PHPMailer/PHPMailer'
    stable=json.loads(get('gh','api',repo+'/releases/latest'))
    latest=stable['tag_name'].removeprefix('v')
    if stable['draft'] or stable['prerelease']: raise ValueError('No stable mailer')
    if version(latest)>version(current):
        commit=get('gh','api',repo+'/commits/v'+latest,'--jq','.sha')
        if not re.fullmatch('[a-f0-9]{40}',commit):raise ValueError('Invalid mailer revision')
        with urlopen('https://codeload.github.com/PHPMailer/PHPMailer/zip/'+commit,timeout=60) as res:
            with zipfile.ZipFile(io.BytesIO(res.read(8*1024*1024))) as z:
                for f in ['LICENSE','src/Exception.php','src/PHPMailer.php','src/SMTP.php']:
                    (mail/Path(f).name).write_bytes(z.read('PHPMailer-'+commit+'/'+f))
        if f"const VERSION = '{latest}'" not in (mail/'PHPMailer.php').read_text():raise ValueError('Wrong PHPMailer version')
    print('Resolved npm and PHPMailer dependencies')
def pack():
    info=read('public_html/assets/release.json')
    if info['version']!='1.0.0-beta.15' or not re.fullmatch('[0-9a-f]{16}',info['id']):raise ValueError('Invalid build')
    paths=['public_html/'+f for f in ('api.php','sw.js','index.php')]
    paths+=['private/mailer/'+f for f in ['PHPMailer.php','SMTP.php','Exception.php','LICENSE']]
    paths+=['public_html/assets/'+f for f in ['style.css','creator.css','licenses.txt','mtcute.wasm','mtcute-simd.wasm',
             'latin.woff2','latin-ext.woff2','cyrillic.woff2','release.json']]
    for path in read('outputs.json'):
        if not re.fullmatch(r'public_html/assets/(?:app|bundle-[A-Z0-9]{8})[.]js',path):raise ValueError('Unexpected bundle')
        paths.append(path)
    files={}
    for path in paths:
        f=APP/path
        if not f.is_file() or f.resolve()!=f:raise ValueError(path)
        files[path]=base64.b64encode(f.read_bytes()).decode()
    data=dict(site='https://teledisk.antoniofradique.net',release=info,files=files)
    payload=gzip.compress(json.dumps(data,sort_keys=True,separators=(',',':')).encode(),mtime=0)
    OUT.mkdir(exist_ok=True)
    (OUT/'package.gz').write_bytes(payload)
    digest=hashlib.sha256(payload).hexdigest()
    print('Verified bundle',info['id'],digest)
    if os.environ.get('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'],'a') as f:
            print('digest='+digest,file=f)
            print('revision='+info['id'],file=f)
if __name__=='__main__':
    {'resolve':resolve,'pack':pack}[sys.argv[1]]()
