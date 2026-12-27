# 变更日志（Changelog）

> 项目变更 / 交付 / 规则进化的**唯一流水账**（倒序追加）。
> 当前状态快照见 [STATUS.md](STATUS.md)；待办见 [gtd/next-actions.md](gtd/next-actions.md)；会话交接见 [handoff/current.md](handoff/current.md)。

## 2026-12-28 — ⌨️ M1 P0 余项：复制/粘贴、TOML 配置、CRT amber/ice、回滚缓冲与输入延迟基线

- **触发 / 用户要求**：用户确认「不要停」继续开发，按已认可 P0 顺序推进（括号粘贴/复制粘贴 → TOML 配置 → CRT amber/ice → 输入延迟测量 → 回滚缓冲验证）；`docs/screenshots/` 保持与最新版本一致；app id 暂不着急、局域网访问不需要域名；本轮改动不自动提交。
- **复制/粘贴与括号粘贴（`app/terminal/paste.ts`、`app/terminal/TerminalScreen.tsx`、`app/nsh.json`）**：
  - `PasteModeTracker` 遵循 NSH 内置 vte 解析器状态机跟踪 DECSET 2004（CSI 数值参数，支持前导零与多参数如 `ESC[?2004;1h`/`ESC[?1;2004;1004h`；OSC/DCS/SOS/PM/APC 字符串由 ESC 或 CAN/SUB 结束；RIS `ESC c` 复位）并支持跨 chunk；`encodePaste(text, bracketed)` 将 `\r\n`/`\r`/`\n` 统一为 `\r`，bracketed 时外包 `ESC[200~`/`ESC[201~` 并剥离正文伪造标记（遵循 NSH `keys::encode_paste` 语义），同时丢弃除 Tab/CR/LF 外的 C0/C1 控制字符（ESC、Ctrl-C、DEL、C1）以防未启用括号粘贴时注入隐藏按键。
  - 选中即复制：外层 `selectable` 的 `onSelectionChange` 在 `!dragging` 且文本非空时 `Clipboard.writeText`；右键菜单 `onContextMenu` 聚焦终端并以 `Clipboard.readText()` + `encodePaste(..., pasteMode.active)` 经 PTY 写入（headless `Menu.perform("paste")` 无效，改为应用自接线）。
  - `nsh.json` capabilities 增加 `clipboard: true` 与 `fs: { read: ["${dataDir}"] }`（最小权限，无 `fs.write`；同 VM 扩展接入前仍须按 ADR 0002 做宿主业务授权/审计）；`Paste.test.tsx` 9 项（换行/包裹与剥离 markers/Unicode/跨 chunk tracker/RIS 与无关序列/多参数 DECSET/vte 字符串与数值参数/CAN-SUB/控制字符过滤）+ `Clipboard.test.tsx` 2 项（右键括号粘贴含换行等待 Enter、禁用括号模式后右键换行立即执行、拖选写入剪贴板）通过。
- **TOML 配置（`app/settings/{config.ts,watcher.ts,runtime.ts}`、`TerminalScreen.tsx`、`app/tsconfig.json`）**：
  - `<dataDir>/scanline.toml` 可选；支持扁平 `theme/font_family/font_size/line_height/scrollback` 或 `[appearance] theme` / `[terminal] ...` 分组；注释、basic/literal 字符串、转义、整数/小数/下划线；未知 key/表忽略（前向兼容），`[[...]]` 报错；校验 theme ∈ phosphor/amber/ice、font_size 6..72、line_height 8..96、scrollback 整数 0..100000、font_family 1..128 且无控制/bidi/零宽字符；错误带 1-based 行号与 key，限制 2000 行（不计末尾换行产生的空行）、单行 4096 字符、最多 50 条错误，错误消息经 `pushError` 统一清洗控制/bidi/零宽字符（含未知转义），不可信值截断到 64 字符。
  - `ConfigWatcher` 1000ms 轮询（`schedule` 可注入）、`busy` 防重入、读错误去重报告（消息清理控制字符并限长 512）、文本未变跳过、文件缺失回默认、解析错误保留上一有效配置且 `onErrors`；读错误恢复后即便文本未变也重新解析并触发 `onChange`/`onErrors` 以清除旧错误。`runtime.ts` 读前 `lstat` 仅接受常规文件（拒绝符号链接/目录等，最大 64 KiB），将有效配置写入 `appConfig` 并调用 `applyCrtTheme`，`startSettingsWith` 提供测试缝；`startSettings` 以引用计数共享单 watcher（多 `TerminalScreen` 挂载互不顶替、最后卸载才停）；`TerminalScreen` 以 `computed` 响应字体/字号/行高/scrollback/主题，行高不小于字号。
  - 字体/字号/行高/主题即时应用当前会话（`Settings.test.tsx` 验证字号变化导致终端布局与 `stty size` 同步）；`scrollback` 经查 NSH 源码 `term/mod.rs:613` 为创建 emulator 时 `props.scrollback.get_untracked()`，故配置变更下次挂载生效、不打断当前会话（已写入 `README.md`/`DESIGN.md`/代码注释）。
  - `Config.test.tsx` 8 项 + `Watcher.test.tsx` 5 项 + `Runtime.test.tsx` 3 项通过。
- **CRT 主题切换（`app/terminal/crt.ts`、`app/ui/StatusBar.tsx`、`app/locales/app.yml`、`app/.visual/{ThemeEntry,AmberApp,IceApp}.tsx`）**：
  - 按 `scanline-uiux/src/tokens.json` 精确引入 amber（背景 `#0F0D08`）与 ice（背景 `#080D11`）的 ANSI 0–15；`setTheme` 为全量替换（实测部分 `cssVars` 会丢其他 token），故从 `theme.json` 导入完整主题并合并覆盖 `light`/`dark` 的 `term` 与 `ansi-0..15`；`phosphor` 调 `setTheme(null)` 恢复默认；`tsconfig.json` 加 `resolveJsonModule: true`。
  - 仅重映射终端面与 16 色 palette，不改变 chrome tokens，也不重映射 256/24-bit 直通色。`applyCrtTheme` 放在 runtime 异步回调/事件中，避免 NSH debug「signal was written in an effect」警告。
  - StatusBar 主题标签 i18n（`Phosphor CRT` / `Amber CRT` / `Ice CRT`，en/zh-CN）；`Settings.test.tsx` 验证切换三个主题与标签，并通过 `viewStyle("id:terminal-surface")` 与 `spanStyle` 校验终端背景及 ANSI 1/2 实际颜色在 phosphor/amber/ice/恢复 phosphor 下切换（`crtPalette` 为测试数据源）；GTK probe 像素确认 palette 切换（amber `#C9503C/#C9A227/#8A7BB8`、ice `#E06C75/#5FD3A8/#5B8DEF`）；`Capture.test.tsx` 增加 `current-amber.png`、`current-ice.png`（1240×710 light en-US），重采全部六张并解码确认背景像素。
- **回滚缓冲验证（`app/terminal/ScrollbackHarness.tsx`、`ScrollbackFixture*.tsx`、`Scrollback.test.tsx`）**：
  - 默认 1000 行上限（写入 1200 行保留 1000+screen 范围，first/last 连续）、配置 `scrollback=40` 截断到 40+screen、`scrollback=0` 仅保留屏幕；因容量是挂载参数，三个入口分别挂载验证，避免误测「动态 prop 生效」。
  - 真实 App（`App.tsx`）验证：底部跟随新输出；`app.wheel` 向上滚到顶部后后台 `LATE_OUTPUT` 不改变视口，等待 1.2s 仍停驻顶部；滚回底部显示期间输出；输入命令后恢复跟随。
- **输入延迟基线（`app/ext/scanline-native/src/pty.rs`、`app/terminal/LatencyFixture.tsx`、`Latency.test.tsx`）**：
  - 新增 `#[ignore]` release 基准（`cd app/ext/scanline-native && cargo test --release latency_benchmark -- --ignored --nocapture`，`/bin/sh`，每项 200 样本）：`keystroke_echo` min 0.036 / p50 0.043 / p95 0.052 / p99 0.072 / max 0.143 / mean 0.044 ms；`shell_builtin_roundtrip` min 0.057 / p50 0.064 / p95 0.076 / p99 0.110 / max 0.195 / mean 0.067 ms（Linux 无头开发机，release；code 复审后重跑，超时等待生效）。
  - TSX 管线（QuickJS debug + `Pty` + 流式 `TextDecoder` + `Terminal.write`，`LatencyFixture.tsx` 内 Date.now 聚合平均）：多次运行 echo 0.300–0.851ms、command 0.650–1.890ms；`Latency.test.tsx` 断言宽松回归门禁 echo < 5ms、command < 10ms（可捕获旧 5ms 轮询回归）。
  - 局限：未测显示帧绘制（60Hz 一帧上限 ≈16.7ms 仅作参考）与 Windows ConPTY/DirectWrite 真机数据（发布前实测）；headless 测试 API `keyboard.press` 自带约 100ms 调度开销，不能作为端到端延迟数字（已记录于 README）。
