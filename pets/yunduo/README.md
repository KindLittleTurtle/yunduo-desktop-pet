# 云朵独立版

**云朵独立版 2.1.2 是最后一个维护版本。** 已安装的程序仍可使用，后续功能和修复集中在[大湾鸡桌宠多形象版](https://github.com/KindLittleTurtle/dawanji-desktop-pet)。

[下载多形象版](https://github.com/KindLittleTurtle/dawanji-desktop-pet/releases/latest) · [查看迁移说明](https://github.com/KindLittleTurtle/dawanji-desktop-pet#迁移说明)

多形象版可以只显示一只桌宠。请单独安装，保留原版数据，按需重新设置 AI 和日程。原有设置不会自动迁移。

本次更新完善云朵的角色与伙伴资料，修复漫游后缺少气泡和点击气泡重复写入聊天的问题，支持按上下文设置较大的输出上限，处理截断回复，聊天期间暂停主动搭话和漫游。控制台新增多形象版下载入口。

聊天窗口在前台、正在等回复或收发消息后的 60 秒内，朵朵会暂停主动搭话和漫游。点击聊天回复气泡可以返回原会话，不会重复添加消息。

开启 AI 自动互动和漫游后，电脑空闲至少一分钟才会尝试漫游。朵朵会在同一次请求中获取方向和台词，走完后弹出可续聊的气泡。模型只给方向时会使用本地台词。

最大输出按上下文计算，至少给输入保留 2048 tokens。Windows 本地模拟接口已验证 1M 上下文、384K 输出及截断回复的气泡续聊。

2.1.1 可在右键菜单打开「控制台与动作画廊」。聊天支持附件、Markdown、长期偏好和办公工具，AI 设置可切换协议、推理档位、上下文预算和联网搜索。隐藏后可按 `Ctrl+Alt+Y` 唤回云朵。

角色设定见 [云朵鸡角色说明](../../docs/character/云朵鸡-角色说明.md)，实现与验收见 [功能补偿清单](../../docs/云朵鸡-待补偿清单.md)。

由 `D:\dsh\桌宠` 里的实拍照片生成：照片 → AI 定妆图 → 万相图生视频 → 抠像切帧 → 精灵图 → Electron 桌宠。

## 运行

```bat
start.cmd
```

或手动：

```bat
..\..\runtime\electron\electron.exe .
```

> Electron 运行时是两只桌宠共用的，放在 `D:\dsh\桌宠\runtime\electron`（318 MB），
> 所以两个项目目录里不需要各自的 `node_modules`。想改用自己装的版本时，
> 在项目目录 `npm install electron`，`start.cmd` 会自动优先用共享运行时，否则回落到本地。

> 若命令行里出现过 `ELECTRON_RUN_AS_NODE`，先 `set "ELECTRON_RUN_AS_NODE="`，否则 electron 会以 node 模式启动并直接退出。

## 启动失败排查

日志：`userdata/pet-startup.log`（在宠物目录下，记录 electron 版本、每个启动阶段、异常堆栈）。
设置和缓存也在 `userdata/` 里，删掉整个目录会恢复出厂状态。

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 双击后一闪而过、控制台没有任何输出 | 进程环境里有 `ELECTRON_RUN_AS_NODE=1`，electron 以 node 模式跑，不建窗口 | `start.cmd` 已清掉该变量；用 `start.cmd` 而不是直接双击 electron.exe |
| 退出码 `-2147483645`（0x80000003），JS 一行都没执行 | Chromium 沙箱初始化失败（受管账户 / 安全软件 / 受限令牌） | `start.cmd` 已带 `--no-sandbox`；如果自己手敲命令，记得加 |
| 退出码 `-1073741819`（0xC0000005） | `userdata/` 里的 profile 损坏或被上一个进程占用 | 关掉所有 electron 进程，删掉 `userdata/` 再启动 |
| 窗口不出现但托盘有小鸡图标 | 透明窗口在远程桌面/无显卡环境没画出来 | 跑 `start-no-gpu.cmd`（强制软件渲染） |
| 托盘图标不显示 | 系统托盘服务被禁用 / Explorer 未重启 | 不影响主窗口，重启 explorer.exe 后恢复 |

不确定是哪一种就跑 `diagnose.cmd`（双击），它会把环境、版本、带/不带 `--no-sandbox` 的自检结果写进 `diagnose.txt`。
自检命令：`runtime\electron\electron.exe . --self-test --no-sandbox`，成功时打印 `SELF-TEST OK` 并以 0 退出。

## 操作

| 操作 | 反应 |
| --- | --- |
| 按住左键拖动 | 移动窗口，窗口跟随鼠标 |
| 单击 | 摸摸头 pat（没有 pat 时回落挥手 wave） |
| 双击 | 跳跃 |
| 右键 | 菜单（换动作 / 缩放 / 置顶 / 退出） |
| 托盘图标 | 同上 |

空闲 22–40 秒会随机播一个动作。

## 结构

```
assets/
  pet.json          # 行/帧/每帧时长/是否自动播放
  spritesheet.webp  # 192×208 一格，16 列
  tray.png
src/
  main.js           # 透明无边框窗口、置顶、托盘、拖动、缩放
  preload.js        # window.petApp 白名单桥
  renderer/
    index.html
    styles.css
    renderer.js     # 按 manifest 播帧、自动动作、拖拽/点击状态机
```

当前动作（12 个，每个 16 帧，帧间隔约 55–150 ms）：
待机 idle、挥手 wave、奔跑 run、摸摸头 pat、跳跃 jump、大笑 laugh、生气 angry、害羞 shy、难过 sad、无聊 bored、睡觉 sleep、思考 think。

> v1.1 起每行 16 帧、`columns: 16`（旧版是 10 帧/10 列）。
> 「大笑」是模型直接生成时嘴巴张太大，现在用 `tools/fix_mouth.py` 在成品帧上
> 把口腔填成吻部白色并补一条闭嘴微笑弧线，观感才和原形象一致。
> `surprised` / `cry` / `drag` 三个动作因为模型会转头、拉出长吻或身体倾斜，
> 这一版没有放进去，等换参考图后再补。

> 还缺哪些动作、每个动作的提示词、下个版本补齐要跑的命令，都记在
> [`下版本动作清单.md`](下版本动作清单.md) 里。

## 重新生成素材

```bat
rem 1. 照片 → 绿幕定妆图（qwen-image）
python ..\..\tools\gen_ref.py <照片> <输出.png>

rem 2. 定妆图 → 动作短片（万相 wan2.2-i2v-flash，每次调用都计费）
python ..\..\tools\gen_flash.py yunduo idle,wave,run,pat,jump,laugh,angry,shy,sad,bored,sleep,think

rem 3. 抽帧（headless Chrome，无需 ffmpeg），每个动作 16 帧
node ..\..\tools\extract_frames.mjs tmp\vid\yunduo\laugh.mp4 tmp\frames\yunduo\laugh 16 0.2 4.8

rem 4. 抠像 + 归一化 + 拼图
python ..\..\tools\build_sprites.py yunduo tmp\frames\yunduo assets --cols 16 --sat 1.14 --ref idle ^
       --actions idle,wave,run,pat,jump,laugh,angry,shy,sad,bored,sleep,think

rem 5. 生成应用清单与托盘图标（必须在 build 之后跑）
python ..\..\tools\make_manifest.py yunduo assets --name 云朵 --display-name 云朵 --cols 16 ^
       --order idle,wave,run,pat,jump,laugh,angry,shy,sad,bored,sleep,think

rem 6. 修大张嘴（只需对 laugh 跑），顺手重拼精灵图
python ..\..\tools\fix_mouth.py assets laugh --repack
```

素材管线脚本位于 `D:\dsh\桌宠\tools`，`.env` 里的万相密钥只放在本机，不要提交。

## v1.2 更新（13 个动作）

动作：idle / wave / run / pat / jump / laugh / angry / surprised / cry / shy / sad / bored / sleep / think。
每个动作 16 帧、单帧 55~150 ms，精灵图 `assets/spritesheet.webp` 为 3072x2704（16 列 x 13 行，格 192x208）。

**角色设定（重要）**：云朵的嘴就是"粉色脸颊 / 白色吻部"的那条交界线，白色吻部里**没有**单独的嘴。
所以任何"张嘴"表情都必须是这条交界线本身向下凹成小口，而不是在白吻区另画一个嘴 ——
surprised 用「线本身卷成小弧」的版本；laugh 例外——它来自 wan3.0-video-prime，模型把嘴画在吻部正确位置、张开幅度也像角色的笑，比 wan2.2 的张嘴自然得多，所以保留张嘴帧。判断标准：嘴必须落在粉白交界线上（可以张开），不能跑到粉色脸颊上。

重新生成素材的顺序（`build_sprites.py` 会覆盖 `pet.json`，必须再跑 `make_manifest.py`）：

```bash
cd "D:/dsh/桌宠"
python tools/gen_flash.py yunduo wave            # 需要某个动作时单独重出
node tools/extract_frames.mjs D:/dsh/tmp/vid/yunduo/wave.mp4 D:/dsh/tmp/frames2/wave 16
python tools/build_sprites.py yunduo D:/dsh/tmp/frames2 pets/yunduo/assets --cols 16 --sat 1.14 --ref idle \
       --actions idle,wave,run,pat,jump,laugh,angry,surprised,cry,shy,sad,bored,sleep,think
python tools/make_manifest.py yunduo pets/yunduo/assets --dur-scale 1.6 --name 云朵 --display-name 云朵 --cols 16 \
       --order idle,wave,run,pat,jump,laugh,angry,surprised,cry,shy,sad,bored,sleep,think
node tools/verify_pet.mjs pets/yunduo D:/dsh/桌宠/tmp/verify 1,2
node tools/selfcheck.js pets/yunduo
python tools/package_win.py
```

## 播放速度

`assets/pet.json` 里每个动作的 `durations` 决定逐帧停留时长，当前用 `--dur-scale 1.6` 生成，整段循环比 1.0 时长 60%（idle 1.94s、run 1.21s、sleep 3.62s），肉眼看更从容。
想再慢：`python tools/make_manifest.py yunduo pets/yunduo/assets --dur-scale 2.0 ...` 后重启宠物即可，不用重新生成精灵图；`transientMs` 会同步放大，避免一次性动作被提前打断。
