# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-28（M1 P0 余项：复制/粘贴、TOML 配置、CRT amber/ice、回滚缓冲、输入延迟基线；code 复审 10 项已修复；`nsh check/build` 通过，`nsh test` 45 项 44 通过 + 1 跳过基准；已提交分支 feat/m1-p0-remainder，未 push）

## 一句话状态

Harness、ADR 0001/0002、官方 `nsh` skill、`dev-loop` 与 M0 Linux 验证均已落地；Windows 真机实测延后到发布前再议（2026-12-27 用户裁决）。当前处于 M1 早期实现：`app/` 已落地终端壳层第一片（主题 tokens、`ui` 层、`DESIGN.md`、硬化 Rust `Pty`、真实 shell、多语言 en/zh-CN、响应式 compact）以及 P0 余项（复制/粘贴与括号粘贴、`scanline.toml` 解析/校验/轮询热重载及文件/解析上限、CRT phosphor/amber/ice 切换、回滚缓冲行为验证、输入延迟基线）；`nsh check` / `nsh build`（无 warning）/ `nsh test` **45 项（44 通过 + 1 跳过 release 延迟基准；7 Rust 通过 + 37 TS）**通过；security 与 code reviewer 本轮复审已完成并修复；`docs/screenshots/` 为六张清洁 GTK 截图（light/dark/compact/zh-CN/amber/ice）。改动已提交到分支 `feat/m1-p0-remainder`（未 push）；app id 仍为占位 `com.example.scanline`。

## 本 session 焦点

- 按用户认可顺序完成 P0 余项，并处理 security-reviewer 与 code-reviewer 复审结论：
  - **复制/粘贴**：`terminal/paste.ts`（`PasteModeTracker` 遵循 NSH 内置 vte 状态机：CSI 数值参数/前导零/多参数、OSC/DCS/SOS/PM/APC 由 ESC 或 CAN/SUB 结束、RIS 复位；`encodePaste` 剥离 markers + 过滤 C0/C1 控制字符）、选中即复制、右键菜单读取剪贴板并经 PTY 写入、`nsh.json` 加 `clipboard` 与 `fs.read` `${dataDir}`（无 `fs.write`）。
  - **TOML 配置**：`settings/{config,watcher,runtime}.ts`；`<dataDir>/scanline.toml` 1000ms 轮询热重载，有效变更应用到 `appConfig` + `applyCrtTheme`；读前 `lstat` 仅接受常规文件 ≤64 KiB，解析限制 2000 行（不计尾换行）/4096 字符行/50 条错误并统一清理错误消息（含未知转义）；无效保留上一配置、缺失回默认、未知 key 忽略；读错误恢复且文本未变时重发以清旧错误；`startSettings` 引用计数共享单 watcher；`startSettingsWith` 测试缝。
  - **CRT 主题**：`terminal/crt.ts` 按 `tokens.json` 引入 amber/ice，合并完整 `theme.json` 覆盖 `term` + `ansi-0..15`（`setTheme` 全量替换）；StatusBar 标签 en/zh-CN；`Settings.test.tsx` 用 `viewStyle("id:terminal-surface")` / `spanStyle` 校验背景与 ANSI 实际颜色（`Surface` 增加 `testID` 透传），`crtPalette` 为测试数据源；截图 `current-amber.png` / `current-ice.png`。
  - **回滚缓冲**：`terminal/ScrollbackHarness.tsx` + 三个容量入口（默认/40/0）+ 跟随/停驻真实 App 测试；确认 NSH `Terminal` 在 `term/mod.rs:613` 以 `props.scrollback.get_untracked()` 在创建 emulator 时读取一次，容量配置下次挂载生效，字体/字号/行高/主题即时生效。
  - **输入延迟**：`ext/scanline-native/src/pty.rs` 新增 `#[ignore]` release `latency_benchmark`（`keystroke_echo` p50 0.043ms / p99 0.072ms，`shell_builtin_roundtrip` p50 0.064ms / p99 0.110ms，200 样本；带超时等待、Windows 跳过 POSIX 基准）；`terminal/LatencyFixture.tsx` + `Latency.test.tsx` 测 TSX 管线（echo≈0.3–0.9ms / command≈0.65–1.9ms）并设宽松门禁（echo<5ms、command<10ms）；显示帧绘制与 Windows 真机未测。
  - **code-reviewer 复审（10 项全部处理）**：tracker 对齐 vte（含修正 OSC/DCS 测试与 CAN/SUB/前导零用例）；配置未知转义清洗；watcher 读错误恢复重发；基准超时/Windows 跳过；行数尾换行边界；watcher 引用计数共享与幂等 stop；CRT 背景/ANSI 实色测试；Clipboard 禁用括号模式后换行立即执行测试；OSC 标题按码点提前停止；Runtime 测试手动 schedule 确定化并移除未用按钮；`Latency.test` 5/10ms 阈值保持不变（低风险残余）。
