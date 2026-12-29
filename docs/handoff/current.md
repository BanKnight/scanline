# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-29（M4 Beta 特性 20「信任基础设施」完成实现、perf-reviewer 修复、全量门禁与 16 张截图；code/security/design reviewer 复核与提交 `main` 进行中）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C 已落地 `main`（基线 `88bcf82`）。当前 M4 Beta 特性 20「信任基础设施」工作区改动已完成：`terminal/trust.ts` / `trustText.ts`（规则校验、LRU 正则缓存、白名单匹配、11 类影响分析、审计截断）、`workspace.ts`（审批门控三选 + 白名单 CRUD/导出/恢复 + 300ms debounce 持久化 + `dispose` flush）、`ext/scanline-native/src/trust.rs` + `fs_private.rs`（`TrustStore.read/write`，write 为 async + blocking，0700/0600、512 KiB、原子写）、`blocks.ts`/`session.ts`（块 `origin/approval/aiExplain/starred`，`aiExplain.text` 6000 裁剪计入预算）、UI（`ApprovalOverlay.tsx` / `TrustRules.tsx` / `BlockDetail.tsx` / `TrustToast.tsx`、`StatusBar`、`Icon` 新矢量图标、`locales/app.yml` en/zh-CN）。全量门禁 `nsh check` 通过、`nsh build` 无 warning（416.7 KB js / 1.1 MB bytecode / 21 assets）、`nsh test` **170 项（169 通过 + 1 跳过 release 延迟基准）**；`.visual/Capture.test.tsx` 11 项通过，`docs/screenshots/` 16 张 GTK 截图已刷新并查看（新增 trust-approval / trust-rules / block-detail）。Windows 真机与打包验收延后发布前；app id 仍为占位 `com.example.scanline`；开发期按用户授权直接在 `main` 提交推送。

## 关键实现裁决 / 限制

- **信任模型**：审批阻塞执行但终端输出可见；Esc 记为 deny 并落审计；allowlist 匹配即执行并记 `rule-hit`；白名单只持久化 global 规则；`restoreDefaultRules` 恢复空表（每次重新审批）；规则 200 字符上限，命令匹配上限 1024 字符；校验拒绝嵌套量词/量化交替等经典 ReDoS 结构（`hasNestedQuantifier`）。
- **审计**：`created/approval/rule-hit/exit/ai`（+ `deny`）按块 id 关联；`boundAuditEvent` 截断字段与 `parseAuditEvent` 对齐（id 64 / command 512 / actor 160 / ruleId 64 / rulePattern 200 / detail 160），200 条最长事件 < 512 KiB；持久化 300ms debounce，`dispose` flush。
- **持久化安全**：`<dataDir>/trust/<name>.json`；名称白名单；0700/0600；`O_EXCL` 临时文件 + fsync + 原子 rename；拒绝符号链接/异主/非普通文件；`write` 异步（`blocking` 移出引擎线程）；读取失败回退默认。
- **边界/残余**：白名单正则匹配无回溯时间上限（已拒绝经典 ReDoS 结构，`(ls|pwd)+`/`(a{x})+` 等安全形态仍允许，其余回溯形态仍可能卡住单次匹配）；审计按块 id 关联（块删除/淘汰后事件仍在但详情不可达）；块内容不可信，审计只记录命令文本与审批决策；特性 20「差异预览」以命令文本 + 影响分析呈现（不解析分支/提交数等远程状态），未做文件内容级 diff；块详情 chips 无 host/cwd（块模型尚无 SSH 会话层）；OSC 133 仍只作不可信显示提示，不作审批/执行权威。
- **code-reviewer 修复**：Esc 层级（`BlocksPanel` 仅在 `blockDetail()===null` 时关抽屉）；staged origin/approval 增加 TTL 10s、`B`/`C` 清理与 `clearStagedCommand` 还原 prompt 槽；`ApprovalRequest` 记录 `blockId` 且审计取 `stagedBlockId() ?? blockId`；`updateBlock` 预算淘汰后返回 false；ReDoS 守卫修正 `(ls|pwd)+`/`(a{x})+` 误拒；`flushTrust` 失败恢复 dirty；`relativeHitLabel` 用日历日差；`boundAuditEvent`/`parseAuditEvent` 去控制与不可见字符。
- **UI 边界**：审批浮层 `w-[560px]`/compact 全宽、`term` 0.45 遮罩；规则/块详情为 push 视图（覆盖内容区，44px 头）；`BlocksPanel` 与 `BlockDetail` 同时挂载时 Esc 只关最上层（先详情后抽屉）；状态条显示审批中与视图标题。
- **设计 token**：沿用既有语义 token；无 raw hex（approval/toast 阴影用原型 rgba 值，已记 DESIGN 偏差）；新图标全矢量 SVG（`check/chevron-left/chevron-right/doc/ellipsis/export/shield/star/warning`）。

## 验证与操作坑

- 日常行为验证用 `nsh test`（不要加 `--target linux --headless`，否则 GTK host 下 Terminal sink `app.type` 会被 covered）。
- 视觉截图单独跑：`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（11 项通过、16 张 PNG；截图仅证明 Linux GTK 宿主渲染）。
- headless fixture 无 dataDir：`TrustFixture.tsx` 用内存 `TrustPersistence`；`ApprovalApp.tsx` / `TrustRulesApp.tsx` 轮询 `session.text("terminal")` 等待 clean prompt。
- `TrustUi.test.tsx` 中审批后块详情依赖伪造 OSC 133 块标记（headless 无 bash 集成 rc），等待约 300ms 再开抽屉。
- 当前 Linux 根分区余量有限，Rust 编译前检查磁盘；不得修改共享 cgroup 限制。
- 3 个 reviewer 曾多次因网关 524 超时失败；重试时提示词需限定文件范围、压缩输出。

## 本 session 已完成（M4 Beta 特性 20）

- 核心模型、审批门控与白名单、原生异步持久化、4 个 UI 视图 + 新图标 + 中英文案、块模型扩展。
- perf-reviewer 6 项修复（异步 fsync + debounce/flush + 单次 setRules、审计字段截断与上限测试、正则缓存容量/LRU/去双编译、running 块显示限制、`isWideMatchPattern` 缓存、`aiExplain.text` 6000 裁剪计入预算）。
- 门禁：`nsh check` 通过；`nsh build` 无 warning（416.7 KB js / 1.1 MB bytecode / 21 assets）；`nsh test` 170 项（169 通过 + 1 跳过）；`.visual/Capture.test.tsx` 11 项通过，16 张截图刷新并查看。
- 文档：`AGENTS.md`、`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/changelog.md`、本文件；`.zcode` 与 `scanline-uiux/` 未改动。
- 进行中：code/security/design reviewer 复核、Esc 层级修复后的全量复验与 `main` 提交推送。

## 下一步

1. 遵循 `AGENTS.md` 启动纪律：看 `docs/gtd/next-actions.md` 与 `docs/STATUS.md`。
2. 完成特性 20 reviewer 修复并 commit/push `main`；随后按路线图进入特性 21 agent 分屏（仅承载第三方 agent）与特性 22 CRT 扫描线滤镜。
3. 发布前再议：Windows 真机验收（ConPTY、DirectWrite、Win32 交互、前台检测与性能）与打包、app id。

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
