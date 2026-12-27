# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-27（插件信任模型定案 + 无编译边界 + Windows 文档确认 + OSC 133 暂缓）

## 一句话状态

Harness、架构裁决（ADR 0001）、官方 `nsh` skill、`dev-loop` 验证循环与 M0 优先级均已落地；Linux 无头工具链（GTK4 / Xvfb / clang / Rust 1.101 / `huacnlee/cargo`）已补全，TSX、mixed、GTK headless 回路均已验证；M0 内置模拟器能力清单已完成 Linux 实测与自定义 ANSI 配色验证（web PNG 像素），插件内核 Cordis 与 `nshpkg` 签名/capability 门已验证，官方 Extension 无每插件沙箱已按签名信任模型接受（隔离为可选增强）；Linux PTY ↔ Terminal 数据通路、OSC 133 解析/块存储原型与真实 bash 端到端已验证，Windows 项（ConPTY、DirectWrite/连字、Win32 交互）已完成文档确认；OSC 133 剩余集成按用户指示后续再看；下一步为 `portable-pty`/mixed nshm 封装与 ConPTY、多会话、release 基准、`nshpkg` 宿主路径与 Windows 实机验收。

## 本 session 焦点

- 完成技术讨论并定案：NSH 内置 `Terminal` 模拟器与官方组件优先；TS/TSX 插件可改 UI、增删功能；全产品插件化组成（参考 Pi 官方客户端与 DeepSeek Harness/Cordis）。
- 落地 `docs/decisions/0001-plugin-architecture.md`，同步 AGENTS.md / roadmap / STATUS / GTD / changelog。
- 安装 `longbridge/nsh` 官方 skill 到 `.claude/skills/nsh/`；记录 NSH 官方推荐的 `huacnlee/cargo` 构建磁盘策略。
- 拍板远程桌面（IronRDP）排期待定；确认 M0 先做三项核心裁决的优先级。
- 用户更正当前开发环境为 Linux 无头；确认「Linux 快反馈 + Windows 真平台验收」策略，并记录创始人原则：开发期大多数功能用 TSX 完成，很少需要编译。
- 新增 `.claude/skills/dev-loop/SKILL.md`，并同步 AGENTS.md / STATUS / GTD / M0 项目档案 / changelog。
- 安装 `nsh 0.11.1`（`~/.nsh`）与 TUI/Web runtime；复用现有 Chromium 148；`/tmp/nsh-hello` 跑通 `nsh check` / `nsh build` / headless test / `--target tui`（cells JSON）/ `--target web`（PNG 截图）。
- 补全 Linux 无头工具链：GTK 4.18.6、Xvfb/xauth、clang/LLVM 19.1.7、Rust 1.101.0 + `wasm32-unknown-unknown`、`huacnlee/cargo` 0.103.0-6；`/tmp/nsh-hello` GTK headless 与 `/tmp/nsh-mixed-hello` `nsh check` / `nsh test` 均通过。
- 完成 `nsh-base 0.11.1` Terminal 源码审计与 `/tmp/nsh-terminal-spike` 4 项实测（OSC 133、标题/响铃、鼠标上报模式、resize reflow 全部通过/复现缺口）；结果见 `docs/changelog.md`（2026-12-27 条目）。
- 完成 Cordis 插件内核尖刺：`/tmp/nsh-cordis-spike` 的 `nsh test` 2/2 通过，确认 Cordis 4.0.0-rc.16 核心可跑在 NSH QuickJS 下（service/inject/events/effects/disposer）。
- 完成 `nshpkg` 尖刺（`/tmp/nshpkg-spike`、`/tmp/nshpkg-ext-spike`）：自签包发布/校验、篡改与错误 root 拒绝、capability `ERR_ACCESS_DENIED` 门、官方 Extension 包构建与元数据校验；确认官方 Extension 与宿主同 VM、无每插件沙箱，用户已于 2026-12-27 拍板接受（签名信任模型，隔离为可选增强）。
- 完成 Linux PTY ↔ Terminal 尖刺（`/tmp/nsh-terminal-spike/tests/pty.rs`）：`openpty` + `on_data` / `on_resize` / `write_bytes` 通路、`stty size` 24×20→24×40、非法/分段 UTF-8、1.49MB debug 输出约 1.9s（3 tests 通过）。
- 完成命令块适配层原型尖刺（`/tmp/nsh-block-spike/blocks.ts` + `blocks.test.tsx`）：流式 OSC 133 解析 + 块存储，4 tests 通过（单字节分片、ST/BEL、参数/退出码、多块、未知 OSC 与二进制透传）；不需要 `TerminalEmulator` swap API。
- 完成自定义 ANSI 配色尖刺（`/tmp/nsh-terminal-tsx-palette`）：web PNG 像素确认 16 色 `palette` 索引顺序覆盖、`38;5;196` cube 原值、`38;5;2` 走 palette、`38;2;12;34;56` 24-bit 原值及默认前景/背景/光标；TUI cells JSON 颜色字段只给近似命名/属性，精确 RGB 用 web PNG/真平台。
- 完成真实 bash OSC 133 → PTY → Terminal/BlockStore 端到端尖刺：bash 集成脚本（`PROMPT_COMMAND` A/D、`PS1` B、`PS0` C，关闭 bracketed paste）经真实 PTY 输入两条命令，原始字节 tee 到 `bash-osc133-transcript.bin` 并送入 NSH Terminal；`/tmp/nsh-block-spike` 读取真实 transcript 分片解析出 prompt/command/output/exit 0 与 42（5/5 tests）；发现 bash 默认 `CSI ?2004h/l` 与 B 位置影响归属，控制序列清洗仍待处理。
- Extension 宿主探针（`/tmp/nsh-ext-install-spike`）：`nsh test` 下 `Extensions.install` 需先 `Extensions.activate`，随后因 dev bundle 无 `updater_config` 报 `the app has no valid host extension configuration`；运行期安装/激活需 packaged app 或 Rust engine 带 `updater_config` 的 bundle。
- 用户 2026-12-27 拍板/指示：接受官方 Extension 同 VM、无每插件沙箱（签名信任模型，用户选择安装；隔离为可选增强）；Windows 项先以官方文档/资料确认；OSC 133 后续再看。
- 完成无编译开发边界调研：NSH TSX 标准模块的 `process` 仅管道子进程（`run`/`spawn`），`Terminal` 不启动程序；纯 TSX 可无编译开发 UI/插件/解析（mock/replay 字节源），真实 PTY/ConPTY 需小型 Rust nshm 编译一次（mixed/Rust app，TSX 热更新）；Windows x64 纯 TSX 打包文档称使用预构建 runner + `windows-linker`、无需 Rust/VS，mixed 需 Rust + VS Build Tools + Windows SDK。
- 完成 Windows 文档确认：NSH Windows 使用 Win32 + Direct2D + DirectWrite（Windows 10 1809+）；DirectWrite 支持 OpenType 高级排版；Terminal 仅 `fontFamily`/`fontSize`/`lineHeight`，无连字/font-feature prop，`nsh-core` 有 `font_feature_settings` 但 Terminal 未应用；ConPTY 文档确认 `CreatePseudoConsole`/`ResizePseudoConsole`/`ClosePseudoConsole` + `PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE`，`portable-pty` Windows `NativePtySystem = ConPtySystem`；Win32 交互（键盘/IME/标题栏/菜单/托盘/全局快捷键）见 NSH Windows 文档与 `nsh/desktop`，实机行为仍待 Windows 验收。

