using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly:System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]
class Setup {
    const string Name = "Discord Bot Manager";
    const string Exe = Name + ".exe";
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\DiscordBotManager";
    static string Init() {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
        return Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    }
    static string root = Path.Combine(Init(),"Programs",Name);
    static string app { get { return Path.Combine(root,"app"); } }
    static string link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),Name+".lnk");
    static bool test;
    static bool Ask(string text) {
        return MessageBox.Show(text,Name,MessageBoxButtons.YesNo,MessageBoxIcon.Question)==DialogResult.Yes;
    }
    static void CheckClosed() {
        foreach(var p in Process.GetProcessesByName(Name))
            using(p) if(!p.HasExited && p.SessionId==Process.GetCurrentProcess().SessionId)
                throw new Exception("Закройте Discord Bot Manager через меню в трее и повторите попытку.");
    }
    static Version Installed() {
        if(!Directory.Exists(app)) return null;
        if((File.GetAttributes(app)&FileAttributes.ReparsePoint)!=0 || !File.Exists(Path.Combine(app,".dbm-installed")))
            throw new Exception("В папке уже есть неизвестные файлы. Установка отменена.");
        return Version.Parse(File.ReadAllText(Path.Combine(app,".dbm-installed")));
    }
    static void CreateShortcut(string link) {
        string target=Path.Combine(app,Exe);
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic shortcut=shell.CreateShortcut(link);
        shortcut.TargetPath=target;
        shortcut.WorkingDirectory=app;
        shortcut.Save();
    }
    static void Register(string version) {
        string target=Path.Combine(app,Exe);
        CreateShortcut(link);
        using(var key=Registry.CurrentUser.CreateSubKey(Key)) {
            key.SetValue("DisplayName",Name);
            key.SetValue("DisplayIcon",target);
            key.SetValue("DisplayVersion",version);
            key.SetValue("InstallLocation",app);
            key.SetValue("UninstallString","\""+Path.Combine(app,"Uninstall.exe")+"\"");
            key.SetValue("NoModify",1);
            key.SetValue("NoRepair",1);
        }
    }
    static bool IsStartup(string command) {
        string path=Path.Combine(app,Exe);
        return command.Equals(path,StringComparison.OrdinalIgnoreCase) ||
            command.Equals("\""+path+"\"",StringComparison.OrdinalIgnoreCase);
    }
    static void Remove() {
        if(Installed()==null) return;
        Directory.Delete(app,true);
        if(test)return;
        File.Delete(link);
        Registry.CurrentUser.DeleteSubKeyTree(Key,false);
        using(var run=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run",true))
            if(run!=null) foreach(string n in run.GetValueNames())
                if(IsStartup(Convert.ToString(run.GetValue(n))))run.DeleteValue(n,false);
    }
    static void Install(Version version,bool simulateFailure) {
        Version old=Installed();
        if(old!=null && old>version)throw new InvalidOperationException("Уже установлена более новая версия.");
        Directory.CreateDirectory(root);
        string stage=Path.Combine(root,Path.GetRandomFileName());
        string backup=stage+"-old";
        try {
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload"))
            using(var zip=new ZipArchive(stream,ZipArchiveMode.Read))
                zip.ExtractToDirectory(stage);
            if(!File.Exists(Path.Combine(stage,Exe)) || !File.Exists(Path.Combine(stage,"resources","app","dist","desktop","main.js")))
                throw new IOException("Сборка неполная.");
            File.WriteAllText(Path.Combine(stage,".dbm-installed"),version.ToString());
            if(!test)CheckClosed();
            if(old!=null)Directory.Move(app,backup);
            bool swapped=false;
            try {
                Directory.Move(stage,app);
                swapped=true;
                if(simulateFailure)throw new IOException("test");
                if(!test)Register(version.ToString());
            } catch {
                if(swapped)Directory.Move(app,stage);
                if(old!=null) {
                    Directory.Move(backup,app);
                    if(!test)Register(old.ToString());
                }
                throw;
            }
            if(old!=null)Directory.Delete(backup,true);
        } finally {
            if(Directory.Exists(stage))Directory.Delete(stage,true);
        }
    }
    [STAThread]
    static int Main(string[] args) {
        test=args.Length==1 && args[0]=="/test";
        try {
            Application.EnableVisualStyles();
            bool acquired;
            using(var mutex=new Mutex(true,"Local\\DBMInstaller030",out acquired)) {
                if(!acquired)throw new Exception("Установка уже выполняется.");
                if(args.Length==2 && (args[0]=="/update" || args[0]=="/remove")) {
                    try {
                        using(var parent=Process.GetProcessById(int.Parse(args[1])))
                            if(!parent.WaitForExit(60000))throw new Exception("Приложение ещё работает.");
                    } catch(ArgumentException){}
                }
#if REMOVE
                if(test)return 1;
                CheckClosed();
                if(args.Length==2 && args[0]=="/remove") {
                    Remove();
                } else if(Ask("Удалить приложение? Профили, базы и копии останутся на этом ПК.")) {
                    string tmp=Path.Combine(Path.GetTempPath(),"DBM-remove-"+Guid.NewGuid()+".exe");
                    File.Copy(Application.ExecutablePath,tmp);
                    mutex.ReleaseMutex();
                    Process.Start(tmp,"/remove "+Process.GetCurrentProcess().Id);
                }
#else
                Version v=Version.Parse(Build.Value);
                if(test) {
                    root=Path.Combine(Path.GetTempPath(),Path.GetRandomFileName());
                    try {
                        string exe=Path.Combine(app,Exe);
                        if(!IsStartup("\""+exe+"\"") || !IsStartup(exe) || IsStartup(exe+".other") || IsStartup(exe+" --custom"))return 7;
                        Directory.CreateDirectory(app);
                        try {Install(v,false);return 8;}catch(Exception){if(!Directory.Exists(app))return 9;}
                        Directory.Delete(app);
                        Install(v,false);
                        File.WriteAllText(Path.Combine(app,".dbm-installed"),"0.29.1");
                        try {Install(v,true);return 2;}catch(IOException e){if(e.Message!="test")throw;}
                        if(Installed().ToString()!="0.29.1")return 3;
                        Install(v,false);
                        if(Installed()!=v)return 4;
                        string probe=Path.Combine(root,"DBM test.lnk");
                        CreateShortcut(probe);
                        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                        dynamic shortcut=shell.CreateShortcut(probe);
                        if(!String.Equals((string)shortcut.TargetPath,exe,StringComparison.OrdinalIgnoreCase) ||
                            !String.Equals((string)shortcut.WorkingDirectory,app,StringComparison.OrdinalIgnoreCase))return 10;
                        try {Install(new Version(0,29,1),false);return 5;}catch(InvalidOperationException){}
                        Remove();
                        if(Directory.Exists(app))return 6;
                    } finally {if(Directory.Exists(root))Directory.Delete(root,true);}
                    return 0;
                }
                CheckClosed();
                if(args.Length!=2 || args[0]!="/update")
                    if(!Ask("Установить "+Name+" "+v+"?\n\n"+app+"\n\nЯрлык появится в меню «Пуск». Профили и данные сохранятся."))return 0;
                using(var progress=new Form{Text=Name,StartPosition=FormStartPosition.CenterScreen,Width=420,Height=115,ControlBox=false}) {
                    progress.Controls.Add(new Label{Text="Установка "+v+"…",Dock=DockStyle.Fill,TextAlign=System.Drawing.ContentAlignment.MiddleCenter});
                    progress.Controls.Add(new ProgressBar{Dock=DockStyle.Bottom,Style=ProgressBarStyle.Marquee});
                    progress.Show();
                    var task=System.Threading.Tasks.Task.Factory.StartNew(()=>Install(v,false));
                    while(!task.IsCompleted){Application.DoEvents();Thread.Sleep(40);}
                    if(task.IsFaulted)throw task.Exception.GetBaseException();
                }
                if(Ask("Установка завершена. Открыть приложение?"))
                    Process.Start(new ProcessStartInfo(Path.Combine(app,Exe)){WorkingDirectory=app});
#endif
            }
            return 0;
        }catch(Exception e){
            if(test)Console.Error.WriteLine(e);
            else MessageBox.Show(e.Message,Name,MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
