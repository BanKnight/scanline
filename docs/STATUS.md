# 状态看板（STATUS）

> 只保留当前状态快照：当前阶段 / 里程碑基线 / 健康度与风险 / 当前焦点。
> **不设「下一步候选」、不复述待办、不写变更流水**——待办见 [gtd/next-actions.md](gtd/next-actions.md)，变更流水见 [changelog.md](changelog.md)，会话交接见 [handoff/current.md](handoff/current.md)。更新时覆盖改写，不追加历史。

## 当前阶段

- **设计阶段基本完成**：`scanline-uiux/src/` 已到设计规格 v1.10（54 个 HTML 轨页面原型 + `index.html` 图集 + `design_spec.md` + `tokens.json` + 组件层）；文档调研与路线图已就位。
- **架构方向已定案**：NSH 官方能力优先（内置 `Terminal` 模拟器、`nsh/base` / `nsh/desktop`）+ 全插件化（[ADR 0001](decisions/0001-plugin-architecture.md)）。
- **开发环境**：当前开发机为 Linux 无头环境；日常以 headless / web / TUI 快反馈；Windows 为 M0–M3 的交付目标平台，但真机实测延后到发布前再议（2026-12-27 用户裁决，见 [gtd/waiting.md](gtd/waiting.md)），不阻塞当前开发（开发原则见 [dev-loop skill](../.claude/skills/dev-loop/SKILL.md)）。
- **实现已起步**：`app/` 为 NSH mixed 应用，M1 终端壳层第一片及 P0 余项（除打包/app id）已落地并合并 `main`（`e64ab0d`）；M2 Alpha B 已合并 `main`（`0100e7e`）：已完成特性 12 命令块核心适配层（`blocks.ts` OSC 133 解析/BlockStore 预算与状态机/AI 上下文 `untrusted` 裁剪、`pump.ts` 共享 `OutputPipeline`）、bash OSC 133 集成（`shell.ts` + Rust `ShellIntegration.writeBashRc` 私有原子写 rc，TSX 不需要 `fs.write`，security 结论已加固）、M1 遗留 perf/design 修复（paste ground 跳扫、主题去重应用、标题扫描上限与去重、主题身份槽光标、PTY 8 MiB 大输出测试、延迟 p50/p99 + 4 KiB chunk 门禁）、特性 10 标签 + 分屏（`layout.ts` 纯函数布局、`session.ts` 单 PTY 多视图会话、`workspace.ts` 标签/分屏/焦点模型、`DockArea` 多窗格 UI、镜像与关闭合并、4 窗格上限、快捷键、`Menu.tsx` 窗格菜单、en/zh-CN 与 compact 响应式），特性 11 回滚搜索（`search.ts` 纯搜索逻辑、`session.text()` 快照、`workspace` 搜索状态/60ms 防抖/`searchSeq` 防 stale/焦点切换与关闭清理/关闭归还焦点、`ui/TextField.tsx`、`SearchOverlay.tsx` 右上浮层与命中行预览、`StatusBar` 同步计数、`mod+f`、en/zh-CN、compact），特性 13 命令块 UI 与粘贴保护（每窗格覆盖式命令块抽屉 `BlocksPanel.tsx` + `blockView.ts`：块卡状态点/短标题/退出码·耗时/输出预览、Copy/Copy output/Rerun/Explain failure 引导态、`blocksRevision` 80ms 节流与 `recentBlocks` 只物化最新 50 块、`activeState` 免物化、`term-ghost`/`term-brand` Button、图标 blocks/copy/rerun/sparkles；多行粘贴确认浮层 `PasteConfirm.tsx`：`mod+v` 条件绑定与右键菜单走 `requestPaste`，含换行弹确认层（行数/首行预览/Cancel/Paste，Enter 确认 Esc 取消，确认期间 Terminal readOnly），单行直贴；en/zh-CN、compact），以及特性 19 CRT 主题族与光标收口（`crt.ts` 导出 `crtThemeOverrides`（amber/ice `term` + `ansi-0..15`，`term === ansi-0`）与 `crtCursorSpec`（身份槽 phosphor `ansi-2` / amber `ansi-3` / ice `ansi-6` + 原生 blink，`TerminalScreen` 经 accessor 绑定 `cursorClass`/`cursorBlink`）；chrome 重映射因 tokens 无 amber/ice 值、光标形状/自定义动画因 NSH 无 API 而记为后续项），并完成 security/design reviewer 修复（`safeText.ts` 净化块卡/粘贴文本、块重跑改为 `PasteConfirm` 重跑确认并拒绝多行/控制/bidi/零宽命令、`Button` `text-on-accent`、`Menu` 去除写死 `ease-out`、块卡间距对齐原型、块抽屉按钮 `selected` + label 切换）以及 perf-reviewer 修复（块卡标题/预览/命令有界扫描展示、BlockStore 稳定对象缓存、TextField 小 chunk 合并、搜索逐行扫描与 `searchLines` 缓存、重跑预览 4096 上限、发送队列满时重试背压）与 code-reviewer 16 项修复（bash 集成顺序/数组兼容与失败重试、浮层互斥与延后焦点归还、`encodePaste` 不可见标记与代理对裁切、搜索正则 2 KiB/50ms 预算、退出后 send 停止重试、`visibleCount` 与 `50+` 计数、Rust rc fd chmod/非 UTF-8 重写）及定向复核 2 项追加修复（目录权限 `0755→0700`、ALM/U+2060–2064 不可见字符）；`nsh check` / `nsh build`（无 warning）/ `nsh test` **102 项（101 通过 + 1 跳过 release 延迟基准；12 Rust + 90 TS）**通过，`docs/screenshots/` 已维护当前版本 10 张 GTK 截图（light/dark/compact/zh-CN/amber/ice/split/search/blocks/paste-confirm，清洁 prompt/title；`current-blocks.png` 已按新间距重拍）。M2 Alpha B 已通过 PR #1 合并 `main`（`0100e7e`），合并后已删除 `feat/m2-alpha-b`（本地与远端）；按用户 2026-12-28 授权，后续直接在 `main` 上开发并默认合入 `main`；app id 仍为 `com.example.scanline`（待定案；其为本地 bundle 标识，与联网/局域网访问无关）。

