# 状态看板（STATUS）

> 只保留当前状态快照：当前阶段 / 里程碑基线 / 健康度与风险 / 当前焦点。
> **不设「下一步候选」、不复述待办、不写变更流水**——待办见 [gtd/next-actions.md](gtd/next-actions.md)，变更流水见 [changelog.md](changelog.md)，会话交接见 [handoff/current.md](handoff/current.md)。更新时覆盖改写，不追加历史。

## 当前阶段

- **设计阶段基本完成**：`scanline-uiux/src/` 已到设计规格 v1.10（54 个 HTML 轨页面原型 + `index.html` 图集 + `design_spec.md` + `tokens.json` + 组件层）；文档调研与路线图已就位。
- **架构方向已定案**：NSH 官方能力优先（内置 `Terminal` 模拟器、`nsh/base` / `nsh/desktop`）+ 全插件化（[ADR 0001](decisions/0001-plugin-architecture.md)）。
- **开发环境**：当前开发机为 Linux 无头环境；日常以 headless / web / TUI 快反馈；Windows 仍是 M0–M3 唯一验收平台（开发原则见 [dev-loop skill](../.claude/skills/dev-loop/SKILL.md)）。
- **实现代码尚未开始**（仓库状态：pre-development；M0 尖刺使用 `/tmp` 下的临时 NSH 验证 app，未入库）。

## 里程碑基线

- **当前目标**：M0 — 技术验证尖刺（Windows 验收；Linux 无头可先验通用层）。裁决范围见 [feature-roadmap.md](feature-roadmap.md) M0；具体动作见 GTD。
- **后续路径**：M1 Alpha A「First light」→ M2 Alpha B「Daily driver」→ M3 Alpha C「AI surfaces」→ M4 Beta / MVP。

## 健康度 / 阻塞风险

- **[风险] NSH 内置模拟器能力边界部分确认**：源码审计 + `/tmp/nsh-terminal-spike` 实测确认 OSC 133 被忽略（已由应用层 tee + 解析器兜底，用户 2026-12-27 指示剩余集成后续再看）、鼠标上报 1000/1002/1003/1006 无响应、resize 无 reflow、标题/响铃事件正常；TSX 无结构化网格/逐 cell 样式访问，自定义 ANSI 配色（16 色 palette / 256 色 cube / 24-bit）经 web PNG 验证正常；鼠标与 reflow 需评估上游 issue #3701/PR、swap API 或原生组件逃生舱；Windows DirectWrite/连字与 Win32 交互已做文档确认，实机仍待 Windows 验证。
- **[风险] NSH Terminal + ConPTY 接线部分验证**：Linux 已验证 `libc::openpty` PTY ↔ Terminal `write_bytes`/`onData`/`onResize`、非法/分段 UTF-8；`portable-pty 0.9.0` 独立尖刺 2/2 通过；mixed nshm `Pty` 桥接 4/4 通过（单/双会话、resize、退出码、1 MiB 吞吐 debug 8.1–12.5 / release 12.66 MiB/s、平均往返 5.2ms 受 5ms 轮询粒度限制）；TSX `<Terminal>` + `Pty` 端到端通过（流式 `TextDecoder` + `ref.write(string)`、`onData`、`onResize`）。待办：ConPTY Windows 实机验收、输出缓冲上限/背压、事件驱动替代轮询、TSX `TerminalRef` 无 `write_bytes` 的字节精确边界。
- **[风险] 插件体系底层部分验证**：Cordis 4.0.0-rc.16 核心在 NSH QuickJS 下通过 service/inject/events/effects/disposer 最小验证；`nshpkg` 自签包发布/校验、篡改与错误 root 拒绝、capability 拒绝已验证；官方 Extension 宿主路径 Linux 已验证（`/tmp/nsh-host-ext-spike`，Rust `Headless` 2/2）：`Extensions.activate(api)` + 自建 UI slot/命令 registry/disposer、安装/升级/失败回滚/多插件隔离/卸载、capability ceiling 拒绝、重启 `updates::extensions_to_run` 后 `current.nshpkg` 以 `@running` 激活；证实扩展运行时共享宿主 `Access`（扩展声明 capability 仅安装期 ceiling），同 VM 无每插件沙箱已按签名信任模型接受（更强隔离列为可选增强）。余下：宿主注册表资源限制与 owner id 伪造边界、正式宿主 `${dataDir}`/`support_dir` 对接、Windows 目标宿主行为。
- **[风险] 渲染能力部分验证**：Linux web PNG 像素已验证自定义 ANSI 配色（16 色 `palette` 索引覆盖、256 色 cube、24-bit 原值、默认前景/背景/光标；见 2026-12-27 changelog）；文档已确认 Windows 由 Win32 + Direct2D + DirectWrite（Windows 10 1809+）绘制、DirectWrite 支持 OpenType 高级排版，Terminal 无连字/font-feature prop 且未应用 `font_feature_settings`；连字默认表现与 Windows 真平台呈现仍待实机确认；TUI `nsh-tui-cells` 颜色字段仅为近似命名/属性，精确配色需用 web PNG 或真平台截图。
- **[风险] Linux 无头开发机磁盘需持续监控**：根分区 59G，当前余约 16G；Rust 共享构建缓存 `~/.cargo/targets/shared-deps` 约 9.6G（debug+release）、宿主测试 target 缓存约 429M、`~/.cargo/registry` 约 435M；首次编译/切换 profile 前需检查余量并按需清理。`9router` 的 compose 文件与 4.3M 数据目录仍保留在 `/home/deploy/docker/9router`。
- **[风险] Windows 真平台验收需外部接入**：本机无法运行 `--target windows`；ConPTY、DirectWrite、性能与目标宿主行为验收需远程 Windows 机或 CI runner（出包可行性不单列验证，市场已验证）。

