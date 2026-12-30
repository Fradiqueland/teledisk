using System;
using System.IO;
using System.Reflection;
using System.Collections.Generic;
using System.Security.Cryptography;

// This entry point is compiled only for the isolated installer regression tests.
// It never invokes Setup.Main, shell links, registration or real installation.
static class SetupChecks {
    static void Check(bool condition, string name) {
        if (!condition) throw new Exception(name);
    }
    static string Hash(string file) {
        using (var stream = File.OpenRead(file))
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }
    static string Latest(int i,string json) {
        using(var stream=new MemoryStream(System.Text.Encoding.UTF8.GetBytes(json))) return Setup.ParseLatest(i,stream);
    }
    static void Dependencies(string root) {
        Check(Setup.Describe(3,"2.26.22","1.237.1").Contains("Substituir GramJS"),"replace client");
        Check(Setup.Number("45.10.0")>Setup.Number("45.9.9"),"numeric comparison");
        Check(Setup.Number("2.2.26323.0")==Setup.Number("2.2.26323"),"four-part version");
        foreach(var bad in new[]{null,"1.2","1.2.3-rc.1","45.8.3\n","v2.0.5","1.0.0 /i a.msi","-1.0.3"})
            Check(Setup.Number(bad)==null,"untrusted version "+bad);
        Check(Latest(0,"{\"version\":\"45.10.1\"}")=="45.10.1","npm");
        Check(Latest(1,"{\"tag_name\":\"v1.76.0\"}")=="1.76.0","rclone");
        Check(Latest(2,"{\"tag_name\":\"v2.2\",\"assets\":[{\"name\":\"winfsp-2.2.26323.msi\"},{\"name\":\"winfsp-9.0.0-beta.msi\"}]}")=="2.2.26323","MSI");
        Check(Latest(2,"{\"assets\":[{\"name\":\"winfsp-2.3.0.msi\"}],\"prerelease\":true}")==null,"prerelease");
        Check(Latest(1,"{\"tag_name\":\"v1.7.0\",\"draft\":true}")==null,"draft");
        Check(Latest(0,"{\"version\":\"1.0.0\\nERROR\"}")==null,"malformed metadata");
        Check(Setup.NeedsDriver(null) && Setup.NeedsDriver("2.1.25555"),"absent/old driver");
        Check(!Setup.NeedsDriver("?") && !Setup.NeedsDriver("2.2.26323.0") && !Setup.NeedsDriver("2.3.0"),"protect existing driver");
        Check(Setup.DriverResult(3010,null).Contains("reinício") && Setup.DriverResult(1641,null).Contains("reinício"),"reboot");
        Check(Setup.DriverResult(1602,null).Contains("cancelada") && Setup.DriverResult(1223,null).Contains("cancelada"),"cancel");
        Check(Setup.DriverResult(0,"2.2.26323").Contains("instalado") && !Setup.DriverResult(0,null).Contains("instalado"),"post-install verification");
        Check(Setup.DriverResult(1603,null).Contains("1603"),"installer error");
        Check(Setup.Describe(0,"45.5.0","45.8.3").Contains("Atualizar 45.5.0 → 45.8.3"),"update");
        Check(Setup.Describe(0,"45.8.3","46.0.0").Contains("disponível online 46.0.0") && !Setup.Describe(0,"45.8.3","46.0.0").Contains("Atualizar"),"no untested version");
        Check(Setup.Describe(0,null,null).Contains("online indisponível"),"offline");
        Check(Setup.Describe(2,"3.0.0","3.0.0").Contains("Manter"),"no driver downgrade");
        bool refused=false;
        try{Setup.Describe(0,"46.0.0",null);}catch(InvalidDataException){refused=true;}
        Check(refused,"no app downgrade");
        var dir=Directory.CreateDirectory(Path.Combine(root,"deps")).FullName;
        var manifest=new Dictionary<string,string>();
        var file=Path.Combine(dir,"TeleDisk.exe");
        File.WriteAllText(file,"mock");manifest.Add("TeleDisk.exe",Hash(file));
        Check(Setup.Installed(dir,"1.0.0",manifest,null)[0]=="45.5.0","legacy Electron");
        File.WriteAllText(file,"modified");
        Check(Setup.Installed(dir,"1.0.0",manifest,null)[0]=="?","modified Electron");
        Check(Setup.Installed(dir,null,manifest,"2.3.0")[2]=="2.3.0","new PC with driver");
        Console.WriteLine("PASS dependency inventory, remote metadata, update policy, offline, MSI outcomes");
    }
    static void ProgressChecks(string root) {
        var bytes=new byte[1048576];
        new Random(2).NextBytes(bytes);
        var path=Path.Combine(root,"progress.dat");
        File.WriteAllBytes(path,bytes);
        var digest=Hash(path);
        var events=new List<int>();
        var recorder=new Setup.Meter((value,phase)=>events.Add(value));
        recorder.Start(bytes.Length);
        using(var stream=new MemoryStream(bytes))
            Setup.CopyVerified(stream,path+".out",digest,bytes.Length,recorder);
        Check(events[0]==0 && events.Count>=15 && events.Contains(45) && events[events.Count-1]==90,"byte progress");
        for(int i=1;i<events.Count;i++)Check(events[i]>events[i-1],"progress decreased");
        using(var view=new Setup.InstallView{Opacity=0,ShowInTaskbar=false})
        using(var timer=new System.Windows.Forms.Timer()) {
            var bar=System.Linq.Enumerable.Single(System.Linq.Enumerable.OfType<System.Windows.Forms.ProgressBar>(view.Controls));
            bool done=false;
            timer.Interval=30;
            timer.Tick+=delegate {
                if(bar.Value==100) {done=true; timer.Stop(); view.Close();}
            };
            timer.Start();
            bool launch=view.Run(delegate(Setup.Meter meter) {
                meter.Start(bytes.Length);
                using(var stream=new MemoryStream(bytes))
                    Setup.CopyVerified(stream,path+".ui",digest,bytes.Length,meter);
                view.Invoke(new Action(delegate {
                    Check(bar.Value==90,"progress during copy");
                    view.Close();
                    Check(view.Visible,"window closed while busy");
                }));
                meter.Step(96,"Finishing");
                meter.Step(98,"WinFsp");
                return "OK";
            });
            Check(done && !launch,"completed without launch");
        }
        using(var view=new Setup.InstallView{Opacity=0,ShowInTaskbar=false}) {
            bool failed=false;
            try {
                view.Run(delegate(Setup.Meter meter) {
                    meter.Start(bytes.Length);
                    using(var stream=new MemoryStream(bytes))
                        Setup.CopyVerified(stream,path+".invalid",new string('0',64),bytes.Length,meter);
                    return "unexpected success";
                });
            } catch(InvalidDataException) { failed=true; }
            var bar=System.Linq.Enumerable.Single(System.Linq.Enumerable.OfType<System.Windows.Forms.ProgressBar>(view.Controls));
            Check(failed && bar.Value<100,"bad checksum must not show success");
        }
        Console.WriteLine("PASS progress 0-100%, bytes, UI responsive, guarded close, failure below 100%");
    }
    [STAThread]
    public static void Main() {
        var helperDigest = new string('a',64);
        Check(Setup.InstalledFiles(new[]{"1.4.3",helperDigest})["resources/app.asar"]=="815d7850383b9d50e250d00fefd4bcccd7ec07c618339f00e04172449754b964","1.4.3 inventory");
        Check(Setup.Describe(3,"1.236.0","1.237.1").Contains("Atualizar"),"Teleproto upgrade");
        Check(Setup.InstalledFiles(new[]{"1.4.4",helperDigest})["resources/app.asar"]=="04eb9efb0ee62110834a6e0e5aefbf4d021ba446ffedc67dc20ea5980c2cf005","1.4.4 inventory");
        Check(Setup.Describe(3,"1.237.0","1.237.1").Contains("Atualizar"),"Teleproto patch");
        Check(Setup.InstalledFiles(new[]{"1.4.5",helperDigest})["resources/app.asar"]=="a4e5abf25c5b90840d71166757dced3c309388aad21ae192a31d21efbe540b31","1.4.5 inventory");
        var previousFiles = Setup.InstalledFiles(new[]{"1.4.2",helperDigest});
        Check(previousFiles["Uninstall.exe"]==helperDigest,"previous uninstaller");
        Check(previousFiles["resources/app.asar"]=="eb5e75197b1f1c151e21a0cb5e4c67fc7f57a79909cf04f32a1bf6f4f4d3d5f9","1.4.2 inventory");
        foreach (var invalid in new[]{new[]{"1.4.2"},new[]{"1.4.2","invalid"},new[]{"9.9.9",helperDigest}}) {
            bool refused = false;
            try { Setup.InstalledFiles(invalid); } catch (IOException) { refused=true; }
            Check(refused,"reject unknown and malformed installations");
        }
        string root = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        if (!Path.GetFileName(root).StartsWith("td-setup-test-")) throw new IOException("Not in test folder");
        Dependencies(root);
        ProgressChecks(root);
        string app = Path.Combine(root,"mock-app");
        string stage = Path.Combine(root,"mock-stage");
        string backup = Path.Combine(root,"mock-backup");
        foreach (string name in new[]{"../bad", "dir/../bad", "a:b", "C:/bad", "a\\x", "x/CON",
            "foo.", "A/PRN.txt", "a/ /x", "/test", "a//b", "x/b?d", "x/<z>", "x/CONIN$", "COM¹.txt", "x/AUX .zip"}) {
            bool rejected = false;
            try { Setup.SafePath(root,name); } catch (InvalidDataException) { rejected=true; }
            Check(rejected,"Invalid relative path not rejected: "+name);
        }
        Directory.CreateDirectory(app);
        Directory.CreateDirectory(stage);
        string old = Path.Combine(app,"old.bin"), personal=Path.Combine(app,"personal"), fresh=Path.Combine(stage,"new.bin");
        File.WriteAllText(old,"existing");
        File.WriteAllText(personal,"unrelated");
        File.WriteAllText(fresh,"new");
        bool failed = false;
        try {
            Setup.Exchange(app,stage,backup,delegate { throw new InvalidOperationException("simulated registration failure"); });
        } catch (InvalidOperationException) { failed=true; }
        Check(failed && File.ReadAllText(old) == "existing" && File.Exists(personal) &&
            File.Exists(fresh) && !Directory.Exists(backup), "Rollback failed");
        Setup.Exchange(app,stage,backup,delegate {});
        Check(File.Exists(Path.Combine(app,"new.bin")) && File.Exists(Path.Combine(backup,"old.bin")), "Commit failed");
        var files = new Dictionary<string,string> {
            {"old.bin", Hash(Path.Combine(backup,"old.bin"))},
            {"personal",new string('0',64)}
        };
        var remove = typeof(Setup).GetMethod("RemoveRecognised",BindingFlags.Static|BindingFlags.NonPublic);
        remove.Invoke(null,new object[]{backup,files});
        Check(!File.Exists(Path.Combine(backup,"old.bin")) && File.ReadAllText(Path.Combine(backup,"personal")) == "unrelated",
            "An unrelated file was affected or a shipped file was not removed");
        var portable=Path.Combine(root,"portable-app");
        var tmp=Path.Combine(root,"prepared");
        var saved=Path.Combine(root,"saved");
        Directory.CreateDirectory(portable);Directory.CreateDirectory(tmp);Directory.CreateDirectory(saved);
        Directory.CreateDirectory(Path.Combine(portable,"TeleDisk-data"));
        var data=Path.Combine(portable,"TeleDisk-data","settings.txt");
        var program=Path.Combine(portable,"TeleDisk.exe");
        var update=Path.Combine(tmp,"TeleDisk.exe");
        File.WriteAllText(program,"older");File.WriteAllText(update,"newer");File.WriteAllText(data,"preserve");
        var prior=new Dictionary<string,string>{{"TeleDisk.exe",Hash(program)}};
        var newer=new Dictionary<string,string>{{"TeleDisk.exe",Hash(update)}};
        try{Setup.PortableExchange(portable,tmp,saved,prior,newer,delegate {throw new InvalidOperationException();});}
        catch(InvalidOperationException){}
        Check(File.ReadAllText(program)=="older" && File.ReadAllText(update)=="newer","portable rollback");
        Setup.PortableExchange(portable,tmp,saved,prior,newer,delegate {});
        Check(File.ReadAllText(program)=="newer" && File.ReadAllText(data)=="preserve","portable update");
        Console.WriteLine("PASS portable update, personal settings and rollback");
        Console.WriteLine("PASS C# path safety, rollback, commit and checksum-based cleanup");
    }
}
