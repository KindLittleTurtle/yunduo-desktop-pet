#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把便携版目录封装成请求 UAC、安装到所有用户的标准 Windows Setup.exe。"""
import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PET = os.path.join(ROOT, "pets", "yunduo")
INSTALLER_DIR = os.path.join(ROOT, "tools", "installer")
CSC = r"C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
ICON = os.path.join(ROOT, "tmp", "_pkg", "pet.ico")
MAGIC = b"YDPETS01"


def run(cmd):
    print("+", " ".join(cmd))
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode:
        raise SystemExit((result.stdout or "") + (result.stderr or ""))
    return result


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        for chunk in iter(lambda: file.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def compile_app(source, output, assembly_version, manifest):
    temp_source = os.path.join(os.path.dirname(output), os.path.basename(source))
    with open(source, encoding="utf-8") as file:
        code = file.read()
    with open(temp_source, "w", encoding="utf-8") as file:
        file.write(code.replace("__ASSEMBLY_VERSION__", assembly_version))
    cmd = [
        CSC, "/nologo", "/target:winexe", "/optimize+",
        "/r:System.Windows.Forms.dll", "/r:System.dll",
        "/r:System.Drawing.dll", "/r:System.IO.Compression.dll",
        "/r:System.IO.Compression.FileSystem.dll",
    ]
    if os.path.isfile(ICON):
        cmd.append("/win32icon:" + ICON)
    cmd.append("/win32manifest:" + manifest)
    cmd.extend(["/out:" + output, temp_source])
    run(cmd)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", help="便携版目录，例如 dist/.../云朵桌宠-v2.0.0-pre-win-x64")
    parser.add_argument("--out-dir", default="")
    args = parser.parse_args()

    source = os.path.abspath(args.source)
    if not os.path.isdir(source):
        raise SystemExit("便携版目录不存在：" + source)
    with open(os.path.join(PET, "package.json"), encoding="utf-8") as file:
        version = str(json.load(file)["version"])
    assembly_version = ".".join(version.split("-", 1)[0].split(".")[:3] + ["0"])
    out_dir = os.path.abspath(args.out_dir or os.path.dirname(source))
    work = os.path.join(ROOT, "dist", "_installer", version)
    if os.path.isdir(work):
        shutil.rmtree(work)
    os.makedirs(work, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)

    uninstaller = os.path.join(work, "Uninstall.exe")
    compile_app(
        os.path.join(INSTALLER_DIR, "Uninstaller.cs"),
        uninstaller,
        assembly_version,
        os.path.join(INSTALLER_DIR, "Uninstaller.manifest"),
    )

    installer_unversioned = os.path.join(work, "Setup-unversioned.exe")
    compile_app(
        os.path.join(INSTALLER_DIR, "Installer.cs"),
        installer_unversioned,
        assembly_version,
        os.path.join(INSTALLER_DIR, "Installer.manifest"),
    )
    # 编译结果中的显示版本来自单独占位符，在源码文件中替换一次。
    installer_source = os.path.join(work, "Installer.cs")
    with open(installer_source, encoding="utf-8") as file:
        code = file.read()
    with open(installer_source, "w", encoding="utf-8") as file:
        file.write(code.replace("__APP_VERSION__", version).replace("__ASSEMBLY_VERSION__", assembly_version))
    cmd = [
        CSC, "/nologo", "/target:winexe", "/optimize+",
        "/r:System.Windows.Forms.dll", "/r:System.dll",
        "/r:System.Drawing.dll", "/r:System.IO.Compression.dll",
        "/r:System.IO.Compression.FileSystem.dll",
    ]
    if os.path.isfile(ICON):
        cmd.append("/win32icon:" + ICON)
    cmd.append("/win32manifest:" + os.path.join(INSTALLER_DIR, "Installer.manifest"))
    cmd.extend(["/out:" + installer_unversioned, installer_source])
    run(cmd)

    payload = os.path.join(work, "installer-payload.zip")
    with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        archive.write(uninstaller, "Uninstall.exe")
        for root, _, files in os.walk(source):
            for name in files:
                path = os.path.join(root, name)
                relative = os.path.relpath(path, source).replace("\\", "/")
                archive.write(path, "app/" + relative)

    output = os.path.join(out_dir, f"yunduo-desktop-pet-v{version}-win-x64-Setup.exe")
    if os.path.exists(output):
        os.remove(output)
    payload_size = os.path.getsize(payload)
    with open(output, "wb") as target, open(installer_unversioned, "rb") as stub, open(payload, "rb") as data:
        shutil.copyfileobj(stub, target)
        shutil.copyfileobj(data, target)
        target.write(struct.pack("<q", payload_size))
        target.write(MAGIC)
    digest = sha256(output)
    with open(os.path.join(out_dir, "Setup-SHA256.txt"), "w", encoding="utf-8") as file:
        file.write(f"{digest}  {os.path.basename(output)}\n")
    print("installer", output, os.path.getsize(output))
    print("sha256", digest)


if __name__ == "__main__":
    main()
