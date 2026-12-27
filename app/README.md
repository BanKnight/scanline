# Scanline

Scanline 的 NSH mixed 应用：TSX 负责界面与交互，`ext/scanline-native` 的 Rust nshm 提供本地 PTY 桥接
（`Pty` 类，基于 `portable-pty`）。设计规范与 token 映射见 [DESIGN.md](DESIGN.md)。

## 结构

```text
App.tsx                 入口（隐藏系统标题栏的 Window + TerminalScreen）
theme.json              Scanline 语义 token（light/dark、ANSI 16 色、字号/圆角/动效）
locales/app.yml         翻译（rust-i18n `_version: 2`，当前 en / zh-CN）
DESIGN.md               应用侧设计标准、组件表、motion inventory 与收尾清单
ui/                     ui 层：Icon / Button / IconButton / Surface / TitleBar / StatusBar
settings/               scanline.toml：解析校验（config.ts）、轮询热重载（watcher.ts）与运行时（runtime.ts）
terminal/               TerminalScreen（真实 shell/PTY/粘贴与复制/CRT 主题）、paste.ts、crt.ts 与测试夹具
assets/icons/           SVG 图标（经 ui/Icon 以语义 tone 着色）
ext/scanline-native/    Rust nshm：Pty（spawn / nextOutput / waitExit / write / resize / close）与延迟基准
.visual/Capture.test.tsx  docs/screenshots/ 当前截图的采集脚本（隐藏目录，默认 nsh test 不发现）
```

`nsh.json` 通过 `"dependencies": { "scanline-native": { "path": "ext/scanline-native" } }` 引入本地 crate，
通过 `"theme": "theme.json"` 引入主题；`nsh` 会把 Rust 导出声明生成到 `.nsh/types/scanline-native.d.ts`，
并在存在 `locales/` 时生成 `.nsh/types/nsh/translations.d.ts`。

## 常用命令

先让 Rust 工具链接入当前 shell（`huacnlee/cargo` 的 `cargo` 在 `~/.cargo/bin`）：

```sh
. "$HOME/.cargo/env"
nsh check                    # cargo check + TypeScript 类型检查（唯一类型门）
nsh build                    # 打包 App.tsx；unknown class / 未文档化导出会告警
nsh test                     # Rust 单测 + *.test.tsx（headless）；当前 45 项（44 通过 + 1 跳过基准）
xvfb-run -a nsh test --target linux --headless   # Linux 无头 GTK 截图/交互验证
nsh run                      # 本机桌面后端；--target linux / macos / windows
nsh package --target windows # 或 linux / macos（发布前按平台处理）
```

原生 PTY crate 依赖 `portable-pty`，当前仅桌面目标可用，不支持 `web`/TUI target。

刷新 `docs/screenshots/` 的当前版本截图（GTK 真实渲染，覆盖写入并查看）：

```sh
. "$HOME/.cargo/env"
xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless
```

