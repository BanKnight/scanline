---
name: handoff
description: 保存/恢复会话工作状态，防 compact 丢上下文。子命令 save（更新 docs/handoff/current.md 并归档快照）、restore（读 current.md）、list（列历史快照）。在里程碑、阶段收尾、用户切换话题或感知即将 compact 时用 save。
---

# handoff — 会话交接

基地：`docs/handoff/`（`current.md` + `snapshots/`）。

## /handoff save

1. 若 `docs/handoff/current.md` 已存在，先复制归档到 `docs/handoff/snapshots/<YYYYMMDD-HHMM>.md`。
2. 覆盖写入 `docs/handoff/current.md`，包含以下小节：
   - 一句话状态
   - 本 session 焦点
   - 关键决策（本阶段不可丢）
   - 进度（已完成 / 进行中 / 待办——待办只给 GTD 条目指针，不复述清单）
   - 阻塞 / 风险
   - 易丢的关键上下文（工作区状态、未提交改动、临时环境等）
   - 末尾：最后更新时间 + 触发原因

## /handoff restore

- 读 `docs/handoff/current.md`，向用户复述当前状态与下一步，确认衔接。
- SessionStart hook 会自动注入；本命令用于手动恢复。

## /handoff list

- 列出 `docs/handoff/snapshots/` 的历史快照（时间 + 一句话状态）。

## 何时 save

- 完成一个 next-action / 到达里程碑 / 阶段收尾 / 用户切换话题 / 感知 context 接近上限。

## 边界

- 长期决策/规则写 `AGENTS.md`，不要只留在 handoff。
- 全量待办留在 `docs/gtd/next-actions.md`，handoff 只引用当前相关条目。
- 交付过程与验证证据写 `docs/changelog.md`。
