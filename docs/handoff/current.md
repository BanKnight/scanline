# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（特性 29 插件命令接入命令面板；`nsh check`/`nsh build`/`nsh test` 228 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计持久化、特性 29 首批插件宿主内核，以及本批 **特性 29 插件命令接入命令面板** 已落地 `main`：

- **插件命令接入命令面板**：`app/terminal/Palette.tsx` 新增 `plugin` item 与 Plugin commands 分组，读取 `workspace.plugins.kernel.listCommands()`；标题净化/空标题回退 id，副标题 `Plugin · <owner>`，按标题/id/owner 过滤；Enter 关闭面板后 `void kernel.runCommand(id)`（失败隔离诊断）。`locales/app.yml` 新增 `palette.sectionPlugins`/`palette.pluginCommand`；`terminal/PluginPaletteFixture.tsx` 夹具与 `PaletteUi.test.tsx` 新增 1 项。
- **测试**：全量 `nsh test` **228 项（227 通过 + 1 跳过 release 延迟基准）**；`nsh build` 579.8 KB js / 1.6 MB bytecode / 25 assets。

## 本 session 焦点

- 特性 29 命令贡献接入命令面板（Palette 分组/过滤/执行、标题净化、locale、夹具与 UI 测试）；全量门禁；文档同步；提交推送 `main`。（同 session 前一批：`[keybar]` TOML 配置，commit `f201515`。）

## 关键决策 / 限制

- 插件命令：`Palette` 打开时读取 `listCommands()` 快照，不订阅内核注册变更（当前扩展仅启动期加载；动态安装/卸载刷新随扩展加载批次）；UI slot / events / settings 贡献尚未消费。
- `[keybar]` 小节：`visible` 布尔默认 `true`；`keys` 单行字符串数组 1..12 项、去重、仅九键 id（`esc`/`ctrl`/`tab`/`left`/`up`/`down`/`right`/`minus`/`pipe`），空集报错；未知子 key 忽略；不支持多行 TOML 数组。
- 键位栏隐藏时终端区与 FAB 占满腾出的 34px（FAB 仍相对终端区底部定位）；`touchKeysFor` 对程序化空/未知输入回退默认九键。
- 仍未做：物理键盘接入自动隐藏键位栏（NSH 无检测 API）、键位集编辑器 push 页与写回 TOML（需 `nsh.json` `fs.write` 与安全写回）、双击 Tab 返回/长按/边缘滑返手势；vi 预设/自定义键定义未定案；Web 块历史持久化与远程会话；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。本批默认键位栏渲染未变，未刷新截图。未擅自重装工具链。

## 进度

- **已完成**：特性 29 插件命令接入命令面板（含夹具与 UI 测试）；此前 `[keybar]` TOML 配置（commit `f201515`）；全量门禁；文档同步；commit/push `main`。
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

- 本批修改 `app/terminal/Palette.tsx`、`app/locales/app.yml`、`app/terminal/PaletteUi.test.tsx`；新增 `app/terminal/PluginPaletteFixture.tsx`；文档 README/STATUS/GTD/changelog。
- 测试夹具模式：`open("./PluginPaletteFixture.tsx", DESKTOP)`，夹具预注册 `demo` owner 的 `demo-hello` 命令；`app.type` 是向输入框追加，复用同一打开面板切换查询需先 close 再 `mod+k` 重置 query。
- 关键 API：`kernel.listCommands()` 返回 `{id, owner, title}[]`；`kernel.runCommand(id, args?)` 异步返回 boolean；`palette-row-plugin-<commandId>` 为行 testID。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）与块历史持久化。
3. 特性 29 后续批次：组合内核 Cordis、业务授权/审计命名空间、扩展加载与管理 UI、命令/UI slot 接入命令面板/视图、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、块历史持久化、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（插件命令接入命令面板完成，/handoff save）_