- **文档与截图**：`app/README.md`（结构/配置/复制粘贴/回滚/延迟命令与基线/测试数）、`app/DESIGN.md`（三主题/配置/复制粘贴 motion inventory 与验证）、`docs/screenshots/README.md`（amber/ice 与六张说明，刷新日期 2026-12-28）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md` 同步；截图：`current-{light,dark,compact,zh-CN,amber,ice}.png`。
- **安全复审（security-reviewer，2026-12-28）**：未发现 High/Critical；3 Medium + 3 Low 已修复/评估：
  - M1（括号粘贴跟踪与真实 VT 解析分歧）：`PasteModeTracker` 改为流式解析状态，支持多参数 DECSET；code 复审进一步对齐 NSH 内置 vte 状态机（OSC/DCS 由 ESC 或 CAN/SUB 结束、CSI 数值参数/前导零/上限）；`encodePaste` 丢弃除 Tab/CR/LF 外的 C0/C1 控制字符；残余：仍为独立于 NSH 模拟器的旁路跟踪，彻底消除需上游暴露 `TerminalModes` 或宿主统一 paste 入口。
  - M2（capability 过宽）：删除未使用的 `fs.write`，仅保留 `fs.read: ["${dataDir}"]` 与 `clipboard: true`；同 VM 扩展接入前按 ADR 0002 做宿主业务授权/审计（残余）。
  - M3（配置无大小/行数/错误上限）：读前 `lstat` 拒绝符号链接/非常规文件并限制 64 KiB；解析限制 2000 行/4096 字符行/50 条错误；错误消息值截断到 64 字符并清理控制/bidi/零宽字符；读错误消息清理控制字符并限长 512。
  - L1（配置错误消息控制字符）、L2（OSC 标题 C0/C1/bidi/零宽与按码点截断）已修复；L3（选中即复制的敏感内容风险、剪贴板超大文本无上限）作为 Xshell 风格设计接受并记录残余。
- **代码复审（code-reviewer，2026-12-28）**：复审 2026-12-28 新增 TSX/配置/基准改动，10 项发现全部处理：
  1. `PasteModeTracker` 按 NSH 内置 vte 状态机重写（CSI 数值参数/前导零/多参数/private marker/intermediates/长度与数量上限、OSC/DCS/SOS/PM/APC 字符串由 ESC 或 CAN/SUB 结束、RIS 复位），修正原先错误的 OSC/DCS 测试并补 CAN/SUB 与 vte 字符串/数值参数用例（`Paste.test.tsx` 9 项）。
  2. 配置未知转义清洗为 `unknown escape` 安全文本，`pushError` 统一清洗所有错误消息；补测试。
  3. `ConfigWatcher` 读错误恢复后即便文本未变也重新解析并触发 `onChange`/`onErrors` 以清除旧错误；补 Watcher/Runtime 恢复测试。
  4. release `latency_benchmark` 增加 `wait_output_timeout` 与 echo 每样本 2s deadline，超时/关闭/错误均失败而非挂起；Windows 上跳过 POSIX shell 基准。
  5. 配置行数统计忽略末尾换行产生的空行，补 2000/2001 边界测试。
  6. `startSettings` 以引用计数共享单 watcher（多 `TerminalScreen` 挂载互不顶替、最后卸载才停），`startSettingsWith` 替换/停用清理 `activeWatcher` 且 `stop` 幂等；`path === null` 不遗留 watcher。
  7. CRT 测试改为校验终端 Surface 背景与 ANSI 实际颜色（`viewStyle("id:terminal-surface")` + `spanStyle`，覆盖 phosphor/amber/ice/恢复；`crtPalette` 为数据源；`Surface` 增加 `testID` 透传）。
  8. `Clipboard.test.tsx` 增加禁用括号模式后右键粘贴换行立即执行用例（`bind 'set enable-bracketed-paste off'`），括号模式多行等待 Enter 仍覆盖。
  9. OSC 标题清理改为按码点循环并在收集 256 个保留码点后立即停止，避免全量物化；`isUnsafeTitleChar` 保持原规则。
  10. `Runtime.test.tsx` 改为手动 `schedule` 确定性驱动；移除 `SettingsFixture`/`ScrollbackHarness` 未用按钮；`Latency.test.tsx` 宽松阈值（5/10ms）保持不变（实测 0.30/0.65ms，低风险残余）。
- **最终验证（Linux 无头，`app/`）**：
  - `nsh check`：`scanline-native` 构建通过，TypeScript 0 错误。
  - `nsh build`：`App.tsx` 70.8 KB js / 130.0 KB bytecode / 1 asset，无 warning。
  - `nsh test`：**45 项（44 通过 + 1 跳过 release 基准；7 Rust 通过 + 37 TS）**通过——Rust：7 项通过 + `latency_benchmark` 跳过；TS：`App` 5、`Settings/Config` 8、`Settings/Watcher` 5、`Settings/Runtime` 3、`Terminal/Clipboard` 2、`Terminal/Latency` 1、`Terminal/Paste` 9、`Terminal/Scrollback` 2、`Terminal/Settings` 1、`Ui/Controls` 1。
  - release 基准重跑（`/bin/sh`，200 样本）：`keystroke_echo` p50 0.043ms / p99 0.072ms；`shell_builtin_roundtrip` p50 0.064ms / p99 0.110ms。
  - GTK 截图采集：`xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 1/1 通过，六张 PNG 覆盖并查看（amber/ice 背景像素分别为 `#0F0D08`/`#080D11`）；code 复审仅加 `testID` 与内部修复，无可见 UI 变化，截图沿用。
