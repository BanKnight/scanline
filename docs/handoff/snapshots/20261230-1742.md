# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 第二步平台铺开首批完成：Web target 降级与截图、Android 移动容器 chrome 骨架、`chromeInsets()`；门禁/截图/文档完成并提交推送 `main`；下一步平台铺开收尾：macOS/zsh、Android 完整 §7.6 容器、Web 远程会话/持久化，以及特性 29 微内核插件化）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、以及 M4 第二步平台铺开首批已落地 `main`：

- **Web target**：`terminal/transport.ts` 的 `TerminalTransport` 接缝（`PtyTransport` / `WebTerminalTransport`、`terminalTransportFor(os)`）；`session.ts` 注入可选 transport，Web 上 `spawn`/`write` 抛本地化 `terminal.webUnavailable` 并进入 failed；Rust wasm32 桩（`pty_web.rs` 替换 `portable-pty`，`fs_private`/`shell.rs`/`trust.rs` 文件 I/O 返回 `null`/`Ok(None)`，信任/审计仅内存）；`TrustRules` 加 `rules.webMemoryNote` 提示（`trust-rules-web-note`）。Web runtime 构建成功（`nsh test --target web`，1m 51s），`Transport`+`Controls` 3 项、`.visual/WebCapture.test.tsx` 1 项通过，新增 `docs/screenshots/current-web.png`。
- **Android 移动容器（§7.6 chrome 骨架）**：`ui/platform.ts` `isMobilePlatform()`（仅 `android`）与 `chromeInsets()`；`TitleBar` 56px `mobile-appbar`；`ActivityRail.tsx` 新增 64px `MobileTabBar`（与活动栏共用 `RAIL_ITEMS`/`rail-*` testID、22px 图标、11px/600 标签、`bg-elevated`、底部安全区、总高随安全区增加）；`TerminalScreen` 移动切换；`BlockDetail`/`TrustRules`/`TrustToast`/`AgentRadar` 改用 `chromeInsets()`（移动保留 Tab Bar；桌面 toast/radar 上移 28px）。`theme.json` 加 `appbar-h` 56 / `tabbar-h` 64；`locales/app.yml` 加 `appbar.label`/`tabbar.label`/`rules.webMemoryNote`。
- **测试/门禁（Linux 开发宿主）**：`nsh check` 通过；`nsh build` 无 warning（520.2 KB js / 1.4 MB bytecode / 25 assets）；`nsh test` **191 项（190 通过 + 1 跳过 release 延迟基准）**；`.visual/Capture.test.tsx` 14 项通过，20 张 GTK 截图刷新并查看。新增 `terminal/Transport.test.tsx` 2 项、`terminal/MobileLayout.test.tsx` 2 项；`RailUi.test.tsx` 补桌面无移动栏断言。

## 本 session 焦点

- 用户 2026-12-30 确认「开发期可以先用 Linux 作为 target」；Linux 门禁先行，随后验证 Web target 编译/测试与截图。
- design-reviewer 已完成并修复其结论；code-reviewer 子代理三次因 API `unexpected EOF` 未返回报告，已人工复核 diff（详见 changelog）。

## 关键决策 / 限制

- **Web 无本地 PTY**：只做本地化错误降级；远程会话（WebSocket/SSH，特性 22/26）与 Web 持久化（信任/审计/块历史）后续做。
- **Android 是 chrome 骨架**：未映射桌面标签条/窗格工具条、appbar leading/actions（会话抽屉/⋯/分屏）、FAB、34px 键位栏、设置/历史移动布局；iOS 待 §7.0 风格层（`isMobilePlatform()` 仅 android）。无 Android SDK/JDK/NDK，未产出 APK 或 Android 截图，仅 headless `open(..., { platform: "android" })` 行为验证。
- **macOS 无宿主**：未构建/未验证；默认 `/bin/zsh -l` 的 OSC 133 集成未做。
- **安全区**：`safeArea()` 在组件体内快照读取；运行期旋转/安全区变化不重算（重挂后生效）。
- **设计偏差**：`appbar-h`/`tabbar-h` 取自原型 CSS 而非 `tokens.json`；Tab Bar 用 `bg-elevated` 而非胶囊 `bg-tabbar`；标签 11px/600、图标 22px、未激活 `ink-3`；均记入 `app/DESIGN.md` / `docs/STATUS.md`。

## 进度

- **已完成**：本批次实现、测试、Web 证据、GTK 截图、文档同步、commit/push `main`。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾条目：macOS、Android 完整容器/APK、Web 远程会话/持久化、特性 29 插件化；活动栏后续：设置编辑/配置写能力、块历史持久化、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **Web 浏览器**：本容器内完整 Chrome 148（`/home/deploy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome`）headless 启动后渲染页 SEGV；必须用 `chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。Web 测试命令：
  `nsh test --target web terminal/Transport.test.tsx ui/Controls.test.tsx --browser /home/deploy/.cache/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell`
  `nsh test --target web .visual/WebCapture.test.tsx --browser ...`
- **Web 构建资源**：wasm 共享缓存约 905 MB；服务器重启后曾两次打断构建，本次在内存限制放宽后 1m 51s 完成。不可并发运行 `nsh check`/`nsh test` 与已启动的 web 构建（nsh 重写 `.nsh/rust`）。
- **日常行为测试**：`nsh test` 不要加 `--target linux --headless`（GTK host 下 Terminal sink 的 `app.type` 会被 covered）；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。
- **选择器**：活动栏/Tab Bar 可访问名与终端窗格同名，用 `id:terminal` / `id:mobile-tab-bar` 等 testID；块卡按钮 id 是 `history-open-terminal-1`（卡片容器 id 是 `history-card-terminal-1`）。
- 不得修改共享 cgroup 限制；不得触碰其他项目/会话进程；root 分区余量约 9.3 GB，编译前检查。

## 易丢的关键上下文

- 工作树在本批次提交后应为干净；`docs/screenshots/` 21 张（20 GTK + `current-web.png`），`docs/handoff/snapshots/20261230-1647.md` 为上一份交接。
- 并行会话 `scanline-f7` 不可达；其 Web WIP 已由本会话接管并随本批次提交。
- 截图刷新见 `docs/screenshots/README.md`；`app/README.md` 记录结构、命令与平台限制；`app/DESIGN.md` 记录移动容器/Web 偏差与 motion inventory。

## 下一步

1. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：补 macOS/zsh 集成（需 macOS 宿主验证）、Android 完整 §7.6 容器与 APK（需 SDK/JDK/NDK）、Web 远程会话（SSH/WebSocket）与持久化。
2. 特性 29 微内核 + 全插件化（ADR 0001/0002 已定，宿主扩展契约见 decisions）。
3. 活动栏后续：设置页双栏与页内编辑（配置写能力）、块历史持久化、主机库/密钥库与快速连接（特性 26）。
4. 发布前再议：Windows 真机验收与打包、app id 定案、第三方 agent 占用前台 PTY 的 ask 通道方案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（平台铺开首批完成，/handoff save）_
