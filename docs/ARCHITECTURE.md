# 架构说明与数据边界

## 1. 进程模型

```
┌──────────────────────────── 主进程 (src/main.js) ────────────────────────────┐
│ 窗口 / 托盘 / 菜单 / 持久化 / 光标环视采样 / 心跳 watchdog                    │
│   ├── platform.js       平台差异（唯一允许 process.platform 判断的文件）      │
│   ├── assistant.js      数据接入 + 定时调度 + 请求路由                        │
│   │     ├── workbench.js   可配置工作台连接（只发 GET）                       │
│   │     ├── wt-done.js     只读解析浏览器 LevelDB 完成态                      │
│   │     └── todos.js       本地待办叠加层（唯一写入点）                       │
│   └── characters.js     形象包注册表                                          │
└──────────────────────────── IPC / preload.js ────────────────────────────────┘
        │ 单向下发 assistant:event / panel-data / badge / look:direction / fun:*
        │ invoke assistant:request(channel, payload) / fun:get / character:*
        ▼
┌────────────── 渲染进程 A：宠物窗口 (src/renderer/index.html) ───────────────┐
│ renderer.js（帧动画状态机、拖拽、气泡、命中掩码）                           │
│ assistant-ui.js（事件→气泡/状态/红点） · fx.js（Canvas 粒子） · sfx.js（音效）│
└──────────────────────────────────────────────────────────────────────────────┘
┌────────────── 渲染进程 B：待办面板 (src/renderer/panel.html) ───────────────┐
│ panel.js（分组渲染、Todo 完成/恢复/新增/删除、工作台连接配置）               │
└──────────────────────────────────────────────────────────────────────────────┘
```

`contextIsolation:true` + `nodeIntegration:false`，渲染层只能通过 `preload.js` 暴露的 `window.petAPI` 访问主进程。宠物窗口 `focusable:false`、`transparent:true`、`hasShadow:false`、`skipTaskbar:true`、`alwaysOnTop:true`；面板窗口 `focusable:true`，用 `showInactive()` 显示以免抢焦点。

## 2. 模块职责

| 文件 | 职责 |
| --- | --- |
| `src/main.js` | 创建窗口与托盘、构建菜单、持久化 `pet-state.json` / `fun-config.json`、注册 IPC、每 220ms 采样光标做 16 方向环视、25s 心跳超时重载、G1/G3/G4 门禁日志 |
| `src/platform.js` | `alwaysOnTopLevel()`、`windowSize()`（Windows 按 scaleFactor 换算，mac/Linux 直接用 DIP）、`trayImage()`（macOS template 图）、`userDataPath()`（开发态 `runtime/`，打包态系统 userData）、`autoStartLabel()`、`electronBinary()`、`getAutoStart()/setAutoStart()` |
| `src/assistant.js` | 待办合并/分组/轮播、11:45 铝价、天气与节日、晨报与行业报、久坐提醒、静默时段；`request(channel)` 路由所有面板/托盘请求 |
| `src/workbench.js` | 连接配置（默认值 + `runtime/workbench.json` + 环境变量）、`getJson()`（**仅 GET**，协议白名单、超时、4MB 上限）、`fetchTodos/fetchAlu/fetchReport/test` |
| `src/todos.js` | `todos.json` 的本地待办、完成/恢复/删除标记；`list(remoteItems, doneMap)` 输出未完成列表、已完成列表与统计 |
| `src/wt-done.js` | 定位各平台浏览器 `Local Storage/leveldb`，解析 `.ldb`（footer→index block→data block→前缀共享 entries）与 `.log`（WAL→WriteBatch→PUT/DELETE），内置 snappy 解压与 varint；结果缓存到 `runtime/wt-done-cache.json` |
| `src/characters.js` | 扫描 `assets/characters/*/character.json`，当前形象写 `runtime/character.json` |
| `src/preload.js` | `contextBridge` 暴露最小 API |
| `src/renderer/renderer.js` | 帧加载与 G1 校验、状态机、硬切逐帧、拖拽与惯性、Alpha 掩码命中、气泡、姿态自动轮换、心跳发送 |
| `src/renderer/fx.js` / `sfx.js` | 11 种粒子预设 / Web Audio 程序化音效（双形象音色） |
| `src/renderer/panel.js` | 待办分组渲染、Todo 操作、连接配置与测试 |

## 3. 关键数据流

**待办同步（每 60s 及托盘/面板触发）**
```
workbench.fetchTodos()  --GET /api/todos-->  { items: 全量, updated }
wtDone.readDoneMap()    --只读 LevelDB---->  { [id]: true }  工作台前端完成态
todos.list(items, doneMap)
   ├─ 合并远程 + 本地新增，按 id 去重
   ├─ 剔除 removed 标记
   └─ doneMap[id] || todos.json.done[id]  → 已完成列表
        ↓
todos（未完成）→ groupTodos() → 逾期/今日/未来/无截止日
   ├─ emit badge（逾期数 → 红点）
   ├─ emit panel-data（面板与轮播共用一份数据）
   └─ rotateTodo() 每 15s 发 bubble
```

