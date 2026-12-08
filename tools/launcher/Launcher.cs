// 云朵桌宠 · 单文件启动器
//
// 结构：本程序（stub.exe）+ payload.zip + 16 字节尾标，拼成一个大 exe。
//       尾标格式：8 字节小端 int64（zip 长度）+ 8 字节魔数 "YDPETv1!"
// 运行：首次运行时把尾部 zip 解压到 <根>\app\，然后带 --no-sandbox 启动 electron.exe。
//       使用固定安装目录，后续版本原位更新，避免按版本号重复解压整套 runtime。
//       根目录按 LocalAppData → exe 同目录 → 用户目录 → TEMP 依次尝试，取第一个可写的。
//       载荷直接以子流方式从自身读取，不再落盘一份临时 zip（避免 %TEMP% 权限问题）。
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    const string AppName = "云朵桌宠";
    const string AppVersion = "2.0.0-pre";
    const string InstallDirName = "app";
    static readonly byte[] Magic = Encoding.ASCII.GetBytes("YDPETv1!");
    static string lastError = "";

    static string ExePath()
    {
        try { return Process.GetCurrentProcess().MainModule.FileName; }
        catch { return Application.ExecutablePath; }
    }

    static string HomeRoot()
    {
        string home = Environment.GetEnvironmentVariable("YUNDUO_HOME");
        if (!string.IsNullOrEmpty(home)) return home;
        string exeDir = "";
        try { exeDir = Path.GetDirectoryName(ExePath()); } catch { }
        string[] cands = new string[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YunduoPet"),
            Path.Combine(exeDir ?? "", "YunduoPet-runtime"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "YunduoPet"),
            Path.Combine(Path.GetTempPath(), "YunduoPet"),
        };
        foreach (var c in cands)
        {
            if (string.IsNullOrEmpty(c)) continue;
            try
            {
                Directory.CreateDirectory(c);
                string probe = Path.Combine(c, ".w");
                File.WriteAllText(probe, "1");
                File.Delete(probe);
                return c;
            }
            catch { }
        }
        return cands[0];
    }

    static void LogTo(string dir, string msg)
    {
        try
        {
            Directory.CreateDirectory(dir);
            File.AppendAllText(Path.Combine(dir, "_launcher.log"),
                DateTime.Now.ToString("HH:mm:ss.fff") + " " + msg + "\r\n");
        }
        catch { }
    }

    static void Log(string msg)
    {
        try { LogTo(Path.GetDirectoryName(ExePath()), msg); } catch { }
        LogTo(HomeRoot(), msg);
    }

    // 只读子区间流，避免整份载荷落盘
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
            if (fs.Length < 32) throw new Exception("程序文件不完整");
            fs.Seek(-16, SeekOrigin.End);
            var head = new byte[16];
            int got = fs.Read(head, 0, 16);
            if (got != 16) throw new Exception("读取尾标失败");
            for (int i = 0; i < 8; i++)
                if (head[8 + i] != Magic[i]) throw new Exception("找不到内置运行时（文件可能不完整）");
            long size = BitConverter.ToInt64(head, 0);
            if (size <= 0 || size > fs.Length - 32) throw new Exception("内置运行时大小异常");
            long offset = fs.Length - 16 - size;
            var sub = new SubStream(fs, offset, size);
            keep = fs;
            return new ZipArchive(sub, ZipArchiveMode.Read);
        }
        catch { fs.Dispose(); throw; }
    }

    static void CleanDir(string dir)
    {
        if (!Directory.Exists(dir)) return;
        foreach (string p in Directory.GetFileSystemEntries(dir))
        {
            try
            {
                if (Directory.Exists(p)) Directory.Delete(p, true);
                else File.Delete(p);
            }
            catch { }
        }
    }

    static bool ExtractPlain(string dir, string marker)
    {
        FileStream keep = null;
        try
        {
            Directory.CreateDirectory(dir);
            CleanDir(dir);
            using (var zip = OpenPayload(out keep))
                ZipFileExtensions.ExtractToDirectory(zip, dir);
            File.WriteAllText(marker, AppVersion + " " + DateTime.Now.ToString("s"));
            return true;
        }
        catch (Exception ex)
        {
            lastError = ex.GetType().Name + ": " + ex.Message;
            Log("extract EXC " + lastError);
            return false;
        }
        finally { try { if (keep != null) keep.Dispose(); } catch { } }
    }

    static bool ExtractWithProgress(string dir, string marker)
    {
        using (var form = new Form())
        {
            form.Text = AppName + " 首次启动";
            form.Width = 440;
            form.Height = 132;
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.MaximizeBox = false;
            form.MinimizeBox = false;

            var label = new Label
            {
                Left = 20, Top = 18, Width = 390, Height = 24,
                Text = "首次启动，正在准备运行时（约 300 MB，需要十几秒）…",
            };
            var bar = new ProgressBar
            {
                Left = 20, Top = 52, Width = 390, Height = 18,
                Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 40,
            };
            form.Controls.Add(label);
            form.Controls.Add(bar);

            bool ok = false;
            var t = new Thread(() =>
            {
                ok = ExtractPlain(dir, marker);
                try { form.BeginInvoke(new Action(() => form.Close())); } catch { }
            });
            t.IsBackground = true;
            t.Start();
            Application.Run(form);
            t.Join(1500);
            return ok;
        }
    }

    static void SafeMsg(string text, MessageBoxIcon icon)
    {
        try { MessageBox.Show(text, AppName, MessageBoxButtons.OK, icon); } catch { }
    }

    static void CopyDirectoryTree(string source, string destination)
    {
        Directory.CreateDirectory(destination);
        foreach (string file in Directory.GetFiles(source))
            File.Copy(file, Path.Combine(destination, Path.GetFileName(file)), true);
        foreach (string dir in Directory.GetDirectories(source))
            CopyDirectoryTree(dir, Path.Combine(destination, Path.GetFileName(dir)));
    }

    // 只清理本应用专用安装根下、带完整 Electron 结构的旧版本目录。
    // 先把旧 userdata 迁移到固定 app 目录；更新产生的 .backup- 目录保留用于回滚。
    static void CleanupLegacyInstalls(string root, string currentDir)
    {
        try
        {
            foreach (string dir in Directory.GetDirectories(root))
            {
                if (string.Equals(dir, currentDir, StringComparison.OrdinalIgnoreCase)) continue;
                string leaf = Path.GetFileName(dir);
                if (leaf.IndexOf(".backup-", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                if (!File.Exists(Path.Combine(dir, ".ready"))) continue;
                if (!File.Exists(Path.Combine(dir, "electron.exe"))) continue;
                if (!Directory.Exists(Path.Combine(dir, "resources", "app"))) continue;

                try
                {
                    string oldData = Path.Combine(dir, "resources", "app", "userdata");
                    string newData = Path.Combine(currentDir, "resources", "app", "userdata");
                    if (Directory.Exists(oldData) && !Directory.Exists(newData))
                    {
                        CopyDirectoryTree(oldData, newData);
                        Log("migrated userdata from " + dir);
                    }
                    Directory.Delete(dir, true);
                    Log("removed legacy install " + dir);
                }
                catch (Exception ex)
                {
                    Log("legacy install kept " + dir + " (" + ex.Message + ")");
                }
            }
        }
        catch (Exception ex)
        {
            Log("legacy cleanup skipped (" + ex.Message + ")");
        }
    }

    [STAThread]
    static void Main(string[] args)
    {
        Log("start args=" + string.Join(" ", args ?? new string[0]));

        // 无界面自检：--check <报告文件> [解压目录]
        if (args != null && args.Length >= 2 && args[0] == "--check")
        {
            var sb = new StringBuilder();
            FileStream keep = null;
            try
            {
                sb.AppendLine("exe=" + ExePath());
                sb.AppendLine("sizeof=" + new FileInfo(ExePath()).Length);
                using (var zip = OpenPayload(out keep))
                {
                    sb.AppendLine("entries=" + zip.Entries.Count);
                    if (args.Length >= 3)
                    {
                        string dir = args[2];
                        Directory.CreateDirectory(dir);
                        CleanDir(dir);
                        ZipFileExtensions.ExtractToDirectory(zip, dir);
                        sb.AppendLine("extracted=" + dir + " files=" + Directory.GetFiles(dir).Length);
                    }
                }
                File.WriteAllText(args[1], "OK\r\n" + sb);
            }
            catch (Exception ex)
            {
                try { File.WriteAllText(args[1], "ERR " + ex.GetType().Name + ": " + ex.Message + "\r\n" + sb); } catch { }
            }
            finally { try { if (keep != null) keep.Dispose(); } catch { } }
            return;
        }

        try
        {
            string root = HomeRoot();
            string dir = Path.Combine(root, InstallDirName);
            string marker = Path.Combine(dir, ".ready");
            bool firstRun = !File.Exists(marker);
            Log("root=" + root + " dir=" + dir + " firstRun=" + firstRun);

            if (firstRun)
            {
                bool ok = false;
                try { ok = ExtractWithProgress(dir, marker); } catch { ok = false; }
                Log("progress extract -> " + ok + (ok ? "" : " (" + lastError + ")"));
                if (!ok) ok = ExtractPlain(dir, marker);
                Log("plain extract -> " + ok + (ok ? "" : " (" + lastError + ")"));
                if (!ok)
                {
                    SafeMsg("解压运行时失败：" + lastError +
                        "\n\n可以改用发布页里的「便携版 zip」，解压后直接双击里面的 exe。" +
                        "\n\n日志：" + Path.Combine(root, "_launcher.log"),
                        MessageBoxIcon.Error);
                    return;
                }
            }

            string exe = Path.Combine(dir, "electron.exe");
            string app = Path.Combine(dir, "resources", "app");
            if (!File.Exists(exe))
            {
                SafeMsg("运行时文件不完整：" + exe + "\n\n请删除目录后重新运行本程序：\n" + dir,
                        MessageBoxIcon.Error);
                return;
            }

            CleanupLegacyInstalls(root, dir);

            var psi = new ProcessStartInfo(exe)
            {
                UseShellExecute = false,
                WorkingDirectory = dir,
            };
            // 继承来的 ELECTRON_RUN_AS_NODE 会让 electron.exe 变成 node，必须清掉
            try { psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE"); } catch { }
            psi.Arguments = "--no-sandbox \"" + app + "\"";
            if (args != null && args.Length > 0)
                psi.Arguments += " " + string.Join(" ", args);

            Log("launch " + exe + " " + psi.Arguments);
            Process.Start(psi);
            Log("launched");

            if (firstRun && (args == null || args.Length == 0))
            {
                SafeMsg(
                    "云朵已经跑到屏幕上了。\n\n" +
                    "· 按住左键拖动：把它拎着走\n" +
                    "· 左键单击：摸摸头\n" +
                    "· 左键双击：跳一下\n" +
                    "· 右键屏幕右下角托盘里的小图标：调大小 / 显示隐藏 / 退出\n\n" +
                    "想彻底删除：先托盘退出，再删掉这个目录\n" + dir +
                    "\n\n如果不再需要下载的单文件 EXE，可以删除它以释放约 150 MB 空间。",
                    MessageBoxIcon.Information);
            }
        }
        catch (Exception ex)
        {
            Log("EXC " + ex.GetType().Name + ": " + ex.Message);
            SafeMsg("启动失败：" + ex.GetType().Name + ": " + ex.Message, MessageBoxIcon.Error);
        }
    }
}
