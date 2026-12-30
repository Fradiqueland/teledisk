"""Recompute the index outside the build job. Publish the signed pointer last."""
import json, os, sys, zipfile, re
from pathlib import Path
from desktop_downloads import PLATFORMS, TAG, assets, gh, digest, publish
from component_build import ROOT, OUT, APP, read, sha, numeric, run, release, SUFFIXES

def manifest():
    version=read(APP/'package.json')['version']
    numeric(version)
    info=read(OUT/'revision.json')
    rev=info['revision']
    if info['version']!=version or type(rev)!=int or not 1<=rev<=65534:raise ValueError(info)
    components=read(OUT/'components.json')
    for v in components.values():numeric(v)
    for _,(suffix,_,required) in PLATFORMS.items():
        p=OUT/suffix
        if not p.is_file() or p.is_symlink() or not 1024**2<p.stat().st_size<1024**3:raise ValueError(suffix)
        if required:
            with zipfile.ZipFile(p) as z:
                if required not in z.namelist() or z.testzip():raise ValueError(suffix)
    if (OUT/'Windows-x64.zip').read_bytes() not in (OUT/'Setup.exe').read_bytes():raise ValueError('Setup mismatch')
    return dict(type='teledisk-components-v1',version=version,revision=rev,components=components,
                files={s:sha(OUT/s) for s in SUFFIXES},history=sha(OUT/'history.json'))

def channel(data):
    return json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode()

def deploy(data,bundle):
    version=data['version'];rev=data['revision']
    if (ROOT/'channel.json').read_bytes()!=channel(data):raise RuntimeError('Index changed')
    proof=ROOT/f'components-{version}.json'
    proof.write_bytes(json.dumps(dict(payload=channel(data).decode(),bundle=read(bundle))).encode())
    if proof.stat().st_size>200000:raise ValueError('Oversize component channel')
    # Only the trusted, locked verifier from this checkout runs in the publish job.
    run('node','-e',"""const c=require('./src/component-channel'),p=require(process.argv[1]);
      if(!c.verified(p,'win32-x64',require('./package.json').version,0))throw Error('invalid revision')""",str(proof))
    mirror=release(TAG)
    ident=mirror['id'];current=assets(ident)
    if json.loads(gh('api','repos/{owner}/{repo}/releases/latest'))['tag_name']!='v'+version:
        raise RuntimeError('Application version changed during build')
    if proof.name in current:
        gh('release','download',TAG,'-p',proof.name,'-O',str(ROOT/'prior-channel.json'))
        previous=json.loads(read(ROOT/'prior-channel.json')['payload'])
        if previous['revision']+1!=rev:raise RuntimeError('Stale revision')
    elif rev!=1:raise RuntimeError('Missing prior channel')
    prefix=f'TeleDisk-{version}-r{rev}-'
    for suffix in [*SUFFIXES,'history.json']:
        p=OUT/suffix
        dest=OUT/(prefix+suffix)
        p.rename(dest)
        publish(ident,dest,digest(dest))
    current=assets(ident)
    for suffix,h in {**data['files'],'history.json':data['history']}.items():
        if current[prefix+suffix]['digest']!='sha256:'+h:raise RuntimeError(suffix)
    expected=digest(proof)
    publish(ident,proof,expected)
    current=assets(ident)
    if current[proof.name]['digest']!=expected:raise RuntimeError('Channel mismatch')
    print(f'Published {version} r{rev}')
    # Keep the two previous revisions for clients completing an in-flight download.
    for name,item in current.items():
        match=re.fullmatch('TeleDisk-'+re.escape(version)+r'-r([0-9]+)-(.+)',name)
        if match and int(match[1])<rev-2 and match[2] in [*SUFFIXES,'history.json']:
            gh('api','-X','DELETE',f"repos/{{owner}}/{{repo}}/releases/assets/{item['id']}")
if __name__=='__main__':
    data=manifest()
    if len(sys.argv)==1:(ROOT/'channel.json').write_bytes(channel(data))
    else:deploy(data,Path(sys.argv[1]))