## 关键决策（本阶段不可丢）

- **模拟器**：默认用 NSH 内置 `Terminal`（`nsh/base`，Rust + `vte`）；不自研模拟器；仅 M0 发现硬缺口时经 `TerminalEmulator` swap API 接成熟库（如 libghostty-vt），视图与事件仍留在 NSH。
- **组件**：优先 `nsh/base`、`nsh/desktop` 与标准模块；CRT 视觉先走 tokens / style / Tailwind，原生组件仅作逃生舱。
- **全插件化**：内核只留 NSH host / TSX runtime / `nshpkg` 加载与信任桥接 + 组合内核（service / inject / typed events / effects / commands）+ 原生终端热路径 + 信任持久化底座；第一方功能同走公开扩展 API。
- **插件分层**：第三方 `nshpkg`（TSX/QuickJS/capabilities）只扩展、不替换内核或核心服务；核心 service 替换仅授予可信内置插件或明确授权场景；热路径不经过插件边界；长期会话/PTY/块日志归原生存活。
- **插件隔离（2026-12-27 拍板）**：接受官方 Extension 同 VM、共享 `Access`、无每插件沙箱——签名包按宿主代码同等信任，安装是用户选择；capability ceiling 与 Scanline 宿主业务授权照常检查；更强隔离（独立引擎 mini app/其他沙箱）作为可选增强。
- **TSX 无 PTY（2026-12-27 调研）**：TSX `process` 仅管道、无 PTY/ConPTY；`Terminal` 由应用接字节源。纯 TSX 可无编译开发 UI/插件/解析；真实 PTY 由小型 Rust nshm 桥接并编译一次，保持小而稳定。
- **OSC 133 后续再看（2026-12-27 用户指示）**：解析/块存储与 bash 端到端原型保留；余下 shell 集成、控制序列清洗、块 UI、Windows/ConPTY 暂缓，不作为当前 M0 阻塞项。
- **组合语义**：借鉴 Cordis / DeepSeek Harness（service definition/provider/consumer、inject、typed events 派发模式、reversible effects、profile/bundle/layer、durable/live/capability 事件域）；M0 实测 Cordis 核心能否跑在 NSH QuickJS 下，否则做轻量 TS 内核。
- **既有规则**：`.zcode/workflows/uiux-regression-qa.dwf.ts` 原样保留；AGENTS.md 唯一常驻入口；五视角文档互不复述。
- **Rust 构建**：使用 NSH 官方推荐的 `huacnlee/cargo`（跨项目共享构建产物并限制 build 目录体积），避免 Rust 编译占满磁盘。
- **官方 skill**：NSH 开发/评估先加载 `.claude/skills/nsh/SKILL.md` 及其 `references/`。
- **远程桌面**：排期待定，不列入当前 v1.0 强制清单；保留会话类型插件化接缝。
- **推进优先级（2026-12-26 拍板；2026-12-27 更新）**：先完成三个 M0 核心裁决（内置模拟器缺口——OSC 133 已应用层解决、Terminal + ConPTY、插件内核 + `nshpkg` 宿主路径），OSC 133 剩余集成后续再看；再补插件契约、SSH 栈、shell integration、信任层 ADR。
- **开发与验收分离**：当前开发机为 Linux 无头；日常用 headless / tui / web / Xvfb GTK 快反馈，Windows 仍是 M0–M3 唯一验收平台；web/TUI/headless 不能作为 ConPTY、DirectWrite、Windows 打包与性能的验收证据。
- **TSX 优先、少编译**：开发期大多数 UI/插件/交互/策略逻辑走 TSX；Rust nshm 只承载原生热路径与平台能力；mixed 模式下 TSX 热更新、Rust 改动重编译重启；“少编译”不等于跳过 `nsh check` / `nsh build`；界面改动必须看截图或 cell 快照。
- **验证矩阵**：`.claude/skills/dev-loop/SKILL.md` 记录验证阶梯、无头人工预览、mock/replay 字节源、Windows CI/远程机验收边界。

