# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-27（M1 终端壳层第一片 + 多语言/响应式 + reviewer 修复 + 清洁截图；`nsh check/build` 通过，`nsh test` 13/13；未提交）

## 一句话状态

Harness、ADR 0001/0002、官方 `nsh` skill、`dev-loop` 与 M0 Linux 验证均已落地；Windows 真机实测延后到发布前再议（2026-12-27 用户裁决）。当前处于 M1 早期实现：`app/` 已落地 Scanline 主题 tokens、`ui` 层（Icon/Button/IconButton/Surface/TitleBar/StatusBar）、`DESIGN.md`、第二轮硬化后的 Rust `Pty`（4 MiB 有界缓冲 + 64 KiB 输出分块 + 环境白名单 + 有界输入队列 + Unix 进程组清理 + Condvar 异步 `next_output`/`wait_exit`）、真实 shell 的 `<Terminal>` 壳层（resize/退出状态、首次布局后聚焦）、多语言（`locales/app.yml` en/zh-CN + `nsh/i18n` `t()`）与响应式（`horizontalSizeClass` compact 降级）；`nsh check` / `nsh build`（无 warning）/ `nsh test` **13/13**（7 Rust + 6 TS）通过；`docs/screenshots/` 已刷新为清洁 prompt/title 的当前版本 GTK 截图（light/dark/compact/zh-CN）。所有改动未提交；app id 仍为占位 `com.example.scanline`。

## 本 session 焦点

- 完成技术讨论并定案：NSH 内置 `Terminal` 模拟器与官方组件优先；TS/TSX 插件可改 UI、增删功能；全产品插件化组成（ADR 0001）；官方 Extension 同 VM、无每插件沙箱按签名信任模型接受（ADR 0002 已接受）；用户裁决 Windows 真机实测延后到发布前再议、出包可行性不单列验证；OSC 133 剩余集成后续再看。
- 完成 M0 全部 Linux 无头验证尖刺与 Linux 无头工具链补全（GTK4 / Xvfb / clang / Rust / `huacnlee/cargo`）；证据见 `docs/changelog.md`。
- M1 终端壳层第一片 + 多语言/响应式 + docs 截图已实现并通过设计审查与 GTK 截图核对。
- **Reviewer（用户说明 EOF 可继续重试后全部完成）**：
  - design-reviewer：已完成，无阻塞项，主要结论已应用。
  - security-reviewer：无 High/Critical；3 Medium（原生 `Pty` 越过 NSH capability 边界、`CommandBuilder` 继承完整宿主 env、close lost wakeup + Unix 只 SIGHUP）+ 4 Low（`nsh.json` capabilities/占位 id、`process.env.SHELL` 不可见、截图泄漏用户名/主机名、OSC 标题无界/size 截断）。
  - perf-reviewer：同步 `Pty::write` 阻塞引擎线程、8 KiB 分片过多 JS 往返、close lost wakeup；另有拷贝/峰值内存、notify_all、基准建议。
  - code-reviewer：18 项（close 语义、失败未停 PTY/状态覆盖、spawn 失败阻塞、读错误折叠 EOF、BOM、cleanup 位置、props 快照、zh-CN 缺 `localeSettings`、测试缺口、README web target 等）。
- **本轮已修复（详见 changelog 2026-12-27 置顶条目）**：
  - `pty.rs`：closed 锁内唤醒；错误/EOF 分离（Promise reject）；精确 `MAX_BUFFER`；64 KiB 输出分块；env allowlist + `env_clear`；`checked_size`（1..=65535）；writer 线程 + `sync_channel(64)` + 非阻塞 `try_send`；非阻塞 `abort_spawn`；Unix 进程组 200ms 后 SIGKILL；`Result` async API；7 个 Rust 单测。
  - `TerminalScreen.tsx`：组件体顶层 `cleanup`；`fail()` 停 PTY/防覆盖；`send` stopped guard；resize clamp；标题剥控制字符/限 256；`TextDecoder` `ignoreBOM: true`；平台固定默认 shell；首次 `onLayout` 后 `focus()`。
  - UI/tests/config：Button/IconButton/Surface 改 `computed`；zh-CN 测试补 `localeSettings`；`nsh.json` 加 `capabilities: { windows: true }`；Capture 改 `keyboard.press` 逐键输入并清洁 prompt/title。
  - 字节精确 PTY 查证：`TerminalApi::write_bytes(&[u8])` 为 Rust-only（nsh.dev terminal 文档标 *(Rust)*；issue #3140 不暴露 JS/TS）；TSX 保留流式 `TextDecoder`（跨 chunk UTF-8 正确，仅非法 UTF-8 变 U+FFFD）。
  - app id 说明：`id` 是本地 bundle identifier / Android package name，用于 `package`/`publish`、`Storage` 与数据目录；与联网/域名/局域网访问无关。当前未改，待用户确认其「局域网访问」是否另指需求。
  - P0 顺序：用户认可（括号粘贴/复制粘贴、TOML 配置、CRT amber/ice 切换、输入延迟测量、回滚缓冲验证）。

