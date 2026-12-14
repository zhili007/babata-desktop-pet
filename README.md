# 巴巴塔桌面宠物助手 · Babata Desktop Pet

一个**跨平台、零框架、只读接入**的 Electron 桌面宠物：把工作台的待办、铝价、天气与节日播报，变成桌角一只会吐槽、会环视、会换姿态的小伙伴。

- **仓库**：<https://github.com/zhili007/babata-desktop-pet>
- **许可证**：MIT（第三方字体与素材见 [NOTICE.md](NOTICE.md)）
- **支持平台**：Windows 10/11（x64）、macOS（Apple Silicon / Intel）、Linux（实验性）
- **运行形态**：透明置顶、不抢焦点、托盘常驻；`focusable:false`，绝不打断打字办公

---

## 项目背景

日常工作中，待办和行业数据散落在本地工作台（HTTP 服务）里：待办要主动打开页面看、11:45 的南海灵通铝价要记得去查、天气和节气更是没人提醒。这个项目的想法很简单——**让信息自己走到眼前**：用一只桌面宠物承载「轮播提醒 + 一键展开清单 + 轻量解压互动」，同时保持严格的数据边界（只读工作台，不写任何业务源文件）。

形象取自原创的「巴巴塔」（蓝紫星空机甲、青蓝双角与黑色机械翼的智能生命助理，毒舌机灵但靠谱）与「灵霜」（白毛蓝纹、冰蓝大眼的灵猫助手），支持随时切换。

## 功能亮点

### 1. 会动的桌宠，不只是贴图
| 能力 | 实现 |
| --- | --- |
| 双形象切换 | 巴巴塔 `512×512`、灵霜 `192×208`；各自独立的帧、台词、环视帧与吐槽库 |
| 11 组状态帧 | `idle / walk / drag / drop / sleep / greet / interact / proud / hip / think / cool`；硬切逐帧，静止态为静态不闪动 |
| 16 方向环视 | 主进程每 220ms 采样光标位置，按 22.5° 一档下发方向帧 |
| 姿态自动轮换 | 随机 12–28s 在 4 个新增姿态间切换，可在托盘调快/慢或关闭 |
| 贴轮廓命中 | 渲染端 Alpha 掩码判定命中区；轮廓外 `setIgnoreMouseEvents(true,{forward:true})` 鼠标穿透 |
| 拖动飞行 | 拖动有倾斜/逐帧姿态，松手带惯性滑行与落地粒子；所有 `setBounds` 走完整 Rectangle，杜绝高分屏尺寸漂移 |
| 气泡提示 | 透明无底、彩色渐变、花体手写（Ma Shan Zheng），上移排布不挡头部 |

### 2. 解压玩法与反馈
11 种 Canvas 粒子预设（摸鱼连击、摇晃、落地、戳头/身/翼、抽签彩带、惊吓汗滴、瞌睡 ZZZ、铝价金币、天气星光、走路拖尾），Web Audio 程序化音效（双形象音色、音量三档、默认 0.35），以及按形象分组的 **160 条幽默吐槽文案**与 283 条状态台词。静默时段自动静音。

### 3. 工作助手（只读接入 + 本地 Todo 管理）
- **可配置工作台连接**：地址、超时、端点、可选请求头写在 `runtime/workbench.json`，也支持面板「连接」按钮与环境变量 `BABATA_WORKBENCH_URL`；只发 GET。
- **待办同步**：`GET /api/todos` 取全量，再用工作台前端 `localStorage['wb_office3_wt_done']` 的完成态过滤，与工作台「微信待办」逐条一致，已处理的过时待办不再出现。
- **Todo 管理**：面板里可新增本地待办、标记完成、恢复、删除；勾选「显示已完成」查看历史。所有写入只在 `runtime/todos.json`。
- **到期分组与轮播**：逾期 / 今日到期 / 未来 / 无截止日；每 15s 轮播一条（优先「需我处理」），每 60s 刷新，逾期红点。
- **定时播报**：08:30 天气 + 公历/农历节日/节气（Open-Meteo + lunar-javascript），09:00 今日简报，11:45–12:10 铝价提取完成后推送**含票价**及异动提醒，每 50 分钟久坐提醒。
- **免打扰**：12:00–13:30、22:00–08:00 静默时段，另有托盘手动开关。

