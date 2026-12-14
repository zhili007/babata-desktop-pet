# NOTICE — 第三方资源与授权说明

本项目源代码以 MIT 许可证发布（见 `LICENSE`）。以下资源不适用 MIT，需分别遵守其原授权：

| 资源 | 路径 | 授权 | 说明 |
| --- | --- | --- | --- |
| 马善政毛笔楷书字体 Ma Shan Zheng | `src/renderer/fonts/MaShanZheng-Regular.ttf` | SIL Open Font License 1.1 (OFL-1.1) | 来自 Google Fonts，仅用于气泡提示文字渲染。字体自身可随项目再分发，但不得单独售卖、不得用保留字体名发布修改版。原文：<https://openfontlicense.org/open-font-license-official-text/> |
| 巴巴塔 / 灵霜形象帧、环视帧、托盘图标 | `assets/characters/**`, `assets/tray/**` | 项目作者自有素材（AI 生成并加工） | 随本项目按 MIT 一同授权；形象设计本身不代表任何第三方 IP |
| 兜底形象 | `assets/fallback/pet.svg` | MIT（本项目原创矢量） | 素材缺失时的占位形象 |

依赖的 npm 包（Electron、electron-builder、lunar-javascript）各自遵循其自身许可证，不随本仓库分发源码。

**数据边界**：本项目对工作台 / 财务系统只发起只读 GET 请求，不写入任何业务源文件；本地待办与连接配置仅写在本项目自己的 `runtime/` 目录。详见 `docs/ARCHITECTURE.md`。
