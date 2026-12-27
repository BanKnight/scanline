# 下一步行动（Next Actions）

> 开干前先看这里；**只放当前可执行动作**。完成后勾选，定期 `/gtd review` 归档到 `docs/archive/`。
> 现状看 [../STATUS.md](../STATUS.md)；里程碑出口标准看 [../feature-roadmap.md](../feature-roadmap.md)。

## @m0-tech-validation（Windows 验收；Linux 无头可先验通用层；对应 `docs/feature-roadmap.md` M0）

项目档案：[projects/m0-tech-validation.md](projects/m0-tech-validation.md)

> **优先级（2026-12-26 拍板；2026-12-27 更新）**：继续推进② Terminal + ConPTY 接线、③ 插件内核/nshpkg 宿主路径，并收口①内置模拟器与 Windows 文档确认清单；OSC 133 已确认走应用层 tee + 解析器，剩余集成按用户 2026-12-27 指示「后续再看」，当前不继续投入。三项有结论后，再补插件契约、SSH 栈、shell integration 与信任层 ADR。
> **环境标签**：`[Linux 可先验]` 表示可先在当前 Linux 无头环境做通用层验证；`[Windows 必验]` 表示必须到 Windows 真平台验收。标签只表示最早可验证环境，Windows 结论仍需 Windows 证据。操作矩阵见 `.claude/skills/dev-loop/SKILL.md`。

