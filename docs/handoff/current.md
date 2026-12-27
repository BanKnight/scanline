# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-27（nshpkg 宿主路径验证：激活 / UI slot / 命令注册 / 升级回滚 / 持久化）

## 一句话状态

Harness、架构裁决（ADR 0001）、官方 `nsh` skill、`dev-loop` 验证循环与 M0 优先级均已落地；Linux 无头工具链（GTK4 / Xvfb / clang / Rust / `huacnlee/cargo`）已补全，TSX、mixed、GTK headless 回路均已验证；M0 内置模拟器能力清单已完成 Linux 实测与自定义 ANSI 配色验证（web PNG 像素），插件内核 Cordis、`nshpkg` 签名/capability 门与官方 Extension 宿主路径（activate、UI slot/命令注册、升级回滚、多插件隔离、持久化、ceiling 校验）已验证，官方 Extension 同 VM 共享宿主 `Access` 已按签名信任模型接受（隔离为可选增强）；Linux PTY ↔ Terminal 数据通路、`portable-pty 0.9.0`、mixed nshm `Pty` 桥接（单/双会话、resize、debug/release 吞吐与延迟）与 TSX `<Terminal>` 端到端已验证；OSC 133 解析/块存储原型与真实 bash 端到端已验证，Windows 项（ConPTY、DirectWrite/连字、Win32 交互、目标宿主）已完成文档确认；OSC 133 剩余集成按用户指示后续再看；下一步为 ConPTY Windows 实机验收、插件宿主资源限制与 Windows 实机验收。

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
- 完成 `nshpkg` 宿主路径尖刺（`/tmp/nsh-host-ext-spike`）：TSX 宿主自建 `commands.register(owner, cmd)` / `ui.slot(owner, slot, id, text)` registry（返回 disposer）并通过 `Extensions.activate(api)` 启动；6 个 `nsh publish --extension` 签名扩展包；Rust `Headless` 测试 2/2 通过（1.12s）验证安装 v1→升级 v2（旧 disposer 先跑）、v3 激活失败回滚恢复 v2、clock 多插件共存与单独卸载隔离、capability ceiling 拒绝（cap-bad）与运行时共享宿主 `Access`（cap-v1 未声明 fs 仍读宿主授权目录）、重启后 `updates::extensions_to_run` 加载 `current.nshpkg` 以 `@running` 激活；证据见 changelog。
- 用户 2026-12-27 拍板/指示：接受官方 Extension 同 VM、无每插件沙箱（签名信任模型，用户选择安装；隔离为可选增强）；Windows 项先以官方文档/资料确认；OSC 133 后续再看。
- 完成无编译开发边界调研：NSH TSX 标准模块的 `process` 仅管道子进程（`run`/`spawn`），`Terminal` 不启动程序；纯 TSX 可无编译开发 UI/插件/解析（mock/replay 字节源），真实 PTY/ConPTY 需小型 Rust nshm 编译一次（mixed/Rust app，TSX 热更新）；Windows x64 纯 TSX 打包文档称使用预构建 runner + `windows-linker`、无需 Rust/VS，mixed 需 Rust + VS Build Tools + Windows SDK。
- 完成 Windows 文档确认：NSH Windows 使用 Win32 + Direct2D + DirectWrite（Windows 10 1809+）；DirectWrite 支持 OpenType 高级排版；Terminal 仅 `fontFamily`/`fontSize`/`lineHeight`，无连字/font-feature prop，`nsh-core` 有 `font_feature_settings` 但 Terminal 未应用；ConPTY 文档确认 `CreatePseudoConsole`/`ResizePseudoConsole`/`ClosePseudoConsole` + `PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE`，`portable-pty` Windows `NativePtySystem = ConPtySystem`；Win32 交互（键盘/IME/标题栏/菜单/托盘/全局快捷键）见 NSH Windows 文档与 `nsh/desktop`，实机行为仍待 Windows 验收。
- 完成 `portable-pty 0.9.0` 独立尖刺（`/tmp/nsh-terminal-spike/tests/portable_pty.rs`）：`cargo test --test portable_pty` 2/2 通过（spawn bash、`stty size` 24×20→24×40、`exit 42` 经 OSC 133 D、`kill` 后子进程清理）。
- 完成 mixed nshm `Pty` 桥接尖刺（`/tmp/nsh-mixed-pty-spike`）：`#[native_module]` + `#[class] Pty`（`spawn`/`write`/`drain`/`resize`/`close`/`pid` getter，`Drop` 关闭；slave 在 spawn 后即 drop，读线程写入无界 `VecDeque`）；`nsh check` 无 warning、无类型错误。debug 4/4 通过：单会话 roundtrip/resize/退出码、双会话独立、1 MiB 吞吐（debug 8.1–12.5 MiB/s）与平均往返 5.2ms（5ms 轮询粒度）；release 3/3 通过（12.66 MiB/s，79ms）。新增 TSX `<Terminal>` + `Pty` 端到端（`TerminalApp.tsx`/`Terminal.test.tsx`）debug+release 均通过：流式 `TextDecoder` → `ref.write(string)`、`onData` → PTY、`onResize` → `stty size` 匹配 headless 布局 `54×17`；发现 Terminal 需 `class="flex-1"` 才会触发布局/`onResize`，TSX `TerminalRef` 无 `write_bytes`（非法字节会变 U+FFFD）。

