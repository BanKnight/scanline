# 下一步行动（Next Actions）

> 开干前先看这里；**只放当前可执行动作**。完成后勾选，定期 `/gtd review` 归档到 `docs/archive/`。
> 现状看 [../STATUS.md](../STATUS.md)；里程碑出口标准看 [../feature-roadmap.md](../feature-roadmap.md)。

## @dev-prep（当前开发准备，M1 入口）

> **2026-12-27 更新**：M0 三项核心裁决的 Linux 验证已完成；Windows 真机实测延后到发布前再议（2026-12-27 用户裁决，见 [waiting.md](waiting.md)），不阻塞开发。当前进入开发准备：先落插件宿主契约与信任层 ADR，再起 M1 骨架；OSC 133 剩余集成按用户指示后续再看。

- [x] 插件宿主契约与信任层 ADR：[`docs/decisions/0002-plugin-host-contract.md`](../decisions/0002-plugin-host-contract.md)（已接受，2026-12-27 用户确认）——基于 `/tmp/nsh-host-ext-spike` 实测，覆盖 `Extensions.activate(api)` 单一共享 api 无 id 下的宿主自建 registry 与 disposer、owner id 防伪边界、capability ceiling vs 运行时共享 `Access` 的宿主业务授权/审计、`${dataDir}`/`support_dir` 与 launcher `extensions_to_run` 对接、宿主资源上限（扩展/命令/slot）、禁用/重载 UI。
- [x] PTY 桥接产品化硬化（前半）：M1 mixed app 中 `Pty` 采用 4 MiB 有界缓冲 + Condvar 背压，读线程在缓冲满时暂停读取；`next_output`/`wait_exit` 为异步事件等待（`blocking` 移出 engine 线程），TSX 循环 await，淘汰 5ms 轮询；`close`/`Drop` 唤醒等待者并 kill child，spawn 后置错误清理 child（前半 5 个 Rust 单测 + `App.test.tsx` 3 项；后经第二轮硬化扩为 7 个 Rust 单测，见 2026-12-27 changelog）。
- [ ] PTY 字节精确边界：已查证 NSH 官方 `TerminalApi::write_bytes(&[u8])` 为 Rust-only（`nsh.dev/elements/terminal` 标注 *(Rust)*；longbridge/nsh issue #3140 明确不暴露 JS/TS `TerminalRef`）；TSX 保留 `write(string)` + 流式 `TextDecoder`（跨 chunk UTF-8 正确，仅真正非法 UTF-8 变 U+FFFD）；是否走 Rust 侧接线或向上游提 raw bytes API 待定。
- [x] M1 骨架初始化：`app/` 子目录 mixed 模板（`nsh init app --template mixed --name Scanline`，`scanline-native` crate）；`nsh check`、`nsh test`（1/1）、`nsh build` 均通过（见 2026-12-27 changelog）。
- [x] M1 P0 终端壳层第一片：`app/theme.json` 全量 Scanline tokens + `app/ui` 基础层（Icon/Button/IconButton/Surface/TitleBar/StatusBar）+ `DESIGN.md`（含 M1 动效清单）；真实 shell spawn + PTY + `<Terminal>` + resize 同步 + 退出状态；light/dark GTK 截图与 9/9 测试通过；临时视觉测试已删除。证据见 2026-12-27 changelog。
- [x] M1 P0 多语言与响应式（2026-12-27 用户要求）：`app/locales/app.yml`（en / zh-CN，rust-i18n `_version: 2`）+ `nsh/i18n` `t()` 迁移标题栏/状态条/终端可访问标签/退出码；`horizontalSizeClass()` compact（<600pt）隐藏副标题/PID/主题标签，长文本单行省略；`App.test.tsx` 覆盖 zh-CN 界面与 `setViewport(560, 600)` 降级，测试 13/13 通过；`DESIGN.md`/`README.md` 同步。证据见 2026-12-27 changelog。
- [x] M1 reviewer 修复与 PTY 第二轮硬化（2026-12-27）：code / security / perf reviewer 完成；修复 close lost wakeup、env allowlist + `env_clear`、非阻塞有界输入队列、64 KiB 输出分块、Unix 进程组清理、读错误与 EOF 分离、BOM 保留、props `computed`、zh-CN `localeSettings`、`nsh.json` capabilities、Terminal 首次 `onLayout` 聚焦；Rust 单测 7 项，总测试 13/13；证据见 2026-12-27 changelog。残余：原生 `Pty` 授权/审计边界、Windows Job Object、signal 退出码、基准/部分边界测试、web/TUI 不支持原生 PTY crate。
- [x] 当前版本截图维护（2026-12-27 用户要求）：`docs/screenshots/current-{light,dark,compact,zh-CN}.png` 由 `app/.visual/Capture.test.tsx`（GTK Linux 真实渲染）生成并查看核对，已清洁 prompt `scanline$` / 标题 `Scanline`（不含构建机用户名/主机名）；`docs/screenshots/README.md` 记录刷新方式；`AGENTS.md` 约定 UI 改动后同步刷新。
- [ ] M1 P0 余项：括号粘贴/复制粘贴；TOML 配置（字体/字号/主题/scrollback）；CRT 配色主题切换（当前仅默认 Phosphor CRT 调色板，amber/ice 未做）；输入延迟预算测量；最终 app id/身份定案（现为 `com.example.scanline`；app id 是本地 bundle identifier / 包名 / Storage 数据目录前缀，不是联网或局域网访问需求）；回滚缓冲区行为验证（已接 `scrollback-default` 1000）；打包（Windows，按裁决发布前处理）。

