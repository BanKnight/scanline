# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 第二步 Android §7.6 完整容器 TSX 部分完成；`nsh check`/`nsh build`/`nsh test` 197 项通过并提交推送 `main`；GTK 截图因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批（Web target 降级、Android chrome 骨架）以及本批 **Android §7.6 完整容器（TSX 可验证部分）** 已落地 `main`：

- **Android §7.6 容器**：`terminal/MobileAppBar.tsx`（56px 标题/设置返回/会话抽屉/窗格分屏菜单，44px 触控目标）、`terminal/MobileKeyBar.tsx`（34px/33×26 九键，Ctrl 粘滞、xterm modifier 5、C0 字节，`workspace.sendTouchKey` 直发不抢焦点并按 overlay/视图门控）、`MobileFabs`（52px 新建会话 FAB + 命令面板悬浮球）、隐藏桌面标签条/窗格工具条、`SettingsView` 组列表→push 详情+应用栏返回（再点当前 Tab 回列表根）、push 视图移动端接管 appbar 保留 Tab Bar、`HistoryView`/`HostsView` 移动标题隐藏与 compact 44px 触控、`Menu` 移动 44px 行 + 自动底部 sheet；`theme.json` 加 `keybar-h`/`keycap-w`/`keycap-h`/`fab-size`；en/zh-CN 文案。
- **测试**：`terminal/MobileLayout.test.tsx` 8 项（键位映射、`sendTouchKey` 门控、§7.6 几何、push 覆盖、会话/分屏/合并、PTY 字节与粘滞 Ctrl、设置组 push、zh-CN）；全量 `nsh test` **197 项（196 通过 + 1 跳过 release 延迟基准）**。

## 本 session 焦点

- 修复移动分屏测试对 `closePane` 语义的误判：关闭窗格会把其标签合并到邻居并保持该标签激活（与桌面 `Workspace.test` 一致），测试改为验证合并标签 + 再次关闭合并标签回退到 beta + 会话存活。
- 更新 README/DESIGN/STATUS/GTD/changelog/handoff，提交推送 `main`。

## 关键决策 / 限制

- **`closePane` 语义**：多窗格时关闭窗格 = 把该组标签合并进邻居并激活被关闭组原活动标签，不销毁会话；仅单窗格时关闭当前标签。
- **Android 容器范围**：TSX/headless 可验证部分已做；未映射：移动命令面板仍顶部卡片（非 `palette-mobile.html` 底部 sheet）、物理键盘自动隐藏键位栏、键位集编辑器/TOML 配置、双击 Tab 回根/长按/边缘滑返等手势；`TerminalRef.clearInput()` 未接入 `sendTouchKey`。
- **无 APK/真机截图**：无 Android SDK/JDK/NDK，仅 headless `open(..., { platform: "android" })` 行为/几何验证；iOS 保持桌面容器待 §7.0。
- **安全区**：`safeArea()` 在组件体内快照读取；运行期旋转/安全区变化不重算。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对任意非平凡程序（含 `HashMap`/含 std 的 crate）SIGSEGV（`intern_ty`/`dbg_scope_fn`），最小复现 `rustc /tmp/t2.rs`；`nsh check`/`nsh build`/`nsh test` 不受影响（仅需 metadata/既有 artifact），但 GTK Xvfb 宿主需重新编译无法完成。`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图（本批桌面代码路径未变）；待环境修复后重跑 `.visual/Capture.test.tsx` 复核。

## 进度

- **已完成**：Android §7.6 容器实现、8 项 `MobileLayout` 测试、全量门禁（check/build/test）、文档同步、commit/push `main`。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话/持久化、特性 29 微内核插件化；活动栏后续：设置编辑/配置写能力、块历史持久化、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：当前可用 `/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1，sha256 校验通过）；`~/.nsh/bin/nsh` 已损坏未改动。命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"`。
- **rustc 故障**：`~/.rustup/toolchains/stable-x86_64-unknown-linux-gnu` 的 rustc 对使用 std 集合等非平凡输入确定性 SIGSEGV（`HashMap` 示例可复现）；`nsh test` 的 headless runner 使用既有编译产物可跑，重编 GTK 宿主失败。未经用户确认未重装工具链。
- **Web 浏览器**：必须用 `chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`（完整 Chrome 148 headless 渲染页 SEGV）。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量约 8.6 GB。

## 易丢的关键上下文

- 工作树在本次提交后应为干净；`docs/screenshots/` 21 张（20 GTK + `current-web.png`）；本批新增 `app/terminal/MobileAppBar.tsx`、`app/terminal/MobileKeyBar.tsx`。
- 移动测试选择器：`mobile-appbar`/`mobile-appbar-title`/`mobile-appbar-back`、`mobile-sessions-menu`/`mobile-session-<panel>`/`mobile-new-session`、`mobile-pane-menu`/`mobile-split-right`/`mobile-close-pane`、`mobile-keybar`/`mobile-key-<id>`、`mobile-fab`/`mobile-palette-fab`、`settings-mobile-list`/`settings-mobile-row-*`/`settings-mobile-detail`/`settings-mobile-ai-chip`。
- `Menu` 底部 sheet 关闭有过渡；测试用 `waitUntil` 等菜单文本消失再操作下一个菜单，勿立即点下一触发。
- 终端键盘字节测试：`stty -icanon -isig min 1 -echo`（必须 `-isig`，否则 `0x1c` 触发 VQUIT）+ `od -An -tx1 -N n`；shell PS1 的 OSC 0 会覆盖标题，测试用 `PS1='$ '; printf '\033]0;name\007'`。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`；可选补移动端视觉采集。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（Palette 底部 sheet、物理键盘隐藏键位栏、键位集编辑器/TOML、触控手势）、Web 远程会话（SSH/WebSocket）与持久化。
3. 特性 29 微内核 + 全插件化（ADR 0001/0002）。
4. 活动栏后续：设置页页内编辑（配置写能力）、块历史持久化、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（Android §7.6 容器 TSX 部分完成，/handoff save）_
