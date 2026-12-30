// Windows setup only. Online data is advisory and can never select an executable.
using System;
using System.IO;
using System.Net;
using System.Linq;
using System.Drawing;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Windows.Forms;
using System.Collections.Generic;
using Microsoft.Win32;

internal static partial class Setup {
    internal const string DriverMsi = "resources/vendor/winfsp.msi";
    internal const string DriverHash = "36ce01f9eedbbe6842b7fb4bedc79d7d4f71983e8aceb6877b46a07b331c7e19";
    const string CloneFile = "resources/vendor/rclone.exe";
    const string CloneHash = "acd80683e23151e93bbe0d6ffa74d26e542ec510332f630beecb9944f8d1a623";
    const string Unknown = "?";
    // The first six installed releases use the same direct JS dependencies and rclone.
    // Keep this release inventory independent of the next build's targets.
    internal static readonly string[] Components = {"Electron","rclone","WinFsp","Teleproto","qrcode","big-integer"};
    internal static readonly string[] Targets = {"45.8.3","1.76.1","2.2.26323","1.237.1","1.5.4","1.6.52"};
    static readonly string[] Sources = {
        "https://registry.npmjs.org/electron/latest",
        "https://api.github.com/repos/rclone/rclone/releases/latest",
        "https://api.github.com/repos/winfsp/winfsp/releases/latest",
        "https://registry.npmjs.org/teleproto/latest",
        "https://registry.npmjs.org/qrcode/latest",
        "https://registry.npmjs.org/big-integer/latest"
    };
    internal static Version Number(string s) {
        Version v;
        if (s == null || s.Length > 40 || !Regex.IsMatch(s,@"\A[0-9]{1,9}(?:\.[0-9]{1,9}){2,3}\z") ||
            !System.Version.TryParse(s,out v)) return null;
        return new Version(v.Major,v.Minor,v.Build,Math.Max(0,v.Revision));
    }
    [DataContract] sealed class Asset { [DataMember] public string name = null; }
    [DataContract] sealed class Release {
        [DataMember] public string version = null;
        [DataMember] public string tag_name = null;
        [DataMember] public bool prerelease = false;
        [DataMember] public bool draft = false;
        [DataMember] public Asset[] assets = null;
    }
    internal static string ParseLatest(int index,Stream body) {
        var data=(Release)new DataContractJsonSerializer(typeof(Release)).ReadObject(body);
        if (data==null || data.prerelease || data.draft) return null;
        string v=data.version;
        if (index==1) v=(data.tag_name??"").TrimStart('v');
        if (index==2) {
            v=null;
            foreach(var a in data.assets??new Asset[0]) {
                var m=Regex.Match(a==null?"":a.name??"",@"\Awinfsp-(\d+\.\d+\.\d+)\.msi\z",RegexOptions.IgnoreCase);
                if(m.Success && Number(m.Groups[1].Value)!=null && (v==null || Number(m.Groups[1].Value)>Number(v))) v=m.Groups[1].Value;
            }
        }
        return Number(v)==null ? null : v;
    }
    static string Lookup(int index) {
        try {
            var req=(HttpWebRequest)WebRequest.Create(Sources[index]);
            // .NET Framework defaults to the Windows proxy. Honour explicit HTTPS proxy
            // settings too, without supplying Windows credentials or disabling TLS checks.
            Uri proxy;
            var excluded=(Environment.GetEnvironmentVariable("NO_PROXY")??"").Split(',')
                .Select(x=>x.Trim().TrimStart('.')).Where(x=>x.Length>0);
            if(excluded.Any(x=>x=="*" || Names.Equals(x,req.RequestUri.Host) ||
                req.RequestUri.Host.EndsWith("."+x,StringComparison.OrdinalIgnoreCase))) req.Proxy=null;
            else if(Uri.TryCreate(Environment.GetEnvironmentVariable("HTTPS_PROXY"),UriKind.Absolute,out proxy)
                && proxy.Scheme=="http" && proxy.UserInfo.Length==0) req.Proxy=new WebProxy(proxy);
            req.UserAgent="TeleDisk-Setup/1.4.6"; req.Accept="application/json";
            req.Timeout=15000; req.ReadWriteTimeout=10000; req.AllowAutoRedirect=false;
            req.AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate;
            req.ServicePoint.ConnectionLimit=6;
            using(var response=(HttpWebResponse)req.GetResponse())
            using(var input=response.GetResponseStream())
            using(var data=new MemoryStream()) {
                if(response.StatusCode!=HttpStatusCode.OK) return null;
                byte[] buf=new byte[8192]; int n;
                while((n=input.Read(buf,0,buf.Length))>0) {
                    if(data.Length+n>512*1024) return null;
                    data.Write(buf,0,n);
                }
                data.Position=0;
                return ParseLatest(index,data);
            }
        } catch(Exception) { return null; }
    }
    static Task<string>[] StartChecks() {
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        return Enumerable.Range(0,Components.Length).Select(i=>Task.Run(()=>Lookup(i))).ToArray();
    }
    static string[] Snapshot(Task<string>[] checks) {
        return checks.Select(t=>t.Status==TaskStatus.RanToCompletion?t.Result:null).ToArray();
    }
    internal static string[] Online(bool showWindow) {
        var tasks=StartChecks();
        if(!showWindow) Task.WaitAll(tasks,17500);
        else using(var dlg=new Form()) using(var timer=new Timer()) {
            dlg.Text="TeleDisk "+Version;
            dlg.StartPosition=FormStartPosition.CenterScreen; dlg.ClientSize=new Size(480,142);
            dlg.FormBorderStyle=FormBorderStyle.FixedDialog; dlg.MaximizeBox=false; dlg.MinimizeBox=false;
            var label=new Label{Left=18,Top=14,Width=448,Height=43,Text="A procurar atualizações no npm e no GitHub…\r\nElectron, rclone, WinFsp e bibliotecas do TeleDisk"};
            var progress=new ProgressBar{Left=18,Top=61,Width=444,Height=12,Maximum=tasks.Length};
            var skip=new Button{Left=218,Top=91,Width=244,Height=32,Text="Usar apenas as versões incluídas",DialogResult=DialogResult.Ignore};
            dlg.Controls.AddRange(new Control[]{label,progress,skip});
            var watch=Stopwatch.StartNew();
            timer.Interval=100;
            timer.Tick+=delegate {
                progress.Value=tasks.Count(t=>t.IsCompleted);
                if(progress.Value==tasks.Length || watch.ElapsedMilliseconds>=17500) dlg.DialogResult=DialogResult.OK;
            };
            timer.Start();
            var result=dlg.ShowDialog();
            if(result==DialogResult.Ignore) return new string[Components.Length];
            if(result!=DialogResult.OK) return null;
        }
        return Snapshot(tasks);
    }

