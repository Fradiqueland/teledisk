"""Rebuild dependencies in a disposable, read-only Actions checkout of the released application."""
import hashlib, json, os, re, shutil, subprocess, sys, zipfile
from pathlib import Path
from desktop_downloads import PLATFORMS, TAG, assets, gh

ROOT=Path(__file__).resolve().parents[2]
APP=ROOT/'TeleDisk'
BUILD=APP/'build'
OUT=ROOT/'candidate'
CACHE=ROOT/'inputs'
SUFFIXES=[v[0] for v in PLATFORMS.values()]
NPM=shutil.which('npm')
def read(path):return json.loads(path.read_text('utf8'))
def save(path,data):path.write_text(json.dumps(data,indent=2)+'\n',encoding='utf8')
def sha(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def run(*cmd,cwd=APP):
    subprocess.run(cmd,cwd=cwd,check=True)
def get(*cmd,cwd=APP):
    return subprocess.check_output(cmd,cwd=cwd,text=True).strip()
def numeric(v):
    if not re.fullmatch(r'(?:0|[1-9]\d{0,6})(?:\.(?:0|[1-9]\d{0,6})){2}',v):raise ValueError(v)
    return tuple(map(int,v.split('.')))
def change(path,old,new):
    s=path.read_text('utf8')
    if old not in s:raise ValueError(f'Unrecognized build input {path.name}: {old}')
    path.write_text(s.replace(old,new),encoding='utf8')
def fetch(url,dest,expected=None):
    run('curl','-fsSL','--proto','=https','--retry','3','--max-time','420',url,'-o',dest)
    if expected and sha(dest)!=expected:raise ValueError(f'SHA256 mismatch: {dest}')
    return dest
def release(tag):
    return json.loads(gh('api','repos/{owner}/{repo}/releases/tags/'+tag))
def asset(tag,name,dest,expected):
    gh('release','download',tag,'--pattern',name,'--dir',str(dest))
    path=dest/name
    if sha(path)!=expected:raise ValueError(name)
    return path
def prior(version):
    name=f'components-{version}.json'
    entries=assets(release(TAG)['id'])
    if name not in entries:
        if name+'.previous' in entries or name+'.pending' in entries:raise RuntimeError('Incomplete channel update')
        return None
    p=asset(TAG,name,CACHE,entries[name]['digest'].removeprefix('sha256:'))
    code="""const c=require('./src/component-channel'),f=require(process.argv[1]);
    const d=c.attest(f);c.select(d,'win32-x64',require('./package.json').version,0);
    console.log(JSON.stringify(d))"""
    return json.loads(get('node','-e',code,str(p)))
def scan():
    CACHE.mkdir()
    pkg=read(APP/'package.json')
    version=pkg['version']
    numeric(version)
    # The scheduled job must never ship untagged application code.
    if get('git','rev-parse','HEAD:TeleDisk')!=get('git','rev-parse','v'+version+':TeleDisk'):
        raise RuntimeError('App tree differs from released tag')
    run(NPM,'ci','--ignore-scripts','--omit=optional','--no-audit','--no-fund')
    prev=prior(version)
    base=read(APP/'src/components.json')
    old=prev['components'] if prev else base
    for name in ['electron',*pkg['dependencies']]:
        group=pkg['devDependencies' if name=='electron' else 'dependencies']
        v=json.loads(get(NPM,'view',name,'dist-tags.latest','--json'))
        if numeric(v)>numeric(group[name]):group[name]=v
    save(APP/'package.json',pkg)
    run(NPM,'update','--package-lock-only','--ignore-scripts','--omit=dev','--omit=optional','--no-audit','--no-fund')
    for key,p in read(APP/'package-lock.json')['packages'].items():
        if key and (not p.get('resolved','').startswith('https://registry.npmjs.org/') or not p.get('integrity','').startswith('sha512-')):
            raise ValueError(f'Unexpected package source: {key}')
    run('node','build/components.cjs')
    new=read(APP/'src/components.json')
    rc=json.loads(gh('api','repos/rclone/rclone/releases/latest'))
    win=json.loads(gh('api','repos/winfsp/winfsp/releases/latest'))
    if any(v['draft'] or v['prerelease'] for v in [rc,win]):raise ValueError('Non-stable dependency')
    new['rclone']=rc['tag_name'].removeprefix('v')
    msi=max((a for a in win['assets'] if re.fullmatch(r'winfsp-\d+\.\d+\.\d+\.msi',a['name'])),
            key=lambda a:numeric(a['name'][7:-4]))
    new['WinFsp']=msi['name'][7:-4]
    for k,v in new.items():
        if numeric(v)<numeric(old.get(k,'0.0.0')):raise ValueError('Refusing downgrade of '+k)
    changed={k:v for k,v in new.items() if old.get(k)!=v}
    if not changed and new==old:
        print('No component changes');return
    rev=(prev['revision'] if prev else 0)+1
    if rev>65534:raise ValueError('Revision limit')
    print('Revision',rev,changed,flush=True)
    save(CACHE/'plan.json',dict(version=version,revision=rev,base=base,new=new,prev=prev,
         driver={'tag':win['tag_name'],'name':msi['name'],'hash':msi['digest'].removeprefix('sha256:')}))
    if os.getenv('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'],'a') as f:f.write('changed=true\n')