### 4. 稳定性与自愈
- 渲染端 5s 心跳、主进程 25s 超时自动重载；`render-process-gone` 兜底，托盘也有「重启桌宠（修复拖不动）」。
- 单实例锁、窗口位置/尺寸/设置持久化、显示器断开后位置回退、光标 `pointer / default / grabbing` 正确显示。
- 开机自启：Windows 登录触发计划任务 `BabataPetAssistant`，macOS `LoginItem`。

## 形态展示

以下图片均为桌面实机运行截图（透明置顶窗口叠加在壁纸上），展示两位助手在待机、移动、互动等状态下的外观。红点角标为逾期待办数量，文字气泡为透明花体提示。

### 灵霜 · 冰蓝灵猫

| 形态 | 展示 |
| --- | --- |
| **待机 + 提醒气泡**：静立于桌面，头顶透明花体气泡轮播待办提醒，右下角红点为逾期待办数。 | ![灵霜待机与提醒气泡](docs/images/01-lingshuang-idle-bubble.jpg) |
| **待机特写 / 环视**：白毛蓝纹、冰蓝大眼，鼠标靠近时会触发 16 方向环视。 | ![灵霜待机特写](docs/images/02-lingshuang-idle-closeup.jpg) |

### 巴巴塔 · 星空机甲助理

| 形态 | 展示 |
| --- | --- |
| **趴卧 / 滑翔**：双翼展开斜倚休憩，对应 `sleep` / `drag` 姿态。 | ![巴巴塔趴卧滑翔](docs/images/03-babata-rest-glide.jpg) |
| **叉腰 + 毒舌吐槽**：`hip` 姿态，气泡为「毒舌机灵」风格台词。 | ![巴巴塔叉腰吐槽](docs/images/04-babata-hip-quip.jpg) |
| **展翼飞行**：拖动时沿侧边飞行，松手惯性滑行，双翼张开。 | ![巴巴塔展翼飞行](docs/images/05-babata-fly.jpg) |
| **傲娇抱胸 + 气泡**：`proud` 姿态，抱胸盘腿并配幽默文案。 | ![巴巴塔傲娇抱胸](docs/images/06-babata-proud-quip.jpg) |

### 内置状态帧总览

项目自带的原始透明帧（位于 `assets/characters/<id>/pet/<state>/`）覆盖全部状态，这些就是桌宠实际播放的素材，可直接作为定制参考或替换对象。

**巴巴塔 · 11 组状态帧**（`idle / walk / drag / drop / sleep / greet / interact / proud / hip / think / cool`）：

![巴巴塔状态帧总览](docs/images/07-babata-states-overview.png)

**灵霜 · 7 组状态帧**（`idle / walk / drag / drop / sleep / greet / interact`）：

![灵霜状态帧总览](docs/images/08-lingshuang-states-overview.png)

> 每个状态为多帧序列（巴巴塔每状态 2 帧、灵霜每状态 4–8 帧），运行时硬切播放；`idle` 为静态帧不闪动，`proud/hip/think/cool` 为自动轮换姿态。

### 按图片定制桌宠外观

> **桌宠支持根据图片进行定制。** 你可以参考上面的形态图片，上传或替换自己的图片，定制属于自己的桌宠外观——形象、姿态、台词与气泡文案均可替换。

