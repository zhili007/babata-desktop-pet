# 更新日志

本项目的版本历史遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格。

## 1.1.0 — 开源整理版（当前）

以正在运行的 1.0.0 版本为基线整理为规范开源项目。

### 新增
- **规范开源结构**：MIT `LICENSE`、`NOTICE.md`（Ma Shan Zheng 字体 OFL-1.1 说明）、`.gitignore`、`.gitattributes`、`.editorconfig`、`CHANGELOG.md`、`CONTRIBUTING.md`、README 与 `docs/` 三份文档。
- ** macOS 支持**：`platform.js` 统一处理 template 托盘图标、`screen-saver` 置顶层级、LoginItem 自启、打包态 `userData` 路径与 `Electron.app` 可执行文件路径；`wt-done.js` 增加 macOS 浏览器 User Data 探测；`electron-builder.config.js` 补齐 `LSUIElement` 与双架构 dmg/zip；`scripts/start.js` 跨平台解析 Electron 二进制。
- **可配置工作台连接** `src/workbench.js`：地址/端点/超时/请求头可运行时配置，环境变量与面板「连接」按钮，只发 GET；托盘新增「工作台连接」子菜单与测试连接。
- **本地 Todo 管理** `src/todos.js` + 面板改造：新增本地待办、标记完成、恢复、删除、显示已完成、清理本地完成标记；统计行展示连接状态与完成来源。
- `scripts/check.js` 零依赖结构自检；`config/*.example.json` 配置模板与 `config/assistant.json` 本地覆盖、`BABATA_CONFIG` 打包态覆盖。

### 修复
- 修正 `assets/fallback` 错位文件 → `assets/fallback/pet.svg`，与 `renderer.js` 的兜底加载路径一致。
- 待办面板高度 520 → 560，容纳新增的操作区。
- G4 取证截图改写入 `userData`，避免打包态写入只读目录。

### 兼容
- 点击形象仍打开待办面板；拖动形象、右键菜单、托盘菜单、气泡样式、双形象、姿态轮换、音效与粒子玩法均保持原样。
- 工作台/财务系统只读约束不变；本地新增数据只写项目自己的 `runtime/`。

## 1.0.0 — 内部运行版（开源整理基线）

- Electron 透明置顶桌宠、双形象（巴巴塔 / 灵霜）、11 组状态帧、16 方向环视、贴轮廓命中与拖动飞行。
- 工作台待办轮播与展开面板、完成态同步（LevelDB 只读解析）、逾期红点。
- 11:45 含票铝价推送、08:30 天气/节日播报、09:00 今日简报、久坐提醒、静默时段。
- 解压玩法：11 种粒子预设、程序化音效、160 条吐槽文案、4 个新增姿态与随机间隔自动轮换。
- Windows 计划任务自启、尺寸/位置菜单、心跳 watchdog 与重启桌宠自愈。