## 进度

- **已完成**：ADR 0001 已提交（`601fb19`）；官方 `nsh` skill 与 Rust 构建策略已提交（`8863244`）；远程桌面改待定与 M0 优先级已落文档并提交；AGENTS.md、feature-roadmap、STATUS、GTD、changelog、decisions 索引、handoff 均已同步。
- **已完成（本 session，未提交）**：新增 `dev-loop` skill；AGENTS.md 增补开发与验收分离、TSX 优先/少编译原则；STATUS、GTD、M0 项目档案、feature-roadmap（M0 与平台策略决策 3）、changelog、handoff 已同步 Linux 无头策略与 M0 环境标签；Linux 无头 TSX 最小回路已安装并验证（证据见 changelog）；Linux 无头工具链已补全（GTK4 / Xvfb / clang / Rust / `huacnlee/cargo`）；GTK headless、mixed check/test 通过。
- **进行中**：M0 下一步——`portable-pty`/mixed nshm 封装、多会话与 release 延迟/吞吐基准、ConPTY 实机；`nshpkg` 宿主激活/UI slot/命令注册与多插件生命周期/回滚；Windows 实机验收（ConPTY、DirectWrite/连字、Win32 交互、打包/性能）。OSC 133 剩余集成按用户指示后续再看。
- **待办**：`docs/gtd/next-actions.md` 的 `@m0-tech-validation`（内置模拟器余项、NSH Terminal + ConPTY、`nshpkg` 宿主路径、配色/连字/鼠标缺口确认、Android 可行性；命令块 OSC 133 暂缓）。

## 阻塞 / 风险

