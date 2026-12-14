# 使用指南：安装、配置与日常使用

## 1. 环境要求

| 项目 | 要求 |
| --- | --- |
| Node.js | >= 18（仅开发/源码运行需要；打包后的 app 不需要） |
| npm | 随 Node 提供 |
| 系统 | Windows 10/11 x64、macOS 11+（arm64 / x64）、Linux（实验性） |
| 网络 | 首次 `npm install` 需要下载 Electron；天气播报需要访问 `api.open-meteo.com`；**工作台相关功能全部走本机 HTTP，可离线运行** |

Electron 版本由 `package.json` 的 `devDependencies.electron` 固定为 `^44.0.0`，`package-lock.json` 锁定具体版本。国内网络如安装缓慢，使用镜像：

```bash
# Windows (PowerShell)
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install

# macOS / Linux
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

## 2. 安装与启动

```bash
git clone https://github.com/zhili007/babata-desktop-pet.git
cd babata-desktop-pet
npm install
npm run check     # 可选：结构自检，输出 PASS / FAIL 汇总
npm start
```

`npm start` 调用 `scripts/start.js`，它会清掉 `ELECTRON_RUN_AS_NODE`（否则 Electron 以 Node 模式启动导致 `app undefined`），并按平台解析可执行文件：

| 平台 | Electron 可执行文件 |
| --- | --- |
| Windows | `node_modules/electron/dist/electron.exe` |
| macOS | `node_modules/electron/dist/Electron.app/Contents/MacOS/Electron` |
| Linux | `node_modules/electron/dist/electron` |

启动后桌宠默认出现在**主屏右下角**，托盘出现橙色圆点/模板图标。首次启动会在工程内创建 `runtime/`（开发态）或系统 `userData`（打包态）保存状态。

### 打包安装（免 Node 环境）

```bash
npm run dist:win      # release/ 下生成 nsis 安装包与 portable exe
npm run dist:mac      # release/ 下生成 dmg 与 zip（arm64 + x64）
```

macOS 未签名包首次打开若被拦截：打开「系统设置 → 隐私与安全性 → 仍要打开」，或执行 `xattr -cr /Applications/BabataPet.app`。macOS 打包配置启用了 `LSUIElement`，应用不显示 Dock 图标，仅驻留菜单栏，与 Windows 的 `skipTaskbar` 行为一致。

## 3. 配置

### 3.1 工作台连接（可配置，只读）

默认地址 `http://127.0.0.1:8900`。三种修改方式，优先级从高到低：

1. **环境变量**（不落盘，适合临时切换 / CI）：
   ```bash
   BABATA_WORKBENCH_URL=http://192.168.1.10:8900
   BABATA_WORKBENCH_TOKEN=your-token      # 会作为 Authorization: Bearer 发送
   ```
2. **面板「连接」按钮**（推荐）：点击待办面板右上角「连接」→ 输入地址 → 「保存」/「测试」。写入 `runtime/workbench.json`。
3. **手工编辑** `runtime/workbench.json`（模板见 `config/workbench.example.json`）：
   ```json
   {
     "enabled": true,
     "apiBase": "http://127.0.0.1:8900",
     "timeoutMs": 6000,
     "endpoints": {
       "todos": "/api/todos",
       "alu": "/api/alu",
       "morningReport": "/api/morning-report",
       "industryReport": "/api/industry-report"
     },
     "headers": {}
   }
   ```

`enabled:false` 可完全停用工作台（只保留本地待办）；`headers` 用于需要鉴权的工作台。**所有请求都是 GET**，代码里没有任何写工作台的接口。

### 3.2 播报与调度（`src/assistant-config.json`）

| 字段 | 默认 | 含义 |
| --- | --- | --- |
| `city` / `latitude` / `longitude` / `timezone` | 深圳 / 22.5431 / 114.0579 / Asia/Shanghai | 天气与播报城市 |
| `dailyReportTime` | `08:30` | 天气 + 公历/农历节日/节气播报 |
| `summaryTime` | `09:00` | 晨报 + 行业报摘要 |
| `aluWindowStart` / `aluWindowEnd` | `11:45` / `12:10` | 铝价窗口，仅当日抓取完成后推送含票价 |
| `aluAlertThreshold` | `300` | 单日涨跌超阈值时追加异动提醒 |
| `todoRotateMs` | `15000` | 待办气泡轮播间隔 |
| `todoRefreshMs` | `60000` | 待办刷新间隔 |
| `schedulerTickMs` | `30000` | 调度器 tick |
| `focusIntervalMin` | `50` | 久坐提醒间隔（分钟） |
| `quietHours` | `[["12:00","13:30"],["22:00","08:00"]]` | 静默时段，跨午夜区间自动处理 |
| `requestTimeoutMs` | `6000` | HTTP 超时（同时作为工作台连接默认超时） |

**不想改被 git 跟踪的文件**：复制 `config/assistant.example.json` 为 `config/assistant.json`（已在 `.gitignore` 中），按同名键覆盖；打包态可用 `BABATA_CONFIG=/path/to/assistant.json` 指定外部文件。

### 3.3 浏览器完成态（待办同步的关键）

工作台前端把已勾选的待办 id 存在浏览器 `localStorage['wb_office3_wt_done']`（origin 为工作台地址）。`src/wt-done.js` 只读解析 Chrome/Edge 的 `Local Storage/leveldb`（`.ldb` SSTable + `.log` WAL，自带 snappy/varint 解析，零原生依赖），桌宠据此过滤全量待办，与工作台「微信待办」逐条一致。

