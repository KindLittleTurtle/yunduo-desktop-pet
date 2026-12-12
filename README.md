# 大湾鸡桌宠已迁至独立仓库

[前往大湾鸡桌宠多形象版](https://github.com/KindLittleTurtle/dawanji-desktop-pet) · [下载最新版](https://github.com/KindLittleTurtle/dawanji-desktop-pet/releases/latest) · [迁移说明](https://github.com/KindLittleTurtle/dawanji-desktop-pet#迁移说明)

本分支仅保留 1.0.x 历史记录。自 1.1.0 起，多形象版的源代码、构建和发布全部迁至新仓库的 `main` 分支，无需初始化子模块。旧版用户请退出程序，保留原数据，手动安装一次新版，后续默认从新仓库检查更新。

以下是云朵独立版的项目资料。

---

# 云朵 · 桌面宠物

> A cross-platform desktop pet: an Electron transparent, always-on-top window that plays a 16-action, 24-frame Canvas sprite sheet.  
> The character is a stage mascot born at Guangzhou Song and Dance Theatre, based on the mascot of the 15th National Games of China, and its current operation and performance are handled by Guangzhou Culture Planning & Communication Co., Ltd.  
> The artwork here is derived from the author's own photos of that costume, restyled with image models and animated with image-to-video; the shipped app runs offline and contains no model.  
> Code is MIT; the character artwork is CC BY-NC-SA 4.0.

「云朵」是以**中华人民共和国第十五届运动会吉祥物**为基础、在**广州歌舞剧院**诞生的舞台玩偶形象，目前的运营与演出由**广州文化策划传播有限公司**负责。本项目记录她走进桌面的一次尝试：16 个动作、每个 24 帧，透明置顶窗口，可以拖动、缩放、聊天、办公和提醒，闲置时会自己演出。

> **角色来源**：云朵的原型是第十五届全运会吉祥物（中华白海豚），舞台形象由广州歌舞剧院创作，当前的运营与演出由广州文化策划传播有限公司负责。本项目为个人爱好作品，与全运会组委会、广州歌舞剧院、广州文化策划传播有限公司均无隶属或合作关系；角色形象本身的相关权利归原权利方，本仓库只授权作者自行拍摄的照片与制作的图像素材，详见 [NOTICE](NOTICE) 与 [LICENSE-ASSETS.md](LICENSE-ASSETS.md)。

当前源码版本为 **2.1.1**，新增控制台与动作画廊、聊天附件、长期偏好和模型设置。详见 [更新日志](CHANGELOG.md)。

## 下载

前往 [Releases](https://github.com/KindLittleTurtle/yunduo-desktop-pet/releases/tag/v2.0.0)（prerelease）：

| 文件 | 说明 |
|---|---|
| `yunduo-desktop-pet-v2.0.0-win-x64-Setup.exe` | Windows 安装版，推荐普通用户使用 |
| `yunduo-desktop-pet-2.0.0-win-x64.zip` | Windows 便携版，解压后双击 `云朵桌宠.exe` |
| `yunduo-desktop-pet-2.0.0-linux-x64.AppImage` | Linux 便携包 |
| `yunduo-desktop-pet-2.0.0-linux-x64.deb` | Debian/Ubuntu 安装包 |
| `yunduo-desktop-pet-2.0.0-mac-x64.zip` | Intel Mac 未签名应用包 |
| `yunduo-desktop-pet-2.0.0-mac-arm64.zip` | Apple Silicon Mac 未签名应用包 |

所有平台都不需要安装 Node.js。桌宠本身可离线运行；启用 GitHub 更新或 AI 互动时才访问网络。macOS 包未签名、未公证，首次打开可能需要右键选择“打开”。

## 非开发者：只看这一段

1. 下载 `yunduo-desktop-pet-v2.0.0-win-x64-Setup.exe`。安装时会出现一次 UAC 提示。
2. 按安装向导选择目录。AI Key、日程与设置会保存在 `%LOCALAPPDATA%\YunduoPet\userdata`，覆盖升级不会丢失。
3. 如果 Windows 弹出 SmartScreen 提示，点「更多信息」→「仍要运行」（exe 未做代码签名）。
4. 退出：右键任务栏托盘里的云朵图标 →「退出 云朵」；右键宠物本体 →「退出」也可以。
5. 移动：按住左键拖动。调大小、置顶、换动作：右键宠物或托盘图标。
6. 不想安装：下载 Windows 便携版 ZIP，解压后双击 `云朵桌宠.exe`。

## 演示

![云朵桌面演示](demo/yunduo_demo.gif?v=5)

![动作总览](demo/yunduo_actions.jpg?v=5)

## 功能

- 16 个动作，每个 24 帧（睡觉为一次性躺下动画）：待机 `idle`、挥手 `wave`、奔跑 `run`、被拖动 `drag`（左拖右拖各一套）、摸摸头 `pat`、跳跃 `jump`、开心 `laugh`、生气 `angry`、惊讶 `surprised`、哭泣 `cry`、害羞 `shy`、难过 `sad`、泪崩 `burst`、无聊 `bored`、睡觉 `sleep`、思考 `think`。
- 透明、无边框、始终置顶的窗口，不占任务栏；可在菜单里关闭置顶。
- 托盘常驻：单击托盘图标显示/隐藏，右键菜单换动作、缩放、置顶、退出。
- 左键拖动移动窗口，拖动时播放「被拎起」动作。
- 左键单击摸头（`pat`），双击跳跃（`jump`）。
- 五档缩放：75%、100%、125%、150%、200%。
- 空闲 22–40 秒按权重随机播放一个动作，不会在拖动时打断。
- 设置与启动日志写入程序内的 `userdata\`，不写注册表；整个发布目录拷走即可，属于便携式应用。
- 画布按 `devicePixelRatio` 铺满窗口，逻辑坐标固定 192×208，高 DPI 屏幕不会发虚。
- 两种发布形式：单文件 `云朵桌宠.exe`（首次启动自动解压运行时）与便携版 zip（解压即用）。
- 默认运行时离线；GitHub 更新与 AI 互动均为可选功能，启用 AI 时才访问用户配置的 Responses 兼容 API。
- 右键检查 GitHub Release，支持 SHA256 校验和国内镜像加速下载。
- 可配置 Responses 兼容 API，让云朵根据点击、拖动、空闲状态和“正在用哪类软件”生成短句与动作；默认不读取屏幕、窗口标题、文件内容或键盘输入。
- AI 主动回应可配置为 1–30 分钟一次；默认在空闲约 1 分钟后、最短间隔 2 分钟触发。
- 右键「和云朵聊天」支持连续对话和快捷办公提示。
- 云朵可在桌面「云朵办公/日期」目录创建 Markdown、TXT、HTML、CSV，打开发布目录、HTTPS 链接或记事本/计算器等白名单程序。
- 支持持久化日程提醒、每天/工作日/每周重复、提前提醒、系统通知和可选开机启动。
- 聊天支持最多 3 次连续工具调用；可读取系统运行状态，并在用户明确要求时读写剪贴板。
- 点击主动回应气泡可直接进入聊天并延续刚才的话题。
- 聊天窗常驻 AI 生成说明与隐私说明；对话默认只在本次运行内保存。
- 提供 Windows/Linux 本地构建与 macOS 交叉 ZIP 打包配置；不使用 GitHub Actions。
- 提供标准 Windows 安装包，包含安装目录、桌面/开始菜单快捷方式、应用和功能登记与卸载器。

| 操作 | 反应 |
| --- | --- |
| 按住左键拖动 | 窗口跟着鼠标走，形象播放 `drag`（被拖走，画面里没有手） |
| 左键单击 | 摸头 `pat`（没有 `pat` 时回落到挥手 `wave`） |
| 左键双击 | 跳跃 `jump` |
| 右键宠物 / 托盘右键 | 菜单：显示/隐藏、始终置顶、大小、动作、回到右下角、退出 |

### 角色与 AI 互动（开发中）

- 角色口径见 [云朵鸡角色说明](docs/character/云朵鸡-角色说明.md)。
- 右键菜单「AI 互动设置」可接入 OpenAI Responses 兼容 API，默认示例为 `https://api.deepseek.com` + `deepseek-flash`。
- API Key 通过 Windows DPAPI 加密保存；默认不采集截图、窗口标题、文件名或键鼠内容。
- 模型只能从现有动作白名单中选择，返回的文字和动作都会再次校验。

## 快速开始

### 使用发布版（推荐）

Windows 发布包提供安装版和便携版：

- `yunduo-desktop-pet-v2.0.0-win-x64-Setup.exe`：推荐给普通用户。安装到 `C:\Program Files\YunduoPet`，创建桌面和开始菜单快捷方式，可从“应用和功能”卸载。
- `yunduo-desktop-pet-2.0.0-win-x64.zip`：解压到任意目录，双击 `云朵桌宠.exe`。

便携版解压后的结构：

```
云朵桌宠\
├─ 云朵桌宠.exe
├─ resources\
│  └─ app.asar       程序、角色素材与页面
└─ Electron 运行时文件
```

安装版和便携版都把设置、AI 配置与日程保存在 `%LOCALAPPDATA%\YunduoPet\userdata`，覆盖升级不会丢失。两种方式都不需要安装 Node.js；桌宠可离线运行。

### 从源码运行

环境：Windows 10/11 x64、Node.js 18 或更高。

```bat
rem 在仓库根目录执行
cd pets\yunduo
npm install
start.cmd
```

`start.cmd` 会优先使用仓库里共享的 `runtime\electron\electron.exe`（如果存在），否则回落到 `pets\yunduo\node_modules\electron`。脚本会清掉可能被注入的 `ELECTRON_RUN_AS_NODE`，并带上 `--no-sandbox` 启动。

启动异常时（仍在 `pets\yunduo` 目录下）：

```bat
start-no-gpu.cmd
diagnose.cmd
```

前者强制软件渲染，适合透明窗口不显示的远程桌面/无显卡环境；后者把环境与自检结果写进 `pets\yunduo\diagnose.txt`。

## 目录结构

```
桌宠\
├─ pets\yunduo\              主程序「云朵」
│  ├─ assets\                pet.json / spritesheet.webp / spritesheet.png / tray.png / 逐帧 PNG
│  ├─ src\                   main.js / preload.js / renderer\
│  ├─ start.cmd              源码模式启动（带 --no-sandbox）
│  ├─ start-no-gpu.cmd       透明窗口不显示时使用（软件渲染）
│  └─ diagnose.cmd           启动自检，输出 diagnose.txt
├─ pets\pipi\                早期第二个角色「皮老师」，仅有骨架与一张待机图，未纳入 v1.0
├─ tools\                    素材生成、抽帧、拼图、校验、打包脚本
├─ demo\                     演示 GIF、动作总览、素材总览图
├─ runtime\                  Electron 运行时（已忽略，不入库）
├─ dist\                     Windows 发布包（已忽略，不入库）
├─ 分析报告.md               复刻过程与踩坑记录
├─ LICENSE                   代码许可（MIT）
├─ LICENSE-ASSETS.md         美术素材许可（CC BY-NC-SA 4.0）
├─ NOTICE                    上游版权与素材来源
└─ CHANGELOG.md              更新日志
```

## 素材管线

核心理念：AI 只在「生产素材」阶段使用；打包后的桌宠是一台离线的精灵图播放器。

```
实拍照片
 ① 绿幕定妆图        qwen-image-2.1-pro
 ② 图生视频          wan2.2-i2v-flash（laugh / surprised 用 wan3.0-video-prime）
 ③ 抽帧              headless Chrome + CDP
 ④ 抠像 / 去溢色 / 保留位移 / 归一化
 ⑤ 拼精灵图 + pet.json
 ⑥ Electron 透明窗口播放
```

| 步骤 | 脚本 | 说明 |
| --- | --- | --- |
| ① 定妆图 | `tools\gen_ref.py` | 实拍照片 → 纯绿背景、正面站直的定妆图 |
| ② 图生视频 | `tools\gen_flash.py`（批量）/ `tools\wan_video.py`（单条） | 主力 `wan2.2-i2v-flash`；`laugh`、`surprised` 来自 `wan3.0-video-prime` |
| ③ 抽帧 | `tools\extract_frames.mjs` | 用 headless Chrome 的 `<video>` + `<canvas>` 抽帧，不依赖 ffmpeg |
| ④ 抠像对齐 | `tools\build_sprites.py` | 边界洪水填充抠绿、despill、按轮廓面积归一化、脚底对齐；默认保留每帧位移 |
| ⑤ 清单 | `tools\make_manifest.py` | 生成 `pet.json`（行号、帧数、逐帧时长、随机权重、菜单）与托盘图标 |
| ⑥ 打包/校验 | `tools\package_win.py`、`tools\launcher\Launcher.cs`、`tools\verify_pet.mjs`、`tools\selfcheck.js` | 打包便携版；单文件启动器的 C# 源码；不开窗检查渲染与启动路径 |

重新生成素材的典型命令（Windows cmd）：

```bat
rem 0) 在项目根目录准备 .env：WAN_BASE=... / WAN_KEY=... / WAN_MODEL=...

rem 1) 照片 -> 绿幕定妆图（"-" 表示不裁剪；提示词按角色写）
python tools\gen_ref.py yunduo <照片> - "<定妆图提示词>" tmp\ref\yunduo.png

rem 2) 定妆图 -> 动作短片（每次调用都会计费）
python tools\gen_flash.py yunduo idle,wave,run
rem    laugh / surprised 的上游源片由 wan3.0-video-prime 生成，源文件与抽帧窗口见 tools\frames_window.json

rem 3) 抽帧（动作 24 帧；时间窗口见 tools\frames_window.json）
node tools\extract_frames.mjs <clip.mp4> tmp\frames\yunduo\idle 24 0.2 2.4

rem 4) 抠像 + 归一化 + 拼精灵图（--cols 24 对应 15 行动作）
python tools\build_sprites.py yunduo tmp\frames\yunduo pets\yunduo\assets --cols 24 --sat 1.14 --ref idle --actions idle,wave,run,drag,pat,jump,laugh,angry,surprised,cry,shy,sad,bored,sleep,think

rem 5) 生成 pet.json 与托盘图标（会覆盖上一步的清单，必须在 build 之后跑）
python tools\make_manifest.py yunduo pets\yunduo\assets --name 云朵 --display-name 云朵 --cols 24 --order idle,wave,run,drag,pat,jump,laugh,angry,surprised,cry,shy,sad,bored,sleep,think

rem 6) 校验与打包
node tools\verify_pet.mjs pets\yunduo tmp\verify 1,2
node tools\selfcheck.js pets\yunduo
python tools\package_win.py
```

素材脚本的前置条件：

- Python 3，安装 `numpy`、`Pillow`。
- Node.js 18+；`extract_frames.mjs` 需要 Chrome，当前脚本写死路径 `C:\Program Files\Google\Chrome\Application\chrome.exe`。
- 调模型需要在项目根目录建 `.env`，写入 `WAN_BASE`、`WAN_KEY`（`WAN_MODEL` 可选）；`.env` 已被 `.gitignore` 排除。

素材模型只在重新生产素材时使用；发布包和运行时都不含模型权重。桌宠默认离线，只有用户主动配置并启用 AI 互动时才会调用外部 Responses API。

## 自定义与二次开发

### 修改 pet.json

`pets\yunduo\assets\pet.json` 是渲染层唯一的配置入口：

| 字段 | 含义 |
| --- | --- |
| `cell` | 单格尺寸，当前 `{ "w": 192, "h": 208 }` |
| `columns` | 精灵图列数，当前 24 |
| `spritesheetPath` | 精灵图相对路径 |
| `rows[]` | 每个动作一行，行号即 `row` |
| `rows[].id` / `label` | 动作标识 / 菜单显示名 |
| `rows[].frames` | 该行帧数，当前每行 24 帧 |
| `rows[].durations` | 每帧停留毫秒数，长度必须等于 `frames` |
| `rows[].loop` | 是否循环 |
| `rows[].auto` / `autoWeight` | 是否参与随机演出 / 权重 |
| `rows[].menu` | 是否出现在右键菜单 |
| `rows[].transientMs` | 一次性动作的最短停留时间 |

改完保存并重启桌宠即可；不需要重新打包精灵图。

### 增加一个动作

1. 用图生视频生成新动作短片，并抽 24 帧。
2. 把帧序列放到 `tmp\frames\yunduo\<新动作>\`，重跑 `build_sprites.py`。注意它会按 `--actions` 重建整张精灵图，因此所有动作的帧目录都要在。
3. 在 `tools\make_manifest.py` 顶部的 `META` 字典里为新动作加一行（label、总时长、是否循环、随机权重、菜单、transient）。
4. 用 `make_manifest.py --cols 24 --order ...` 重新生成 `pet.json`，把新动作放进 `--order`。
5. 跑 `verify_pet.mjs` 与 `selfcheck.js`，确认帧映射和启动路径都没问题。
6. 重启桌宠，在右键菜单或随机演出里验证。

### 调整播放速度

不改精灵图，只重生成清单：

```bat
python tools\make_manifest.py yunduo pets\yunduo\assets --dur-scale 1.6 --name 云朵 --display-name 云朵 --cols 24 --order idle,wave,run,drag,pat,jump,laugh,angry,surprised,cry,shy,sad,bored,sleep,think
```

`--dur-scale 1.6` 表示整段放慢到 1.6 倍；`transientMs` 会同步放大，避免一次性动作被提前打断。重启程序生效。

### 关闭位移保留

`build_sprites.py` 默认保留每帧相对位移（跳跃、奔跑才看得出上下起伏）。如果要退回早期「逐帧重新对齐」的效果：

```bat
python tools\build_sprites.py yunduo tmp\frames\yunduo pets\yunduo\assets --cols 24 --sat 1.14 --ref idle --no-motion --actions idle,wave,run,drag,pat,jump,laugh,angry,surprised,cry,shy,sad,bored,sleep,think
```

### 换一套素材

只要新的 `pet.json` 与 `spritesheet.webp` 遵守同样的 `cell` 与行/帧约定，渲染层不需要改代码。角色特定的交互（单击回落 `pat` → `wave`、拖动时的跟随）依赖对应 `id` 存在。

## 已知限制

- Windows 10/11 x64 已在当前机器验证；Linux 已在 WSL 构建验证；macOS 交叉 ZIP 尚未在真实 Mac 上完成启动验证。
- 单文件版首次启动需要解压约 300 MB 运行时，耗时十几秒；之后启动正常。
- exe 没有代码签名，首次运行会被 SmartScreen 拦截，部分安全软件也可能误报。
- 单帧位图只有 192×208，放大到 200% 是位图放大，近看会变软。
- 素材以正面动作为主。图生视频模型做侧身、转身、走路容易变形，所以没有做侧向奔跑一类的动作。
- 透明窗口依赖桌面合成与显卡；远程桌面、无显卡或受限账户下可能不显示，可试 `start-no-gpu.cmd`。
- 没有账号系统；AI 互动需要用户自行提供 Responses 兼容 API。
- 云朵办公目前只生成 Markdown/TXT/HTML/CSV，不直接生成 Word/Excel/PPT，也不能执行任意 Shell 或访问任意路径。
- macOS/Linux 的应用内自动覆盖更新尚未实现；检查到新版本后会打开发布页。
- 重新生产素材需要联网调用百炼/万相接口并自行承担费用；运行桌宠本身不需要。

## 授权

本项目采用代码与美术素材分开的双许可：

| 范围 | 许可 | 文件 |
| --- | --- | --- |
| 代码（`pets\*\src\`、`tools\`、构建脚本等） | MIT | [LICENSE](LICENSE) |
| 角色美术素材（`pets\*\assets\**`、`demo\**` 中的角色图像与视频） | CC BY-NC-SA 4.0 | [LICENSE-ASSETS.md](LICENSE-ASSETS.md) |

- 代码 MIT，包含上游 `siyanji-desktop-pet` 的版权声明；上游版权与素材来源见 [NOTICE](NOTICE)。
- 角色素材 CC BY-NC-SA 4.0：允许非商业分享与改编，需要署名「龟瞳（KindLittleTurtle）」并以相同方式共享；商业使用需另行获得作者许可。
- CC BY-NC-SA 4.0 官方全文：<https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode>

## 致谢

- 上游项目：[SakuraTearDuDu/siyanji-desktop-pet](https://github.com/SakuraTearDuDu/siyanji-desktop-pet)。本项目的窗口、托盘、拖拽、缩放、菜单骨架派生自它。
- 素材生成模型：`qwen-image-2.1-pro`、`wan2.2-i2v-flash`、`wan3.0-video-prime`，由阿里云百炼 / 通义万相提供。
- 运行时：[Electron](https://www.electronjs.org/) 与 Chromium。
- 角色「云朵」的实拍照片、定妆图与动作素材由作者龟瞳（KindLittleTurtle）拍摄/制作。

版本：v2.0.0（2026-12-08，GitHub prerelease）。变更记录见 [CHANGELOG.md](CHANGELOG.md)；复刻过程与踩坑见 [分析报告.md](分析报告.md)。
