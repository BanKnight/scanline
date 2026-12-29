# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 Beta 特性 23「CRT 扫描线滤镜」实现、code/design reviewer（无阻塞）、门禁、截图、文档与提交推送完成；下一步 M4 第二步平台铺开 macOS + Linux → Web → Android）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C 与 M4 Beta 特性 20/21 已落地 `main`（特性 21 提交 `1abc286`）。特性 23「CRT 扫描线滤镜」已完成实现并提交推送 `main`：`app/theme.json` 从 `tokens.json` 补入恒定 `shadow-color: #000000`；`terminal/crt.ts` 新增 `scanlineOverlayGradient(shadowColor)` 生成原型 `.scan` 同款 `repeating-linear-gradient(0deg, transparent 0 2px, color-mix(in srgb, <shadow-color> 16%, transparent) 2px 3px)`；`settings/config.ts` 新增 `AppConfig.scanlines: boolean`（默认 `true`，扁平 `scanlines` 与 `[appearance] scanlines` 均可解析，非布尔报 `expected true or false` 并保留上一份有效配置）；`runtime.ts` `sameConfig` 支持热重载；`TerminalScreen.tsx` 在每个分屏窗格的终端 `Surface` 之上渲染 `absolute inset-0`、`pointerEvents: "none"`、`backgroundImage: scanlineOverlayGradient(token("shadow-color"))` 的 `View`（`testID="scanlines-<panel>"`），不拦截点击/输入/选择，位于焦点描边、ghost、搜索、块抽屉与审批等浮层之下。路线图原定「自定义渲染器组件原生逃生舱」因 NSH `View.backgroundImage` 原生支持重复渐变 + `color-mix()` 而无需引入，偏差已记入 `DESIGN.md`/README/changelog。全量门禁 `nsh check` 通过、`nsh build` 无 warning（476.2 KB js / 1.3 MB bytecode / 23 assets）、`nsh test` **183 项（182 通过 + 1 跳过 release 延迟基准）**；`.visual/Capture.test.tsx` 13 项通过，18 张 GTK 截图已刷新并查看（终端面默认扫描线，像素校验 1px/3px 周期；amber/ice chrome 与扫描线色温重映射待后续 token）。Windows 真机与打包验收延后发布前；app id 仍占位 `com.example.scanline`；开发期按用户授权直接在 `main` 提交推送。

## 关键实现裁决 / 限制

- **扫描线（特性 23）**：渐变字符串与原型 `.scan` 完全一致；阴影色取主题 token `shadow-color`（三套 CRT 主题当前共用 `#000000`，与原型一致；amber/ice 色温重映射受限，已在 README/DESIGN 记录）；每窗格叠层覆盖该窗格终端面，regular 分屏与 compact 单窗格均生效；`pointerEvents: "none"` 不拦截输入与文本选择；配置热重载即时显示/隐藏且不重挂会话；`reduceMotion()` 不涉及静态扫描线。叠层测试 `Settings.test.tsx` 断言默认 `scanlines-terminal` 显示、可实时关闭/重开；`Config.test.tsx`/`Crt.test.tsx`/`Runtime.test.tsx` 覆盖解析、默认、合并、非法输入与热重载。
- **协议（特性 21）**：OSC `9;4;0/1/2/3/4` 进度（percent 缺失/非法 → null，clamp 0..100）；OSC `1337;Scanline;` `status` / `agent`（claude/claude-code→claude-code，codex/codex-cli→codex-cli）/ `step`（done|note，净化控制/bidi/零宽，截断 200，上限 50 步）/ `ask`（过信任闸）/ `tokens`（1..1e9，本机日累计上限 1e9）。带内 `status/agent/step/tokens` 只是不可信显示提示，与 host hook 共用状态、可被终端输出伪造（ask 与执行不依赖）。
- **主机 hook 通道**：`TerminalSession.reportProtocol(event, recorded?)` 公开，供受信任集成（agent hook、插件宿主）报告与带内 OSC 相同事件；默认同步活跃块 progress/programStatus，`agent-ask` 仍经 workspace 信任闸。
- **审批警示与分级**：`channel: "in-band"` 永不自动命中白名单；inline 卡与全局浮层都显示「终端输出自报（不可信）」（`approval.selfReported`），审计带 `channel`，块详情时间线本地化提示。`switchAgent` 清非 idle `programStatus`；`closeAgentPane` 在 global 审批/粘贴确认/信任规则/块详情打开时拒绝关闭。
- **审批分级**：`surface: "global" | "inline"`；inline 仅 `inline && !irreversible && agentSessionId && session.agentPaneOpen() && panelForSession(agentSessionId) === panelId`；危险命令或窗格关闭/切换升级/保持 global；全局审批阻止终端输入/导航/浮层，inline 不阻塞终端；allow/allowlist/deny 均 `settleAgentAsk` 并写审计。
- **已知限制（已记 README/DESIGN/STATUS/GTD）**：第三方 agent 直接占用前台 PTY 时，`requestApproval` 的 `commandGate(panelId) === "ok"` 要求会拒绝协议 ask / 窗格输入并回退 idle，需后续 agent-session 宿主集成或 hook 模式；agent 状态与今日 tokens 仅内存；radar 范围为当前 workspace 会话；compact cover 覆盖整个 DockArea（无移动端底部 Tab Bar 映射，‹ Close 一步回终端，切 Tab 不销毁窗格）；radar 与 inline 卡阴影用原型 rgba（DESIGN 偏差）；移动端 OS 通知后续；扫描线在 amber/ice 主题下与原型共用黑色 `shadow-color`，色温重映射待后续。
- **UI 细节（特性 21）**：regular 380px 右 split / compact `absolute inset-0 zIndex 10` 覆盖（Esc/‹ Close 一步回终端）；步骤 done `play success-text` / note `clock warning`；inline 卡 Allow `bg-success/15 text-success-text`、Deny `border-term-sep`；radar `right-3.5 bottom-10 w-[340px]`（compact `left-3 right-3`）`zIndex 18`、`border-brand/40`、五态 dot/chip、去重 agents meta；SessionTab `relative self-stretch` 下缘 2px Progress（determinate / `working` 无 9;4 或 indeterminate `w-1/2` + pulse，`reduceMotion()` 关脉冲）；角标 waiting brand 脉冲 / failed danger；块抽屉筛选 All + 五态。

