# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-03（Nex 调研建议 3 OSC 7501 Program Status 完成并推送 `main`）

## 一句话状态

HEAD 为 `87c7133`（`feat(m4): OSC 7501 program status in blocks and agent radar`）；正常档全量 `nsh check && nsh build && ./test-tier.sh normal` 通过（**583 项：582 通过 + 0 失败 + 1 跳过 release 延迟基准**）；本批 `ProgramStatus.test.ts` 6 项、`AgentUi.test.tsx` 6 项全过；GTK 截图 `docs/screenshots/current-agent-radar.png` 已重拍并查看。

## 本 session 焦点

- **Nex 调研建议 3（`87c7133`）**：OSC 7501 Program Status 与命令块/活动板集成。
  - `terminal/agent.ts`：`parseOsc7501`（严格语法、`MAX_STATUS_SEQUENCE=4096` 按 UTF-8 字节先于查询校验、`rest.trim()==="?"` 查询、base64/UTF-8/控制字符/lookalike 空格/共享 `sanitizeInlineText`、id 树、kind/progress 后处理）、`normalizeProgramReport`（全通道归一；`clear` 带非法非空 id 返回 `null` no-op）、`ProgramStatusStore`（记录树/子树 clear/256 上限/rank 摘要/`effectiveApp`/counts O(1) 快路径/`summary()` 空返回 null）、`programStatusFromState`/`programKindKey`/`programStatusQueryReply`。
  - `terminal/blocks.ts` / `pump.ts`：运行块 6 项 program 元数据与进度（working→normal、blocked→warning、其余状态清除旧 progress、clear 复位）；`onOsc133` 把 `A` 传给会话；`onProtocol` 仅 `agent-ask` 标记 `inBand: true`。
  - `terminal/session.ts`：`programStatusOwner`（none/protocol/program）、私有 `handleProtocol(event, inBand)`、带内 80ms 合并 `scheduleProgramSummarySync`/`syncProgramSummary`（相等不写 signal）、`closeActivity()` 与 `markProgramSeen()` 冲刷未决摘要、`handleProtocol` 使用 `apply` 返回值；in-band `7501;?` 仅 running + `allowQueryReply()`（8/s）先于 `shellInForegroundHint()` + 写后 `needsPromptRecovery`/`inputLine.resetLine()`/`promptRevision++`；host hook 同步生效；OSC 133 `A` 调 `dropWorkingAndBlocked()`。
  - `terminal/workspace.ts`：`agentSummaries`/`agentStatusCounts` 共用 `programRowOwns`（非 idle 程序 + 无 pending/awaiting/`hasAgentActivity`，与 agent 窗格是否打开无关）；`jumpToAgent(openPane)`、`focusPanel` seen。
  - `ui/StatusBar.tsx` + `locales/app.yml`：`status.programWaiting`、`status.waitingMixed`（`N agent · M program waiting on you` / zh-CN）。
  - `terminal/AgentRadar.tsx`：程序行 kind/progress、meta 程序行按 `program:<app>`（未命名退化 `program:<sessionId>`）去重、不打开 agent 窗格。
  - `BlocksPanel.tsx`/`BlockDetail.tsx`/`TerminalScreen.tsx`：程序元数据行/chip、标签进度回落 `programSummary`。
  - 文档：`app/README.md`、`app/DESIGN.md`、`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md` 已同步（含 security/code reviewer 结论）。
- **reviewer（security / code）发现均已修复**：
  - security：私有带内通道、shell 前台不回复 + 行跟踪失效、8/s 限流、UTF-8 字节上限先于查询、全通道归一化、80ms 合并 + O(1) counts。
  - code：运行块旧 progress 清除、`closeActivity` 摘要冲刷、非法 id clear no-op、开窗格不隐藏程序等待、限流先于前台提示 + `shellInForegroundHint`、状态栏混合等待文案、`apply` 返回值/`programRowOwns`/雷达去重清理、文档计数同步（重复归一化保留为纵深防御）。

## 关键决策 / 限制

- OSC 7501 与所有带内协议都是**不可信显示提示**：只更新显示/块元数据/token 计数，不产生审批、白名单或执行；程序 blocked 不会触发 agent ask。
- `OSC 7501;?` 回复仅在带内管线（host hook 无法伪造）、running、非 shell 前台（避免 readline 行跟踪失同步）且限流内发送；写后行跟踪失效直到提示符恢复。
- `clear` 空 id 清空全部；带 id 清子树；非法非空 id 的 clear 是 no-op（host hook 也不得借此清空全部）。
- 活动板/状态栏程序行以 agent 活动（`hasAgentActivity`）而非窗格开关判定优先级；同会话 agent 等待优先计为 agent 等待，混合文案用于不同会话同时存在 agent 与程序等待。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权）。

## 进度

- **已完成并推送 `main`**：特性 29 各批、`ai.explain`、`transports.requestRule`、Nex 建议 1（`16c8652`）、建议 2（`b985418`）、建议 3（HEAD `87c7133`）。
- **待办**：见 `docs/gtd/next-actions.md` 第 72 行附近；下一步 Nex 建议 4（`themeImport` + ThemeEditor）、6（隔离数据目录行为测试与 demo 夹具）、7（交互细节）；建议 5/8 待用户裁决。

## 阻塞 / 风险 / 环境坑

- 快速档：`cd /home/deploy/workspace/scanline/app && export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc && export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin" && ./test-tier.sh fast [目标 UI 测试文件]`；正常档 `./test-tier.sh normal`（当前 583 项约 2m0s）；稳健档 `./test-tier.sh robust`（含 GTK Capture）。
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<name>"`。
- 测试怪癖：QuickJS `Map.get` 约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；`layout()` 仅用于带 testID 的节点；`horizontalSizeClass() === "compact"` 与 `platform: "android"` fixture 需 `testSupport.open`；effect 内写 signal 触发 NSH 告警（用 `setTimeout(..., 0)`）；`AgentFixture.tsx` 用 `reportProtocol({kind:"agent-ask", inBand:true})` 模拟带内 ask（`onAgentAsk` 仍检查 `event.inBand === true`）；新标签的 shell 首个 OSC 133 `A` 会清 working/blocked 程序记录（夹具里 delayed 上报）；reviewer API 偶发 524 超时，中止时人工复核并在 changelog 如实记录。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为 dev-only 占位私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按 GTD 推进 Nex 调研建议 4：`themeImport` + ThemeEditor（先读 `docs/gtd/next-actions.md` 第 72 行与调研资料，确认范围与设计约束）。
2. 之后建议 6、7；建议 5、8 待用户裁决；平台铺开收尾与 RDP 排期等待用户裁决；发布前公钥替换与 Windows 真机验收/打包。

_最后更新：2027-01-03 03:51 · 触发原因：Nex 建议 3 推送后收尾（/handoff save）_
