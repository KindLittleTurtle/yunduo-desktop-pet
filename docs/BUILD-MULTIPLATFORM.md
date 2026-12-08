# 云朵桌宠多平台本地构建

> 本项目不使用 GitHub Actions。Windows 和 Linux 在本机或 WSL 构建；macOS 优先在 Windows/Linux 上交叉生成未签名 `.app.zip`，DMG、签名和公证仍需要 macOS。

## 共同准备

```bash
cd pets/yunduo
npm ci
```

需要 Node.js 22 或更高版本。

构建前运行测试：

```bash
pwsh ../../tools/test_update_apply.ps1   # 仅 Windows
node ../../tools/test_updater.js
node ../../tools/test_ai_interaction.js
node ../../tools/test_office_harness.js
node ../../tools/test_chat_multi_turn.js
node ../../tools/test_schedule_service.js
node ../../tools/selfcheck.js .
```

## Windows

```powershell
npm run dist:win
```

生成 NSIS 安装包和 ZIP，输出到仓库的 `dist/electron-builder/`。electron-builder 的 `app.asar` 布局使用手动更新（检查后打开发布页）。

项目另有自定义全用户 UAC 安装器：

```powershell
python tools/make_installer.py <便携版目录> --out-dir <输出目录>
```

项目自带的自定义 UAC 安装器支持应用内自动更新、前台软件类别读取和登录启动。

## macOS

在 Windows 或 Linux 的仓库根目录运行：

```bash
cd pets/yunduo
npm run dist:mac:cross
```

该命令会下载对应架构的 Electron，组装 x64 与 arm64 的 `.app`，并使用保留符号链接的 ZIP 打包。产物输出到：

```text
dist/macos-cross/yunduo-desktop-pet-<版本>-mac-x64.zip
dist/macos-cross/yunduo-desktop-pet-<版本>-mac-arm64.zip
```

交叉包未签名、未公证，首次打开可能需要右键选择“打开”，或在“系统设置 > 隐私与安全性”中允许。DMG、universal 合并包、Apple Developer ID 签名和 notarization 仍必须在 macOS 上执行：

```bash
npm run dist:mac:universal
```

macOS 当前支持运行、聊天、日程、通知、检查更新和登录启动。应用内自动覆盖安装暂未实现，检查到新版本后会打开发布页。

## Linux

在 Linux x64 机器上：

```bash
npm run dist:linux
```

生成 AppImage 和 DEB。Linux 当前支持运行、聊天、日程、通知、检查更新和 XDG autostart。应用内自动覆盖安装暂未实现，检查到新版本后会打开发布页。

前台软件类别读取依赖 `xdotool` 和 `ps`；未安装 `xdotool` 时该功能自动不可用。

## 平台行为差异

| 功能 | Windows | macOS | Linux |
| --- | --- | --- | --- |
| 桌宠运行 / 聊天 / 日程 | 支持 | 支持 | 支持 |
| 应用内自动覆盖更新 | 支持 | 仅打开发布页 | 仅打开发布页 |
| 登录启动 | 支持 | 支持 | XDG autostart |
| 前台软件类别 | 支持 | 需要辅助功能权限 | 需要 xdotool |
| 全用户安装器 | 支持 | 使用 DMG | 使用 DEB/AppImage |

