# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（公开 themes 主题注册表与 Palette 动态刷新完成并推送 `main`）

## 一句话状态

HEAD 为 `f4e456c`（特性 29：公开 themes API 与 core 三主题注册、主题选择器/终端/状态栏改由注册表驱动、配置 theme 改为安全 slug、Palette 打开期动态刷新）；全量门禁 `nsh check && nsh build && nsh test` 通过（**491 项：490 通过 + 0 失败 + 1 跳过 release 延迟基准**），`current-settings.png` 与 `current-history.png` 已重采查看。

## 本 session 焦点

- **公开 themes 注册表 + 动态刷新（`f4e456c`）**：
  - `kernel/registry.ts`：新增 `ThemeDef`/`ThemeInfo`/`ThemePaletteInfo`/`ThemeAccent`、`registerTheme`/`themeInfo`/`listThemes` 与 limits（每 owner 8、总 32、label 80、hint 200）；id `^[a-z][a-z0-9-]{0,31}$`，label/hint 支持 `string | locales | () => string`（每次读取净化截断，抛错/非字符串回退 id），可选 palette 16 色 `#RRGGBB` 且 `ansi[0] === background`，`cursorSlot` 0..15 默认 2，`order` 排序；冲突/trusted replace/owner ledger/dispose 回滚/snapshot；`hostApi` 暴露 `themes.register(owner, def, options?)` 走 owner 匹配与 replace 门控。
  - `terminal/crt.ts`：改为 `CORE_CRT_THEME_DEFS`（phosphor 无 palette，amber/ice 带原 16 色）、`themePaletteOverrides`/`themeCursorSpec`/`applyThemeInfo`，保留核心辅助/测试接口。`workspace.ts` 构造时经 `plugins.api.themes.register("core", …)` 注册三核心主题并暴露 `themeList()`/`themeInfo(id)`。
  - `settings/config.ts`：`CrtTheme = string`，theme 解析/写回改为安全 slug（`THEME_ID`/`isThemeId`），错误文案更新。`settings/runtime.ts` 不再直接应用主题（由 TerminalScreen 驱动）。
  - `TerminalScreen.tsx`：`themeInfo` computed 随 `pluginRevision()` 刷新并回退 phosphor，`effect` + `setTimeout(..., 0)` 调 `applyThemeInfo` 应用 palette，光标用 `cursorSlot`，状态栏传注册表标签。`SettingsView.tsx` 主题选择器/摘要读取 `workspace.themeList()`（含扩展主题，随 `pluginRevision()` 刷新），预览 accent 由 `ThemeAccent` 映射。`StatusBar.tsx` 接收 `themeLabel` 并保留回退。`Palette.tsx` 的 `built` computed 读取 `workspace.pluginRevision()`，打开期间插件命令注册/注销即时刷新。
  - 测试：`kernel/Kernel.test.tsx` 新增主题校验/provider/规范化/冲突/replace 回滚/dispose 用例（20 项）；`terminal/SettingsExtensionFixture.tsx` 注册 `nsh-neon` 扩展主题；`terminal/SettingsExtensionUi.test.tsx` 7 项；`terminal/PluginPaletteFixture.tsx` + `PaletteUi.test.tsx` 打开期动态刷新；`settings/Config.test.tsx`、`ConfigEdit.test.tsx`、`RuntimeEdit.test.tsx` 更新 slug 校验断言。
  - reviewer：code/security reviewer 各两次调用均 API `unexpected EOF` 中止，已人工复核无阻断（记录于 changelog）。
  - 测试档位：迭代 `fast`；提交前 `normal`（491 项约 1m34s）；稳健档 `robust` 未跑（本批非里程碑出口）。

## 关键决策 / 限制

- 主题是公开扩展点：第一方三套核心主题与扩展主题同走 `plugins.api.themes.register`；扩展主题 palette 仅覆盖终端 surface（`term`）与 ANSI 16 色，不重映射 chrome/扫描线/光标形状；`palette` 可省略，`cursorSlot` 默认 2；配置中的扩展主题若未加载回退 phosphor，设置/状态栏回退原始 id。
- 配置 `theme` 只接受安全 slug（小写字母开头、小写字母/数字/连字符、≤32 字符），不再固定三值。
- Palette 通过 `workspace.pluginRevision()` 响应内核变更；UI 中不要在 effect 内直接写 signal（应用主题/延迟注册用 `setTimeout(..., 0)`）。
- 测试档位：堆特性阶段默认 `fast` + 目标 UI 测试；推送 `main` 前必须 `normal` 全过；里程碑出口/发布前 `robust`。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新（HEAD `f4e456c`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。
- 定向测试：`nsh test terminal/SettingsExtensionUi.test.tsx terminal/PaletteUi.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）。
- reviewer API 偶发 `unexpected EOF` / connection reset（本 session code/security reviewer 多次失败）；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余业务命名空间敏感写或其余第一方功能迁移到公开 API（sessions/terminals 等候选待评估）。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 18:32 · 触发原因：公开 themes 主题注册表与 Palette 动态刷新推送后收尾（/handoff save）_
