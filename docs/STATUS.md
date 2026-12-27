# 状态看板（STATUS）

> 只保留当前状态快照：当前阶段 / 里程碑基线 / 健康度与风险 / 当前焦点。
> **不设「下一步候选」、不复述待办、不写变更流水**——待办见 [gtd/next-actions.md](gtd/next-actions.md)，变更流水见 [changelog.md](changelog.md)，会话交接见 [handoff/current.md](handoff/current.md)。更新时覆盖改写，不追加历史。

## 当前阶段

- **设计阶段基本完成**：`scanline-uiux/src/` 已到设计规格 v1.10（54 个 HTML 轨页面原型 + `index.html` 图集 + `design_spec.md` + `tokens.json` + 组件层）；文档调研与路线图已就位。
- **架构方向已定案**：NSH 官方能力优先（内置 `Terminal` 模拟器、`nsh/base` / `nsh/desktop`）+ 全插件化（[ADR 0001](decisions/0001-plugin-architecture.md)）。
- **开发环境**：当前开发机为 Linux 无头环境；日常以 headless / web / TUI 快反馈；Windows 为 M0–M3 的交付目标平台，但真机实测延后到发布前再议（2026-12-27 用户裁决，见 [gtd/waiting.md](gtd/waiting.md)），不阻塞当前开发（开发原则见 [dev-loop skill](../.claude/skills/dev-loop/SKILL.md)）。
- **实现已起步**：`app/` 为 NSH mixed 应用，M1 终端壳层第一片及 P0 余项（除打包/app id）已落地——Scanline 主题 tokens、`ui` 层（Icon/Button/IconButton/Surface/TitleBar/StatusBar）、`DESIGN.md`、硬化后的 Rust `Pty`（4 MiB 有界缓冲 + 64 KiB 输出分块 + 环境白名单 + 有界输入队列 + Unix 进程组清理 + 事件驱动异步等待）、真实 shell 的 `<Terminal>` 壳层（resize/退出状态）、多语言（`locales/` + `t()`，en / zh-CN）与响应式（`horizontalSizeClass` compact 降级）、复制/粘贴（含括号粘贴，多参数 DECSET / vte 语义 OSC-DCS 与 CAN/SUB / 控制字符过滤）、`scanline.toml` 配置（解析/校验/轮询热重载，常规文件 + 64 KiB/行数/错误上限，字体/字号/行高/主题/scrollback）、CRT 主题切换（phosphor / amber / ice）、回滚缓冲行为验证与输入延迟基线；`nsh check` / `nsh build`（无 warning）/ `nsh test` **45 项（44 通过 + 1 跳过 release 延迟基准；7 Rust 通过 + 37 TS）**通过，`docs/screenshots/` 已维护当前版本 GTK 截图（light/dark/compact/zh-CN/amber/ice，清洁 prompt/title）。源码已提交到分支 `feat/m1-p0-remainder`（未 push），app id 仍为 `com.example.scanline`（待定案；其为本地 bundle 标识，与联网/局域网访问无关）。

## 里程碑基线

- **当前目标**：M1 Alpha A——P0 九项中 #2–#9 已在 Linux 无头开发宿主落地并验证（打包 #1 按裁决发布前处理）；剩余 app id 定案（待用户）、字节精确 PTY 边界（已查证 `write_bytes` 为 Rust-only，待定）与提交前 perf/design reviewer 复核（security/code 本轮已复审）；Windows 真机验收与打包延后到发布前。当前里程碑范围见 [feature-roadmap.md](feature-roadmap.md)；具体动作见 GTD。
- **后续路径**：M1 Alpha A「First light」→ M2 Alpha B「Daily driver」→ M3 Alpha C「AI surfaces」→ M4 Beta / MVP。

## 健康度 / 阻塞风险