- [x] [Linux 可先验] Linux 无头 TSX 快反馈回路：安装 `nsh 0.11.1`，复用现有 Chromium 148，安装 `tui` / `web` runtime；最小 hello app 跑通 `nsh check` → `nsh build` → `nsh test` → `nsh test --target tui`（cells JSON）→ `nsh test --target web`（PNG 截图）；证据见 `docs/changelog.md`
- [x] [Linux 可先验] 补全 Linux 无头工具链：GTK4 开发库、Xvfb、clang、rustup + `huacnlee/cargo` + `wasm32-unknown-unknown`；GTK headless 与 mixed check/test 已验证，证据见 `docs/changelog.md`（2026-12-27 条目）
- [ ] [Windows 必验] nsh Windows hello app 跑通：`nsh run --target windows`
- [x] [Linux 可先验] Rust 构建工具链：安装 huacnlee/cargo 0.103.0-6（NSH 官方推荐），mixed app 已通过其共享 `~/.cargo/targets/shared-deps` 构建；证据与磁盘占用见 `docs/changelog.md`（2026-12-27 条目）
- [ ] [Linux 可先验 · Windows 必验] NSH Terminal + ConPTY 最小接线 spike：Linux 已完成——`libc::openpty` 验证 PTY ↔ Terminal 的 `write_bytes` / `onData` / `onResize`；`portable-pty` 0.9.0 独立尖刺 2/2 通过（spawn/读写/resize/退出 42/kill 清理）；mixed nshm `Pty` 桥接 4/4 测试通过（单会话、双会话独立、1 MiB 吞吐 debug 8.1–12.5 MiB/s / release 12.66 MiB/s、平均命令往返 5.2ms 受 5ms 轮询限制）；TSX `<Terminal>` + `Pty` 端到端通过（`TextDecoder` 流式解码 + `ref.write`、`onData`、`onResize` → `stty size` 匹配 headless 布局；见 2026-12-27 changelog）。文档已确认 ConPTY 接口与 `portable-pty` Windows `ConPtySystem`。余下：ConPTY Windows 实机集成（测试需改为 PowerShell/cmd 与 Windows 路径）、输出缓冲上限/背压与事件驱动替代 JS 轮询、`TerminalRef.write(string)` 无 `write_bytes` 的字节精确边界确认（当前非法字节 U+FFFD）
- [ ] [Linux 可先验 · Windows 必验] NSH 内置模拟器能力清单实测：Linux 已确认 OSC 133 被忽略、鼠标上报缺失、无 reflow、标题/响铃与 `text()` 正常、TSX 无结构化网格/逐 cell 样式访问、自定义 ANSI 配色（16 色 palette / 256 色 cube / 24-bit）正常（见 2026-12-27 changelog）；文档已确认：NSH Windows 使用 Win32 + Direct2D + DirectWrite（Windows 10 1809+），DirectWrite 支持 OpenType 高级排版；Terminal 仅暴露 `fontFamily`/`fontSize`/`lineHeight` 无连字/font-feature prop，`nsh-core` 有 `font_feature_settings` 但 Terminal 未应用，连字默认表现需 Windows 实机确认；Win32 交互（键盘/IME/标题栏/菜单/托盘/全局快捷键）有 `nsh/desktop` 与 Windows 文档说明，实际行为仍为 Windows 必验；并整理「通过 / 缺口 / 替代方案」清单
- [ ] [Linux 可先验] 命令块适配层 spike（**2026-12-27 用户指示：OSC 133 后续再看，当前不继续投入**）：已完成部分——TSX 流式 OSC 133 解析器 + 块存储原型 5 tests 通过（分片/ST/BEL/参数/退出码/多块/未知 OSC/二进制透传；真实 bash integration 脚本经 PTY tee 的 transcript 解析出 prompt/command/output/exit 0 与 42；见 2026-12-27 changelog），确认不需要 `TerminalEmulator` swap API；暂缓项：zsh/PowerShell 集成、bash bracketed paste 等控制序列清洗、block UI 绑定与 Windows/ConPTY 侧验证
- [x] [Linux 可先验] 插件内核选型 spike：Cordis 4.0.0-rc.16 核心在 NSH QuickJS 下已通过最小验证（Service/inject/on-emit/effect/disposer，见 2026-12-27 changelog）；轻量 TS 内核作为备选保留
- [ ] [Linux 可先验 · Windows 必验] `nshpkg` 第三方插件 spike：自签包发布/校验、篡改与错误 root 拒绝、capability 拒绝（`ERR_ACCESS_DENIED`）与官方 Extension 包构建已验证；Linux 宿主路径已完成（`/tmp/nsh-host-ext-spike`，Rust `Headless` 2/2 通过，见 2026-12-27 changelog）：带 `updater_config` 的 TSX 宿主 `Extensions.activate(api)`、自建 UI slot/命令 registry + disposer、安装 tools v1→v2 升级（旧 disposer 先跑）、v3 激活失败回滚恢复 v2、clock 多插件共存与单独卸载隔离、cap-v1/cap-bad 验证 capability ceiling 与运行时共享宿主 `Access`、重启后 `extensions_to_run` 加载 `current.nshpkg` 并激活（`@running`）；**隔离模型已定案（2026-12-27）**：官方 Extension 同 VM、无每插件沙箱、扩展声明 capability 仅安装期 ceiling，按签名信任模型接受，用户选择安装，Scanline 宿主业务授权/审计须自建；更强隔离（独立引擎 mini app/其他沙箱）作为可选增强（见 `docs/gtd/someday.md`、ADR 0001）。余下：宿主注册表资源限制（扩展/命令/slot 上限、禁用/重载 UI 与 owner id 伪造边界）、正式宿主 `${dataDir}` 路径与 launcher `support_dir`/`data_dir` 对接、Windows 目标宿主行为
- [ ] [Linux 可先验 · Windows 确认] 验证自定义 ANSI 配色能力（16 色 `palette` 与 256/24-bit 行为；CRT 主题前提）：Linux web PNG 像素已验证 16 色 palette 索引覆盖、`38;5;196` cube 原值、`38;5;2` 走 palette、`38;2;12;34;56` 24-bit 原值、默认前景/背景/光标；TUI cells JSON 颜色字段只给近似命名/属性，不能用于精确 RGB（见 2026-12-27 changelog）；文档已确认 NSH Windows 由 Direct2D/DirectWrite 绘制（Windows 10 1809+）；余下 Windows 实机确认
- [ ] [Windows 必验] 验证连字能力（DirectWrite 表现）：文档已确认 DirectWrite 支持 OpenType 高级排版，NSH Terminal 无连字/font-feature prop 且未应用 `font_feature_settings`；默认连字是否形成需 Windows 实机确认（或上游评估）
- [ ] [Linux 可先验 · Windows 确认] 鼠标上报缺口：上游 issue #3701 已有 sloosh 同诉求评论（要求 1000/1002/1003/1006 经 `onData` 上报并保留 Shift+drag 本地选择），当前 issue 仍关闭/deferred；resize reflow 上游无现成 issue；OSC 133 用户指示后续再看，暂不评估其 issue/PR；是否新提鼠标/reflow issue/PR、贡献补丁或走 `TerminalEmulator` swap API 待评估/确认
