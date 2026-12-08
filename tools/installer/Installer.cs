using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("云朵桌宠安装程序")]
[assembly: AssemblyProduct("云朵桌宠")]
[assembly: AssemblyFileVersion("__ASSEMBLY_VERSION__")]
[assembly: AssemblyVersion("__ASSEMBLY_VERSION__")]

static class Program
{
    const string AppName = "云朵桌宠";
    const string Version = "__APP_VERSION__";
    const string Publisher = "龟瞳 (GuiTong)";
    static readonly byte[] Magic = Encoding.ASCII.GetBytes("YDPETS01");

    [STAThread]
    static void Main(string[] args)
    {
        if (args != null && args.Length >= 2 && args[0] == "--check")
        {
            RunCheck(args[1]);
            return;
        }
        if (args != null && args.Length >= 3 && args[0] == "--extract-test")
        {
            RunExtractTest(args[1], args[2]);
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupForm());
    }

    public static string ExePath()
    {
        try { return Process.GetCurrentProcess().MainModule.FileName; }
        catch { return Application.ExecutablePath; }
    }

    sealed class SubStream : Stream
    {
        readonly Stream baseStream; readonly long start; readonly long length; long pos;
        public SubStream(Stream b, long s, long len) { baseStream = b; start = s; length = len; pos = 0; }
        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return length; } }
        public override long Position { get { return pos; } set { pos = value; } }
        public override int Read(byte[] buffer, int offset, int count)
        {
            long left = length - pos; if (left <= 0) return 0;
            int want = (int)Math.Min(count, left);
            baseStream.Seek(start + pos, SeekOrigin.Begin);
            int n = baseStream.Read(buffer, offset, want);
            pos += n; return n;
        }
        public override long Seek(long offset, SeekOrigin origin)
        {
            long np = origin == SeekOrigin.Begin ? offset : (origin == SeekOrigin.Current ? pos + offset : length + offset);
            pos = Math.Max(0, Math.Min(length, np)); return pos;
        }
        public override void Flush() { }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
    }

    static ZipArchive OpenPayload(out FileStream keep)
    {
        FileStream fs = new FileStream(ExePath(), FileMode.Open, FileAccess.Read, FileShare.Read);
        try
        {
            if (fs.Length < 32) throw new Exception("安装包不完整");
            fs.Seek(-16, SeekOrigin.End);
            byte[] tail = new byte[16];
            if (fs.Read(tail, 0, 16) != 16) throw new Exception("读取安装载荷尾标失败");
            for (int i = 0; i < 8; i++)
                if (tail[8 + i] != Magic[i]) throw new Exception("找不到内嵌安装载荷");
            long size = BitConverter.ToInt64(tail, 0);
            if (size <= 0 || size > fs.Length - 32) throw new Exception("安装载荷大小异常");
            long offset = fs.Length - 16 - size;
            keep = fs;
            return new ZipArchive(new SubStream(fs, offset, size), ZipArchiveMode.Read);
        }
        catch { fs.Dispose(); throw; }
    }

    static void ExtractPayload(string installDir)
    {
        string fullTarget = Path.GetFullPath(installDir);
        Directory.CreateDirectory(fullTarget);
        FileStream keep = null;
        try
        {
            using (var zip = OpenPayload(out keep))
            {
                foreach (var entry in zip.Entries)
                {
                    if (String.IsNullOrEmpty(entry.FullName)) continue;
                    string target = Path.GetFullPath(Path.Combine(fullTarget, entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
                    if (!target.StartsWith(fullTarget + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        throw new Exception("安装载荷包含非法路径：" + entry.FullName);
                    if (entry.FullName.EndsWith("/"))
                    {
                        Directory.CreateDirectory(target);
                        continue;
                    }
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    using (var input = entry.Open())
                    using (var output = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                        input.CopyTo(output);
                }
            }
        }
        finally { if (keep != null) keep.Dispose(); }
    }

    static void RunCheck(string report)
    {
        FileStream keep = null;
        try
        {
            using (var zip = OpenPayload(out keep))
            {
                bool hasApp = false;
                bool hasUninstall = false;
                foreach (var entry in zip.Entries)
                {
                    if (entry.FullName == "app/云朵桌宠.exe") hasApp = true;
                    if (entry.FullName == "Uninstall.exe") hasUninstall = true;
                }
                if (!hasApp || !hasUninstall) throw new Exception("安装载荷缺少应用或卸载器");
                File.WriteAllText(report,
                    "OK\r\nversion=" + Version + "\r\nentries=" + zip.Entries.Count +
                    "\r\nhasApp=" + hasApp + "\r\nhasUninstall=" + hasUninstall + "\r\n",
                    Encoding.UTF8);
            }
        }
        catch (Exception ex)
        {
            try { File.WriteAllText(report, "ERR " + ex.GetType().Name + ": " + ex.Message, Encoding.UTF8); } catch { }
        }
        finally { if (keep != null) keep.Dispose(); }
    }

    static void RunExtractTest(string target, string report)
    {
        try
        {
            ExtractPayload(target);
            string appExe = Path.Combine(target, "app", "云朵桌宠.exe");
            if (!File.Exists(appExe)) throw new Exception("解压后缺少应用启动器");
            File.WriteAllText(report, "OK\r\ntarget=" + target + "\r\nappExe=" + appExe, Encoding.UTF8);
        }
        catch (Exception ex)
        {
            try { File.WriteAllText(report, "ERR " + ex.GetType().Name + ": " + ex.Message, Encoding.UTF8); } catch { }
        }
    }

    public static void DeleteDirectory(string path)
    {
        if (!Directory.Exists(path)) return;
        foreach (string file in Directory.GetFiles(path)) File.Delete(file);
        foreach (string dir in Directory.GetDirectories(path)) DeleteDirectory(dir);
        Directory.Delete(path);
    }

    static long DirectorySize(string path)
    {
        long size = 0;
        try
        {
            foreach (string file in Directory.GetFiles(path)) size += new FileInfo(file).Length;
            foreach (string dir in Directory.GetDirectories(path)) size += DirectorySize(dir);
        }
        catch { }
        return size;
    }

    static void MergeDirectory(string source, string destination)
    {
        if (String.IsNullOrEmpty(source) || !Directory.Exists(source)) return;
        string sourceFull = Path.GetFullPath(source);
        string destinationFull = Path.GetFullPath(destination);
        if (String.Equals(sourceFull, destinationFull, StringComparison.OrdinalIgnoreCase)) return;
        Directory.CreateDirectory(destinationFull);
        foreach (string file in Directory.GetFiles(sourceFull))
        {
            string target = Path.Combine(destinationFull, Path.GetFileName(file));
            if (!File.Exists(target) || File.GetLastWriteTimeUtc(file) > File.GetLastWriteTimeUtc(target))
                File.Copy(file, target, true);
        }
        foreach (string dir in Directory.GetDirectories(sourceFull))
            MergeDirectory(dir, Path.Combine(destinationFull, Path.GetFileName(dir)));
    }

    static void MigrateUserData(string installDir, string preservedData)
    {
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        string destination = Path.Combine(local, "YunduoPet", "userdata");
        var candidates = new List<string>();
        candidates.Add(preservedData);
        candidates.Add(Path.Combine(installDir, "app", "runtime", "resources", "app", "userdata"));
        candidates.Add(Path.Combine(roaming, "yunduo-desktop-pet"));
        candidates.Add(Path.Combine(local, "YunduoPet", "app", "runtime", "resources", "app", "userdata"));
        candidates.Add(Path.Combine(local, "YunduoPet", "1.3.0-pre", "resources", "app", "userdata"));
        candidates.Add(Path.Combine(local, "Programs", "YunduoPet", "app", "runtime", "resources", "app", "userdata"));
        foreach (string candidate in candidates) MergeDirectory(candidate, destination);
        string appData = Path.Combine(installDir, "app", "runtime", "resources", "app", "userdata");
        if (Directory.Exists(appData)) DeleteDirectory(appData);
        string markerPath = Path.Combine(installDir, "app", "runtime", "resources", "app", "install-mode.json");
        File.WriteAllText(markerPath, "{\"installed\":true,\"version\":\"" + Version + "\"}", Encoding.UTF8);
    }

    static void CreateShortcut(string shortcut, string target, string workingDir, string icon)
    {
        Type t = Type.GetTypeFromProgID("WScript.Shell");
        object shell = Activator.CreateInstance(t);
        object link = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { shortcut });
        Type lt = link.GetType();
        lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { target });
        lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { workingDir });
        lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { icon });
        lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
    }

    public static void RegisterUninstall(string installDir, string appExe, long estimatedKb)
    {
        using (RegistryKey key = Registry.LocalMachine.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\YunduoPet"))
        {
            key.SetValue("DisplayName", AppName);
            key.SetValue("DisplayVersion", Version);
            key.SetValue("Publisher", Publisher);
            key.SetValue("InstallLocation", installDir);
            key.SetValue("DisplayIcon", appExe);
            key.SetValue("UninstallString", "\"" + Path.Combine(installDir, "Uninstall.exe") + "\"");
            key.SetValue("QuietUninstallString", "\"" + Path.Combine(installDir, "Uninstall.exe") + "\" --quiet");
            key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
            key.SetValue("EstimatedSize", estimatedKb, RegistryValueKind.DWord);
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }

    sealed class SetupForm : Form
    {
        readonly TextBox pathBox;
        readonly CheckBox desktopBox;
        readonly CheckBox startBox;
        readonly CheckBox launchBox;
        readonly Button installButton;
        readonly ProgressBar progress;
        readonly Label status;

        public SetupForm()
        {
            Text = AppName + " 安装程序";
            Width = 560;
            Height = 360;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            MaximizeBox = false;
            MinimizeBox = false;
            Font = new Font("Microsoft YaHei UI", 9F);

            var title = new Label { Left = 24, Top = 20, Width = 500, Height = 32, Text = "安装 " + AppName + "  " + Version, Font = new Font("Microsoft YaHei UI", 15F, FontStyle.Bold) };
            var intro = new Label { Left = 27, Top = 58, Width = 505, Height = 42, Text = "安装到所有用户，启动安装器时 Windows 会请求管理员权限。设置、日程和 AI 凭据由应用运行时保存。" };
            var pathLabel = new Label { Left = 27, Top = 112, Width = 100, Height = 24, Text = "安装目录：" };
            pathBox = new TextBox { Left = 27, Top = 137, Width = 420, Height = 28, Text = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "YunduoPet") };
            var browse = new Button { Left = 455, Top = 136, Width = 72, Height = 29, Text = "浏览…" };
            browse.Click += delegate {
                using (var dialog = new FolderBrowserDialog())
                {
                    dialog.SelectedPath = pathBox.Text;
                    if (dialog.ShowDialog(this) == DialogResult.OK) pathBox.Text = dialog.SelectedPath;
                }
            };
            desktopBox = new CheckBox { Left = 30, Top = 180, Width = 220, Height = 24, Checked = true, Text = "创建桌面快捷方式" };
            startBox = new CheckBox { Left = 270, Top = 180, Width = 240, Height = 24, Checked = true, Text = "创建开始菜单快捷方式" };
            launchBox = new CheckBox { Left = 30, Top = 208, Width = 240, Height = 24, Checked = true, Text = "安装完成后启动云朵" };
            progress = new ProgressBar { Left = 27, Top = 245, Width = 500, Height = 17, Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 0 };
            status = new Label { Left = 27, Top = 267, Width = 500, Height = 22, Text = "准备安装" };
            installButton = new Button { Left = 366, Top = 292, Width = 78, Height = 30, Text = "安装" };
            var cancel = new Button { Left = 449, Top = 292, Width = 78, Height = 30, Text = "取消" };
            installButton.Click += delegate { StartInstall(); };
            cancel.Click += delegate { Close(); };

            Controls.AddRange(new Control[] { title, intro, pathLabel, pathBox, browse, desktopBox, startBox, launchBox, progress, status, installButton, cancel });
        }

        void StartInstall()
        {
            string target;
            try { target = Path.GetFullPath(pathBox.Text.Trim()); }
            catch { MessageBox.Show(this, "安装目录无效。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Error); return; }
            if (String.IsNullOrEmpty(target) || target.Length < 4)
            {
                MessageBox.Show(this, "请选择有效的安装目录。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            installButton.Enabled = false;
            progress.MarqueeAnimationSpeed = 45;
            status.Text = "正在安装…";
            var thread = new Thread(delegate() {
                try
                {
                    InstallTo(target);
                    BeginInvoke(new Action(delegate { FinishInstall(target); }));
                }
                catch (Exception ex)
                {
                    BeginInvoke(new Action(delegate {
                        progress.MarqueeAnimationSpeed = 0;
                        installButton.Enabled = true;
                        status.Text = "安装失败";
                        MessageBox.Show(this, ex.Message, AppName + " 安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }));
                }
            });
            thread.IsBackground = true;
            thread.Start();
        }

        void InstallTo(string installDir)
        {
            string appDir = Path.Combine(installDir, "app");
            string preserve = Path.Combine(installDir, ".userdata-preserve");
            string userData = Path.Combine(appDir, "runtime", "resources", "app", "userdata");
            if (Directory.Exists(userData))
            {
                Program.DeleteDirectory(preserve);
                CopyDirectory(userData, preserve);
            }
            try { Program.DeleteDirectory(appDir); }
            catch (Exception ex)
            {
                throw new Exception("旧版本文件无法删除，请先退出正在运行的云朵。\r\n\r\n" + ex.Message);
            }
            Program.ExtractPayload(installDir);
            if (Directory.Exists(preserve))
            {
                string restored = Path.Combine(installDir, "app", "runtime", "resources", "app", "userdata");
                if (Directory.Exists(restored)) Program.DeleteDirectory(restored);
                CopyDirectory(preserve, restored);
                Program.MigrateUserData(installDir, preserve);
                Program.DeleteDirectory(preserve);
            }
            else Program.MigrateUserData(installDir, "");
            string appExe = Path.Combine(installDir, "app", "云朵桌宠.exe");
            if (!File.Exists(appExe)) throw new Exception("安装完成后找不到应用启动器。");
            if (desktopBox.Checked)
                Program.CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), AppName + ".lnk"), appExe, Path.GetDirectoryName(appExe), appExe);
            if (startBox.Checked)
            {
                string startDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), AppName);
                Directory.CreateDirectory(startDir);
                Program.CreateShortcut(Path.Combine(startDir, AppName + ".lnk"), appExe, Path.GetDirectoryName(appExe), appExe);
            }
            long estimatedKb = DirectorySize(installDir) / 1024;
            Program.RegisterUninstall(installDir, appExe, estimatedKb);
        }

        static void CopyDirectory(string source, string destination)
        {
            Directory.CreateDirectory(destination);
            foreach (string file in Directory.GetFiles(source))
                File.Copy(file, Path.Combine(destination, Path.GetFileName(file)), true);
            foreach (string dir in Directory.GetDirectories(source))
                CopyDirectory(dir, Path.Combine(destination, Path.GetFileName(dir)));
        }

        void FinishInstall(string installDir)
        {
            progress.MarqueeAnimationSpeed = 0;
            progress.Style = ProgressBarStyle.Continuous;
            progress.Value = 100;
            status.Text = "安装完成";
            MessageBox.Show(this, AppName + " 已安装。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
            if (launchBox.Checked)
            {
                string appExe = Path.Combine(installDir, "app", "云朵桌宠.exe");
                try { Process.Start(new ProcessStartInfo(appExe) { WorkingDirectory = Path.GetDirectoryName(appExe), UseShellExecute = true }); } catch { }
            }
            Close();
        }
    }
}