- 修复过程中发现/规避：
  - `setTheme` 是完整替换（部分 `cssVars` 会丢其他 token）；theme.json 全量合并。
  - NSH debug 对 effect 内写 signal 警告；`applyCrtTheme` 放 runtime 回调/事件，headless 无 dataDir 时 `startSettings` 直接 noop。
  - `Terminal` 的 `scrollback` 非响应式 prop（mount 参数）；测试改为三个入口分别挂载。
  - GTK/headless 测试 API `keyboard.press` 每次调用约 100ms 调度开销，不能作为端到端延迟数字；`app.type` 在 GTK 上仍会命中覆盖提示行，需 `keyboard.press` 逐键。
- 文档同步：`docs/changelog.md`（2026-12-28 置顶条目）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`app/README.md`、`app/DESIGN.md`、`docs/screenshots/README.md`、本文件；本轮未提交。

## 关键决策（本阶段不可丢）

- **模拟器**：默认用 NSH 内置 `Terminal`（`nsh/base`，Rust + `vte`）；不自研模拟器；仅硬缺口时经 `TerminalEmulator` swap API 接成熟库，视图与事件仍留在 NSH。
- **组件**：优先 `nsh/base`、`nsh/desktop` 与标准模块；CRT 视觉走 tokens / style / Tailwind，原生组件仅作逃生舱。
- **多语言与响应式（2026-12-27 用户要求）**：用户可见文案统一走 `locales/` + `t()`（当前 en/zh-CN，可扩展，不硬编码）；布局按 `horizontalSizeClass`/窗口宽度自适应；RTL 随 locale。
- **当前截图同步**：`docs/screenshots/` 始终反映最新 UI；UI 改动后运行 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 刷新并查看；截图仅证明 Linux GTK 开发宿主渲染，不作为 Windows 真机验收证据。
- **配置语义**：`<dataDir>/scanline.toml` 文件优先；有效编辑保存即生效不重启会话（字体/字号/行高/主题即时，scrollback 下次挂载）；解析/校验失败保留上一有效配置并记录 `appConfigErrors` + `console.warn`；未知 key/表忽略。
- **CRT 主题边界**：只重映射终端面 `term` 与 ANSI 0–15；不改 chrome tokens，不重映射 256/24-bit 直通色；phosphor 恢复 `theme.json`。
- **全插件化与隔离**：内核只留 NSH host / TSX runtime / `nshpkg` 加载与信任桥接 + 组合内核 + 原生终端热路径 + 信任持久化底座；第一方功能同走公开扩展 API；第三方 `nshpkg` 只扩展不替换核心服务；官方 Extension 同 VM、共享宿主 `Access`、无每插件沙箱（签名信任模型，更强隔离为可选增强）；扩展声明 capability 仅安装期 ceiling，宿主业务授权/审计须自建。
- **Extension 宿主契约**：`Extensions.activate(api)` 共享 `api` 无插件 id；宿主自建 registry + disposer；重启加载需 `updates::extensions_to_run`；`support_dir`/`data_dir` 按 `<support_dir>/<app_id>` 对应（ADR 0002）。
- **TSX 无 PTY**：TSX `process` 仅管道；真实 PTY/ConPTY 由小型 Rust nshm 桥接承担；OSC 133 解析/块存储原型保留，剩余集成后续再看（2026-12-27 用户指示）。
- **开发与验收分离（2026-12-27）**：Linux 无头日常快反馈；Windows 真机验收延后到发布前再议；出包可行性不单列验证；web/TUI/headless 不能作为 Windows 真机验收证据。
- **TSX 优先、少编译**：开发期大多数 UI/插件/策略走 TSX；Rust nshm 只承载原生热路径与平台能力；「少编译」不等于跳过 `nsh check` / `nsh build`；界面改动必须看截图或 cell 快照。
- **既有规则**：`.zcode/workflows/uiux-regression-qa.dwf.ts` 原样保留；AGENTS.md 唯一常驻入口；五视角文档互不复述；官方 `.claude/skills/nsh/` 不改；远程桌面排期待定。

## 进度

