# M0 技术验证尖刺

- **目标**：在写正式代码前，用一次性 spike 裁决 NSH 官方能力、Terminal + PTY/ConPTY 接线、命令块适配与插件内核的关键风险。
- **执行环境**：当前开发机为 Linux 无头环境，用 headless / tui / web / Xvfb GTK 验证通用层。Windows 真机实测按 2026-12-27 用户裁决延后到发布前再议（见 [../waiting.md](../waiting.md)），不作为 M0 或当前开发的阻塞项。日常验证循环见 `.claude/skills/dev-loop/SKILL.md`。
- **动机**：Windows 是竞品最弱处与开发者主力机；NSH 尚年轻，且已定案「NSH 官方能力优先 + 全插件化」，核心假设必须尽早验证，失败即按 ADR 0001 的替代路径重议。
- **成果定义**：`docs/feature-roadmap.md` M0 裁决范围全部有结论（通过 / 不通过 / 需替代方案），且关键数字与结论记入 `docs/changelog.md`。
- **关联**：`docs/feature-roadmap.md` M0；`docs/decisions/0001-plugin-architecture.md`；`AGENTS.md` 的 nsh 风险对冲；`docs/gtd/waiting.md`（Windows 真机实测）。
- **优先级（2026-12-26 拍板；2026-12-27 更新）**：三项核心裁决（①内置模拟器能力清单、②Terminal + PTY/ConPTY 接线、③插件内核与 `nshpkg` 宿主路径）的 Linux 无头验证已完成；Windows 真机实测延后到发布前再议；OSC 133 剩余集成按用户 2026-12-27 指示后续再看。当前进入开发准备：先落插件宿主契约与信任层 ADR，再起 M1 骨架（见 `../next-actions.md` 的 `@dev-prep`）。
- **当前阶段**：Linux 侧验证完成——TSX / mixed / GTK headless 回路已通；内置模拟器能力清单已实测（OSC 133/鼠标/reflow 缺口、标题/响铃、自定义 ANSI 配色 web PNG 像素）；插件内核 Cordis 与 `nshpkg` 签名/capability 门已验证；官方 Extension 同 VM 共享宿主 `Access` 已按签名信任模型接受（隔离为可选增强）；官方 Extension 宿主路径（`/tmp/nsh-host-ext-spike`，Rust `Headless` 2/2）已验证 `Extensions.activate(api)`、自建 UI slot/命令 registry、安装/升级/失败回滚/多插件隔离/卸载、capability ceiling、重启 `updates::extensions_to_run` 持久化激活；PTY ↔ Terminal 数据通路、`portable-pty 0.9.0`、mixed nshm `Pty` 桥接（单/双会话、resize、退出码、debug/release 吞吐与延迟）、TSX `<Terminal>` + `Pty` 端到端、OSC 133 解析/块存储原型及真实 bash integration 端到端均已验证；ConPTY 接口与 `portable-pty` Windows `ConPtySystem` 已文档确认。余下工程项（PTY 输出缓冲/背压、事件驱动、`write_bytes` 字节边界、插件宿主资源限制与正式路径配置）转 `@dev-prep`；Windows 真机项移入 waiting。
- **下一步**：见 `../next-actions.md` 的 `@dev-prep`（当前）与 `@m0-tech-validation`（Linux 余项）。
