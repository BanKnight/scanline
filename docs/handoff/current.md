# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-28（M2 Alpha B：code-reviewer 修复与定向复核完成，reviewer 确认无阻塞问题；`nsh test` 102 项 101 通过 + 1 跳过基准；分支 `feat/m2-alpha-b` 未提交；待整理汇报并请求提交确认）

## 一句话状态

Harness、ADR 0001/0002、官方 `nsh` skill、`dev-loop` 与 M0 Linux 验证均已落地；Windows 真机实测延后到发布前再议（2026-12-27 用户裁决）。M1 终端壳层第一片与 P0 余项已合并 `main` 并 push（`e64ab0d`）。当前处于 M2 Alpha B（分支 `feat/m2-alpha-b`，按用户「不间断开发里程碑」连续推进）：已完成特性 12 命令块核心适配层（`terminal/blocks.ts`、`terminal/pump.ts`）、bash OSC 133 集成与安全写 rc（`terminal/shell.ts`、Rust `ShellIntegration.writeBashRc`）、security-reviewer 6 项结论加固、M1 遗留 perf/design 修复、特性 10 标签 + 分屏、特性 11 回滚搜索，特性 13 命令块 UI + 多行粘贴确认浮层（`blockView.ts`、`BlocksPanel.tsx`、`PasteConfirm.tsx`、`workspace.ts`/`session.ts`/`blocks.ts`/`TerminalScreen.tsx`、`ui/Button` term-ghost/term-brand、图标 blocks/copy/rerun/sparkles、i18n `blocks.*`/`paste.*`），特性 19 CRT 主题族与光标收口（`crt.ts` 导出 `crtThemeOverrides`/`crtCursorSpec`，`TerminalScreen` 绑身份槽 `cursorClass` + `cursorBlink` accessor，`Crt.test.tsx`），security/design reviewer 修复（新增 `terminal/safeText.ts` 净化块卡/粘贴/复制文本；块重跑改走 `PasteConfirm` 重跑确认并拒绝多行/控制/bidi/零宽命令；`Button` `text-on-accent`、`Menu` 默认缓动、块卡间距对齐原型、块抽屉按钮 `selected` + `blocks.close`），以及 perf-reviewer 修复（有界块标题/预览/命令显示、BlockStore 稳定对象缓存、TextField 小 chunk 合并、搜索逐行扫描与 `searchLines` 缓存、重跑预览 4096 上限、发送队列背压重试）和 code-reviewer 16 项修复（bash 集成 D→用户钩子→A/数组兼容/失败重试、浮层互斥与 `scheduleRefocus` 延后焦点、`encodePaste` 不可见标记与代理对裁切、搜索正则 2 KiB/50ms 预算、退出发送守卫、`visibleCount`/`50+` 计数、Rust fd chmod/非 UTF-8 重写）；`nsh check` / `nsh build`（无 warning）/ `nsh test` **102 项（101 通过 + 1 跳过 release 延迟基准；12 Rust + 90 TS）**通过；`docs/screenshots/` 为十张清洁 GTK 截图（light/dark/compact/zh-CN/amber/ice/split/search/blocks/paste-confirm）。M2 改动尚未提交；app id 仍为占位 `com.example.scanline`。

## 本 session 焦点