TSX 改动热更新；Rust 改动会重新编译 crate 并重启应用。Rust 构建使用 NSH 官方推荐的
[huacnlee/cargo](https://github.com/huacnlee/cargo)（共享构建产物并限制 build 目录体积）。

## 多语言与响应式

- 翻译放在 `locales/app.yml`，组件通过 `nsh/i18n` 的 `t()` 取文案；`t()` 是响应式的，跟随用户首选语言
  （`localeSettings().languages`），`setLocale()` 可覆盖。当前 `en`、`zh-CN`；`nsh check` 会校验 key 与
  `%{name}` 参数。用户可见文案不硬编码；`Scanline` 品牌名、CRT 主题名（`Phosphor CRT` / `Amber CRT` /
  `Ice CRT`）与系统/PTY 错误原文除外。
- 布局随 `horizontalSizeClass()` 响应：regular（窗口宽度 ≥ 600pt）显示标题栏副标题、状态条 PID 与主题标签；
  compact 隐藏这三项，保留状态、详情与 `cols × rows`。长副标题与错误详情单行省略；RTL 随 locale 镜像。
- 测试：`App.test.tsx` 覆盖 `zh-CN` 文案（`open(..., { locale: "zh-CN", localeSettings: { languages: ["zh-CN"] } })`）
  与 `setViewport(560, 600)` 的 compact 降级。

## 配置（`scanline.toml`）

配置文件位于应用数据目录 `<dataDir>/scanline.toml`（`nsh.json` 的 `fs` capability 仅授权 `fs.read` `${dataDir}`，
无 `fs.write`；当前尚未加载同 VM 扩展，接入前按 ADR 0002 做宿主业务授权/审计）。
文件可选；缺失时使用 `theme.json` 默认值。支持扁平 key 或分组表（任选一种），未知 key/表被忽略（前向兼容）：

```toml
# 扁平写法
theme = "phosphor"        # phosphor | amber | ice
font_family = "JetBrains Mono"
font_size = 13            # 6..72
line_height = 18          # 8..96；小于字号时运行时取字号
scrollback = 1000         # 0..100000，0 表示不留回滚
```

```toml
# 等价分组写法
[appearance]
theme = "amber"

[terminal]
font_family = "JetBrains Mono"
font_size = 13
line_height = 18
scrollback = 1000
```

- 轮询周期 1000ms；保存后自动生效，不重启会话：字体/字号/行高与 CRT 主题即时应用到当前终端，滚动缓冲容量
  由 NSH `Terminal` 在创建 emulator 时读取一次，因此 `scrollback` 变更在下一次终端挂载生效（当前会话不被中断）。
- 解析/校验错误不会应用：保留上一份有效配置，错误经 `console.warn` 输出并在 `appConfigErrors` 暴露；修好后自动恢复；读取错误恢复后即使文件内容未变也会重新解析并清除旧错误。
- 文件防护：只接受常规文件（拒绝符号链接、目录等），最大 64 KiB；解析限制 2000 行（不计末尾换行产生的空行）、单行 4096 字符、最多显示 50 条错误；错误消息中的不可信值（含未知转义）经统一清洗并截断到 64 字符，清理控制字符/bidi/零宽字符。字体家族拒绝 C0/C1 控制、bidi、零宽与行/段分隔符。
- 字体/行高/滚动缓冲未配置（`null`）时回退到 `theme.json` 的 `term-font-size` / `term-line-height` / `scrollback-default`。

## 复制/粘贴与回滚缓冲

- 选中即复制：终端外层 `selectable` 在拖选结束且选区非空时调用 `Clipboard.writeText`。
- 粘贴：`Terminal` 自身处理键盘粘贴（含括号粘贴）；右键菜单由 `onContextMenu` 聚焦终端并读取剪贴板，经
  `encodePaste(text, bracketed)` 写入 PTY。`PasteModeTracker` 遵循 NSH 内置 vte 解析器状态机跟踪程序输出中的
  DECSET 2004（CSI 数值参数，支持前导零与多参数如 `ESC[?2004;1h`/`ESC[?1;2004l`；OSC/DCS/SOS/PM/APC 字符串由
  ESC 或 CAN/SUB 结束；RIS `ESC c` 复位）并支持跨 chunk；开启括号粘贴时外层包裹 `ESC[200~` / `ESC[201~`，
  剥离正文里伪造的标记；换行统一转为回车（`\r`），除 Tab/CR/LF 外的 C0/C1 控制字符（ESC、Ctrl-C、DEL 等）被丢弃，
  避免未启用括号粘贴时注入隐藏按键。
- 回滚缓冲：默认 1000 行（`scrollback-default`），配置可改容量（创建 emulator 时生效）。滚在底部时跟随新输出；
  向上滚动后停驻，不因后台输出跳回底部；滚回底部后显示期间到达的输出；输入命令时回到跟随状态。

## 输入延迟基准

- 原生 PTY 路径（release，`Pty` 生产实现：writer 线程 → PTY → shell → reader 线程 → Condvar 唤醒）：
  `cd ext/scanline-native && . "$HOME/.cargo/env" && cargo test --release latency_benchmark -- --ignored --nocapture`
  输出 `keystroke_echo` 与 `shell_builtin_roundtrip` 的 min/p50/p95/p99/max/mean（每项 200 样本；各等待带超时，
  Windows 上跳过该 POSIX shell 基准）。Linux 开发宿主基线（2026-12-28）：`keystroke_echo` p50 ≈ 0.043ms、
  p99 ≈ 0.072ms；`shell_builtin_roundtrip` p50 ≈ 0.064ms、p99 ≈ 0.110ms。
- TSX 管线（QuickJS + `Pty` + 流式 `TextDecoder` + `Terminal.write`，headless debug）：`nsh test terminal/Latency.test.tsx`
  打印 `echo=…ms command=…ms` 平均值，并设宽松回归门禁（echo < 5ms、command < 10ms，可捕获旧的 5ms 轮询回归）；
  基线约 echo 0.3–0.9ms、command 0.65–1.9ms。
- 未测量：显示帧绘制（按 60Hz 一帧 ≈ 16.7ms 计，实际取决于平台合成/刷新）、Windows DirectWrite/ConPTY 真机数据
  （发布前实测）。headless 测试框架的 `keyboard.press` 自带约 100ms 调度开销，不能用于端到端延迟数字。

## PTY 边界

- `spawn(program, args, env, cols, rows)` 以 argv 数组启动程序，`cols`/`rows` 校验为 `1..=65535`（`resize` 同样校验）。
  不继承宿主完整环境：`CommandBuilder` 先 `env_clear`，只注入显示/用户会话白名单（`PATH`、`HOME`、`USER`、
  `LANG`、`TERM`、`XDG_*`、Windows 必需变量等）与调用方显式传入的白名单变量；`SSH_AUTH_SOCK`、token/API key
  等宿主凭据不进入子进程。终端配置里的显式环境变量后续由 TOML 配置接入。
- 输出由独立读线程读入上限 4 MiB 的有界缓冲（满时反压子进程）；`nextOutput()` 每次最多返回 64 KiB；
  读错误与 EOF 分开报告（错误走 Promise reject）；`close()` 持锁置关闭状态并唤醒所有输出/退出等待者，
  幂等，`Drop` 也会关闭。
- 输入走独立 writer 线程与有界 `sync_channel(64)`；`write()` 只做非阻塞 `try_send`，队列满/已关闭时返回
  明确错误，不阻塞引擎线程；TSX `send` 吞掉该 chunk 并由 watcher 维护状态。退出由独立 reaper 线程回收并
  通过 `waitExit()` 返回退出码（`close()` 先发生则返回 `null`）；信号终止时 `portable-pty` 的
  `exit_code()` 仍为 `1`，暂无结构化 signal 状态。
- 关闭时先发 `killer.kill()`，Unix 上另有 200ms 宽限后对子进程组 `SIGKILL`（portable-pty 以 `setsid()`
  启动，pid 即进程组 id），避免孙进程成为孤儿；spawn 后置失败走非阻塞 `abort_spawn` 清理。Windows 目前仍只
  终止直接子进程，Job Object 留待发布前真机/Windows 阶段处理。
- TSX 端：`TextDecoder("utf-8", { ignoreBOM: true })` 保留 BOM，流式解码跨 chunk UTF-8；OSC 标题剥离 C0/C1
  控制、bidi 与零宽字符并按码点截断到 256 字符；默认 shell 按平台固定（Windows `powershell.exe -NoLogo`，macOS `/bin/zsh -l`，Linux
  `/bin/bash -l`），不从宿主 env 猜 shell；Terminal 在首次 `onLayout` 后取得焦点。
- 已知缺口：`nsh/base` 的 `TerminalRef.write(string)` 只接受字符串。查证结果：NSH 官方
  `TerminalApi::write_bytes(&[u8])` 是 Rust-only API（`nsh.dev/elements/terminal` 标注 *(Rust)*；
  longbridge/nsh issue #3140 明确不在 JS/TS `TerminalRef` 暴露）。当前 TSX 以流式 `TextDecoder`
  解码（跨 chunk 的 UTF-8 序列拼接正确），仅真正非法的 UTF-8 字节变为 U+FFFD；字节精确通路需 Rust
  侧接线或上游提供 raw bytes API。
- 原生 `Pty` 类目前对同一 VM 的 TSX 直接可用；在第三方/agent 插件接入前仍需宿主授权与审计边界
  （security-reviewer M1）。