## 关键决策（本阶段不可丢）

- **模拟器**：默认用 NSH 内置 `Terminal`（`nsh/base`，Rust + `vte`）；不自研模拟器；仅 M0 发现硬缺口时经 `TerminalEmulator` swap API 接成熟库（如 libghostty-vt），视图与事件仍留在 NSH。
- **组件**：优先 `nsh/base`、`nsh/desktop` 与标准模块；CRT 视觉先走 tokens / style / Tailwind，原生组件仅作逃生舱。
- **全插件化**：内核只留 NSH host / TSX runtime / `nshpkg` 加载与信任桥接 + 组合内核（service / inject / typed events / effects / commands）+ 原生终端热路径 + 信任持久化底座；第一方功能同走公开扩展 API。
- **插件分层**：第三方 `nshpkg`（TSX/QuickJS/capabilities）只扩展、不替换内核或核心服务；核心 service 替换仅授予可信内置插件或明确授权场景；热路径不经过插件边界；长期会话/PTY/块日志归原生存活。
- **插件隔离（2026-12-27 拍板）**：接受官方 Extension 同 VM、共享 `Access`、无每插件沙箱——签名包按宿主代码同等信任，安装是用户选择；capability ceiling 与 Scanline 宿主业务授权照常检查；更强隔离（独立引擎 mini app/其他沙箱）作为可选增强。
- **Extension 宿主契约（2026-12-27 实测）**：`Extensions.activate(api)` 把同一个 `api` 对象交给所有扩展、不携带插件 id；UI slot/命令注册由 Scanline 自建 registry 并返回 disposer（扩展自报 owner id 在同 VM 下可伪造，不作为安全边界）；扩展声明的 capability 仅安装期 ceiling 校验，运行时共享宿主 `Access`，敏感能力业务授权/审计必须在宿主 API 单独检查；重启加载需嵌入 launcher 调 `updates::extensions_to_run`（或走 `updates::launch`），且 `support_dir`/`data_dir` 需按 `<support_dir>/<app_id>` 对应。
- **TSX 无 PTY（2026-12-27 调研）**：TSX `process` 仅管道、无 PTY/ConPTY；`Terminal` 由应用接字节源。纯 TSX 可无编译开发 UI/插件/解析；真实 PTY 由小型 Rust nshm 桥接并编译一次，保持小而稳定。
- **OSC 133 后续再看（2026-12-27 用户指示）**：解析/块存储与 bash 端到端原型保留；余下 shell 集成、控制序列清洗、块 UI、Windows/ConPTY 暂缓，不作为当前 M0 阻塞项。
- **组合语义**：借鉴 Cordis / DeepSeek Harness（service definition/provider/consumer、inject、typed events 派发模式、reversible effects、profile/bundle/layer、durable/live/capability 事件域）；M0 实测 Cordis 核心能否跑在 NSH QuickJS 下，否则做轻量 TS 内核。
- **既有规则**：`.zcode/workflows/uiux-regression-qa.dwf.ts` 原样保留；AGENTS.md 唯一常驻入口；五视角文档互不复述。
- **Rust 构建**：使用 NSH 官方推荐的 `huacnlee/cargo`（跨项目共享构建产物并限制 build 目录体积），避免 Rust 编译占满磁盘。
- **官方 skill**：NSH 开发/评估先加载 `.claude/skills/nsh/SKILL.md` 及其 `references/`。
- **远程桌面**：排期待定，不列入当前 v1.0 强制清单；保留会话类型插件化接缝。
- **推进优先级（2026-12-26 拍板；2026-12-27 更新）**：先完成三个 M0 核心裁决（内置模拟器缺口——OSC 133 已应用层解决、Terminal + ConPTY、插件内核 + `nshpkg` 宿主路径），OSC 133 剩余集成后续再看；再补插件契约、SSH 栈、shell integration、信任层 ADR。
- **开发与验收分离**：当前开发机为 Linux 无头；日常用 headless / tui / web / Xvfb GTK 快反馈，Windows 仍是 M0–M3 唯一验收平台；出包可行性不单列验证（市场已验证，2026-12-27 用户裁决）；web/TUI/headless 不能作为 ConPTY、DirectWrite 与性能的验收证据。
- **TSX 优先、少编译**：开发期大多数 UI/插件/交互/策略逻辑走 TSX；Rust nshm 只承载原生热路径与平台能力；mixed 模式下 TSX 热更新、Rust 改动重编译重启；“少编译”不等于跳过 `nsh check` / `nsh build`；界面改动必须看截图或 cell 快照。
- **验证矩阵**：`.claude/skills/dev-loop/SKILL.md` 记录验证阶梯、无头人工预览、mock/replay 字节源、Windows CI/远程机验收边界。