- **code-reviewer 修复（本轮完成）**：
  - `app/terminal/shell.ts`：`createBashRcLoader` 经 `Promise.resolve().then(...).catch` + identity guard 缓存 rc 路径，失败（含同步 throw）重置缓存供下一会话重试，成功 `null` 也缓存；`BASH_INTEGRATION_RC` 先发 `D;<ec>`、再以 `(exit "$ec")` 恢复 `$?` 运行用户标量/数组 `PROMPT_COMMAND`、最后发 `A` + prompt `B`，并在 wrapper 赋值前 `unset PROMPT_COMMAND` 防数组类型残留覆盖 B 标记；`BlocksFixture.tsx` 写入数组 `PROMPT_COMMAND` 并在 `Blocks.test.tsx` 断言 prompt 隔离与输出不含 USER_PROMPT。
  - `app/terminal/safeText.ts`：新增 `stripInvisibleMarks`（仅去 bidi/隔离/行分隔符/零宽/BOM，供 `encodePaste` 与预览一致）、`clipTextEnd`、`clipTextRange`（防切断代理对）；`paste.ts`/`blockView.ts`/`search.ts` 裁切改用这些 helper。
  - `app/terminal/search.ts`：正则模式单行上限 2 KiB，每 256 行检查 50ms 墙钟预算并标 `truncated`；`matchPreviewFromLines` 将 `\r` 原地压成空格保持偏移；单次 `exec` 回溯仍为残余。
  - `app/terminal/workspace.ts`：`requestPaste` 在 `Clipboard.readText()` 前后都拒绝搜索/已有确认层并复查面板存在；`rerunBlock` 搜索打开时拒绝；`confirmPaste`/`confirmRerun`/`cancelPaste` 改用 `scheduleRefocus` 下一 tick 复查状态后归还焦点（`confirmRerun` 失败也恢复）；`newTab` 分屏失败回滚 `forgetPanel`；`closePane` 非焦点窗格关闭时保留焦点并设其所在合并组 active tab。
  - `app/terminal/session.ts`：`acceptsInput()` 排除 stopped/exited/failed，`send`/`drainSend`/重试回调/`watchExit` 清定时器与 pending，退出后不再重试。
  - `app/terminal/blocks.ts` + `BlocksPanel.tsx`：删除 `MAX_CSI`/`csiLength` 死状态；新增 `BlockStore.visibleCount`/`session.visibleBlockCount()`，抽屉取最近 50 可见块并以总数显示计数（>50 为 `50+`）。
  - `app/ext/scanline-native/src/shell.rs`：已有 rc 的 chmod 改为 fd 上 `file.set_permissions`（避免路径 TOCTOU），读取改 `read_to_end` 按字节比较，非 UTF-8 视为不匹配原子重写；新增 Rust 单测。
  - **定向复核追加修复（2 项）**：`ensure_private_dir` 权限判断由 `mode & 0o022` 改为 `mode & 0o777 != 0o700`（`0755` 目录也会收紧到 `0700`；测试覆盖 0o777/0o755）；`safeText.ts` 的共享不可见字符集合补入 ALM U+061C 与 U+2060–2064（`BlockView.test.tsx` 增加净化/`isRerunAllowed`/`encodePaste` 断言）。（此前 code-reviewer 原会话及新会话多次因 API EOF/连接重置中断，最终以窄范围 reviewer 拿到结果并修复两处；已再次请其确认。）
  - 测试：新增 `Shell.test.tsx` 2 项、`PasteConfirmUi.test.tsx` 搜索/粘贴互斥 1 项、`Workspace.test.tsx` 非焦点关窗格 1 项，追加 `Blocks.test.tsx` 数组 PROMPT_COMMAND 断言、`BlockView.test.tsx` 代理对/不可见标记（含 ALM/U+2060–2064）断言、Rust 非 UTF-8 重写与目录 0755/0777 收紧测试；`nsh check` 通过、`nsh build` 无 warning（193.6 KB js / 429.6 KB bytecode / 11 assets）、`nsh test` 102 项（101 通过 + 1 跳过，30.3s）；无可见 UI 改动，10 张截图保持最新。
  - 文档：`app/README.md`、`app/DESIGN.md`、`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、本文件。
- **perf-reviewer 修复（上一轮完成）**：
  - `app/terminal/blockView.ts`：`MAX_BLOCK_COMMAND_CHARS=4096`、`TITLE_SCAN_CHARS=4096`、`PREVIEW_SCAN_CHARS=64 KiB`；`blockTitle` 仅扫前 4 KiB 逐行找首个非空行并手扫前两词；`blockOutputPreview` 改为单遍有界扫描（最多 64 KiB 原始输入、2 行/240 字符即停、CRLF 归一、过滤控制/bidi/零宽/BOM、保留 Tab）；新增 `blockCommandDisplay`（4096 字符上限 + `…`）。
  - `BlocksPanel.tsx`：展示用 `blockCommandDisplay`/`blockOutputPreview`，不再 eager 清洗完整 command/output；`hasOutput` 由预览非空判断；Copy/Copy output 点击时 `sanitizeMultilineText` 原始字段；Rerun 传原始 command（由 `workspace.rerunBlock`/`session.rerun` 校验）。
  - `blocks.ts`：`BlockSlot.cache` 缓存物化 `CommandBlock`（append/finalize/B/C/finish 时失效），`recentBlocks` 对未变化 done 块返回稳定引用；`TextField.pushPart` 合并小 chunk（`FIELD_MERGE_CHARS=8*1024`、`FIELD_MAX_PARTS=64`）。
  - `search.ts`/`workspace.ts`：`findMatches` 改用 `indexOf("\n")` 逐行扫描、在总/单行上限处截断不预拆全文；新增 `splitSearchLines`（仅 `MAX_SEARCH_TEXT_CHARS + MAX_SEARCH_LINE_CHARS` 窗口）与 `matchPreviewFromLines`，`workspace` 缓存 `searchLines` 并移除 `searchText`；`matchPreview` 保留兼容。
  - `workspace.ts`/`PasteConfirm.tsx`：`MAX_RERUN_CONFIRM_CHARS=4096`；`rerunBlock` 只对前 4096 字符 `sanitizeInlineText` + `…`，完整命令保留 `pendingRerun`；`PasteConfirm` 直接绑定已净化信号，不再每次渲染二次清洗。
  - `paste.ts`/`session.ts`：`encodePaste` 无换行/`~`/控制字符时跳过对应整串扫描；`pasteSummary` 行数改用 `indexOf` 扫描；`session.send` 队列暂满时保留剩余尾部、每 4ms 重试（`SEND_MAX_RETRIES=1000`，成功重置），重试期间新输入追加 pending 保持顺序，`dispose`/`fail` 调 `clearSendRetry`。
  - 测试：`BlockView.test.tsx` 新增 `block display helpers bound huge untrusted text`；`Blocks.test.tsx` `recentBlocks` 稳定引用断言。`nsh check` exit 0；`nsh build` 无 warning（188.4 KB js / 421.2 KB bytecode / 11 assets）；`nsh test` 97 项（96 通过 + 1 跳过，15.6s）；无可见界面改动，10 张截图保持最新。
  - 文档：`app/README.md`、`app/DESIGN.md`、`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、本文件。
