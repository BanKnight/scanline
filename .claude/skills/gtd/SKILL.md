---
name: gtd
description: GTD 任务管理。子命令 inbox（往收件箱加条目）、process（清空 inbox 拆解到 projects/next-actions/someday/waiting）、review（周期回顾，清理重复与归档）。捕获新需求或回顾进度时用。
---

# gtd — 目录式 GTD（防走偏）

基地：`docs/gtd/`（`inbox.md` / `projects/` / `next-actions.md` / `waiting.md` / `someday.md`）。

## /gtd inbox [文本]

- 把文本作为新条目追加到 `docs/gtd/inbox.md`（`- [ ]` + 可选标签）。
- 不评估、不开干，只捕获。

## /gtd process

- 逐条处理 `inbox.md`：
  - 立即可执行 → 转 `next-actions.md`；
  - 多步项目 → 建 `projects/<名>.md`（目标 / 动机 / 成果定义 / 关联）；
  - 等待外部 → `waiting.md`；
  - 暂不做 → `someday.md`。
- 处理完清空 inbox（保留未决项）。

## /gtd review

- 重评 `next-actions.md`：勾选完成项，归档已完成/废弃条目到 `docs/archive/`。
- 重评 `waiting.md`（跟进）、`someday.md`（是否升级）。
- 同步更新 `docs/STATUS.md` 的**当前快照**（只改阶段/健康度/风险，不写待办与流水）。
- 检查重复：STATUS / GTD / handoff 出现同一件事的正文时，按单一事实源归位，只留一处。
- 发现规则需要更新 → `/evolve` 或 `/reflect`。
- 收尾 `/handoff save`。

## 原则

- 任何新需求先进 inbox，不直接开干。
- 开干前必读 `next-actions.md`。
- GTD 只管「下一步做什么」；现状快照归 STATUS，历史归 changelog，会话细节归 handoff。