## 进度

- **已完成**：ADR 0001 已提交（`601fb19`）；官方 `nsh` skill 与 Rust 构建策略已提交（`8863244`）；远程桌面改待定与 M0 优先级、插件信任模型定案、TSX 无编译边界与 Windows 文档确认已提交（`da97490`）；Linux 无头 TSX/mixed/GTK 回路、Terminal 尖刺、Cordis、`nshpkg`、OSC 133/块存储与配色尖刺均已验证（证据见 changelog）。
- **已完成（未提交）**：`portable-pty 0.9.0` 独立尖刺；mixed nshm `Pty` 桥接；TSX `<Terminal>` + `Pty` 端到端（debug+release）；`nshpkg` 宿主路径（`/tmp/nsh-host-ext-spike` Rust Headless 2/2：activate/UI slot/命令注册/升级回滚/多插件隔离/卸载/持久化/ceiling/共享 Access 验证）；对应 changelog/GTD/STATUS/M0 档案/handoff 已同步。
- **进行中**：M0 下一步——ConPTY Windows 实机集成（PowerShell/cmd 测试路径）、桥接产品化硬化（输出缓冲上限/背压、事件驱动替代 JS 轮询）；插件宿主注册表资源限制与 owner id 防伪边界、正式宿主 `${dataDir}`/`support_dir` 对接；Windows 实机验收（ConPTY、DirectWrite/连字、Win32 交互、性能、目标宿主行为）。OSC 133 剩余集成按用户指示后续再看。
- **待办**：`docs/gtd/next-actions.md` 的 `@m0-tech-validation`（内置模拟器余项、NSH Terminal + ConPTY、`nshpkg` 宿主路径余项、配色/连字/鼠标缺口确认；命令块 OSC 133 暂缓）。

## 阻塞 / 风险

- NSH 内置模拟器能力边界：已实测确认 OSC 133/鼠标上报被忽略、无 reflow、标题/响铃正常，自定义 ANSI 配色（16 色 palette、256/24-bit）经 web PNG 验证，TSX 无结构化网格/逐 cell 样式访问；Windows DirectWrite/连字与 Win32 交互已做文档确认，实机仍待 Windows 验收。上游 issue #3701 已有 sloosh 鼠标上报同诉求评论（issue 仍关闭/deferred），reflow 无现成 issue；是否新提鼠标/reflow issue/PR 待确认；OSC 133 后续再看。
- Linux PTY ↔ Terminal 数据通路、`portable-pty 0.9.0`、mixed nshm `Pty` 桥接（单/双会话、resize、退出码、debug/release 吞吐与延迟）及 TSX `<Terminal>` 端到端已验证；OSC 133 解析/块存储与真实 bash integration → PTY tee → Terminal/BlockStore 端到端已验证；ConPTY 接口与 `portable-pty` Windows `ConPtySystem` 已文档确认；余下 ConPTY Windows 实机验收、输出缓冲上限/背压、事件驱动替代 5ms 轮询、TSX `TerminalRef.write(string)` 的字节精确边界。
- Cordis 核心兼容性已验证；`nshpkg` 签名/校验与 capability 门已验证；官方 Extension 无每插件沙箱已按签名信任模型接受；宿主路径 Linux 已验证（`/tmp/nsh-host-ext-spike` 2/2），余下注册表资源限制（扩展/命令/slot 上限、禁用/重载 UI、owner id 伪造边界）、正式宿主路径配置与 Windows 目标宿主行为；`nsh test` dev host 无 `updater_config`，运行期安装需 Rust engine/packaged app 路径。
- Linux 无头开发机根分区 59G，当前余约 16G（`~/.cargo/targets/shared-deps` 约 9.6G、宿主测试 target 缓存约 429M、`~/.cargo/registry` 约 435M）；后续 Rust 编译前需检查余量并按需清理；`9router` compose 文件与 4.3M 数据目录仍在 `/home/deploy/docker/9router`。
- 本机无法运行 `--target windows`；Windows 真平台验收需接入远程 Windows 机或 CI runner。

