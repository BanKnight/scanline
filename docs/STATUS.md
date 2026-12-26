# 状态看板（STATUS）

> 只保留当前状态快照：当前阶段 / 里程碑基线 / 健康度与风险 / 当前焦点。
> **不设「下一步候选」、不复述待办、不写变更流水**——待办见 [gtd/next-actions.md](gtd/next-actions.md)，变更流水见 [changelog.md](changelog.md)，会话交接见 [handoff/current.md](handoff/current.md)。更新时覆盖改写，不追加历史。

## 当前阶段

- **设计阶段基本完成**：`scanline-uiux/src/` 已到设计规格 v1.10（54 个 HTML 轨页面原型 + `index.html` 图集 + `design_spec.md` + `tokens.json` + 组件层）；文档调研与路线图已就位。
- **架构方向已定案**：NSH 官方能力优先（内置 `Terminal` 模拟器、`nsh/base` / `nsh/desktop`）+ 全插件化（[ADR 0001](decisions/0001-plugin-architecture.md)）。
- **实现代码尚未开始**（仓库状态：pre-development）。

## 里程碑基线

- **当前目标**：M0 — 技术验证尖刺（仅 Windows）。裁决范围见 [feature-roadmap.md](feature-roadmap.md) M0；具体动作见 GTD。
- **后续路径**：M1 Alpha A「First light」→ M2 Alpha B「Daily driver」→ M3 Alpha C「AI surfaces」→ M4 Beta / MVP。

## 健康度 / 阻塞风险

- **[风险] NSH 内置模拟器能力边界未实测**：OSC 133 适配、鼠标上报、结构化网格/文本访问、回滚 reflow 是否需要 `TerminalEmulator` swap 尚无结论。
- **[风险] NSH Terminal + ConPTY 接线未验证**：Rust nshm 封装 PTY、`write_bytes` 非 UTF-8 分片、重输出场景延迟与吞吐待 spike。
- **[风险] 插件体系底层未验证**：Cordis 在 NSH QuickJS 的兼容性、`nshpkg` 第三方加载 / capability 收窄 / 多插件隔离与重载回滚待验证。
- **[风险] 渲染能力待验证**：自定义 ANSI 配色（16 色 / 256 色）与连字（DirectWrite）表现未确认。
- **[风险] Android 出包可行性未确认**：nsh Android 样例 APK 能否出包、Terminal 元素能否连 SSH 会话待验证（发布门槛相关）。
- **[风险] 尚无实现代码与自动化验证基线**：除现有 UIUX 原型门禁外，VT/延迟/性能基准尚未建立。

## 当前焦点

- Harness 骨架与架构裁决已落地；下一步进入 **M0 技术验证尖刺（Windows）**。
- 优先级：先完成内置模拟器缺口 / OSC 133 路径、Terminal + ConPTY、插件内核与 `nshpkg` 隔离三项核心裁决，再补插件契约、SSH 栈、shell integration 与信任层 ADR。
- 远程桌面（IronRDP）排期**待定**，不列入当前 v1.0 强制清单。

## 指引

- 具体待办：`docs/gtd/next-actions.md`
- 架构裁决：[decisions/0001-plugin-architecture.md](decisions/0001-plugin-architecture.md)
- 里程碑定义：`docs/feature-roadmap.md`
- 最近变更：`docs/changelog.md`