## 里程碑基线

- **当前目标**：M2 Alpha B「Daily driver」——特性 10（标签+分屏）、11（回滚搜索）、12（命令块核心适配层）及命令块 UI/19（CRT 主题族+光标动画）；当前已完成特性 12 适配层（含 bash OSC 133 集成）、特性 10 标签+分屏、特性 11 回滚搜索、特性 13 命令块 UI/粘贴保护、特性 19 CRT 主题族/光标收口、security/design/perf reviewer 修复与 code-reviewer 16 项修复（11 的单次正则回溯与 12 的运行中块物化留作残余），已完成并提交推送（`57bda48`，code-reviewer 定向复核确认无阻塞问题），已通过 PR #1 合并 `main`（`0100e7e`）且分支已删除；下一步直接在 `main` 上进入 M3 Alpha C；M1 遗留 app id 定案（待用户）、字节精确 PTY 边界（已查证 `write_bytes` 为 Rust-only，待定）、M1 perf/design 复核（本轮已修 perf/design 遗留项并复跑）与 Windows 真机验收/打包延后到发布前。当前里程碑范围见 [feature-roadmap.md](feature-roadmap.md)；具体动作见 GTD。
- **后续路径**：M1 Alpha A「First light」→ M2 Alpha B「Daily driver」→ M3 Alpha C「AI surfaces」→ M4 Beta / MVP。

## 健康度 / 阻塞风险

