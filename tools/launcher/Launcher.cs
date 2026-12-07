// 云朵桌宠 · 单文件启动器
//
// 结构：本程序（stub.exe）+ payload.zip + 16 字节尾标，拼成一个大 exe。
//       尾标格式：8 字节小端 int64（zip 长度）+ 8 字节魔数 "YDPETv1!"
// 运行：首次运行时把尾部 zip 解压到 %LOCALAPPDATA%\YunduoPet\<版本>\，然后带 --no-sandbox 启动 electron.exe。
//       没有桌面环境时自动退回无界面解压，不会卡住。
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
    const string Ver = "1.3.0-pre";
    static readonly byte[] Magic = Encoding.ASCII.GetBytes("YDPETv1!");

    static void Log(string msg)
    {
        try
        {
            string home = Environment.GetEnvironmentVariable("YUNDUO_HOME");
            string dir = string.IsNullOrEmpty(home)
                ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YunduoPet")
                : home;
            Directory.CreateDirectory(dir);
            File.AppendAllText(Path.Combine(dir, "_launcher.log"),
                DateTime.Now.ToString("HH:mm:ss.fff") + " " + msg + "\r\n");
        }
        catch { }
    }

    [STAThread]
    static void Main(string[] args)
    {
        Log("start args=" + string.Join(" ", args ?? new string[0]));
        try
        {
            string home = Environment.GetEnvironmentVariable("YUNDUO_HOME");
            string root = string.IsNullOrEmpty(home)
                ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YunduoPet")
                : home;
            string dir = Path.Combine(root, Ver);
            string marker = Path.Combine(dir, ".ready");
            bool firstRun = !File.Exists(marker);

            Log("firstRun=" + firstRun + " dir=" + dir);
            if (firstRun)
            {
                bool ok = false;
                try { ok = ExtractWithProgress(dir, marker, root); }
                catch { ok = false; }
                Log("progress extract -> " + ok);
                if (!ok) ok = ExtractPlain(dir, marker, root);
                Log("plain extract -> " + ok);
                if (!ok)
                {
                    SafeMsg("解压运行时失败。\n\n可以改用发布页里的「便携版 zip」，解压后直接双击里面的 exe。", MessageBoxIcon.Error);
                    return;
                }
            }

            string exe = Path.Combine(dir, "electron.exe");
            string app = Path.Combine(dir, "resources", "app");
            if (!File.Exists(exe))
            {
                SafeMsg("运行时文件不完整：" + exe + "\n\n请删除目录后重新运行本程序：\n" + dir, MessageBoxIcon.Error);
                return;
            }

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
                    "想彻底删除：先托盘退出，再删掉这个目录\n" + dir,
                    MessageBoxIcon.Information);
            }
        }
        catch (Exception ex)
        {
            Log("EXC " + ex.GetType().Name + ": " + ex.Message);
            SafeMsg("启动失败：" + ex.GetType().Name + ": " + ex.Message, MessageBoxIcon.Error);
        }
    }

    static void SafeMsg(string text, MessageBoxIcon icon)
    {
        try { MessageBox.Show(text, AppName, MessageBoxButtons.OK, icon); } catch { }
    }

    // 把自身尾部的 zip 解到临时文件
    static string CopyPayloadToTemp(string root)
    {
        string self = Process.GetCurrentProcess().MainModule.FileName;
        using (var fs = new FileStream(self, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (fs.Length < 32) throw new Exception("程序文件不完整");
            fs.Seek(-16, SeekOrigin.End);
            var head = new byte[16];
            fs.Read(head, 0, 16);
            for (int i = 0; i < 8; i++)
                if (head[8 + i] != Magic[i]) throw new Exception("找不到内置运行时");
            long size = BitConverter.ToInt64(head, 0);
            if (size <= 0 || size > fs.Length - 32) throw new Exception("内置运行时大小异常");
            long offset = fs.Length - 16 - size;
            fs.Seek(offset, SeekOrigin.Begin);

            string dl = Path.Combine(root, "_dl");
            Directory.CreateDirectory(dl);
            string tmp = Path.Combine(dl, "payload-" + Ver + ".zip");
            using (var outFs = new FileStream(tmp, FileMode.Create, FileAccess.Write))
            {
                var buf = new byte[1 << 20];
                long left = size;
                while (left > 0)
                {
                    int n = fs.Read(buf, 0, (int)Math.Min(buf.Length, left));
                    if (n <= 0) break;
                    outFs.Write(buf, 0, n);
                    left -= n;
                }
            }
            return tmp;
        }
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

    static bool ExtractPlain(string dir, string marker, string root)
    {
        string tmp = null;
        try
        {
            tmp = CopyPayloadToTemp(Path.GetDirectoryName(dir));
            Directory.CreateDirectory(dir);
            CleanDir(dir);
            ZipFile.ExtractToDirectory(tmp, dir);
            File.WriteAllText(marker, Ver + " " + DateTime.Now.ToString("s"));
            return true;
        }
        catch (Exception ex) { Log("extract EXC " + ex.GetType().Name + ": " + ex.Message); return false; }
        finally { try { if (tmp != null && File.Exists(tmp)) File.Delete(tmp); } catch { } }
    }

    static bool ExtractWithProgress(string dir, string marker, string root)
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
                ok = ExtractPlain(dir, marker, root);
                try { form.BeginInvoke(new Action(() => form.Close())); } catch { }
            });
            t.IsBackground = true;
            t.Start();
            Application.Run(form);
            t.Join(1500);
            return ok;
        }
    }
}