- **替换已有形象**：把新图片按状态放进 `assets/characters/<id>/pet/<state>/`（每状态 `frame_*.png`，从 `frame_001.png` 起顺序编号），保留 `character.json` 的 `canvas` 尺寸与透明背景。
- **新增自己的形象**：完全照搬 [新增形象包](docs/ARCHITECTURE.md#6-新增一个形象包) 的目录结构，建一个 `assets/characters/<your-id>/`，重启后在托盘「切换助手形象」即可选用。
- **换台词 / 吐槽**：每个状态的台词在 `assets/characters/<id>/bubbles/<state>.txt`，随机吐槽在 `assets/quips/<id>/*.txt`（一行一条）。
- **校验**：改完运行 `npm run check`，会通过 G1 门禁检查各状态帧是否齐全、尺寸是否一致；再 `npm start` 即可看到定制效果。
- **素材建议**：PNG 透明背景，主体居中、四周留白，避免边缘被裁；形象尺寸与 `character.json` 的 `canvas.width/height` 一致可获得最佳命中精度（贴轮廓交互依赖 Alpha 掩码）。

## 快速开始

```bash
git clone https://github.com/zhili007/babata-desktop-pet.git
cd babata-desktop-pet
npm install          # 国内网络可加 ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
npm run check        # 可选：结构自检（素材帧、语法、模块行为）
npm start
```

桌宠默认出现在主屏右下角；**点击形象**打开待办面板，**右键**或托盘图标打开菜单。工作台没开也能正常玩桌宠，只是待办面板显示「工作台未连接」。

> 完整步骤见 [使用指南](docs/INSTALL-USE.md)，问题排查见 [FAQ](docs/FAQ.md)，架构与数据边界见 [架构说明](docs/ARCHITECTURE.md)。

## 项目结构

```
babata-desktop-pet/
├── src/
│   ├── main.js              主进程：窗口/托盘/菜单/持久化/心跳自愈
│   ├── preload.js           contextBridge 最小暴露面
│   ├── platform.js          跨平台差异（DPI、层级、自启、托盘图标、运行目录）
│   ├── assistant.js         只读数据接入 + 定时调度 + 请求路由
│   ├── workbench.js         可配置工作台连接（仅 GET）
│   ├── todos.js             本地待办叠加层（唯一写入点）
│   ├── wt-done.js           只读解析浏览器 LevelDB 完成态，零原生依赖
│   ├── characters.js        形象包注册表
│   ├── assistant-config.json 调度与城市默认配置
│   └── renderer/            帧动画引擎、气泡、粒子、音效、待办面板
├── assets/
│   ├── characters/<id>/{character.json,pet/<state>/frame_*.png,look,bubbles}
│   ├── quips/<id>/*.txt     吐槽库
│   ├── fallback/pet.svg     素材缺失时的矢量兜底
│   └── tray/                托盘图标（macOS 用 template 图）
├── config/*.example.json    可复制为本地配置的模板
├── scripts/                 start / install-autostart.ps1 / check.js
├── docs/
│   ├── images/              形态展示截图（README 图库引用）
│   ├── INSTALL-USE.md       使用指南
│   ├── FAQ.md               常见问题与故障排查
│   └── ARCHITECTURE.md      架构与数据边界
├── electron-builder.config.js
├── LICENSE · NOTICE.md · CHANGELOG.md · CONTRIBUTING.md
└── README.md
```

`runtime/`（运行时状态、缓存、截图）与 `node_modules/`、`release/` 均被 `.gitignore` 忽略，不会被提交。

## 数据边界（重要）

| 方向 | 行为 |
| --- | --- |
| 工作台 / 财务系统 | **只读 GET**：`/api/todos`、`/api/alu`、`/api/morning-report`、`/api/industry-report` |
| 浏览器完成态 | **只读**解析 Chrome/Edge 的 `Local Storage/leveldb`，复制结果到 `runtime/wt-done-cache.json` |
| 天气 / 农历 | Open-Meteo HTTPS GET；农历由 `lunar-javascript` 本地计算 |
| 本地写入 | 仅限 `runtime/` 下 `pet-state.json`、`fun-config.json`、`assistant-state.json`、`todos.json`、`workbench.json` |

项目**不提供也不启用**任何写工作台或财务系统源文件的通道。

## 配置速览

| 配置文件 | 位置 | 作用 |
| --- | --- | --- |
| `src/assistant-config.json` | 代码内默认 | 城市/经纬度、播报时间、轮播与刷新间隔、静默时段、超时 |
| `runtime/workbench.json` | 运行时生成 | 工作台地址、端点、超时、可选请求头；模板 `config/workbench.example.json` |
| `runtime/fun-config.json` | 运行时生成 | 音效、音量、解压玩法、姿态自动轮换间隔 |
| `runtime/todos.json` | 运行时生成 | 本地待办、完成/恢复/删除标记 |
| `runtime/pet-state.json` | 运行时生成 | 窗口位置、尺寸、设置 |

环境变量：`BABATA_WORKBENCH_URL`、`BABATA_WORKBENCH_TOKEN`、`BABATA_BROWSER_USER_DATA`（用 `path.delimiter` 分隔多个浏览器 User Data 目录）。

## 打包

```bash
npm run dist:win   # Windows: nsis + portable
npm run dist:mac   # macOS: dmg + zip (arm64 + x64)
```

产物在 `release/`。macOS 配置了 `LSUIElement`（不显示 Dock 图标）与 template 托盘图标；未签名包首次打开需在「系统设置 → 隐私与安全性」中允许。

## 参与贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)。欢迎新增形象包、吐槽文案、粒子预设与平台适配；提交前请跑 `npm run check`。
