# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-03（Nex 调研建议 6 隔离数据目录测试与夹具完成并推送 `main`）

## 一句话状态

HEAD 为 `1f0d94d`（`test(m4): isolate default persistence data directories (Nex suggestion 6)`）；正常档全量 `nsh check && nsh build && ./test-tier.sh normal` 通过（**608 项：607 通过 + 0 失败 + 1 跳过 release 延迟基准**，约 2m2s）；`nsh test terminal/DataIsolation.test.tsx --headless` 2/2、`vault::tests` 9/9、快速档 379/379 通过；Rust 全量 47 项（46 通过 + 1 跳过）；未改 UI/截图，仍为 47 张 GTK + 1 张 Web。

## 本 session 焦点

- **Nex 调研建议 6（`1f0d94d`）**：隔离数据目录行为测试与 demo 夹具。
  - `terminal/DataIsolationFixture.tsx`：走真实默认持久化（`saveConfigPatch`/`savePluginSetting` 写 `scanline.toml`、`defaultVaultPersistence` 写 `vault.json`/`vault.key`、`defaultTrustPersistence`、`ShellIntegration.writeBashRc`、`defaultThemePersistence`/`defaultHistoryPersistence` 经 NSH Storage、`Extensions.list()`）；写前记录初始目录列表/mode/Storage 初始读值；写后返回精确字节/配置/文件列表；`prepare()` 错误捕获为 `{error}`，JSON 报告按 96 字符分块渲染（避免 Text 裁剪）。
  - **安全硬门槛**：仅当 `process.dataDir` 匹配 `nsh-headless-<pid>-<n>`、非符号链接真实目录、Unix mode `& 0o077 === 0` 且初始为空时才读写；否则只报告 `{skipped}`（非隔离宿主不读目录列表、不读配置、不写任何文件），避免直接 `nsh run`/桌面宿主打开夹具破坏真实 vault/trust/bash.rc/主题/历史/配置。
  - `terminal/DataIsolation.test.tsx` 2 项：无 `dataDir` native headless 主机上配置/主题/历史为 `null`，原生 `VaultStore`/`TrustStore`/`ShellIntegration`/默认 vault/trust 先读后写均返回 `null`、配置与插件设置返回 `config path unavailable`；headless app 夹具报告无 `error`/`skipped`，初始空且 owner-private，所有路径位于独立 `process.dataDir` 下且精确字节往返（`vault.json`/`vault.key`/`rules.json`/bash.rc/配置/Storage 主题与历史），`app.storage()` 仅含 `scanline.themes.v1`/`scanline.history.v1`，`Extensions.list() === 0`（仅防宿主扩展泄漏前提检查），第二次 `openBase` 得到不同 `dataDir` 且初始 Storage 为空。用 `openBase` 而非 `testSupport.open` 以走真实 `ShellIntegration.writeBashRc`，不启动 shell、不触碰 `~/.ssh`。
  - `ext/scanline-native/src/vault.rs`：新增快照 helper（根目录+递归条目相对路径、dir/file/symlink/other、Unix mode、mtime、内容或链接目标），新增 `missing_scan_roots_return_empty_without_creating_directories` 与 `ssh_and_other_source_scans_leave_user_files_untouched`；后者逐来源断言 PuTTY/MobaXterm/SecureCRT `supported/available` 与关键内容可读，扫描前后快照一致；假私钥用 `concat!` 拆分避免 secret scanner。
  - 文档同步：`app/README.md`、`docs/changelog.md`（本批完整条目含 reviewer 修复与取舍）、`docs/STATUS.md`（新 bullet + 门禁 608/Rust 47）、`docs/gtd/next-actions.md`（建议 6 标完成）。
