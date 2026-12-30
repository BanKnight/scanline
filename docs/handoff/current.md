# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（活动栏后续第十批：Android §7.6 键位集编辑器 push 页 + 写回联动；`nsh check`/`nsh build`/`nsh test` 273 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计/块历史持久化、特性 29 宿主内核/命令面板/组合内核/业务授权原语/扩展管理/UI slot 与 observe-only 事件、八个业务命名空间只读授权接入、配置写回基础与本批**键位集编辑器（预设/预览/拖拽排序/添加/保存写回）**已落地 `main`：

- **键位集编辑器（本批）**：`app/settings/config.ts` 扩展 `KEYBAR_KEY_IDS` 至 19 键并拆出 `DEFAULT_KEYBAR_KEYS`（9 键）/`VI_KEYBAR_KEYS`（10 键）/`KeybarPreset`/`keybarPresetFor`；`app/terminal/KeybarEditor.tsx`（新）提供默认/vi/自定义预设、实时预览横滚、键位行移除（≥1）/拖拽排序、符号面板添加（≤12 槽，满槽禁用提示）、固定保存区（saving/saved/error，错误净化截断 200）；`workspace.ts` 新增 `keybarEditorOpen`/`keybarEditorOrigin`/`openKeybarEditor`/`closeKeybarEditor`/`saveKeybar` 与可注入 `keybarSave`（默认 `saveKeybarConfig`），并入 push 关闭、视图切换与 `sendTouchKey` 门控；`MobileKeyBar.tsx` 补齐 19 键字节/Ctrl 映射、长按键帽/键位栏入口（键帽改为支持 `onLongPress` 的 View）；`MobileAppBar.tsx`/`SettingsView.tsx`/`TerminalScreen.tsx` 接线标题/返回/设置入口/摘要/门控；en/zh-CN 文案。
- **配置写回基础（第九批）**：`updateKeybarToml` + `saveKeybarConfig`（串行队列、解析预检、同目录临时文件 + rename 原子写、`lstat` 校验、live `appConfig` 更新）；`nsh.json` `fs.write` 授权 `${dataDir}`。
- **只读状态命名空间（第八批）**：`terminals.status` / `transports.status` / `ai.status` / `plugins.list`。
- **授权命名空间（第六/七批）**：`sessions.list`、`blocks.recent`、`trust.rules`、`audit.recent`。
- **测试**：全量 `nsh test` **273 项（272 通过 + 1 跳过 release 延迟基准）**；`nsh build` 676.8 KB js / 1.8 MB bytecode / 25 assets。

## 本 session 焦点

- 活动栏后续第十批键位集编辑器（`settings/config.ts`、`terminal/MobileKeyBar.tsx`、`terminal/KeybarEditor.tsx`、`terminal/KeybarEditorFixture.tsx`、`terminal/workspace.ts`、`terminal/MobileAppBar.tsx`、`terminal/SettingsView.tsx`、`terminal/TerminalScreen.tsx`、`locales/app.yml`、`terminal/MobileLayout.test.tsx`、`settings/Config.test.tsx`、文档与 handoff）；全量门禁；提交推送 `main`。（第九批配置写回基础见 `b3fa74e`。）

## 关键决策 / 限制

- 键位 id 白名单扩至 19 键；默认配置仍 9 键；vi 预设 10 键；`keybarPresetFor` 顺序严格匹配（仅顺序不同也视为 custom）；上限仍 12 槽。
- 编辑器为 push 覆盖层（内容区 `absolute inset-0`，应用栏 + 状态条 + Tab Bar 保留），从终端键位栏长按或设置›终端「键位集」行进入；返回按来源回终端或设置；保存只写 `[keybar]` 表，`visible` 保持当前配置值。
- **拖拽排序**：拖动到后面的行插到其后、拖动到前面的行插到其前（保证最后槽可达）；headless 已用 `app.drag` 覆盖。
- **仍未做**：物理键盘自动隐藏键位栏、触控手势（双击 Tab 返回/长按块选择/边缘滑返/上滑草稿/双指捏合字号）；Web 远程会话（WebSocket/SSH）；特性 29 业务命名空间写/执行审批链路、NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI/settings 消费/第一方迁移；设置页双栏分组与其余页内编辑 UI；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留 20 GTK + 1 Web 截图。本批移动端编辑器仅有 headless 行为验证，未刷新 GTK 截图。未擅自重装工具链。
- **reviewer 环境**：code/design reviewer 本批均因 API `unexpected EOF` 中止，已人工复核（发现并修正拖拽向后放置语义、补自动化拖拽测试）。

## 进度

- **已完成**：Android §7.6 键位集编辑器（提交推送 `main`，第十批）；此前第九批配置写回基础（`b3fa74e`）、第八批只读状态命名空间（`dd95825`）、第七批 trust/audit（`566005c`）、第六批 sessions/blocks（`219e1d5`）、第五批 UI slot/events（`196da8f`）、扩展管理（`4337984`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：物理键盘隐藏键位栏、触控手势、macOS/zsh、Android APK/真机、Web 远程会话；特性 29 后续：业务命名空间写/执行审批链路、NSH 磁盘加载/`nshpkg`/插件管理 UI、settings 消费、第一方迁移；活动栏后续：设置页双栏与其余编辑 UI、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。

## 易丢的关键上下文

- 本批扩展 `app/settings/config.ts`（19 键/`DEFAULT_KEYBAR_KEYS`/`VI_KEYBAR_KEYS`/`KeybarPreset`/`keybarPresetFor`）、`app/terminal/MobileKeyBar.tsx`（`EXTRA_TOUCH_KEYS`/`TOUCH_KEY_DEFS`/长按入口）、新增 `app/terminal/KeybarEditor.tsx` 与 `app/terminal/KeybarEditorFixture.tsx`、`app/terminal/workspace.ts`（`keybarEditorOpen`/`keybarEditorOrigin`/`openKeybarEditor`/`closeKeybarEditor`/`saveKeybar`/`keybarSave`）。
- 关键 API：`workspace.saveKeybar(keybar) => Promise<{ ok, error? }>`；`app.drag(source, target, { hold: 600 })` 可测拖拽；`app.longPress("id:mobile-key-esc")` 可开编辑器。

## 下一步

1. 平台铺开收尾 · Android §7.6 未映射细节：物理键盘自动隐藏键位栏（先查 NSH `inputModality()` 语义与硬件键盘边界，避免软键盘误隐藏）；触控手势（双击 Tab 弹出 push 栈、边缘左滑返回、长按块选择模式、上滑输入行草稿、双指捏合字号档位；评估 `PanResponder`/`onPanStart`/`PressEvent.clickCount`）；补 headless 测试与 DESIGN 动效清单。
2. 特性 29 后续：业务命名空间敏感写/执行操作接入审批与信任审计链路、NSH `Extensions` 磁盘加载（`Extensions.activate(api)` / `updates::extensions_to_run` / `${dataDir}`）、`nshpkg` 签名安装/升级回滚、插件管理 UI（需先定案 §3.4 探索稿）、settings 贡献接入设置页、第一方迁移。
3. 活动栏后续：设置页双栏分组导航与其余字段页内编辑 UI、主机库/密钥库（特性 26）。
4. 平台铺开其余：Web 远程会话（SSH/WebSocket）、macOS/zsh 复核、Android APK 构建/真机验证（需 SDK/JDK/NDK）。
5. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
6. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（Android §7.6 键位集编辑器完成，/handoff save）_