def base_history(version):
    sys.path.insert(0,str(BUILD))
    from installer import inventory
    tag='v'+version
    files={a['name']:a['digest'].removeprefix('sha256:') for a in release(tag)['assets']}
    signed=read(ROOT/'.github/desktop-updates'/(version+'.json'))
    for item in signed.values():
        if files[item['url'].split('/')[-1]]!=item['sha256']:raise ValueError('Base release mismatch')
    history={'windows':{},'unix':{}}
    for suffix in SUFFIXES:
        if suffix=='Setup.exe':continue
        name=f'TeleDisk-{version}-{suffix}'
        archive=asset(tag,name,CACHE,files[name])
        record(history,archive,version,suffix,inventory)
    return history
def record(history,archive,product,suffix,inventory):
    if suffix=='Windows-x64.zip':
        history['windows'][product]=inventory(archive)
        return
    mac=suffix.startswith('macOS')
    prefix='TeleDisk.app/' if mac else 'TeleDisk/'
    with zipfile.ZipFile(archive) as z:
        def digest(name):return hashlib.sha256(z.read(prefix+name)).hexdigest()
        history['unix'][f'TeleDisk-{product}-{suffix[:-4]}']=dict(
            exe=digest('Contents/MacOS/Electron' if mac else 'TeleDisk'),
            app=digest('Contents/Resources/app.asar' if mac else 'resources/app.asar'),
            count=sum(i.filename.startswith(prefix) and not i.is_dir() for i in z.infolist()))
def history_for(plan):
    version=plan['version'];p=plan['prev']
    if not p:return base_history(version)
    name=f"TeleDisk-{version}-r{p['revision']}-history.json"
    return read(asset(TAG,name,CACHE,p['history']))
def native(plan):
    old,new=plan['base'],plan['new']
    rt=ROOT/'runtime';vendor=ROOT/'vendor'
    rt.mkdir();vendor.mkdir()
    windows=BUILD/'windows.py';unix=BUILD/'unix.py';deps=BUILD/'Dependencies.cs'
    test=APP/'tests/SetupChecks.cs'
    electron=new['Electron'];clone=new['rclone'];driver=new['WinFsp']
    # Electron's checksums come from the integrity-locked npm tarball.
    sums=read(APP/'node_modules/electron/checksums.json')
    old_sums=read(CACHE/'electron.json')
    spec=unix.read_text('utf8')
    rc_sums=fetch(f'https://downloads.rclone.org/v{clone}/SHA256SUMS',rt/'rclone-sums').read_text('utf8')
    for platform,rc in [('win32-x64','windows-amd64'),('darwin-x64','osx-amd64'),('darwin-arm64','osx-arm64'),('linux-x64','linux-amd64')]:
        file=windows if platform=='win32-x64' else unix
        en=f'electron-v{electron}-{platform}.zip'
        fetch(f'https://github.com/electron/electron/releases/download/v{electron}/{en}',rt/en,sums[en])
        change(file,old_sums[f"electron-v{old['Electron']}-{platform}.zip"],sums[en])
        rn=f'rclone-v{clone}-{rc}.zip'
        expected=next(l[:64] for l in rc_sums.splitlines() if l.split() and l.split()[-1].lstrip('*')==rn)
        fetch(f'https://downloads.rclone.org/v{clone}/{rn}',rt/rn,expected)
        prior='dd427474e0cdb8bf1461c742340c893f153ec7bede92e5c1c80659248ec1dfa8' if file==windows else re.search("'"+rc+"','([a-f0-9]{64})'",spec)[1]
        change(file,prior,expected)
    stream=BUILD/'stream_mount.py'
    if clone!=old['rclone']:
        module='github.com/rclone/rclone@v'+clone
        info=json.loads(get('go','mod','download','-json',module,cwd=rt))
        if not re.fullmatch('h1:[A-Za-z0-9+/]+=*',info['Sum']):raise ValueError('Unverified rclone module')
        change(stream,old['rclone'],clone)
        change(stream,re.search("CHECKSUM='([^']+)'",stream.read_text())[1],info['Sum'])
    run(sys.executable,stream,rt/'stream.exe')
    if clone!=old['rclone']:
        change(windows,'077d3a5caa9e4292d9b5a425412c45e0816b3eedd576797c7c7397279fcccb2e',sha(rt/'stream.exe'))
    m=plan['driver']
    if not re.fullmatch(r'v[0-9.]+',m['tag']):raise ValueError('Unexpected WinFsp tag')
    fetch(f"https://github.com/winfsp/winfsp/releases/download/{m['tag']}/{m['name']}",vendor/'winfsp.msi',m['hash'])
    license=fetch(f"https://raw.githubusercontent.com/winfsp/winfsp/{m['tag']}/License.txt",vendor/'LICENSE-winfsp.txt')
    if driver!=old['WinFsp']:
        run('pwsh','-NoProfile','-Command',"if((Get-AuthenticodeSignature vendor/winfsp.msi).Status -ne 'Valid'){exit 1}",cwd=ROOT)
        for f in [deps,windows,APP/'main.js']:
            change(f,'36ce01f9eedbbe6842b7fb4bedc79d7d4f71983e8aceb6877b46a07b331c7e19',m['hash'])
        change(windows,'68ae2fa9d8e6110ebdc9a236beecf118e279f8a26530daf09c9e682c231f7879',sha(license))
        change(APP/'tests/dependencies.test.js',old['WinFsp'],driver)
    for k in ['Electron','rclone','WinFsp','teleproto','qrcode','big-integer']:
        if old[k]!=new[k]:
            change(windows,old[k],new[k])
            if k in ['Electron','rclone']:change(unix,old[k],new[k])
    keys=['Electron','rclone','WinFsp','teleproto','qrcode','big-integer']
    def targets(items):return ','.join(json.dumps(items[k]) for k in keys)
    change(deps,targets(old),targets(new))
    change(test,old['Electron'],electron)
    change(test,'46.0.0','999.0.0')
    change(test,old['WinFsp'],driver)
    change(test,'2.3.0','999.0.0')
