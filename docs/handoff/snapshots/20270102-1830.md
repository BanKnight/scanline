# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-02（特性 29 `transports.requestRule` 隧道规则请求与三份 reviewer 修复完成并推送 `main`）

## 一句话状态

HEAD 为 `fa6d63e`（`fix(m4): transports.requestRule reviewer 修复与浮层布局`）；全量门禁 `nsh check && nsh build && nsh test` 通过（**553 项：552 通过 + 0 失败 + 1 跳过 release 延迟基准**）；快速档目标 338 项全通过。

## 本 session 焦点

- **特性 29 `transports.requestRule` 隧道规则请求（`fa6d63e`）**：扩展请求宿主保存隧道规则（host 或 global 规则库），经 `transports.write` 授权与审计，仅在用户确认后写入 vault/活动 tunnel 并写 `approval` 审计（带 `ruleId`、`scope`/`hostId`/`ruleName`），永不进白名单。
- **三份 reviewer（design / security / code）发现全部修复并补测**：
  - security：批准时复检 owner 权限（`AuthorizationKernel.evaluate` 不写审计；撤销 → `revoked` 永久）、vault 可用（`unavailableStore` 可重试）、主机可用/改名（`unavailable` 永久 / `hostChanged` 可重试并更新 `hostLabel`）、草稿冲突；在途保存完成时无条件写 `approval` 审计并 `flushTrust()`；失败/异常复位只在 seq/请求一致时发生并兜底可重试 `storage`；owner 卸载静默清理 pending 请求；`kernel/tunnelHost.ts` 规范主机校验阻止 `*`/`0`/`0x0`/展开 IPv6 绕过 wildcard 警示；审计结构化字段 `scope`/`hostId`/`ruleName`。
  - design：`TransportRuleOverlay` header/error/warning/actions/note 全 `shrink-0`、正文 `Scroll min-h-0 flex-1`、卡片 `overflow-hidden`，compact 560×600 卡片与两个按钮均在视口内、正文限高滚动；空 `bindHost` 预览统一 `127.0.0.1`（删 `loopback`/`serverDefault`）；global 请求显示受影响 tunnel tabs（`affectedHosts`）；`retryable` 错误显示 `Retry`、永久错误禁用批准；wildcard 二次确认（danger `tunnel.wildcardConfirm`）绑定请求状态；重拍并查看 `docs/screenshots/current-transport-rule-request.png`。
  - code：抽出 `kernel/tunnelHost.ts` 与 `terminal/errors.ts` 共享主机/错误判定；`TransportRuleRequest` 携带 `owner`/`resource`/`affectedHosts`/`retryable`；`tunnelForRuleScope` connected 优先；`transportRuleAuditCommand` 统一 `127.0.0.1`/`auto`。
  - 测试：`TransportRuleRequest.test.tsx` 11 项、`TransportRuleUi.test.tsx` 5 项（fixture 根 `flex-1 min-h-0` 并状态栏改 `Scroll`，compact 测试通过）；`Namespaces.test.tsx` 共 13 项、`Authorization.test.tsx` `evaluate`/`hasOwner`、`ExtensionManager.test.tsx`、`vault/model.test.ts`、`terminal/tunnel.test.ts` 增补。
  - 文档：`docs/changelog.md`（reviewer 段与 553 项证据）、`docs/STATUS.md`、`app/README.md`、`app/DESIGN.md`（Trust surfaces / motion inventory / 限制段）、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`。

## 关键决策 / 限制

- `transports.requestRule` 仅新建规则（不支持经此 API 更新/删除/暂停既有规则）；无活动 tunnel tab 时仅写 vault，global 规则只在有活动 tunnel 时更新 runtime；规则保存不进入白名单、无 `rule-hit`。
- `TransportRuleError = VaultErrorCode | "unavailable" | "unavailableStore" | "revoked" | "hostChanged"`；`retryable` 由错误类型决定（`storage`/`unavailableStore`/`hostChanged` 可重试）。
- 审计 `command` 上限 512（`…` 显式标记）；task 提示上限 160 并带 `taskTruncated`。
- 五份/六份确认浮层壳结构重复，后续可抽公共确认卡片组件（保持 testID/文案不变）。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新/sessions 生命周期敏感写/Profile 分层组合与诊断报告导出/Profile 用户层持久化/`blocks.delete` 敏感写/`ai.explain` AI 解释请求及其安全复审修复/`transports.requestRule` 隧道规则请求与 reviewer 修复（HEAD `fa6d63e`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余 `transports` 写操作候选；workspace 覆盖层与 per-workspace profile 持久化、CLI 导出；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`（当前 553 项约 1m57s）；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。注意 shell cwd 会随环境更新在仓库根与 `app/` 间切换：命令前先确认 `pwd` 或用绝对路径。
- 定向测试：`nsh test terminal/TransportRuleRequest.test.tsx terminal/TransportRuleUi.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24" nsh test .visual/Capture.test.tsx --target linux --headless --filter "current-transport-rule-request"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）；fixture 计数只在按钮 handler/refresh 时刷新（`refreshAudit` 轮询避免竞态）；computed 依赖的非响应式模块变量需改 `signal`；compact 下被 `If when={!compact()}` 包裹的 fixture 控件不可按（常驻操作放左栏）；对 `api.audit.recent` 的测试需先 `workspace.plugins.authorization.allow("demo", "audit.read")`；`horizontalSizeClass() === "compact"` 是 560×600 触发布局的关键（fixture 根必须 `flex-1 min-h-0`，否则卡片按内容高度溢出视口）；滚动容器在 fixture 状态栏中可用于避免溢出裁切。
- reviewer API 近期频繁 `unexpected EOF` / 524 超时；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余 `transports` 写操作（如删除/暂停既有隧道规则）候选、workspace 覆盖层/per-workspace profile 持久化与 CLI 导出，或其余第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-02 · 触发原因：transports.requestRule 三份 reviewer 修复推送后收尾（/handoff save）_
