using System;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using System.IO.Compression;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Collections.Generic;
using System.Security.Cryptography;
using Microsoft.Win32;

[assembly: AssemblyTitle("TeleDisk Setup")]
[assembly: AssemblyProduct("TeleDisk")]
[assembly: AssemblyVersion("1.4.3.0")]
[assembly: AssemblyFileVersion("1.4.3.0")]

internal static partial class Setup {
    const string Version = "1.4.3";
    const string Marker = ".teledisk-1";
    const string RegPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\TeleDisk";
    static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string ProgramDir = Path.Combine(Home, "Programs", "TeleDisk");
    static readonly string App = Path.Combine(ProgramDir, "TeleDisk.exe");
    static readonly string Helper = Path.Combine(ProgramDir, "Uninstall.exe");
    static readonly string Shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "TeleDisk.lnk");
    static readonly StringComparer Names = StringComparer.OrdinalIgnoreCase;
    static readonly Regex Device = new Regex(@"^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]) *(?:\.|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex Hex = new Regex("^[a-f0-9]{64}$", RegexOptions.CultureInvariant);

    static Stream Embedded(string name) {
        var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if (s == null) throw new InvalidDataException("Componente em falta: " + name);
        return s;
    }
    static string Hash(Stream stream) {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }
    static string HashFile(string filename) {
        using (var s = File.OpenRead(filename)) return Hash(s);
    }
    static Dictionary<string,string> ReadList(string name) {
        var files = new Dictionary<string,string>(Names);
        using (var r = new StreamReader(Embedded(name), new UTF8Encoding(false, true))) {
            string line;
            while ((line = r.ReadLine()) != null) {
                if (line.Length <= 66 || line.Substring(64, 2) != "  " || !Hex.IsMatch(line.Substring(0,64)))
                    throw new InvalidDataException("Manifesto de integridade inválido.");
                string file = line.Substring(66);
                SafePath(ProgramDir, file);
                files.Add(file, line.Substring(0,64));
            }
        }
        if (!files.ContainsKey("TeleDisk.exe") || !files.ContainsKey("resources/app.asar"))
            throw new InvalidDataException("Manifesto da aplicação incompleto.");
        return files;
    }

    // Reject path aliases, device names, alternate data streams and links at every level.
    internal static string SafePath(string root, string name) {
        if (String.IsNullOrEmpty(name) || name.Contains("\\") || name.StartsWith("/"))
            throw new InvalidDataException("Caminho inválido.");
        foreach (string part in name.Split('/')) {
            if (part.Length == 0 || part.EndsWith(".") || part.EndsWith(" ") ||
                part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || Device.IsMatch(part))
                throw new InvalidDataException("Nome de ficheiro inválido.");
        }
        string parent = Path.GetFullPath(root).TrimEnd('\\') + "\\";
        string f = Path.GetFullPath(Path.Combine(parent, name));
        if (!f.StartsWith(parent, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Destino inválido.");
        return f;
    }
    static void CheckLink(string f) {
        try {
            if ((File.GetAttributes(f) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Não é permitido substituir uma ligação: " + f);
        } catch (FileNotFoundException) {} catch (DirectoryNotFoundException) {}
    }
    static string CheckedPath(string root, string name) {
        string path = SafePath(root, name);
        CheckLink(root);
        string next = root;
        foreach (string part in name.Split('/')) { next = Path.Combine(next, part); CheckLink(next); }
        return path;
    }
    static void CheckLocation() {
        if (!Path.IsPathRooted(Home) || !Path.IsPathRooted(Shortcut)) throw new IOException("Perfil do Windows indisponível.");
        CheckLink(Path.GetDirectoryName(ProgramDir)); CheckLink(ProgramDir);
        CheckLink(Shortcut); CheckLink(Path.Combine(ProgramDir, Marker));
    }
    static bool Confirm(string text) {
        return MessageBox.Show(text, "TeleDisk", MessageBoxButtons.YesNo, MessageBoxIcon.Question,
            MessageBoxDefaultButton.Button2) == DialogResult.Yes;
    }
    static void Alert(string text) {
        MessageBox.Show(text, "TeleDisk", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }
    static bool OurShortcut() {
        if (!File.Exists(Shortcut)) return false;
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link = shell.CreateShortcut(Shortcut);
        return Names.Equals((string)link.TargetPath, App);
    }
    static void RemoveRecognised(string root, Dictionary<string,string> files) {
        var dirs = new HashSet<string>(Names);
        foreach (var entry in files) {
            if (Names.Equals(entry.Key, "resources/portable.flag")) continue;
            string f = CheckedPath(root, entry.Key);
            if (File.Exists(f) && HashFile(f) == entry.Value) File.Delete(f);
            string d = Path.GetDirectoryName(f);
            while (d != null && !Names.Equals(d, root)) { dirs.Add(d); d = Path.GetDirectoryName(d); }
        }
        foreach (string d in dirs.OrderByDescending(v => v.Length)) {
            CheckLink(d);
            if (Directory.Exists(d) && !Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d);
        }
    }

#if UNINSTALL
    static void Uninstall() {
        if (!Names.Equals(Assembly.GetExecutingAssembly().Location, Helper))
            throw new IOException("Usa o desinstalador da pasta do TeleDisk.");
        var marker = CheckedPath(ProgramDir, Marker);
        string[] stamp = File.ReadAllLines(marker);
        if (stamp.Length != 2 || stamp[0] != Version || stamp[1] != HashFile(Helper))
            throw new IOException("A instalação não corresponde ao desinstalador.");
        if (!Confirm("Remover o TeleDisk deste computador?\nA seguir podes escolher se queres remover as sessões locais.")) return;
        var files = ReadList("files.sha256");
        bool shortcut = OurShortcut();
        RemoveRecognised(ProgramDir, files);
        if (shortcut) File.Delete(Shortcut);
        using (var run = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true)) {
            if (run != null) foreach (string n in run.GetValueNames()) {
                var cmd = run.GetValue(n) as string;
                if (cmd != null && (cmd.StartsWith("\"" + App + "\"", StringComparison.OrdinalIgnoreCase) ||
                    Names.Equals(cmd,App) || cmd.StartsWith(App+" ", StringComparison.OrdinalIgnoreCase))) run.DeleteValue(n, false);
            }
        }
        using (var k = Registry.CurrentUser.OpenSubKey(RegPath)) {
            if (k != null && Names.Equals(k.GetValue("DisplayIcon") as string, App))
                Registry.CurrentUser.DeleteSubKey(RegPath, false);
        }
        var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "TeleDisk");
        var sessions = CheckedPath(profile, "profiles.json");
        if (File.Exists(sessions) && Confirm("Apagar as sessões, chaves de API, definições e filas de retoma locais de todas as contas? Esta ação não é reversível. Os ficheiros no Telegram e os dados de recuperação locais serão preservados. Para revogar o acesso, termina a sessão também em Telegram > Dispositivos.")) {
            CheckLink(profile); CheckLink(sessions); File.Delete(sessions);
        }
        Alert("Remoção concluída. Os índices de recuperação, ficheiros pessoais e o pequeno desinstalador foram preservados.");
    }
#else
    static string ResourceText(string name) {
        using (var r = new StreamReader(Embedded(name))) return r.ReadToEnd();
    }
    internal static void CopyVerified(Stream input, string output, string expected, long count, Meter meter=null) {
        if (output == null) {
            if (Hash(input) != expected) throw new InvalidDataException("O instalador está danificado.");
            return;
        }
        Directory.CreateDirectory(Path.GetDirectoryName(output));
        byte[] buffer=new byte[131072];
        int n;
        using (var writer = new FileStream(output, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
            while((n=input.Read(buffer,0,buffer.Length))>0) {
                writer.Write(buffer,0,n);
                if(meter!=null) meter.Advance(n,false);
            }
        }
        string actual;
        using(var reader=File.OpenRead(output))
        using(var sha=SHA256.Create()) {
            while((n=reader.Read(buffer,0,buffer.Length))>0) {
                sha.TransformBlock(buffer,0,n,buffer,0);
                if(meter!=null) meter.Advance(n,true);
            }
            sha.TransformFinalBlock(buffer,0,0);
            actual=BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
        }
        if (new FileInfo(output).Length != count || actual != expected)
            throw new InvalidDataException("Falha ao validar o ficheiro " + Path.GetFileName(output));
    }
    static void Extract(string root, Meter meter=null,bool portable=false) {
        var files = ReadList("files.sha256");
        using (var stream = Embedded("TeleDisk.zip"))
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Read)) {
            if (files.Count != zip.Entries.Count) throw new InvalidDataException("Pacote incompleto.");
            // Check every path before writing the first byte, including the legacy
            // .NET Framework limits on folder paths inside a long %TEMP%.
            if (root != null) foreach (var name in files.Keys) {
                string dest = SafePath(root, name);
                if (dest.Length >= 260 || Path.GetDirectoryName(dest).Length >= 248)
                    throw new PathTooLongException("A pasta temporária tem um caminho demasiado comprido.");
            }
            if(meter!=null) meter.Start(zip.Entries.Where(e=>!Names.Equals(e.FullName,"resources/portable.flag")).Sum(e=>e.Length));
            foreach (var entry in zip.Entries) {
                string name = entry.FullName, expected;
                if (!files.TryGetValue(name, out expected) || Names.Equals(name,Marker) || Names.Equals(name,"Uninstall.exe"))
                    throw new InvalidDataException("Entrada inesperada no pacote: " + name);
                files.Remove(name);
                string dest = root == null || (!portable && Names.Equals(name,"resources/portable.flag")) ? null : CheckedPath(root, name);
                using (var input = entry.Open()) CopyVerified(input, dest, expected, entry.Length, meter);
            }
        }
        if(portable)return;
        if(meter!=null) meter.Step(91,"A preparar o desinstalador…");
        var hash = ResourceText("helper.sha256");
        using (var helper = Embedded("Uninstall.exe"))
            CopyVerified(helper, root == null ? null : CheckedPath(root, "Uninstall.exe"), hash, helper.Length);
        if (root != null) {
            if (File.Exists(CheckedPath(root,"resources/portable.flag"))) throw new IOException("Modo portátil inesperado.");
            File.WriteAllLines(CheckedPath(root,Marker), new[]{Version,hash});
        }
    }
    static string Stage(string parent) {
        byte[] random = new byte[9];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(random);
        string suffix = Convert.ToBase64String(random).Replace('+','-').Replace('/','_');
        var folder = Path.Combine(parent, ".td-" + suffix);
        if (Directory.Exists(folder)) throw new IOException("A área de preparação já existe.");
        Directory.CreateDirectory(folder); CheckLink(folder);
        return folder;
    }
    static void CleanStage(string folder) {
        if (!Directory.Exists(folder)) return;
        if (!Regex.IsMatch(Path.GetFileName(folder), @"^\.td-[A-Za-z0-9_-]{12}$")) throw new IOException("Pasta inválida.");
        CheckLink(folder);
        if (!Directory.EnumerateFileSystemEntries(folder).Any()) { Directory.Delete(folder); return; }
        // This directory is new, and only contains generated installation resources.
        var files = ReadList("files.sha256");
        foreach (var file in files.Keys.Concat(new[]{"Uninstall.exe",Marker})) {
            var f = CheckedPath(folder,file);
            if (File.Exists(f)) File.Delete(f);
        }
        var dirs = new HashSet<string>(Names);
        foreach (string file in files.Keys) {
            string d = Path.GetDirectoryName(CheckedPath(folder,file));
            while (d != null && !Names.Equals(d,folder)) { dirs.Add(d); d = Path.GetDirectoryName(d); }
        }
        foreach (var dir in dirs.OrderByDescending(x => x.Length))
            if (Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir);
        if (!Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder);
    }

    static void Register() {
        var desired = new Dictionary<string,object> {
            {"DisplayName","TeleDisk"}, {"DisplayIcon",App}, {"DisplayVersion",Version},
            {"InstallLocation",ProgramDir}, {"UninstallString","\"" + Helper + "\" --uninstall"},
            {"NoModify",1},{"NoRepair",1}
        };
        bool hadKey;
        using (var check = Registry.CurrentUser.OpenSubKey(RegPath)) {
            hadKey = check != null;
            if (hadKey && !Names.Equals(check.GetValue("DisplayIcon") as string,App))
                throw new IOException("Já existe outro TeleDisk registado neste perfil.");
        }
        string linkPath = Path.Combine(Path.GetDirectoryName(Shortcut), "TeleDisk-" + Guid.NewGuid().ToString("N") + ".lnk");
        var previous = new Dictionary<string,object>();
        try {
            Directory.CreateDirectory(Path.GetDirectoryName(Shortcut));
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(linkPath);
            link.TargetPath=App; link.WorkingDirectory=ProgramDir; link.IconLocation=App+",0"; link.Save();
            bool replace = File.Exists(Shortcut);
            if (replace && !OurShortcut()) throw new IOException("O atalho existente pertence a outra aplicação.");
            using (var key = Registry.CurrentUser.CreateSubKey(RegPath)) {
                foreach (string field in desired.Keys) previous.Add(field,key.GetValue(field));
                foreach (var field in desired) key.SetValue(field.Key,field.Value);
            }
            if (replace) File.Replace(linkPath,Shortcut,null);
            else File.Move(linkPath,Shortcut);
        } catch {
            if (previous.Count > 0) {
                if (!hadKey) Registry.CurrentUser.DeleteSubKey(RegPath,false);
                else using (var key = Registry.CurrentUser.CreateSubKey(RegPath))
                    foreach (var field in previous) {
                        if (field.Value == null) key.DeleteValue(field.Key,false);
                        else key.SetValue(field.Key,field.Value);
                    }
            }
            throw;
        } finally {
            try { if (File.Exists(linkPath)) File.Delete(linkPath); } catch (IOException) {}
        }
    }

    // A failed commit must reinstate the old directory, including all unrelated files.
    internal static void Exchange(string target, string stage, string backup, Action commit) {
        bool moved = false, active = false;
        try {
            CheckLink(target); CheckLink(stage); CheckLink(backup);
            if (Directory.Exists(target)) { Directory.Move(target,backup); moved=true; }
            Directory.Move(stage,target); active=true;
            commit();
        } catch {
            try {
                if (active) Directory.Move(target,stage);
                if (moved) Directory.Move(backup,target);
            } catch (Exception recovery) {
                throw new IOException("Não foi possível concluir a reposição. A versão anterior está em " + backup, recovery);
            }
            throw;
        }
    }
    // Portable updates only touch the files explicitly listed by both releases.
    // The user's directory, including TeleDisk-data and unrelated items, never moves.
    internal static void PortableExchange(string root,string stage,string backup,
        Dictionary<string,string> old,Dictionary<string,string> next,Action launch) {
        var saved=new List<string>();
        var put=new List<string>();
        foreach(var f in next.Keys) {
            var target=CheckedPath(root,f);
            if(File.Exists(target) && (!old.ContainsKey(f) || HashFile(target)!=old[f]))
                throw new IOException("Ficheiro alterado: "+f);
            if(HashFile(CheckedPath(stage,f))!=next[f]) throw new IOException("Ficheiro incompleto: "+f);
        }
        try {
            foreach(var pair in old) {
                var target=CheckedPath(root,pair.Key);
                if(!File.Exists(target) || HashFile(target)!=pair.Value) continue;
                var dest=CheckedPath(backup,pair.Key);
                Directory.CreateDirectory(Path.GetDirectoryName(dest));
                File.Move(target,dest); saved.Add(pair.Key);
            }
            foreach(var f in next.Keys.OrderBy(n=>Names.Equals(n,"TeleDisk.exe")?1:0)) {
                var target=CheckedPath(root,f);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                File.Move(CheckedPath(stage,f),target); put.Add(f);
            }
            launch();
        } catch {
            put.Reverse();
            foreach(var f in put) File.Move(CheckedPath(root,f),CheckedPath(stage,f));
            foreach(var f in saved) File.Move(CheckedPath(backup,f),CheckedPath(root,f));
            throw;
        }
    }

    static void Background(int pid,bool portable,bool hidden) {
        using(var owner=Process.GetProcessById(pid)) {
            var exe=owner.MainModule.FileName;
            var target=Path.GetDirectoryName(exe);
            if(!Names.Equals(Path.GetFileName(exe),"TeleDisk.exe") || !Directory.Exists(target))
                throw new InvalidDataException("TeleDisk indisponível.");
            var current=FileVersionInfo.GetVersionInfo(exe).ProductVersion;
            if(Number(current)==null || Number(current)>=Number(Version)) throw new InvalidDataException("Versão inválida.");
            if(!Names.Equals(exe,CheckedPath(target,"TeleDisk.exe"))) throw new IOException();
            var flag=CheckedPath(target,"resources/portable.flag");
            var old=ReadList("v"+current.Replace(".","")+".sha256");
            if(!Original(target,old,"TeleDisk.exe") || !Original(target,old,"resources/app.asar"))
                throw new InvalidDataException("Instalação não reconhecida.");
            if(portable) {
                if(!Original(target,old,"resources/portable.flag") || File.Exists(CheckedPath(target,Marker)))
                    throw new InvalidDataException("Edição portátil inválida.");
            } else {
                CheckLocation();
                if(!Names.Equals(exe,App) || File.Exists(flag)) throw new InvalidDataException("Destino incorreto.");
                var stamp=File.ReadAllLines(CheckedPath(target,Marker));
                if(stamp.Length!=2 || stamp[0]!=current || stamp[1]!=HashFile(CheckedPath(target,"Uninstall.exe"))) throw new InvalidDataException();
                old.Add("Uninstall.exe",stamp[1]); old.Add(Marker,HashFile(CheckedPath(target,Marker)));
            }
            var parent=portable?target:Path.GetDirectoryName(target);
            var stage=Stage(parent);
            var backup=Path.Combine(parent,".td-before-"+Guid.NewGuid().ToString("N"));
            bool approved=false;
            Action launch=delegate {
                Process.Start(new ProcessStartInfo(exe,hidden?"--hidden":""){WorkingDirectory=target,UseShellExecute=false});
            };
            try {
                Extract(stage,null,portable);
                // The parent must explicitly authorise the exchange after clean shutdown.
                using(var writer=new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false))) {
                    writer.WriteLine("READY");writer.Flush();
                    using(var input=new StreamReader(Console.OpenStandardInput()))
                        if(input.ReadLine()!="INSTALL")return;
                    if(!owner.WaitForExit(60000))throw new IOException("TeleDisk ainda está em execução.");
                }
                approved=true;
                for(int n=0;n<60 && Process.GetProcessesByName("TeleDisk").Length>0;n++)Thread.Sleep(250);
                if(Process.GetProcessesByName("TeleDisk").Length>0)throw new IOException("Outra instância do TeleDisk está aberta.");
                var next=ReadList("files.sha256");
                if(portable) {
                    Directory.CreateDirectory(backup);CheckLink(backup);
                    PortableExchange(target,stage,backup,old,next,launch);
                } else {
                    CheckLocation();
                    foreach(var f in next.Keys) if(!Names.Equals(f,"resources/portable.flag")&&!Original(stage,next,f))throw new InvalidDataException("Pacote modificado.");
                    if(HashFile(CheckedPath(stage,"Uninstall.exe"))!=ResourceText("helper.sha256"))throw new InvalidDataException();
                    Exchange(target,stage,backup,delegate {Register();launch();});
                }
                approved=false;
                try {
                    if(portable && Original(backup,old,"resources/portable.flag")) File.Delete(CheckedPath(backup,"resources/portable.flag"));
                    RemoveRecognised(backup,old);
                    if(!Directory.EnumerateFileSystemEntries(backup).Any())Directory.Delete(backup);
                } catch(IOException) {} catch(UnauthorizedAccessException) {}
            } catch {
                if(approved && Original(target,old,"TeleDisk.exe"))launch();
                throw;
            } finally {CleanStage(stage);}
        }
    }
    static void Install() {
        string marker = CheckedPath(ProgramDir,Marker);
        var old = new Dictionary<string,string>(Names);
        string previousVersion=null;
        if (Directory.Exists(ProgramDir) && Directory.EnumerateFileSystemEntries(ProgramDir).Any()) {
            if (!File.Exists(marker)) throw new IOException("A pasta de destino não pertence ao TeleDisk.");
            var lines = File.ReadAllLines(marker);
            if (lines.Length == 1 && lines[0] == "1.0.0") old=ReadList("legacy.sha256");
            else if (lines.Length == 2 && (lines[0] == Version || lines[0] == "1.1.0" || lines[0] == "1.2.0" || lines[0] == "1.2.1" || lines[0] == "1.2.2" || lines[0] == "1.3.0" || lines[0] == "1.3.1" || lines[0] == "1.3.2" || lines[0] == "1.3.3" || lines[0] == "1.3.4" || lines[0] == "1.4.0" || lines[0] == "1.4.1") && Hex.IsMatch(lines[1])) {
                old=ReadList(lines[0] == Version ? "files.sha256" : lines[0] == "1.4.1" ? "v141.sha256" : lines[0] == "1.4.0" ? "v140.sha256" : lines[0] == "1.3.4" ? "v134.sha256" : lines[0] == "1.3.3" ? "v133.sha256" : lines[0] == "1.3.2" ? "v132.sha256" : lines[0] == "1.3.1" ? "v131.sha256" : lines[0] == "1.3.0" ? "v130.sha256" : lines[0] == "1.2.2" ? "v122.sha256" : lines[0] == "1.2.1" ? "v121.sha256" : lines[0] == "1.2.0" ? "v120.sha256" : "previous.sha256"); old.Add("Uninstall.exe",lines[1]);
            } else throw new IOException("Esta instalação tem outra versão. Não foi substituída.");
            previousVersion=lines[0];
            foreach (string file in old.Keys) CheckedPath(ProgramDir,file);
            old.Add(Marker,HashFile(marker));
        }
        var online=Online(true);
        if (online==null) return;
        var current=Installed(ProgramDir,previousVersion,old,DriverVersion());
        bool installDriver;
        if (!Plan(current,online,out installDriver)) return;
        if (Process.GetProcessesByName("TeleDisk").Length>0)
            throw new IOException("Fecha o TeleDisk antes de continuar.");
        string notice=null;
        bool launch;
        using(var window=new InstallView()) {
            launch=window.Run(delegate(Meter meter) {
                return ApplyInstall(meter,old,current,installDriver,out notice);
            });
        }
        if (notice!=null) Alert(notice);
        if (launch) Process.Start(new ProcessStartInfo(App){ WorkingDirectory=ProgramDir, UseShellExecute=false });
    }
    static string ApplyInstall(Meter meter,Dictionary<string,string> old,string[] current,bool installDriver,out string notice) {
        notice=null;
        string stage = Stage(Path.GetDirectoryName(ProgramDir));
        string backup = ProgramDir + ".anterior-" + Guid.NewGuid().ToString("N");
        try {
            Extract(stage,meter);
            meter.Step(93,"A instalar o TeleDisk e a criar o atalho…");
            CheckLocation();
            if (Process.GetProcessesByName("TeleDisk").Length>0)
                throw new IOException("Fecha o TeleDisk antes de continuar.");
            Exchange(ProgramDir,stage,backup,Register);
        } finally { CleanStage(stage); }
        meter.Step(96,"A concluir a instalação…");
        if (Directory.Exists(backup)) {
            try {
                RemoveRecognised(backup,old);
                if (!Directory.EnumerateFileSystemEntries(backup).Any()) Directory.Delete(backup);
            } catch (Exception) {
                // An in-use file must not invalidate the already committed installation.
            }
            if (Directory.Exists(backup)) notice="Ficheiros adicionais ou modificados foram conservados em\n" + backup;
        }
        if(installDriver) meter.Step(98,"A aguardar a instalação do WinFsp no Windows…");
        string result=installDriver?UpdateDriver():"";
        if ((NeedsDriver(current[2]) || current[2]=="?") && (!installDriver || !result.StartsWith("WinFsp ")))
            result+="\nPodes usar Ficheiros sem a unidade virtual e instalar o WinFsp mais tarde.";
        return result;
    }
#endif
    [STAThread] static int Main(string[] args) {
        int ownerPid=0;
        bool background=args.Length==3 && (args[0]=="--background" || args[0]=="--background-portable") &&
            Int32.TryParse(args[1],out ownerPid) && ownerPid>0 && (args[2]=="show"||args[2]=="hidden");
        bool verify = args.Length == 1 && (args[0] == "--verify" || args[0] == "--verify-extract");
        try {
#if UNINSTALL
            if (args.Length != 1 || args[0] != "--uninstall") return 2;
#else
            if (verify) {
                if (args[0] == "--verify") Extract(null);
                else {
                    string stage = Stage(Path.GetTempPath());
                    try { Extract(stage); }
                    finally { CleanStage(stage); }
                    if (Directory.Exists(stage)) throw new IOException("A extração de teste não foi limpa.");
                }
                return 0;
            }
            if (args.Length==1 && args[0]=="--check-dependencies") {
                var latest=Online(false);
                for(int i=0;i<Components.Length;i++) Console.WriteLine(Components[i]+" "+Targets[i]+" "+(latest[i]??"?"));
                return 0;
            }
            if (args.Length != 0 && !background) return 2;
            Application.EnableVisualStyles();
#endif
            using (var gate = new Mutex(false, @"Local\TeleDisk_Setup_1")) {
                bool entered;
                try { entered=gate.WaitOne(0); } catch(AbandonedMutexException) { entered=true; }
                if (!entered) throw new IOException("Outra operação do instalador está a decorrer.");
                try {
#if !UNINSTALL
                    if(background){Background(ownerPid,args[0]=="--background-portable",args[2]=="hidden");return 0;}
#endif
                    CheckLocation();
                    for (int i=0;i<16 && Process.GetProcessesByName("TeleDisk").Length>0;i++) Thread.Sleep(250);
                    if (Process.GetProcessesByName("TeleDisk").Length>0)
                        throw new IOException("Fecha o TeleDisk na área de notificação antes de continuar.");
#if UNINSTALL
                    Uninstall();
#else
                    Install();
#endif
                } finally { gate.ReleaseMutex(); }
            }
            return 0;
        } catch(Exception ex) {
            if (verify || background) Console.Error.WriteLine(ex.ToString());
            else MessageBox.Show(ex.Message,"TeleDisk",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
