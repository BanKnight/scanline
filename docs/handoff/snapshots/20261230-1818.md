# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 第二步：移动命令面板底部 sheet + Web 信任/审计经 NSH Storage 持久化完成；`nsh check`/`nsh build`/`nsh test` 205 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器及本批 **移动命令面板底部 sheet + Web 信任/审计持久化** 已落地 `main`：

- **移动命令面板**：`terminal/Palette.tsx` 在 Android 下改为全宽底部 sheet（贴底、`rounded-t-[20px]`、上边框、`px-3.5 pb-3.5 pt-3`）；44px `TextField size="lg"`、44px `IconButton`（`ui/IconButton.tsx` 移动自动 44px）、结果行 `min-h-[44px] px-3 py-2`；隐藏 `mod+k` 键帽与 `palette.navigateHint`；桌面不变。
- **Web 信任/审计持久化**：`terminal/trustStorage.ts`（`NATIVE_TRUST_PERSISTENCE` / `STORAGE_TRUST_PERSISTENCE` / `defaultTrustPersistence()`）；Web 用 NSH `Storage`（键 `scanline.trust.rules.json` / `scanline.trust.audit.json`，512 KiB 单文件上限，`Storage.on("change")` 跨标签页同步）；`workspace.ts` 支持异步读合并、他页变更应用、写失败 `trustStorageFailed` 警示；`TrustRules.tsx` 的 `trust-rules-web-note` 改为站点存储说明 + 新增 `trust-rules-storage-warning`。
- **测试**：`terminal/TrustStorage.test.tsx` 7 项、`terminal/MobileLayout.test.tsx` 9 项；全量 `nsh test` **205 项（204 通过 + 1 跳过 release 延迟基准）**。

## 本 session 焦点

- 实现移动命令面板底部 sheet 与 Web 信任/审计持久化；security-reviewer 审查并按 2 阻塞 + 3 建议全部修复（跨标签页撤销传播、写失败警示、异步读合并、512 KiB 上限、文档边界）；code/design reviewer 两次 API `unexpected EOF` 未产出报告，已人工复核 diff；更新 README/DESIGN/STATUS/GTD/changelog/handoff；提交推送 `main`。

## 关键决策 / 限制

- **Web 信任存储**：`Storage` 按源、5 MB 配额、明文（同源脚本/其他标签页可读），非原生 0600 私有文件；审计非防篡改；清除站点数据即清空；`TrustRules` 有站点存储说明，写失败有警示条。
- **跨标签页**：`Storage.on("change")` 他页写入/清除立即应用到内存并清 dirty，避免陈旧标签页回写复活已撤销规则；写失败不自动重试（dirty 保留至下次变更/dispose）。
- **移动 sheet 偏差**：顶部 20px 圆角为 `palette-mobile.html` 字面量（无 radius token）；桌面 Palette 分支未变。
- **仍未做**：物理键盘自动隐藏键位栏、键位集编辑器/TOML 键位集配置、双击 Tab 回根/长按/边缘滑返手势；`TerminalRef.clearInput()` 未接入 `sendTouchKey`；Web 块历史持久化与远程会话；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留上一批 20 GTK + 1 Web 截图。未擅自重装工具链。

## 进度

- **已完成**：移动命令面板底部 sheet；Web 信任/审计 NSH Storage 持久化（含安全加固）；测试与全量门禁；文档同步；commit/push `main`。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话/块历史持久化、特性 29 微内核插件化；活动栏后续：设置编辑/配置写能力、块历史持久化、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。

## 易丢的关键上下文

- 工作树在本次提交后应为干净；本批新增 `app/terminal/trustStorage.ts`、`app/terminal/TrustStorage.test.tsx`；移动测试新增 `android command palette opens as a bottom sheet with touch rows`。
- `Storage.on("change")` 不回调自身写入；`StorageChangeEvent.key`/`value` 可为 null（清除全部/删除键）。
- 权限/安全：`rules.webStorageNote` 与 `rules.storageFailed` 文案在 `locales/app.yml`；`TrustRules` 测试选择器 `trust-rules-web-note`、`trust-rules-storage-warning`。

## 下一步

1. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
2. 按 `docs/gtd/next-actions.md`「M4 第二步 · 平台铺开收尾」：macOS/zsh、Android APK/真机与未映射细节（物理键盘隐藏键位栏、键位集编辑器/TOML、触控手势）、Web 远程会话（SSH/WebSocket）与块历史持久化。
3. 特性 29 微内核 + 全插件化（ADR 0001/0002）。
4. 活动栏后续：设置页页内编辑（配置写能力）、块历史持久化、主机库/密钥库（特性 26）。
5. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（移动命令面板底部 sheet + Web 信任持久化完成，/handoff save）_
