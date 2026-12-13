"""Package release archives from verified upstream runtimes and the built app.asar."""
import sys,hashlib,struct,zipfile,plistlib,stat,os
from pathlib import Path
from desktop_install import append_installer
base=Path(__file__).resolve().parent.parent
os.chdir(base)
out=base.parent/'Distribuicao'
import json
version=json.loads((base/'package.json').read_text('utf8'))['version']
src=out/('TeleDisk-'+version)/'resources'
runtime=Path(sys.argv[1] if len(sys.argv)>1 else os.environ.get('TD_RUNTIME',base.parent/'runtime'))
hashes={
 'linux-x64':('12d485d751fd7b301898d7186704f8826e639d9d246be12edc7f3bb0090e768d','linux-amd64','76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31','Linux-x64'),
 'darwin-arm64':('6ccded869a1211225ae94258a0988429fe02aedbdafd979e09fb91c9445a01b3','osx-arm64','f8a11796fca19cf93e8f2ea9975c63ce976b48975af3f3ccf734441479eac292','macOS-Apple-Silicon'),
 'darwin-x64':('1c1610dd4f2176690ad8b89a4db62f1beef155c05db372bd5c5c4493f5bc3091','osx-amd64','e87e6578a46f1f4fc6c47f06cc998b738c6ef4499ead8409f1a85fef63386213','macOS-Intel')}
asar=(src/'app.asar').read_bytes()
sha=hashlib.sha256(asar[16:16+struct.unpack_from('<I',asar,12)[0]]).hexdigest()
def add(z,name,buf,perms=0o644):
 info=zipfile.ZipInfo(name,(2026,12,12,10,0,0));info.create_system=3;info.external_attr=(stat.S_IFREG|perms)<<16
 z.writestr(info,buf,compress_type=zipfile.ZIP_DEFLATED,compresslevel=4)
for target,(es,rn,rs,platform) in hashes.items():
 if len(sys.argv)>2 and target!=sys.argv[2]:continue
 mac=target.startswith('darwin')
 f=runtime/('electron-v45.7.0-'+target+'.zip')
 r=runtime/('rclone-v1.76.1-'+rn+'.zip')
 for path,expect in [(f,es),(r,rs)]:
  if hashlib.sha256(path.read_bytes()).hexdigest()!=expect:raise ValueError(f'Checksum inválido: {path.name}')
 final=out/('TeleDisk-'+version+'-'+platform+'.zip')
 prefix='TeleDisk.app/Contents/Resources/' if mac else 'TeleDisk/resources/'
 with zipfile.ZipFile(f) as inp,zipfile.ZipFile(final,'w',zipfile.ZIP_DEFLATED) as z:
  for entry in inp.infolist():
   fname=entry.filename
   if fname.endswith('default_app.asar'):continue
   buf=inp.read(entry)
   if mac:
    fname=fname.replace('Electron.app/','TeleDisk.app/',1)
    if fname=='TeleDisk.app/Contents/Info.plist':
     v=plistlib.loads(buf);v.update(CFBundleName='TeleDisk',CFBundleIdentifier='net.antoniofradique.teledisk',CFBundleDisplayName='TeleDisk',CFBundleShortVersionString=version,CFBundleVersion=version,ElectronAsarIntegrity={'Resources/app.asar':{'algorithm':'SHA256','hash':sha}})
     buf=plistlib.dumps(v)
    if fname.endswith('Contents/Resources/electron.icns'):
     png=Path('assets/icon.png').read_bytes()
     buf=b'icns'+struct.pack('>I',len(png)+16)+b'ic10'+struct.pack('>I',len(png)+8)+png
   else:fname='TeleDisk/'+('TeleDisk' if fname=='electron' else fname)
   entry.filename=fname
   z.writestr(entry,buf,compress_type=zipfile.ZIP_DEFLATED,compresslevel=4)
  add(z,prefix+'app.asar',asar)
  for p in (src/'app.asar.unpacked').rglob('*'):
   if p.is_file():add(z,prefix+p.relative_to(src).as_posix(),p.read_bytes(),0o755 if p.suffix=='.node' else 0o644)
  with zipfile.ZipFile(r) as rz:
   add(z,prefix+'vendor/rclone',rz.read(r.stem+'/rclone'),0o755)
   add(z,prefix+'vendor/rclone-README.txt',rz.read(r.stem+'/README.txt'))
  add(z,'LEIA-ME.txt',Path('README.md').read_bytes())
  add(z,'NOTICE.txt',Path('NOTICE.txt').read_bytes())
 append_installer(final,mac,version)
 with zipfile.ZipFile(final) as z:
  assert z.testzip() is None
  assert z.read(prefix+'app.asar')==asar
  assert z.getinfo(prefix+'vendor/rclone').external_attr>>16&0o111
  assert z.getinfo('TeleDisk.app/Contents/MacOS/Electron' if mac else 'TeleDisk/TeleDisk').external_attr>>16&0o111
  if mac: assert plistlib.loads(z.read('TeleDisk.app/Contents/Info.plist'))['CFBundleName']=='TeleDisk'
 print(platform,final.stat().st_size,flush=True)