## 验证与操作坑

- 日常行为验证用 `nsh test`（不要加 `--target linux --headless`，否则 GTK host 下 Terminal sink `app.type` 会被 covered）。
- 截图：`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（13 项、18 张 PNG；可用 `--filter <name>` 单独重拍；全量几分钟到十分钟，适合后台跑）。截图仅证明 Linux GTK 宿主渲染；终端扫描线可用像素周期校验。
- headless fixture 无 dataDir：`AgentFixture.tsx` 用内存 `TrustPersistence`；`AgentPaneApp.tsx` / `AgentRadarApp.tsx` 轮询 `session.text("terminal")` 等待 clean prompt，第二 tab 等 `$` 后延迟 400ms 再 `updateTitle`（避免 bash OSC 标题覆盖），radar 用 `reportProtocol` status waiting-on-user + action「等待审批: …」而不是开 inline 审批（避免窗格遮挡 radar）。
- `nsh test` 支持 `--filter <substring>`。
- 当前 Linux 根分区余量有限，Rust 编译前检查磁盘；不得修改共享 cgroup 限制。
- reviewer 曾多次因网关 524 超时失败；提示词需限定文件范围、压缩输出。

## 本 session 已完成（M4 Beta 特性 23）

- Reviewer：code-reviewer 无阻塞（低优先级测试缺口：分屏/compact 双 pane、TOML 端到端热重载未单测）；design-reviewer 无阻塞（amber/ice 扫描线重映射为 `tokens.json` 源缺口，已记录；README 措辞已修）；补 `Crt.test.tsx` `shadow-color` token 断言。
- 实现：`theme.json` `shadow-color`、`terminal/crt.ts` `scanlineOverlayGradient`、`settings/config.ts`/`runtime.ts` `scanlines` 配置（默认 true、扁平/分组、错误保留）、`TerminalScreen.tsx` 终端叠层、`SettingsFixture.tsx` 开关按钮。
- 测试：`Config.test.tsx`（解析/默认/合并/非法）、`Crt.test.tsx`（渐变字符串）、`Settings.test.tsx`（默认显示 + 实时开关）、`Runtime.test.tsx`（`[appearance] scanlines = false` 热重载）。
- 门禁：`nsh check` 通过；`nsh build` 无 warning（476.2 KB js / 1.3 MB bytecode / 23 assets）；`nsh test` 183 项（182 通过 + 1 跳过）。
- 截图：18 张 GTK 截图刷新并查看，含默认扫描线叠层（像素校验交替行）。
- 文档：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/changelog.md`、本文件。
- 已 commit/push `main`。

## 下一步

1. 按路线图进入 M4 第二步「平台铺开」：读 `docs/feature-roadmap.md` M4 平台交付顺序（macOS + Linux → Web → Android）与 `docs/gtd/next-actions.md`；在 Linux 无头环境先验证 NSH web target / 通用层能力，记录平台边界与验证手段，补对应文档/测试/截图并提交推送 `main`。
2. 发布前再议：Windows 真机验收（ConPTY、DirectWrite、Win32 交互、前台检测与性能）与打包、app id、第三方 agent 占用前台 PTY 的 ask 通道方案。

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
