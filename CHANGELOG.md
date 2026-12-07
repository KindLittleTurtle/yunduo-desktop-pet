# 更新日志

## v1.3.0-pre — 2026-12-07

首个公开的 pre-release（版本号 v1.3.0-pre）。

- **`bored`（无聊）重做**：改成「眼皮慢慢耷拉成半睁眼、低头、耸肩、长叹气」的源片，全程**半睁眼**（不是闭眼，闭眼留给 `sleep`），配合 pingpong 循环像在发呆。
- **循环不再生硬**：对末帧→首帧接缝明显的动作（`idle` / `drag` / `angry` / `cry` / `sad` / `bored` / `sleep` / `think`）改成 pingpong 往返播放，循环点天然无跳变；`pet.json` 新增 `pingpong`、`cycleMs`、`seamRatio` 字段。
- 播放核心重写为「播放位置 + 帧映射」：原来直接自增帧号，末帧回到首帧时会硬切；现在由 `playPos` 走完一轮跨度（pingpong 为 `2n-2`）再回绕。

- 15 个动作、每个动作 24 帧：待机、挥手、奔跑、被拎起、摸摸头、跳跃、开心、生气、惊讶、哭泣、害羞、难过、无聊、睡觉、思考。
- 精灵图 4608×3120，24 列 × 15 行，单格 192×208；`pet.json` 描述每行的帧数、逐帧时长、循环、随机权重与菜单显示。
- 修复动作播放时的「抽搐」抖动：`build_sprites.py` 默认保留每帧相对位移（以该动作中位脚底/重心为基准），跳跃段脚底起伏 31px、奔跑段 18px；`--no-motion` 可关闭位移保留，退回逐帧对齐。
- `laugh`、`surprised` 改用 `wan3.0-video-prime` 源片，其余 13 个动作使用 `wan2.2-i2v-flash`；抽帧窗口按 `tools/frames_window.json` 记录的峰位选择。
- 帧时长归一化到整数毫秒，单次循环总时长与目标一致；`make_manifest.py --dur-scale` 可整体调速，无需重建精灵图。
- 透明无边框、始终置顶窗口；托盘常驻；左键拖动、单击摸头、双击跳跃、右键菜单换动作/缩放/置顶/退出。
- 五档缩放 75%–200%，按 `devicePixelRatio` 设置画布，高 DPI 屏幕下保持清晰。
- 空闲 22–40 秒按权重随机演出；设置与启动日志写入程序目录 `userdata\`，便携且可整体拷走。
- Windows 免安装发布：单文件 `云朵桌宠.exe`（内嵌运行时，首次启动解压到 `%LOCALAPPDATA%\YunduoPet\1.3.0-pre\`）与便携版 zip（`云朵桌宠.exe` 启动器 + runtime 目录）两种形式，均无需安装 Node、无需联网。
- 演示素材：`demo\yunduo_demo.gif`、`demo\yunduo_15actions.jpg`、`demo\云朵_资产总览_v1.3.jpg`。
- 许可整理：代码 MIT（保留上游 SakuraTearDuDu 的版权声明），角色美术素材 CC BY-NC-SA 4.0；新增 `LICENSE`、`LICENSE-ASSETS`、`NOTICE`，并重写 `README.md`、新增本文件与 `.gitignore`。
- 新增/完善工具：`build_sprites.py`、`make_manifest.py`、`extract_frames.mjs`、`verify_pet.mjs`、`selfcheck.js`、`package_win.py`、`asset_sheet.py`、`make_release.py`。
