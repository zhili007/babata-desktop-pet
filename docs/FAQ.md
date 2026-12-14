# 常见问题与故障排查（FAQ）

排查前建议先做两件事：

```bash
npm run check          # 结构自检：素材帧 / JS 语法 / 配置 / 模块行为
cat runtime/.gate.log  # 启动门禁日志（G1 帧校验、G3 窗口校验、G4 截图、watchdog 记录）
```

`runtime/.gate.log` 里应能看到 `[gate] G3 PASS ...`、`[gate] G1 PASS frames={...}`、`[gate] G4 capture saved ...`。任何 `FAIL` 都指向明确原因。

---

## 一、安装与启动

**Q：Windows 下 `npm start` 报 `app undefined` / 什么窗口都没有？**
`ELECTRON_RUN_AS_NODE` 会让 Electron 以纯 Node 模式启动。`scripts/start.js` 已主动清除该变量，请始终用 `npm start`，不要直接 `electron .`。若手动启动，先 `unset ELECTRON_RUN_AS_NODE`（PowerShell：`Remove-Item Env:ELECTRON_RUN_AS_NODE`）。

**Q：`npm install` 卡在下载 Electron / 报 404？**
使用镜像后重试：
```bash
# Windows PowerShell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install
# macOS / Linux
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```
也可以删掉 `node_modules/` 与缓存重装。`npm run check` 不依赖 `node_modules`，可先确认源码与素材完整。

**Q：`[start] 未找到 Electron 可执行文件`？**
说明 `node_modules/electron/dist/` 下没有对应平台的可执行文件。执行 `npm install`；跨平台拷贝项目时**不要**把 Windows 的 `node_modules` 直接带到 macOS，需在目标平台重新安装。

**Q：macOS 提示「已损坏，无法打开」/ 应用被 Gatekeeper 拦截？**
打包配置里 `identity: null`（未签名）。执行 `xattr -cr /Applications/BabataPet.app`，或在「系统设置 → 隐私与安全性」点「仍要打开」。源码运行（`npm start`）不受影响。

**Q：macOS 上桌宠没有 Dock 图标，正常吗？**
正常。mac 打包启用 `LSUIElement`，加上窗口 `skipTaskbar`，应用只驻留菜单栏（托盘），与 Windows 行为一致。退出请用菜单栏图标的「退出」。

---

## 二、形象与交互

**Q：桌宠拖不动（能看见，鼠标却没反应）？**
这是长时间运行后渲染层输入通道停摆的典型表现。项目已内置三层自愈，按顺序试：
1. 托盘 / 右键菜单「重启桌宠（修复拖不动）」——立即重载渲染层，不丢位置与尺寸；
2. 渲染端每 5s 发心跳，主进程 25s 未收到会自动 `win.reload()`，日志出现 `[watchdog] renderer heartbeat lost, reloading`；
3. 渲染进程崩溃由 `render-process-gone` 兜底重载。

若重载后仍不动：确认托盘里「鼠标穿透（空白处）」没有异常、光标是否落在形象**轮廓内**（命中区贴轮廓，透明空白处是穿透的）；也可用「移动位置」子菜单换位置验证窗口本身是否响应。

**Q：鼠标移到形象上光标消失？**
透明窗口在 `setIgnoreMouseEvents(true, {forward:true})` 状态下不绘制 CSS 光标。渲染端 Alpha 掩码判定命中后会通过 `cursor:set` 让主进程恢复可点，并设置 `pointer / default / grabbing`。如果光标仍异常，重载渲染层（见上条）。

**Q：静止时一直在闪动？**
`src/renderer/config.json` 中 `idle.static:true`，待机只显示静态帧；帧切换是硬切（无 `opacity` 过渡）。若看到闪动，多半是素材帧本身不一致或误开了姿态轮换；可在托盘关闭「姿态自动轮换」确认。

**Q：玩耍过程中形象越来越大？**
高分屏（125%/150% 缩放）下，只传 `{x,y}` 的 `setBounds` 会在 DIP↔物理像素换算中累加误差。主进程所有移动都走 `fixedBounds()` 显式带回权威 `width/height`，并有 `resized` 事件兜底拉回。若仍变大：托盘「尺寸」选 140/180/220 或「恢复默认（180）」，日志会有 `[gate] pet size ...` 记录；重启后会读取 `runtime/pet-state.json` 的持久化边长。

**Q：提示框挡住头部 / 文字看不清？**
气泡为透明无底、彩色渐变、花体（Ma Shan Zheng），`bottom:60%` 上移、`max-height:34%` 且多行居中。长文案不居中或挡头通常是字体未加载：确认 `src/renderer/fonts/MaShanZheng-Regular.ttf` 存在（见 `npm run check` 第 1 步）。

**Q：想换形象或姿态？**
托盘「切换助手形象」（巴巴塔 / 灵霜）、「切换姿态」或「解压玩法 → 姿态自动轮换」。形象包结构见 `docs/ARCHITECTURE.md`。

---

## 三、工作台与待办