自动探测目录：

| 平台 | 浏览器 User Data |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Microsoft\Edge\User Data`、`...\Google\Chrome\User Data`、`...\Tencent\QQBrowser\User Data` |
| macOS | `~/Library/Application Support/Microsoft Edge/User Data`、`.../Google/Chrome/User Data`、`.../Google/Chrome Canary/User Data`、`.../com.tencent.QQBrowser/User Data` |
| Linux | `~/.config/microsoft-edge`、`~/.config/google-chrome`、`~/.config/chromium` |

自定义目录：设置 `BABATA_BROWSER_USER_DATA`，多个路径用系统分隔符分开（Windows `;`，macOS/Linux `:`）。解析结果缓存在 `runtime/wt-done-cache.json`，浏览器锁文件时沿用上次成功结果。

> macOS 提示：较新的 macOS 读取 Chrome/Edge 的 Application Support 目录可能需要给运行桌宠的 App/终端授予「完全磁盘访问权限」（系统设置 → 隐私与安全性 → 完全磁盘访问权限）。未授权时桌宠仍能运行，只是无法同步工作台完成态。

## 4. 开机自启

| 平台 | 方式 | 操作 |
| --- | --- | --- |
| Windows | 登录触发计划任务 `BabataPetAssistant` | 托盘菜单勾选「开机自启（计划任务）」；或执行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-autostart.ps1 -ProjectDir "<项目绝对路径>"` |
| macOS / Linux | Electron `LoginItem` | 托盘菜单勾选「开机自启（登录项）」 |

Windows 计划任务直接指向 `node_modules/electron/dist/electron.exe` 并以项目目录为参数，不依赖终端前台进程；取消勾选会注销该任务。

## 5. 日常使用

### 5.1 形象交互
- **单击形象**：打开/收起待办面板（原有语义不变）。
- **拖动形象**：移动到任意位置，带倾斜/逐帧拖动态与落地惯性；位置自动持久化。
- **右键形象**：快捷菜单（隐藏/显示、睡觉/唤醒、抽今日运势、移动位置、重启桌宠、切换形象、退出）。
- **悬停**：光标变手型；移出恢复默认；拖动中为 `grabbing`。命中区贴合形象 Alpha 轮廓。
- **点击/连击/摇晃/滚轮/环视**：触发粒子、音效与吐槽文案。

### 5.2 待办面板（Todo 管理）
打开面板后的操作：

| 操作 | 步骤 |
| --- | --- |
| 查看分组 | 逾期 / 今日到期 / 未来 / 无截止日，逾期条目红色高亮，顶部统计行显示总数、更新时间、完成数与工作台连接状态 |
| 标记完成 | 点条目右侧「完成」；写入 `runtime/todos.json`，该条从待办栏消失，轮播与红点同步更新 |
| 恢复 | 勾选「显示已完成」→ 点「恢复」 |
| 新增本地待办 | 填标题、选截止日、填分类（可空，默认「本地」）→ 「添加」或回车 |
| 删除 | 仅本地新增的待办有「删除」；工作台来源的条目以隐藏标记处理，不写工作台 |
| 清理本地完成 | 「清理本地完成」按钮清除本地新增条目的完成标记 |
| 刷新 | 「刷新」重新拉取工作台数据并合并本地状态 |
| 连接设置 | 「连接」展开地址栏，「保存」立即生效，「测试」返回连接状态与读到的原始待办条数 |

桌面气泡每 15s 轮播一条待办（优先「需我处理」与逾期），点击形象展开的就是同一份数据的完整视图。

### 5.3 托盘菜单常用项
显示/隐藏、窗口置顶、鼠标穿透（空白处）、安静模式、开机自启、静默时段/免打扰、移动位置（五档）、重启桌宠、打开待办清单、工作台连接（含测试连接与当前地址）、抽今日运势、立即刷新、重播今日播报、今日简报、音效、解压玩法（粒子开关、提醒末尾吐槽、姿态自动轮换与间隔、音量）、切换助手形象、尺寸（140/180/220 及 ±20 微调）、退出。

### 5.4 关闭与退出
待办面板的「关闭」只隐藏面板；关闭桌宠窗口也不会退出进程（常驻托盘）。要完全退出请用托盘或右键菜单的「退出」。

## 6. 数据与状态文件

| 文件（运行时生成） | 内容 |
| --- | --- |
| `runtime/pet-state.json` | 窗口 x/y、边长、sizePt、settings、onboarded |
| `runtime/fun-config.json` | 音效/音量/玩法/姿态轮换配置 |
| `runtime/assistant-state.json` | 每日播报去重标记、上次同步时间与计数、手动免打扰 |
| `runtime/todos.json` | 本地待办、完成/恢复/删除标记 |
| `runtime/workbench.json` | 工作台连接配置 |
| `runtime/wt-done-cache.json` | 浏览器完成态缓存 |
| `runtime/.gate.log`、`runtime/g4-evidence.png` | 启动门禁日志与窗口取证截图 |

这些文件都被 `.gitignore` 忽略；删除它们即可恢复出厂设置（桌宠会重建）。**源码、素材、文档都不在运行时写入范围内**。
