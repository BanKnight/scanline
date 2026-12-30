# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（Android §7.6 `[keybar]` 键位集 TOML 配置与实时生效；`nsh check`/`nsh build`/`nsh test` 227 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器、移动命令面板底部 sheet + Web 信任/审计持久化、特性 29 首批插件宿主内核，以及本批 **Android §7.6 键位集 TOML 配置** 已落地 `main`：

- **键位集配置**：`app/settings/config.ts` 新增 `KeybarKeyId`/`KEYBAR_KEY_IDS`/`KeybarConfig`/`DEFAULT_KEYBAR_CONFIG` 与 `AppConfig.keybar`，解析 `[keybar]` 的 `visible` 与 `keys`（单行字符串数组 1..12、去重、已知九键 id，错误报 `keybar.visible`/`keybar.keys` 行号）；`mergeConfig` 复制 keys；`runtime.ts` `sameConfig` 并入热重载；`MobileKeyBar` 用 `touchKeysFor` 按配置排序/过滤并空集回退默认九键，接收 `config` Accessor；`TerminalScreen` 在 `visible=false` 时隐藏键位栏并释放 34px。
- **测试**：`settings/Config.test.tsx` 新增 2 项、`terminal/MobileLayout.test.tsx` 新增 2 项（含 `terminal/KeybarFixture.tsx` 配置注入夹具）；全量 `nsh test` **227 项（226 通过 + 1 跳过 release 延迟基准）**。

## 本 session 焦点

- 实现 `[keybar]` TOML 配置解析/合并/热重载与移动键位栏实时重排/隐藏；全量门禁；文档同步（README/STATUS/GTD/changelog/handoff）；提交推送 `main`。

## 关键决策 / 限制

- `[keybar]` 小节：`visible` 布尔默认 `true`；`keys` 单行字符串数组 1..12 项、去重、仅九键 id（`esc`/`ctrl`/`tab`/`left`/`up`/`down`/`right`/`minus`/`pipe`），空集报错；未知子 key 忽略；不支持多行 TOML 数组。
- 键位栏隐藏时终端区与 FAB 占满腾出的 34px（FAB 仍相对终端区底部定位）；`touchKeysFor` 对程序化空/未知输入回退默认九键。
- 仍未做：物理键盘接入自动隐藏键位栏（NSH 无检测 API）、键位集编辑器 push 页与写回 TOML（需 `nsh.json` `fs.write` 与安全写回）、双击 Tab 返回/长按/边缘滑返手势；vi 预设/自定义键定义未定案；Web 块历史持久化与远程会话；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。本批默认键位栏渲染未变，未刷新截图。未擅自重装工具链。

## 进度

- **已完成**：`[keybar]` TOML 配置与键位栏实时重排/隐藏（含测试与夹具）；全量门禁；文档同步；commit/push `main`。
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

- 本批修改 `app/settings/config.ts`、`app/settings/runtime.ts`、`app/terminal/MobileKeyBar.tsx`、`app/terminal/TerminalScreen.tsx`、`app/settings/Config.test.tsx`、`app/terminal/MobileLayout.test.tsx`；新增 `app/terminal/KeybarFixture.tsx`；文档 README/STATUS/GTD/changelog。
- 关键导出：`KeybarKeyId`、`KEYBAR_KEY_IDS`、`KeybarConfig`、`DEFAULT_KEYBAR_CONFIG`、`AppConfig.keybar`、`touchKeysFor`；`MobileKeyBar` 需 `config: Accessor<AppConfig>`。
- 测试夹具模式：`open("./KeybarFixture.tsx", ANDROID)`，`TerminalScreen config={config}` 跳过 `startSettings()` 监听，夹具按钮通过 `signal.set` 切换配置。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）与块历史持久化。
3. 特性 29 后续批次：组合内核 Cordis、业务授权/审计命名空间、扩展加载与管理 UI、命令/UI slot 接入命令面板/视图、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、块历史持久化、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（键位集 TOML 配置完成，/handoff save）_