- **[风险] NSH 内置模拟器能力边界部分确认**：源码审计 + `/tmp/nsh-terminal-spike` 实测确认 OSC 133 被忽略（已由应用层 tee + 解析器兜底，用户 2026-12-27 指示剩余集成后续再看）、鼠标上报 1000/1002/1003/1006 无响应、resize 无 reflow、标题/响铃事件正常；TSX 无结构化网格/逐 cell 样式访问，自定义 ANSI 配色（16 色 palette / 256 色 cube / 24-bit）经 web PNG 验证正常；`Terminal` 的 `scrollback` 在创建 emulator 时读取一次（`props.scrollback.get_untracked()`），因此配置修改的容量在下一次挂载生效而非当前会话即时截断（字体/字号/行高/主题即时生效）；鼠标与 reflow 需评估上游 issue #3701/PR、swap API 或原生组件逃生舱；Windows DirectWrite/连字与 Win32 交互已做文档确认，真实行为与连字默认表现延后到发布前 Windows 实机确认。
- **[风险] NSH Terminal + PTY/ConPTY 接线部分验证**：Linux 已验证 `libc::openpty` PTY ↔ Terminal `write_bytes`/`onData`/`onResize`、非法/分段 UTF-8；`portable-pty 0.9.0` 独立尖刺 2/2 通过；M1 `app/` 中的 `Pty` 已按 reviewer 结论硬化（4 MiB 有界缓冲 + 背压、64 KiB 输出分块、环境白名单 + `env_clear`、有界输入队列 + writer 线程 + 非阻塞 `write`、Unix 进程组 SIGKILL 清理、关闭唤醒与幂等 close、异步 `next_output`/`wait_exit`、7 个 Rust 单测）并用真实 shell 端到端通过（5 项 App 测试）；TSX `<Terminal>` + `Pty` 端到端通过（流式 `TextDecoder` + `ref.write(string)`、`onData`、`onResize`）。字节精确边界已查证：NSH `TerminalApi::write_bytes` 为 Rust-only（nsh.dev terminal 文档标 *(Rust)*，issue #3140 明确不改 JS/TS `TerminalRef`），TSX 仅 `write(string)`，流式 `TextDecoder` 对跨 chunk UTF-8 正确、仅非法 UTF-8 变 U+FFFD；是否走 Rust 侧接线或向上游提 raw bytes API 待定；ConPTY Windows 实机验收延后到发布前。
- **[风险] M1 UI 与设计权威的已知偏差**：`light.term #0C0C0E` 与 `light.ansi-0 #0A0A0C` 在 tokens/design_spec 中不一致；`on-accent #FFFFFF` 在 light `primary`/`danger` 上低于 4.5:1；`--text-*--line-height` tokens 已声明但 class 未消费。界面文案已支持多语言（en / zh-CN，`locales/app.yml` + `t()`，跟随系统语言）与响应式（`horizontalSizeClass` compact <600pt 隐藏副标题/PID/主题标签）；其余偏差需产品/设计裁决，记录于 `app/DESIGN.md`。
- **[风险] 插件体系底层部分验证**：Cordis 4.0.0-rc.16 核心在 NSH QuickJS 下通过 service/inject/events/effects/disposer 最小验证；`nshpkg` 自签包发布/校验、篡改与错误 root 拒绝、capability 拒绝已验证；官方 Extension 宿主路径 Linux 已验证（`/tmp/nsh-host-ext-spike`，Rust `Headless` 2/2）：`Extensions.activate(api)` + 自建 UI slot/命令 registry/disposer、安装/升级/失败回滚/多插件隔离/卸载、capability ceiling 拒绝、重启 `updates::extensions_to_run` 后 `current.nshpkg` 以 `@running` 激活；证实扩展运行时共享宿主 `Access`（扩展声明 capability 仅安装期 ceiling），同 VM 无每插件沙箱已按签名信任模型接受（更强隔离列为可选增强）。余下工程项转开发准备：宿主注册表资源限制与 owner id 伪造边界、正式宿主 `${dataDir}`/`support_dir` 对接；Windows 目标宿主行为延后到发布前。
- **[风险] 渲染能力部分验证**：Linux web PNG 像素已验证自定义 ANSI 配色（16 色 `palette` 索引覆盖、256 色 cube、24-bit 原值、默认前景/背景/光标；见 2026-12-27 changelog）；文档已确认 Windows 由 Win32 + Direct2D + DirectWrite（Windows 10 1809+）绘制、DirectWrite 支持 OpenType 高级排版，Terminal 无连字/font-feature prop 且未应用 `font_feature_settings`；连字默认表现与 Windows 真平台呈现延后到发布前实机确认；TUI `nsh-tui-cells` 颜色字段仅为近似命名/属性，精确配色需用 web PNG 或真平台截图。
- **[风险] Linux 无头开发机磁盘需持续监控**：根分区 59G，当前余约 10G（83%）；Rust 共享构建缓存 `~/.cargo/targets/shared-deps` 约 13G（含 GTK dev host 构建）、`~/.cargo/registry` 约 435M；后续编译前需检查余量并按需清理。`9router` 的 compose 文件与 4.3M 数据目录仍保留在 `/home/deploy/docker/9router`。
- **[风险] 输入延迟基线仅覆盖 Linux 无头开发宿主**：release 原生 `Pty` 基准 `keystroke_echo` p50 ≈ 0.043ms / p99 ≈ 0.072ms、`shell_builtin_roundtrip` p50 ≈ 0.064ms / p99 ≈ 0.110ms（200 样本）；TSX 管线（QuickJS debug）平均 echo ≈ 0.3–0.9ms / command ≈ 0.65–1.9ms 并设宽松回归门禁（echo < 5ms、command < 10ms）；未测显示帧绘制（按 60Hz 一帧上限 ≈ 16.7ms 参考）与 Windows ConPTY/DirectWrite 真机数据（发布前实测），不能作为 Windows 性能验收证据。
- **[风险] Windows 真机实测延后**：本机无法运行 `--target windows`；按 2026-12-27 用户裁决，ConPTY、DirectWrite/连字、Win32 交互、性能与目标宿主行为真机实测延后到发布前再议细节（见 [gtd/waiting.md](gtd/waiting.md)），不阻塞当前开发；发布前需预留真机验证窗口（出包可行性不单列验证，市场已验证）。
- **[状态] M1 终端壳层第一片与 P0 余项已落地、已提交分支**：`app/` 现有主题 tokens、`ui` 层、`DESIGN.md`、硬化 `Pty`、真实 shell 终端壳层、`locales/`（en/zh-CN）、紧凑布局、复制/粘贴（括号粘贴，多参数 DECSET / vte 语义 OSC-DCS 与 CAN/SUB、控制字符过滤）、`scanline.toml` 配置热重载（常规文件 + 64 KiB/行数/错误上限，读错误恢复重发）、CRT 主题（phosphor/amber/ice）、回滚缓冲验证与输入延迟基准，共 45 项测试（44 通过 + 1 跳过基准；7 Rust 通过 + 37 TS）；`docs/screenshots/` 已刷新为六张当前版本截图（light/dark/compact/zh-CN/amber/ice）；security-reviewer 2026-12-28 复审无 High/Critical，3 Medium（括号粘贴旁路跟踪残余、共享 VM capability 最小化、配置资源上限）与 3 Low 已修复/评估；code-reviewer 2026-12-28 复审 10 项发现已全部处理（tracker vte 对齐、错误消息清洗、读错误恢复重发、基准超时/Windows 跳过、行数尾换行边界、watcher 引用计数共享、CRT 背景/ANSI 实色测试、无括号粘贴测试、标题清理提前停止、Runtime 测试确定化）；perf / design reviewer 本轮尚未复跑（残余风险：括号粘贴跟踪仍独立于 NSH 模拟器且同 VM 扩展共享 `Access` 须宿主授权/审计、原生 `Pty` 尚无宿主授权/审计边界、选中即复制与剪贴板无大小上限、Windows Job Object 待发布前、signal 退出码显示、web/TUI 不支持原生 PTY crate、部分 Windows/边界测试待补）；改动已提交至分支 `feat/m1-p0-remainder`（未 push）；app id 仍为占位 `com.example.scanline` 待定案；设计权威偏差见上。