- **security/design reviewer 修复（上一轮完成）**：
  - 新增 `app/terminal/safeText.ts`：`sanitizeInlineText`（Tab→空格，去 C0/C1、bidi 覆盖/隔离/行分隔符、零宽、BOM）、`sanitizeMultilineText`（CRLF→LF，保留 LF/Tab，去控制/bidi/零宽/BOM）、`isRerunAllowed`（trim 非空且不含 C0/C1/bidi/零宽/BOM，含 Tab/LF 都拒绝）；正则用 `String.fromCodePoint` 构造，源码无不可见字面字符。
  - `paste.ts` 首行预览：先有界取前 8×120 字符再净化并截断至 120（`pasteSummary` 其余不变）。`blockView.ts`：`blockTitle` 用多行净化后按行再单行净化；`blockOutputPreview` 用多行净化。`BlocksPanel.tsx`：命令/输出/预览/Copy/Copy output 均净化，Rerun 禁用条件加 `isRerunAllowed(block().command)`。
  - 重跑确认：`workspace.rerunBlock` 校验 `canRerun()` + `isRerunAllowed(command)` 后打开统一浮层（`confirmKind: "rerun"`、`rerunConfirmCommand`、`pendingRerun`），不直接发送；`PasteConfirm.tsx` 重跑态显示 `blocks.rerunConfirmTitle`/`Hint`/`Command` 与完整净化命令（不截断）、Confirm 按钮 `blocks.rerunConfirm`，Enter 确认/Esc 取消，期间 Terminal `readOnly`；`confirmPaste` 按 `confirmKind` 分派 `confirmRerun`（发送 `session.rerun`、关抽屉、归还焦点）；`session.rerun` 再校验 `isRerunAllowed` 后 `encodePaste(trimmed, bracketed) + "\r"`；`cancelPaste`/`clearPasteConfirm` 清理两类；取消时即使块抽屉仍开也归还终端焦点（条件改 `searchPanel() !== panel`）。
  - Design：`ui/Button.tsx` primary/danger 改 `text-on-accent`；`ui/Menu.tsx` 移除 `ease-out` 走 NSH 默认 `ease-between`（保留 `motion-reduce`）；`BlocksPanel.tsx` 命令行 `px-2.5 py-1.5`、动作行 `gap-1.5 px-2.5 pb-2`；`ui/IconButton.tsx` 支持 `selected` 并透传 `BaseButton`，`TerminalScreen.tsx` 抽屉按钮 `selected={blocksPanel() === panel}`、label 开 `blocks.close` / 关 `blocks.toggle`。
  - Locale：`blocks.rerunConfirmTitle`/`rerunConfirmHint`/`rerunConfirmCommand`/`rerunConfirm`（en/zh-CN）。
  - 测试：`BlockView.test.tsx` 新增净化/重跑校验、粘贴首行净化 2 项；`BlocksUi.test.tsx` 首两项改为先断言确认浮层、确认后执行并断言抽屉关闭，新增伪造 bidi/零宽/多行块净化并禁用重跑 1 项；`PasteConfirmUi.test.tsx` 新增粘贴首行净化 1 项。
  - 验证：`nsh check` exit 0；`nsh build` 无 warning（183.1 KB js / 411.9 KB bytecode / 11 assets）；`nsh test` 96 项（95 通过 + 1 跳过，15.5s）；重拍并查看 `docs/screenshots/current-blocks.png`（2m06s）。
  - 文档：`app/DESIGN.md`（组件表、toolbar、块卡/净化/重跑确认、粘贴保护、motion inventory、finishing checklist、known follow-ups CRT palette source）、`app/README.md`（结构 `safeText.ts`、96 项、粘贴/块卡/重跑/净化章节）、`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、本文件。
- **特性 19 CRT 主题族 + 光标收口（上一轮完成）**：
  - 审计：`tokens.json`/`tokens.css` v1.10 仅定义 amber/ice 的 `bg-term` 与 ANSI 0–15（chrome 只有 `$value`/`$light`，扫描线属特性 23）；NSH `TerminalProps` 仅 `cursorBlink`/`cursorClass`/`cursorStyle`（单一光标外观：聚焦前景块/非聚焦描边；无形状 API、无自定义 keyframe 钩子；blink 在 reduced motion 下自动关闭）。
  - `app/terminal/crt.ts`：导出 `CrtColorTheme`/`CrtPalette`/`CrtCursorSpec`；新增 `crtThemeOverrides(theme)`（phosphor `{}`，amber/ice `term` + `ansi-0..15` 且 `term === ansi-0`；`buildTheme` 复用）；新增 `crtCursorSpec(theme)`（`slot`/`className`/`blink`：phosphor `ansi-2`、amber `ansi-3`、ice `ansi-6`，`blink: true`）。
  - `app/terminal/TerminalScreen.tsx`：移除内联 `cursorBase` 条件分支，`cursorSpec = computed(() => crtCursorSpec(theme()))` 作为 accessor 传入 `TerminalPane`，绑定 `cursorClass`（非焦点仍 `opacity-35`）与 `cursorBlink`。
  - `app/terminal/Crt.test.tsx`（新增 2 项）：身份槽/class/blink；amber/ice 调色板 16 槽、互不重复、hex、`term === ansi-0`、覆盖表 17 键逐项对应，以及 amber `#0F0D08`/`ansi-3 #FFB000`、ice `#080D11`/`ansi-6 #6FE3F5`、phosphor 覆盖为空。
  - 验证：`nsh check` exit 0；`nsh build` 无 warning（178.2 KB js / 401.7 KB bytecode / 11 assets）；`nsh test` 92 项（91 通过 + 1 跳过，15.8s）；无可见界面改动，10 张截图保持最新。
  - 文档：`app/DESIGN.md`（主题族边界、motion inventory 光标行、后续项 chrome 重映射与光标形状/动画）、`app/README.md`（新章节「CRT 主题族与光标」、结构、92 项）、`docs/changelog.md` 特性 19 条目、`docs/STATUS.md`、`docs/gtd/next-actions.md`、本文件。
