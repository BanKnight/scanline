# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 活动栏后续：块历史持久化；`nsh check`/`nsh build`/`nsh test` 235 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计持久化、特性 29 首批插件宿主内核与命令面板接入，以及本批 **块历史持久化（跨重启快照）** 已落地 `main`：

- **块历史持久化**：`app/terminal/historyStore.ts` 新增持久化记录模型（100 条 / output 4096 / command 1024 / title 160 / AI 解释 6000 / 512 KiB 上限，不可信 JSON 严格校验与去重）；`session.ts` 增加 `onBlocksChanged`；`workspace.ts` 每会话 `historyKey`、300ms debounce 快照与 dispose/关闭前 flush、异步合并、实时+持久化合并展示、`blockDetailEntry` 统一查询、收藏/删除/AI 解释支持持久化记录与失败警示；`BlockDetail`/`HistoryView` 接入；headless（无 `dataDir`）默认禁用持久化避免测试串扰。
- **测试**：全量 `nsh test` **235 项（234 通过 + 1 跳过 release 延迟基准）**；`nsh build` 597.0 KB js / 1.6 MB bytecode / 25 assets。

## 本 session 焦点

- 块历史持久化（存储模型/不可信输入校验、workspace 生命周期与读回、BlockDetail/HistoryView、6 项单元测试 + 1 项真实 shell 重启 UI 测试）；全量门禁；文档同步；提交推送 `main`。（同 session 前两批：`[keybar]` TOML 配置 `f201515`、插件命令接入命令面板 `f616a7a`。）

## 关键决策 / 限制

- 历史持久化仅快照已完成（`done`）块，运行中块不落盘；持久化 output 截断 4096 字符并标记 `outputTruncated`；`block.id` 使用负数合成 id，面板 id 为 `history-<historyKey>`，不会与 live 面板/审计块 id 冲突。
- 默认持久化：web（NSH Storage）与有 `dataDir` 的原生宿主启用；headless 测试 `process.dataDir === null` 时禁用，防止测试间串扰（探针确认测试环境 `dataDir` 为 null）。
- 异步读在启动期快照已产生时合并：按 `historyKey + sourceBlockId` 去重，id 冲突重编号；实时会话存在时历史视图不展示其持久化副本。
- 存储 JSON 视为不可信：校验版本/数组、负数 id、`historyKey` 正则、正整数 sourceBlockId、origin/decision 枚举、有限时间戳、字段类型；非法/重复丢弃；超量超字节丢最旧。
- 读写失败只置 `historyStorageFailed` 并显示 `history-storage-warning`，内存历史与操作继续可用。
- Web 块历史存 localStorage 明文（按源、5 MB 配额、512 KiB 上限），无 0600 文件保护。
- 仍未做：物理键盘自动隐藏键位栏、键位集编辑器 push 页与写回 TOML（需 `nsh.json` `fs.write` 与安全写回）、双击 Tab 返回/长按/边缘滑返手势；Web 远程会话（WebSocket/SSH）；设置页双栏编辑；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。本批 HistoryView 仅增加失败警示条件分支（失败时可见），默认渲染未变，未刷新截图。未擅自重装工具链。

## 进度

- **已完成**：块历史持久化（提交推送 `main`）；此前插件命令接入命令面板（`f616a7a`）、`[keybar]` TOML 配置（`f201515`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话；特性 29 后续批次；活动栏后续：设置编辑/配置写能力、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批修改 `app/terminal/session.ts`、`app/terminal/workspace.ts`、`app/terminal/BlockDetail.tsx`、`app/terminal/HistoryView.tsx`、`app/locales/app.yml`；新增 `app/terminal/historyStore.ts`、`app/terminal/HistoryStorage.test.tsx`、`app/terminal/HistoryPersistFixture.tsx`、`app/terminal/HistoryUi.test.tsx`；文档 README/STATUS/GTD/changelog。
- 测试夹具模式：`HistoryPersistFixture.tsx` 模块级内存 `HistoryPersistence`，第一次 workspace 捕获真实 shell 块后 `fixture-restart` dispose 并创建新 workspace 读回；`HistoryUi.test.tsx` 通过 `"Open block details: echo PERSISTED"` 按可访问名打开持久化块详情。
- 关键 API：`workspace.historyEntries()`、`workspace.blockDetailEntry(panelId, blockId)`、`workspace.historyStorageFailed`；`historyPanelId(key)` / `historyKeyFromPanelId(panelId)`；`defaultHistoryPersistence()` 在 headless 返回 `null`。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势）、Web 远程会话（SSH/WebSocket）。
3. 特性 29 后续批次：组合内核 Cordis、业务授权/审计命名空间、扩展加载与管理 UI、UI slot/events/settings 接入视图、第一方迁移。
4. 活动栏后续：设置页页内编辑（配置写能力）、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（块历史持久化完成，/handoff save）_

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
