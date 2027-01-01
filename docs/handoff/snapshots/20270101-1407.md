# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 扩展 `trust.requestRule` 规则请求接入审批与信任审计完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「扩展信任规则请求接入审批与信任审计」（`c285a16`，已推送 `main`）：扩展经 `trust.requestRule(owner, pattern, scope?)` 请求新增白名单规则，经作用域授权、宿主确认浮层、信任审计与用户批准后写入；全量门禁 `nsh check && nsh build && nsh test` 通过（**458 项：457 通过 + 0 失败 + 1 跳过 release 延迟基准**），GTK 截图 37 张 + Web 1 张 = 38 张。

## 本 session 焦点

- **特性 29 · 扩展信任规则请求（`c285a16`）**：
  - `app/kernel/namespaces.ts`：`HostTrustRuleOutcome = "pending" | "refused"`、`HostTrustRuleRequest`、可选 provider `requestTrustRule?` 与 `NamespaceHost.trustRequestRule(owner, pattern, scope = "global")`；先 scope 白名单→`AuthorizationKernel.check(owner, "trust.write", "scope:<scope>")`（默认拒绝、每次决策审计，未授权非法输入也留 deny 审计）→pattern trim 1..200 无控制/不可见字符；provider 仅能返回 `pending`/`refused`，异常回落 `refused`。
  - `app/kernel/hostApi.ts`：冻结 `ExtensionApi.trust.requestRule(owner, pattern, scope?)`，先校验 owner 匹配（含 `boundOwner` 与受限 `allowedOwners`）与 loaded owner。
  - `app/terminal/workspace.ts`：`RuleApprovalRequest`/`ruleApprovalRequest` 信号；`hostRequestTrustRule` 与 `transientHostOverlayOpen()` 统一 busy 门控（执行审批、粘贴确认、搜索、命令面板、规则视图、块详情、keybar 编辑器、隧道表单、SFTP 冲突、全局审批、宿主凭据/密钥/规则浮层互斥；`verifyHostKey`/`promptHostCredential`/`requestApproval`/`requestAiCommand`/`hostRequestTrustRule` 共用）；规则请求关闭 agent radar；`isWideMatchPattern` 标记宽匹配；`resolveRuleApproval("allow")` 仅在 `addTrustRule(pattern, scope, "approval")` 成功后清请求、记 `approval`/`allowlist` 审计（`source:"plugin"`、`actor:"plugin:<owner>"`、`ruleId`、`rulePattern`、`blockId:null`、无 `command`）并弹白名单 toast；写入失败保留浮层并在 `request.error` 显示本地化错误、不记批准；deny/Esc/Android back 记 `deny` 审计；`handleBack`/`dispose`/`clearApproval` 清理；`terminals.status().approvalPending` 反映 `hasGlobalApproval() || approvalRequest() !== null`。
  - `app/terminal/TrustRuleOverlay.tsx` + `TerminalScreen.tsx` + `locales/app.yml`：确认浮层（来源、pattern、scope、宽匹配警示、批准失败错误条、影响说明、Add to allowlist/Deny、Esc、`role="alertdialog"`，中英文案）；渲染在 AppView 切换之外。
  - 测试：`kernel/Namespaces.test.tsx` 6 项（新增 `trust.requestRule` 策略/校验/provider/异常 + 未授权非法 pattern 审计 + owner 绑定/受限 owner）；新增 `terminal/TrustRuleRequest.test.tsx` 5 项（工作区写入/审计/approvalPending/忙/重复/非法/宽匹配/终端的 scope/批准失败 error/`handleBack`/dispose、持久化与 pending 不跨重载、keybar busy、上限、UI 浮层含白名单 toast）；`PluginExecFixture.tsx` 扩展按钮与规则/审计字段；`.visual/TrustRuleApprovalApp.tsx` + `Capture.test.tsx` 刷新查看 `docs/screenshots/current-trust-rule-approval.png`。
- **reviewer**：code reviewer 无阻断级安全绕过，发现已全部修复（`transientHostOverlayOpen()`、批准失败 error、授权先于 pattern、`approvalPending`/agent radar、SFTP 可选链误判、README `{ scope }` 描述、补测试）；security reviewer 两次 API 失败（connection reset / unexpected EOF）中止，人工复核 owner 绑定/受限 owner、扩展只拿 pending/refused、无直接写规则路径、浮层全 AppView 可见。

## 关键决策 / 限制

- **规则请求边界**：扩展永远不能直接写白名单；仅宿主 `resolveRuleApproval("allow")` 写入 `origin: "approval"`；规则请求审计沿用 `approval`/`deny` 事件且 `blockId: null`、无 `command`，不进入块详情时间线但可由 `audit.recent`/审计存储读取；`trust.requestRule` 只覆盖白名单规则写请求，其余业务命名空间敏感写（如终端写入）仍待后续批次。
- **浮层互斥**：所有宿主模态/浮层共用 `transientHostOverlayOpen()`；新增浮层须同步检查该函数，避免叠层与 Esc 双绑。可选链与 null 比较注意 `(x?.y() ?? null) !== null`。
- **此前批次约束仍有效**：settings `secret` 仅会话内存；`scanline.toml` `[plugin_settings."<owner>"]` 明文持久化 text 设置；owner 绑定覆盖 `apiFor`/`ExtensionManager`；NSH Extensions 运行期 install/uninstall 无真实签名 `.nshpkg` 端到端证据，`nsh.json` 扩展根公钥为 dev-only 占位（发布前替换）；插件管理 UI §3.4 不作交付；RDP 排期待定；`nsh.json` app id 仍为占位 `com.example.scanline`。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：特性 26 批 D、特性 29 settings 贡献/持久化/安全加固/安全收紧、NSH `Extensions` 磁盘加载、运行期安装/卸载、扩展 `trust.requestRule` 规则请求均已推送 `main`（HEAD `c285a16`）。
- **待办**：见 `docs/gtd/next-actions.md` —— 特性 29 后续（其余业务命名空间敏感写、NSH Extensions 安全模式/启停与 `${dataDir}`/`updates::extensions_to_run` 端到端、`nshpkg` 应用侧导入/升级入口、管理 UI、第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机与 §7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前事项（替换 dev-only 扩展根公钥、Windows 真机验收/打包）。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 追加而非替换，输入前先 `app.clear`；`registerSetting` 返回幂等 disposer；Escape 用 `app.keyboard.press("escape")`。
- **reviewer API 怪癖**：本批 security reviewer 两次 API 失败（connection reset / unexpected EOF）；中止时人工复核并在 changelog 如实记录。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；本 handoff 提交后工作区干净。
- `/tmp/scanline-extroot/extroot.secret` 是对应占位根公钥的临时开发私钥，仅供本地实验，不得入库或用于发布。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑任何文件。

## 下一步

1. 按 `docs/gtd/next-actions.md` 继续特性 29 后续批次：其余业务命名空间敏感写（如终端写入）接入审批/授权，或 NSH Extensions 安全模式/启停与 `${dataDir}`/`updates::extensions_to_run` 端到端、`nshpkg` 应用侧导入/升级入口。
2. 平台铺开收尾与发布前事项按 GTD 顺序处理；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：特性 29 扩展信任规则请求推送后收尾（/handoff save）_
