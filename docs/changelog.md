# 变更日志（Changelog）

> 项目变更 / 交付 / 规则进化的**唯一流水账**（倒序追加）。
> 当前状态快照见 [STATUS.md](STATUS.md)；待办见 [gtd/next-actions.md](gtd/next-actions.md)；会话交接见 [handoff/current.md](handoff/current.md)。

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