- **特性 13 命令块 UI + 粘贴确认（上一轮完成）**：
  - `app/terminal/blockView.ts`（新增，纯函数）：`blockDot`/`blockDotClass`（run→warning、done 0→success/非 0→danger/未知→ink-3、其余 idle）、`blockTitle`（首行前两词、32 字符截断、空回退）、`blockOutputPreview`（前 2 行/240 字符、`…`）、`formatBlockDuration`/`blockDuration`（`340ms`/`1.2s`/`1m 5s`、未结束空串）、`isBlockFailure`。
  - `app/terminal/paste.ts` 追加：`needsPasteConfirmation`（含 `\r`/`\n`）、`pasteSummary`（行数含 CRLF/CR/尾换行，首行截断 120 字符，扫描前 1 MiB）。
  - `app/terminal/blocks.ts`：`revision`（`invalidate()` 统一清缓存并递增；纯文本外部输出不递增）、`recentBlocks(limit)`（只物化最新 N 块）、`activeState`（免物化）。
  - `app/terminal/session.ts`：`blocksRevision` signal（`pumpOutput` 有输出时 80ms 节流；`dispose`/`fail` 清定时器）；`pasteText`（替换 `pasteFromClipboard`）；`recentBlocks`；`canRerun`（shell running 且 `activeState !== "running"`）；`rerun`（`encodePaste(trimmed, bracketed) + "\r"`）。
  - `app/terminal/workspace.ts`：`blocksPanel`/`pasteConfirmPanel`/`pasteConfirmLines`/`pasteConfirmFirstLine` signals + `pendingPaste`；`toggleBlocksPanel`/`closeBlocksPanel(returnFocus)`/`copyText`/`rerunBlock`/`requestPaste(panelId?)`（单行直发、含换行弹确认）/`confirmPaste`/`cancelPaste(returnFocus)`/`clearPasteConfirm`；`newTab`/`split`/`closePanel`/`focusPanel`/`forgetPanel`/`dispose` 清理异面板抽屉与确认层，`openSearch` 关闭两者，`toggleBlocksPanel` 关闭搜索与确认。
  - `app/terminal/BlocksPanel.tsx`（新增）：`absolute top-2 right-3 bottom-2`（compact `left-3`，regular `w-[380px]`）、`bg-elevated`+`sep-strong`+`r-input`+`p-2`；标题 `blocks.title` + 计数 + `IconButton close sm`；空态 `blocks.empty`；`Scroll` + `Each`（按 block.id，最近 50 个 running/done 块，效果滚到末尾）；`escape` 关闭（`when:"always", overFocused`）；块卡沿用 `.block` token（`bg-term-card`/`border-term-sep`/header `bg-term-elev`+`border-term-sep-row`/dot 8px/短标题/meta/完整命令/2 行预览/Copy/Copy output/Rerun/Explain failure `term-brand` + `blocks.aiUnavailable` 引导态）。
  - `app/terminal/PasteConfirm.tsx`（新增）：`absolute inset-0` 居中、`token("term")` 0.45 遮罩、`role="alertdialog"` 卡片（`w-[420px] max-w-full`、`bg-elevated`、`sep-strong`、`r-btn`、`p-3`、`testID=paste-confirm-card-<panel>`）、标题/行数/首行预览盒/Cancel/Paste；`escape` 取消、`enter` 确认（`when:"always", overFocused`）。
  - `app/terminal/TerminalScreen.tsx`：`mod+v` 条件绑定（`searchPanel() === ""` 时才安装）；`Terminal readOnly={pasteConfirmPanel() === panelId}`；右键 `onContextMenu` 改 `requestPaste`；按窗格渲染 `BlocksPanel`/`PasteConfirm`；工具栏 `blocks-toggle-<panel>` 按钮（开时 `secondary`）。
  - `ui/Button.tsx` 新增 `term-ghost`/`term-brand`；`ui/Icon.tsx` + `assets/icons/{blocks,copy,rerun,sparkles}.svg`；`locales/app.yml` 新增 `blocks.*`（14）与 `paste.*`（5）。
  - 测试：`BlockView.test.tsx` 4 项；`BlocksUi.test.tsx` 3 项（伪造 OSC 133 经 `printf "..."` 注入；用 `app.enabled(...)` 验证 Rerun 禁用；GTK/QuickJS 按键字母为小写，Esc 后逐键输入断言 `focus`）；`PasteConfirmUi.test.tsx` 3 项；`Blocks.test.tsx` 追加 revision/recentBlocks/activeState 1 项；`Clipboard.test.tsx` 两项右键多行改为先确认浮层再点粘贴（`app.paste()` 段落保留为平台直贴绕过确认的边界）。
  - 截图：`Capture.test.tsx` 新增 `fakeBlock`（双引号 printf、避免本地 user@host 的首条清洁块通过 5 块伪造 + 滚到末尾隐藏）与 `current-blocks.png`/`current-paste-confirm.png` 测试（块图 2m07s，超时放宽 300s）；10 张已刷新查看。
