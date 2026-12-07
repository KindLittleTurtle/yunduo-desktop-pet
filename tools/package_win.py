#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把云朵桌宠打包成一个双击就能跑的 Windows 程序（免安装、免 Node）。

产物：D:/dsh/桌宠/dist/云朵桌面宠物/
  云朵.exe        <- 启动器（C# WinExe，无控制台窗口，带图标）
  runtime/        <- Electron 运行时（内含我们的 app）
  使用说明.txt
  卸载说明.txt

为什么要启动器：这台机器上 Chromium 沙箱初始化会失败（0x80000003），
必须带 --no-sandbox 才能起来；而 Electron 的开关只能从命令行传。
启动器负责补上这个参数、隐藏控制台、把崩溃信息写成日志。
"""
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # D:/dsh/桌宠
SRC_PET = os.path.join(ROOT, "pets", "yunduo")
RUNTIME = os.path.join(ROOT, "runtime", "electron")
DIST = os.path.join(ROOT, "dist", "云朵桌面宠物")
CSC = r"C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
PY = sys.executable

LAUNCHER_CS = r"""
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("云朵桌面宠物")]
[assembly: System.Reflection.AssemblyDescription("云朵桌面宠物 - 双击启动")]
[assembly: System.Reflection.AssemblyProduct("云朵桌面宠物")]
[assembly: System.Reflection.AssemblyFileVersion("1.0.0.0")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

static class Launcher
{
    [STAThread]
    static int Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string electron = Path.Combine(baseDir, "runtime", "electron.exe");
        string appDir = Path.Combine(baseDir, "runtime", "resources", "app");
        string logFile = Path.Combine(baseDir, "启动失败.log");

        try
        {
            if (!File.Exists(electron))
                throw new FileNotFoundException("找不到运行时：" + electron);

            if (!Directory.Exists(appDir))
                throw new FileNotFoundException("找不到程序文件：" + appDir);

            var sb = new StringBuilder();
            sb.Append('"').Append(appDir).Append('"');
            // 这台机器/这类账户下 Chromium 沙箱初始化会直接 0x80000003 退出，
            // 必须在命令行关掉，JS 之前就要生效。
            sb.Append(" --no-sandbox");
            foreach (string a in args) sb.Append(' ').Append('"').Append(a.Replace("\"", "\\\"")).Append('"');

            var psi = new ProcessStartInfo(electron, sb.ToString())
            {
                WorkingDirectory = appDir,
                UseShellExecute = false,
            };

            // 有些工具（编辑器、AI 终端）会注入 ELECTRON_RUN_AS_NODE=1，
            // 那样 electron 会当成 node 跑，直接报 Cannot find module 'electron'。
            psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");

            Process p = Process.Start(psi);
            if (p == null) throw new Exception("进程启动失败");
            return 0;
        }
        catch (Exception ex)
        {
            try
            {
                File.AppendAllText(logFile,
                    "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + ex + Environment.NewLine,
                    Encoding.UTF8);
            }
            catch { }

            MessageBox.Show(
                "云朵没能启动：" + Environment.NewLine + Environment.NewLine + ex.Message +
                Environment.NewLine + Environment.NewLine +
                "详细信息已写入程序目录下的 启动失败.log，把它发给我即可。",
                "云朵桌面宠物", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
"""

README = """云朵 · 桌面宠物  v1.0
=====================================

怎么用
------
1. 双击「云朵.exe」，云朵就会出现在屏幕上（右下角托盘里也会有一个小图标）。
2. 拖动它：按住左键拖，它会被你拎着走。
3. 左键单击：挥挥手。左键双击：跳一下。
4. 右键托盘图标：可以调大小、显示/隐藏、退出。

不需要安装 Node、不需要联网、不用装任何东西；整个文件夹拷到别的电脑上也能直接跑。
放到桌面/开始菜单：右键「云朵.exe」→ 发送到 → 桌面快捷方式。

出问题怎么办
------------
- 双击没反应：看程序目录下的「启动失败.log」和 userdata\\pet-startup.log。
- 窗口不见了但托盘还有图标：右键托盘图标选「显示」。
- 想恢复到初始状态：退出程序后删掉 userdata 文件夹。

它是什么做的
------------
真实实拍照片 → AI 重绘成统一风格的定妆图 → 万相图生视频生成动作 →
逐帧抠像对齐 → 拼成精灵图 → Electron 透明窗口播放。详见项目里的 分析报告.md。

云朵的动作：待机、挥手、跳、笑、难过、睡觉、发呆。
"""


def run(cmd, **kw):
    print("+", " ".join(cmd) if isinstance(cmd, list) else cmd)
    return subprocess.run(cmd, **kw)


def main():
    if not os.path.isdir(RUNTIME):
        raise SystemExit("找不到 Electron 运行时: " + RUNTIME)

    if os.path.isdir(DIST):
        shutil.rmtree(DIST)
    os.makedirs(DIST)

    # 1. Electron 运行时
    rt = os.path.join(DIST, "runtime")
    shutil.copytree(RUNTIME, rt)

    # 精简：默认程序、版本文件、多余语言包
    for junk in ("resources/default_app.asar", "version", "LICENSE", "LICENSES.chromium.html"):
        p = os.path.join(rt, junk)
        if os.path.isfile(p):
            os.remove(p)
    loc = os.path.join(rt, "locales")
    if os.path.isdir(loc):
        for f in os.listdir(loc):
            if f not in ("zh-CN.pak", "en-US.pak"):
                os.remove(os.path.join(loc, f))

    # 2. 程序本体
    app = os.path.join(rt, "resources", "app")
    os.makedirs(app)
    shutil.copy2(os.path.join(SRC_PET, "package.json"), os.path.join(app, "package.json"))
    shutil.copytree(os.path.join(SRC_PET, "src"), os.path.join(app, "src"))
    shutil.copytree(os.path.join(SRC_PET, "assets"), os.path.join(app, "assets"))
    for f in os.listdir(os.path.join(app, "src", "renderer")):
        if f.startswith("_"):
            os.remove(os.path.join(app, "src", "renderer", f))

    # 3. 图标
    tmp = os.path.join(ROOT, "tmp", "_pkg")
    os.makedirs(tmp, exist_ok=True)
    ico = os.path.join(tmp, "pet.ico")
    make_icon(os.path.join(app, "assets", "idle_00.png"), ico)

    # 4. 启动器
    cs = os.path.join(tmp, "launcher.cs")
    with open(cs, "w", encoding="utf-8") as f:
        f.write(LAUNCHER_CS)
    exe = os.path.join(DIST, "云朵.exe")
    r = run([CSC, "/nologo", "/target:winexe", "/optimize+",
             "/r:System.Windows.Forms.dll", "/r:System.dll",
             "/win32icon:" + ico, "/out:" + exe, cs],
            capture_output=True, text=True)
    if r.stdout.strip():
        print(r.stdout.strip())
    if r.returncode != 0:
        raise SystemExit("csc 编译失败: " + r.stderr)
    print("built", exe, os.path.getsize(exe), "bytes")

    # 5. 说明
    with open(os.path.join(DIST, "使用说明.txt"), "w", encoding="utf-8-sig") as f:
        f.write(README)

    print("done ->", DIST)


def make_icon(frame_png, out_ico):
    """用待机帧做多尺寸 ico。"""
    code = r'''
import sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
# 收紧到角色包围盒，再留一点边距
box = im.getbbox() or (0, 0, im.width, im.height)
im = im.crop(box)
side = max(im.size)
pad = int(side * 0.08)
canvas = Image.new("RGBA", (side + pad * 2, side + pad * 2), (0, 0, 0, 0))
canvas.paste(im, ((canvas.width - im.width) // 2, (canvas.height - im.height) // 2))
canvas.save(out, format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
'''
    run([PY, "-c", code, frame_png, out_ico], check=True)


if __name__ == "__main__":
    main()