# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（Profile/Bundle/Layer 分层组合与组合诊断报告导出完成并推送 `main`）

## 一句话状态

HEAD 为 `dae1b3e`（特性 29：`kernel/profile.ts` base/user/workspace 分层组合与冲突诊断、`workspace.compositionReport`/`exportCompositionDiagnostics`、设置 About → Diagnostics「Copy composition report」行、`current-settings-about.png` 截图）；全量门禁 `nsh check && nsh build && nsh test` 通过（**502 项：501 通过 + 0 失败 + 1 跳过 release 延迟基准**）。

## 本 session 焦点

- **Profile / Bundle / Layer 分层组合与组合诊断报告导出（`dae1b3e`）**：
  - `kernel/profile.ts`：`PROFILE_LIMITS`/`COMPOSITION_REPORT_LIMITS`/`COMPOSITION_REPORT_VERSION = 1`；`resolveProfile(layers)`（`base`/`user`/`workspace` 按 rank 0/1/2 稳定排序，字段级覆盖：`enabled` 省略保持前值、`settings` 按 key 后者胜并按 key 排序；`ResolvedProfileExtension` `enabledBy`/`lastLayer`/`layers`/`settings`/`settingKeys`；`ResolvedProfileLayer.extensions` 仅含 `settingKeys` 不含值；同层重复扩展保留首项记 `duplicate-extension`；非 base 层引用未声明扩展仍生效并记 `undeclared-extension`；冲突上限 64；非法 shape/id/kind/setting key/值类型 `ERR_KERNEL_INVALID`、超限 `ERR_KERNEL_LIMIT`、重复 layer id `ERR_KERNEL_CONFLICT`）；`buildCompositionReport(input)`（`kind: "scanline-composition-report"`、`generatedAt` NaN→0、`profile{layers,extensions,conflicts}`、`services` 按 name/owner/state 排序截断 64、`events` kernel+composition 去重排序 128、`commands` 128、`ui` 128、`settings` 仅 owner/key 128、`extensions` 64、`diagnostics` 最新 64 条 300 字符单行；`cleanText` 先折叠空白再删控制字符，`compareText` 用 `<`/`>`）；`serializeCompositionReport` = `JSON.stringify(report, null, 2)`。
  - `terminal/workspace.ts`：`compositionLayers()`（base = kernel owners + `extensionControl.list()` 所有 id 且 `enabled: true`；user = `extensionControl.list()` 中 `state === "disabled"` 的扩展 `enabled: false`；workspace = 空数组）；`compositionExtensionStates()`（扩展状态 + kernel owners 补齐 `source: "host"`/`state: "running"`）；`compositionReport(now?)`（kernel snapshot、composition snapshot、`kernel.diagnostics()`、扩展状态）；`exportCompositionDiagnostics()`（disposed 返回 false，否则 `copyText(report)` 返回 true）。
  - UI/文案：`SettingsView.tsx` `AboutGroup` 接收 `workspace`，Diagnostics 组在 Open config folder 行后新增 `SettingButtonRow`（`icon="export"`、testID `settings-about-export-composition`，按下写 `settings-about-action-status` 为 `settings.exportCompositionDone`/`Failed`）；`locales/app.yml` 新增 `settings.exportComposition`/`Hint`/`Done`/`Failed` en/zh-CN。
  - 测试/截图：`kernel/Profile.test.tsx` 5 项、`terminal/CompositionExport.test.tsx` 1 项、`terminal/SettingsEdit.test.tsx` 增剪贴板报告与状态断言；`.visual/SettingsAboutApp.tsx` + Capture 用例 + `docs/screenshots/current-settings-about.png`（已查看）；GTK 截图 41 张 + Web 1 张共 42 张，`Capture.test.tsx` 27 项用例。
  - reviewer：`code-reviewer` 首次 API 524 超时、`design-reviewer` 两次（EOF / 524）中止；已人工复核无阻断（记录于 changelog）。
  - 测试档位：迭代 `fast` + 定向 UI 测试；提交前 `normal`（502 项约 1m34s）；稳健档 `robust` 未跑（本批非里程碑出口）。

## 关键决策 / 限制

- Profile 的分层语义：`enabled` 省略保持前值；`settings` 按 key 后者胜；重复声明保留首项；未声明扩展仍生效但记冲突；所有导出视图与报告均不含设置值。
- 当前 workspace 覆盖层为空数组（尚无 per-workspace profile override 持久化）；`services` 仅名称/owner/状态/inject 不含依赖图；报告不含命令输出与 handler 源码。
- 其余敏感写命名空间（`blocks`/`ai`/`transports` 等写操作）与其余第一方功能迁移待后续批次。
- 测试档位：堆特性阶段默认 `fast` + 目标 UI 测试；推送 `main` 前必须 `normal` 全过；里程碑出口/发布前 `robust`。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新/sessions 生命周期敏感写/Profile 分层组合与组合诊断报告导出（HEAD `dae1b3e`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写；workspace 覆盖层与 per-workspace profile 持久化、CLI 导出；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。注意 shell cwd 有时会切回仓库根：命令前先 `cd /home/deploy/workspace/scanline/app` 或用绝对路径。
- 定向测试：`nsh test kernel/Profile.test.tsx terminal/CompositionExport.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）；fixture 计数只在按钮 handler/refresh 时刷新。
- reviewer API 近期频繁 `unexpected EOF` / 524 超时（本批 code 1 次、design 2 次失败）；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余业务命名空间敏感写（`blocks`/`ai`/`transports` 等写操作候选待评估）、workspace 覆盖层/per-workspace profile 持久化，或其余第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 19:49 · 触发原因：Profile 分层组合与组合诊断报告导出推送后收尾（/handoff save）_

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
