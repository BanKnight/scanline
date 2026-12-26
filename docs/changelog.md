# 变更日志（Changelog）

> 项目变更 / 交付 / 规则进化的**唯一流水账**（倒序追加）。
> 当前状态快照见 [STATUS.md](STATUS.md)；待办见 [gtd/next-actions.md](gtd/next-actions.md)；会话交接见 [handoff/current.md](handoff/current.md)。

## 2026-12-26 — 🧭 远程桌面改待定 + 确认 M0 优先级

- **远程桌面（RDP / IronRDP）排期改为待定**：用户拍板；从 `docs/feature-roadmap.md` 的 v1.0 强制清单与当前完整性承诺中移除相关强制表述，保留会话类型插件化接缝和 IronRDP 候选路线。同步清理路线图内「v1.0 强制 / 1.x 待定」的口径冲突。
- **M0 优先级确认**：先完成三个核心裁决——① NSH 内置模拟器缺口与 OSC 133 适配路径；② Terminal + ConPTY 接线；③ 插件内核与 `nshpkg` 隔离。三项有结论后，再补插件契约、SSH 栈、shell integration 与信任层 ADR。
- **文档同步**：`docs/feature-roadmap.md`、`docs/gtd/next-actions.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/STATUS.md`、`docs/handoff/current.md`。

## 2026-12-26 — 📦 安装 NSH 官方 skill 与 Rust 构建磁盘策略

- **官方 skill**：将 `longbridge/nsh` 官方 `skills/nsh/` 原样安装到 `.claude/skills/nsh/`——`SKILL.md` + 9 个 `references/`（`coding-guides`、`mixed`、`rust`、`rust-ui`、`rust-recipe`、`rust-testing`、`tooling`、`tsx`、`tsx-recipe`）；后续 NSH 开发/评估先加载该 skill，避免凭记忆下判断。官方安装入口为 `npx skills add longbridge/nsh`，本次按项目 `.claude/skills/` 约定落盘且未改动内容。
- **Rust 构建空间**：按 NSH 官方文档记录：使用 `huacnlee/cargo` 作为 `~/.cargo/bin/cargo` 的 drop-in 替代（跨项目与 Git worktree 共享依赖构建产物，并自动限制 build 目录体积），避免 Rust 编译占满磁盘；已写入 `AGENTS.md` 技术栈基线与 GTD M0 待办。
- **文档同步**：更新 `AGENTS.md`（技术栈、工具优先、目录索引）、`docs/gtd/next-actions.md`（新增 Rust 构建工具链动作）、`docs/handoff/current.md`。
- **验证**：官方 skill 10 个文件已落盘（`find` 核对列表与大小）；`.zcode` 等未改动。

## 2026-12-26 — 🏗️ 架构定案：NSH 官方能力优先 + 全插件化（ADR 0001）

用户拍板三条核心原则：模拟器不自研、NSH 官方组件与内置能力优先；插件由 TS/TSX 编写且可改 UI、增删功能；整个产品按插件化组成。据此形成 [ADR 0001](decisions/0001-plugin-architecture.md) 并同步项目记忆与执行队列。

