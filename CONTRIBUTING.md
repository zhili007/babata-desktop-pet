# 贡献指南

欢迎贡献新形象包、吐槽文案、粒子预设、平台适配与文档改进。

## 基本流程

1. Fork 仓库并基于 `main` 建分支。
2. 安装依赖并自检：
   ```bash
   npm install
   npm run check
   npm start
   ```
3. 提交前确保 `npm run check` 全部 PASS，并实际启动一次确认桌宠可点击、可拖动、面板可打开。
4. 提交信息用简短中文或英文，例如 `feat: 新增 XX 形象包`、`fix: macOS 托盘图标反色`。
5. 发起 Pull Request，说明改动动机与验证方式；涉及 UI 的改动请附截图。

## 代码约定

- 主进程除 `src/platform.js` 外，**不要**出现 `process.platform` 判断；平台差异一律加进 `platform.js`。
- 渲染层与面板层只能通过 `src/preload.js` 暴露的 `window.petAPI` 通信，保持 `contextIsolation:true` / `nodeIntegration:false`。
- 所有窗口 `setBounds` 必须走 `fixedBounds()`，避免高分屏尺寸漂移。
- **数据边界不可突破**：对工作台只有 GET；不得新增任何写工作台、财务系统或浏览器 LevelDB 的代码。本地数据只写 `runtime/`。
- 新增形象包需满足帧尺寸与目录约定，见 [架构说明 §6](docs/ARCHITECTURE.md#6-新增一个形象包)。
- 修改配置或行为时，同步更新 `README.md`、`docs/INSTALL-USE.md`、`docs/FAQ.md`，保证文档与代码一致。
- 纯 ASCII 用于代码、配置键与 shell 命令；中文用于注释与自然语言文档。Windows 批处理/PowerShell 脚本只写纯 ASCII 逻辑。

## 目录与忽略规则

`runtime/`、`node_modules/`、`release/`、证据截图、本地私有配置（`config/assistant.json`、`config/workbench.json`）都在 `.gitignore` 中。不要把运行时状态、令牌、素材生成中间产物或诊断脚本产物提交进仓库。

## 报告问题

到 [Issues](https://github.com/zhili007/babata-desktop-pet/issues) 提交，尽量包含系统版本、Node/Electron 版本、`npm run check` 输出、`runtime/.gate.log` 末尾内容与复现步骤。提交前先过一遍 [FAQ](docs/FAQ.md)。
