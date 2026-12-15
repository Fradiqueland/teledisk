"""Isolated Windows handover. Never uses the installed app, real data or registry."""
import os, sys, tempfile, subprocess, shutil, zipfile, time
from pathlib import Path
import unittest
BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'build'))
import installer

@unittest.skipUnless(os.name=='nt','Windows required')
class Handover(unittest.TestCase):
 def test_restart_portable(self):
  with tempfile.TemporaryDirectory(prefix='td-handover-') as name:
   root=Path(name).resolve()
   app=root/'old'
   app.mkdir()
   (app/'resources').mkdir()
   (app/'TeleDisk-data').mkdir()
   settings=app/'TeleDisk-data'/'data.test'
   settings.write_text('keep')
   compiler=Path(os.environ['SystemRoot'])/'Microsoft.NET'/'Framework64'/'v4.0.30319'/'csc.exe'
   old=app/'TeleDisk.exe'
   new=root/'updated.exe'
   for exe,version,body in [(old,'1.4.2','Console.ReadLine();'),(new,'1.4.3','System.IO.File.WriteAllText("ran.txt","OK");')]:
    code=root/'test.cs'
    code.write_text('using System;[assembly:System.Reflection.AssemblyInformationalVersion("'+version+'")] class Entry {static void Main(){'+body+'}}')
    subprocess.run([compiler,'/nologo','/target:exe','/out:'+str(exe),code],check=True)
   (app/'resources'/'app.asar').write_bytes(b'old')
   (app/'resources'/'portable.flag').write_text('TeleDisk 1.4.2')
   with zipfile.ZipFile(root/'prior.zip','w') as z:
    for fn in ['TeleDisk.exe','resources/app.asar','resources/portable.flag']:z.write(app/fn,fn)
   with zipfile.ZipFile(root/'new.zip','w') as z:
    z.write(new,'TeleDisk.exe')
    z.writestr('resources/app.asar',b'new')
    z.writestr('resources/portable.flag','TeleDisk 1.4.3')
   bd=root/'build'
   bd.mkdir()
   for f in (BASE/'build').iterdir():
    if f.suffix in ('.sha256','.cs'):shutil.copyfile(f,bd/f.name)
   (bd/'legacy-1.4.2.sha256').write_bytes(installer.inventory(root/'prior.zip').encode('utf-8'))
   (root/'assets').mkdir()
   shutil.copyfile(BASE/'assets/icon.ico',root/'assets/icon.ico')
   previous=installer.HERE
   try:
    installer.HERE=bd
    installer.make_installer(root/'new.zip',root/'release.exe')
   finally: installer.HERE=previous
   for accept in [False,True]:
    owner=subprocess.Popen([old],cwd=app,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
    try:
     helper=subprocess.Popen([root/'release.exe','--background-portable',str(owner.pid),'hidden'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
     try:
      import threading
      timer=threading.Timer(40,helper.kill)
      timer.start()
      try:line=helper.stdout.readline()
      finally:timer.cancel()
      self.assertEqual(line.strip(),b'READY',helper.stderr.read() if not line else line)
      self.assertEqual((app/'resources/app.asar').read_bytes(),b'old')
      helper.stdin.write(b'INSTALL\n' if accept else b'CANCEL\n')
      helper.stdin.flush()
      owner.communicate(input=b'\n',timeout=10)
      out,err=helper.communicate(timeout=45)
      self.assertEqual(helper.returncode,0,err)
     finally:
      if helper.poll() is None:helper.kill();helper.wait()
    finally:
     if owner.poll() is None:owner.kill();owner.wait()
    self.assertEqual(settings.read_text(),'keep')
    self.assertEqual((app/'resources/app.asar').read_bytes(),b'new' if accept else b'old')
   for _ in range(50):
    if (app/'ran.txt').exists():break
    time.sleep(.1)
   self.assertEqual((app/'ran.txt').read_text(),'OK')
   self.assertFalse(any(app.glob('.td-*')))
if __name__=='__main__':unittest.main()

