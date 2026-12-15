"""Run with python3 -B tests/test_desktop_install.py on Linux, macOS or Windows."""
import hashlib, os, shutil, stat, subprocess, sys, tempfile, unittest, zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from desktop_install import installer, append_installer

class DesktopInstallTests(unittest.TestCase):
    def make(self,mac):
        tmp=tempfile.TemporaryDirectory(prefix='td-install-check-')
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        app='TeleDisk.app' if mac else 'TeleDisk'
        exe='Contents/MacOS/Electron' if mac else 'TeleDisk'
        folder=root/app
        binary=folder/exe
        binary.parent.mkdir(parents=True,exist_ok=True)
        binary.write_bytes(os.urandom(600000))
        binary.chmod(0o755)
        (folder/'exemplo de áudio').write_text('dados',encoding='utf8')
        zfile=root/'sample.zip'
        with zipfile.ZipFile(zfile,'w') as z:
            for p in (binary,folder/'exemplo de áudio'):
                item=zipfile.ZipInfo(p.relative_to(root).as_posix())
                item.create_system=3
                item.external_attr=(stat.S_IFREG|0o755)<<16
                z.writestr(item,p.read_bytes())
            if mac:
                item=zipfile.ZipInfo(app+'/alias')
                item.create_system=3
                item.external_attr=(stat.S_IFLNK|0o777)<<16
                z.writestr(item,exe)
        append_installer(zfile,mac,'1.4.4')
        with zipfile.ZipFile(zfile) as z:
            inventory=app+('/Contents/Resources/td-files.json' if mac else '/resources/td-files.json')
            record=root/inventory
            record.parent.mkdir(parents=True,exist_ok=True)
            record.write_bytes(z.read(inventory))
            filename=z.namelist()[-1]
            self.assertTrue(z.getinfo(filename).external_attr>>16&0o111)
            code=z.read(filename)
            self.assertIn(hashlib.sha256(binary.read_bytes()).hexdigest().encode(),code)
            self.assertNotIn(b'@HASHES@',code)
            script=root/filename
            script.write_bytes(code)
        return root,script,folder,binary
    def test_platform_scripts(self):
        for mac in (True,False):
            _,script,_,_=self.make(mac)
            if os.name=='posix':subprocess.run(['/bin/bash','-n',script],check=True)
    @unittest.skipUnless(sys.platform.startswith('linux'),'Linux shell fixture')
    def test_copy_and_verify(self):
        for mac in (True,False):
            root,script,folder,binary=self.make(mac)
            if mac:
                # Model ditto with cp for this test only. No native macOS claims.
                (folder/'alias').symlink_to('Contents/MacOS/Electron')
                script.write_text(script.read_text('utf8').replace('$(uname -s)','Darwin').replace('/usr/bin/ditto','cp -a').replace('/usr/bin/shasum -a 256','sha256sum'),encoding='utf8')
            home=root/'Home with spaces'
            home.mkdir()
            destination=home/('Applications' if mac else '.local/opt')/folder.name
            def run(args=('--yes',)):
                return subprocess.run(['/bin/bash',script,*args],input=b'n\n',capture_output=True,timeout=12,env=dict(os.environ,HOME=str(home)))
            self.assertEqual(run(()).returncode,0)
            self.assertFalse(destination.exists())
            orig=binary.read_bytes()
            binary.write_bytes(b'changed')
            r=run()
            self.assertNotEqual(r.returncode,0)
            self.assertNotIn(b'100%',r.stdout)
            self.assertFalse(destination.exists())
            self.assertFalse(list(destination.parent.glob('.td-install.*')))
            binary.write_bytes(orig)
            r=run()
            self.assertEqual(r.returncode,0,r.stderr)
            for s in (b'  0%',b' 70%',b' 98%',b' 99%',b'100%'):self.assertIn(s,r.stdout)
            self.assertEqual((destination/binary.relative_to(folder)).read_bytes(),orig)
            r=run()
            self.assertEqual(r.returncode,0,r.stderr)
            previous=list(destination.parent.glob('TeleDisk-backup.*'))
            self.assertEqual(len(previous),1)
            self.assertEqual((previous[0]/binary.relative_to(root)).read_bytes(),orig)
            # Inject a failure between both renames. The old application must return.
            normal=script.read_text()
            script.write_text(normal.replace('mv -n "$stage/$app" "$parent/"','exit 23'))
            self.assertEqual(run().returncode,23)
            self.assertEqual((destination/binary.relative_to(folder)).read_bytes(),orig)
            script.write_text(normal)
            (destination/'keep').write_bytes(b'keep')
            self.assertNotEqual(run().returncode,0)
            self.assertEqual((destination/'keep').read_bytes(),b'keep')
if __name__=='__main__':unittest.main()
