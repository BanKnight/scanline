# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（活动栏后续第十一批：Android §7.6 触控手势与物理键盘键位栏自动隐藏；`nsh check`/`nsh build`/`nsh test` 278 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计/块历史持久化、特性 29 宿主内核/命令面板/组合内核/业务授权原语/扩展管理/UI slot 与 observe-only 事件、八个业务命名空间只读授权接入、配置写回基础、键位集编辑器与本批**Android §7.6 触控手势（双击 Tab 弹栈/边缘滑返/双指捏合字号/长按历史块选择模式）与物理键盘自动隐藏键位栏**已落地 `main`：

- **触控手势与物理键盘键位栏（本批，第十一批）**：`workspace.ts` 新增 `handleTabPress`/`popPushView`/`handleBack`/`stepTerminalFont`/`pinchTerminal` 与 `terminalFontStep`（-4..+8）；`ActivityRail.tsx` 移动 Tab 项改 `View role="button"` 读 `clickCount`；`TerminalScreen.tsx` `BackHandler` 回退、根 responder 手势（左边缘 24px 起手 ≥64px 滑返；双指捏合 ≥1.15/≤0.85 调字号档位，字号夹 6..72）、`inputModality()==="keyboard" && keyboardFrame().height===0` 隐藏键位栏、触摸恢复；`HistoryView.tsx` 长按历史块进入选择模式（选择条、勾选、复制命令退出、返回键先退出选择）；`locales/app.yml` 选择条文案；`GestureFixture.tsx`；`MobileLayout.test.tsx` 19 项。
- **键位集编辑器（第十批）**：`KeybarEditor.tsx` 预设三档/预览/拖拽排序/添加/保存写回；`settings/config.ts` 19 键 + `DEFAULT_KEYBAR_KEYS`/`VI_KEYBAR_KEYS`/`KeybarPreset`/`keybarPresetFor`。
- **配置写回基础（第九批）**：`updateKeybarToml` + `saveKeybarConfig`（串行队列、预检、原子写、live `appConfig` 更新）。
- **只读状态命名空间（第八批）**：`terminals.status` / `transports.status` / `ai.status` / `plugins.list`。
- **授权命名空间（第六/七批）**：`sessions.list`、`blocks.recent`、`trust.rules`、`audit.recent`。
- **测试**：全量 `nsh test` **278 项（277 通过 + 1 跳过 release 延迟基准）**；`nsh build` 685.9 KB js / 1.9 MB bytecode / 25 assets。

## 本 session 焦点

- 活动栏后续第十一批 Android §7.6 手势与物理键盘键位栏（`terminal/workspace.ts`、`terminal/ActivityRail.tsx`、`terminal/TerminalScreen.tsx`、`terminal/HistoryView.tsx`、`locales/app.yml`、新增 `terminal/GestureFixture.tsx`、`terminal/MobileLayout.test.tsx`、文档与 handoff）；全量门禁；提交推送 `main`。

## 关键决策 / 限制

- 双击 Tab 弹栈仅作用于已激活 Tab（`clickCount >= 2`）；`clickCount === 0`（键盘/AT）按普通切换；弹栈顺序：键位集编辑器→块详情→信任规则→设置分组。
- `handleBack` 顺序：全局审批→粘贴确认→命令面板→搜索→块抽屉→agent 活动板→push 栈；返回 false 交 Android 退出；历史选择模式另以优先监听退出。
- 手势阈值：边缘区 24px、滑动 ≥64px 且 |dy| ≤ max(48, dx×0.75)；捏合 ≥1.15 放大一步 / ≤0.85 缩小一步；字号档位 -4..+8，字号 6..72。
- **物理键盘隐藏为启发式**：`inputModality() === "keyboard" && keyboardFrame().height === 0`（最近输入模态 + 无软键盘），不是硬件在线检测；触摸后键位栏恢复显示。
- **仍未做**：上滑输入行展开全屏草稿（当前无 NL 输入行 UI）；Web 远程会话（WebSocket/SSH）；特性 29 业务命名空间写/执行审批链路、NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI/settings 消费/第一方迁移；设置页双栏分组与其余页内编辑 UI；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留 20 GTK + 1 Web 截图。本批手势与选择模式仅 headless 行为验证，未刷新 GTK 截图。未擅自重装工具链。
- **reviewer 环境**：此前 code/design reviewer 因 API `unexpected EOF` 中止（上批）；本批改动已人工复核。

## 进度

- **已完成**：Android §7.6 触控手势与物理键盘键位栏（本批，已提交推送 `main`）；此前第十批键位集编辑器、第九批配置写回基础（`b3fa74e`）、第八批只读状态命名空间（`dd95825`）、第七批 trust/audit（`566005c`）、第六批 sessions/blocks（`219e1d5`）、第五批 UI slot/events（`196da8f`）、扩展管理（`4337984`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：上滑输入行草稿（需先建 NL 输入行 UI）、macOS/zsh、Android APK/真机、Web 远程会话；特性 29 后续：业务命名空间写/执行审批链路、NSH 磁盘加载/`nshpkg`/插件管理 UI、settings 消费、第一方迁移；活动栏后续：设置页双栏与其余编辑 UI、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。

## 易丢的关键上下文

- 本批改动：`workspace.ts`（`terminalFontStep`、`handleTabPress`/`popPushView`/`handleBack`/`stepTerminalFont`/`pinchTerminal`）、`ActivityRail.tsx`（移动 Tab `View role="button"`）、`TerminalScreen.tsx`（`BackHandler`、responder 手势、`keybarAutoHidden`、`terminal-shell` testID）、`HistoryView.tsx`（选择模式与选择条）、`locales/app.yml`（`history.selectedCount`/`copySelected`/`cancelSelection`）、`GestureFixture.tsx`。
- 关键 API：`inputModality()` / `keyboardFrame()`（`nsh`）、`BackHandler.on("press", listener)`（`nsh/mobile`，返回 true 表示已处理）、`app.touch([TouchPointer...])`、`app.keyboard.press("a")`、`app.longPress(selector)`、`app.setKeyboardHeight(h)`；headless 连续两次 `app.press` 产生 `clickCount === 2`。

## 下一步

1. 平台铺开收尾 · Android §7.6 余项：上滑输入行展开全屏草稿（需先设计/实现 NL 输入行 UI 与草稿态，参考设计规格 §7.6 与原型）；随后 macOS/zsh 复核（需 macOS 宿主）与 Android APK/真机（需 SDK/JDK/NDK）。
2. 特性 29 后续：业务命名空间敏感写/执行操作接入审批与信任审计链路、NSH `Extensions` 磁盘加载（`Extensions.activate(api)` / `updates::extensions_to_run` / `${dataDir}`）、`nshpkg` 签名安装/升级回滚、插件管理 UI（需先定案 §3.4 探索稿）、settings 贡献接入设置页、第一方迁移。
3. 活动栏后续：设置页双栏分组导航与其余字段页内编辑 UI、主机库/密钥库（特性 26）。
4. 平台铺开其余：Web 远程会话（SSH/WebSocket）。
5. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
6. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（Android §7.6 手势与物理键盘键位栏完成，/handoff save）_
