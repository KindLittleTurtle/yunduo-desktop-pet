using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("云朵桌宠卸载程序")]
[assembly: AssemblyProduct("云朵桌宠")]
[assembly: AssemblyFileVersion("__ASSEMBLY_VERSION__")]
[assembly: AssemblyVersion("__ASSEMBLY_VERSION__")]

static class Program
{
    const string AppName = "云朵桌宠";
    static readonly string InstallDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);

    [STAThread]
    static void Main(string[] args)
    {
        bool quiet = args != null && Array.IndexOf(args, "--quiet") >= 0;
        if (!quiet)
        {
            DialogResult answer = MessageBox.Show(
                "确定要卸载 " + AppName + " 吗？\r\n\r\n设置、日程和 AI 凭据也会一并删除。",
                AppName + " 卸载",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning);
            if (answer != DialogResult.Yes) return;
        }
        try
        {
            RemoveShortcuts();
            Registry.LocalMachine.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\YunduoPet", false);
            string roamingData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "yunduo-desktop-pet");
            if (Directory.Exists(roamingData)) Directory.Delete(roamingData, true);
            string localData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YunduoPet", "userdata");
            if (Directory.Exists(localData)) Directory.Delete(localData, true);
            ProcessStartInfo cleanup = new ProcessStartInfo("cmd.exe",
                "/c ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"" + InstallDir + "\"");
            cleanup.WindowStyle = ProcessWindowStyle.Hidden;
            cleanup.CreateNoWindow = true;
            Process.Start(cleanup);
            if (!quiet) MessageBox.Show(AppName + " 已卸载。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        catch (Exception ex)
        {
            if (!quiet) MessageBox.Show("卸载失败：" + ex.Message + "\r\n请先退出云朵后重试。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    static void RemoveShortcuts()
    {
        string desktop = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), AppName + ".lnk");
        if (File.Exists(desktop)) File.Delete(desktop);
        string startDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), AppName);
        if (Directory.Exists(startDir)) Directory.Delete(startDir, true);
    }
}