## 易丢的关键上下文

- `docs/decisions/0001-plugin-architecture.md` 是插件架构与模拟器选型的权威裁决；旧「自研 ScanlineCore / v0.2 替换内置模拟器」路线已废弃。
- 第三方插件只扩展、不替换核心服务；第一方功能也走公开扩展 API，不做双轨。
- M0 路线图只写裁决范围；具体动作与勾选在 GTD。
- 当前尚无实现代码；`.codegraph/` 尚未建立。
- `nsh` 安装在 `~/.nsh/bin/nsh`（已链接到 `~/.local/bin/nsh`）；TUI/Web runtime 在 `~/.nsh/runtime/{tui,web}`；可复用 Chromium 在 `~/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome` 或 `chromium_headless_shell-1223/.../chrome-headless-shell`。
- Rust 工具链需在命令中 `. "$HOME/.cargo/env"` 才能找到 `~/.cargo/bin/cargo`（Bash 新会话默认 PATH 不含）；`huacnlee/cargo` 共享构建产物在 `~/.cargo/targets/shared-deps`；独立 Rust 测试 crate 可把 `nsh-testing`/`nsh-base` 预编译产物复用（首次 5m56s，之后数秒）。
- `/tmp/nsh-hello` 是最小 TSX 验证 app（非项目代码），含 `App.tsx`、`App.test.tsx`、`shot.test.tsx` 与截图产物；`/tmp/nsh-mixed-hello` 是 mixed 模板验证 app；`/tmp/nsh-terminal-spike` 是 M0 Terminal 模拟器能力尖刺 app（`tests/term.rs` + `tests/pty.rs`）；`/tmp/nsh-cordis-spike` 是 Cordis 插件内核尖刺 app（vendor/cordis.js 由 `bun build` 打成单文件）；`/tmp/nshpkg-spike` 是 `nshpkg` 签名/capability 尖刺 app（含 keys/ 与 cap.test.tsx）；`/tmp/nshpkg-ext-spike` 是官方 Extension 包尖刺；`/tmp/nsh-block-spike` 是 OSC 133 解析/块存储原型（`blocks.ts` + `blocks.test.tsx`）；`/tmp/nsh-terminal-tsx-palette` 是自定义 ANSI 配色尖刺（`App.tsx` + `palette.test.tsx`，web 产物 `palette.bin` PNG）；`/tmp/nsh-terminal-spike/tests/portable_pty.rs` 是 portable-pty 独立尖刺；`/tmp/nsh-mixed-pty-spike` 是 mixed nshm `Pty` 桥接与 TSX Terminal 端到端尖刺（`ext/nsh-mixed-pty-spike-native/src/lib.rs`、`App.test.tsx`、`TerminalApp.tsx`、`Terminal.test.tsx`；bash 集成脚本在 `/tmp/nsh-bash-osc133.rc`）；`/tmp/nsh-terminal-spike/tests/pty.rs` 的 bash 尖刺会把真实 PTY transcript 写到 `/tmp/nsh-terminal-spike/bash-osc133-transcript.bin` 供 TSX parser 测试读取；`/tmp/nsh-ext-install-spike` 是 `Extensions.install/activate` 探针。
- `/tmp/nsh-host-ext-spike` 是 `nshpkg` 宿主路径尖刺：宿主 `App.tsx`/`nsh.json`/`.nsh/out/bundle.js`；扩展源码 `extensions/{tools-v1,tools-v2,tools-bad,clock-v1,cap-v1,cap-bad}/`；签名包 `packages/*.nshpkg`（key/cert 复用 `/tmp/nshpkg-spike/keys/`）；Rust 测试 `host-test/Cargo.toml` + `host-test/tests/host_ext.rs`，运行命令：`. "$HOME/.cargo/env" && cd /tmp/nsh-host-ext-spike/host-test && cargo test --test host_ext -- --nocapture`。测试启动前需 `nsh_engine::updates::extensions_to_run(&mut bundle, None, Some(support_dir), &nsh_engine::host_profile(&ui_sets))`，`cfg.support_dir = Some(root)`，宿主写入 `<root>/<app_id>/updates`。
- 工作区有未提交改动（本轮 nshpkg 宿主验证文档同步）：`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/STATUS.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/handoff/current.md`；另新增 handoff 快照 `docs/handoff/snapshots/20261227-1554.md`（未追踪）。

## 提醒

- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。

> 最后更新：2026-12-27（触发：nshpkg 宿主路径 spike 完成，同步文档并归档上一版 handoff）
