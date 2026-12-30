# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（特性 29 后续：扩展执行命名空间 `terminals.exec` / `blocks.rerun` 接入审批与信任审计；`nsh check`/`nsh build`/`nsh test` 281 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器/`[keybar]` 配置/键位集编辑器/触控手势与物理键盘键位栏、移动命令面板底部 sheet + Web 信任/审计/块历史持久化、特性 29 宿主内核/命令面板/组合内核/业务授权原语/扩展管理/UI slot 与 observe-only 事件、八个业务命名空间只读授权接入、配置写回基础与本批**扩展执行命名空间（审批 + 信任审计归属）**已落地 `main`：

- **扩展执行命名空间（本批）**：`kernel/namespaces.ts` `terminalsExec(owner, sessionId, command, task?)`（`terminals.exec`，资源 `session:<id>`）与 `blocksRerun(owner, sessionId, blockId)`（`blocks.exec`）；校验命令 1..1024 单行无控制/不可见字符、blockId 非负安全整数、sessionId 格式；provider `requestExec?`/`requestBlockRerun?` 返回 `allowed`/`pending`/`refused`，异常回落 `refused`；`hostApi.ts` `ExtensionApi.terminals.exec`/`blocks.rerun`；`workspace.ts` 以 `source: "plugin"`、`actor: "plugin:<owner>"` 走 `requestApproval`，`rule-hit` 审计补记 `source`；`PluginExecFixture.tsx` + `PluginExec.test.tsx` 2 项。
- **Android §7.6 手势与物理键盘键位栏（第十一批）**：`workspace.ts` `handleTabPress`/`popPushView`/`handleBack`/`stepTerminalFont`/`pinchTerminal` 与 `terminalFontStep`；`ActivityRail.tsx` 移动 Tab 读 `clickCount`；`TerminalScreen.tsx` `BackHandler`、responder 手势（左边缘滑返、双指捏合字号）、`inputModality()==="keyboard" && keyboardFrame().height===0` 隐藏键位栏；`HistoryView.tsx` 长按历史块选择模式；`GestureFixture.tsx`；`MobileLayout.test.tsx` 19 项。
- **键位集编辑器（第十批）**：`KeybarEditor.tsx` 预设/预览/拖拽排序/添加/保存写回；`settings/config.ts` 19 键 + 预设。
- **配置写回基础（第九批）**：`updateKeybarToml` + `saveKeybarConfig`。
- **授权命名空间（第六–八批）**：`sessions.list`、`blocks.recent`、`trust.rules`、`audit.recent`、`terminals.status`、`transports.status`、`ai.status`、`plugins.list`。
- **测试**：全量 `nsh test` **281 项（280 通过 + 1 跳过 release 延迟基准）**；`nsh build` 690.4 KB js / 1.9 MB bytecode / 25 assets。

## 本 session 焦点

- 特性 29 后续扩展执行命名空间（`kernel/namespaces.ts`、`kernel/hostApi.ts`、`terminal/workspace.ts`、`kernel/Namespaces.test.tsx`、新增 `terminal/PluginExecFixture.tsx` 与 `terminal/PluginExec.test.tsx`、文档与 handoff）；全量门禁；提交推送 `main`。上一批（Android §7.6 手势与物理键盘键位栏）见 `d8d8bd4`。

## 关键决策 / 限制

- 扩展执行请求不直接写 PTY 字节：必须经授权策略（`terminals.exec`/`blocks.exec`，资源 `session:<id>`）→ `requestApproval`（`source: "plugin"`、`actor: "plugin:<owner>"`）→ 白名单直跑（`rule-hit`）/审批（`approval`/`deny`）审计；审批冲突/忙碌/未知会话/不安全输入回落 `refused`。
- `owner` 为自报，按 ADR 0002 同 VM 信任模型仅作归属与诊断；审计归属不是防伪边界。
- 其他敏感写操作（规则/配置写入等）尚无审批 kind，未接入。
- **仍未做**：上滑输入行展开全屏草稿（无 NL 输入行 UI）；Web 远程会话（WebSocket/SSH）；NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI/settings 消费/第一方迁移；设置页双栏分组与其余页内编辑 UI；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留 20 GTK + 1 Web 截图。本批无 UI 视觉改动（复用既有审批覆盖层与审计视图），未刷新 GTK 截图。未擅自重装工具链。
- **reviewer 环境**：security-reviewer 本批再次因 API `unexpected EOF` 中止，已人工复核。

## 进度

- **已完成**：特性 29 扩展执行命名空间（本批，已提交推送 `main`）；此前第十一批 Android §7.6 手势与物理键盘键位栏（`d8d8bd4`）、第十批键位集编辑器（`f822288`）、第九批配置写回基础（`b3fa74e`）、第八批只读状态命名空间（`dd95825`）、第七批 trust/audit（`566005c`）、第六批 sessions/blocks（`219e1d5`）、第五批 UI slot/events（`196da8f`）、扩展管理（`4337984`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：上滑输入行草稿（需先建 NL 输入行 UI）、macOS/zsh、Android APK/真机、Web 远程会话；特性 29 后续：NSH 磁盘加载/`nshpkg`/插件管理 UI、settings 消费、第一方迁移、其他敏感写审批 kind；活动栏后续：设置页双栏与其余编辑 UI、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。

## 易丢的关键上下文

- 本批改动：`kernel/namespaces.ts`（`HostExecOutcome`/`HostExecRequest`/`HostBlockRerunRequest`、`terminalsExec`/`blocksRerun`、`requireSessionId`、`HAS_INVISIBLE`）、`kernel/hostApi.ts`（`ExtensionApi.terminals.exec`/`blocks.rerun`）、`terminal/workspace.ts`（`pluginActor`、`hostRequestExec`/`hostRequestBlockRerun`、`rule-hit` 审计补 `source`）、新增 `terminal/PluginExecFixture.tsx` 与 `terminal/PluginExec.test.tsx`。
- 关键 API：`workspace.plugins.api.terminals.exec(owner, sessionId, command, task?)` / `blocks.rerun(owner, sessionId, blockId)` 返回 `"allowed" | "pending" | "refused"`；`workspace.plugins.authorization.allow(owner, capability, "session:s1")`；纯 workspace 单测中 shell 未就绪时 `requestApproval` 会 `refused`，执行链路测试需 `open()` 夹具（真实 PTY）。

## 下一步

1. 特性 29 后续：NSH `Extensions` 磁盘加载（`Extensions.activate(api)` / `updates::extensions_to_run` / `${dataDir}`）、`nshpkg` 签名安装/升级回滚、插件管理 UI（需先定案 §3.4 探索稿）、settings 贡献接入设置页、第一方迁移；其他敏感写审批 kind。
2. 活动栏后续：设置页双栏分组导航与其余字段页内编辑 UI、主机库/密钥库（特性 26）。
3. 平台铺开收尾：上滑输入行展开全屏草稿（需先设计/实现 NL 输入行 UI 与草稿态）；Web 远程会话（SSH/WebSocket）；macOS/zsh 复核（需 macOS 宿主）与 Android APK/真机（需 SDK/JDK/NDK）。
4. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（特性 29 扩展执行命名空间完成，/handoff save）_
