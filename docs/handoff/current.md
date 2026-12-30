# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 特性 29 首批：TSX 插件宿主内核 `app/kernel/` 落地；`nsh check`/`nsh build`/`nsh test` 223 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器、移动命令面板底部 sheet + Web 信任/审计持久化，以及本批 **特性 29 首批插件宿主内核** 已落地 `main`：

- **插件宿主内核**：新增 `app/kernel/registry.ts`（`PluginKernel`：owner 校验/对账、per-owner ledger、commands/UI slot/events/settings/diagnostics、`KERNEL_LIMITS`、幂等 disposer、trusted 替换恢复、错误隔离诊断、`snapshot()`）与 `app/kernel/hostApi.ts`（冻结共享 `ExtensionApi` v1、`LifecycleGate` 串行/重入拒绝、`PluginHost` 激活失败回滚/uninstall/dispose）；`TerminalWorkspace` 持有 `plugins: PluginHost` 并预载 trusted `core` owner，`dispose()` 释放；内核已进入应用 bundle（574.7 KB js / 1.6 MB bytecode / 25 assets）。
- **测试**：`app/kernel/Kernel.test.tsx` 18 项（含 workspace 集成）；全量 `nsh test` **223 项（222 通过 + 1 跳过 release 延迟基准）**。
- **Reviewer**：code/security reviewer 两次均 API `unexpected EOF` 中止，已人工复核并补强 setting 值/配额与 host dispose cleanup（如实记入 changelog）。

## 本 session 焦点

- 实现特性 29 首批 TSX 插件宿主内核（ADR 0001/0002 同 VM 信任模型：owner 仅归属/诊断）；接入 `TerminalWorkspace.plugins`；全量门禁；文档同步（README/STATUS/GTD/changelog/handoff）；提交推送 `main`。

## 关键决策 / 限制

- **owner 不是安全边界**：同 VM 扩展可伪造 owner；敏感业务授权必须在宿主 API 层逐次判定（首批尚未暴露 sessions/terminals/trust 等敏感命名空间）。
- **上限为运维/稳定性边界**：`KERNEL_LIMITS` 集中定义（32 owners、每 owner 32/32/16/32、全局 128/128/64/128、setting 值 ≤4096、诊断 200）；settings 配额按存储键计数，`keepSettings` 保留条目仍占配额。
- **替换恢复**：仅 trusted owner `{replace:true}`；替换项 disposer 时恢复旧注册，旧 owner 先回收则不恢复。
- **命令/UI 贡献尚未渲染到命令面板/视图**；组合内核 Cordis service/inject/effects、业务授权/审计命名空间、扩展加载（`Extensions.activate(api)` / `updates::extensions_to_run`）、禁用/重载/卸载与安全模式、插件管理 UI、`nshpkg` 签名安装、第一方迁移未做。
- **仍未做（其他）**：物理键盘自动隐藏键位栏、键位集编辑器/TOML 键位集配置、双击 Tab 回根/长按/边缘滑返手势；Web 块历史持久化与远程会话；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。未擅自重装工具链。

## 进度

- **已完成**：特性 29 首批插件宿主内核（registry/Host API/上限/生命周期/workspace 集成/18 项测试）；全量门禁；文档同步；commit/push `main`。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话/块历史持久化；特性 29 后续批次；活动栏后续：设置编辑/配置写能力、块历史持久化、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批新增 `app/kernel/registry.ts`、`app/kernel/hostApi.ts`、`app/kernel/Kernel.test.tsx`；修改 `app/terminal/workspace.ts`（`plugins` 字段/构造预载/dispose）与 `app/README.md`、docs 四件套。
- 关键 API：`PluginKernel.syncOwners/registerCommand/runCommand/registerUi/listUi/on/emit/getSetting/setSetting/removeSetting/report/diagnostics/snapshot/disposeOwner/dispose`；`createExtensionApi`、`LifecycleGate.run`、`PluginHost.activate/uninstall/dispose/activeOwners`；`KERNEL_LIMITS`、`KernelError.code`。
- 测试断言风格：`expect(...).rejects.toMatchObject` 可用；同步抛错用 try/catch helper；`nsh test kernel/Kernel.test.tsx` 可单测。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器/TOML、触控手势）、Web 远程会话（SSH/WebSocket）与块历史持久化。
3. 特性 29 后续批次：组合内核 Cordis、业务授权/审计命名空间、扩展加载与管理 UI、命令/UI slot 接入命令面板/视图、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、块历史持久化、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（特性 29 首批插件宿主内核完成，/handoff save）_