- **code-reviewer / security-reviewer 发现均已修复**：安全中高（夹具被非隔离宿主运行会写真实数据目录）→ 硬门槛+跳过报告；代码中 1（未证明 dataDir 隔离）→ 命名/权限/初始空/双实例；中 2（Storage 只写后读回）→ 初始空+仅两键+精确值+第二实例；中 3（Extensions 表述过强）→ 降级前提检查并注明覆盖归属；中 4（Rust 快照缺元数据/根/链接）→ 补齐类型/mode/mtime/链接目标/根目录且不跟随符号链接；中 5（逐来源扫描）→ 补逐源断言；低 6–10（无 dataDir 写探针/哨兵/先读后写、seed 严格相等/bash.rc 读回、`vault.key` 覆盖、去冗余循环、等待条件/分块/错误捕获/排序）全部修复。

## 关键决策 / 限制

- 夹具不是通用 demo 预览入口：只在 NSH headless 新建的私有临时目录写入，其他宿主一律 `skipped`。
- NSH `Storage` 在 headless 测试宿主为 app 级存储；本测试证明默认选择与实例作用域，不替代 NSH 宿主磁盘持久化测试。
- 扩展安装/激活落盘隔离由 `kernel/NshExtensions` 测试覆盖；隔离夹具仅防宿主扩展目录泄漏。
- Rust 快照不比较 atime/属主；读取产生 atime，单用户临时目录属主不变。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权）。

## 进度

- **已完成并推送 `main`**：特性 29 各批、`ai.explain`、`transports.requestRule`、Nex 建议 1（`16c8652`）、建议 2（`b985418`）、建议 3（`87c7133`）、建议 4（`16765b1`）、建议 6（HEAD `1f0d94d`）。
- **待办**：见 `docs/gtd/next-actions.md`；下一步 Nex 建议 7（交互细节打磨：Palette/浮层滚动、空态、键盘导航与焦点归还），建议 5/8 待用户裁决。

## 阻塞 / 风险 / 环境坑

- 快速档：`cd /home/deploy/workspace/scanline/app && export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc && export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin" && ./test-tier.sh fast [目标 UI 测试文件]`；正常档 `./test-tier.sh normal`（当前正常档总计 608 项约 2m2s）；稳健档 `./test-tier.sh robust`（含 GTK Capture）。
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<name>"`。
- 测试怪癖：QuickJS `Map.get` 约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；Android 返回用 `app.back()`；`layout()` 仅用于带 testID 的节点（TextField 的 testID 在内部 Input 上，需在外层容器另设 testID 才能量高度）；`horizontalSizeClass() === "compact"` 与 `platform: "android"` fixture 需 `testSupport.open`；effect 内写 signal 触发 NSH 告警（用 `setTimeout(..., 0)`）；长期文本报告在 Text 中会被裁剪，需分块或用 `app.storage()` 等直接读取；reviewer API 偶发 524 超时，中止时人工复核并在 changelog 如实记录。
- 工作区仍有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。
- `/tmp/scanline-extroot/extroot.secret` 为 dev-only 占位私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。
- 为建议 7 的探查：Palette 已有 `autoFocus`、`palette-empty`、`workspace.scheduleRefocus` 与 `palette-open` 关闭归还；各确认浮层大多 `role="alertdialog"` + Esc keymap，但多数无初始焦点；NSH `ViewRef.reveal()` 可滚动到节点，`ScrollRef.scrollTo()` 可编程滚动，可用于键盘选中项可见与浮层焦点/滚动打磨。

## 下一步

1. 按 GTD 推进 Nex 调研建议 7：交互细节打磨（先读 `docs/gtd/next-actions.md`、`docs/research/nex-analysis.md` 与设计规范，核对 Palette/各浮层滚动、空态、键盘导航与焦点归还，小步实现并补测试）。
2. 之后建议 5、8 待用户裁决；平台铺开收尾与 RDP 排期等待用户裁决；发布前公钥替换与 Windows 真机验收/打包。

_最后更新：2027-01-03 05:10 · 触发原因：Nex 建议 6 推送后收尾（/handoff save）_
