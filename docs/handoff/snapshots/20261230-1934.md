# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 特性 29 第六批：业务命名空间 sessions/blocks 接入授权检查与审计；`nsh check`/`nsh build`/`nsh test` 262 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计/块历史持久化、特性 29 宿主内核/命令面板/组合内核/业务授权原语/扩展管理/UI slot 与 observe-only 事件，以及本批 **sessions / blocks 授权命名空间** 已落地 `main`：

- **授权命名空间**：`app/kernel/namespaces.ts` `NamespaceHost` 暴露 `sessions.list(owner)` 与 `blocks.recent(owner, sessionId, limit?)`，每次经 `AuthorizationKernel.check`（`sessions.read`；`blocks.read` 资源 `session:<id>` + 上下文 `{ session }`），默认拒绝并审计，拒绝抛 `ERR_KERNEL_DENIED`，返回净化有界副本（会话 ≤32、块 ≤50/默认 20、output 4096 保留换行/制表、command 1024 单行）。
- **宿主接线**：`ExtensionApi` 增加冻结 `sessions.{list}` / `blocks.{recent}`；`PluginHost.namespaces` 与 `hostData?: HostNamespaceProvider`；`workspace` 注入实时会话摘要与 `session.recentBlocks(limit)` provider。
- **测试**：全量 `nsh test` **262 项（261 通过 + 1 跳过 release 延迟基准）**；`nsh build` 652.4 KB js / 1.7 MB bytecode / 25 assets。

## 本 session 焦点

- 特性 29 第六批 sessions/blocks 授权命名空间（`kernel/namespaces.ts`、`ERR_KERNEL_DENIED`、hostApi/workspace 接线、`Namespaces.test.tsx` 2 项、`PluginUi.test.tsx` 第 3 项、`PluginSlotFixture/PluginSlotUi` 真实块读取断言、文档与 handoff）；全量门禁；提交推送 `main`。

## 关键决策 / 限制

- 业务命名空间采用宿主 provider 注入（扩展拿不到 provider 本体），只返回净化后的有界副本；`sessions.read` 无资源通配，`blocks.read` 资源级 `session:<id>` 且上下文带 `session`。
- `blocks.recent` 先校验 `sessionId`（非法 `ERR_KERNEL_INVALID`，不审计），再授权检查；provider 异常回退空数组，不泄漏异常文本。
- 仅 sessions/blocks 两命名空间已接入；terminals/transports/ai/trust/audit 仍待后续；策略与审计仅存内存；未接入审批/信任审计链路。
- 仍未做：settings 设置页消费、插件管理 UI、NSH `Extensions` 磁盘加载/`nshpkg`、第一方迁移；物理键盘自动隐藏键位栏、键位集编辑器 push 页与写回 TOML、触控手势；Web 远程会话（WebSocket/SSH）；设置页双栏编辑；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留 20 GTK + 1 Web 截图。本批无 UI 渲染改动（夹具与测试扩展），未刷新 GTK 截图。未擅自重装工具链。

## 进度

- **已完成**：特性 29 第六批业务命名空间授权接入（提交推送 `main`）；此前第五批 UI slot/events（`196da8f`）、扩展管理（`4337984`）、业务授权（`4c87fcf`）、组合内核（`196f010`）、块历史持久化（`9efd363`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话；特性 29 后续：其余业务命名空间授权接入、NSH 磁盘加载/`nshpkg`/插件管理 UI、settings 消费、第一方迁移；活动栏后续：设置编辑/配置写能力、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批新增 `app/kernel/namespaces.ts`、`app/kernel/Namespaces.test.tsx`；修改 `kernel/registry.ts`（`ERR_KERNEL_DENIED`）、`kernel/hostApi.ts`（`sessions`/`blocks` API、`PluginHost.namespaces`、`hostData` 参数）、`terminal/workspace.ts`（`hostSessionSummaries`/`hostSessionBlocks` provider）、`terminal/PluginSlotFixture.tsx`、`terminal/PluginSlotUi.test.tsx`、`terminal/PluginUi.test.tsx`。
- 关键 API：`NamespaceHost.sessionsList(owner)` / `blocksRecent(owner, sessionId, limit?)`；`PluginHost.namespaces`；`ExtensionApi.sessions.list` / blocks.recent`；`HostNamespaceProvider`。

## 下一步

1. 继续按 `docs/gtd/next-actions.md` 推进特性 29 后续：其余授权命名空间（terminals/transports/ai/trust/audit）、NSH `Extensions` 磁盘加载与 `nshpkg` 安装、settings 贡献接入设置页、插件管理 UI（需先定案设计）、第一方迁移。
2. 平台铺开收尾：macOS/zsh 复核、Android §7.6 未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）。
3. 活动栏后续：设置页页内编辑（配置写能力）、主机库/密钥库（特性 26）。
4. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（特性 29 业务命名空间授权接入完成，/handoff save）_
