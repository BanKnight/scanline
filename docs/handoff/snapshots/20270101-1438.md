# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 终端写入请求接入确认与信任审计完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「终端写入请求接入确认与信任审计」（`c1d4eac`，已推送 `main`）：扩展经 `terminals.write(owner, sessionId, text, task?)` 请求写入运行中会话，经 `terminals.write` on `session:<id>` 授权、宿主确认浮层、信任审计；批准后写入终端，拒绝/Esc/back 记 `deny`，原始终端输入永不进白名单；全量门禁 `nsh check && nsh build && nsh test` 通过（**463 项：462 通过 + 0 失败 + 1 跳过 release 延迟基准**），GTK 截图 38 张 + Web 1 张 = 39 张。

## 本 session 焦点

- **特性 29 · 终端写入请求（`c1d4eac`）**：
  - `app/kernel/namespaces.ts`：`NAMESPACE_LIMITS.writeChars = 256`（最坏 2 倍可逆转义后 512 对齐审计 command 上限）、`HostTerminalWriteOutcome = "pending" | "refused"`、`HostTerminalWriteRequest`、可选 provider `requestTerminalWrite?` 与 `NamespaceHost.terminalsWrite(owner, sessionId, text, task = "")`：先 `sessionId` 校验→`AuthorizationKernel.check(owner, "terminals.write", "session:<id>", { session })`（默认拒绝，未授权非法输入也留 deny 审计）→text 字符串 1..256 码点、允许空格/`\t`/`\n`/`\r`（不 trim）、拒绝其余 C0/C1/DEL 与共享 `app/kernel/safeChars.ts` `WRITE_UNSAFE_CHAR` 扩展不可见字符（ALM、双向、零宽、行/段分隔、变体选择符、BOM、蒙古文/韩文填充、音乐/标签/变体选择符补充区）→task `cleanLine`；provider 仅 `pending`/`refused`，异常回落 `refused`。
  - `app/kernel/hostApi.ts`：冻结 `ExtensionApi.terminals.write(owner, sessionId, text, task?)`，先 owner 匹配与 loaded owner 校验。
  - `app/terminal/safeText.ts`：`terminalWritePreview(text, max = 256)` 可逆转义（字面 `\`→`\\`、CR/LF/TAB→`\r`/`\n`/`\t`、控制/不可见→`\uXXXX`/`\u{XXXXX}`），默认 256 覆盖全部允许载荷，预览与审计一致且不截断隐藏尾部。
  - `app/terminal/workspace.ts`：`TerminalWriteRequest`/`terminalWriteRequest` 信号、`hostRequestTerminalWrite`（disposed/`transientHostOverlayOpen()`/会话不存在或非 running/无 panel 拒绝；关 agent radar、resetGhost；生成 `preview`/`multiline`/`actor: "plugin:<owner>"`）、`resolveTerminalWrite`/`dismissTerminalWrite`（仅运行中会话批准才清请求并 `session.send(data)`、记 `approval`/`allow` 审计 `source:"plugin"`、`actor:"plugin:<owner>"`、`blockId:null`、`command:preview`、`detail:task || sessionLabel`；会话已停保留浮层 `error:"unavailable"` 不记批准；deny/Esc/back 记 `deny`；原始输入永不进白名单）；`hasGlobalApproval`/`transientHostOverlayOpen()`/`handleBack`/`clearApproval`/`requestAiCommand`/`dispose` 接入。
  - `app/terminal/TerminalWriteOverlay.tsx` + `TerminalScreen.tsx` + `locales/app.yml`：确认浮层（来源→目标→可选任务、`text-caption term-ink-2` 预览标签、`Scroll max-h-[140px]` 预览、换行警示条正文 `ink-1`、error 条且 approve 禁用、按实际改写说明框、Write to terminal/Deny、无白名单按钮、Esc、`role="alertdialog"`，中英文案）。
  - 测试：`kernel/Namespaces.test.tsx` 7 项（新增 terminals.write 策略/校验/provider/owner 绑定/共享不可见码点拒绝）；新增 `terminal/TerminalWrite.test.tsx` 4 项（预览可逆转义/256 边界/反斜杠展开；工作区级互斥/审计/长载荷/会话停止/handleBack/dispose；UI 浮层/Deny/Esc/back/长载荷/批准/error 禁用；zh-CN 与 compact 560×600 卡片不越界）；`PluginExecFixture.tsx` 扩按钮/字段；`.visual/TerminalWriteApp.tsx` + `Capture.test.tsx`（24 项）刷新并查看 `docs/screenshots/current-terminal-write.png`。
- **reviewer**：security reviewer 发现 1 高危（预览/审计 120 截断隐藏合法长载荷）已修（256 上限 + 可逆变预览完整覆盖 + 扩展共享不可见字符集并补回归测试）；design reviewer 无阻断，9 项中低已修（标签 `term-ink-2`、警示文案按实际、换行条正文 `ink-1`、error 禁用 approve、元信息行距、zh-CN/compact 测试、DESIGN 条目/阴影偏差登记）；code reviewer 首次 API connection reset，已重试（结果待回；人工复核 owner 校验/授权顺序/仅宿主批准写入/审计字段/无白名单路径无阻断）。

## 关键决策 / 限制

- **终端写入边界**：扩展永远不能直接写 PTY；只经宿主确认浮层与用户批准后 `session.send(data)`；原始输入永不进白名单；审计沿用 `approval`/`deny` 且 `blockId:null`、`command` 为完整可逆转义预览（≤512）、`detail:task || sessionLabel`；`dispose` 静默清理 pending 不记 deny 审计（与既有 approval/trust request 清理语义一致）；写入长度上限 256 码点以保证确认预览与审计一致完整。
- **浮层互斥**：所有宿主模态/浮层共用 `transientHostOverlayOpen()`；新增浮层须同步检查该函数，避免叠层与 Esc 双绑。可选链与 null 比较注意 `(x?.y() ?? null) !== null`。
- **此前批次约束仍有效**：settings `secret` 仅会话内存；`scanline.toml` `[plugin_settings."<owner>"]` 明文持久化 text 设置；owner 绑定覆盖 `apiFor`/`ExtensionManager`；NSH Extensions 运行期 install/uninstall 无真实签名 `.nshpkg` 端到端证据，`nsh.json` 扩展根公钥为 dev-only 占位（发布前替换）；插件管理 UI §3.4 不作交付；RDP 排期待定；`nsh.json` app id 仍为占位 `com.example.scanline`。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：特性 26 批 D、特性 29 settings 贡献/持久化/安全加固/安全收紧、NSH `Extensions` 磁盘加载、运行期安装/卸载、扩展 `trust.requestRule` 规则请求、终端写入请求 `terminals.write` 均已推送 `main`（HEAD `c1d4eac`）。
- **待办**：见 `docs/gtd/next-actions.md` —— 特性 29 后续（其余业务命名空间敏感写、NSH Extensions 安全模式/启停与 `${dataDir}`/`updates::extensions_to_run` 端到端、`nshpkg` 应用侧导入/升级入口、管理 UI、第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机与 §7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前事项（替换 dev-only 扩展根公钥、Windows 真机验收/打包）。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 追加而非替换，输入前先 `app.clear`；`registerSetting` 返回幂等 disposer；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 时 `app.press` 会失败，用 `app.accessibility(...)?.disabled` 断言。
- **reviewer API 怪癖**：本批 code-reviewer 首次 API 失败（connection reset），重试后待回；中止时人工复核并在 changelog 如实记录。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；本 handoff 提交后工作区干净。
- `/tmp/scanline-extroot/extroot.secret` 是对应占位根公钥的临时开发私钥，仅供本地实验，不得入库或用于发布。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑任何文件。

## 下一步

1. 按 `docs/gtd/next-actions.md` 继续特性 29 后续批次：其余业务命名空间敏感写，或 NSH Extensions 安全模式/启停与 `${dataDir}`/`updates::extensions_to_run` 端到端、`nshpkg` 应用侧导入/升级入口。
2. 平台铺开收尾与发布前事项按 GTD 顺序处理；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：特性 29 终端写入请求推送后收尾（/handoff save）_
