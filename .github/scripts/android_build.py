"""Resolve Android runtime dependencies in a throwaway checkout before the emulator tests."""
import hashlib, json, os, re, subprocess, zipfile
from pathlib import Path
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[2]
android = root / 'TeleDiskAndroid'
web = root / 'TeleDiskWeb'
def get(*args, cwd=root):
    return subprocess.check_output(args,cwd=cwd,text=True).strip()
def numeric(v):
    if not re.fullmatch(r'\d+\.\d+\.\d+',v): raise ValueError(v)
    return tuple(map(int,v.split('.')))
def read(f): return json.loads(f.read_text())
def output(file,key,val):
    if file in os.environ:
        with open(os.environ[file],'a') as f: print(f'{key}={val}',file=f)
def scan():
    manifest = android/'AndroidManifest.xml'
    xml = manifest.read_text()
    version = re.search(r'android:versionName="([\d.]+)"',xml)[1]
    base = int(re.search(r'android:versionCode="(\d+)"',xml)[1])
    release = json.loads(get('gh','api','repos/{owner}/{repo}/releases/tags/android-latest'))
    item, = [a for a in release['assets'] if a['name']=='TeleDisk.apk']
    digest = item['digest'].removeprefix('sha256:')
    current = re.search(r'/tag/android-v([\d.]+)\)',release['body'])[1]
    if digest not in release['body'] or numeric(current)>numeric(version): raise ValueError('Invalid stable channel')
    previous = {}
    revision = 0
    if current==version:
        # Never ship application changes from main on the daily dependency channel.
        tag = 'android-v'+version
        # Android 0.8.0 imports shared modules. Use its exact released Web tree,
        # even when the independently deployed website has moved on.
        if version=='0.8.0':
            pinned='a6da137a877d784637a64ae206db17c8a6549b65'
            if get('git','rev-parse',tag+'^{commit}')!=pinned: raise ValueError('Android tag moved')
            if get('git','rev-parse','HEAD:TeleDiskWeb')!=get('git','rev-parse',pinned+':TeleDiskWeb'):
                if os.getenv('GITHUB_ACTIONS')!='true' or os.getenv('RUNNER_ENVIRONMENT')!='github-hosted':
                    raise ValueError('Only restore shared files in a disposable hosted checkout')
                get('git','restore','--source='+pinned,'--staged','--worktree','--','TeleDiskWeb')
                get('git','diff','--exit-code',pinned,'--','TeleDiskWeb')
        elif get('git','rev-parse',tag+':TeleDiskWeb')!=get('git','rev-parse','HEAD:TeleDiskWeb'):
            raise ValueError('Unreleased Web changes')
        for path in ['TeleDiskAndroid','TeleDisk/NOTICE.txt']:
            if get('git','rev-parse',tag+':'+path)!=get('git','rev-parse','HEAD:'+path):
                raise ValueError('Unreleased changes: '+path)
        get('gh','release','download','android-latest','-p','TeleDisk.apk','-O','prior.apk')
        if hashlib.sha256(Path('prior.apk').read_bytes()).hexdigest()!=digest: raise ValueError('APK changed')
        with zipfile.ZipFile('prior.apk') as apk:
            build = json.loads(apk.read('assets/build.json'))
            previous = json.loads(apk.read('assets/components.json'))
        if build['version']!=version or build['code']!=base+build['revision']: raise ValueError('Invalid build')
        revision = build['revision']+1
    elif os.getenv('GITHUB_EVENT_NAME')=='schedule':
        print('Waiting for a maintainer build of the new base version')
        return
    if not 0<=revision<=65534: raise ValueError('Revision limit')
    manifest.write_text(xml.replace(f'versionCode="{base}"',f'versionCode="{base+revision}"'))
    # The Android client shares Web source modules. Only change the throwaway copy of its npm inputs.
    pkg = read(web/'package.json')
    for name in pkg['dependencies']:
        if name in ['playwright','esbuild','mp4box']: continue # tests, bundler and web-only video
        latest = get('npm','view',name,'dist-tags.latest',cwd=web)
        if numeric(latest)>numeric(pkg['dependencies'][name]):pkg['dependencies'][name]=latest
    (web/'package.json').write_text(json.dumps(pkg,indent=2)+'\n')
    flags = ['--ignore-scripts','--no-audit','--no-fund']
    get('npm','update','--package-lock-only',*flags,cwd=web)
    for name,dep in read(web/'package-lock.json')['packages'].items():
        if name and (not dep['resolved'].startswith('https://registry.npmjs.org/') or not dep['integrity'].startswith('sha512-')):
            raise ValueError('Unexpected dependency source: '+name)
    get('npm','ci',*flags,cwd=web)
    metadata = get('curl','-fsSL','--retry','3','https://dl.google.com/dl/android/maven2/androidx/work/work-runtime/maven-metadata.xml')
    versions = ElementTree.fromstring(metadata).findall('./versioning/versions/version')
    latest = max((v.text for v in versions if re.fullmatch(r'\d+\.\d+\.\d+',v.text)),key=numeric)
    gradle = android/'build.gradle'
    text = gradle.read_text()
    pinned = re.search(r'work-runtime:([\d.]+)',text)[1]
    if numeric(latest)>numeric(pinned):gradle.write_text(text.replace('work-runtime:'+pinned,'work-runtime:'+latest))
    os.environ['TD_REVISION']=str(revision)
    get('node','bundle.mjs',cwd=android)
    components = read(android/'out/assets/components.json')
    for name,v in components.items():
        if numeric(v)<numeric(previous.get(name,'0.0.0')): raise ValueError('Downgrade: '+name)
    if components==previous:
        print('No component changes')
        return
    print(version,'revision',revision,{k:v for k,v in components.items() if previous.get(k)!=v})
    output('GITHUB_ENV','TD_REVISION',revision)
    output('GITHUB_OUTPUT','changed','true')
    Path('candidate').mkdir()
    Path('candidate/previous.txt').write_text(digest)
if __name__=='__main__': scan()