## 关键决策（本阶段不可丢）

- **模拟器**：默认用 NSH 内置 `Terminal`（`nsh/base`，Rust + `vte`）；不自研模拟器；仅硬缺口时经 `TerminalEmulator` swap API 接成熟库（如 libghostty-vt），视图与事件仍留在 NSH。
- **组件**：优先 `nsh/base`、`nsh/desktop` 与标准模块；CRT 视觉走 tokens / style / Tailwind，原生组件仅作逃生舱。
- **多语言与响应式（2026-12-27 用户要求）**：用户可见文案统一走 `locales/` + `t()`（当前 en/zh-CN，可扩展，不硬编码）；布局按 `horizontalSizeClass`/窗口宽度自适应；RTL 随 locale。
- **当前截图同步**：`docs/screenshots/` 始终反映最新 UI；UI 改动后运行 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 刷新并查看；截图仅证明 Linux GTK 开发宿主渲染，不作为 Windows 真机验收证据。
- **全插件化与隔离**：内核只留 NSH host / TSX runtime / `nshpkg` 加载与信任桥接 + 组合内核 + 原生终端热路径 + 信任持久化底座；第一方功能同走公开扩展 API；第三方 `nshpkg` 只扩展不替换核心服务；官方 Extension 同 VM、共享宿主 `Access`、无每插件沙箱（签名信任模型，更强隔离为可选增强）；扩展声明 capability 仅安装期 ceiling，宿主业务授权/审计须自建。
- **Extension 宿主契约**：`Extensions.activate(api)` 共享 `api` 无插件 id；宿主自建 registry + disposer；重启加载需 `updates::extensions_to_run`；`support_dir`/`data_dir` 按 `<support_dir>/<app_id>` 对应（ADR 0002）。
- **TSX 无 PTY**：TSX `process` 仅管道；真实 PTY/ConPTY 由小型 Rust nshm 桥接承担（已编译一次）；OSC 133 解析/块存储原型保留，剩余集成后续再看。
- **OSC 133 后续再看（2026-12-27 用户指示）**：不作为当前阻塞项。
- **开发与验收分离（2026-12-27）**：Linux 无头日常快反馈；Windows 真机验收延后到发布前再议；出包可行性不单列验证；web/TUI/headless 不能作为 Windows 真机验收证据。
- **TSX 优先、少编译**：开发期大多数 UI/插件/策略走 TSX；Rust nshm 只承载原生热路径与平台能力；mixed 下 TSX 热更新、Rust 改动重编译；「少编译」不等于跳过 `nsh check` / `nsh build`；界面改动必须看截图或 cell 快照。
- **Rust 构建**：使用 `huacnlee/cargo`（共享 `~/.cargo/targets/shared-deps`）。
- **既有规则**：`.zcode/workflows/uiux-regression-qa.dwf.ts` 原样保留；AGENTS.md 唯一常驻入口；五视角文档互不复述；官方 `.claude/skills/nsh/` 不改。
- **远程桌面**：排期待定，不列入当前 v1.0 强制清单。

## 进度

