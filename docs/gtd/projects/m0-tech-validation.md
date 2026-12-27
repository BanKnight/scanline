# M0 技术验证尖刺

- **目标**：在写正式代码前，用一次性 spike 裁决 NSH 官方能力、Windows + ConPTY、命令块适配与插件内核的关键风险。
- **执行环境**：当前开发机为 Linux 无头环境，可先用 headless / tui / web / Xvfb GTK 验证通用层；Windows 真平台项（ConPTY、DirectWrite、打包、性能等）必须在 Windows（远程机或 CI runner）验收。日常验证循环见 `.claude/skills/dev-loop/SKILL.md`。
- **动机**：Windows 是竞品最弱处与开发者主力机；NSH 尚年轻，且已定案「NSH 官方能力优先 + 全插件化」，核心假设必须尽早验证，失败即按 ADR 0001 的替代路径重议。
- **成果定义**：`docs/feature-roadmap.md` M0 裁决范围全部有结论（通过 / 不通过 / 需替代方案），且关键数字与结论记入 `docs/changelog.md`。
- **关联**：`docs/feature-roadmap.md` M0；`docs/decisions/0001-plugin-architecture.md`；`AGENTS.md` 的 nsh 风险对冲。
- **优先级（2026-12-26 拍板；2026-12-27 更新）**：继续推进②Terminal + ConPTY 接线、③插件内核与 `nshpkg` 宿主路径，收口①内置模拟器/Windows 文档清单与实机验收；OSC 133 剩余集成按用户 2026-12-27 指示后续再看。三项有结论后再补插件契约、SSH 栈、shell integration 与信任层 ADR。
- **当前阶段**：进行中（Linux 无头工具链已补全，TSX / mixed / GTK headless 回路已验证；第一项内置模拟器能力清单已完成 Linux 实测，自定义 ANSI 配色经 web PNG 像素验证，Windows DirectWrite/连字与 Win32 交互已做文档确认；第三项插件内核已完成 Cordis 与 `nshpkg` 签名/capability 验证，官方 Extension 无每插件沙箱已按签名信任模型接受（隔离为可选增强），dev host 无 `updater_config` 故运行期安装/激活需 packaged app 或 Rust engine；第二项 Linux PTY ↔ Terminal 数据通路、OSC 133 解析/块存储原型及真实 bash integration → PTY tee → Terminal/BlockStore 端到端已验证，ConPTY 接口与 `portable-pty` Windows `ConPtySystem` 已文档确认，`portable-pty`/mixed 封装、多会话与 Windows 实机待验证）。
- **下一步**：见 `../next-actions.md` 的 `@m0-tech-validation` 分组。
