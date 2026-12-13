using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

// A single STA owns the window. The installer thread performs the blocking IO,
// shortcut registration and optional MSI, reporting at most one update per %.
internal static partial class Setup {
    internal sealed class Meter {
        readonly Action<int,string> report;
        long total, done;
        int previous = -1;
        public Meter(Action<int,string> callback) { report=callback; }
        public void Start(long bytes) {
            total=checked(bytes*2); done=0;
            Step(0,"A preparar os ficheiros…");
        }
        public void Advance(long count,bool verify) {
            done=checked(done+count);
            if(count<0 || done>total) throw new InvalidDataException("Tamanho do pacote inválido.");
            int percent=total==0?0:(int)(90.0*done/total);
            if(percent>previous) Step(percent,verify?"A verificar a integridade dos ficheiros…":"A extrair os ficheiros…");
        }
        public void Step(int value,string phase) {
            if(value<previous || value>100) throw new InvalidOperationException();
            previous=value;
            report(value,phase);
        }
    }

    internal sealed class InstallView : Form {
        readonly ProgressBar bar;
        readonly Label phase,percent,info;
        readonly Button open,close;
        bool finished;
        public InstallView() {
            Text="TeleDisk "+Version+" · Instalação";
            StartPosition=FormStartPosition.CenterScreen;
            FormBorderStyle=FormBorderStyle.FixedDialog;
            MaximizeBox=false; MinimizeBox=true;
            AutoScaleMode=AutoScaleMode.Dpi; AutoScaleDimensions=new SizeF(96,96);
            BackColor=SystemColors.Window; ForeColor=SystemColors.WindowText;
            ClientSize=new Size(530,250);
            var icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            if(icon!=null) Icon=icon;
            var title=new Label{Left=24,Top=20,Width=360,Height=32,Text="TeleDisk "+Version,
                Font=new Font("Segoe UI",14,FontStyle.Bold)};
            percent=new Label{Left=388,Top=20,Width=116,Height=32,TextAlign=ContentAlignment.TopRight,
                Font=new Font("Segoe UI",14,FontStyle.Bold),Text="0 %"};
            phase=new Label{Left=25,Top=65,Width=480,Height=25,Text="A preparar a instalação…"};
            bar=new ProgressBar{Left=26,Top=95,Width=478,Height=20,Minimum=0,Maximum=100,
                AccessibleName="Progresso da instalação",Style=ProgressBarStyle.Continuous};
            info=new Label{Left=25,Top=130,Width=480,Height=61,UseMnemonic=false,
                Text="Podes minimizar esta janela enquanto o TeleDisk é instalado."};
            open=new Button{Left=347,Top=198,Width=157,Height=34,Text="Abrir o TeleDisk",Visible=false,DialogResult=DialogResult.OK};
            close=new Button{Left=219,Top=198,Width=119,Height=34,Text="Fechar",Visible=false,DialogResult=DialogResult.Cancel};
            Controls.AddRange(new Control[]{title,percent,phase,bar,info,open,close});
            FormClosing+=delegate(object sender,FormClosingEventArgs e) {
                if(!finished && e.CloseReason==CloseReason.UserClosing) e.Cancel=true;
            };
        }
        internal void Display(int value,string message) {
            phase.Text=message;
            percent.Text=value+" %";
            bar.Value=value;
            AccessibleDescription=message+" "+percent.Text;
        }
        internal void Complete(string result) {
            finished=true;
            Display(100,"Instalação do TeleDisk concluída.");
            info.Text=result.Trim();
            open.Visible=true; close.Visible=true;
            AcceptButton=open; CancelButton=close;
            close.Focus();
        }
        internal bool Run(Func<Meter,string> work) {
            Exception failure=null;
            Shown+=delegate {
                var job=new Thread(delegate() {
                    string result="";
                    try {
                        var meter=new Meter((value,message)=>Invoke(new Action(()=>Display(value,message))));
                        result=work(meter);
                    } catch(Exception ex) { failure=ex; }
                    Invoke(new Action(delegate {
                        if(failure==null) Complete(result);
                        else { finished=true; DialogResult=DialogResult.Abort; }
                    }));
                });
                job.SetApartmentState(ApartmentState.STA);
                job.Start();
            };
            var answer=ShowDialog();
            if(failure!=null) throw failure;
            return answer==DialogResult.OK;
        }
    }
}

