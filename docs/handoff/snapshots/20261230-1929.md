# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 特性 29 第五批：UI slot 状态栏贡献与 observe-only 会话/块事件接入；`nsh check`/`nsh build`/`nsh test` 259 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计持久化、特性 29 首批插件宿主内核/命令面板接入、块历史持久化、第二批组合内核、第三批业务授权与审计原语、第四批扩展管理，以及本批 **UI slot 与 observe-only 事件接入视图** 已落地 `main`：

- **UI slot**：`app/kernel/uiSlots.ts` 读取声明式 `status.left` / `status.right` 数据（净化/截断/排序/上限/现存命令校验），`workspace` 订阅内核变更维护 `pluginStatusLeft` / `pluginStatusRight` 信号，`StatusBar` 渲染插件 pill 并可点按执行命令，移除贡献后自动消失。
- **observe-only 事件**：`workspace` 在会话建立/销毁发 `session.connect` / `session.disconnect`，在 80ms 节流块 revision 后发 `terminal.block`（仅 `{ session, block: { id, state, exitCode } }`，不含 command/output），不进入逐字节/逐帧热路径。
- **测试**：全量 `nsh test` **259 项（258 通过 + 1 跳过 release 延迟基准）**；`nsh build` 631.8 KB js / 1.7 MB bytecode / 25 assets。

## 本 session 焦点

- 特性 29 第五批 UI slot/events 接入（`kernel/uiSlots.ts`、`registry.subscribe`、workspace 事件与响应式信号、StatusBar/TerminalScreen 接线、5 项新测试、文档与 handoff）；全量门禁；提交推送 `main`。（同 session 前几批：扩展管理 `4337984`、业务授权 `4c87fcf`、组合内核 `196f010`、块历史持久化 `9efd363`。）

## 关键决策 / 限制

- 状态栏 UI slot 仍仅声明式数据契约 `{ label, tone?, commandId?, tooltip? }`；仅支持 `status.left`/`status.right`，每 slot 最多 4 项；compact 各 slot 最多显示 1 项；无命令项为 `role="status"`，有命令项为 `role="button"`。
- `terminal.block` 事件仅含块 id/state/exitCode，不含 command 或 output；扩展读取块内容仍需后续 `blocks.*` 授权命名空间。事件只按会话生命周期与 80ms 节流块 revision 触发。
- `kernel.subscribe` 为宿主内部视图钩子，不暴露给扩展；listener 异常隔离。
- `ExtensionManager` 只做宿主侧目录与生命周期；授权原语默认拒绝仍仅存内存；业务命名空间实际操作尚未接入 `authorization.check`/审批/审计。
- 仍未做：settings 设置页消费、插件管理 UI、业务命名空间授权接入、NSH `Extensions` 磁盘加载/`nshpkg`、第一方迁移；物理键盘自动隐藏键位栏、键位集编辑器 push 页与写回 TOML、触控手势；Web 远程会话（WebSocket/SSH）；设置页双栏编辑；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。本批有 UI 改动（状态栏插件 pill），已由 `PluginSlotUi.test.tsx` headless UI 测试验证，但未能刷新 GTK 截图。未擅自重装工具链。

## 进度

- **已完成**：特性 29 UI slot/events 接入（提交推送 `main`）；此前扩展管理（`4337984`）、业务授权（`4c87fcf`）、组合内核（`196f010`）、块历史持久化（`9efd363`）、插件命令接入命令面板（`f616a7a`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话；特性 29 后续：业务命名空间授权接入、NSH 磁盘加载/`nshpkg`/插件管理 UI、settings 消费、第一方迁移；活动栏后续：设置编辑/配置写能力、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批新增 `app/kernel/uiSlots.ts`、`app/kernel/UiSlots.test.tsx`、`app/terminal/PluginUi.test.tsx`、`app/terminal/PluginSlotFixture.tsx`、`app/terminal/PluginSlotUi.test.tsx`；修改 `kernel/registry.ts`（`subscribe` 变更通知）、`terminal/workspace.ts`（状态栏信号 + 事件）、`ui/StatusBar.tsx`、`terminal/TerminalScreen.tsx`。
- 关键 API：`kernel.subscribe(listener)`；`readStatusSlot(kernel, slot, limit?)` / `readStatusSlots(kernel)` / `runStatusItem(kernel, item)`；`workspace.pluginStatusLeft` / `pluginStatusRight` / `runPluginStatusItem(item)`；事件名 `session.connect` / `session.disconnect`（`{ session }`）、`terminal.block`（`{ session, block: { id, state, exitCode } }`）。
- 测试重点：`UiSlots.test.tsx` 数据净化/排序/上限/现存命令/订阅通知；`PluginUi.test.tsx` 响应式 slot 与命令、session 生命周期事件；`PluginSlotUi.test.tsx` 状态栏渲染/点击运行/移除隐藏与块事件仅元数据。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`（本批状态栏插件 pill 尚无 GTK 截图）。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）。
3. 特性 29 后续批次：业务命名空间实际宿主操作接入授权检查与审计/审批、NSH `Extensions` 磁盘加载与 `nshpkg` 安装、插件管理 UI（基于 `ExtensionManager.list()`）、settings 贡献接入设置页、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（特性 29 UI slot/observe-only 事件接入完成，/handoff save）_
