# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 特性 29 第三批：业务授权与审计原语；`nsh check`/`nsh build`/`nsh test` 249 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计持久化、特性 29 首批插件宿主内核/命令面板接入、块历史持久化、第二批组合内核，以及本批 **业务授权与审计原语（默认拒绝策略、能力+资源检查、决策审计环）** 已落地 `main`：

- **业务授权与审计**：`app/kernel/authorization.ts` 的 `AuthorizationKernel` 提供命名空间/能力校验、owner+capability+resource 策略（allow/deny，deny 优先，默认拒绝，每 owner 32 / 全局 128）、永不抛错的 `check()`（`invalid`/`unknown-owner`/`policy-deny`/`policy-allow`/`default-deny`）与 200 条有界净化决策审计；`ExtensionApi.authorization.check` 与 `PluginHost.authorization` 接入，`uninstall`/`syncOwners` 移除与 `dispose` 清理策略（审计保留至 dispose）。
- **测试**：全量 `nsh test` **249 项（248 通过 + 1 跳过 release 延迟基准）**；`nsh build` 624.1 KB js / 1.7 MB bytecode / 25 assets。

## 本 session 焦点

- 特性 29 第三批业务授权与审计原语（`authorization.ts`、`ExtensionApi.authorization`、`PluginHost.authorization` 与生命周期清理、4 项新测试）；全量门禁；文档同步；提交推送 `main`。（同 session 前几批：组合内核 `196f010`、块历史持久化 `9efd363`、插件命令接入命令面板 `f616a7a`、`[keybar]` TOML 配置 `f201515`。）

## 关键决策 / 限制

- 业务授权默认拒绝：宿主/用户通过 `allow`/`deny` 按 `owner + capability + resource`（省略 resource 为通配）配置；`check()` 中非法输入 `invalid`、未加载 owner `unknown-owner`、任何匹配策略为 deny 即 `policy-deny`，否则 allow 为 `policy-allow`，否则 `default-deny`；每次 check 都记入审计环（`audit` 返回副本）。
- 策略管理 API（`allow`/`deny`/`setPolicy`/`clearPolicy`/`clearOwner`/`policiesList`）只挂在 `PluginHost.authorization` / `AuthorizationKernel` 宿主侧，不暴露给扩展；扩展只拿到 `ExtensionApi.authorization.check`（先校验 owner 已加载）。
- 策略与审计仅存内存；尚未把 `check` 接入 sessions/terminals/transports/blocks/ai/trust/audit 的实际宿主操作，也未接入 workspace 的审批/信任审计链路；owner 仍为自报归属标签（同 VM 可伪造）。
- 组合内核与 registry 共用一套 owner 生命周期（`activate` 传 ctx；`uninstall` cleanup → composition → kernel；失败/dispose/syncOwners 同步回滚）；组合事件桥复用 kernel observe-only 事件总线。
- 仍未做：业务命名空间授权接入、扩展加载/禁用/重载 UI 与安全模式、`nshpkg` 安装、UI slot/events/settings 接入视图、第一方迁移；物理键盘自动隐藏键位栏、键位集编辑器 push 页与写回 TOML、触控手势；Web 远程会话（WebSocket/SSH）；设置页双栏编辑；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。本批为纯内核/API 改动，无界面变化，无需刷新截图。未擅自重装工具链。

## 进度

- **已完成**：特性 29 业务授权与审计原语（提交推送 `main`）；此前组合内核（`196f010`）、块历史持久化（`9efd363`）、插件命令接入命令面板（`f616a7a`）、`[keybar]` TOML 配置（`f201515`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话；特性 29 后续：业务命名空间授权接入、扩展加载与管理 UI、UI slot/events/settings 接入、第一方迁移；活动栏后续：设置编辑/配置写能力、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批新增 `app/kernel/authorization.ts`、`app/kernel/Authorization.test.tsx`；修改 `app/kernel/hostApi.ts`（`ExtensionApi.authorization`、`PluginHost.authorization`、`clearOwner`/`dispose`）；文档 README/STATUS/GTD/changelog/handoff。
- 关键 API：`new AuthorizationKernel({ ownerExists?, report? })`、`allow/deny/setPolicy/clearPolicy/clearOwner/policiesList`、`check(owner, capability, resource?, context?)`、`audit(owner?)`、`clearAudit(owner?)`、`dispose()`；`ExtensionApi.authorization.check`；`PluginHost.authorization`。
- 测试重点：`Authorization.test.tsx` 覆盖策略校验/配额、默认拒绝与 deny 优先级、资源精确/通配、未知 owner、净化与 200 条审计环、host 生命周期清理。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）。
3. 特性 29 后续批次：业务命名空间实际宿主操作接入授权检查与审计/审批、扩展加载与禁用/重载/安全模式/插件管理 UI、`nshpkg`、UI slot/events/settings 接入视图、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（特性 29 业务授权与审计原语完成，/handoff save）_

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