- **上一轮（特性 11 回滚搜索）**：
  - `app/terminal/search.ts`（上轮完成）：`findMatches`/`escapeLiteral`/`stepMatch`/`matchPreview`；普通查询转义元字符、正则直跑、大小写开关、跳过零宽、无效正则 `invalid`；上限 `MAX_QUERY_CHARS=128`、`MAX_MATCHES=1000`、`MAX_SEARCH_LINE_CHARS=16*1024`、`MAX_SEARCH_TEXT_CHARS=2*1024*1024`、`PREVIEW_CONTEXT=48`；`Search.test.tsx` 7 项。
  - `app/terminal/session.ts`：`text(panelId)` 读视图 `TerminalRef.text()` 快照（stopped/无视图/异常返回空串）。
  - `app/terminal/workspace.ts`：搜索 signals（`searchPanel`/`searchQuery`/`searchCaseSensitive`/`searchRegex`/`searchIndex`/`searchTotal`/`searchInvalid`/`searchTruncated`/`searchPreview`/`searchLineNumber`/`searchFocusTick`）+ `openSearch`（同面板 bump tick 刷新；异面板切换清空 query/档位/结果）、`setSearchQuery`（clamp 128，空串立即刷新，否则 60ms 防抖）、`toggleSearchCase`、`toggleSearchRegex`（立即刷新）、`nextSearch(±1)`（`stepMatch` 环绕）、`closeSearch(returnFocus=true)`（reset + `session.focus(panel)`）、`refreshSearch`（`searchSeq` 防 stale）；`newTab`/`split`/`closePanel`/`focusPanel`/`forgetPanel`/`dispose` 均关闭异面板或清理搜索；`focusPanel` 对搜索打开的面板不 `session.focus`。
  - `app/ui/TextField.tsx`（新增）：封装 `nsh/base` `Input`，`InputRef` 必须从 `nsh` 导入（`nsh/base` 未重导出）；`control-sm` 高、`r-seg`、`fill-input`、前置 `Icon`、`autoFocus`/`maxLength`/`onSubmit`。
  - `app/terminal/SearchOverlay.tsx`（新增）：绝对定位 `top-2 right-3`（compact 加 `left-3`）；`bg-elevated` + `sep-strong` + `r-input` + `p-2`；输入框 `w-[230px]` + 计数（`n/N` 或 `0/0`，截断 `+`）+ `Aa`/`.*`（选中 `primary`+`selected`）+ `chevron-up`/`chevron-down`（无命中禁用）+ `close`；查询非空第二行预览（无效正则 `danger-text`/无匹配 `ink-3`/`Line N` + mono `matchPreview` truncate max 360）；effect 读取 `searchFocusTick` 后 `setTimeout(0)` 聚焦并 `setSelection(0, query.length)`；`escape` 关闭、`shift+enter` 上一处（均 `when:"always", overFocused:true`）。
  - `app/terminal/TerminalScreen.tsx`：`mod+f` 静态绑定（`when:"always", overFocused`）；`searchStatus` computed → `StatusBar search`；`TerminalPane.onLayout` 在该窗格搜索打开时跳过聚焦；焦点描边后按窗格渲染 `SearchOverlay`；`SessionTab` 图标 13→14。
  - `app/ui/StatusBar.tsx`：导出 `SearchStatus`；`search` 段为 `role="status" accessibilityLiveRegion="polite"`，按 invalid/no-match/truncated/正常分支 `t("search.status*)`。
  - `app/locales/app.yml`：`search.*`（en/zh-CN，14 个 key）；图标 `assets/icons/{search,chevron-up,chevron-down}.svg`。
  - `SearchUi.test.tsx` 3 项（搜索/导航/`Aa`/状态条/Esc 焦点归还并逐键键入；正则/无效正则/清空/无匹配/关闭按钮；zh-CN/分屏关闭旧搜索/新窗格隔离/compact 560 浮层不越界）。
  - `Capture.test.tsx`：新增 `current-search.png` 测试（3 tests passed，约 2m46s）；8 张截图已刷新并查看。
- **更早（特性 10 标签 + 分屏）**：`layout.ts`/`session.ts`/`workspace.ts`/`DockArea`/`Menu.tsx`/镜像/合并/4 窗格上限/快捷键/i18n/compact；`Workspace.test.tsx` 6 项。
- **更早本轮切片**：命令块适配层（`blocks.ts`/`pump.ts`）、bash OSC 133 集成（`shell.ts` + Rust `ShellIntegration.writeBashRc`，`nsh.json` 移除 `fs.write`）、security-reviewer 6 项加固、M1 遗留 perf/design 修复。
- **测试**：`nsh check` 通过；`nsh build` 无 warning（193.6 KB js / 429.6 KB bytecode / 11 assets）；`nsh test` 102 项（101 通过 + 1 跳过；Rust 12 + TS 90，30.3s）；最近延迟基线 `echo_p50=0.261ms echo_p99=1.086ms command_p50=0.622ms command_p99=1.081ms chunk_p50=0.247ms chunk_p99=0.258ms chunk64_p50=3.728ms chunk64_p99=3.849ms block_p50=1.742ms block_p99=1.806ms`。
- **测试引擎教训（重要）**：行为测试用默认 `nsh test`（headless QuickJS，几秒）；`--target linux --headless` 是真实 GTK/Pango 宿主（需 xvfb），`app.type` 对 Terminal 1pt sink 会报 covered，该宿主仅用于 `.visual/Capture.test.tsx` 截图且用 `keyboard.press` 逐键输入。不要并发运行多个 `nsh test`/cargo build。
- **文档同步（本轮）**：`docs/changelog.md`（reviewer 修复条目）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`app/DESIGN.md`、`app/README.md`、本文件。
- **下一步**：M2 Alpha B 已达里程碑出口（所有 reviewer 复核完成、门禁通过）；整理汇报并请用户确认 commit/push（M2 改动仍未提交）。后续进入 M2 收尾或下一里程碑需用户裁决。