- **[风险] NSH 内置模拟器能力边界部分确认**：源码审计 + `/tmp/nsh-terminal-spike` 实测确认 OSC 133 被忽略（已由应用层 tee + 解析器兜底，M2 已接 bash 集成与块适配层）、鼠标上报 1000/1002/1003/1006 无响应、resize 无 reflow、标题/响铃事件正常；TSX 无结构化网格/逐 cell 样式访问，`TerminalRef` 仅 `text()` 快照（无网格内高亮/滚动定位，回滚搜索以浮层预览行 + 状态条计数补偿），自定义 ANSI 配色（16 色 palette / 256 色 cube / 24-bit）经 web PNG 验证正常；`Terminal` 的 `scrollback` 在创建 emulator 时读取一次（`props.scrollback.get_untracked()`），因此配置修改的容量在下一次挂载生效而非当前会话即时截断（字体/字号/行高/主题即时生效）；鼠标与 reflow 需评估上游 issue #3701/PR、swap API 或原生组件逃生舱；Windows DirectWrite/连字与 Win32 交互已做文档确认，真实行为与连字默认表现延后到发布前 Windows 实机确认。
- **[风险] OSC 133 块为带内不可信内容**：任何程序输出都可伪造 A/B/C/D 标记与退出码。`BlockStore` 做了状态机校验、退出码 0–255 限制、会话级 `maxTotalChars` 4 MiB 预算与淘汰最旧块；`buildBlockContext` 显式 `untrusted: true` 并裁剪 command/output。残余：无会话不可猜测 nonce、块输出未脱敏（AI 特性接入前处理），块内容不得作为审批/审计/执行决策的权威证据；zsh/PowerShell 集成尚未做。
- **[风险] NSH Terminal + PTY/ConPTY 接线部分验证**：Linux 已验证 `libc::openpty` PTY ↔ Terminal `write_bytes`/`onData`/`onResize`、非法/分段 UTF-8；`portable-pty 0.9.0` 独立尖刺 2/2 通过；M1 `app/` 中的 `Pty` 已按 reviewer 结论硬化（4 MiB 有界缓冲 + 背压、64 KiB 输出分块、环境白名单 + `env_clear`、有界输入队列 + writer 线程 + 非阻塞 `write`、Unix 进程组 SIGKILL 清理、关闭唤醒与幂等 close、异步 `next_output`/`wait_exit`、7 个 Rust 单测）并用真实 shell 端到端通过（5 项 App 测试）；TSX `<Terminal>` + `Pty` 端到端通过（流式 `TextDecoder` + `ref.write(string)`、`onData`、`onResize`）。字节精确边界已查证：NSH `TerminalApi::write_bytes` 为 Rust-only（nsh.dev terminal 文档标 *(Rust)*，issue #3140 明确不改 JS/TS `TerminalRef`），TSX 仅 `write(string)`，流式 `TextDecoder` 对跨 chunk UTF-8 正确、仅非法 UTF-8 变 U+FFFD；是否走 Rust 侧接线或向上游提 raw bytes API 待定；ConPTY Windows 实机验收延后到发布前。
- **[风险] M1 UI 与设计权威的已知偏差**：`light.term #0C0C0E` 与 `light.ansi-0 #0A0A0C` 在 tokens/design_spec 中不一致；`on-accent #FFFFFF` 在 light `primary`/`danger` 上低于 4.5:1；`--text-*--line-height` tokens 已声明但 class 未消费；回滚搜索浮层按规格文字锚定右上（原型 CSS 为底部右），原型 brand 40% 边框/阴影/8px 输入框半径无 token 映射（应用用 `sep-strong`/无阴影/`r-seg` 10px），且 NSH Terminal 无网格内高亮/滚动定位；命令块抽屉替代规格 §4 的网格内块流（NSH Terminal 单一网格无逐 cell 访问），抽屉/遮罩无原型 token（`bg-elevated`+`sep-strong`；遮罩 `token("term")` 0.45 替代 `#000` 0.45，无阴影），输出预览用 TS 2 行/240 字符截断替代 `-webkit-line-clamp`；CRT 主题族按 §7.3 应同时重映射 chrome（`c-primary`/`c-brand`/扫描线），但 tokens 仅有 amber/ice 的 `bg-term` 与 ANSI 0–15 值，chrome 保持常量、扫描线属特性 23；NSH `Terminal` 无光标形状/自定义动画 API（仅原生 blink + reduced motion），设置页光标样式三段与 `Theme.cursor_anim` 推迟。界面文案已支持多语言（en / zh-CN，`locales/app.yml` + `t()`，跟随系统语言）与响应式（`horizontalSizeClass` compact <600pt 隐藏副标题/PID/主题标签）；其余偏差需产品/设计裁决，记录于 `app/DESIGN.md`。
- **[风险] 插件体系底层部分验证**：Cordis 4.0.0-rc.16 核心在 NSH QuickJS 下通过 service/inject/events/effects/disposer 最小验证；`nshpkg` 自签包发布/校验、篡改与错误 root 拒绝、capability 拒绝已验证；官方 Extension 宿主路径 Linux 已验证（`/tmp/nsh-host-ext-spike`，Rust `Headless` 2/2）：`Extensions.activate(api)` + 自建 UI slot/命令 registry/disposer、安装/升级/失败回滚/多插件隔离/卸载、capability ceiling 拒绝、重启 `updates::extensions_to_run` 后 `current.nshpkg` 以 `@running` 激活；证实扩展运行时共享宿主 `Access`（扩展声明 capability 仅安装期 ceiling），同 VM 无每插件沙箱已按签名信任模型接受（更强隔离列为可选增强）。余下工程项转开发准备：宿主注册表资源限制与 owner id 伪造边界、正式宿主 `${dataDir}`/`support_dir` 对接；Windows 目标宿主行为延后到发布前。
- **[风险] 渲染能力部分验证**：Linux web PNG 像素已验证自定义 ANSI 配色（16 色 `palette` 索引覆盖、256 色 cube、24-bit 原值、默认前景/背景/光标；见 2026-12-27 changelog）；文档已确认 Windows 由 Win32 + Direct2D + DirectWrite（Windows 10 1809+）绘制、DirectWrite 支持 OpenType 高级排版，Terminal 无连字/font-feature prop 且未应用 `font_feature_settings`；连字默认表现与 Windows 真平台呈现延后到发布前实机确认；TUI `nsh-tui-cells` 颜色字段仅为近似命名/属性，精确配色需用 web PNG 或真平台截图。
- **[风险] Linux 无头开发机磁盘需持续监控**：根分区 59G，当前余约 10G（83%）；Rust 共享构建缓存 `~/.cargo/targets/shared-deps` 约 13G（含 GTK dev host 构建）、`~/.cargo/registry` 约 435M；后续编译前需检查余量并按需清理。`9router` 的 compose 文件与 4.3M 数据目录仍保留在 `/home/deploy/docker/9router`。
- **[风险] 输入延迟基线仅覆盖 Linux 无头开发宿主**：release 原生 `Pty` 基准 `keystroke_echo` p50 ≈ 0.043ms / p99 ≈ 0.072ms、`shell_builtin_roundtrip` p50 ≈ 0.064ms / p99 ≈ 0.110ms（200 样本）；TSX 管线（QuickJS debug，`OutputPipeline` 含块解析与粘贴跟踪）最近一次实测 echo_p50 ≈ 0.26ms / p99 ≈ 1.09ms、command_p50 ≈ 0.62ms / p99 ≈ 1.08ms、4 KiB chunk64_p50 ≈ 3.73ms / p99 ≈ 3.85ms，并设 p50/p99 回归门禁（3/15、6/25、6/25ms）；未测显示帧绘制（按 60Hz 一帧上限 ≈ 16.7ms 参考）与 Windows ConPTY/DirectWrite 真机数据（发布前实测），不能作为 Windows 性能验收证据。
- **[风险] Windows 真机实测延后**：本机无法运行 `--target windows`；按 2026-12-27 用户裁决，ConPTY、DirectWrite/连字、Win32 交互、性能与目标宿主行为真机实测延后到发布前再议细节（见 [gtd/waiting.md](gtd/waiting.md)），不阻塞当前开发；发布前需预留真机验证窗口（出包可行性不单列验证，市场已验证）。
- **[状态] M1 终端壳层第一片与 P0 余项已落地并合并 `main`（`e64ab0d`）；M2 Alpha B 已合并 `main`（`0100e7e`，PR #1）且分支已删除，后续默认在 `main` 直接开发**：M2 已落命令块适配层（`blocks.ts`/`pump.ts`，OSC 133 解析、BlockStore 预算/状态机、AI 上下文 `untrusted` 裁剪）、bash OSC 133 集成（`shell.ts` + Rust `ShellIntegration.writeBashRc` 私有原子写 rc）、M1 遗留 perf/design 修复与 security 加固、特性 10 标签 + 分屏（`layout.ts`/`session.ts`/`workspace.ts`、`DockArea`、镜像/合并、4 窗格上限、快捷键、`Menu.tsx`、i18n/compact、图标 plus/split/close）、特性 11 回滚搜索（`search.ts`、`session.text()`、`workspace` 搜索状态/防抖/清理/焦点归还、`ui/TextField.tsx`、`SearchOverlay.tsx`、`StatusBar` 计数、`mod+f`、图标 search/chevron-up/chevron-down）、特性 13 命令块 UI/粘贴保护（`blockView.ts`、`BlocksPanel.tsx`、`PasteConfirm.tsx`、`blocks.ts` revision/recentBlocks/activeState、`session.ts` blocksRevision/pasteText/recentBlocks/canRerun/rerun、`workspace.ts` 块抽屉与粘贴确认状态、`TerminalScreen` mod+v/readOnly/浮层/工具栏按钮、`ui/Button` term-ghost/term-brand、图标 blocks/copy/rerun/sparkles）与特性 19 CRT 主题族/光标（`crt.ts` `crtThemeOverrides`/`crtCursorSpec`、`TerminalScreen` 身份槽 `cursorClass` + `cursorBlink` accessor、`Crt.test.tsx`）以及 security/design reviewer 修复（`safeText.ts` 净化显示/复制文本、`PasteConfirm` 重跑确认态展示净化命令并拒绝多行/控制/bidi/零宽命令、`Button` `text-on-accent`、`Menu` 默认缓动、块卡间距对齐原型、块抽屉按钮 `selected` + `blocks.close` label）与 perf-reviewer 修复（有界块展示、稳定对象缓存、搜索逐行扫描/缓存、重跑预览 4096 上限、发送队列背压重试）与 code-reviewer 修复（`BASH_INTEGRATION_RC` D→用户钩子→A 且兼容数组、`createBashRcLoader` 失败重试、`encodePaste` 不可见标记、`clipTextEnd`/`clipTextRange`、搜索正则 2 KiB/50ms 预算、`requestPaste`/搜索互斥、`scheduleRefocus` 延后焦点、非焦点关窗格保留焦点、退出后 send 停止重试、`BlocksPanel` `50+` 计数、Rust fd chmod/非 UTF-8 重写）及定向复核追加修复（目录权限精确收紧到 0700、补 ALM/U+2060–2064）；共 102 项测试（101 通过 + 1 跳过基准；12 Rust + 90 TS）；`docs/screenshots/` 已刷新为十张当前版本截图（light/dark/compact/zh-CN/amber/ice/split/search/blocks/paste-confirm；`current-blocks.png` 随间距改动重拍）；残余风险：mirror 新视图不回放历史、搜索无网格内高亮/滚动定位且为快照语义、窗格拖拽/交换等操作推迟、命令块抽屉非 §4 网格内块流（块详情/历史/AI 解释真实回答待后续）、平台直接粘贴事件（`onPaste` 缺失）绕过多行确认、重跑保留 prompt 已有半截输入且 OSC 133 无法证明前台进程空闲（依赖确认门槛）、搜索正则模式单次 `exec` 回溯仍不可中断（已加 2 KiB 行上限与 50ms 行间预算）、抽屉打开时运行中块 80ms 仍物化完整 output（256 KiB 上限）、`LatencyFixture` 未覆盖抽屉/搜索/大粘贴回归门禁、`send` 队列长期不消费约 4s 后放弃、`pasteSummary` 1 MiB 扫描上限、`crt.ts` 调色板手工镜像 tokens.json、CRT chrome 无 amber/ice token 未重映射、NSH 无光标形状/自定义动画 API（仅原生 blink + reduced motion）、括号粘贴跟踪仍独立于 NSH 模拟器、同 VM 扩展共享 `Access` 须宿主授权/审计、原生 `Pty` 尚无宿主授权/审计边界、选中即复制与剪贴板无大小上限、OSC 133 无 nonce（AI 上下文接入前仍需脱敏策略）、Windows Job Object 待发布前、signal 退出码显示、web/TUI 不支持原生 PTY crate、zsh/PowerShell 集成与部分 Windows/边界测试待补；M2 Alpha B 已通过 PR #1 合并 `main`（`0100e7e`）并删除 `feat/m2-alpha-b`；按用户 2026-12-28 授权，后续直接在 `main` 上开发并默认合入；app id 仍为占位 `com.example.scanline` 待定案；设计权威偏差见上。