- **已提交**：ADR 0001（`601fb19`）；官方 `nsh` skill 与 Rust 构建策略（`8863244`）；远程桌面待定、M0 优先级、插件信任模型、TSX 无编译边界与 Windows 文档确认（`da97490`）；Linux PTY/portable-pty/nshpkg 宿主路径等尖刺证据（`049ca12`）。
- **本轮未提交（全部待用户验收后处理）**：
  - 文档：`AGENTS.md`、`docs/feature-roadmap.md`、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/gtd/waiting.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/decisions/README.md`、`docs/decisions/0002-plugin-host-contract.md`（新增）、`docs/screenshots/`（4 张 PNG + README，已重采清洁版）、`docs/handoff/current.md` 与快照。
  - 代码：`app/`（新增，M1 终端壳层第一片 + 多语言/响应式 + reviewer 修复 + `.visual/Capture.test.tsx`；`.nsh/` 与 `target/` 被 `app/.gitignore` 忽略；`nsh.lock`、`ext/scanline-native/Cargo.lock` 未跟踪）。
- **M1 P0 余项**：括号粘贴/复制粘贴；TOML 配置（字体/字号/主题/scrollback）；CRT 配色主题切换（当前仅默认 Phosphor CRT，amber/ice 未做）；输入延迟预算测量；回滚缓冲行为验证（已接 `scrollback-default` 1000）；app id/身份定案；Windows 打包（发布前）。字节精确 PTY 边界见上（待定）。
- **插件宿主余项**：registry 资源限制（扩展/命令/slot 上限、禁用/重载 UI）、owner id 防伪边界、正式宿主 `${dataDir}`/`support_dir` 配置。
- **待办**：`docs/gtd/next-actions.md` 的 `@dev-prep` 与 `@m0-tech-validation`；Windows 真机项见 `docs/gtd/waiting.md`。

## 阻塞 / 风险

- **设计权威偏差（需裁决，未改上游）**：`light.term #0C0C0E` 与 `light.ansi-0 #0A0A0C` 不一致；`on-accent #FFFFFF` 在 light `primary`/`danger` 上低于 4.5:1；`--text-*--line-height` tokens 已声明但 class 未消费。界面文案已支持 en/zh-CN + 响应式（compact <600pt）；已记录在 `app/DESIGN.md`。
- **NSH 模拟器边界**：OSC 133 被忽略（应用层 tee + 解析器兜底，剩余集成后续再看）、鼠标上报缺失、无 reflow、标题/响铃正常、TSX 无结构化网格/逐 cell 样式访问；自定义 ANSI 配色正常。上游 issue #3701 已有鼠标同诉求评论，是否新提 issue/PR 或走 swap API 待确认。
- **PTY 残余**：TSX `TerminalRef.write(string)` 无 `write_bytes`（已查证为 Rust-only，issue #3140）；原生 `Pty` 仍对同 VM TSX 直接开放，第三方/agent 接入前需宿主授权与审计边界；Windows 仍仅终止直接子进程（Job Object 待发布前）；信号退出显示 exit code 1；`write` 队列满会丢该 chunk（有界非阻塞设计，状态由 watcher 维护）；`Pty` 缓冲硬上限 4 MiB（背压子进程）；事件驱动后尚未重新测量吞吐/输入延迟（原尖刺均值往返 5.2ms 受 5ms 轮询限制，release 吞吐 12.66 MiB/s 仅历史参考）；compact PTY resize、spawn 失败、BOM、Windows shell 命令、RTL 等测试待补。
- **测试/验证环境**：GTK `nsh test <file> --target linux --headless` 在 Xvfb 下生成真实 PNG（缓存后约 20–30s，Capture 逐键输入约 1m）；headless 默认视口 390×844 且 `app.screenshot()` 报错需要 `--target`；TUI target 不支持 `label:Terminal`/`setViewport`；Windows 真机延后到发布前（`docs/gtd/waiting.md`）。
- **磁盘**：根分区 59G 余约 11G（82%）；`~/.cargo/targets/shared-deps` 约 13G；编译前检查余量并按需清理。
- **Reviewer 状态**：design / security / code / perf 均已完成；主要问题已按结论修复，残余项见上。

## 易丢的关键上下文

