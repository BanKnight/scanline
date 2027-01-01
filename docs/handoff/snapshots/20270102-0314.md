# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（blocks.delete 块删除敏感写完成并推送 `main`）

## 一句话状态

HEAD 为 `3ee45a7`（特性 29：`blocks.delete` 授权、宿主确认浮层、审计与门控）；全量门禁 `nsh check && nsh build && nsh test` 通过（**518 项：517 通过 + 0 失败 + 1 跳过 release 延迟基准**）。

## 本 session 焦点

- **blocks.delete 敏感写（`3ee45a7`）**：
  - `kernel/namespaces.ts`：`HostBlockDeleteOutcome = "pending" | "refused"`、`HostBlockDeleteRequest`、provider `requestBlockDelete?`、`blocksDelete(owner, sessionId, blockId, task = "")`（先校验 `sessionId`，再先行授权/审计 `blocks.delete` on `session:<id>`（非法 `blockId` 的未授权探测也留 deny 审计），再校验 `blockId` 非负安全整数否则 `ERR_KERNEL_INVALID`；task 经 `cleanLine`（空格类先归一为空格、并入 `WRITE_UNSAFE_CHAR`、模块级正则）截断 160；provider 异常回落 `refused`）。
  - `kernel/hostApi.ts`：`ExtensionApi.blocks.delete(owner, sessionId, blockId, task?)`（`requireOwnerMatch` + `requireLoadedOwner`）。
  - `terminal/workspace.ts`：`BlockDeleteRequest` + `blockDeleteRequest` signal；`hostRequestBlockDelete` 拒绝 disposed / `transientHostOverlayOpen()` / 会话或块缺失 / 块非 `done` / 无 panel 映射，设置 `sessionLabel`、`command: clipTextEnd(sanitizeInlineText(block.command), 512) || #<id>`、`actor: plugin:<owner>`、`task`；`resolveBlockDelete("allow")` 复检会话、`panelSessions` 映射、块仍存在且 `done` 后清请求并 `deleteBlock`，记 `approval`/`allow` 审计（`blockId`、`command`、`detail: task || sessionLabel`、`source: "plugin"`、`actor`），不满足保留浮层设 `error: "unavailable"`、不删除、不记批准/审计；deny/Esc/返回/`dismissBlockDelete()`/面板关闭记 `deny` 审计；永不进白名单；`hasGlobalApproval`/`transientHostOverlayOpen`/`handleBack`/`clearApproval`/`forgetPanel`/`requestAiCommand` busy/`dispose` 均纳入。
  - `terminal/BlockDeleteOverlay.tsx`（新）+ `TerminalScreen.tsx` + `locales/app.yml`（`blockDelete.*` en/zh-CN）：同款 `w-[560px]`/compact 全宽卡片、`role="alertdialog"`、`term` 0.45 遮罩、命令框 `Scroll max-h-[140px] min-h-0`、unavailable 错误条 + approve disabled、danger Delete block / secondary Deny、Esc deny。
  - 测试：`kernel/Namespaces.test.tsx` 增 1 项（含未授权非法 blockId 审计与 bidi isolate 清洗）；新增 `terminal/BlockDelete.test.tsx` 5 项（workspace 级确认/拒绝/不可用/审计/门控/面板关闭、512 截断与 `#<id>` 回退、UI 全流程、中文与 compact 长命令滚动布局）；`PluginExecFixture.tsx` 增 `fixture-block-remove`；`.visual/BlockDeleteApp.tsx` + `Capture.test.tsx` 用例；截图 `docs/screenshots/current-block-delete.png` 已刷新并查看（命令框 Scroll 封装后视觉一致）。
  - 文档：`app/README.md`、`app/DESIGN.md`、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md`。
  - reviewer：`security-reviewer` 无阻断（3 低 + 2 信息：授权顺序、批准失败不写审计、`cleanLine` 集合、显式 panel 映射、未跟踪 ICE 文件；前两项与映射已修/明确，`cleanLine` 已并入 `WRITE_UNSAFE_CHAR`）；`code-reviewer` 无阻断（2 中 + 4 低：`cleanLine` 吞全角空格已改为先归一、命令框滚动已加并补测试、三浮层壳重复记为后续、README 清单与测试缺口已补）；`design-reviewer` API 524 超时已人工复核无阻断。
- 测试档位：迭代 `nsh test kernel/Namespaces.test.tsx terminal/BlockDelete.test.tsx`；提交前 `./test-tier.sh normal`（518 项约 1m38s）；稳健档未跑（本批非里程碑出口）。

## 关键决策 / 限制

- 三份确认浮层（`SessionCloseOverlay` / `TerminalWriteOverlay` / `BlockDeleteOverlay`）壳结构重复，后续可抽公共确认卡片组件（注意保持 testID 与文案不变）。
- 批准失败（块/会话已消失或非 `done`）不写审计是既定设计：仅明确批准或拒绝才写入信任审计。
- 权限检查顺序：`blocks.delete` 先授权后校验 `blockId`，保证未授权探测留 deny 审计（`blocks.rerun` 仍是先校验，未改）。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新/sessions 生命周期敏感写/Profile 分层组合与组合诊断报告导出/Profile 用户层持久化/`blocks.delete` 敏感写（HEAD `3ee45a7`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写如 `ai`/`transports` 写操作；workspace 覆盖层与 per-workspace profile 持久化、CLI 导出；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。注意 shell cwd 会随环境更新在仓库根与 `app/` 间切换：命令前先确认 `pwd` 或用绝对路径。
- 定向测试：`nsh test kernel/Namespaces.test.tsx terminal/BlockDelete.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- workspace 级无头测试生成真实块：构造 fake `TerminalRef` 并 `session.attach("terminal", fakeRef())`，等 `session.status() === "running"` 后 `session.send("printf '\\033]133;A\\007$ \\033]133;B\\007<cmd>\\r\\n\\033]133;C\\007OUT\\r\\n\\033]133;D;0\\007'" + NL)`（`BlockDelete.test.tsx` 有可复用 helper）。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）；fixture 计数只在按钮 handler/refresh 时刷新；computed 依赖的非响应式模块变量需改 `signal`。
- reviewer API 近期频繁 `unexpected EOF` / 524 超时；中止时人工复核并在 changelog 如实记录（本批 design-reviewer 524）。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余业务命名空间敏感写（`ai`/`transports` 写操作候选）、workspace 覆盖层/per-workspace profile 持久化与 CLI 导出，或其余第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 23:00 · 触发原因：blocks.delete 敏感写推送后收尾（/handoff save）_
