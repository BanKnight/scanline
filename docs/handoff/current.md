# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-26（远程桌面改待定 + 确认 M0 优先级）

## 一句话状态

Harness、架构裁决（ADR 0001）、官方 `nsh` skill 与 M0 优先级均已落地；下一步进入 M0 技术验证尖刺，先做三项核心裁决。

## 本 session 焦点

- 完成技术讨论并定案：NSH 内置 `Terminal` 模拟器与官方组件优先；TS/TSX 插件可改 UI、增删功能；全产品插件化组成（参考 Pi 官方客户端与 DeepSeek Harness/Cordis）。
- 落地 `docs/decisions/0001-plugin-architecture.md`，同步 AGENTS.md / roadmap / STATUS / GTD / changelog。
- 安装 `longbridge/nsh` 官方 skill 到 `.claude/skills/nsh/`；记录 NSH 官方推荐的 `huacnlee/cargo` 构建磁盘策略。
- 拍板远程桌面（IronRDP）排期待定；确认 M0 先做三项核心裁决的优先级。

## 关键决策（本阶段不可丢）

- **模拟器**：默认用 NSH 内置 `Terminal`（`nsh/base`，Rust + `vte`）；不自研模拟器；仅 M0 发现硬缺口时经 `TerminalEmulator` swap API 接成熟库（如 libghostty-vt），视图与事件仍留在 NSH。
- **组件**：优先 `nsh/base`、`nsh/desktop` 与标准模块；CRT 视觉先走 tokens / style / Tailwind，原生组件仅作逃生舱。
- **全插件化**：内核只留 NSH host / TSX runtime / `nshpkg` 沙箱桥接 + 组合内核（service / inject / typed events / effects / commands）+ 原生终端热路径 + 信任持久化底座；第一方功能同走公开扩展 API。
- **插件分层**：第三方 `nshpkg`（TSX/QuickJS/capabilities）只扩展、不替换内核或核心服务；核心 service 替换仅授予可信内置插件或明确授权场景；热路径不经过插件边界；长期会话/PTY/块日志归原生存活。
- **组合语义**：借鉴 Cordis / DeepSeek Harness（service definition/provider/consumer、inject、typed events 派发模式、reversible effects、profile/bundle/layer、durable/live/capability 事件域）；M0 实测 Cordis 核心能否跑在 NSH QuickJS 下，否则做轻量 TS 内核。
- **既有规则**：`.zcode/workflows/uiux-regression-qa.dwf.ts` 原样保留；AGENTS.md 唯一常驻入口；五视角文档互不复述。
- **Rust 构建**：使用 NSH 官方推荐的 `huacnlee/cargo`（跨项目共享构建产物并限制 build 目录体积），避免 Rust 编译占满磁盘。
- **官方 skill**：NSH 开发/评估先加载 `.claude/skills/nsh/SKILL.md` 及其 `references/`。
- **远程桌面**：排期待定，不列入当前 v1.0 强制清单；保留会话类型插件化接缝。
- **推进优先级（2026-12-26 拍板）**：先完成三个 M0 核心裁决（内置模拟器缺口 + OSC 133 路径、Terminal + ConPTY、插件内核 + `nshpkg` 隔离），再补插件契约、SSH 栈、shell integration、信任层 ADR。

## 进度

- **已完成**：ADR 0001 已提交（`601fb19`）；官方 `nsh` skill 与 Rust 构建策略已提交（`8863244`）；远程桌面改待定与 M0 优先级已落文档并提交；AGENTS.md、feature-roadmap、STATUS、GTD、changelog、decisions 索引、handoff 均已同步。
- **进行中**：准备进入 M0 技术验证尖刺（Windows）。
- **待办**：`docs/gtd/next-actions.md` 的 `@m0-tech-validation`（含 `huacnlee/cargo`、NSH Terminal + ConPTY、内置模拟器能力与 OSC 133 路径、插件内核与 `nshpkg` 隔离）。

## 阻塞 / 风险

- NSH 内置模拟器能力边界（OSC 133、鼠标上报、结构化网格、配色、连字）未实测。
- NSH Terminal + PTY/ConPTY、`write_bytes` 非 UTF-8 分片、重输出性能未验证。
- Cordis 在 NSH QuickJS 的兼容性、`nshpkg` 第三方加载 / capability 收窄 / 多插件隔离未验证。
- Rust 编译产物体积大，需在 M0 先安装并验证 `huacnlee/cargo`。

## 易丢的关键上下文

- `docs/decisions/0001-plugin-architecture.md` 是插件架构与模拟器选型的权威裁决；旧「自研 ScanlineCore / v0.2 替换内置模拟器」路线已废弃。
- 第三方插件只扩展、不替换核心服务；第一方功能也走公开扩展 API，不做双轨。
- M0 路线图只写裁决范围；具体动作与勾选在 GTD。
- 当前尚无实现代码；`.codegraph/` 尚未建立。

## 提醒

- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