## 当前焦点

- Harness、ADR 0001、官方 `nsh` skill 与 `dev-loop` 验证循环已落地；Linux 无头工具链（GTK4 / Xvfb / clang / Rust / `huacnlee/cargo`）已补全，TSX、mixed、GTK headless 回路已验证；M0 第一项「内置模拟器能力清单」已完成 Linux 实测（OSC 133 走应用层 tee、鼠标/reflow 为缺口）；插件内核 Cordis 核心、`nshpkg` 签名/capability 门与官方 Extension 宿主路径（激活/UI slot/命令注册/升级回滚/多插件隔离/持久化/ceiling 校验）已验证，官方 Extension 同 VM 共享宿主 `Access` 已按签名信任模型接受（隔离为可选增强）；Linux PTY ↔ Terminal 数据通路、`portable-pty`、mixed nshm `Pty` 桥接（多会话/release 基准）与 TSX `<Terminal>` 端到端已验证；OSC 133 解析/块存储原型、真实 bash integration 与自定义 ANSI 配色（web PNG 像素）已验证；Windows 项（ConPTY、DirectWrite/连字、Win32 交互、目标宿主）已完成文档确认；下一步为 ConPTY Windows 实机验收、插件宿主资源限制与 Windows 实机验收；OSC 133 剩余集成按用户指示后续再看；具体动作见 GTD。
- 优先级：先完成 Terminal + ConPTY 接线、插件内核与 `nshpkg` 宿主路径，并收口内置模拟器/Windows 文档确认清单与实机验收，再补插件契约、SSH 栈、shell integration 与信任层 ADR。
- 远程桌面（IronRDP）排期**待定**，不列入当前 v1.0 强制清单。

## 指引

- 具体待办：`docs/gtd/next-actions.md`
- 架构裁决：[decisions/0001-plugin-architecture.md](decisions/0001-plugin-architecture.md)
- 里程碑定义：`docs/feature-roadmap.md`
- 最近变更：`docs/changelog.md`
