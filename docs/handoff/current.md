# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-26（harness 骨架落地）

## 一句话状态

Scanline harness 骨架已落地（AGENTS.md + docs 五视角 + skills / agents / hooks），待用户验收；下一步进入 M0 技术验证尖刺。

## 本 session 焦点

- 调研 `agents-remote` / `22router` / `pstack` 的 harness 模式，并按定案落地 Scanline 版本。

## 关键决策（本阶段不可丢）

- 规则 + 大局记忆统一进根 `AGENTS.md`；不再使用 `CLAUDE.md`、`.claude/rules/`、项目 memory 目录。
- 局部方法论进 `.claude/skills/`；reviewer 进 `.claude/agents/`；hooks 进 `.claude/hooks/`（`.claude/settings.json` 仅注册 hooks）。
- 四类文档职责分离：`docs/STATUS.md`（现状）· `docs/gtd/`（行动）· `docs/changelog.md`（历史）· `docs/handoff/`（会话接力）。
- `.zcode/workflows/uiux-regression-qa.dwf.ts` 原样保留，不改。
- pstack 只吸收 `reflect` / `no-prose` / `correct`（后续有真实应用时再做 verification skill）。

## 进度

- **已完成**：harness 骨架文件创建（清单与说明见 `docs/changelog.md` 2026-12-26）。
- **进行中**：等待用户验收 harness。
- **待办**：`docs/gtd/next-actions.md` 的 `@m0-tech-validation` 分组。

## 阻塞 / 风险

- 无（等待验收）。

## 易丢的关键上下文

- `AGENTS.md` 是唯一常驻入口；不要恢复 `.claude/rules/`、`.claude/gtd/`、`.claude/handoff/`、项目 memory 目录。
- STATUS / GTD / handoff / changelog 不互相复述，只链接。
- 当前尚无实现代码；`.codegraph/` 尚未建立。