- **残余 / 后续**：app id 仍占位 `com.example.scanline`（待用户）；`scrollback` 配置变更下次挂载生效（上游 emulator 创建参数）；输入延迟未含显示帧绘制与 Windows 真机；security 与 code reviewer 已完成本轮复审（code 10 项已修复），perf/design 复跑中；`Latency.test` 维持 5/10ms 门禁（实测余量约 10x/15x，极端高负载可能需复跑）；括号粘贴旁路跟踪与 capability 共享 Access 为已知残余；原生 `Pty` 授权/审计边界、Windows Job Object、signal 退出码、字节精确 `write_bytes` 仍待后续；打包按裁决发布前处理。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`；本轮已合并 `main` 并 push（`e64ab0d`）；perf / design reviewer 复跑中。
- **工作方式调整（用户反馈 2026-12-28）**：用户认为应「不间断开发里程碑，现在总是打断的感觉」；在 `AGENTS.md` 启动纪律新增「里程碑内连续推进」——已认领任务连续完成实现/验证/reviewer/文档/汇报，仅在不可逆动作需确认、需求裁决或里程碑出口时停下（提交/推送仍需用户指令）；后续进入 M2 Alpha B。

## 2026-12-27 — 🛡️ M1 reviewer 结论修复、PTY 第二轮硬化与清洁截图

- **触发**：用户指示 reviewer 的 EOF 是临时问题可继续跑；网络恢复后 code / security / perf reviewer 均产出结论，按其结论完成一轮硬化并重跑门禁与截图。
- **Reviewer 结论摘要**：design 已完成（无阻塞）；security 无 High/Critical，3 Medium（`Pty` 原生 API 越过 NSH capability 边界、`CommandBuilder` 继承完整宿主环境、close lost wakeup + Unix 只 SIGHUP）与 4 Low（`nsh.json` capabilities/占位 id、`process.env.SHELL` 不可见、截图泄漏本机用户名/主机名、OSC 标题无界/size 截断）；perf 3 个重点（同步 `Pty::write` 阻塞引擎线程、8 KiB 输出分片过多 JS 往返、close lost wakeup）与复制/峰值内存/notify_all 等建议；code 18 项（close 语义、异步失败未停 PTY、spawn 失败阻塞、读错误折叠 EOF、TextDecoder 剥离 BOM、cleanup 注册位置、Button/IconButton/Surface props 快照、zh-CN 测试缺 `localeSettings`、测试缺口、README 列 web 目标等）。
- **PTY 硬化（`app/ext/scanline-native/src/pty.rs`、`Cargo.toml`）**：
  - `closed` 改为锁内置位 + `notify_all`，修复 close lost wakeup；读错误与 EOF 分开（`Result<Vec<u8>, String>`，TSX Promise reject）；`MAX_BUFFER` 精确分段不越界；`next_output` 每次最多返回 64 KiB；`wait_exit` 在 close 后返回 `None`。
  - 环境安全：`spawn` 先 `env_clear()`，只注入 `ENV_ALLOWLIST`（PATH/HOME/USER/SHELL/LANG/TZ/TERM/XDG_*/Windows 必需变量等）+ 调用方白名单 env；`SSH_AUTH_SOCK`、token/API key 不再继承；`cols/rows` 经 `checked_size` 校验 `u16` 且非 0，`spawn`/`resize` 共用。
  - 输入/生命周期：writer 独立线程 + `sync_channel(64)`，`write` 非阻塞 `try_send`（队列满/关闭返回明确错误）；spawn 后置清理走非阻塞 `abort_spawn`；Unix 上 `close` 先 `killer.kill()`，200ms 宽限后对子进程组 `SIGKILL`（`libc` 加入 unix target 依赖）；`Drop` 幂等 close；信号退出仍由 portable-pty 报 1（残余）。
  - 新增 `libc`（unix）依赖；Rust 单测 5 → **7**（新增 env 白名单、size 校验；补 close 唤醒、close 后 push 丢弃、背压 64 KiB 分块断言）。
- **终端壳层与 UI（`app/terminal/TerminalScreen.tsx`、`app/ui/*`）**：
  - `cleanup` 提到组件体顶层（不再注册在 ref 回调的 owner）；`fail()` 置 stopped、关 PTY、阻止 exit 覆盖失败状态；`send` 加 stopped guard；`resize` clamp `1..=65535` 且非有限值回退；OSC 标题剥控制字符并截断 256；`TextDecoder("utf-8", { ignoreBOM: true })` 保留 BOM；默认 shell 改为平台固定值（Windows powershell.exe、macOS zsh -l、Linux bash -l），不再猜宿主 env。
  - GTK 截图暴露真实问题：`ref` 回调里 `ref.focus()` 在终端挂载/布局前执行未生效，且 `app.type("label:Terminal", …)` 在 GTK 上按到中间提示行被判 covered；改为首次 `onLayout` 后 `terminal.focus()`，Capture 改用 `app.keyboard.press` 逐键发送（含 uppercase/Shift 映射）。
  - `Button`/`IconButton`/`Surface` 的 props 改为 `computed`，保持响应式；`App.test.tsx` zh-CN 测试补 `localeSettings: { languages: ["zh-CN"] }`；`nsh.json` 增加最小 `capabilities: { "windows": true }`。
- **截图与文档**：
  - `app/.visual/Capture.test.tsx` 在终端内输入清洁命令（`PS1='scanline$ ';PROMPT_COMMAND=;printf '\033]0;Scanline\007';clear`）并等待 `scanline$`，重采 `docs/screenshots/current-{light,dark,compact,zh-CN}.png`（1236×706 / 556×596），确认无构建机用户名/主机名；`docs/screenshots/README.md` 说明清洁流程。
  - `app/README.md` 更新测试数、移除 web/package web 目标（原生 PTY crate 仅桌面）、补 env 白名单/输入队列/分块/进程组/BOM/title/size/signal exit 等 PTY 边界与安全残余；`AGENTS.md` 刷新命令补 `. "$HOME/.cargo/env"`；`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md` 同步。
- **最终验证（Linux 无头，`app/`）**：
  - `nsh check`：`scanline-native` 构建通过（1.4s + 1.3s），TypeScript 0 错误。
  - `nsh build`：`App.tsx` 41.8 KB js / 76.6 KB bytecode / 1 asset / 28ms，无 warning。
  - `nsh test`：**13/13 通过（7.8s）**——Rust 7 项 + `App.test.tsx` 5 项 + `Controls.test.tsx` 1 项。
  - GTK 截图采集：`xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 1/1 通过（1m 4s），4 张 PNG 覆盖写入并逐张查看：prompt 为 `scanline$`、标题栏副标题为 `Scanline`、compact 隐藏副标题/PID/主题标签、zh-CN 显示「运行中」。
- **残余 / 后续**：原生 `Pty` 仍对同 VM TSX 直接开放（第三方/agent 接入前需宿主授权与审计边界）；Windows 仍仅终止直接子进程（Job Object 待发布前）；信号退出显示 exit code 1；不测吞吐/延迟基准与部分边界（compact PTY resize、spawn 失败、BOM、Windows shell 命令、RTL）待补；web/TUI target 不支持原生 PTY crate。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`；所有改动未提交（等待用户验收）。

## 2026-12-27 — 🌐 M1 多语言、响应式与 docs 当前版本截图

- **用户要求（2026-12-27）**：支持多语言与响应式；在 `docs/` 中维护与最新版本一致的当前截图；reviewer 的 EOF 是临时问题可继续跑；字节精确 PTY 自行查文档；认可 P0 余项顺序。
- **多语言（i18n）**：
  - 新增 `app/locales/app.yml`（rust-i18n `_version: 2`，`en` + `zh-CN`），key 按用途命名：`titlebar.label`、`terminal.label`、`status.{starting,running,exited,failed}`、`status.exitCode`、`status.pid`、`theme.phosphorCrt`。`nsh check` 自动生成 `.nsh/types/nsh/translations.d.ts` 并校验 key/参数/缺失 locale。
  - `TitleBar` accessible name、`StatusBar` 状态标签/PID/退出码、`Terminal` accessible label 全部改走 `nsh/i18n` 的 `t()`（JSX 绑定内调用，响应 `setLocale`/系统首选语言 `localeSettings().languages`）。`StatusBar` 的 `detail` 拆为 `exitCode: number | null` 与 `error: string`，退出码文案可随语言切换（`退出码 %{code}` / `exit code %{code}`）；`TerminalScreen` 用 `fail()` 统一错误路径。
  - 新增测试 `shows the interface in the system language`：`open("./App.tsx", { locale: "zh-CN" })` 断言 `运行中`、`label:终端` 输入、`已退出` + `退出码 3`，且不出现英文 `Exited`/`exit code 3`。
- **响应式**：
  - 以 NSH `horizontalSizeClass()` 为断点（compact < 600pt / regular ≥ 600pt）：`TitleBar` 在 compact 隐藏副标题；`StatusBar` 在 compact 隐藏 PID 与主题标签，保留状态、详情与 `cols × rows`；副标题/错误详情用 `truncate`（`line-clamp` 1 + ellipsis）+ inline `minWidth: 0` 单行省略；`flex-row` 随 RTL locale 镜像。
  - `App.test.tsx` 的桌面用例改用 `open("./App.tsx", { width: 1240, height: 710 })`（headless 默认视口为 390×844），新增 `drops secondary status details in a compact window`：默认显示 `Phosphor CRT`/`PID`，`setViewport(560, 600)` 后两者消失且保留 `Running` 与尺寸，回到 900×600 后恢复。
  - `app/DESIGN.md` 增加 Targets 的响应式/语言规则、组件表、motion inventory 行（compact 切换即时、语言切换即时、长文本省略）、收尾验证与已知项更新；`app/README.md` 增加结构、截图刷新命令、多语言与响应式说明。
- **docs 当前截图**：
  - 新增 `app/.visual/Capture.test.tsx`（隐藏目录，默认 `nsh test` 不发现；真实平台 GTK 目标运行；对每个场景 `open("../App.tsx", { width, height, colorScheme, locale, localeSettings: { languages: [locale] } })`，等待运行后 `app.screenshot("../docs/screenshots/…")`）。`nsh test .visual/Capture.test.tsx --target linux --headless` 首次实测暴露：GTK 目标上仅 `locale` 不改变首选语言，需同时传 `localeSettings.languages`，已修复。
  - 生成并核对 `docs/screenshots/current-light.png`、`current-dark.png`（1236×706）、`current-compact.png`（556×596）、`current-zh-CN.png`（1236×706）；像素确认 light chrome `(247,247,250)`/term `(12,12,14)`、dark chrome `(35,35,39)`/term `(10,10,12)`；compact 图无副标题/PID/主题标签；zh-CN 图状态条为「运行中」。新增 `docs/screenshots/README.md` 记录文件、环境与刷新方式。
  - `AGENTS.md` 增加「多语言与响应式」大局记忆、`docs/screenshots/` 目录索引与「当前截图同步」约定；`docs/feature-roadmap.md` 增加跨切面要求；`docs/STATUS.md` 嵌入当前截图并更新状态/风险；`docs/gtd/next-actions.md` 勾选多语言/响应式与截图维护。
- **文档查证**：
  - 字节精确 PTY：`nsh.dev/elements/terminal` 将 `write_bytes(&[u8])` 标注为 *(Rust)*；longbridge/nsh issue #3140 明确只在 Rust 侧提供、不改变 JS/TS `TerminalRef`（当前类型仅有 `write(string)`）。结论写入 `app/README.md`、`docs/STATUS.md` 与 GTD：TSX 保留流式 `TextDecoder`（跨 chunk UTF-8 正确，仅非法 UTF-8 变 U+FFFD）；字节精确需 Rust 侧接线或上游 API。
  - app id：`nsh.dev/docs/packaging` / `project-structure` 说明 `id` 是本地 bundle identifier / Android package name（反向域名格式），用于 `package`/`publish`、`Storage` 与数据目录（`%APPDATA%\<id>` 等）；`com.example.` 只在打包发布时告警，不代表联网/域名/局域网访问需求。当前占位未改，待用户定案。
- **验证（Linux 无头，`app/`）**：
  - `nsh check`：`scanline-native` 构建通过（~0.6s），TypeScript 0 错误。
  - `nsh build`：`App.tsx` 41.3 KB js / 74.6 KB bytecode / 1 asset / 27ms，无 warning（`truncate` 类可用；`numberOfLines` 不是 `Text` prop，改由 `truncate`/`line-clamp` 类设置）。
  - `nsh test`：**11/11 通过（3.8s）**——Rust 5 项 + `App.test.tsx` 5 项（原 3 项改桌面视口 + zh-CN + compact）+ `Controls.test.tsx` 1 项；隐藏目录 `.visual/Capture.test.tsx` 不被默认发现。
  - GTK 截图采集：`xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 1/1 通过（18.5s），4 张 PNG 覆盖写入 `docs/screenshots/`。
- **reviewer**：design-reviewer 此前已完成；code/security/perf 本轮重试均因网络故障未产出（code `connection reset by peer`；security/perf `unexpected EOF`），待网络恢复后在最终代码上复跑。
- **磁盘**：根分区 59G 余约 11G（82%）；`~/.cargo/targets/shared-deps` 约 13G。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`；未提交（等待用户验收）。

## 2026-12-27 — 🖥️ M1 终端壳层第一片：主题/UI 层、硬化 PTY 与真实 shell

- **范围**：按用户「一步步完成」授权，在 `app/`（mixed app）实现 M1 终端壳层第一片；不提交，待用户醒来讨论问题与验收。
- **主题与设计基线**：`app/theme.json` 写入全量 Scanline tokens（语义色、`on-accent`/`on-success`、ANSI 0–15、终端字体/行高/scrollback、字号、动效、尺寸）；`text-large-title--line-height` 由 36 改为 42（`30 × 1.4 = line-height-ui`）。`app/DESIGN.md` 写明目标、tokens 映射、`ui` 组件层、M1 动效清单、完成清单与已知设计权威偏差。
- **UI 层（`app/ui/`）**：`Icon`（SVG + 语义 tone）、`Button`（`primary`/`secondary`/`ghost`/`outline`/`danger`，`sm`/`md`，`busy` 同时置 `disabled`）、`IconButton`（`ghost`/`secondary`，`sm`/`md`/`lg`）、`Surface`、`TitleBar`（自绘 caption bar，`role="group"` + accessible name，临时 OSC 标题副标题）、`StatusBar`（polite live region 仅包 dot+label+detail）；`ControlsFixture.tsx` + `Controls.test.tsx`；`assets/icons/terminal.svg` 按 `scanline-uiux/assets/components.js` `ICONS.terminal` 重绘。
- **终端壳层**：`App.tsx` 用 hidden titleBar + `stage-w`/`stage-h` tokens；`terminal/TerminalScreen.tsx` 按平台选默认 shell（Windows COMSPEC/powershell，macOS/Linux `$SHELL || /bin/zsh|bash -l`），`<Terminal>` 接 `onData`/`onResize`/`onTitleChange`、`cursorBlink`、`cursorClass="bg-brand"`、`px-3 py-2` 终端内边距、ANSI palette、`scrollback-default`；异步 `pumpOutput`/`watchExit` 循环 + `cleanup` 关闭，流式 `TextDecoder` 末尾 flush；状态条显示状态/PID/`cols × rows`/`Phosphor CRT` 与退出码。
- **PTY 硬化（`app/ext/scanline-native/src/pty.rs`）**：4 MiB 有界输出缓冲 + Condvar 背压（缓冲满时读线程暂停读取，不无界增长）；`next_output`/`wait_exit` 为异步事件等待（`blocking` 移出 engine 线程），TSX 循环 await，淘汰 5ms 轮询；独立 reaper 线程收退出码；`close`/`Drop` 置 closed、kill child、唤醒所有等待者；spawn 后置错误（reader/writer）kill+wait 清理；新增 5 个 Rust 单测（缓冲先于 EOF 返回、背压在 drain 后恢复、close 唤醒 output/exit waiter、close 后 push 丢弃、退出码送达）。
- **设计审查与修复（design-reviewer 已完成，无阻塞项）**：品牌色终端光标；终端内边距 `px-3 py-2`；标题栏图标换为设计注册表 glyph 且用 `brand` 底 + `on-success` 墨色（tokens 无 `c-on-brand`）；icon 固定 14px 以避开 `<14px` 1.6 stroke 规则；主/危按钮 hover/active 用 opacity 90/80 替代语义错误的 `primary-pressed`；secondary 按下用 `fill-search`；focus ring `ring-2 ring-primary ring-offset-2 ring-offset-base`，transition 收窄为 `[background-color,border-color,opacity,transform]` 使 ring 即时出现；busy 时置 `disabled`；状态条用 `×` 与 `Phosphor CRT`，所有次级文字改 `ink-2`，live region 不再包 PID/尺寸/主题；`text-large-title` 行高修正；`TitleBar` 用 `role="group"` + accessible name。
- **验证（Linux 无头，`app/`）**：
  - `nsh check`：`scanline-native` 构建通过（564ms），TypeScript 0 错误。
  - `nsh build`：`App.tsx` 17.3 KB js / 34.7 KB bytecode / 1 asset / 17ms，无 warning（未知类 0）。
  - `nsh test`：**9/9 通过（3.3s）**——Rust 5 个 PTY 单测；`App.test.tsx` 3 项（真实 shell `echo HELLO_$((20+2))` + `stty size` 往返、`setViewport(900,600)` 后 PTY 尺寸同步、`exit 3` 状态条显示 Exited/exit code 3）；`Controls.test.tsx` 1 项（键盘/按压回报 label）。
  - GTK 截图验证：临时 `VisualVerify.test.tsx` 在 `xvfb-run -a nsh test … --target linux --headless` 下 2/2 通过（首次 dev host 构建 22m23s，缓存后约 30s），随后删除临时测试。产物 `/tmp/scanline-m1-light.png`、`dark.png`（1236×706）与 `/tmp/scanline-m1-controls-{light,hover,dark,focus,focus-icon}.png`。
  - 像素核对：light chrome `(247,247,250)` / term `(12,12,14)`，dark chrome `(35,35,39)` / term `(10,10,12)`；标题图标 light `(23,162,74)=#17A24A`、dark `(90,247,142)=#5AF78E`；dark 光标块 `(90,247,142)`（light 截图捕获时处于闪烁隐藏相位）；终端首个字符 x=16（4 + 12px padding）；hover 主按钮 90% opacity；focus 环与 focus-icon 环可见且 Enter 触发按压；状态栏右侧留白约 10px。
  - TUI cells 快照：`/tmp/scanline-m1-tui-{light,dark}.json`（113×35 cells）；TUI target 不支持 `label:Terminal`/`setViewport`，仅作初始画面留档，精确颜色不可据此判定。
- **已知偏差 / 未决（待用户裁决，详见 `app/DESIGN.md`）**：`light.term #0C0C0E` vs `light.ansi-0 #0A0A0C`；`on-accent #FFFFFF` 在 light `primary`/`danger` 上低于 4.5:1；`--text-*--line-height` tokens 声明未消费；M1 文案为英文而原型为中文；app id 仍为占位 `com.example.scanline`；`TerminalRef.write(string)` 无 `write_bytes`（双向非 UTF-8 变 U+FFFD）；事件驱动后未重新测量吞吐/延迟。
- **reviewer**：design-reviewer 完成并已应用主要结论；security-reviewer 与 perf-reviewer 重试均因 API `unexpected EOF` 失败，code-reviewer 重试运行 9 分钟无结论被停止（均未产出审查结论，待网络稳定后重跑；提交前建议补跑 code/security/perf 审查）。
- **文档同步**：`docs/STATUS.md`、`docs/gtd/next-actions.md`（PTY 硬化前半勾选、M1 P0 第一片勾选与余项）、`docs/handoff/current.md`、`app/README.md`（已重写为实际结构/命令/PTY 边界）、`app/DESIGN.md`。
- **磁盘**：根分区 59G 余约 11G（82%）；`~/.cargo/targets/shared-deps` 约 13G。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-27 — 🚀 ADR 0002 接受与 M1 mixed 骨架初始化

- **用户确认**：按 ADR 0002 提议稿作为开发基线；M1 骨架放在 `app/` 子目录，使用 mixed 模板。`docs/decisions/0002-plugin-host-contract.md` 状态改为「已接受」，`docs/decisions/README.md` 索引同步。
- **初始化**：`nsh init app --template mixed --name Scanline`，生成 `app/nsh.json`（`id: com.example.scanline`，依赖 `scanline-native` path）、`app/App.tsx`、`app/App.test.tsx`、`app/tsconfig.json`、`app/.gitignore`、`app/README.md`、`app/ext/scanline-native/{Cargo.toml,src/lib.rs}`；`.nsh/` 与 `target/` 由 `app/.gitignore` 排除。当前代码仍是模板占位（Counter/Badge + 默认 id），尚未接入 Scanline 设计/终端功能。
- **验证（Linux 无头，`app/`）**：
  - `. "$HOME/.cargo/env" && nsh check`：`scanline-native` Rust crate 构建通过（首次 2m21s），TypeScript 0 错误。
  - `nsh test`：headless runner 构建通过（14.8s），`App.test.tsx › counts presses` 1/1 通过（27.8s）。
  - `nsh build`：`App.tsx` bundle 成功（1.4 KB js / 3.2 KB bytecode，18ms；crate 增量构建 835ms）。
  - 磁盘：根分区 59G 剩余约 15G（`shared-deps` 缓存继续复用，注意余量）。
- **文档同步**：`AGENTS.md` 头部阶段、`docs/STATUS.md`（阶段/目标/焦点/模板占位状态）、`docs/gtd/next-actions.md`（M1 骨架勾选，新增 M1 P0 起步条目）、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-27 — 📜 起草插件宿主契约与信任层 ADR 0002（提议）

- 新增 [`docs/decisions/0002-plugin-host-contract.md`](decisions/0002-plugin-host-contract.md)（状态：提议，待用户确认），基于 `/tmp/nsh-host-ext-spike` 实测定义宿主层契约：
  - `Extensions.activate(api)` 单一共享 `api`、无插件 id：宿主自建 registry（commands / UI slot / events / settings / themes / service provider），所有注册返回 disposer，按 owner ledger 对账；owner 自报仅作归属/诊断，不是安全边界。
  - capability 声明只在安装/加载期做 ceiling；运行时共享宿主 `Access`。敏感操作必须走宿主 API 的 Scanline 业务授权检查 + 审计；宿主 `nsh.json` 使用 `${dataDir}` / 应用内相对路径并最小化声明。
  - 生命周期：升级/卸载/禁用/重载走 disposer 逆序回滚；失败隔离不阻塞启动；安全模式；串行化 install/uninstall/reload；registry 资源上限可配置并测试（同 VM 下为运维边界，不是安全隔离）。
  - 持久化与启动：embedded launcher 必须先调 `nsh_engine::updates::extensions_to_run`（或 `updates::launch`）；`updates_dir(support_dir, app_id)` 与 `EngineConfig` 的 `support_dir`/`data_dir` 对齐；host bundle 需有效 `updater_config`。
  - 组合内核：Cordis 语义 + 宿主 API 薄适配，注册绑定到 `ctx.effect` 的可逆生命周期；事件分域，热路径不经过插件边界。
- 同步更新 `docs/decisions/README.md` 索引与 `docs/gtd/next-actions.md` 的 `@dev-prep`（ADR 起草已勾选，待确认后起 M1 骨架）。
- 未改动：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-27 — ⏳ Windows 真机实测延后到发布前再议

- **用户裁决（2026-12-27）**：真机实测可以在发布的时候再做，到时候再商量细节，因为没必要提前验证可行性；Windows 真机实测不再作为 M0 或当前开发的阻塞项。
- 文档调整（保持单一事实源）：
  - 新增 `docs/gtd/waiting.md`「发布前 Windows 真机实测」，集中收纳 `nsh run --target windows`、ConPTY、DirectWrite/连字/配色实机呈现、Win32 交互、性能与目标宿主行为等待办；从 `docs/gtd/next-actions.md` 移除这些 Windows 必验条目，新增 `@dev-prep`（当前开发准备）分组。
  - `AGENTS.md` 平台策略与开发/验收分离、`docs/feature-roadmap.md` M0 与决策记录 3/9、`docs/STATUS.md` 阶段/风险/焦点、`docs/gtd/projects/m0-tech-validation.md`、`docs/handoff/current.md` 同步为「Linux 无头验证已完成；Windows 真机实测延后到发布前再议；当前进入开发准备」。
  - 更新 `docs/gtd/next-actions.md`：M0 的 Linux 已验证项勾选完成，ConPTY Windows 集成/Windows 宿主行为等移入 waiting；Linux 余下工程项（PTY 桥接硬化、插件 registry 限制/正式路径）转入 `@dev-prep`。
- 未改动：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-27 — 🧭 M0 范围调整：取消 Android/Windows 出包可行性验证

- **用户裁决（2026-12-27）**：Android/Windows 出包可行性已由市场证明，不再作为 M0 验证项。
- 同步删除 `docs/feature-roadmap.md` M0 的「Android 样例 APK 可行性与 Terminal 元素连 SSH」条目与 Windows 结论中的「打包」、`docs/gtd/next-actions.md` 的 Android APK 可行性条目、`docs/STATUS.md` 的 Android 出包风险；`AGENTS.md`「开发反馈与验收分离」、`docs/gtd/projects/m0-tech-validation.md` 与 `docs/handoff/current.md` 改为仅保留 ConPTY / DirectWrite / 性能 / 目标宿主行为验收，注明出包可行性不单列验证。

## 2026-12-27 — 🧩 nshpkg 宿主路径验证：激活 / UI slot / 命令注册 / 升级回滚 / 持久化

- **尖刺结构（`/tmp/nsh-host-ext-spike`）**：
  - TSX 宿主 `com.example.scanlinehost`：`nsh.json` 声明 `extensions: { api: "1.0", roots: [root.pub] }` 与 capabilities（`fs.read` 包目录、`network.hosts` `api.example.com`）；`App.tsx` 启动调用 `Extensions.activate(api)`，宿主自建 registry（`commands.register(owner, { id, title, run })`、`ui.slot(owner, slot, id, text)`，均返回 disposer；另有 `record`/`report` 事件），按钮用 `fs/promises.readFile` 读取包字节后 `Extensions.install(bytes)` / `Extensions.uninstall(id)`，UI 用 signal 展示 slots/commands/extensions/events/reports/last-result。
  - 扩展工程 `extensions/{tools-v1,tools-v2,tools-bad,clock-v1,cap-v1,cap-bad}` 用 `nsh publish --extension --host com.example.scanlinehost --api 1.0` 与 release 密钥/证书签成 `packages/*.nshpkg`。宿主 `.nsh/out/bundle.js` 由 `nsh build` 生成。
  - Rust 测试 `/tmp/nsh-host-ext-spike/host-test/tests/host_ext.rs`：`Bundle::read` 宿主 bundle，注入 `updater_config` JSON、`support_dir`、`ui_sets = [nsh_base::registry()]`，启动前调用 `nsh_engine::updates::extensions_to_run(&mut bundle, None, Some(support_dir), &host_profile(&ui_sets))`，再 `nsh_testing::Headless::start`。首次编译 5m56s，`cargo test --test host_ext` **2/2 通过（1.12s）**。
- **生命周期 / 回滚 / 多插件隔离（测试 1）**：
  - 启动 `Extensions.activate` 返回 `[]`；安装 tools v1 → `{ok:true}`，slot `statusbar.left=Tools v1`、命令 `scanline.greet`、`Extensions.list()` 为 `tools@1:trial`，执行命令返回 `hello from v1`。
  - 升级 tools v2 → 旧 disposer 先运行再激活 v2（事件 `tools-v1:down` → `tools-v2:up`），slot 切换到 `Tools v2`，命令返回 `hello from v2`，状态 `tools@2:trial`。
  - 升级 tools bad（build 3 `throw new Error("v3-boom")`）→ 失败：`Extensions.install` resolve `{ok:false,error:Error: v3-boom}`（同时引擎上报扩展错误，Headless `press` 将其作为 `the app threw: Error: v3-boom` 抛出）；回滚先调用 v2 disposer、v3 激活失败后重新激活 v2（事件 `tools-v2:down` → `tools-v3:up` → `tools-v2:up`），slot/命令保持 v2，命令仍返回 `hello from v2`，列表恢复 `tools@2:trial`。
  - 安装 clock v1 → 与 tools 共存（slot `statusbar.left=Tools v2,statusbar.right=Clock`，命令 `scanline.greet,scanline.time`，`scanline.time` 返回 `CLOCK-1`）；卸载 tools → 只移除 tools 的 slot/命令/扩展（事件 `tools-v2:down`），clock 保留且 `scanline.time` 仍返回 `CLOCK-1`，`scanline.greet` 变 `missing:scanline.greet`。
- **capability 行为与边界（测试 1）**：
  - cap-v1 仅声明 `network.hosts=["api.example.com"]`：`fetch("https://evil.example.com/")` 被拒 `ERR_ACCESS_DENIED`；`fetch("https://api.example.com/")` 通过 capability 门后因 headless 无网络栈失败（`Network request failed: this host has no network stack`，非 `ERR_ACCESS_DENIED`）；`readFile` 读取宿主授权目录 `/tmp/nsh-host-ext-spike/packages/...` 成功（`fs:unexpected-ok`）。证实官方 Extension 运行时**共享宿主 `Access`**，扩展自己声明的 capability 不做运行时收窄。
  - cap-bad 声明 `network.hosts=["evil.example.com"]` 超出宿主声明：`Extensions.install` 直接 reject（`it declares network.hosts beyond what the app may reach`），未进入 `Extensions.list()`。即 capability 仅在安装/加载时做 ceiling 校验。
- **重启持久化与启动加载（测试 2）**：
  - 安装 tools v1 后正常退出，`support_dir/<app_id>/updates/extensions/tools/current.nshpkg` 保留；同一 `support_dir` 重启并调用 `extensions_to_run` 后，启动 `Extensions.activate(api)` 返回 `[{"id":"com.example.scanlinehost.tools","ok":true}]`，`Extensions.list()` 为 `tools@1:running`，slot/命令恢复，`scanline.greet` 返回 `hello from v1`。
  - 对照：不调用 `extensions_to_run`、仅 `Engine::start` 时不会加载磁盘扩展（`activated:[]`、无 slot/命令）。嵌入宿主 launcher 必须先调用 `updates::extensions_to_run`（或走 `updates::launch` 路径）。
- **对 Scanline 宿主 API 的结论**：
  - `Extensions.activate(api)` 把同一个 `api` 对象传给所有扩展，不携带插件 id；UI slot 与命令注册必须由 Scanline 自建 registry（如 `commands.register(owner, cmd)` / `ui.slot(owner, slot, ...)` 返回 disposer，升级/卸载经 cleanup 回滚），扩展需自行传入 owner id 或由宿主另行绑定；同 VM 信任模型下自报 id 可伪造，不能作为安全边界。
  - 扩展声明的 capability 只约束安装 ceiling，运行时与宿主共享 `Access`；Scanline 侧对敏感能力（fs/网络/命令执行/凭证）的业务授权与审计必须在宿主 API 中单独检查并记录，不能依赖扩展声明。
  - `Extensions.install` 对验证/ceiling 拒绝会 reject Promise，对激活失败 resolve `{ok:false,error}` 并回滚上一代；`Extensions.uninstall` 调用 disposer 后删除磁盘状态；扩展激活/清理期间禁止重入 `install`。
  - 宿主 `nsh.json` `fs.read` 绝对路径在 `nsh check` 报 Windows 警告（Windows 上 grants nothing），正式宿主应使用 `${dataDir}` 或应用内相对路径；`updates_dir(support_dir, app_id)` 为 `<support_dir>/<app_id>/updates`，而运行期安装写入 `<data_dir>/updates`，launcher 与 `EngineConfig` 的 `support_dir`/`data_dir` 必须按 `<support_dir>/<app_id>` 对应，否则重启找不到扩展。
  - Windows 目标宿主行为仍待 Windows 实机确认；资源限制（扩展数量/注册项上限/禁用重载 UI）不在本轮。
- **磁盘**：本轮后 `~/.cargo/targets/shared-deps` 约 9.6G（新增约 1G），测试 crate target 缓存约 429M，根分区 59G 余约 16G。
- **文档同步**：更新 `docs/gtd/next-actions.md`（`nshpkg` 项）、`docs/STATUS.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-27 — 🔌 portable-pty / mixed nshm PTY 桥接与 TSX Terminal 端到端验证

- **portable-pty 独立尖刺（`/tmp/nsh-terminal-spike/tests/portable_pty.rs`）**：新增 `portable-pty = "0.9.0"`（Linux 下 `native_pty_system()` 为 `UnixPtySystem`，Windows 为 `ConPtySystem`）。`cargo test --test portable_pty` 2/2 通过（首次编译 2m57s，测试 0.18s）：真实 `/bin/bash --noprofile --rcfile … -i` 经 `openpty` + `spawn_command` 启动，`try_clone_reader` 读线程 + `take_writer` 双向通信，`stty size` 初始 `24 20`，`master.resize(40×24)` 后 `24 40`，`sh -c 'exit 42'` 经 OSC 133 D 得到退出码 42 且 `child.wait()` 非成功；`/bin/sh` 子进程 `kill()` 后 `/proc/{pid}` 消失。结论：`portable-pty` 0.9.0 在 Linux 真实 PTY 上的 spawn/读写/resize/退出/终止路径可用；Windows ConPTY 仍需实机验收。
- **mixed nshm `Pty` 桥接尖刺（`/tmp/nsh-mixed-pty-spike`）**：
  - `ext/nsh-mixed-pty-spike-native/src/lib.rs`：`#[native_module("nsh-mixed-pty-spike-native")]` 注册 `#[class] Pty`，同步方法 `new` / `spawn(program, args, env, cols, rows)` / `write(Vec<u8>)` / `drain() -> Vec<u8>` / `resize` / `close` + `#[getter] pid`；`Drop` 调 `close`。`spawn` 用 `openpty` → `CommandBuilder` → `spawn_command`，立刻 `drop(pair.slave)` 让子进程退出时读到 EOF，读线程把输出写入 `Arc<Mutex<VecDeque<u8>>>`；`close` 先 `child.kill()` + `wait()` 再释放 writer/master。移除未使用的 `nsh-base` 依赖后 `nsh check` 无 warning、无类型错误。
  - **测试证据（Linux headless，debug 4/4）**：`App.test.tsx` 3 项——① 单会话 roundtrip/resize/退出码 42/close 后 `pid=null`；② 两个 `Pty` 实例独立输出、独立 resize（一个 40×24 另一个仍 24×20）、关闭一个不影响另一个继续执行命令；③ 吞吐/输入延迟基准：1,048,681 字节在 debug 80–123ms（约 8.1–12.5 MiB/s，多次运行有波动），20 次命令往返平均 5.2–5.3ms。`Terminal.test.tsx` 1 项——TSX `<Terminal>` + Rust `Pty` 端到端：`TextDecoder({stream:true})` 解码 `drain()` 后经 `TerminalRef.write(string)` 上屏，`onData` 回写 PTY，`onResize` 调 `pty.resize`；断言 headless 布局 `54×17` 传入 `stty size`、`echo HELLO_$((20+2))` 输出 `HELLO_22` 出现在 Terminal 文本快照。
  - **release 证据**：`nsh test --release`（首次 release runner 编译约 8m26s）3/3 通过：roundtrip 80ms、双会话 132ms、基准 1,048,681 字节 79ms（12.66 MiB/s）、平均往返 5.2ms；`Terminal.test.tsx` 1/1 通过（6.1s）。输入往返 5.2ms 为测试轮询粒度 5ms 的下限，不代表真实推送延迟；后续产品应改为事件/帧驱动而非 JS 轮询。
- **发现与边界**：
  - TSX `TerminalRef` 只有 `write(data: string)`，无 `write_bytes`；mixed TSX 路径需在 JS 侧用流式 `TextDecoder` 把 PTY 字节解码为字符串，跨 chunk 的 UTF-8 可正确拼接，非法字节变为 U+FFFD；若需字节精确（任意非 UTF-8/二进制、查询应答原样）必须走 Rust `TerminalApi::write_bytes`。`onData`/`onResize` 事件在 TSX 侧可用。
  - `<Terminal>` 必须参与 flex 布局（Terminal 自身和父容器加 `class="flex-1"`），否则 headless 下不会触发布局/`onResize`（首版漏加时 `pty-size` 一直为 `none`）。
  - 当前 `Pty` 输出缓冲为无界 `VecDeque`，TSX 不 drain 会持续增长；产品化需加上限/背压策略。当前尖刺测试硬编码 Linux `/bin/bash` 与 `/tmp` rc 文件，Windows 需改为 PowerShell/cmd 与 ConPTY 实机验证。
  - 磁盘：release 构建后 `~/.cargo/targets/shared-deps` 约 8.6G，根分区 59G 中余约 18G；首次编译/切 profile 仍需监控空间。
- **文档同步**：更新 `docs/gtd/next-actions.md`（PTY 项进度与余项）、`docs/STATUS.md`（风险/焦点/磁盘）、`docs/gtd/projects/m0-tech-validation.md`（当前阶段）、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-27 — 🧭 插件信任模型定案、TSX 无编译边界与 Windows 文档确认

- **插件隔离模型定案（用户拍板）**：接受 NSH 官方 Extension 与宿主同 VM、共享 `Access`、无每插件沙箱的现状——签名包按宿主代码同等信任，安装属于用户选择；capability ceiling 与 Scanline 宿主侧业务授权仍在原生层检查；更强隔离（独立引擎 mini app / 其他沙箱）作为可选增强移入 `docs/gtd/someday.md`。同步修订 `docs/decisions/0001-plugin-architecture.md`、`AGENTS.md`、`docs/feature-roadmap.md`（特性 29、M0、决策记录 7）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/handoff/current.md`，删除 `docs/gtd/inbox.md` 中已裁决的待处理条目。
- **TSX 无编译开发边界调研（官方文档 + 源码 + `.nsh/types`）**：
  - TSX 模式由 QuickJS 运行，`nsh check`/`nsh build`/`nsh test`/`nsh run` 热更新，无需 Rust 编译；TSX 可完成 UI、插件、解析、策略等大部分逻辑。
  - NSH TSX 标准模块固定 11 个（`buffer`/`console`/`crypto`/`fs/promises`/`net`/`os`/`path`/`process`/`url`/`websocket`/`zlib`）；`process.run`/`spawn` 在桌面仅启动带参数数组的直接子进程并拥有其管道（stdout/stderr 按增量 UTF-8 文本、`stdin` 仅 `pipe`/`null`，无 PTY/ConPTY/fd 控制）；`Terminal` 不启动程序，只由应用以 `write`/`onData`/`onResize` 接字节源。NSH crates 中未发现 PTY/ConPTY 实现。
  - 结论：纯 TSX 可无编译开发，但真实交互式 shell 会话需 Rust nshm 桥接（mixed 或 Rust app）承担 PTY/ConPTY，Rust 改动需重新编译（TSX 保持热更新）；TSX 侧用 mock/replay 字节源开发 UI/解析/插件。Windows 文档另载：TSX app 打包使用预构建 release runner + `windows-linker`，无需 Rust 或 Visual Studio（x86_64）；mixed/Rust runner 需 Rust + VS Build Tools + Windows SDK。已写入 `AGENTS.md` 的 TSX 原则与 handoff。
- **Windows 项文档确认（不替代实机验收）**：
  - **平台与渲染**：NSH Windows 文档确认使用 Win32 窗口 + Direct2D 绘制 + DirectWrite 排版，要求 Windows 10 1809+；DirectWrite 官方文档支持 OpenType 高级排版。
  - **连字**：NSH Terminal 只暴露 `fontFamily`/`fontSize`/`lineHeight`，无连字/font-feature prop；`nsh-core` 有 `font_feature_settings`（OpenType features，如 `'liga' off`）但 Terminal 行渲染未设置该字段（连续 ASCII 单元格按段合并为一个文本 run，由平台文字引擎默认 shaping）；默认连字是否形成仍需 Windows 实机确认或上游评估。
  - **Win32 交互**：NSH Windows 文档记载键盘/快捷键表（输入提交、Tab/Escape、Ctrl+C/V、IME 提交语义等）、`<Window>`/`Window.open`、标题栏、菜单、`nsh/desktop` 托盘与全局快捷键；实际行为仍需 Windows 实机确认。
  - **ConPTY**：微软 Learn「Creating a Pseudoconsole session」确认 `CreatePseudoConsole` + `CreatePipe` 双向通道、`CreateProcess` 配合 `EXTENDED_STARTUPINFO_PRESENT` 与 `PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE`、`ResizePseudoConsole`、`ClosePseudoConsole`；`portable-pty` 官方文档确认 `native_pty_system()` 在 Windows 上为 `ConPtySystem`，Unix 上为 `UnixPtySystem`；NSH TSX `process` 无 PTY。集成本身（`portable-pty`/mixed nshm 封装、多会话、release 基准）与实机验收仍待 Windows。
  - **配色**：Windows 由 Direct2D/DirectWrite 绘制、Terminal 组件相同；真实 RGB 呈现仍需 Windows 实机确认。
- **OSC 133 后续再看（用户指示）**：`docs/gtd/next-actions.md` 命令块项、`docs/feature-roadmap.md` M0/决策记录 8、`docs/STATUS.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/handoff/current.md` 标注 OSC 133 剩余集成（zsh/PowerShell、控制序列清洗、block UI、Windows/ConPTY）暂缓；已完成的解析器/块存储与真实 bash 端到端证据保留在上方条目。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-27 — 🛠️ Linux 无头工具链补全、mixed 验证与 Terminal 源码审计

- **工具链安装（Linux 无头）**：apt 安装 `libgtk-4-dev`（GTK 4.18.6+ds-2）、`xvfb`、`xauth`、`clang`/`llvm`（19.1.7）；rustup 1.29.4 安装 Rust 1.101.0 与 `wasm32-unknown-unknown`；按 NSH 官方推荐安装 `huacnlee/cargo` 0.103.0-6 作为 `~/.cargo/bin/cargo`（原 rustup cargo 保留为 `cargo.rustup`，关闭 rustup 自动更新，安装 systemd user guard `cargo-fork-guard.path`）。
- **验证证据（Linux 无头）**：
  - `/tmp/nsh-hello`：`xvfb-run -a nsh test --target linux --headless` 2 个测试通过（12.1s），输出 390×844 PNG（`hello-shot.bin`），确认 GTK/Xvfb/GLib 链路可用。
  - `/tmp/nsh-mixed-hello`：`nsh check` 通过（7m16s）；`nsh test` 重跑通过——Rust crate 构建 14.6s、headless runner 构建 10m19s、`App.test.tsx › counts presses` 通过（1/1），确认 TSX + Rust nshm 混合模式的 check/test 回路可用。
- **磁盘**：安装前根分区余约 6.9G；Rust 首次编译使 `~/.cargo/targets/shared-deps` 达到约 4.8G、根分区一度降至约 300M；期间清理了本次构建生成的 `describe` 缓存（约 986M）与 per-app target 缓存（约 612M），当前根分区余约 1.2G、`~/.cargo/targets/shared-deps` 约 4.2G。后续 Rust 编译需继续监控空间并按需清理构建缓存。
- **NSH Terminal 源码审计 + `/tmp/nsh-terminal-spike` 实测**：`VtEmulator::osc_dispatch` 只处理 OSC 0/2 标题，OSC 133 被忽略；`set_mode` 只处理 1/7/25/2004/47/1047/1049，鼠标上报（1000/1002/1003/1006）被忽略且 `src/term` 无鼠标处理；`TerminalModes` 仅 `application_cursor` / `bracketed_paste`；`TerminalEvent` 仅 Data/Resize/TitleChange/Bell，`TerminalEmulatorEvent` 仅 Title/Bell/Reply；`resize_grid` 只逐行截断/补齐，无回滚 reflow；TSX `TerminalRef` 只有 `write` / `reset` / `clear_input` / `text` / `focus`，无 `write_bytes` 与逐 cell/style 访问（`write_bytes` 仅 Rust `TerminalApi` 有）；`palette` 只覆盖 foreground/background + 16 ANSI 色，256/24-bit 保持程序指定值。`TerminalEmulatorFactory` 通过 `provide_context` 可替换 emulator，但公开事件类型不含 OSC 133，因此命令块路径需默认考虑「PTY 原始字节 tee + 原生 OSC 133 解析」，而非依赖 swap API 传事件。
  - **实测证据**：`/tmp/nsh-terminal-spike` 通过 `TerminalApi::write_bytes` 与 `nsh_testing::Headless` 跑 4 个测试全部通过（build 4m47s，测试 0.10s）：`osc133_is_ignored_without_corrupting_text`（OSC 133 A/B/C/D 不进入可见文本，输出仍为 `user@host$ echo hi` / `hi`）、`title_and_bell_events_are_reported`（OSC 0 标题 + BEL 事件正常）、`mouse_reporting_modes_send_no_mouse_sequences`（开启 1000/1002/1003/1006 后点击与滚轮不产生任何鼠标序列，输入仍只发普通按键）、`resize_does_not_reflow_wrapped_lines`（20 列换行的 30 字符在拉到 40 列后仍为两行，无 reflow）。
  - **替代方案结论**：OSC 133 缺口由应用层原始字节 tee + 解析器兜底，不阻塞；鼠标上报与 reflow 确认为硬缺口，需评估上游 issue/PR、`TerminalEmulator` swap（reflow 可通过换 emulator 解决，但 `TerminalModes`/事件公开面仍不足）或原生组件逃生舱。
- **插件内核 spike（Cordis in NSH QuickJS）**：`cordis@4.0.0-rc.16` + `cosmokit@1.8.1` 用 `bun build` 打成单个 69KB ESM（无 Node 内置导入、无 `eval`/`Function`）；`/tmp/nsh-cordis-spike` 的 `nsh test` 通过（2 tests，Cordis 用例 3ms）：`class Greeter extends Service` + `ctx.use(Greeter)` 注册、`ctx.get("greeter")`、`ctx.on/emit` 事件、`ctx.effect` setup/cleanup、`ctx.inject(["greeter"], ...)` 依赖注入与 disposer 均正常。结论：Cordis 核心可在 NSH QuickJS 下运行，组合内核默认不必降级为轻量 TS 实现。未验证：完整 fiber update/reload、hardened 模式（无 eval/冻结原型）下完整生命周期、UI slot/命令注册与 `nshpkg` 宿主加载。
- **`nshpkg` 签名包与 capability 尖刺（`/tmp/nshpkg-spike`）**：
  - **签名与信任链**：用 `nsh keygen` 生成 root（`f78582d31c97d492`）与 release（`e63afacfc1c34ff3`）密钥，`nsh certify --apps 'com.example.*'` 签发证书；`nsh publish App.tsx --key keys/release.secret --cert keys/release.cert` 生成 `.nshpkg`；`nsh verify --root keys/root.pub` 输出合法包（sha256 `f93d8d15…`，bytecode for this runtime）。篡改包体被拒绝（`not a valid nsh package: the payload is not one zstd frame`）；伪造 root 被拒绝（`signed by key 'f78582d3…', which is not trusted`）。
  - **capabilities 签名与收窄**：解析包 header 确认 `capabilities` 已签名进去——只声明 `network.hosts=["api.example.com"]` 时，发布器自动补全默认拒绝项（`process.execute/env` 空、`fs.read/write` 空、`statusBar/clipboard/picker/openUrl` 全为 false）。`cap.test.tsx` 实测：fetch 未声明 host 被 capability 门拒绝，错误为 `TypeError`、`code=ERR_ACCESS_DENIED`、`permission=network`、`resource=https://evil.example.com/`，消息提示把 host 加入 `capabilities.network`；fetch 已声明 host 通过 capability 门后因 headless 无网络栈失败（`this host has no network stack`），证明拒绝发生在网络栈之前。
  - **NSH 官方 Extension 机制（源码 + 官方 `docs/dev/extensions.md` 审计）**：`nsh.json` 增加 `"extensions": { "api": "1.0", "roots": [...] }` 后，`nsh publish --extension --host <host id> --api <major.minor> --app <host dir>` 生成带 critical `extension` 字段的 `.nshpkg`（`/tmp/nshpkg-ext-spike` 产物 2 KB，`nsh verify` 输出 `<id> (an extension of <host>, API 1.0)`）；`nsh publish` 拒绝宿主不接受的 API（`does not run an extension built for 2.0`）与 host 不匹配（`--host … but --app is …`）；扩展 id 必须落在证书覆盖范围（`com.example.*`）。发布器**不**校验扩展 capability 是否超出宿主授权，ceiling 在宿主加载时由 `nsh_engine::updates::verify_extension` 校验（`declared.within(host.policy...)`）。dev 扩展在 `nsh run --extension` 下会被构建（语法错误探针确认）；`nsh test` 没有启动器扩展（`Extensions.activate` 解析为 `[]`），`--attach` 仅支持 macOS/GPUI，故激活回调与 UI slot/命令注册未在 Linux 实跑验证。
  - **关键限制与结论**：官方文档明确 extension 与宿主同 VM、共享同一份 `Access`，扩展声明 capability 必须 ≤ 宿主授权但不能隔离；信任等同签名者，适用「可信、已签名」的 UI/命令扩展；需要与宿主隔离的代码应走独立引擎的 mini app（`docs/dev/embedding.md`，`--limits` 资源限制）。运行时 `Extensions.install/uninstall` 有验证、10s trial、rollback floor、激活失败回滚与 cleanup disposer，但 QuickJS 不卸载已求值模块（升级/卸载依赖 disposer 摘除钩子）。UI slot/命令注册不是 NSH 内建注册表，需由 Scanline 自建组合内核 API 对象并通过 `Extensions.activate(api)` 注入。**架构含义**：ADR 0001 里「第三方 nshpkg 沙箱」的假设不成立——NSH 官方 extension 不是每插件沙箱；Scanline 需在「可信签名扩展（同 VM）」与「不可信代码走独立引擎/其他沙箱」之间做隔离模型裁决（已记入 `docs/gtd/inbox.md`）。
- **Linux PTY ↔ NSH Terminal 数据通路尖刺（`/tmp/nsh-terminal-spike/tests/pty.rs`）**：用 `libc::openpty` + `setsid` + `TIOCSCTTY` 启动交互式 `/bin/sh`，非阻塞读取 master fd 并经 `TerminalApi::write_bytes` 送入内置 Terminal；Terminal `on_data` 写回 PTY master，`on_resize` 调 `TIOCSWINSZ`。`cargo test --test pty` 3 项通过：交互输入 `stty size` 最初返回 `24 20`，窗口放宽到 40 列后返回 `24 40`，shell 计算并输出 `R:42`；`write_bytes` 接受非法 UTF-8（`A\xff\xfeB`）与分段 UTF-8（`\xc3` 后 `\xa9` 显示 `é`）；`seq 1 200000` 经 PTY 灌入 1,488,895 字节，debug 构建约 1.88–1.94s（约 0.77–0.79 MB/s，headless 单次、未优化，未测输入延迟与 release）。未验证：`portable-pty` 封装本身、mixed nshm 桥接、多会话、release 吞吐/延迟、ConPTY/Windows。
- **命令块适配层原型尖刺（`/tmp/nsh-block-spike`）**：TSX 实现流式 OSC 133 解析器 + `BlockStore`；`nsh test blocks.test.tsx` 4/4 通过：单字节分片解析 A/B/C/D、ST（`ESC \`）与 BEL 终止符、参数与退出码（`D;42;aid=1`）、多命令块、未知 OSC（标题）与二进制字节原样透传、块外标记不丢文本。结论：解析器可独立于模拟器、在 TSX 侧由原始字节 tee 驱动，不需要 `TerminalEmulator` swap API 传递 OSC 133；尚未接真实 PTY + NSH Terminal 端到端与真实 shell integration 脚本。
- **自定义 ANSI 配色尖刺（`/tmp/nsh-terminal-tsx-palette`）**：TSX `<Terminal palette={{ foreground, background, ansi: [16 色] }}>` + `ref.write()` 写入 SGR 序列，`nsh test --target tui` 与 `--target web` 各 1 test 通过；解析 web PNG（390×844）像素确认：终端底色 `#040506`、默认前景与光标 `#010203` 来自 `palette`；`\x1b[31m`（index 1）→ `#11aa22`、`\x1b[32m`（index 2）→ `#0000ff`、`\x1b[44m` 背景（index 4）→ `#ff00ff`，确认 16 色按「正常 8 + 明亮 8」的索引顺序覆盖；`\x1b[38;5;196m` → `#ff0000`（256 色 cube 不受 16 色 `ansi` 覆盖），`\x1b[38;5;2m` → 回到 palette index 2 `#0000ff`（256 色 0–15 走 palette）；`\x1b[38;2;12;34;56m` → `#0c2238`（24-bit 按程序值）。另发现 TUI `nsh-tui-cells` JSON 的 `fg`/`bg` 字段只给近似命名与属性（如深色 RGB 变成 `fg:"reset", modifiers:["dim"]`），不能用于精确 RGB 断言；精确配色需走 web PNG（或 Windows 真平台）。未验证：Windows 真平台 / DirectWrite 下的实际配色呈现。
- **上游缺口检索（2026-12-27）**：`gh search issues --repo longbridge/nsh` 查得——鼠标上报有 issue #3701（已关闭；2026-12-21 sloosh 作者评论请求重开，明确需要 1000/1002/1003/1006 经 `onData` 上报并保留 Shift+drag 本地选择）；OSC 133 与 resize reflow 无现成 issue；未新建 issue/PR（外发动作需用户确认）。
- **真实 bash OSC 133 → PTY → Terminal/解析器端到端尖刺**：Bash 集成脚本用 `PROMPT_COMMAND` 发 A/D、`PS1` 末尾发 B、`PS0` 发 C，并在尖刺中关闭 bracketed paste；`/tmp/nsh-terminal-spike/tests/pty.rs` 新增 `bash_osc133_transcript_is_teed_from_real_pty`（`/bin/bash --noprofile --rcfile … -i`）：通过真实 PTY 输入 `printf 'hello\n'` 与 `sh -c 'exit 42'`，同一份原始字节 tee 到 `bash-osc133-transcript.bin`（133 bytes）并经 `write_bytes` 送入 NSH Terminal（界面显示 `hello`）；`/tmp/nsh-block-spike` 新增测试读取该真实 transcript、按 7 字节分片喂入 `BlockStore`，5/5 tests 通过：两块 prompt 均为 `$ `、command 为 `printf 'hello\n'` / `sh -c 'exit 42'`、output 为 `hello` / 空、退出码 0 / 42。发现：bash 默认 bracketed paste 会输出 `CSI ?2004h/l`，且 `PS1` 中 B 的位置直接影响 prompt/command 归属；真实 shell integration 需处理这些控制序列。未验证：zsh/fish/PowerShell、Windows/ConPTY、block UI 绑定。PTY 测试 4/4 通过。
- **Extension 宿主运行期激活/安装探针（`/tmp/nsh-ext-install-spike`）**：`nsh test` 下调用 `Extensions.install(bytes)` 先报 `Extensions.install: call Extensions.activate(api) first`；先 `await Extensions.activate({register…})`（解析 `[]`）后再安装，报 `the app has no valid host extension configuration`（`nsh_engine::updates::read_extension_host` 要求 `bundle.updater_config` 内含 `extensions` 且 `config.id == bundle.app_id`，dev/test bundle 没有该配置）。结论：`Extensions.install/uninstall` 与激活回调无法在 `nsh test` dev host 实跑，需 packaged app 或 Rust engine 构造带 `updater_config` 的 bundle；UI slot/命令注册/多插件隔离/回滚仍待该路径验证。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-26 — 🧭 Linux 无头开发循环 + TSX 优先原则沉淀

用户更正当前开发环境为 **Linux 无头环境**，并确认「Linux 快反馈 + Windows 真平台验收」策略；同时记录创始人原则：开发期大多数功能用 TSX 完成，很少需要 Rust 编译。

- **开发与验收分离**：无头 Linux 负责日常快反馈；Windows 仍是 M0–M3 唯一验收平台。web/TUI/headless 不能作为 ConPTY、DirectWrite、Windows 打包与性能的验收证据。
- **TSX 优先、少编译**：开发期大多数 UI、插件、交互与策略逻辑走 TSX；Rust nshm 只承载原生热路径与平台能力，保持小而稳定。mixed 模式下 TSX 热更新、Rust 改动需重编译重启；“少编译”不等于跳过 `nsh check` / `nsh build`。headless 只证明行为，界面改动必须看截图或 cell 快照。
- **验证阶梯**：`nsh check` / `nsh build` → `nsh test` headless → `nsh test --target tui` cells JSON → `nsh test --target web` 无头浏览器 PNG 截图 → `nsh test --target linux --headless`（Xvfb + GTK）→ Windows 真平台；无头人工查看看 `nsh run --target tui` 或 `nsh run --target web` + SSH 端口转发。
- **Scanline 适配**：抽象终端字节源（mock/replay），web/test 不接本地 PTY；`modules` stub 仅 headless 可用，故 mock 放在应用层。Linux 可先验 portable-pty 数据通路、命令块适配、插件内核与 `nshpkg` 大部分逻辑；ConPTY、DirectWrite/连字、Windows 打包与目标宿主隔离仍需 Windows 机或 CI runner。
- **Harness 落盘**：`AGENTS.md` 更新平台策略并新增开发反馈与验收分离、TSX 优先/少编译原则；新增 `.claude/skills/dev-loop/SKILL.md`；同步 `docs/STATUS.md`、`docs/gtd/next-actions.md`（新增 Linux 无头快反馈回路动作，已拆分为 TSX 最小回路与补全工具链，M0 项标注 `[Linux 可先验]` / `[Windows 必验]`）、`docs/gtd/projects/m0-tech-validation.md`、`docs/feature-roadmap.md`（M0 与平台策略决策 3 调整为 Windows 验收 + Linux 无头预验证，M0–M3 产品范围仍仅 Windows）、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。
- **验证证据（Linux 无头 TSX 最小回路）**：安装 `nsh 0.11.1` 到 `~/.nsh`；复用现有 Playwright Chromium 148；安装 `tui` / `web` runtime 组件（web 组件因单连接下载过慢改用并行分段下载，`sha256sum -c` 校验通过后按官方布局落盘并补 `components/web.json`）。`/tmp/nsh-hello` 最小 app 跑通：`nsh check` 无类型错误；`nsh build` 成功；`nsh test` headless 通过；`nsh test --target tui` 通过，`app.screenshot` 输出 `nsh-tui-cells` v1（49×53）；`nsh test --target web --browser <chromium>` 2 个测试通过并输出 390×844 PNG。headless 下运行截图测试如预期失败（`a screenshot needs a real platform`），确认行为/视觉边界。
- **当前阻塞**：根分区 40G 初始仅余 1.1G；安装 `nsh` + TUI/Web runtime 后剩余约 536M。**Rust 工具链、`huacnlee/cargo`、GTK4 开发库、Xvfb、clang 尚未安装，受磁盘空间阻塞**；需扩容/清理磁盘后再补，或改用其他可用存储。Windows 真平台验收仍需远程 Windows 机或 CI runner。

## 2026-12-26 — 🧭 远程桌面改待定 + 确认 M0 优先级

- **远程桌面（RDP / IronRDP）排期改为待定**：用户拍板；从 `docs/feature-roadmap.md` 的 v1.0 强制清单与当前完整性承诺中移除相关强制表述，保留会话类型插件化接缝和 IronRDP 候选路线。同步清理路线图内「v1.0 强制 / 1.x 待定」的口径冲突。
- **M0 优先级确认**：先完成三个核心裁决——① NSH 内置模拟器缺口与 OSC 133 适配路径；② Terminal + ConPTY 接线；③ 插件内核与 `nshpkg` 隔离。三项有结论后，再补插件契约、SSH 栈、shell integration 与信任层 ADR。
- **文档同步**：`docs/feature-roadmap.md`、`docs/gtd/next-actions.md`、`docs/gtd/projects/m0-tech-validation.md`、`docs/STATUS.md`、`docs/handoff/current.md`。

## 2026-12-26 — 📦 安装 NSH 官方 skill 与 Rust 构建磁盘策略

- **官方 skill**：将 `longbridge/nsh` 官方 `skills/nsh/` 原样安装到 `.claude/skills/nsh/`——`SKILL.md` + 9 个 `references/`（`coding-guides`、`mixed`、`rust`、`rust-ui`、`rust-recipe`、`rust-testing`、`tooling`、`tsx`、`tsx-recipe`）；后续 NSH 开发/评估先加载该 skill，避免凭记忆下判断。官方安装入口为 `npx skills add longbridge/nsh`，本次按项目 `.claude/skills/` 约定落盘且未改动内容。
- **Rust 构建空间**：按 NSH 官方文档记录：使用 `huacnlee/cargo` 作为 `~/.cargo/bin/cargo` 的 drop-in 替代（跨项目与 Git worktree 共享依赖构建产物，并自动限制 build 目录体积），避免 Rust 编译占满磁盘；已写入 `AGENTS.md` 技术栈基线与 GTD M0 待办。
- **文档同步**：更新 `AGENTS.md`（技术栈、工具优先、目录索引）、`docs/gtd/next-actions.md`（新增 Rust 构建工具链动作）、`docs/handoff/current.md`。
- **验证**：官方 skill 10 个文件已落盘（`find` 核对列表与大小）；`.zcode` 等未改动。

## 2026-12-26 — 🏗️ 架构定案：NSH 官方能力优先 + 全插件化（ADR 0001）

用户拍板三条核心原则：模拟器不自研、NSH 官方组件与内置能力优先；插件由 TS/TSX 编写且可改 UI、增删功能；整个产品按插件化组成。据此形成 [ADR 0001](decisions/0001-plugin-architecture.md) 并同步项目记忆与执行队列。

- **模拟器与组件**：默认使用 NSH 内置 `Terminal`（Rust + `vte`）与 `nsh/base` / `nsh/desktop`；废弃自研 `ScanlineCore` / 替换内置模拟器的旧路线。仅当 M0 实测发现硬缺口时，经 `TerminalEmulator` swap API 接成熟库（如 libghostty-vt）或以原生组件逃生舱补齐；不自研模拟器。
- **全插件化**：内核仅保留 NSH host / TSX runtime / `nshpkg` 沙箱桥接、组合内核（service / inject / typed events / effects / commands）、原生终端热路径（PTY / VT / 网格 / OSC 133 / 块存储 / 渲染）与信任持久化底座。第一方功能与第三方插件统一走公开扩展 API；第三方 `nshpkg` 只扩展、不替换核心服务；热路径不经过插件边界。
- **参考吸收**：Pi 官方客户端的 TS 扩展开发者体验（事件、命令、工具、UI、热重载），DeepSeek Harness / Cordis 的组合语义（context service、inject、typed events、reversible effects、profile / bundle / layer、durable/live/capability 事件域）；安全模型采用 NSH 沙箱与 Scanline 信任链路，不照搬 Pi 的全权限进程内扩展。
- **文档同步**：更新根 `AGENTS.md` 技术栈 / 产品骨架 / nsh 风险对冲 / 不做清单；更新 `docs/feature-roadmap.md` 架构前提、特性 12（命令块核心适配层）、特性 29（全插件化）、M0 裁决范围、M2 出口标准与决策记录（新增第 6 条）；更新 `docs/STATUS.md` 阶段 / 风险 / 焦点；更新 `docs/gtd/next-actions.md` 与 `projects/m0-tech-validation.md`（NSH 内置模拟器能力、PTY、命令块适配、Cordis/nshpkg 插件内核等 M0 动作）；`docs/decisions/README.md` 增加 ADR 索引。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、`docs/research/`。

### 规则 / 流程进化

- 架构类裁决以 ADR 承载背景与权衡；`AGENTS.md` 只保留长期稳定结论，路线图与 GTD 同步删除被替代的旧路线（自研 `ScanlineCore`），避免文档间冲突。M0 路线图的检查项改为裁决范围，具体动作与勾选统一归 GTD。

## 2026-12-26 — 🧰 Harness 骨架落地（AGENTS.md + docs 五视角 + skills/agents/hooks）

按讨论定案落地 Scanline 的工程 harness，去除对 Claude 生态目录的依赖（除 skills / agents / hooks 外）。

- **常驻入口**：新增根 `AGENTS.md`——全局底线 + 项目大局记忆 + 文档职责 + 目录索引；不再使用 `CLAUDE.md`、`.claude/rules/`、`.claude/projects/*/memory/`。
- **五视角文档分离**：新增 `docs/STATUS.md`（现状快照）、`docs/changelog.md`（本文件，历史流水）、`docs/gtd/`（`inbox.md` / `next-actions.md` / `projects/` / `waiting.md` / `someday.md`，行动队列）、`docs/handoff/`（`current.md` + `snapshots/`，会话交接）；新增 `docs/decisions/README.md`（ADR 约定）与 `docs/archive/README.md`（归档约定）。
- **GTD 初始内容**：`docs/gtd/next-actions.md` 收录 M0 技术验证尖刺的 6 条可执行动作 + `projects/m0-tech-validation.md` 项目档案（对应 `docs/feature-roadmap.md` M0，仅定义执行队列，不重复路线图出口标准）。
- **Skills**：新增 `.claude/skills/{handoff,gtd,reflect,evolve,no-prose,correct}/SKILL.md`——吸收 agents-remote 的 handoff/GTD/evolve 与 pstack 的 reflect / no-prose / correct 思路，路径全部改为 `docs/`。
- **Reviewer 子代理**：新增 `.claude/agents/{code-reviewer,security-reviewer,design-reviewer,perf-reviewer}.md`，按 Scanline 技术栈与设计权威适配。
- **Hooks**：新增 `.claude/hooks/session-start.sh`（注入 `docs/handoff/current.md` + 启动提醒）与 `.claude/hooks/precompact.sh`（compact 前注入）；`.claude/settings.json` 仅用于注册这两个 hooks。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、`docs/feature-roadmap.md`、`docs/research/` 均原样保留。
- **验证**：核对新增文件清单；`git status` 确认 `.zcode/` 无变更。

### 规则 / 流程进化

- 初始落地：确立「单一事实源 + 五视角分离」规则——同一事实只在一处写正文，STATUS/GTD/handoff/changelog 互不复述；出现具体动作/勾选框归 GTD，验证证据归 changelog，长期裁决归 AGENTS.md，会话续接细节归 handoff。