## @m0-tech-validation（Linux 无头验证；Windows 真机项已移入 waiting）

项目档案：[projects/m0-tech-validation.md](projects/m0-tech-validation.md)

> **状态（2026-12-27）**：M0 三项核心裁决的 Linux 无头验证均已完成（内置模拟器清单、Terminal + PTY 接线、插件内核与 `nshpkg` 宿主路径）；Windows 真机实测按用户裁决延后到发布前再议，相关条目见 [waiting.md](waiting.md)。`[Linux 可先验]` 表示已在当前 Linux 无头环境验证；web/TUI/headless 仍不能作为 Windows 真机验收证据。

- [x] [Linux 可先验] Linux 无头 TSX 快反馈回路：安装 `nsh 0.11.1`，复用现有 Chromium 148，安装 `tui` / `web` runtime；最小 hello app 跑通 `nsh check` → `nsh build` → `nsh test` → `nsh test --target tui`（cells JSON）→ `nsh test --target web`（PNG 截图）；证据见 `docs/changelog.md`
- [x] [Linux 可先验] 补全 Linux 无头工具链：GTK4 开发库、Xvfb、clang、rustup + `huacnlee/cargo` + `wasm32-unknown-unknown`；GTK headless 与 mixed check/test 已验证，证据见 `docs/changelog.md`（2026-12-27 条目）
- [x] [Linux 可先验] Rust 构建工具链：安装 huacnlee/cargo 0.103.0-6（NSH 官方推荐），mixed app 已通过其共享 `~/.cargo/targets/shared-deps` 构建；证据与磁盘占用见 `docs/changelog.md`（2026-12-27 条目）
- [x] [Linux 可先验] NSH Terminal + PTY 接线 spike（Linux 完成；ConPTY Windows 真机集成移入 waiting，产品化硬化见 @dev-prep）：Linux 已完成——`libc::openpty` 验证 PTY ↔ Terminal 的 `write_bytes` / `onData` / `onResize`；`portable-pty` 0.9.0 独立尖刺 2/2 通过（spawn/读写/resize/退出 42/kill 清理）；mixed nshm `Pty` 桥接 4/4 测试通过（单会话、双会话独立、1 MiB 吞吐 debug 8.1–12.5 MiB/s / release 12.66 MiB/s、平均命令往返 5.2ms 受 5ms 轮询限制）；TSX `<Terminal>` + `Pty` 端到端通过（`TextDecoder` 流式解码 + `ref.write`、`onData`、`onResize` → `stty size` 匹配 headless 布局；见 2026-12-27 changelog）。文档已确认 ConPTY 接口与 `portable-pty` Windows `ConPtySystem`；Windows 实机项见 waiting。
- [x] [Linux 可先验] NSH 内置模拟器能力清单实测（Linux 完成；Windows 实机确认移入 waiting）：Linux 已确认 OSC 133 被忽略、鼠标上报缺失、无 reflow、标题/响铃与 `text()` 正常、TSX 无结构化网格/逐 cell 样式访问、自定义 ANSI 配色（16 色 palette / 256 色 cube / 24-bit）正常（见 2026-12-27 changelog）；文档已确认 NSH Windows 使用 Win32 + Direct2D + DirectWrite（Windows 10 1809+）、DirectWrite 支持 OpenType 高级排版、Terminal 仅暴露 `fontFamily`/`fontSize`/`lineHeight` 且未应用 `font_feature_settings`、Win32 交互见 `nsh/desktop` 与 Windows 文档；通过/缺口/替代方案清单见 changelog 与 `docs/STATUS.md` 风险。Windows 实机确认项见 waiting。
- [ ] [Linux 可先验] 命令块适配层 spike（**2026-12-27 用户指示：OSC 133 后续再看，当前不继续投入**）：已完成部分——TSX 流式 OSC 133 解析器 + 块存储原型 5 tests 通过（分片/ST/BEL/参数/退出码/多块/未知 OSC/二进制透传；真实 bash integration 脚本经 PTY tee 的 transcript 解析出 prompt/command/output/exit 0 与 42；见 2026-12-27 changelog），确认不需要 `TerminalEmulator` swap API；暂缓项：zsh/PowerShell 集成、bash bracketed paste 等控制序列清洗、block UI 绑定与 Windows/ConPTY 侧验证
- [x] [Linux 可先验] 插件内核选型 spike：Cordis 4.0.0-rc.16 核心在 NSH QuickJS 下已通过最小验证（Service/inject/on-emit/effect/disposer，见 2026-12-27 changelog）；轻量 TS 内核作为备选保留
- [x] [Linux 可先验] `nshpkg` 第三方插件 spike（Linux 宿主路径完成；Windows 目标宿主行为移入 waiting，注册表资源限制见 @dev-prep）：自签包发布/校验、篡改与错误 root 拒绝、capability 拒绝（`ERR_ACCESS_DENIED`）与官方 Extension 包构建已验证；Linux 宿主路径已完成（`/tmp/nsh-host-ext-spike`，Rust `Headless` 2/2 通过，见 2026-12-27 changelog）：带 `updater_config` 的 TSX 宿主 `Extensions.activate(api)`、自建 UI slot/命令 registry + disposer、安装 tools v1→v2 升级（旧 disposer 先跑）、v3 激活失败回滚恢复 v2、clock 多插件共存与单独卸载隔离、cap-v1/cap-bad 验证 capability ceiling 与运行时共享宿主 `Access`、重启后 `extensions_to_run` 加载 `current.nshpkg` 并激活（`@running`）；**隔离模型已定案（2026-12-27）**：官方 Extension 同 VM、无每插件沙箱、扩展声明 capability 仅安装期 ceiling，按签名信任模型接受，用户选择安装，Scanline 宿主业务授权/审计须自建；更强隔离（独立引擎 mini app/其他沙箱）作为可选增强（见 `docs/gtd/someday.md`、ADR 0001）。
- [x] [Linux 可先验] 自定义 ANSI 配色能力（Linux web PNG 已验证；Windows 实机确认移入 waiting）：16 色 `palette` 索引覆盖、`38;5;196` cube 原值、`38;5;2` 走 palette、`38;2;12;34;56` 24-bit 原值、默认前景/背景/光标均经 web PNG 像素确认；TUI cells JSON 颜色字段只给近似命名/属性，不能用于精确 RGB（见 2026-12-27 changelog）；Windows 实机确认项见 waiting。
- [ ] [Linux 可先验] 鼠标上报 / resize reflow 缺口决策：上游 issue #3701 已有 sloosh 同诉求评论（要求 1000/1002/1003/1006 经 `onData` 上报并保留 Shift+drag 本地选择），当前 issue 仍关闭/deferred；resize reflow 上游无现成 issue；OSC 133 用户指示后续再看，暂不评估其 issue/PR；是否新提鼠标/reflow issue/PR、贡献补丁或走 `TerminalEmulator` swap API 待评估/确认
