# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-03（Nex 调研建议 4 自定义主题与导入完成并推送 `main`）

## 一句话状态

HEAD 为 `16765b1`（`feat(m4): custom theme editor with theme import (Nex suggestion 4)`）；正常档全量 `nsh check && nsh build && ./test-tier.sh normal` 通过（**604 项：603 通过 + 0 失败 + 1 跳过 release 延迟基准**，约 2m6s）；`themeImport.test.ts` 7 项、`themeStorage.test.ts` 8 项、`ThemeEditor.test.tsx` 6 项全过；GTK 截图 47 张 + Web 1 张（共 48 张），`docs/screenshots/current-settings.png` 已重拍、`docs/screenshots/current-theme-editor.png` 新增并查看。

## 本 session 焦点

- **Nex 调研建议 4（`16765b1`）**：主题导入与 ThemeEditor。
  - `terminal/themeImport.ts`：`.itermcolors`/Xresources/JSON（含 Scanline/嵌套/Windows Terminal）/纯文本 `.theme` 解析；64 KiB UTF-8 字节上限先于解析（导出 `utf8ByteLength`）；颜色归一为大写 `#RRGGBB` 且 ANSI 0 固定为背景；`sanitizeThemeLabel`；细分错误类型。
  - `terminal/themeStorage.ts`：`MAX_CUSTOM_THEMES = KERNEL_LIMITS.themesPerOwner`（8）、32 KiB UTF-8 存储上限；`ThemeEditorSeed` 移至此处；`STORAGE_THEME_PERSISTENCE` 原生/Web 用 NSH `Storage`，无 `dataDir` 时内存（可注入）；`parseCustomThemes`/`serializeCustomThemes`/`normalizeCustomPalette`/`isValidCustomThemeId`/`customThemeIdFor`。
  - `terminal/workspace.ts`：`themeEditorSeed`/`themeEditorConfirmDelete`/`themeApplyFailed` 与 `openThemeEditor`/`closeThemeEditor`；纳入 `modalOpen`、`transientHostOverlayOpen`、`popPushView`、`handleBack`（先取消删除确认）、`closePushViews`、`setView`、`dispose`；`scanline.themes` owner `trusted: false`；`saveCustomTheme` 光标槽独立错误 `cursor`；持久化状态机 `themeLoadDone`/`themeModified`/`themeReadFailed`/`themeWriteQueued`（读未完成排队、读失败不覆盖写、编辑合并、同名 id 新唯一 id 保留、写串行 `themeWriteTail`）。
  - `terminal/ThemeEditor.tsx`：根层 `ThemeEditorOverlay`（create/edit/import 标题、`zIndex 25`、`term` 0.45 遮罩）；预览含强调色 prompt、光标槽块、ANSI/256/真彩示例行、16 色板、`scanlineOverlayGradient`；`ColorField` 与 `Select` 共用 `size`（compact `lg` 44px）与 `onSubmit`；名称 `autoFocus`；错误条在 Scroll 外 `role="alert"`；删除确认 `role="alertdialog"` + `bg-danger/10` + warning 图标；Esc 先取消确认再关闭；`newCustomThemeSeed`。
  - `terminal/SettingsView.tsx` + `ui/Select.tsx` + `terminal/TerminalScreen.tsx` + `locales/app.yml`：外观组 `Create theme` / `Import third-party palette` 行；导入解析后打开编辑器 `import` 模式试穿，Save 才注册并写 `appearance.theme`；导入错误/存储/应用失败 banner（`role`/live region/`text-warning-text`）；插件页过滤 `scanline.themes`；`SettingButtonRow` `touch` 44px；`Select` 新增 `size`；`applyThemeChoice` 写配置失败置 `themeApplyFailed`；`TerminalScreen` 根层挂载并接入 Esc 守卫；新增文案 `themeEditorTitleImport`、`themeErrorCursor`、`themeApplyFailed`，删死键 `settings.themeEdit`。
  - 测试与截图：新增 21 项（7+8+6），含导入试穿（保存前无存储/配置变化）、compact 44px 布局、Android 返回关闭编辑器且先取消删除确认、配置写失败警告、插件页隐藏内部 owner、异步读取合并竞态两场景；新增夹具 `ThemeEditorFixture.tsx`/`ThemeStoreErrorFixture.tsx`/`ThemeApplyErrorFixture.tsx`；`current-settings.png`、`current-history.png` 重拍查看，`current-theme-editor.png` 新增查看；`app/DESIGN.md`、`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md`、`docs/screenshots/README.md` 已同步。