def build():
    plan=read(CACHE/'plan.json');version=plan['version'];rev=plan['revision']
    history=history_for(plan)
    save(CACHE/'history.json',history)
    for v,inventory in history['windows'].items():
        if not re.fullmatch(re.escape(version)+r'(?:\.\d+)?',v):raise ValueError('Unexpected history record')
        (BUILD/('legacy-'+v+'.sha256')).write_text(inventory,encoding='utf8')
    legacy=BUILD/'legacy-unix.json'
    save(legacy,{**read(legacy),**history['unix']})
    save(APP/'src/revision.json',{'revision':rev})
    save(APP/'src/components.json',plan['new'])
    change(BUILD/'Setup.cs','const string Version = "'+version+'"',f'const string Version = "{version}.{rev}"')
    change(BUILD/'Setup.cs',f'"{version}.0"',f'"{version}.{rev}"')
    # The Windows handover harness uses a synthetic owner for the exact prior revision.
    hand=APP/'tests/test_handover.py'
    change(hand,version,f'{version}.{rev}')
    change(hand,'1.4.5',version+('.'+str(rev-1) if rev>1 else ''))
    shutil.copyfile(APP/'node_modules/electron/checksums.json',CACHE/'electron.json')
    run(NPM,'ci','--ignore-scripts','--omit=optional','--no-audit','--no-fund')
    native(plan)
    run(NPM,'test')
    run(sys.executable,'-B','-m','unittest','discover','-s','tests','-p','test_*.py')
    prod=ROOT/'prod';prod.mkdir()
    for f in ['package.json','package-lock.json']:shutil.copyfile(APP/f,prod/f)
    run(NPM,'ci','--omit=dev','--omit=optional','--ignore-scripts','--no-audit','--no-fund',cwd=prod)
    os.environ.update(TD_VENDOR=str(ROOT/'vendor'),TD_MODULES=str(prod/'node_modules'))
    run(sys.executable,'-B','build/windows.py')
    run(sys.executable,'-B','build/unix.py')
    sys.path.insert(0,str(BUILD))
    from installer import inventory
    OUT.mkdir()
    for suffix in SUFFIXES:
        f=ROOT/'Distribuicao'/f'TeleDisk-{version}-{suffix}'
        if suffix!='Setup.exe':record(history,f,f'{version}.{rev}',suffix,inventory)
        f.rename(OUT/suffix)
    save(OUT/'history.json',history)
    save(OUT/'components.json',plan['new'])
    save(OUT/'revision.json',{'version':version,'revision':rev})
if __name__=='__main__':
    {'scan':scan,'build':build}[sys.argv[1]]()
