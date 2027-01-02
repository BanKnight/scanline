# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-02（ai.explain 安全复审修复与共享净化管道加固完成并推送 `main`）

## 一句话状态

HEAD 为 `e046524`（`fix(m4): ai.explain 安全复审修复与共享净化管道加固`）；全量门禁 `nsh check && nsh build && nsh test` 通过（**534 项：533 通过 + 0 失败 + 1 跳过 release 延迟基准**）；快速档目标 328 项全通过。

## 本 session 焦点

- **ai.explain 安全复审修复（`e046524`）**：security-reviewer 复核无阻断（确认预览/payload 逐字符同源），1 高 + 1 中 + 4 低 + 文档差距全部修复：
  - 高（B1 残余）：审计 `command` 与预览/发送串不一致（`boundedString` trim + 静默截 512）→ `terminal/trust.ts` 新增导出 `clipAuditCommand(text, max = 512)`（与预览同源：去控制/不可见、lookalike 空格归一、不 trim 保留首尾/全空白、超 512 `clipTextEnd(clean, 511)+"…"`）；`parseAuditEvent`/`boundAuditEvent`/`NamespaceHost.auditRecent`（`cleanAuditCommand`）一致；`blocks.delete` 与 `ai.explain` 批准/拒绝审计 `command` 均经 `clipAuditCommand`。
  - 中：lookalike 空格进入 trust 规则 pattern → `trust.ts` `patternProblem` 与 `namespaces.ts` `trustRequestRule` 拒绝（`UNICODE_SPACE_CHAR` / `hasWriteUnsafe`），`rules.errorUnsafe` 文案更新。
  - 低：`namespaces.ts` `cleanOutput` 对齐 `safeText`（CRLF/CR→LF、lookalike 空格→空格、`INVISIBLE_KEEP_LINES` 后 `clipTextEnd`）；`ai/prompts.ts` `explainTaskInfo(task)` 返回 `{ text, truncated }` + `sanitizeExplainTask`；`HostAiExplainRequest.taskTruncated` → `AiExplainRequest.taskTruncated` → `AiExplainOverlay` `ai-explain-task-truncated` + `aiExplain.taskTruncated`；`blockView.ts` `blockOutputPreview` 64KiB 边界不切裂代理对；`safeChars.ts` `inRanges` 改二分查找；`workspace.ts` `resolveAiExplain("allow")` 在 `resolveAi` 成功后比对 `aiProviderName`/`isLocalAiConfig`，不一致 `failAiExplain(..., t("aiExplain.configChanged"))`（`retryable: false`、不写批准审计、不调用 provider、浮层禁用批准，deny 后重新发起）。
  - 回归测试：`Trust.test.tsx`（NBSP/U+3000 拒绝、长命令 `…`、首尾/全空白保留）、`Namespaces.test.tsx`（output 归一、长 task `taskTruncated`、lookalike 拒绝、audit `…`）、`BlockView.test.tsx`（64KiB 代理对、CRLF/lookalike）、`TrustRuleRequest.test.tsx`（lookalike 抛错 + `addTrustRule` 拒绝）、`BlockDelete.test.tsx`（长命令 `…` 与拒绝审计一致）、`Prompts.test.tsx`（`explainTaskInfo.truncated`）、`AiExplainRequest.test.tsx` 新增 2 项（审计 command 首尾空白/512 `…`/扩展读回一致/body 解析一致；待确认期间 Ollama→OpenAI 配置变更拒绝批准且不调用 provider、deny 后重新发起长 task `taskTruncated`）。
  - 文档：`docs/STATUS.md`（12/52/66/67 行）、`app/README.md`、`app/DESIGN.md`（Trust surfaces + motion inventory + 限制段）、`docs/gtd/next-actions.md`、`docs/changelog.md`（reviewer 行补全、测试证据 534 项、限制/后续）。
  - 说明：本轮工作区还包含上一批未提交的共享字符安全与信任规则/块/历史/粘贴改动（`safeText.ts`、`blocks.ts`、`historyStore.ts`、`paste.ts`、`BlockDetail.tsx` 等），随 `e046524` 一并提交推送。

## 关键决策 / 限制

- AI 解释请求：扩展只拿 `pending`/`refused`，永不接触 endpoint/apiKeyEnv/响应体；永不写白名单、无 `rule-hit`；预检失败不写批准审计；批准后取消/面板关闭静默 abort 不另写审计；批准时复检 `ai.explain`、块/面板、`resolveAi` 与 provider/scope 一致性（变更拒绝并提示 `aiExplain.configChanged`）。
- 审计 `command` 上限 512（超出 `…` 显式标记），预览/provider payload 上限 2000/4000；审计总时长保持 200 条 < 512 KiB。
- 四份确认浮层（`SessionCloseOverlay` / `TerminalWriteOverlay` / `BlockDeleteOverlay` / `AiExplainOverlay`）壳结构重复，后续可抽公共确认卡片组件（保持 testID/文案不变）。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新/sessions 生命周期敏感写/Profile 分层组合与诊断报告导出/Profile 用户层持久化/`blocks.delete` 敏感写/`ai.explain` AI 解释请求及其安全复审修复（HEAD `e046524`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（`transports` 写操作候选；workspace 覆盖层与 per-workspace profile 持久化、CLI 导出；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`（当前 534 项约 1m48s）；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。注意 shell cwd 会随环境更新在仓库根与 `app/` 间切换：命令前先确认 `pwd` 或用绝对路径。
- 定向测试：`nsh test kernel/Namespaces.test.tsx terminal/AiExplainRequest.test.tsx ai/Prompts.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）；fixture 计数只在按钮 handler/refresh 时刷新（`refreshAudit` 轮询避免竞态）；computed 依赖的非响应式模块变量需改 `signal`；compact 下被 `If when={!compact()}` 包裹的 fixture 控件不可按（常驻操作放左栏）；对 `api.audit.recent` 的测试需先 `workspace.plugins.authorization.allow("demo", "audit.read")`。
- reviewer API 近期频繁 `unexpected EOF` / 524 超时；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：`transports` 写操作候选、workspace 覆盖层/per-workspace profile 持久化与 CLI 导出，或其余第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-02 06:14 · 触发原因：ai.explain 安全复审修复推送后收尾（/handoff save）_
