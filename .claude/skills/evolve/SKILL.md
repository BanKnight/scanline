---
name: evolve
description: Harness 周期体检与规则进化：审计 AGENTS.md、skills、agents、文档指针，合并重复、删除过时内容、确保不冲突。里程碑回顾或 /gtd review 发现规则缺口时用。
---

# evolve — Harness 进化

## 流程

1. **Observe**：从 handoff / GTD review / reflect 反馈 / reviewer 反复指出的问题中收集信号。
2. **Evaluate**：判断是否值得改、改成什么、影响哪些文件（AGENTS.md / skills / agents / docs 指针）。
3. **Update**：按归属改写：
   - 全局底线与大局记忆 → `AGENTS.md`（保持精简，细节链接出去）；
   - 局部方法 → `.claude/skills/*/SKILL.md`；
   - 长期知识 → `docs/`；
   - 过时内容 → 删除或归档，不留互相矛盾的指令。
4. **Verify**：检查与相邻条目、`docs/` 长期文档不冲突；不改 `.zcode/` 工作流本体。
5. **记录**：在 `docs/changelog.md` 记一条进化记录（改了什么、为什么、何时）。

## 红线

- `AGENTS.md` 是唯一常驻入口，不重新引入 `CLAUDE.md` / `.claude/rules/` / 项目 memory 目录。
- 进化是增量的；每条规则保留来源（实战教训 / 用户指示 / 调研结论）。
- 不删除未确认的裁决；删除需用户批准并在 changelog 留痕。