## 当前 UI 截图

最新版本（2026-12-28，Linux GTK 开发宿主；清洁 prompt `scanline$` 与标题 `Scanline`；说明与刷新方式见 [screenshots/README.md](screenshots/README.md)）：

![Light](screenshots/current-light.png)

![Dark](screenshots/current-dark.png)

![Compact](screenshots/current-compact.png)

![zh-CN](screenshots/current-zh-CN.png)

![Amber CRT](screenshots/current-amber.png)

![Ice CRT](screenshots/current-ice.png)

![Tabs and split panes](screenshots/current-split.png)

![Scrollback search](screenshots/current-search.png)

![Command blocks drawer](screenshots/current-blocks.png)

![Paste confirmation](screenshots/current-paste-confirm.png)

## 当前焦点

- Harness、ADR 0001、官方 `nsh` skill 与 `dev-loop` 验证循环已落地；Linux 无头工具链（GTK4 / Xvfb / clang / Rust / `huacnlee/cargo`）已补全，TSX、mixed、GTK headless 回路已验证；M0 技术验证与 ADR 0002 已收尾（证据见 changelog）。M1 终端壳层第一片与 P0 余项已合并 `main`（`e64ab0d`）；M2 Alpha B 已通过 PR #1 合并 `main`（`0100e7e`）并删除 `feat/m2-alpha-b`：已完成命令块核心适配层、bash OSC 133 集成、security 加固、perf/design 遗留修复、特性 10 标签+分屏、特性 11 回滚搜索、特性 13 命令块 UI/粘贴保护、特性 19 CRT 主题族/光标、security/design reviewer 修复、perf-reviewer 修复与 code-reviewer 修复（102 项测试：101 通过 + 1 跳过；十张 GTK 截图已刷新，块图已按新间距重拍）；按用户 2026-12-28 授权直接在 `main` 上开发并默认合入 `main`，下一步进入 M3 Alpha C；app id 定案、字节精确 PTY 边界与 Windows 真机项待用户/发布前；具体动作见 GTD。
- 优先级：M0 三项核心裁决的 Linux 验证已完成；当前推进 M2 Alpha B 剩余特性，按用户要求不间断推进里程碑，Windows 真机项发布前再议。
- 远程桌面（IronRDP）排期**待定**，不列入当前 v1.0 强制清单。

## 指引

- 具体待办：`docs/gtd/next-actions.md`
- 架构裁决：[decisions/0001-plugin-architecture.md](decisions/0001-plugin-architecture.md)
- 里程碑定义：`docs/feature-roadmap.md`
- 最近变更：`docs/changelog.md`