**Q：面板显示「工作台未连接」？**
只影响待办数据，桌宠动画与玩法照常。排查：
1. 工作台服务是否在监听（默认 `127.0.0.1:8900`）；
2. 面板「连接 → 测试」看返回的具体错误（超时 / HTTP 状态码 / bad JSON）；
3. 地址是否含路径前缀、是否用了 https、是否需要鉴权（`runtime/workbench.json` 的 `headers` 或 `BABATA_WORKBENCH_TOKEN`）；
4. 端点是否被改过（`config/workbench.example.json` 给出默认四组端点）。

**Q：待办不同步，把以前处理过的过时待办也放进来了？**
`/api/todos` 返回全量，完成态在工作台前端 `localStorage['wb_office3_wt_done']`。`src/wt-done.js` 只读解析浏览器 LevelDB 完成态后再过滤。若不同步，按序检查：
1. 浏览器是否是 Edge / Chrome（或 QQBrowser）且**用过工作台页面**；
2. 工作台地址变更后，localStorage 的 origin 也变了——面板「连接 → 保存」会自动调用 `wtDone.setOrigins()` 跟随切换；
3. 浏览器 User Data 目录不在自动探测列表 → 设置 `BABATA_BROWSER_USER_DATA`；
4. macOS 需在「系统设置 → 隐私与安全性 → 完全磁盘访问权限」里给桌宠/终端授权；
5. 看 `runtime/wt-done-cache.json` 是否有内容（上次成功结果），删掉可强制重扫。

**Q：在面板点「完成」后，工作台里的待办没变？**
这是设计如此。完成标记**只写** `runtime/todos.json`，不回写工作台或财务源文件；桌宠侧的轮播、红点、面板会立即同步，工作台页面保持原样。勾「显示已完成」可看到并「恢复」。

**Q：删除按钮有时没有？**
只有本地新增（id 以 `local-` 开头）的待办能物理删除；工作台来源的条目只加隐藏标记，避免误改上游数据。

**Q：逾期红点不显示 / 一直显示？**
红点数量 = 当前未完成待办中 `due < 今天` 的条数，由 `assistant:event` 的 `badge` 事件驱动。标记完成后会立即重算；若数据来自 60s 前的缓存，点「刷新」。

**Q：11:45 铝价卡片没出现？**
`assistant.js` 的 `checkAlu()` 只在 `11:45–12:10` 窗口内、且 `GET /api/alu` 返回的 `last.date` **等于今天**时推送，并用 `assistant-state.json` 做当日去重（一天一次）。卡片只显示**含票价**，不显示无票价与票差。可托盘「立即刷新数据」或「今日简报」验证接口连通。

**Q：天气 / 节日播报没有？**
08:30 之后到 12:00 之间触发一次，天气取 Open-Meteo（需要外网），失败会降级为「天气数据暂不可用，离线照常干活」；农历/节气由本地 `lunar-javascript` 计算。静默时段（12:00–13:30、22:00–08:00）与「安静模式 / 免打扰」会抑制气泡。托盘可「重播今日播报」。

---

## 四、音效、自启与性能

**Q：没有音效？**
检查托盘「音效」是否勾选、「解压玩法 → 音量」、以及是否处于静默时段/免打扰（音效会自动静音）。Web Audio 在首次用户交互后才可用，点一下形象即可激活。`runtime/fun-config.json` 里 `sound:true, volume:0.35` 为默认。

**Q：开机自启没生效？**
Windows：托盘勾选后会注册登录触发的计划任务 `BabataPetAssistant`，可用 `Get-ScheduledTask -TaskName BabataPetAssistant` 核对；取消勾选会注销。注意它指向 `node_modules/electron/dist/electron.exe`，若项目目录被移动或删除了 `node_modules`，需重新勾选。macOS：使用 `LoginItem`，可在「系统设置 → 通用 → 登录项与扩展」核对；从源码目录 `npm start` 启动的调试实例与正式安装的 `.app` 是不同条目。

**Q：待办、天气会不会拖慢电脑？**
调度器 30s tick、待办 60s 拉取、光标 220ms 采样、心跳 5s，都是轻量定时器；`backgroundThrottling:false` 保证后台仍准时。粒子与音效可在托盘一键关闭。

**Q：会不会改动我的工作台 / 财务数据？**
不会。代码里对工作台只有 GET：根目录 `src/workbench.js` 的 `getJson()` 是唯一 HTTP 出口且只发 GET；浏览器 LevelDB 只读；本地写入全部位于 `runtime/`。详见 `docs/ARCHITECTURE.md` 的数据边界表。

**Q：怎么彻底恢复出厂设置？**
退出桌宠 → 删除整个 `runtime/`（或打包态的 userData 目录）→ 重新启动。窗口位置、尺寸、形象、玩法配置、本地待办都会回到默认。

---

## 五、仍然解决不了

按这个顺序定位：

1. `npm run check` 全部 PASS？FAIL 会指出缺失文件、帧尺寸不符或语法错误。
2. 看 `runtime/.gate.log`：`G1 FAIL` → 素材帧/状态名不匹配；`G3 FAIL` → 窗口层级或位置；反复出现 `[watchdog]` → 渲染层反复卡死。
3. 用托盘「重启桌宠（修复拖不动）」重载渲染层，比退出重启快且不丢状态。
4. 到 <https://github.com/zhili007/babata-desktop-pet/issues> 提 issue，附上：系统版本、Node/Electron 版本、`npm run check` 输出、`.gate.log` 末尾 20 行、复现步骤（截掉任何敏感地址或令牌）。