## 关键决策（本阶段不可丢）

- **模拟器**：默认用 NSH 内置 `Terminal`（`nsh/base`，Rust + `vte`）；不自研模拟器；仅硬缺口时经 `TerminalEmulator` swap API 接成熟库，视图与事件仍留在 NSH。
- **组件**：优先 `nsh/base`、`nsh/desktop` 与标准模块；CRT 视觉走 tokens / style / Tailwind，原生组件仅作逃生舱。
- **多语言与响应式（2026-12-27 用户要求）**：用户可见文案统一走 `locales/` + `t()`（当前 en/zh-CN，可扩展，不硬编码）；布局按 `horizontalSizeClass`/窗口宽度自适应；RTL 随 locale。
- **当前截图同步**：`docs/screenshots/` 始终反映最新 UI；UI 改动后运行 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 刷新并查看；截图仅证明 Linux GTK 开发宿主渲染，不作为 Windows 真机验收证据。
- **配置语义**：`<dataDir>/scanline.toml` 文件优先；有效编辑保存即生效不重启会话（字体/字号/行高/主题即时，scrollback 下次挂载）；解析/校验失败保留上一有效配置并记录 `appConfigErrors` + `console.warn`；未知 key/表忽略。
- **CRT 主题边界**：只重映射终端面 `term` 与 ANSI 0–15；不改 chrome tokens（tokens 无 amber/ice chrome 值），不重映射 256/24-bit 直通色；phosphor 恢复 `theme.json`；光标身份槽 phosphor ansi-2 / amber ansi-3 / ice ansi-6 + 原生 blink（reduced motion 关闭），无 NSH 光标形状/自定义动画 API，设置页三段与 `Theme.cursor_anim` 推迟。
- **OSC 133 边界**：带内不可信；块仅显示提示，不做审批/审计/执行证据；`buildBlockContext` 显式 `untrusted`；AI 接入前补 nonce 与脱敏；zsh/PowerShell 集成待后续。
- **回滚搜索边界**：NSH Terminal 仅 `text()` 快照，无网格内高亮/滚动定位 → 浮层当前命中行预览 + 状态条计数补偿；快照语义、查询/档位变化或再次 `Ctrl+F` 才刷新（不对流式输出轮询）；按窗格隔离、切换焦点/布局变化即重置；定位按规格文字右上（原型底部右，已记偏差）。
- **命令块 UI 与粘贴边界（特性 13）**：NSH Terminal 单一网格无逐 cell 访问 → 命令块以每窗格覆盖抽屉呈现（非规格 §4 网格内块流），块卡沿用 `.block`/`term-*` token；块为带内不可信显示提示，显示/复制的标题、命令、输出预览与粘贴首行预览均经 `terminal/safeText.ts` 去除控制/bidi/零宽/BOM，显示层有界（标题 4 KiB / 预览 64 KiB 原始输入 / 命令 4096 字符），Copy/Rerun 点击时处理完整字段；`BlockStore` 缓存未变化块对象；**重跑必须经 `PasteConfirm` 确认**（展示 ≤4096 字符净化预览，完整命令保留 pending，Enter 确认/Esc 取消、期间 Terminal `readOnly`），多行或含控制/bidi/零宽字符的命令禁止重跑（`isRerunAllowed`），`canRerun` 仅为启用提示（OSC 133 无法证明前台进程空闲）；确认后发送 `encodePaste(trimmed, bracketed) + "\r"`，保留 prompt 已有半截输入；`mod+v`（搜索打开时不绑定）与右键菜单走 `requestPaste`，含换行弹确认浮层，单行直发；平台直接粘贴事件（`onPaste` 缺失、`app.paste()`/Edit→Paste/Shift+Insert/中键）绕过确认；`pasteSummary` 扫描上限 1 MiB；发送按 16K 字符分块、队列满 4ms 重试保持顺序；M3 前 Explain failure 只显示 `blocks.aiUnavailable` 引导态。
- **全插件化与隔离**：内核只留 NSH host / TSX runtime / `nshpkg` 加载与信任桥接 + 组合内核 + 原生终端热路径 + 信任持久化底座；第一方功能同走公开扩展 API；第三方 `nshpkg` 只扩展不替换核心服务；官方 Extension 同 VM、共享宿主 `Access`、无每插件沙箱（签名信任模型，更强隔离为可选增强）；扩展声明 capability 仅安装期 ceiling，宿主业务授权/审计须自建。
- **Extension 宿主契约**：`Extensions.activate(api)` 共享 `api` 无插件 id；宿主自建 registry + disposer；重启加载需 `updates::extensions_to_run`；`support_dir`/`data_dir` 按 `<support_dir>/<app_id>` 对应（ADR 0002）。
- **TSX 无 PTY**：TSX `process` 仅管道；真实 PTY/ConPTY 由小型 Rust nshm 桥接承担。
- **开发与验收分离（2026-12-27）**：Linux 无头日常快反馈；Windows 真机验收延后到发布前再议；出包可行性不单列验证；web/TUI/headless 不能作为 Windows 真机验收证据。
- **TSX 优先、少编译**：开发期大多数 UI/插件/策略走 TSX；Rust nshm 只承载原生热路径与平台能力；「少编译」不等于跳过 `nsh check` / `nsh build`；界面改动必须看截图或 cell 快照。
- **里程碑内连续推进（用户要求 2026-12-28）**：已认领任务连续完成实现 → 验证 → reviewer → 文档 → 汇报；仅在不可逆动作需确认、需求裁决或里程碑出口停下；提交/push 仍需用户指令。
- **既有规则**：`.zcode/workflows/uiux-regression-qa.dwf.ts` 原样保留；AGENTS.md 唯一常驻入口；五视角文档互不复述；官方 `.claude/skills/nsh/` 不改；远程桌面排期待定。

