# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-02（ai.explain AI 解释请求敏感写完成并推送 `main`）

## 一句话状态

HEAD 为 `6d4c207`（特性 29：`ai.explain` 授权、宿主确认浮层、宿主侧 AI 调用与审计）；全量门禁 `nsh check && nsh build && nsh test` 通过（**527 项：526 通过 + 0 失败 + 1 跳过 release 延迟基准**）。

## 本 session 焦点

- **ai.explain 敏感写（`6d4c207`）**：
  - `kernel/namespaces.ts`：`HostAiExplainOutcome = "pending" | "refused"`、`HostAiExplainRequest`、provider `requestAiExplain?`、`aiExplain(owner, sessionId, blockId, task = "")`（先校验 `sessionId`，再先行授权/审计 `ai.explain` on `session:<id>`（未授权非法 `blockId` 也留 deny 审计），再经共用私有 `requireBlockId` 校验非负安全整数（`blocks.rerun`/`blocks.delete`/`ai.explain` 复用）；task 经 `cleanLine` 截断 160；provider 异常回落 `refused`）。
  - `kernel/hostApi.ts`：`ExtensionApi.ai.explain(owner, sessionId, blockId, task?)`（`requireOwnerMatch` + `requireLoadedOwner`）。
  - `ai/prompts.ts`：导出 `EXPLAIN_OUTPUT_CHARS = 4000`/`EXPLAIN_COMMAND_CHARS = 2000`、`explainBlockPreview(block)`（与 prompt 完全一致的 `command`/`output` 及截断标记）；`buildExplainMessages(block, locale, task = "")` 按失败块（非零 exit code）与已完成块分支，`task` 以 untrusted 目标提示写入 system 说明与 user JSON。
  - `terminal/workspace.ts`：`AiExplainRequest`（含 `output`/`commandTruncated`/`outputTruncated`/`retryable`/`error?`/`errorText?`/`loading?`）+ `aiExplainRequest` signal；`hostRequestAiExplain` 拒绝 disposed/`transientHostOverlayOpen()`/`ai.explain` 关闭/`resolveAi` 抛错/会话或块缺失/块非 `done`/无 panel 映射，用 `explainBlockPreview` 设置预览（`sanitizeInlineText`/`sanitizeMultilineText`）；`resolveAiExplain("allow")` 复检会话、`panelForSession`、`allPanels(layout).includes`、`panelSessions` 映射、块存在且 `done`、`ai.explain`、`resolveAi`；预检失败统一经 `failAiExplain`（`unavailable` 或 `errorText`，`aiExplain.disabled`/`aiErrorMessage`，`retryable: false`，不写批准审计）；批准后写 `approval`/`allow` 审计、置 `loading: true`、宿主侧 `chatComplete(ai, buildExplainMessages(block, this.aiLocale, request.task), { signal, fetchImpl: this.aiFetch, env: this.aiEnv })`；成功写块 `aiExplain` + `kind: "ai"` 审计；失败保留浮层设本地化 `errorText` 与 `retryable`（`http`/`timeout`/`network`/`invalid-response`）；`aiExplainPhase === "pending"` 时 deny 静默 abort，allow 返回 false；`configure(next, locale?)` 仅在传入时更新 `aiLocale`；`handleBack`/`clearApproval`/`forgetPanel`/`hasGlobalApproval`/`transientHostOverlayOpen`/`requestAiCommand` busy/`dispose` 均纳入。
  - `terminal/AiExplainOverlay.tsx`（新）+ `TerminalScreen.tsx`：`w-[560px]`/compact `w-full h-full`、`role="alertdialog"` + `accessibilityDescription`、`bg-brand-tint` 头 `sparkles`（`ink-1`）+ `text-ink-title`（修复浅色 AA 对比度）、来源/目标/任务/provider 行、命令框 `Scroll max-h-[140px]` 与输出框 `Scroll max-h-[120px]`（`aiExplain.output`/`outputEmpty`）、截断提示 `aiExplain.truncated`、`role="status"` working 条、`role="alert"` error 条（`text-ink-1`）、仅 `unavailable` 禁用批准、provider 错误后批准标签 `aiExplain.retry`、Deny loading 时 `close` 图标 + `aiExplain.cancel`、警告框/note、Esc deny；compact `pt-[72px] pb-3` + 正文 `Scroll min-h-0 flex-1`。
  - `locales/app.yml`：`aiExplain.*` en/zh-CN（含 `command`=`Command to send`/`将发送的命令`、`output`、`outputEmpty`、`truncated`、`retry`、`disabled`）。
  - 测试：`kernel/Namespaces.test.tsx` 11 项（+1）；新增 `terminal/AiExplainRequest.test.tsx` 8 项（含忙时 `requestAiCommand`、zh-CN prompt、`aiExplain.disabled`、在途关面板静默 abort、UI 重试、中文 compact 长命令/输出滚动与错误条布局）；`ai/Prompts.test.tsx` 增分支/预览/task 断言；`PluginExecFixture.tsx` 增 `fixture-ai-explain`（左栏常驻）/`fixture-ai-off`/`fixture-ai-outcome`；`.visual/AiExplainApp.tsx` + Capture 用例 + 截图 `docs/screenshots/current-ai-explain-request.png` 已刷新并查看。
  - 文档：`app/README.md`、`app/DESIGN.md`（Trust surfaces + motion inventory）、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md`。
  - reviewer：`code-reviewer` 无阻断（1 阻断 + 3 中 + 3 低，已修：仅 unavailable 禁用批准 + retryable/Retry、失败/已完成 prompt 分支、预览输出与截断、`aiExplain.disabled`、locale 保留、布局复检、`failAiExplain`/`requireBlockId`、测试缺口）；`design-reviewer` 无阻断（2 阻断 + 5 高 + 3 低，已修：标题对比度、输出预览、retry 文案、task 传 prompt、live region/描述、compact 滚动布局、cancel 图标与 motion 同步、error 条 `text-ink-1`）；`security-reviewer` 后台运行约 70 分钟仍在逐文件核对，尚未返回正式报告（提交前未阻断；如返回发现需跟进，changelog reviewer 行中该项仍为「（待填）」）。
- 测试档位：迭代 `./test-tier.sh fast` + 定向 `nsh test kernel/Namespaces.test.tsx terminal/AiExplainRequest.test.tsx ai/Prompts.test.tsx`；提交前 `./test-tier.sh normal`（527 项约 1m42s）；稳健档未跑（本批非里程碑出口）。

## 关键决策 / 限制

- AI 解释请求：扩展只拿 `pending`/`refused`，永不接触 endpoint/apiKeyEnv/响应体；永不写白名单、无 `rule-hit`；预检失败不写批准审计；批准后取消/面板关闭静默 abort 不另写审计（此前 approval 审计保留）；配置在待确认期间变化不主动中止在途调用（批准时复检）。
- 四份确认浮层（`SessionCloseOverlay` / `TerminalWriteOverlay` / `BlockDeleteOverlay` / `AiExplainOverlay`）壳结构重复，后续可抽公共确认卡片组件（保持 testID/文案不变）；`hostRequestBlockDelete`/`hostRequestAiExplain` 校验与预览构造可抽共享 helper。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新/sessions 生命周期敏感写/Profile 分层组合与诊断报告导出/Profile 用户层持久化/`blocks.delete` 敏感写/`ai.explain` AI 解释请求（HEAD `6d4c207`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（`transports` 写操作候选；workspace 覆盖层与 per-workspace profile 持久化、CLI 导出；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。注意 shell cwd 会随环境更新在仓库根与 `app/` 间切换：命令前先确认 `pwd` 或用绝对路径。
- 定向测试：`nsh test kernel/Namespaces.test.tsx terminal/AiExplainRequest.test.tsx ai/Prompts.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）；fixture 计数只在按钮 handler/refresh 时刷新（`refreshAudit` 轮询避免竞态）；computed 依赖的非响应式模块变量需改 `signal`；compact 下被 `If when={!compact()}` 包裹的 fixture 控件不可按（常驻操作放左栏）。
- reviewer API 近期频繁 `unexpected EOF` / 524 超时；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。
- 后台 `security-reviewer`（ai.explain）可能在本 session 稍后返回；其发现需补记 `docs/changelog.md` reviewer 行并在必要时跟进修复。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：`transports` 写操作候选、workspace 覆盖层/per-workspace profile 持久化与 CLI 导出，或其余第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-02 03:14 · 触发原因：ai.explain 敏感写推送后收尾（/handoff save）_
