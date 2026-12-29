# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（M4 Beta 特性 21「Agent 分屏（仅承载第三方 agent）」实现、reviewer 修复、门禁、截图、文档与提交完成；下一步特性 23 CRT 扫描线滤镜）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C 与 M4 Beta 特性 20「信任基础设施」已落地 `main`（特性 20 提交 `35135e5`）。特性 21「Agent 分屏（仅承载第三方 agent）」已完成实现、code/security/design/perf reviewer 修复、门禁、截图与提交推送 `main`：`terminal/agent.ts`（五态、OSC 9;4 与 `1337;Scanline` 解析/净化/上限、tokens 本机日）、`blocks.ts`/`pump.ts`（块 `progress/programStatus`、protocol 项、`OutputPipeline(onProtocol)`）、`session.ts`（`reportProtocol` 主机 hook 通道、agent/programStatus/agentPaneOpen/tokens、`settleAgentAsk`、`switchAgent`）、`workspace.ts`（agent 窗格/radar、`ApprovalRequest.surface/agentSessionId`、inline 条件与升级 global、`hasGlobalApproval`、`requestAgentInstruction`/`handleAgentAsk` 过闸、`resolveApproval` 结算、`agentSummaries`/`agentWaitingCount`/`jumpToAgent`/`addAgentTokens`）、UI（`AgentPane.tsx` / `AgentRadar.tsx` / `TerminalScreen.tsx` 标签五态角标与双锚点进度 / `BlocksPanel.tsx` 进度条与五态筛选 / `ui/StatusBar.tsx` Agent 段 / `ui/Icon.tsx` `success-text` + `play`/`clock` / `commands.ts` `agent-pane` / `locales/app.yml` en/zh-CN）。reviewer 修复：`closeAgentPane` 守卫；inline/global in-band 自报警示（`approval.selfReported`）；`switchAgent` 清 failed `programStatus`；refused in-band deny 审计；去重 agents 计数 + `agentStatusCounts`；日 tokens 上限 1e9；compact Esc；`reduceMotion()` 关脉冲；`working` 无 OSC 9;4 回落 indeterminate；host `reportProtocol` 同步 BlockStore；图标 14、toolbar label、Manage rules 44pt。全量门禁 `nsh check` 通过、`nsh build` 无 warning（474.8 KB js / 1.3 MB bytecode / 23 assets）、`nsh test` **181 项（180 通过 + 1 跳过 release 延迟基准）**；`.visual/Capture.test.tsx` 13 项通过，`docs/screenshots/` 18 张 GTK 截图已刷新并查看（新增并重拍 `current-agent-pane.png`、`current-agent-radar.png`）。Windows 真机与打包验收延后发布前；app id 仍占位 `com.example.scanline`；开发期按用户授权直接在 `main` 提交推送。

## 关键实现裁决 / 限制

- **协议**：OSC `9;4;0/1/2/3/4` 进度（percent 缺失/非法 → null，clamp 0..100）；OSC `1337;Scanline;` `status` / `agent`（claude/claude-code→claude-code，codex/codex-cli→codex-cli）/ `step`（done|note，净化控制/bidi/零宽，截断 200，上限 50 步）/ `ask`（过信任闸）/ `tokens`（1..1e9，本机日累计上限 1e9）。带内 `status/agent/step/tokens` 只是不可信显示提示，与 host hook 共用状态、可被终端输出伪造（ask 与执行不依赖）。
- **主机 hook 通道**：`TerminalSession.reportProtocol(event, recorded?)` 公开，供受信任集成（agent hook、插件宿主）报告与带内 OSC 相同事件；默认同步活跃块 progress/programStatus，`agent-ask` 仍经 workspace 信任闸。
- **审批警示与分级**：`channel: "in-band"` 永不自动命中白名单；inline 卡与全局浮层都显示「终端输出自报（不可信）」（`approval.selfReported`），审计带 `channel`，块详情时间线本地化提示。`switchAgent` 清非 idle `programStatus`；`closeAgentPane` 在 global 审批/粘贴确认/信任规则/块详情打开时拒绝关闭。
- **审批分级**：`surface: "global" | "inline"`；inline 仅 `inline && !irreversible && agentSessionId && session.agentPaneOpen() && panelForSession(agentSessionId) === panelId`；危险命令或窗格关闭/切换升级/保持 global；全局审批阻止终端输入/导航/浮层，inline 不阻塞终端；allow/allowlist/deny 均 `settleAgentAsk` 并写审计。
- **已知限制（已记 README/DESIGN/STATUS/GTD）**：第三方 agent 直接占用前台 PTY 时，`requestApproval` 的 `commandGate(panelId) === "ok"` 要求会拒绝协议 ask / 窗格输入并回退 idle，需后续 agent-session 宿主集成或 hook 模式；agent 状态与今日 tokens 仅内存；radar 范围为当前 workspace 会话；compact cover 覆盖整个 DockArea（无移动端底部 Tab Bar 映射，‹ Close 一步回终端，切 Tab 不销毁窗格）；radar 与 inline 卡阴影用原型 rgba（DESIGN 偏差）；移动端 OS 通知后续。
- **UI 细节**：regular 380px 右 split / compact `absolute inset-0 zIndex 10` 覆盖（Esc/‹ Close 一步回终端）；步骤 done `play success-text` / note `clock warning`；inline 卡 Allow `bg-success/15 text-success-text`、Deny `border-term-sep`；radar `right-3.5 bottom-10 w-[340px]`（compact `left-3 right-3`）`zIndex 18`、`border-brand/40`、五态 dot/chip、去重 agents meta；SessionTab `relative self-stretch` 下缘 2px Progress（determinate / `working` 无 9;4 或 indeterminate `w-1/2` + pulse，`reduceMotion()` 关脉冲）；角标 waiting brand 脉冲 / failed danger；块抽屉筛选 All + 五态。