- **三份 reviewer（design / code / security）发现均已修复**：导入试穿、预览补齐、compact 44px、编辑器状态收归 workspace/返回/安全浮层互斥、错误/警告可达性、键盘焦点（名称自动聚焦 + Enter 提交 + 删除 alertdialog）、删除确认样式、插件页过滤、异步读取竞态/读失败覆盖写/dispose 守卫、配置写失败提示、UTF-8 字节与上限、死键/raw hex/文案清理。完整逐条见 `docs/changelog.md` 本批条目。

## 关键决策 / 限制

- 主题导入必须先经 ThemeEditor 试穿确认；Save 才写 `scanline.themes` 存储并应用 `appearance.theme`；取消/Esc/返回丢弃草稿。
- `scanline.themes` 是内部主题持久化 owner（`trusted: false`），不出现在插件页；每 owner 8 / 全局 32 由内核限制，自定义存储另有 32 KiB UTF-8 上限。
- 读失败后禁止覆盖写并保留 `settings-theme-storage-warning`；写配置失败与存储失败分离提示（`settings-theme-apply-warning`）。
- 自定义主题与扩展主题一致：只覆盖终端 surface/ANSI 16 色/光标槽；强调色是元数据，仅驱动编辑器预览 prompt（chrome/扫描线重映射仍待 token 支持）；无 `dataDir` 的 headless 运行主题仅会话内保存；完整 focus trap/焦点归还留待后续。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权）。

## 进度

- **已完成并推送 `main`**：特性 29 各批、`ai.explain`、`transports.requestRule`、Nex 建议 1（`16c8652`）、建议 2（`b985418`）、建议 3（`87c7133`）、建议 4（HEAD `16765b1`）。
- **待办**：见 `docs/gtd/next-actions.md` 第 72–73 行；下一步 Nex 建议 6（隔离数据目录行为测试与 demo 夹具）→ 建议 7（交互细节）；建议 5/8 待用户裁决。

## 阻塞 / 风险 / 环境坑

- 快速档：`cd /home/deploy/workspace/scanline/app && export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc && export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin" && ./test-tier.sh fast [目标 UI 测试文件]`；正常档 `./test-tier.sh normal`（当前 604 项约 2m6s）；稳健档 `./test-tier.sh robust`（含 GTK Capture）。
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<name>"`。
- 测试怪癖：QuickJS `Map.get` 约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；Android 返回用 `app.back()`；`layout()` 仅用于带 testID 的节点（TextField 的 testID 在内部 Input 上，需在外层容器另设 testID 才能量高度）；`horizontalSizeClass() === "compact"` 与 `platform: "android"` fixture 需 `testSupport.open`；effect 内写 signal 触发 NSH 告警（用 `setTimeout(..., 0)`）；reviewer API 偶发 524 超时，中止时人工复核并在 changelog 如实记录。
- 工作区仍有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为 dev-only 占位私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按 GTD 推进 Nex 调研建议 6：隔离数据目录行为测试与 demo 夹具（先读 `docs/gtd/next-actions.md` 与 `docs/research/nex-analysis.md`）。
2. 之后建议 7（交互细节）；建议 5、8 待用户裁决；平台铺开收尾与 RDP 排期等待用户裁决；发布前公钥替换与 Windows 真机验收/打包。

_最后更新：2027-01-03 04:46 · 触发原因：Nex 建议 4 推送后收尾（/handoff save）_
