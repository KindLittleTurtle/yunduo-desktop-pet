#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""按 pets/yunduo/package.json 的版本产出本地发布物。

默认产物在 dist/release/，可通过 YUNDUO_RELEASE_OUT 指定独立目录。

单文件版 = dist/_stub.exe + zip 载荷 + 16 字节尾标（int64 长度 + 魔数 YDPETv1!）,
解压逻辑在 tools/launcher/Launcher.cs。
"""
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # D:/dsh/桌宠
PET = os.path.join(ROOT, "pets", "yunduo")
RUNTIME = os.path.join(ROOT, "runtime", "electron")
LAUNCHER = os.path.join(ROOT, "tools", "launcher", "Launcher.cs")
with open(os.path.join(PET, "package.json"), encoding="utf-8") as _package_file:
    VER = str(json.load(_package_file)["version"])
BUILD = os.path.join(ROOT, "dist", "_build", VER)
STUB = os.path.join(BUILD, "_stub.exe")
PAYLOAD = os.path.join(BUILD, "_payload.zip")
STAGE = os.path.join(BUILD, "_single_stage")
OUT = os.path.abspath(os.environ.get("YUNDUO_RELEASE_OUT", os.path.join(ROOT, "dist", "release")))
CSC = r"C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
PY = sys.executable

NAME = "云朵桌宠"
FOLDER = f"{NAME}-v{VER}-win-x64"
ICON = os.path.join(ROOT, "tmp", "_pkg", "pet.ico")
ASSEMBLY_VERSION = ".".join(VER.split("-", 1)[0].split(".")[:3] + ["0"])

PORTABLE_LAUNCHER = r"""
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("云朵桌宠")]
[assembly: System.Reflection.AssemblyProduct("云朵桌宠")]
[assembly: System.Reflection.AssemblyFileVersion("__ASSEMBLY_VERSION__")]
[assembly: System.Reflection.AssemblyVersion("__ASSEMBLY_VERSION__")]

static class Launcher
{
    [STAThread]
    static void Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string electron = Path.Combine(baseDir, "runtime", "electron.exe");
        string appDir = Path.Combine(baseDir, "runtime", "resources", "app");
        try
        {
            if (!File.Exists(electron)) throw new FileNotFoundException(electron);
            var psi = new ProcessStartInfo(electron)
            { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(electron) };
            try { psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE"); } catch { }
            psi.Arguments = "--no-sandbox \"" + appDir + "\"";
            if (args != null && args.Length > 0) psi.Arguments += " " + string.Join(" ", args);
            Process.Start(psi);
        }
        catch (Exception ex)
        {
            try { File.AppendAllText(Path.Combine(baseDir, "启动失败.log"), DateTime.Now + " " + ex + "\r\n"); } catch { }
            try { MessageBox.Show("启动失败：" + ex.Message, "云朵桌宠", MessageBoxButtons.OK, MessageBoxIcon.Error); } catch { }
        }
    }
}
"""

README = f"""云朵桌宠  v{VER}  （Windows x64 · 免安装）

【怎么用】
· 双击「云朵桌宠.exe」，桌面上就会出现云朵。
· 按住左键拖动：把它拎着走（会切「被拎起」动作）。
· 左键单击：摸摸头。左键双击：跳一下。
· 右键屏幕右下角托盘里的小云朵：调大小(0.75~2×) / 显示隐藏 / 退出。
· 右键菜单「检查更新」：获取 GitHub 最新 Release，可选国内镜像下载并自动替换。
· 右键菜单「AI 互动设置」：可选接入 Responses 兼容 API；默认不读取屏幕、窗口标题或键鼠内容。
· 右键菜单「和云朵聊天」：连续对话，并可让云朵在桌面「云朵办公」目录生成简单文档或表格。
· 右键菜单「日程与系统」：管理持久化提醒，可选择随 Windows 启动。
· 首次启动 Windows 可能弹 SmartScreen，点「更多信息 → 仍要运行」。

【16 个动作】
idle 待机 / wave 挥手 / run 奔跑 / drag 被拎起 / pat 摸头 / jump 跳跃 /
laugh 大笑 / angry 生气 / surprised 惊讶 / cry 哭 / shy 害羞 / sad 难过 /
burst 泪崩 / bored 发呆 / sleep 睡觉 / think 思考

【文件说明】
runtime\\         Electron 运行时 + 程序本体（别删）
LICENSE          MIT（代码）
LICENSE-ASSETS.md   美术素材授权
NOTICE           上游致谢与素材来源

【卸载】
先在托盘里退出，然后整个文件夹删掉即可，不写注册表。

