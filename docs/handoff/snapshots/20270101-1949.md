# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（sessions 生命周期敏感写完成并推送 `main`）

## 一句话状态

HEAD 为 `e316f08`（特性 29：`sessions.create`/`sessions.close` 授权 + 宿主确认浮层 + 审计、`SessionCloseOverlay`、`newTab` 返回 id 与失败清理、kernel/workspace/UI 测试、`current-session-close.png` 截图）；全量门禁 `nsh check && nsh build && nsh test` 通过（**496 项：495 通过 + 0 失败 + 1 跳过 release 延迟基准**）。

## 本 session 焦点

- **sessions 生命周期敏感写（`e316f08`）**：
  - `kernel/namespaces.ts`：`NAMESPACE_LIMITS.sessionIdChars = 64`、`HostSessionCloseOutcome = "pending" | "refused"`、`HostSessionCloseRequest`、可选 provider `openSession?`/`requestSessionClose?`、`sessionsCreate(owner)`（`sessions.write` on `workspace`，默认拒绝并审计；provider 经 `newTab()` 开新会话，id 经 `SESSION_ID` 校验，非法/异常/宿主浮层或 disposed 回 `null`）、`sessionsClose(owner, sessionId, task = "")`（先 `requireSessionId` 再 `sessions.write` on `session:<id>`，task `cleanLine` 160，仅返回 `pending`/`refused`，provider 异常回落 `refused`）。
  - `kernel/hostApi.ts`：`ExtensionApi.sessions.create(owner)`/`close(owner, sessionId, task?)` 先 `requireOwnerMatch` + `requireLoadedOwner` 再调用 namespaces。
  - `terminal/workspace.ts`：`newTab(anchorPanel?)` 改为返回新会话 id，`addTab` 失败时清理会话（delete + historyKey + dispose + `session.disconnect`）返回 null；`hostOpenSession` 在 disposed 或 `transientHostOverlayOpen()` 时拒绝；`hostRequestSessionClose` 拒绝 disposed/忙/会话或 panel 缺失，否则关闭 agent radar、`resetGhost()` 并设 `SessionCloseRequest`（`sessionLabel: title || "terminal"`、`actor: plugin:<owner>`），从不直接关闭；`resolveSessionClose("allow")` 先校验 `sessions.has` + `panelSessions` + 布局，匹配则先清请求再 `closePanel` 并记 `approval`/`allow` 审计（`blockId: null`、无 `command`、`detail: task || sessionLabel`），不匹配则保留浮层设 `error: "unavailable"`；deny/Esc/back 记 `deny` 审计；无白名单、无 `rule-hit`。`hasGlobalApproval`/`handleBack`/`clearApproval`/`forgetPanel`（面板关闭按拒绝收口）/`requestAiCommand` busy/`transientHostOverlayOpen()` 均纳入 `sessionCloseRequest`；`dispose` 清请求不审计。
  - UI：`terminal/SessionCloseOverlay.tsx`（同款 `w-[560px]` trust 卡片、`role="alertdialog"`、红头 `sessionClose.title`、来源/目标/可选任务、警示与 unavailable 错误条、`Close session`（`sessionClose.approve`，danger，error 禁用）/`Deny`（`approval.deny`，secondary），Esc/back deny）挂在 `TerminalScreen` 的 `TerminalWriteOverlay` 之后；`locales/app.yml` 新增 `sessionClose.*` en/zh-CN；`app/DESIGN.md` 增补浮层与 motion 条目。
  - 测试：`kernel/Namespaces.test.tsx` 8→9 项、新增 `terminal/SessionLifecycle.test.tsx` 4 项（工作区 + UI + zh-CN/compact）；`terminal/PluginExecFixture.tsx` 第二列会话夹具（compact 隐藏）；`.visual/SessionCloseApp.tsx` + Capture 用例 + `docs/screenshots/current-session-close.png`（已查看）。
  - reviewer：`code-reviewer` 与 `security-reviewer`（含 security 重试一次）均 API `unexpected EOF` 中止；已人工复核无阻断（记录于 changelog）。
  - 测试档位：迭代 `fast` + 定向 UI 测试；提交前 `normal`（496 项约 1m38s）；稳健档 `robust` 未跑（本批非里程碑出口）。

## 关键决策 / 限制

- 会话关闭永不进白名单；扩展只能拿到 `pending`/`refused`，宿主仅在用户批准后关闭；关闭最后一个 panel 时由宿主自动补新会话。
- 其余敏感写命名空间（`blocks`/`ai`/`transports` 等写操作）与其余第一方功能迁移待后续批次。
- 测试档位：堆特性阶段默认 `fast` + 目标 UI 测试；推送 `main` 前必须 `normal` 全过；里程碑出口/发布前 `robust`。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新/sessions 生命周期敏感写（HEAD `e316f08`）。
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
- 定向测试：`nsh test terminal/SessionLifecycle.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）；fixture 计数只在按钮 handler/refresh 时刷新，UI 直接调 `resolveSessionClose` 后先按 refresh 再断言计数。
- reviewer API 偶发 `unexpected EOF` / connection reset（本 session code/security reviewer 多次失败）；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余业务命名空间敏感写（`blocks`/`ai`/`transports` 等写操作候选待评估）或其余第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 19:00 · 触发原因：sessions 生命周期敏感写推送后收尾（/handoff save）_
