# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（设置视图桌面双栏分组导航：`SettingsView.tsx` 左 200px 分组导航 + 右组内容、共享 `SettingsGroupDetail`；`nsh check`/`nsh build`/`nsh test` 281 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器/`[keybar]` 配置/键位集编辑器/触控手势与物理键盘键位栏、移动命令面板底部 sheet + Web 信任/审计/块历史持久化、特性 29 宿主内核/命令面板/组合内核/业务授权原语/扩展管理/UI slot 与 observe-only 事件、八个业务命名空间只读授权接入、配置写回基础、扩展执行命名空间（审批 + 信任审计归属）、以及本批**设置视图桌面双栏分组导航**已落地 `main`：

- **设置视图桌面双栏分组导航（本批）**：`terminal/SettingsView.tsx` 桌面端 `settings-desktop` 双栏——左 `settings-nav-col`（`w-[200px]`、`bg-elevated`、`border-r border-sep`，页头 `settings-title`/`settings-note`，`DESKTOP_GROUPS` 外观/终端/AI/配置，行 testID `settings-nav-*`，`selected` 可访问状态、选中 `bg-tint`/`text-primary`/semibold、`transition-colors duration-[120ms] motion-reduce:transition-none`）；右 `settings-body` 显示 `settings-group-title` + 当前组内容（默认外观，`selected` 本地信号）；抽出共享 `SettingsGroupDetail` 组件供桌面与移动 push 详情复用（外观/终端/AI/配置只读实时摘要；移动端终端组保留键位集入口，桌面端为只读摘要）；`RailUi.test.tsx` 更新为双栏布局/分组切换/`selected` 状态/zh-CN 导航断言；全量 `nsh test` 281 项（280 通过 + 1 跳过）。
- **扩展执行命名空间（上一批，`b741dfd`）**：`kernel/namespaces.ts` `terminalsExec`/`blocksRerun`；`ExtensionApi.terminals.exec`/`blocks.rerun`；`workspace.ts` 以 `source: "plugin"`、`actor: "plugin:<owner>"` 走 `requestApproval`，`rule-hit` 审计补记 `source`；`PluginExecFixture` + `PluginExec` 2 项。
- **Android §7.6 手势与物理键盘键位栏（`d8d8bd4`）**：双击 active Tab 弹栈、`BackHandler`、边缘 24px 滑返、双指捏合字号、物理键盘隐藏键位栏、长按历史块选择模式；`MobileLayout.test.tsx` 19 项。
- **键位集编辑器（`f822288`）**、**配置写回基础（`b3fa74e`）**、**授权命名空间（`dd95825` 等）** 均已在 `main`。

## 本 session 焦点

- 活动栏后续设置视图双栏分组导航（`app/terminal/SettingsView.tsx`、`app/terminal/RailUi.test.tsx`、`app/README.md`、`app/DESIGN.md`、文档与 handoff）；全量门禁；提交推送 `main`。

## 关键决策 / 限制

- 桌面设置页按设计规格 §3.1 双栏，但当前只实现应用既有的 4 组（外观/终端/AI/配置）；原型其余组（插件/快捷键/同步/安全/关于）与字段页内编辑 UI 尚未实现（需先扩展配置写回）。
- 设置组内容采用共享 `SettingsGroupDetail`（桌面右侧直接渲染、移动 push 详情复用同一组件），字段仍为只读实时摘要，键位集写回沿用既有编辑器。
- 桌面端组切换为本地 `selected` 信号（非 workspace 持久化），默认 `appearance`。
- **仍未做**：设置页原型其余组与页内编辑 UI；特性 29 NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI（§3.4 探索稿需先定案）/settings 贡献/第一方迁移、其他敏感写审批 kind；上滑输入行草稿（需先建 NL 输入行 UI）；Web 远程会话（SSH/WebSocket）；主机库/密钥库（特性 26）；Android APK/真机（需 SDK/JDK/NDK）；macOS/zsh 复核；Windows 真机验收。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留 20 GTK + 1 Web 截图。本批为 UI 布局改动，仅 headless 布局/行为测试验证，未刷新 GTK 截图。未擅自重装工具链。

## 进度

- **已完成**：本批设置视图桌面双栏分组导航（已提交推送 `main`）；此前扩展执行命名空间（`b741dfd`）、Android §7.6 手势与物理键盘键位栏（`d8d8bd4`）、键位集编辑器（`f822288`）、配置写回基础（`b3fa74e`）、只读状态命名空间（`dd95825`）、trust/audit（`566005c`）、sessions/blocks（`219e1d5`）、UI slot/events（`196da8f`）、扩展管理（`4337984`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（活动栏后续：设置其余分组/字段页内编辑、主机库/密钥库特性 26；特性 29 后续：NSH 磁盘加载/`nshpkg`/插件管理 UI、settings 消费、第一方迁移、其他敏感写审批 kind；平台铺开收尾：上滑输入行草稿、Web 远程会话、macOS/zsh、Android APK/真机）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。

## 易丢的关键上下文

- 本批改动：`app/terminal/SettingsView.tsx`（`DESKTOP_GROUPS`、`selected`、`SettingsGroupDetail`、双栏 JSX）、`app/terminal/RailUi.test.tsx`（双栏断言与 zh-CN）、`app/README.md`、`app/DESIGN.md`（设置偏差与 Motion inventory 行）。
- 设置页结构：`workspace.settingsGroup()`/`openSettingsGroup`/`closeSettingsGroup` 驱动移动端 push；桌面端 `selected = signal<SettingsGroupId>("appearance")` 驱动右栏；`SettingsGroupDetail` 接收 `workspace`/`config`/`group` accessor。
- 关键门禁：`cd /home/deploy/workspace/scanline/app && export PATH="/tmp/nsh-download/release/nsh/bin:$PATH" && . "$HOME/.cargo/env" && nsh check && nsh build && nsh test`；最近一次 `nsh build` 690.9 KB js / 1.9 MB bytecode / 25 assets。

## 下一步

1. 活动栏后续：设置页原型其余分组（插件/快捷键/同步/安全/关于）与字段页内编辑 UI（需配置写回扩展）；主机库/密钥库（特性 26）。
2. 特性 29 后续：NSH `Extensions` 磁盘加载（`Extensions.activate(api)` / `installedExtensions()` / nsh.json `"extensions": { "api", "roots" }`）、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 探索稿需先定案）、settings 贡献接入设置页、第一方迁移；其他敏感写审批 kind。
3. 平台铺开收尾：上滑输入行展开全屏草稿（需先设计/实现 NL 输入行 UI 与草稿态）；Web 远程会话（SSH/WebSocket）；macOS/zsh 复核与 Android APK/真机（需 SDK/JDK/NDK）。
4. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-30 · 触发原因：阶段收尾（设置视图桌面双栏分组导航完成，/handoff save）_