    // Inspect machine-wide MSI registration in both registry views, not a file supplied by the user.
    internal static string DriverVersion() {
        string best=null; bool seen=false;
        try {
            foreach(var view in new[]{RegistryView.Registry32,RegistryView.Registry64})
            using(var hive=RegistryKey.OpenBaseKey(RegistryHive.LocalMachine,view)) {
                using(var products=hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")) {
                    if(products!=null) foreach(string name in products.GetSubKeyNames()) {
                        using(var item=products.OpenSubKey(name)) {
                            if(item==null || !Regex.IsMatch(item.GetValue("DisplayName") as string??"",@"^WinFsp(?:\s+\d{4})?(?:\s+\(.*\))?$",RegexOptions.IgnoreCase)) continue;
                            seen=true;
                            var v=item.GetValue("DisplayVersion") as string;
                            if(Number(v)!=null && (best==null || Number(v)>Number(best))) best=v;
                        }
                    }
                }
                using(var key=hive.OpenSubKey(@"SOFTWARE\WinFsp")) {
                    if(key!=null && key.GetValue("InstallDir")!=null) seen=true;
                }
            }
            if(best!=null) return best;
            foreach(var folder in new[]{Environment.SpecialFolder.ProgramFilesX86,Environment.SpecialFolder.ProgramFiles}) {
                var dir=Environment.GetFolderPath(folder);
                if(!String.IsNullOrEmpty(dir) && File.Exists(Path.Combine(dir,"WinFsp","bin","winfsp-x64.dll"))) seen=true;
            }
            return seen ? Unknown : null;
        } catch(Exception) { return Unknown; }
    }
    static bool Original(string root,Dictionary<string,string> old,string name) {
        string expected;
        if(!old.TryGetValue(name,out expected)) return false;
        string file=CheckedPath(root,name);
        return File.Exists(file) && HashFile(file)==expected;
    }
    internal static string[] Installed(string root,string release,Dictionary<string,string> old,string driver) {
        string[] values=new string[Components.Length]; values[2]=driver;
        if(release==null) return values;
        if(Original(root,old,"TeleDisk.exe")) {
            values[0]=release=="1.0.0"?"45.5.0":(Original(root,old,"version")?File.ReadAllText(CheckedPath(root,"version")).Trim():Unknown);
        } else values[0]=Unknown;
        values[1]=!Original(root,old,CloneFile) ? Unknown : old[CloneFile]=="077d3a5caa9e4292d9b5a425412c45e0816b3eedd576797c7c7397279fcccb2e" ? Targets[1] : (old[CloneFile]==CloneHash || old[CloneFile]=="5f7e8bc76971c6da8714dcbb9a6e5acf98cd937d1a22d40b873691df788785c6") ? "1.76.0":Unknown;
        var js=Original(root,old,"resources/app.asar");
        var prior=release==Version ? Targets : new[]{"","","",
            release=="1.4.5" || release.StartsWith("1.4.6") ? "1.237.1" : release=="1.4.4" ? "1.237.0" : release=="1.4.3" || release=="1.4.2" || release=="1.4.1" ? "1.236.0" : "2.26.22","1.5.4","1.6.52"};
        for(int i=3;i<values.Length;i++) values[i]=js?prior[i]:Unknown;
        return values;
    }
    internal static bool NeedsDriver(string current) {
        return current==null || (Number(current)!=null && Number(current)<Number(Targets[2]));
    }
    internal static string Describe(int i,string current,string latest) {
        var target=Targets[i]; var from=Number(current); var to=Number(target);
        string action;
        if(current==null) action="Instalar "+target;
        else if(i==3 && current=="2.26.22") action="Substituir GramJS "+current+" por Teleproto "+target;
        else if(from==null) action=i==2?"Versão desconhecida · manter":"Repor "+target+" (cópia não confirmada)";
        else if(from<to) action="Atualizar "+current+" → "+target;
        else if(from==to) action=current+" · em dia com o pacote";
        else if(i==2) action="Manter "+current+" (mais recente)";
        else throw new InvalidDataException("A versão instalada de "+Components[i]+" é mais recente. Usa um instalador mais recente do TeleDisk.");
        if(Number(latest)==null) action+="  ·  online indisponível";
        else if(Number(latest)>to && (from==null || Number(latest)>from)) action+="  ·  disponível online "+latest+"¹";
        return action;
    }
    internal static bool Plan(string[] current,string[] online,out bool driver) {
        driver=false;
        using(var dlg=new Form()) {
            dlg.Text="Instalar TeleDisk "+Version;
            dlg.StartPosition=FormStartPosition.CenterScreen;
            dlg.AutoScaleMode=AutoScaleMode.Dpi; dlg.AutoScaleDimensions=new SizeF(96,96);
            dlg.ClientSize=new Size(700,515); dlg.FormBorderStyle=FormBorderStyle.FixedDialog;
            dlg.MaximizeBox=false; dlg.MinimizeBox=false;
            dlg.Controls.Add(new Label{Left=22,Top=18,Width=660,Height=28,Text="O instalador vai aplicar as seguintes alterações ao TeleDisk "+Version+"."});
            int y=51; bool newer=false;
            Label driverRow=null;
            for(int i=0;i<Components.Length;i++,y+=34) {
                string summary=Describe(i,current[i],online[i]);
                if(summary.Contains("¹")) newer=true;
                dlg.Controls.Add(new Label{Left=22,Top=y,Width=103,Height=29,Text=Components[i]});
                var line=new Label{Left=126,Top=y,Width=550,Height=32,Text=summary};
                dlg.Controls.Add(line);
                if(i==2) driverRow=line;
            }
            var win=new CheckBox{Left=22,Top=y,Width=655,Height=36,Visible=NeedsDriver(current[2]),Checked=NeedsDriver(current[2]),
                Text=(current[2]==null?"Instalar":"Atualizar")+" o WinFsp para montar a unidade no Explorador (requer administrador)."};
            dlg.Controls.Add(win);
            win.CheckedChanged+=delegate {
                driverRow.Text=win.Checked?Describe(2,current[2],online[2]):"Ignorar · usar o gestor de ficheiros sem instalar o controlador";
            };
            var note=new Label{Left=22,Top=y+49,Width=655,Height=60,Text=(newer?"¹ As versões online mais recentes não estão incluídas. Usa uma nova edição do TeleDisk para as obter.\r\n":"")+
                "Só serão usados os componentes verificados deste pacote. As contas serão preservadas."};
            dlg.Controls.Add(note);
            dlg.Controls.Add(new Label{Left=22,Top=370,Width=650,AutoEllipsis=true,Height=31,Text=ProgramDir,UseMnemonic=false});
            dlg.Controls.Add(new Label{Left=22,Top=403,Width=655,Height=48,Text="Ao abrir pela primeira vez, o TeleDisk ativa o arranque com o Windows se ainda não escolheste uma opção. Podes desativá-lo nas Definições."});
            var ok=new Button{Left=535,Top=458,Width=140,Height=34,Text="Instalar",DialogResult=DialogResult.OK};
            var cancel=new Button{Left=382,Top=458,Width=140,Height=34,Text="Cancelar",DialogResult=DialogResult.Cancel};
            dlg.CancelButton=cancel; dlg.Controls.AddRange(new Control[]{ok,cancel});
            if(dlg.ShowDialog()!=DialogResult.OK) return false;
            driver=win.Checked && NeedsDriver(current[2]);
            return true;
        }
    }
    internal static string DriverResult(int code,string after) {
        if(code==3010 || code==1641) return "O WinFsp requer o reinício do Windows para concluir a operação.";
        if(code==1602 || code==1223) return "A instalação do WinFsp foi cancelada.";
        if(code!=0) return "Não foi possível instalar o WinFsp (código "+code+").";
        if(Number(after)==null || NeedsDriver(after)) return "O Windows não confirmou a nova versão do WinFsp.";
        return "WinFsp "+after+" instalado.";
    }
    static string UpdateDriver() {
        try {
            var current=DriverVersion();
            if(!NeedsDriver(current)) return current==Unknown?"Versão do WinFsp desconhecida. Foi mantida.":"WinFsp "+current+" mantido.";
            string msi=CheckedPath(ProgramDir,DriverMsi);
            using(var stream=new FileStream(msi,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                if(Hash(stream)!=DriverHash) return "A verificação do WinFsp falhou. O controlador não foi executado.";
                var start=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),
                    "/i \""+msi+"\" /passive /norestart") {
                        UseShellExecute=true,Verb="runas",WorkingDirectory=Environment.SystemDirectory
                    };
                using(var proc=Process.Start(start)) {
                    proc.WaitForExit();
                    return DriverResult(proc.ExitCode,DriverVersion());
                }
            }
        } catch(System.ComponentModel.Win32Exception ex) { return DriverResult(ex.NativeErrorCode,null); }
          catch(Exception) { return "Não foi possível concluir a instalação do WinFsp."; }
    }
}

