---
name: no-prose
description: 审计 agent 面向的说明文字，删除不改变未来决策的内容，把可机检的约束优先编码为类型/lint/测试。用于精简 AGENTS.md、skills、agents。
---

# no-prose — 精简 agent 面向文字

范围：`AGENTS.md`、`.claude/skills/**`、`.claude/agents/**`、`docs/STATUS.md`、`docs/gtd/**`、`docs/handoff/**`；不碰产品事实文档（`docs/feature-roadmap.md`、`docs/research/`、`scanline-uiux/`）。

## 流程

1. 逐段检查：这句话是否会改变未来 agent 的决策？
   - 能编码成检查的（类型、lint、测试、脚本）→ 提议做成检查（代码就绪后）；
   - 已被仓库/测试/工具强制的事实 → 提议删除；
   - 纯背景故事且不改变决策 → 提议删除或移入 `docs/changelog.md`。
2. 输出提案清单：文件:位置 / 原文 / 处理（删除 / 改写 / 编码为检查）。
3. **等待用户批准后**再编辑，改动记入 `docs/changelog.md`。
4. 拿不准是否改变决策的，保留并在提案里标注，不擅自删除。
