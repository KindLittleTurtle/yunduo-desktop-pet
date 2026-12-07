# 皮老师 · 桌面宠物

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
| 左键拖动 | 移动窗口 |
| 单击 | 挥手 |
| 双击 | 跳跃 |
| 右键 | 菜单（换动作 / 缩放 / 置顶 / 退出） |
| 托盘图标 | 同上 |

空闲 22–40 秒会随机播一个动作。

## 结构

```
assets/
  pet.json          # 行/帧/每帧时长/是否自动播放
  spritesheet.webp  # 192×208 一格，10 列
  tray.png
src/
  main.js           # 透明无边框窗口、置顶、托盘、拖动、缩放
  preload.js        # window.petApp 白名单桥
  renderer/
    index.html
    styles.css
    renderer.js     # 按 manifest 播帧、自动动作、拖拽/点击状态机
```

当前动作：待机 idle、挥手 wave、跳跃 jump、开心 laugh、难过 sad、睡觉 sleep、思考 think。

> 还缺哪些动作、每个动作的提示词、下个版本补齐要跑的命令，都记在
> [`下版本动作清单.md`](下版本动作清单.md) 里（v1.0 只做上面 7 个）。

## 重新生成素材

```bat
rem 1. 照片 → 绿幕定妆图（qwen-image）
python ..\..\tools\gen_ref.py <照片> <输出.png>

rem 2. 定妆图 → 动作短片（万相 i2v，每次调用都计费）
python ..\..\tools\gen_flash.py yunduo idle,wave,jump,laugh,sad,sleep,think

rem 3. 抽帧（headless Chrome，无需 ffmpeg）
node ..\..\tools\extract_frames.mjs <clip.mp4> tmp\frames\yunduo\<action> 6 0.2 4.6

rem 4. 抠像 + 归一化 + 拼图
python ..\..\tools\build_sprites.py yunduo tmp\frames\yunduo assets --actions idle,wave,jump,laugh,sad,sleep,think --cols 10 --sat 1.14

rem 5. 生成应用清单与托盘图标
python ..\..\tools\make_manifest.py yunduo assets --name 皮老师
```

素材管线脚本位于 `D:\dsh\桌宠\tools`，`.env` 里的万相密钥只放在本机，不要提交。