## 进度

- **已提交**：ADR 0001（`601fb19`）；官方 `nsh` skill 与 Rust 构建策略（`8863244`）；远程桌面待定、M0 优先级、插件信任模型、TSX 无编译边界与 Windows 文档确认（`da97490`）；Linux PTY/portable-pty/nshpkg 宿主路径等尖刺证据（`049ca12`）；M1 终端壳层第一片、多语言响应式与 PTY 硬化（`d3a4746`）；M1 P0 余项（`e64ab0d`）。
- **当前未提交（分支 `feat/m2-alpha-b`）**：
  - 修改：`app/ext/scanline-native/src/lib.rs`、`pty.rs`、`app/nsh.json`、`app/settings/runtime.ts`、`app/terminal/Latency.test.tsx`、`LatencyFixture.tsx`、`TerminalScreen.tsx`、`paste.ts`、`blockView.ts`、`Clipboard.test.tsx`、`Blocks.test.tsx`、`blocks.ts`、`session.ts`、`workspace.ts`、`app/locales/app.yml`、`app/ui/{Button.tsx,Icon.tsx,IconButton.tsx,Menu.tsx,StatusBar.tsx}`、`app/.visual/Capture.test.tsx`、`app/README.md`、`app/DESIGN.md`、`app/terminal/{Scrollback.test.tsx,BlockView.test.tsx,BlocksUi.test.tsx,PasteConfirmUi.test.tsx}`、`docs/screenshots/current-blocks.png`。
  - 新增：`app/ext/scanline-native/src/shell.rs`；`app/terminal/{safeText.ts,Blocks.test.tsx,BlocksFixture.tsx,blocks.ts,blockView.ts,BlockView.test.tsx,BlocksPanel.tsx,BlocksUi.test.tsx,PasteConfirm.tsx,PasteConfirmUi.test.tsx,pump.ts,shell.ts,Shell.test.tsx,layout.ts,session.ts,workspace.ts,Workspace.test.tsx,search.ts,Search.test.tsx,SearchOverlay.tsx,SearchUi.test.tsx,Crt.test.tsx}`；`app/ui/{Menu.tsx,TextField.tsx}`；`app/assets/icons/{plus,split,close,search,chevron-up,chevron-down,blocks,copy,rerun,sparkles}.svg`；`docs/screenshots/current-{split,search,blocks,paste-confirm}.png`；`.nsh/types/scanline-native.d.ts` 由 `nsh check` 重新生成。
  - 文档：`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、`docs/screenshots/*`、`docs/screenshots/README.md`。
- **待办指针**：`docs/gtd/next-actions.md` `@m2-alpha-b`。

## 阻塞 / 风险

- **NSH 模拟器边界**：OSC 133 被忽略（应用层 tee + 解析器兜底，M2 已接 bash 集成）；鼠标上报缺失；无 reflow；TSX 无结构化网格/逐 cell 样式访问，`TerminalRef` 仅 `text()` 快照（无网格内高亮/滚动定位）；`Terminal.scrollback` 是创建 emulator 时的 mount 参数；鼠标与 reflow 需评估上游 issue #3701/PR、swap API 或原生组件逃生舱。
- **回滚搜索残余**：无网格内高亮/当前命中描边/滚动定位，仅浮层预览行 + 状态条计数；快照语义不随流式输出刷新；无移动端入口；无跨打开选项持久化；RTL 专项未做。
- **OSC 133 残余**：无会话不可猜测 nonce、块输出未脱敏、zsh/PowerShell 未集成。
- **PTY 残余**：TSX `TerminalRef.write(string)` 无 `write_bytes`（Rust-only，issue #3140）；原生 `Pty` 仍对同 VM TSX 直接开放，第三方/agent 接入前需宿主授权与审计边界；Windows 仍仅终止直接子进程（Job Object 待发布前）；信号退出显示 exit code 1；`write` 队列满丢 chunk；`Pty` 缓冲 4 MiB；compact PTY resize、spawn 失败、BOM、Windows shell 命令、RTL 等测试待补。
- **输入延迟**：仅 Linux 无头开发宿主基线；未测显示帧绘制与 Windows 真机数据。
- **设计权威偏差（需裁决，未改上游）**：`light.term #0C0C0E` vs `light.ansi-0 #0A0A0C`；`on-accent #FFFFFF` 在 light `primary`/`danger` 低于 4.5:1；`--text-*--line-height` tokens 未消费；搜索浮层文字右上 vs 原型底部右、brand 40% 边框/阴影/8px 半径无 token 映射。
- **测试/验证环境**：GTK `nsh test <file> --target linux --headless` 在 Xvfb 下生成真实 PNG；headless 测试引擎无 dataDir（`process.dataDir` 为 null）；`fs` grant `${dataDir}` 无法解析时拒绝；`app.texts()` 对虚拟化列表只返回可见行；`keyboard.press` 每次约 100ms 调度开销；GTK `app.type` 可能 `ERR_NSH_TEST_COVERED`。
- **磁盘**：根分区 59G 余约 10G（83%）；`~/.cargo/targets/shared-deps` 约 13G；编译前检查余量并按需清理。
- **Reviewer 状态**：M1 轮 design/security/code/perf 已完成；M2 第一片 security-reviewer 已完成并修复；M2 Alpha B security-reviewer（2 项）、design-reviewer（5 项）、perf-reviewer（1 High/4 Medium/1 Low）与 code-reviewer（6 CONFIRMED + 10 PLAUSIBLE，另定向复核 2 项：目录 0755 收紧、ALM/U+2060–2064）均已完成并修复（11 的单次正则回溯与 12 的运行中块物化留残余）；reviewer 已确认最后两处修复并回复“无阻塞问题”。

## 易丢的关键上下文

- `docs/decisions/0001-plugin-architecture.md` 与 `0002-plugin-host-contract.md` 是架构/宿主契约权威。
- `app/` 结构：`App.tsx`、`theme.json`、`locales/app.yml`、`DESIGN.md`、`ui/`（Icon/Button/IconButton/Menu/TextField/Surface/TitleBar/StatusBar）、`settings/`、`terminal/`（TerminalScreen/layout/session/workspace/search/SearchOverlay/paste/safeText/pump/blocks/blockView/BlocksPanel/PasteConfirm/shell/crt/测试夹具）、`assets/icons/`（terminal/plus/split/close/search/chevron-up/chevron-down/blocks/copy/rerun/sparkles）、`ext/scanline-native/`、`.visual/`、`README.md`。
- `app/` 校验：`. "$HOME/.cargo/env" && cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test`（当前 102 项：101 通过 + 1 跳过；12 Rust + 90 TS）。
- release 延迟基准：`cd app/ext/scanline-native && . "$HOME/.cargo/env" && cargo test --release latency_benchmark -- --ignored --nocapture`。
- 截图刷新：`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（约 4m30s；可加 `--filter <name>` 只重拍单张；十张 PNG 覆盖 `docs/screenshots/`）。
- 已知 NSH/测试坑：`setTheme` 全量替换 `cssVars`；debug 下 effect 写 signal 会警告；`Terminal.scrollback` mount-time；`TerminalRef.text()` 返回全部 scrollback+screen 行（逐行，`Promise<string>`）；`app.wheel("id:terminal", {y:±10000})` 翻顶/底；`keyboard.press` ~100ms；`app.nativeProps` 只对 `native()` 组件有效；颜色用 `app.viewStyle("id:terminal-surface")` / `app.spanStyle`；`t()` 在 JSX 绑定内才响应语言；`nsh test <非测试文件>` 会被当 entry 挂起；Terminal 首次聚焦在 `onLayout` 后；headless test engine 无 dataDir；pty.rs `ENV_ALLOWLIST` 过滤自定义 env；portable-pty 用 HOME 作 cwd（HOME 不存在则 spawn ENOENT）；`keymap.bind` 默认 `when:"auto"` 跳过 `edits_text()` 按键，文本输入聚焦的应用快捷键须 `when:"always", overFocused:true`；`InputRef` 必须 `import type { InputRef } from "nsh"`（`nsh/base` 未重导出）；`--target linux --headless` GTK 宿主 `app.type` 对 Terminal sink 报 covered（用默认 `nsh test` 测行为、用 `keyboard.press` 截图）；`DockArea` 的 `selectPanel` 须在受控 layout 提交后调用（setTimeout 0）；`DockArea` compact <600pt 单组显示；`app.enabled(selector)` 可判定按钮 disabled/readonly；QuickJS 测试 `keyboard.press("F")` 产生小写 `f`；`blocksRevision` 80ms 节流（测试需 `waitUntil`）；`printf` 伪造 OSC 133 用双引号格式串（`"\033]133;A\007..."`）避免单引号在 GTK 截图逐键输入中的映射问题。
- `nsh` 在 `~/.local/bin/nsh`；TUI/Web runtime 在 `~/.nsh/runtime/{tui,web}`；Chromium 在 `~/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome`；Rust 需 `. "$HOME/.cargo/env"`。
- 当前 `app/` 不支持 `web`/TUI target（原生 PTY crate 仅桌面）。
- 参考能力：`keymap.bind(keystroke, handler, options)`（`nsh` 导出，组件渲染期间绑定随组件移除，`when: "always"|"notEditing"`，`overFocused`，`passThrough`）；`DockArea` + `DockAreaLayout`/`DockNode`；`Input`（`nsh/base`）与 `InputRef`（`nsh`）的 `focus/blur/setSelection/insertText`。

## 待用户讨论 / 验收

1. **app id / 局域网访问**：app id 是本地 bundle identifier；占位 `com.example.scanline` 待以后定案。
2. **M2 改动提交**：分支 `feat/m2-alpha-b` 改动尚未 commit/push，等待用户指令。
3. **字节精确 PTY**：`write_bytes` 为 Rust-only；是否接受 `write(string)` + 流式 `TextDecoder` 边界，或走 Rust 侧接线/上游 raw bytes API。
4. **设计权威偏差**：`light.term` vs `ansi-0`、白字对比度、line-height token 消费、caption bar 副标题临时位置、搜索浮层定位/边框/阴影/圆角待裁决。
5. **Windows 真机 / 打包**：按 2026-12-27 裁决发布前再议，不阻塞当前开发。

## 提醒

- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。UI 改动后刷新 `docs/screenshots/`。

> 最后更新：2026-12-28（触发：M2 Alpha B code-reviewer 修复 + 定向复核确认无阻塞 + 文档同步；M2 待汇报/提交确认）
