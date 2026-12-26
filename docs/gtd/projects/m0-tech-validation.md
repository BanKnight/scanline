# M0 技术验证尖刺

- **目标**：在写正式代码前，用一次性 spike 裁决 NSH 官方能力、Windows + ConPTY、命令块适配与插件内核的关键风险。
- **动机**：Windows 是竞品最弱处与开发者主力机；NSH 尚年轻，且已定案「NSH 官方能力优先 + 全插件化」，核心假设必须尽早验证，失败即按 ADR 0001 的替代路径重议。
- **成果定义**：`docs/feature-roadmap.md` M0 裁决范围全部有结论（通过 / 不通过 / 需替代方案），且关键数字与结论记入 `docs/changelog.md`。
- **关联**：`docs/feature-roadmap.md` M0；`docs/decisions/0001-plugin-architecture.md`；`AGENTS.md` 的 nsh 风险对冲。
- **优先级（2026-12-26 拍板）**：先裁决①内置模拟器缺口与 OSC 133 适配路径、②Terminal + ConPTY 接线、③插件内核与 `nshpkg` 隔离；三项有结论后再补插件契约、SSH 栈、shell integration 与信任层 ADR。
- **当前阶段**：未开始（待启动）。
- **下一步**：见 `../next-actions.md` 的 `@m0-tech-validation` 分组。
