# ADR（架构决策记录）

> 用于记录**影响架构、难以回退**的裁决（例如：技术选型、边界划分、协议/数据模型决策）。
> 短小的日常决策留在 `AGENTS.md` 的大局记忆；需要背景、选项权衡、后果的决策写 ADR。

## 约定

- 文件名：`NNNN-kebab-title.md`（四位递增编号，如 `0001-vt-core-boundary.md`）。
- 结构：`状态（提议/已接受/已废弃）` · `背景` · `决策` · `选项与权衡` · `后果`。
- 已废弃的 ADR 保留原文并标注状态，不直接删除；变更在 `docs/changelog.md` 留记录。

## 当前 ADR

- [0001-plugin-architecture.md](0001-plugin-architecture.md) — NSH 官方能力优先与全插件化架构（已接受）
- [0002-plugin-host-contract.md](0002-plugin-host-contract.md) — 插件宿主契约与信任层（已接受）
