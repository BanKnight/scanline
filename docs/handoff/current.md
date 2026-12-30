# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 特性 29 第四批：扩展管理 enable/disable/reload/安全模式；`nsh check`/`nsh build`/`nsh test` 254 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计持久化、特性 29 首批插件宿主内核/命令面板接入、块历史持久化、第二批组合内核、第三批业务授权与审计原语，以及本批 **扩展管理（目录状态机、enable/disable/reload/remove、安全模式）** 已落地 `main`：

- **扩展管理**：`app/kernel/manager.ts` 的 `ExtensionManager` 管理 `register({ id, version?, trusted?, activate(api) })` 目录、`disabled`/`running`/`failed`/`blocked` 状态、`enable`/`disable`/`reload`/`remove`、失败回滚与可重试错误、`setSafeMode(on)`（阻断非 trusted 扩展并记忆意图、退出恢复、trusted 不受影响）、`list()`/`status()` 贡献与诊断计数；`activate(api)` 对齐 NSH 单一共享 `ExtensionApi`。
- **测试**：全量 `nsh test` **254 项（253 通过 + 1 跳过 release 延迟基准）**；`nsh build` 624.1 KB js / 1.7 MB bytecode / 25 assets。

## 本 session 焦点

- 特性 29 第四批扩展管理（`manager.ts`、5 项新测试、文档与 handoff）；全量门禁；提交推送 `main`。（同 session 前几批：业务授权与审计原语 `4c87fcf`、组合内核 `196f010`、块历史持久化 `9efd363`。）

## 关键决策 / 限制

- `ExtensionManager` 只做宿主侧目录与生命周期；扩展模块通过 `register` 注入，尚未做 NSH `Extensions` 磁盘加载（`updates::extensions_to_run`、`${dataDir}`）与 `nshpkg` 安装。
- 安全模式语义：阻断全部 `trusted !== true` 模块，保留其 `wanted` 意图；退出安全模式自动恢复被阻断且仍想启用的模块；显式 `disable` 的模块保持禁用；`trusted` 内置模块始终运行；被阻断时 `enable`/`reload` 返回 false 并记 `ERR_KERNEL_SAFE_MODE` 诊断。
- `reload` 走 `host.uninstall` 会清理该 owner 的授权策略（策略仅存内存）；失败激活状态记录净化后的 `ERR_KERNEL_ACTIVATE_FAILED` 诊断消息，`enable` 可直接重试。
- 授权原语（`AuthorizationKernel`）默认拒绝、deny 优先、每 owner 32 / 全局 128 策略、200 条决策审计环仍仅存内存，尚未接入实际业务命名空间操作。
- 组合内核与 registry 共用 owner 生命周期；组合事件桥复用 kernel 事件总线。
- 仍未做：业务命名空间授权接入、NSH 磁盘加载/`nshpkg`/插件管理 UI、UI slot/events/settings 接入视图、第一方迁移；物理键盘自动隐藏键位栏、键位集编辑器 push 页与写回 TOML、触控手势；Web 远程会话（WebSocket/SSH）；设置页双栏编辑；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。本批为纯内核/管理逻辑改动，无界面变化，无需刷新截图。未擅自重装工具链。

## 进度

- **已完成**：特性 29 扩展管理（提交推送 `main`）；此前业务授权与审计原语（`4c87fcf`）、组合内核（`196f010`）、块历史持久化（`9efd363`）、插件命令接入命令面板（`f616a7a`）、`[keybar]` TOML 配置（`f201515`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话；特性 29 后续：业务命名空间授权接入、NSH 磁盘加载/`nshpkg`/插件管理 UI、UI slot/events/settings 接入、第一方迁移；活动栏后续：设置编辑/配置写能力、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批新增 `app/kernel/manager.ts`、`app/kernel/ExtensionManager.test.tsx`；文档 README/STATUS/GTD/changelog/handoff。
- 关键 API：`new ExtensionManager(host?)`、`register({ id, version?, trusted?, activate(api) })`、`enable/disable/reload/remove(id)`、`setSafeMode(on)`、`list()/status(id)`、`safeMode`、`dispose()`。
- 测试重点：`ExtensionManager.test.tsx` 覆盖目录校验/上限、enable/disable/reload/remove 与 owner 回滚、失败重试与错误净化、安全模式与 trusted 隔离/恢复、dispose。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）。
3. 特性 29 后续批次：业务命名空间实际宿主操作接入授权检查与审计/审批、NSH `Extensions` 磁盘加载与 `nshpkg` 安装、插件管理 UI（基于 `ExtensionManager.list()`）、UI slot/events/settings 接入视图、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（特性 29 扩展管理完成，/handoff save）_

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