- NSH 内置模拟器能力边界：已实测确认 OSC 133/鼠标上报被忽略、无 reflow、标题/响铃正常，自定义 ANSI 配色（16 色 palette、256/24-bit）经 web PNG 验证，TSX 无结构化网格/逐 cell 样式访问；Windows DirectWrite/连字与 Win32 交互已做文档确认，实机仍待 Windows 验收。上游 issue #3701 已有 sloosh 鼠标上报同诉求评论（issue 仍关闭/deferred），reflow 无现成 issue；是否新提鼠标/reflow issue/PR 待确认；OSC 133 后续再看。
- Linux PTY ↔ Terminal 数据通路与真实 bash integration → PTY tee → Terminal/BlockStore 端到端已验证（`libc::openpty`，含 resize、非法/分段 UTF-8、1.49MB debug 约 1.9s）；ConPTY 接口与 `portable-pty` Windows `ConPtySystem` 已文档确认；`portable-pty` 封装、mixed nshm 桥接、多会话、release 延迟/吞吐和 ConPTY 实机未验证。
- Cordis 核心兼容性已验证；`nshpkg` 签名/校验与 capability 门已验证；官方 Extension 无每插件沙箱已按签名信任模型接受；`nsh test` dev host 无 `updater_config`，`Extensions.install` 报 `the app has no valid host extension configuration`；宿主激活 / UI slot / 命令注册 / 多插件生命周期与卸载重载回滚仍需 packaged app 或 Rust engine 路径验证。
- Linux 无头开发机根分区余约 229M（`~/.cargo/targets/shared-deps` 约 5.0G、`~/.cargo/registry` 约 435M）；后续 Rust 编译前需清理构建缓存或扩容；`9router` compose 文件与 4.3M 数据目录仍在 `/home/deploy/docker/9router`。
- 本机无法运行 `--target windows`；Windows 真平台验收需接入远程 Windows 机或 CI runner。

## 易丢的关键上下文

- `docs/decisions/0001-plugin-architecture.md` 是插件架构与模拟器选型的权威裁决；旧「自研 ScanlineCore / v0.2 替换内置模拟器」路线已废弃。
- 第三方插件只扩展、不替换核心服务；第一方功能也走公开扩展 API，不做双轨。
- M0 路线图只写裁决范围；具体动作与勾选在 GTD。
- 当前尚无实现代码；`.codegraph/` 尚未建立。
- `nsh` 安装在 `~/.nsh/bin/nsh`（已链接到 `~/.local/bin/nsh`）；TUI/Web runtime 在 `~/.nsh/runtime/{tui,web}`；可复用 Chromium 在 `~/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome` 或 `chromium_headless_shell-1223/.../chrome-headless-shell`。
- Rust 工具链需在命令中 `. "$HOME/.cargo/env"` 才能找到 `~/.cargo/bin/cargo`（Bash 新会话默认 PATH 不含）；`huacnlee/cargo` 共享构建产物在 `~/.cargo/targets/shared-deps`。
- `/tmp/nsh-hello` 是最小 TSX 验证 app（非项目代码），含 `App.tsx`、`App.test.tsx`、`shot.test.tsx` 与截图产物；`/tmp/nsh-mixed-hello` 是 mixed 模板验证 app；`/tmp/nsh-terminal-spike` 是 M0 Terminal 模拟器能力尖刺 app（`tests/term.rs` + `tests/pty.rs`）；`/tmp/nsh-cordis-spike` 是 Cordis 插件内核尖刺 app（vendor/cordis.js 由 `bun build` 打成单文件）；`/tmp/nshpkg-spike` 是 `nshpkg` 签名/capability 尖刺 app（含 keys/ 与 cap.test.tsx）；`/tmp/nshpkg-ext-spike` 是官方 Extension 包尖刺；`/tmp/nsh-block-spike` 是 OSC 133 解析/块存储原型（`blocks.ts` + `blocks.test.tsx`）；`/tmp/nsh-terminal-tsx-palette` 是自定义 ANSI 配色尖刺（`App.tsx` + `palette.test.tsx`，web 产物 `palette.bin` PNG）；`/tmp/nsh-terminal-spike/tests/pty.rs` 的 bash 尖刺会把真实 PTY transcript 写到 `/tmp/nsh-terminal-spike/bash-osc133-transcript.bin` 供 TSX parser 测试读取；`/tmp/nsh-ext-install-spike` 是 `Extensions.install/activate` 探针。
- 工作区有未提交改动：`AGENTS.md`、`.claude/skills/dev-loop/SKILL.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/feature-roadmap.md`、`docs/handoff/current.md`、`docs/changelog.md`。

## 提醒

- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
