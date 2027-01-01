# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（`trust.requestRuleRemoval` 与测试三档完成、门禁通过并推送 `main`）

## 一句话状态

HEAD 为 `37aadd8`（测试分快速/正常/稳健三档，开发默认快速档），前一提交 `0a0f8f4` 为特性 29「`trust.requestRuleRemoval` 信任规则移除请求接入确认与审计」；全量门禁 `nsh check && nsh build && nsh test` 通过（**487 项：486 通过 + 0 失败 + 1 跳过 release 延迟基准**），GTK 截图 `current-trust-rule-removal.png` 已刷新并查看。

## 本 session 焦点

- **信任规则移除请求（`0a0f8f4`）**：
  - `kernel/namespaces.ts`：`HostTrustRuleRemovalRequest`、`trustRequestRuleRemoval(owner, ruleId)`（provider `listTrustRules` 按规则作用域决定 `trust.write` 资源 `scope:global`/`scope:terminal`，未知规则按 `scope:global` 授权后返回 `refused`；先授权后校验 `ruleId`；provider 异常/缺方法回落 `refused`）、`AUDIT_DECISIONS` 加入 `remove`。
  - `kernel/hostApi.ts`：`ExtensionApi.trust.requestRuleRemoval(owner, ruleId)`（owner 绑定 + loaded owner 检查）。
  - `terminal/workspace.ts`：`RuleApprovalRequest.action: "add" | "remove"` + `ruleId`；`hostRequestTrustRuleRemoval` 打开移除确认浮层；`resolveRuleApproval("allow")` 校验当前规则快照后 `removeTrustRule` 并记 `approval`/`remove` 审计、`Rule removed` toast；规则消失设 `error: "missing"`，跨标签页同步替换规则时刷新快照并 `error: "changed"` 要求重新批准（`applyExternalTrust` 同步 `rules.json` 时调用 `reconcileRuleApprovalRequest`）；拒绝/Esc/back 记 `deny` 审计（带 `ruleId`）。
  - `terminal/trust.ts`：`ApprovalDecision = allow/allowlist/deny`，新增 `AuditDecision = ApprovalDecision | "remove"` 仅用于审计；`parseAuditEvent` 接受 `remove`；`resolveApproval` 对未知 decision 增加拒绝护栏。
  - UI/文案：`TrustRuleOverlay.tsx` 移除模式标题/说明/按钮（danger `Remove rule` + secondary `Deny`）/note；`TrustToast.tsx` `removed`；`locales/app.yml` 新增 `ruleApproval.remove*`、`trust.toastRemoved`、`rules.errorChanged`（en/zh-CN）；新增 `.visual/TrustRuleRemovalApp.tsx`、Capture 用例与 `docs/screenshots/current-trust-rule-removal.png`。
  - 测试：`kernel/Namespaces.test.tsx` 8 项（+1）、`terminal/TrustRuleRequest.test.tsx` 9 项（+4，含跨标签页同步变更复核）。
  - reviewer：security reviewer 无高/中危阻断，发现 2 项已处理（跨标签页同步替换规则后移除错规则/审计失真 → 快照校验 + `error: "changed"` + `applyExternalTrust` 复核；`ApprovalDecision` 类型域扩大 → 拆分 `AuditDecision` + `resolveApproval` 拒绝护栏）；code/design reviewer 各两次调用均因 API `unexpected EOF` 中止，已人工复核无阻断。
- **测试三档（`37aadd8`，用户 2027-01-01 反馈开发速度慢）**：
  - 根因：全量 `nsh test` 约 1 分 35 秒（487 项 / 71 文件），绝大部分耗时在打开 NSH 应用的 `*Ui.test.tsx` 集成测试（`HostsUi` 23s、`MobileLayout` 23s、`HostConnectUi` 22s、`TunnelUi` 21s 等），纯逻辑测试合计 <3 秒。
  - 新增 `app/test-tier.sh`：`fast`（开发迭代默认）= `nsh check` + 275 项纯逻辑/无界面测试，约 9–10 秒，可附目标 UI 测试文件；`normal`（提交前）= `nsh check && nsh build && nsh test` 全量；`robust`（里程碑出口/发布前）= `normal` + `--retry 1` + GTK `Capture.test.tsx` 截图采集（会刷新 `docs/screenshots/`）。
  - 规则同步：`AGENTS.md` 质量门、`docs/STATUS.md` 开发环境、`.claude/skills/dev-loop/SKILL.md`（新增 §2 测试分档并重排后续章节编号）、`app/README.md` 常用命令、`docs/changelog.md`。
  - **后续开发默认遵守：迭代用 `./test-tier.sh fast [目标 UI 测试文件]`；提交前 normal；里程碑出口/发布前 robust。**

## 关键决策 / 限制

- `trust.requestRuleRemoval` 永不直接修改白名单：扩展只拿 `pending`/`refused`，规则仅在用户批准后由 `resolveRuleApproval` 移除，批准/拒绝均写信任审计；跨标签页同步替换待确认规则时不得静默移除，须刷新快照并重新批准。
- `ApprovalDecision` 仅用于块/执行审批（`trust.ts`/`blocks.ts`），`AuditDecision` 才可含 `"remove"`。
- 测试档位为开发流程策略：堆特性阶段用快速档；提交/推送 `main` 前必须 normal 全过；里程碑出口/发布前 robust（含截图）。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 宿主内核/组合内核/授权审计/扩展管理/UI slot/settings/NSH Extensions 加载与运行期安装卸载/trust.requestRule/terminals.write/安全模式/统一控制/插件管理 UI/插件包安装升级卸载/NSH Extensions 端到端对齐/`trust.requestRuleRemoval`；测试三档与开发默认快速档（HEAD `37aadd8`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写；第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。
- 定向测试：`nsh test terminal/TrustRuleRequest.test.tsx kernel/Namespaces.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量。
- reviewer API 偶发 `unexpected EOF` / connection reset（本 session code/design reviewer 各 2 次失败）；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为本次测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按新测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余业务命名空间敏感写或第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 17:31 · 触发原因：`trust.requestRuleRemoval` 与测试三档推送后收尾（/handoff save）_