- **已提交**：ADR 0001（`601fb19`）；官方 `nsh` skill 与 Rust 构建策略（`8863244`）；远程桌面待定、M0 优先级、插件信任模型、TSX 无编译边界与 Windows 文档确认（`da97490`）；Linux PTY/portable-pty/nshpkg 宿主路径等尖刺证据（`049ca12`）；M1 终端壳层第一片、多语言响应式与 PTY 硬化（`d3a4746`）。
- **本次提交（分支 `feat/m1-p0-remainder`，基于 `d3a4746`，未 push）**：
  - 修改：`app/.visual/Capture.test.tsx`、`app/ext/scanline-native/src/pty.rs`（基准测试）、`app/locales/app.yml`、`app/nsh.json`、`app/terminal/TerminalScreen.tsx`、`app/tsconfig.json`、`app/ui/StatusBar.tsx`、`app/ui/Surface.tsx`（`testID` 透传）、`docs/screenshots/current-{light,dark,zh-CN}.png`、`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、`app/README.md`、`app/DESIGN.md`、`docs/screenshots/README.md`。
  - 新增：`app/settings/{config,watcher,runtime}.ts` + `{Config,Watcher,Runtime}.test.tsx`；`app/terminal/{paste,crt}.ts`、`{Paste,Clipboard,Latency,Scrollback,Settings}.test.tsx`、`{LatencyFixture,ScrollbackHarness,ScrollbackFixture,ScrollbackSmallFixture,ScrollbackZeroFixture,SettingsFixture}.tsx`；`app/.visual/{ThemeEntry,AmberApp,IceApp}.tsx`；`docs/screenshots/current-{amber,ice}.png`；handoff 快照。
- **已完成并验证**：M1 P0 九项中 #2–#9 在 Linux 无头开发宿主落地（#1 Windows 打包按裁决发布前）；证据与残余见 `docs/changelog.md` 2026-12-28 条目。
- **待办指针**：`docs/gtd/next-actions.md`（剩余 app id 定案、Windows 打包、提交前复跑 perf/design reviewer）；Windows 真机项见 `docs/gtd/waiting.md`。

## 阻塞 / 风险

- **NSH 模拟器边界**：OSC 133 被忽略（应用层 tee + 解析器兜底，剩余集成后续再看）、鼠标上报缺失、无 reflow、标题/响铃正常、TSX 无结构化网格/逐 cell 样式访问；自定义 ANSI 配色正常；`Terminal.scrollback` 是创建 emulator 时的 mount 参数，配置容量变更下次挂载生效（不打断会话）；鼠标与 reflow 需评估上游 issue #3701/PR、swap API 或原生组件逃生舱。
- **PTY 残余**：TSX `TerminalRef.write(string)` 无 `write_bytes`（已查证为 Rust-only，issue #3140）；原生 `Pty` 仍对同 VM TSX 直接开放，第三方/agent 接入前需宿主授权与审计边界；Windows 仍仅终止直接子进程（Job Object 待发布前）；信号退出显示 exit code 1；`write` 队列满会丢该 chunk（有界非阻塞设计，状态由 watcher 维护）；`Pty` 缓冲硬上限 4 MiB（背压子进程）；compact PTY resize、spawn 失败、BOM、Windows shell 命令、RTL 等测试待补。
- **输入延迟**：仅 Linux 无头开发宿主基线（release 原生 p50≈0.043ms / p99≈0.072ms；TSX debug 平均 echo≈0.3–0.9ms / command≈0.65–1.9ms）；未测显示帧绘制（60Hz 一帧上限≈16.7ms 仅参考）与 Windows ConPTY/DirectWrite 真机数据（发布前实测）；测试 API `keyboard.press` ~100ms 调度开销不能作端到端数字；`Latency.test` 5/10ms 门禁保持不变（实测余量约 10x/15x，极端高负载可能需复跑）。
- **设计权威偏差（需裁决，未改上游）**：`light.term #0C0C0E` 与 `light.ansi-0 #0A0A0C` 不一致（Phosphor 下仍并存；amber/ice 按 `tokens.json` 背景=ansi-0）；`on-accent #FFFFFF` 在 light `primary`/`danger` 上低于 4.5:1；`--text-*--line-height` tokens 已声明但 class 未消费。
- **测试/验证环境**：GTK `nsh test <file> --target linux --headless` 在 Xvfb 下生成真实 PNG（Capture 逐键输入约 1m+）；headless 默认视口 390×844 且 `app.screenshot()` 报错需要 `--target`；TUI target 不支持 `label:Terminal`/`setViewport`；Windows 真机延后到发布前。
- **磁盘**：根分区 59G 余约 10G（83%）；`~/.cargo/targets/shared-deps` 约 13G；编译前检查余量并按需清理。
- **Reviewer 状态**：此前 design / security / code / perf 已完成并修复主要问题；2026-12-28 security-reviewer 复审无 High/Critical，3 Medium + 3 Low 已修复/评估（残余：括号粘贴旁路跟踪、共享 VM capability 授权/审计、选中即复制/剪贴板无大小上限）；code-reviewer 2026-12-28 复审 10 项发现已全部处理（详见 changelog）；perf/design 本轮尚未复跑（提交前建议复跑）。