【角色来源与素材怎么来的】
「云朵」以中华人民共和国第十五届运动会吉祥物为基础，由广州歌舞剧院创作，
目前的运营与演出由广州文化策划传播有限公司负责。
本项目是个人爱好作品，与全运会组委会、广州歌舞剧院、广州文化策划传播有限公司无隶属关系；
角色形象本身的权利归原权利方，本包只授权作者拍摄的照片与制作的图像素材（CC BY-NC-SA 4.0）。
素材管线：实拍照片 → AI 重绘成统一风格定妆图 → 万相图生视频生成动作 →
逐帧抠像对齐 → 拼精灵图 → Electron 透明窗口播放。实拍与定妆图由龟瞳拍摄/制作。
"""


def run(cmd, **kw):
    print("+", " ".join(cmd) if isinstance(cmd, list) else cmd)
    return subprocess.run(cmd, **kw)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def build_runtime(dest):
    """把 runtime/electron + pets/yunduo 组装成可运行的 runtime/ 目录。"""
    rt = os.path.join(dest, "runtime")
    shutil.copytree(RUNTIME, rt, ignore=shutil.ignore_patterns("locales", "resources"))
    loc_src = os.path.join(RUNTIME, "locales")
    loc_dst = os.path.join(rt, "locales")
    os.makedirs(loc_dst)
    for f in ("zh-CN.pak", "en-US.pak"):
        s = os.path.join(loc_src, f)
        if os.path.isfile(s):
            shutil.copy2(s, os.path.join(loc_dst, f))

    res_dst = os.path.join(rt, "resources")
    os.makedirs(res_dst)
    # 分发 Electron 必须带上它的许可文件
    for f in ("LICENSE", "LICENSES.chromium.html"):
        s = os.path.join(RUNTIME, f)
        if os.path.isfile(s):
            shutil.copy2(s, os.path.join(rt, f))

    app = os.path.join(res_dst, "app")
    os.makedirs(app)
    shutil.copy2(os.path.join(PET, "package.json"), os.path.join(app, "package.json"))
    shutil.copytree(os.path.join(PET, "src"), os.path.join(app, "src"))
    shutil.copytree(os.path.join(PET, "assets"), os.path.join(app, "assets"))
    for f in os.listdir(os.path.join(app, "src", "renderer")):
        if f.startswith("_"):
            os.remove(os.path.join(app, "src", "renderer", f))
    return rt


def build_docs(dest):
    for f in ("LICENSE", "LICENSE-ASSETS.md", "NOTICE"):
        s = os.path.join(ROOT, f)
        if os.path.isfile(s):
            shutil.copy2(s, os.path.join(dest, f))
    with open(os.path.join(dest, "使用说明.txt"), "w", encoding="utf-8-sig") as fp:
        fp.write(README)


def build_portable():
    folder = os.path.join(OUT, FOLDER)
    if os.path.isdir(folder):
        shutil.rmtree(folder)
    os.makedirs(folder)
    build_runtime(folder)
    build_docs(folder)

    cs = os.path.join(ROOT, "tmp", "_pkg", "portable_launcher.cs")
    with open(cs, "w", encoding="utf-8") as f:
        f.write(PORTABLE_LAUNCHER.replace("__ASSEMBLY_VERSION__", ASSEMBLY_VERSION))
    exe = os.path.join(folder, f"{NAME}.exe")
    r = run([CSC, "/nologo", "/target:winexe", "/optimize+",
             "/r:System.Windows.Forms.dll", "/r:System.dll",
             "/win32icon:" + ICON, "/out:" + exe, cs], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("csc 失败: " + (r.stdout or "") + (r.stderr or ""))
    print("portable launcher", os.path.getsize(exe), "bytes")

    zpath = os.path.join(OUT, FOLDER + ".zip")
    if os.path.exists(zpath):
        os.remove(zpath)
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for root, _, files in os.walk(folder):
            for f in files:
                p = os.path.join(root, f)
                z.write(p, os.path.relpath(p, OUT))
    print("zip", zpath, os.path.getsize(zpath))
    return folder, zpath


def build_single():
    stage = STAGE
    if os.path.isdir(stage):
        shutil.rmtree(stage)
    os.makedirs(stage)
    rt = build_runtime(stage)

    payload = PAYLOAD
    if os.path.exists(payload):
        os.remove(payload)
    # 载荷根目录就是 runtime 的内容（electron.exe 在根上）
    with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for root, _, files in os.walk(rt):
            for f in files:
                p = os.path.join(root, f)
                z.write(p, os.path.relpath(p, rt))
    size = os.path.getsize(payload)
    print("payload", payload, size)

    exe = os.path.join(OUT, f"{NAME}-v{VER}-win-x64.exe")
    if os.path.exists(exe):
        os.remove(exe)
    with open(exe, "wb") as fo, open(STUB, "rb") as fs, open(payload, "rb") as fp:
        shutil.copyfileobj(fs, fo)
        shutil.copyfileobj(fp, fo)
        fo.write(struct.pack("<q", size))
        fo.write(b"YDPETv1!")
    shutil.rmtree(stage, ignore_errors=True)
    print("single exe", exe, os.path.getsize(exe))
    return exe


def build_stub():
    os.makedirs(BUILD, exist_ok=True)
    r = run([CSC, "/nologo", "/target:winexe", "/optimize+",
             "/r:System.Windows.Forms.dll", "/r:System.dll",
             "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll",
             "/win32icon:" + ICON, "/out:" + STUB, LAUNCHER],
            capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("csc 编译单文件启动器失败: " + (r.stdout or "") + (r.stderr or ""))
    print("single-file stub", os.path.getsize(STUB), "bytes")


def main():
    os.makedirs(OUT, exist_ok=True)
    folder, zpath = build_portable()
    build_stub()
    exe = build_single()

    lines = [f"# {NAME} v{VER} 发布物", ""]
    for p in (exe, zpath):
        lines.append(f"- {os.path.basename(p)}  {os.path.getsize(p)/1048576:.1f} MB")
        lines.append(f"  sha256 {sha256(p)}")
    text = "\n".join(lines)
    with open(os.path.join(OUT, "SHA256SUMS.txt"), "w", encoding="utf-8") as f:
        f.write(text + "\n")
    print(text)


if __name__ == "__main__":
    main()