- **模拟器与组件**：默认使用 NSH 内置 `Terminal`（Rust + `vte`）与 `nsh/base` / `nsh/desktop`；废弃自研 `ScanlineCore` / 替换内置模拟器的旧路线。仅当 M0 实测发现硬缺口时，经 `TerminalEmulator` swap API 接成熟库（如 libghostty-vt）或以原生组件逃生舱补齐；不自研模拟器。
- **全插件化**：内核仅保留 NSH host / TSX runtime / `nshpkg` 沙箱桥接、组合内核（service / inject / typed events / effects / commands）、原生终端热路径（PTY / VT / 网格 / OSC 133 / 块存储 / 渲染）与信任持久化底座。第一方功能与第三方插件统一走公开扩展 API；第三方 `nshpkg` 只扩展、不替换核心服务；热路径不经过插件边界。
- **参考吸收**：Pi 官方客户端的 TS 扩展开发者体验（事件、命令、工具、UI、热重载），DeepSeek Harness / Cordis 的组合语义（context service、inject、typed events、reversible effects、profile / bundle / layer、durable/live/capability 事件域）；安全模型采用 NSH 沙箱与 Scanline 信任链路，不照搬 Pi 的全权限进程内扩展。
- **文档同步**：更新根 `AGENTS.md` 技术栈 / 产品骨架 / nsh 风险对冲 / 不做清单；更新 `docs/feature-roadmap.md` 架构前提、特性 12（命令块核心适配层）、特性 29（全插件化）、M0 裁决范围、M2 出口标准与决策记录（新增第 6 条）；更新 `docs/STATUS.md` 阶段 / 风险 / 焦点；更新 `docs/gtd/next-actions.md` 与 `projects/m0-tech-validation.md`（NSH 内置模拟器能力、PTY、命令块适配、Cordis/nshpkg 插件内核等 M0 动作）；`docs/decisions/README.md` 增加 ADR 索引。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、`docs/research/`。

### 规则 / 流程进化

- 架构类裁决以 ADR 承载背景与权衡；`AGENTS.md` 只保留长期稳定结论，路线图与 GTD 同步删除被替代的旧路线（自研 `ScanlineCore`），避免文档间冲突。M0 路线图的检查项改为裁决范围，具体动作与勾选统一归 GTD。

## 2026-12-26 — 🧰 Harness 骨架落地（AGENTS.md + docs 五视角 + skills/agents/hooks）

按讨论定案落地 Scanline 的工程 harness，去除对 Claude 生态目录的依赖（除 skills / agents / hooks 外）。

- **常驻入口**：新增根 `AGENTS.md`——全局底线 + 项目大局记忆 + 文档职责 + 目录索引；不再使用 `CLAUDE.md`、`.claude/rules/`、`.claude/projects/*/memory/`。
- **五视角文档分离**：新增 `docs/STATUS.md`（现状快照）、`docs/changelog.md`（本文件，历史流水）、`docs/gtd/`（`inbox.md` / `next-actions.md` / `projects/` / `waiting.md` / `someday.md`，行动队列）、`docs/handoff/`（`current.md` + `snapshots/`，会话交接）；新增 `docs/decisions/README.md`（ADR 约定）与 `docs/archive/README.md`（归档约定）。
- **GTD 初始内容**：`docs/gtd/next-actions.md` 收录 M0 技术验证尖刺的 6 条可执行动作 + `projects/m0-tech-validation.md` 项目档案（对应 `docs/feature-roadmap.md` M0，仅定义执行队列，不重复路线图出口标准）。
- **Skills**：新增 `.claude/skills/{handoff,gtd,reflect,evolve,no-prose,correct}/SKILL.md`——吸收 agents-remote 的 handoff/GTD/evolve 与 pstack 的 reflect / no-prose / correct 思路，路径全部改为 `docs/`。
- **Reviewer 子代理**：新增 `.claude/agents/{code-reviewer,security-reviewer,design-reviewer,perf-reviewer}.md`，按 Scanline 技术栈与设计权威适配。
- **Hooks**：新增 `.claude/hooks/session-start.sh`（注入 `docs/handoff/current.md` + 启动提醒）与 `.claude/hooks/precompact.sh`（compact 前注入）；`.claude/settings.json` 仅用于注册这两个 hooks。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、`docs/feature-roadmap.md`、`docs/research/` 均原样保留。
- **验证**：核对新增文件清单；`git status` 确认 `.zcode/` 无变更。

### 规则 / 流程进化

- 初始落地：确立「单一事实源 + 五视角分离」规则——同一事实只在一处写正文，STATUS/GTD/handoff/changelog 互不复述；出现具体动作/勾选框归 GTD，验证证据归 changelog，长期裁决归 AGENTS.md，会话续接细节归 handoff。