## 验证与操作坑

- 日常行为验证用 `nsh test`（不要加 `--target linux --headless`，否则 GTK host 下 Terminal sink `app.type` 会被 covered）。
- 截图：`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（13 项、18 张 PNG；可用 `--filter agent-radar` 单独重拍；全量约 10 分钟，适合后台跑）。截图仅证明 Linux GTK 宿主渲染。
- headless fixture 无 dataDir：`AgentFixture.tsx` 用内存 `TrustPersistence`；`AgentPaneApp.tsx` / `AgentRadarApp.tsx` 轮询 `session.text("terminal")` 等待 clean prompt，第二 tab 等 `$` 后延迟 400ms 再 `updateTitle`（避免 bash OSC 标题覆盖），radar 用 `reportProtocol` status waiting-on-user + action「等待审批: …」而不是开 inline 审批（避免窗格遮挡 radar）。
- `nsh test` 支持 `--filter <substring>`。
- 当前 Linux 根分区余量有限，Rust 编译前检查磁盘；不得修改共享 cgroup 限制。
- reviewer 曾多次因网关 524 超时失败；提示词需限定文件范围、压缩输出。

## 本 session 已完成（M4 Beta 特性 21）

- 协议纯模块、块元数据与会话主机通道、审批分级与 workspace、AgentPane/AgentRadar/StatusBar/TerminalScreen/BlocksPanel/Icon/commands/locales。
- 测试：`Agent.test.tsx` 5 项、`AgentUi.test.tsx` 4 项、`AgentBlocks.test.tsx` 2 项、`AgentFixture.tsx`；修补 3 个测试 helper 的 `CommandBlock` 字面量（`progress`/`programStatus`）。
- 门禁：`nsh check` 通过；`nsh build` 无 warning（474.8 KB js / 1.3 MB bytecode / 23 assets）；`nsh test` 181 项（180 通过 + 1 跳过）。
- reviewer：code/security/design/perf 结论已修并复跑门禁；保留限制：compact 部分触控目标、每事件闭包/tokens 节流、带内显示状态可伪造（已记录）。
- 截图：新建 `.visual/AgentPaneApp.tsx`、`.visual/AgentRadarApp.tsx`，`Capture.test.tsx` 新增 2 项；18 张截图刷新并查看，reviewer 修复后重拍 agent pane/radar。
- 文档：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/changelog.md`、本文件。
- 已 commit/push `main`。

## 下一步

1. 按路线图进入特性 23 CRT 扫描线滤镜：先读 `docs/feature-roadmap.md` 特性 23、`scanline-uiux/src/design_spec.md` §3.2、`themes-tryon.html` `.scan`、`settings-appearance.html` 与 `terminal/crt.ts`/`settings/config.ts`；计划 `[appearance] scanlines` 写入 `scanline.toml`（默认值、即时热重载），终端面用 NSH `View.backgroundImage` `repeating-linear-gradient` 叠层（`pointer-events: none`），记录与路线图「自定义渲染器组件原生逃生舱」的偏差，补测试/截图/文档并提交推送。
2. 发布前再议：Windows 真机验收（ConPTY、DirectWrite、Win32 交互、前台检测与性能）与打包、app id、第三方 agent 占用前台 PTY 的 ask 通道方案。

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