## 当前 UI 截图

最新版本（2026-12-28，Linux GTK 开发宿主；清洁 prompt `scanline$` 与标题 `Scanline`；说明与刷新方式见 [screenshots/README.md](screenshots/README.md)）：

![Light](screenshots/current-light.png)

![Dark](screenshots/current-dark.png)

![Compact](screenshots/current-compact.png)

![zh-CN](screenshots/current-zh-CN.png)

![Amber CRT](screenshots/current-amber.png)

![Ice CRT](screenshots/current-ice.png)

## 当前焦点

- Harness、ADR 0001、官方 `nsh` skill 与 `dev-loop` 验证循环已落地；Linux 无头工具链（GTK4 / Xvfb / clang / Rust / `huacnlee/cargo`）已补全，TSX、mixed、GTK headless 回路已验证；M0 技术验证与 ADR 0002 已收尾（证据见 changelog）；当前处于 M1 早期实现：`app/` 终端壳层第一片、多语言/响应式、复制/粘贴（括号粘贴）、`scanline.toml` 热重载、CRT amber/ice 主题、回滚缓冲验证与输入延迟基线已通过 `nsh check` / `nsh build` / 45 项测试（44 通过 + 1 跳过），六张 GTK 当前截图已刷新到 `docs/screenshots/`；下一步 app id 定案、字节精确 PTY 边界、提交前 perf/design reviewer 复核（security/code 本轮已复审并修复）；OSC 133 剩余集成按用户指示后续再看；Windows 真机项发布前再议；具体动作见 GTD。
- 优先级：M0 三项核心裁决的 Linux 验证已完成；当前推进 M1 Alpha A 的 P0 九项（终端壳层余项），Windows 真机项发布前再议。
- 远程桌面（IronRDP）排期**待定**，不列入当前 v1.0 强制清单。

## 指引

- 具体待办：`docs/gtd/next-actions.md`
- 架构裁决：[decisions/0001-plugin-architecture.md](decisions/0001-plugin-architecture.md)
- 里程碑定义：`docs/feature-roadmap.md`
- 最近变更：`docs/changelog.md`
