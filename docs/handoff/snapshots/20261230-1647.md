# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 设计补全：48px 活动栏与块历史/设置/主机库视图实现、门禁、截图、文档与提交推送完成；下一步 M4 第二步平台铺开 macOS + Linux → Web → Android，由 `scanline-f7` 并行负责 Web target）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C 与 M4 Beta 特性 20/21/23 已落地 `main`。本次补齐设计规格 §3 的 48px 应用级活动栏与目标视图并提交推送 `main`：

- `terminal/ActivityRail.tsx`：标题栏与状态栏之间的 48px 全高导航（`--rail-w`），四项与移动 Tab Bar 同名同图标同序（终端 / 主机库 / 块历史 / 设置；新增 `server`/`sliders` 图标）；`nsh/base` Button + 可访问名称 + `selected`；激活 `bg-tint` + 主色、未激活 `ink-3`（原型 `ink-4` 无 token）；悬停 `bg-tint`、焦点环、120ms 背景/透明度过渡与 `active:scale-95`（reduced motion 关闭）。
- `terminal/workspace.ts`：`AppView`/`HistoryEntry`、`view` signal、`setView`（切走关闭临时浮层；全局审批或粘贴确认时拒绝切走；终端保持挂载 `visibility: hidden` 且 `readOnly`；激活的非终端项再点 pop push 视图；回终端重新聚焦）、`historyEntries(limit=100)`（每会话去重、`layout()`/`blocksRevision()` 驱动、按 `executedAt ?? startedAt` 倒序）、`scheduleRefocus` 仅在终端视图生效。
- `terminal/HistoryView.tsx`：跨存活会话块历史（计数、搜索命令/输出/会话、会话筛选 Menu、全部/成功/失败/收藏 chips、块卡、空库/无结果两态与 CTA、复制、块详情 push）。
- `terminal/HostsView.tsx`：主机库 v1.0 诚实引导态（打开终端 CTA）。
- `terminal/SettingsView.tsx`：单列只读 `AppConfig` 实时摘要 + 配置路径（随 `scanline.toml` 热重载更新；双栏导航与页内编辑推迟）。
- `terminal/TerminalScreen.tsx`：活动栏布局；非终端视图下应用级快捷键/ghost/粘贴/窗格标签导航/agent 窗格 Esc 全部停用；视图根 Esc 回终端；`BlockDetail`/`TrustRules` push 视图 `left-(--rail-w)`。
- 测试：新增 `terminal/RailUi.test.tsx` 4 项（活动栏/视图切换/会话保持、块历史搜索/筛选/详情 push/返回、会话筛选 Menu、compact、zh-CN）；既有终端测试改用 `id:terminal` 选择器避开与活动栏可访问名冲突。
- 门禁：`nsh check` 通过；`nsh build` 无 warning（513.2 KB js / 1.4 MB bytecode / 25 assets）；`nsh test` **187 项（186 通过 + 1 跳过）**；`.visual/Capture.test.tsx` 14 项，20 张 GTK 截图刷新并查看（新增 `current-history.png`、`current-settings.png`）。

## 关键实现裁决 / 限制

- **活动栏与视图**：终端工作区始终挂载，切走以 `visibility: hidden` 隐藏（保留布局与 PTY 尺寸）；`scheduleRefocus` 加视图门控，避免在历史视图删除块后把焦点还给隐藏终端；非终端视图下 `Terminal` `readOnly`。
- **块历史**：仅覆盖本次运行期间仍存活的会话块（块不落盘，内存）；按 `panelId:blockId` 作 key，上限 100 条；搜索命令/输出/会话标题，不按 cwd（块无 cwd 字段）；会话筛选按 `panelId`。
- **设置视图**：只读实时摘要；编辑仍通过 `scanline.toml`（无配置写 capability），双栏分组导航与页内编辑留待后续。
- **主机库**：特性 26（v1.0）前的引导态，不提供死控件。
- **既有特性 20/21/23 限制**：仍见 `app/README.md`、`app/DESIGN.md` 与 `docs/STATUS.md`（agent 占用前台 PTY 的 ask 通道、agent 状态仅内存、扫描线在 amber/ice 共用黑色 `shadow-color` 等）。

## 验证与操作坑

- 日常行为验证用 `nsh test`（不要加 `--target linux --headless`，否则 GTK host 下 Terminal sink `app.type` 会被 covered）。
- 测试选择器：活动栏按钮可访问名与终端窗格同为 `Terminal`/`终端`，用 `id:terminal`（及 `id:terminal-2`…）定位终端，避免 `label:Terminal` 歧义。
- 截图：`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（14 项、20 张 PNG；可用 `--filter` 单独重拍）。截图仅证明 Linux GTK 宿主渲染。
- 共享工作树有另一会话 `scanline-f7` 在改 M4 Web/target（`ext/scanline-native/*`、`terminal/session.ts`、`terminal/transport.ts`）：本会话提交时只 `git add` 自己文件，未触碰对方改动；共享 cargo 构建锁（`/home/deploy/.cargo/targets/scanline-b2d7b5cc`）会在并发构建时互相阻塞，需先协调。
- 当前 Linux 根分区余量有限，Rust 编译前检查磁盘；不得修改共享 cgroup 限制。

## 本 session 已完成（M4 设计补全：活动栏与视图）

- 实现：上述文件；`app/locales/app.yml` 新增 `rail.*`/`history.*`/`hosts.*`/`settings.*`（en/zh-CN）。
- 测试：`RailUi.test.tsx` 4 项；修复既有测试因可访问名冲突的 14 项失败（选择器改 `id:terminal` / pane 计数）。
- 门禁：`nsh check`、`nsh build`（513.2 KB js / 1.4 MB bytecode / 25 assets）、`nsh test` 187 项（186 通过 + 1 跳过）。
- 截图：20 张 GTK 截图刷新并查看（新增 `current-history.png`、`current-settings.png`）。
- 文档：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/changelog.md`、本文件。
- 已 commit/push `main`。

## 下一步

1. 按路线图进入 M4 第二步「平台铺开」：macOS + Linux → Web → Android（`scanline-f7` 已负责 Web target 的 `scanline-native` wasm 桩与 `terminal/transport.ts` 接缝；本会话可协助验证、补文档/测试或推进下一项）。
2. 活动栏后续（已记 `docs/gtd/next-actions.md`）：设置页双栏导航与页内编辑（配置写能力）、块历史持久化（块落盘）、主机库/密钥库（特性 26）。
3. 发布前再议：Windows 真机验收与打包、app id、第三方 agent 占用前台 PTY 的 ask 通道方案。

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