- `docs/decisions/0001-plugin-architecture.md` 与 `0002-plugin-host-contract.md` 是架构/宿主契约权威；旧「自研 ScanlineCore」路线已废弃。
- `app/` 结构：`App.tsx`（Window hidden titleBar，stage-w/stage-h token）、`theme.json`（唯一数值源，`token()` 生成类型）、`locales/app.yml`（en/zh-CN，`_version: 2`）、`DESIGN.md`、`ui/`、`terminal/TerminalScreen.tsx`、`assets/icons/terminal.svg`、`ext/scanline-native/`（`#[native_module]` + `#[class] Pty`）、`.visual/Capture.test.tsx`（隐藏目录，默认 `nsh test` 不发现）、`README.md`。
- `app/` 校验命令：`. "$HOME/.cargo/env" && cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test`（当前 13/13，~8s）。
- 截图刷新：`. "$HOME/.cargo/env" && cd /home/deploy/workspace/scanline/app && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（约 1m，4 张 PNG 覆盖写入 `docs/screenshots/`）。
- 当前截图：`docs/screenshots/current-light.png`、`current-dark.png`（1236×706）、`current-compact.png`（556×596）、`current-zh-CN.png`（1236×706）；prompt `scanline$`、标题栏副标题 `Scanline`。
- 已知 NSH 类/API 坑：自定义字号用 `text-(length:--text-*)`；duration 用 `duration-[120ms]`；NSH `transition` 默认含 box-shadow（焦点环需缩窄 transition 属性列表）；`Button busy` 不阻止点击需同时 `disabled`；`<Terminal>` 必须 `flex-1`；`role="banner"` 不可用；`titleBar().left/right` 为原生按钮预留；`Text` 没有 `numberOfLines` prop，用 `truncate`/`line-clamp-*` class；`t()` 在 JSX 绑定内调用才响应语言切换；GTK 目标上 `open({ locale })` 需配合 `localeSettings: { languages: [...] }` 才稳定切首选语言；测试文件内 `process.env` 仅暴露 `LANG/TERM/XDG_SESSION_TYPE`；非 `*.test.tsx` 文件传给 `nsh test <path>` 会被当作 app entry 从 stdin 驱动（会挂起）；GTK 真实 hit-testing 下 `app.type("label:Terminal", …)` 会按到中间提示行并报 `ERR_NSH_TEST_COVERED`，Capture 改用 `keyboard.press` 逐键发送（大写字母需映射为 `shift+<lower>`，`keyboard.press("P")` 产出小写 `p`；符号按 `SHIFTED` 表）；Terminal 初始聚焦需在首次 `onLayout` 后调用 `ref.focus()`（ref 回调时可能尚未布局）。
- `nsh` 安装在 `~/.nsh/bin/nsh`（已链接 `~/.local/bin/nsh`）；TUI/Web runtime 在 `~/.nsh/runtime/{tui,web}`；可复用 Chromium 在 `~/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome`。
- Rust 工具链需 `. "$HOME/.cargo/env"`；`huacnlee/cargo` 共享构建产物在 `~/.cargo/targets/shared-deps`。
- 尖刺目录（非项目代码）仍在 `/tmp/nsh-*`（详见 changelog 与历史快照 `docs/handoff/snapshots/20261227-1554.md`）。
- 当前 `app/` 不支持 `web`/TUI target（原生 PTY crate 依赖 `portable-pty`，仅桌面目标）；README 已注明。

## 待用户醒来讨论 / 验收

1. **app id / 局域网访问**：已查证 app id 是本地 bundle identifier（非联网/域名/LAN 需求）；请确认「直接局域网访问就行」是否指其他功能需求，以及是否将占位 `com.example.scanline` 改为正式反向域名。
2. **下一步 P0 顺序**：用户已认可——括号粘贴/复制粘贴、TOML 配置、CRT 主题切换（amber/ice）、输入延迟测量、回滚缓冲验证；app id 定案待确认。
3. **字节精确 PTY**：已查证 `write_bytes` 为 Rust-only；是否接受当前 `write(string)` + 流式 `TextDecoder` 边界，或走 Rust 侧接线/向上游提 raw bytes API。
4. **设计权威偏差**：`light.term` vs `ansi-0`、白字对比度、line-height token 消费、caption bar 副标题临时位置；多语言（en/zh-CN）与响应式（compact <600pt）已按用户要求实现。
5. **验收**：`docs/screenshots/` 清洁版当前截图（light/dark/compact/zh-CN）；`nsh check` 通过 / `nsh build` 41.8 KB js、76.6 KB bytecode、1 asset、28ms 无 warning / `nsh test` 13/13；GTK 采集 1/1；Windows 真机验收发布前再做。
6. **未提交改动**：是否本轮一起提交（含此前 Windows 延后裁决 + ADR 0002 + M1 实现 + 多语言/响应式 + reviewer 修复 + docs 截图）。
7. **reviewer 残余项**：原生 `Pty` 授权/审计边界、Windows Job Object、signal 退出码、基准与部分边界测试——是否现在处理或排入后续 P0/发布前。

## 提醒

- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。UI 改动后刷新 `docs/screenshots/`。

> 最后更新：2026-12-27（触发：reviewer 修复 + PTY 第二轮硬化 + 清洁截图 + nsh check/build/test 13/13，同步文档）