## 易丢的关键上下文

- `docs/decisions/0001-plugin-architecture.md` 与 `0002-plugin-host-contract.md` 是架构/宿主契约权威；旧「自研 ScanlineCore」路线已废弃。
- `app/` 结构：`App.tsx`、`theme.json`、`locales/app.yml`、`DESIGN.md`、`ui/`、`settings/`（config/watcher/runtime）、`terminal/`（TerminalScreen/paste/crt/测试夹具）、`assets/icons/terminal.svg`、`ext/scanline-native/`、`.visual/Capture.test.tsx` + `ThemeEntry/AmberApp/IceApp.tsx`、`README.md`。
- `app/` 校验：`. "$HOME/.cargo/env" && cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test`（当前 45 项：44 通过 + 1 跳过；7 Rust + 37 TS）。
- release 延迟基准：`cd app/ext/scanline-native && . "$HOME/.cargo/env" && cargo test --release latency_benchmark -- --ignored --nocapture`（huacnlee cargo 忽略 `CARGO_TARGET_DIR`，使用自己的共享产物目录；首次 release 编译约 4m）。
- 截图刷新：`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（约 1m+，六张 PNG 覆盖 `docs/screenshots/`）。
- 当前截图：`docs/screenshots/current-{light,dark,compact,zh-CN,amber,ice}.png`；amber/ice 用 `.visual/{AmberApp,IceApp}.tsx` 入口（`ThemeEntry.tsx` 先 `applyCrtTheme` 再挂载 `TerminalScreen`）；prompt `scanline$`、标题栏副标题 `Scanline`。
- 已知 NSH/测试坑：`setTheme` 全量替换 `cssVars`；debug 下 effect 写 signal 会警告（副作用放事件/异步回调）；`Terminal.scrollback` mount-time；`TerminalRef.text()` 可读全部 scrollback+screen 行，但 `app.texts()` 对虚拟化列表只返回可见行；`app.wheel("id:terminal", {y:±10000})` 可翻到顶/底；`keyboard.press` 每次约 100ms 调度开销；GTK 下 `app.type("label:Terminal", …)` 可能 `ERR_NSH_TEST_COVERED`，用 `keyboard.press` 逐键（大写 `shift+<lower>`，符号 `SHIFTED` 表）；`app.nativeProps` 只对 `native()` 组件有效（Terminal 不是）；颜色可用 `app.viewStyle("id:terminal-surface")` 读 Surface 背景、`app.spanStyle` 读终端文本颜色（命令 echo 与输出重复时用 `printf` `%s` 拆分命令字面或 `nth=`）；`t()` 在 JSX 绑定内才响应语言；GTK 需 `localeSettings.languages`；测试文件 `process.env` 仅有限变量；`nsh test <非测试文件>` 会被当 entry 挂起；Terminal 首次聚焦在 `onLayout` 后。
- `nsh` 在 `~/.local/bin/nsh`；TUI/Web runtime 在 `~/.nsh/runtime/{tui,web}`；Chromium 在 `~/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome`；Rust 需 `. "$HOME/.cargo/env"`。
- 尖刺目录仍在 `/tmp/nsh-*`（非项目代码）。
- 当前 `app/` 不支持 `web`/TUI target（原生 PTY crate 仅桌面）；README 已注明。

## 待用户讨论 / 验收

1. **app id / 局域网访问**：已查证 app id 是本地 bundle identifier（非联网/域名/LAN 需求）；用户说 app id 不着急、局域网直连 IP/主机名不需域名；占位 `com.example.scanline` 待以后定案。
2. **本轮改动验收与提交**：本轮（P0 余项 + docs/截图/基准 + code 复审修复）已提交至分支 `feat/m1-p0-remainder`（未 push），等待用户验收并决定是否合入 main/推送；security/code 本轮已复审，提交前建议复跑 perf/design reviewer（并可视需要复跑 code/security）。
3. **字节精确 PTY**：已查证 `write_bytes` 为 Rust-only；是否接受当前 `write(string)` + 流式 `TextDecoder` 边界，或走 Rust 侧接线/向上游提 raw bytes API。
4. **设计权威偏差**：`light.term` vs `ansi-0`、白字对比度、line-height token 消费、caption bar 副标题临时位置待裁决。
5. **Windows 真机 / 打包**：按 2026-12-27 裁决发布前再议，不阻塞当前开发。

## 提醒

- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。UI 改动后刷新 `docs/screenshots/`。

> 最后更新：2026-12-28（触发：M1 P0 余项收尾 + code 复审修复 + 文档/截图同步 + 延迟基准）
