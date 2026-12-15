"""Create a self-contained per-user installer for an already assembled app tree."""
from pathlib import Path, PurePosixPath
import hashlib, stat, shlex, zipfile, json

def installer(archive,mac,version):
    folder='TeleDisk.app' if mac else 'TeleDisk'
    exe='Contents/MacOS/Electron' if mac else 'TeleDisk'
    entries,links=[],[]
    with zipfile.ZipFile(archive) as z:
        if not (z.getinfo(folder+'/'+exe).external_attr>>16 & 0o111):
            raise ValueError('Missing executable')
        for i in z.infolist():
            n=i.filename
            if i.is_dir() or not n.startswith(folder+'/'):continue
            if '..' in PurePosixPath(n).parts or any(c in n for c in '\n\r\\'):
                raise ValueError('Unsafe archive entry')
            if stat.S_ISLNK(i.external_attr>>16):
                target=z.read(i).decode('utf8')
                if target.startswith('/') or '..' in PurePosixPath(target).parts:raise ValueError(n)
                links.append('[ "$(readlink '+shlex.quote(n)+')" = '+shlex.quote(target)+' ] || exit 1')
            else:
                h=hashlib.sha256()
                with z.open(i) as f:
                    for part in iter(lambda:f.read(1024*1024),b''): h.update(part)
                entries.append(h.hexdigest()+'  '+n)
    # Only recognize a known binary and app pair. Preserve the entire old tree.
    legacy=json.loads(Path(__file__).with_name('legacy-unix.json').read_text('utf8'))
    rel='Contents/Resources/app.asar' if mac else 'resources/app.asar'
    prefix=folder+'/'
    digests={entry[66+len(prefix):]:entry[:64] for entry in entries}
    known=[f"{v['exe']}:{v['app']}:{v['count']}" for k,v in legacy.items() if ('macOS' in k)==mac]
    known.append(f"{digests[exe]}:{digests.get(rel,'-')}:{len(entries)+len(links)}")
    script=Path(__file__).with_name('desktop-install.sh').read_text('utf8')
    for key,val in {'OS':'Darwin' if mac else 'Linux','EXE':exe,'VERSION':version,
                    'APP':folder,'PRIOR':'|'.join(known),'ASAR':rel,'COUNT':str(len(entries)),'LINKS':'\n '.join(links),
                    'HASHES':'\n'.join(entries)}.items():
        script=script.replace('@'+key+'@',val)
    return ('Install-TeleDisk.command' if mac else 'Install-TeleDisk.sh'),script.encode('utf8')

def append_installer(archive,mac,version):
    # Generated from the finished application, never from a user's extracted folder.
    folder='TeleDisk.app/' if mac else 'TeleDisk/'
    rel='Contents/Resources/td-files.json' if mac else 'resources/td-files.json'
    with zipfile.ZipFile(archive,'a') as z:
        records={}
        for i in z.infolist():
            if not i.filename.startswith(folder) or i.is_dir():continue
            key=i.filename[len(folder):]
            if key==rel or key in records:raise ValueError('Duplicate entry')
            if stat.S_ISLNK(i.external_attr>>16):
                records[key]='link:'+z.read(i).decode('utf8')
            else:
                h=hashlib.sha256()
                with z.open(i) as stream:
                    for part in iter(lambda:stream.read(1024*1024),b''):h.update(part)
                records[key]=h.hexdigest()
        info=zipfile.ZipInfo(folder+rel,(2026,12,12,12,0,0))
        info.create_system=3
        info.external_attr=(stat.S_IFREG|0o644)<<16
        z.writestr(info,json.dumps(records,sort_keys=True).encode('utf8'),compress_type=zipfile.ZIP_DEFLATED)
    filename,data=installer(archive,mac,version)
    with zipfile.ZipFile(archive,'a') as z:
        if filename in z.namelist():raise ValueError('Duplicate installer')
        info=zipfile.ZipInfo(filename,(2026,12,11,12,0,0))
        info.create_system=3
        info.external_attr=(stat.S_IFREG|0o755)<<16
        z.writestr(info,data,compress_type=zipfile.ZIP_DEFLATED)

