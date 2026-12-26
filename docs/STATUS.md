# 状态看板（STATUS）

> 只保留当前状态快照：当前阶段 / 里程碑基线 / 健康度与风险 / 当前焦点。
> **不设「下一步候选」、不复述待办、不写变更流水**——待办见 [gtd/next-actions.md](gtd/next-actions.md)，变更流水见 [changelog.md](changelog.md)，会话交接见 [handoff/current.md](handoff/current.md)。更新时覆盖改写，不追加历史。

## 当前阶段

- **设计阶段基本完成**：`scanline-uiux/src/` 已到设计规格 v1.10（54 个 HTML 轨页面原型 + `index.html` 图集 + `design_spec.md` + `tokens.json` + 组件层）；文档调研与路线图已就位。
- **实现代码尚未开始**（仓库状态：pre-development）。

## 里程碑基线

- **当前目标**：M0 — 技术验证尖刺（仅 Windows）。出口标准见 [feature-roadmap.md](feature-roadmap.md) 的 M0 清单。
- **后续路径**：M1 Alpha A「First light」→ M2 Alpha B「Daily driver」→ M3 Alpha C「AI surfaces」→ M4 Beta / MVP。

## 健康度 / 阻塞风险

- **[风险] nsh Windows 基础能力未验证**：Terminal 元素 + ConPTY 接线、重输出场景延迟与吞吐尚未 spike。
- **[风险] 渲染能力待验证**：自定义 ANSI 配色、连字（DirectWrite）表现未确认。
- **[风险] 鼠标上报缺口**：nsh Terminal 元素尚未覆盖鼠标上报，需上游 issue / PR 评估。
- **[风险] Android 出包可行性未确认**：nsh Android 样例 APK 能否出包、Terminal 元素能否连 SSH 会话待验证（发布门槛相关）。
- **[风险] 尚无实现代码与自动化验证基线**：除现有 UIUX 原型门禁外，VT/延迟/性能基准尚未建立。

## 当前焦点

- Harness 骨架已落地；下一步进入 **M0 技术验证尖刺（Windows）**。

## 指引

- 具体待办：`docs/gtd/next-actions.md`
- 里程碑定义：`docs/feature-roadmap.md`
- 最近变更：`docs/changelog.md`
