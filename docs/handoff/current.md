# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 特性 29 第二批：组合内核；`nsh check`/`nsh build`/`nsh test` 245 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计持久化、特性 29 首批插件宿主内核/命令面板接入、块历史持久化，以及本批 **组合内核（Cordis 语义 effects/services/inject/typed events，与 Host API 共享生命周期）** 已落地 `main`：

- **组合内核**：`app/kernel/composition.ts` 的 `CompositionKernel`/`CompositionScope` 提供 owner 作用域、幂等逆序 effects、带 `inject` 依赖的 services（pending→active、依赖丢失级联停用、恢复重新激活、factory 失败回滚）、typed events（错误隔离）、限额与有界诊断；`hostApi.ts` 的 `ExtensionApi` 增加 `services.{effect,provide,provideFactory,get}`，`PluginHost` 持有 `composition`、诊断与事件桥接复用 kernel 总线，`activate(owner, (ctx) => …)` 自动创建 scope，`uninstall`/激活失败/`dispose`/`syncOwners` 同步回滚组合层与 registry。
- **测试**：全量 `nsh test` **245 项（244 通过 + 1 跳过 release 延迟基准）**；`nsh build` 615.2 KB js / 1.7 MB bytecode / 25 assets。

## 本 session 焦点

- 特性 29 第二批组合内核（`composition.ts`、Host API services 命名空间、PluginHost 生命周期整合、10 项新测试）；全量门禁；文档同步；提交推送 `main`。（同 session 前几批：块历史持久化 `9efd363`、插件命令接入命令面板 `f616a7a`、`[keybar]` TOML 配置 `f201515`。）

## 关键决策 / 限制

- 组合内核与 registry 共用一套 owner 生命周期：`PluginHost` 在 `activate` 中创建 scope 并把 `ctx` 传给激活回调；`uninstall` 先跑扩展 cleanup，再 `composition.disposeOwner`，再 `kernel.disposeOwner`；激活失败/dispose/syncOwners 同理。
- `PluginHost` 下组合内核不维护第二套事件总线：`ctx.on`/`ctx.emit` 经 events bridge 走 `PluginKernel` 的 observe-only 事件（监听上限仍为 kernel 的每 owner 16 / 全局 64）；独立 `CompositionKernel` 使用自己的 listener ledger（每 owner 16 / 全局 64）。
- 服务同名全局唯一，不支持 trusted owner 覆盖；依赖缺失时 pending 并占用配额，依赖恢复后自动重新激活；`create(deps)` 收到冻结的依赖表；服务 `dispose` 在依赖丢失停用或 owner 回滚时调用。
- 组合内核尚未暴露 sessions/terminals/transports/blocks/ai/trust/audit 业务命名空间与业务授权/审计事件；owner 仍只是归属/诊断标签（同 VM 可伪造）。
- 仍未做：物理键盘自动隐藏键位栏、键位集编辑器 push 页与写回 TOML、触控手势；Web 远程会话（WebSocket/SSH）；设置页双栏编辑；主机库/密钥库（特性 26）；iOS §7.0；扩展加载/禁用/重载 UI 与安全模式、`nshpkg` 安装与第一方迁移。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。本批为纯内核/API 改动，无界面变化，无需刷新截图。未擅自重装工具链。

## 进度

- **已完成**：特性 29 组合内核（提交推送 `main`）；此前块历史持久化（`9efd363`）、插件命令接入命令面板（`f616a7a`）、`[keybar]` TOML 配置（`f201515`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话；特性 29 后续批次：业务授权/审计、扩展加载与管理 UI、UI slot/events/settings 接入、第一方迁移；活动栏后续：设置编辑/配置写能力、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批新增 `app/kernel/composition.ts`、`app/kernel/Composition.test.tsx`；修改 `app/kernel/hostApi.ts`（`ExtensionApi.services`、`PluginHost.composition`、activate ctx、回滚顺序）、`app/kernel/registry.ts`（`ERR_KERNEL_SERVICE_FAILED`、`hasOwner`）；文档 README/STATUS/GTD/changelog/handoff。
- 关键 API：`new CompositionKernel({ report?, events? })`、`composition.scope(owner)`、`ctx.effect(fn)`、`ctx.provide(name, value, { inject?, dispose? })`、`ctx.provideFactory(name, create, { inject?, dispose? })`、`ctx.get(name)`、`ctx.on/emit`、`composition.snapshot()/diagnostics()/disposeOwner()/dispose()`；`ExtensionApi.services`；`PluginHost.composition`。
- 测试重点：`Composition.test.tsx` 覆盖 effects、依赖级联、factory 回滚、配额、事件隔离、host 生命周期（cleanup → composition → kernel）与事件 bridge。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）。
3. 特性 29 后续批次：业务授权/审计命名空间（sessions/terminals/transports/blocks/ai/trust/audit）、扩展加载与禁用/重载/安全模式/插件管理 UI、`nshpkg`、UI slot/events/settings 接入视图、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（特性 29 组合内核完成，/handoff save）_

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