**请求路由**：面板/托盘统一走 `ipcMain.handle("assistant:request", ...)` → `assistant.request(channel, payload)`。支持的 channel：

| 类别 | channel |
| --- | --- |
| 查询 | `todos`、`status`、`alu`、`workbench:get` |
| 动作 | `refresh`、`daily`、`summary`、`quiet`、`workbench:set`、`workbench:test` |
| Todo 管理 | `todo:add`、`todo:done`、`todo:undo`、`todo:remove`、`todo:clear-done` |

每个 Todo 动作都会 `refreshTodos()` 并广播 `panel-data` 与 `badge`，保证桌宠轮播、红点与面板立即一致。

**平台自启**：Windows `scripts/install-autostart.ps1` 注册登录触发计划任务；macOS/Linux `app.setLoginItemSettings({openAtLogin})`。

## 4. 数据边界（硬约束）

| 目标 | 允许的操作 |
| --- | --- |
| 工作台 HTTP 服务 | 仅 `GET`：todos / alu / morning-report / industry-report |
| 天气 | `GET https://api.open-meteo.com/v1/forecast` |
| 浏览器 LevelDB | 只读 `readFileSync`，结果复制到本项目 `runtime/wt-done-cache.json` |
| 财务 / 订单 / 报销等源文件 | **不读取、不写入**（本项目无相关代码路径） |
| 本地写入 | 仅 `runtime/` 下的 8 个状态文件，见使用指南第 6 节 |

`workbench.getJson()` 是唯一 HTTP 出口，显式拒绝非 `http(s)` 协议、设置超时与响应体上限；`workbench.setConfig()` 用字段白名单，避免把任意对象写进配置。

## 5. 关键设计决策与原因

| 决策 | 原因 |
| --- | --- |
| 所有 `setBounds` 走 `fixedBounds()` 带完整 Rectangle | Windows 高分屏下只传 x/y 会因 DIP↔物理像素换算累加误差，玩耍中宠物越变越大 |
| 硬切逐帧、idle `static:true` | 避免淡入淡出造成的闪动感，静止时完全静态 |
| `setIgnoreMouseEvents(true,{forward:true})` + `cursor:set` | 轮廓外穿透、轮廓内可点并正确绘制手型光标（否则光标消失/拖不动） |
| 5s 心跳 + 25s watchdog 重载 | 长时间运行后渲染层可能输入通道停摆，表现为「看得见但拖不动」 |
| 完成态从浏览器 LevelDB 读，而非后端 | 工作台后端明确不维护完成态，前端用 `wb_office3_wt_done` 过滤；桌宠复用同一口径才能与「微信待办」逐条一致 |
| 本地 Todo 叠加层 | 既满足待办管理，又不写上游数据 |
| 平台差异集中在 `platform.js` | macOS 的 template 托盘图、screen-saver 层级、LoginItem、userData 路径与 Windows 完全不同，主进程其余代码零 `process.platform` 判断 |

## 6. 新增一个形象包

1. 在 `assets/characters/<id>/` 下建 `character.json`：
   ```json
   {
     "id": "<id>", "displayName": "名称", "description": "说明",
     "canvas": { "width": 512, "height": 512 },
     "dragMode": "tilt",
     "look": { "mode": "frames", "frames": 16 },
     "animations": { "idle": { "fps": 4, "loop": true, "static": true, "priority": 0 } },
     "poses": []
   }
   ```
2. 为每个 `src/renderer/config.json` 的 `animations` 状态建 `pet/<state>/frame_000.png...`，尺寸必须等于 `canvas`（`npm run check` 会逐帧校验 PNG IHDR）。
3. `look/frame_000.png` … `frame_015.png`（16 方向），`bubbles/<state>.txt`（中英各一份用 `_en` 后缀），`assets/quips/<id>/*.txt`（按 `QUIP_CATS` 的分类名）。
4. 跑 `npm run check`，然后在托盘「切换助手形象」中选中。当前选择存于 `runtime/character.json`。

## 7. 门禁与自检

- **G1**：渲染端加载完帧后发 `renderer-ready`，主进程记录各状态帧数；10s 未就绪判 FAIL 并提示三处排查方向。
- **G3**：启动 2s 后校验 `visible / alwaysOnTop / notFocusable / inScreen`。
- **G4**：`win.capturePage()` 截图存 `runtime/g4-evidence.png`（跨平台，不依赖外部桌面截图权限）。
- **`npm run check`**：纯 Node 零依赖的结构自检，覆盖必备文件、帧尺寸、JS 语法、配置一致性、Todo/Workbench/wt-done 模块行为。
