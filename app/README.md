# Scanline

Scanline 的 NSH mixed 应用：TSX 负责界面与交互，`ext/scanline-native` 的 Rust nshm 提供本地 PTY 桥接
（`Pty` 类，基于 `portable-pty`）。设计规范与 token 映射见 [DESIGN.md](DESIGN.md)。

## 结构

```text
App.tsx                 入口（隐藏系统标题栏的 Window + TerminalScreen）
theme.json              Scanline 语义 token（light/dark、ANSI 16 色、字号/圆角/动效）
locales/app.yml         翻译（rust-i18n `_version: 2`，当前 en / zh-CN）
DESIGN.md               应用侧设计标准、组件表、motion inventory 与收尾清单
ui/                     ui 层：Icon / Button / IconButton / Menu / TextField / Surface / TitleBar（桌面标题栏）/ StatusBar / platform.ts（Android 移动容器判定与 chromeInsets）
settings/               scanline.toml：解析校验、键位集默认/vi 预设与局部写回（config.ts）、轮询热重载（watcher.ts）与运行时（runtime.ts，热重载 + 原子保存）
kernel/                 插件宿主内核（M4 特性 29）：registry.ts（PluginKernel：owner ledger、commands/themes/ui slot/events/settings/diagnostics、资源上限、disposer/替换回滚）、composition.ts（CompositionKernel：Cordis 语义 effects/services/inject/typed events）、authorization.ts（AuthorizationKernel：业务授权策略、默认拒绝、决策审计环）、namespaces.ts（NamespaceHost：sessions/blocks/trust/audit 与 terminals/transports/ai/plugins 只读状态授权命名空间，以及 terminals.exec/blocks.rerun 经审批与信任审计的执行请求命名空间、trust.requestRule 经宿主确认浮层与信任审计的规则请求命名空间、terminals.write 终端写入请求命名空间、sessions.create/close 会话创建与关闭请求命名空间、blocks.delete 块删除请求命名空间、ai.explain AI 解释请求命名空间、transports.requestRule 隧道规则请求命名空间）、nshExtensions.ts（NshExtensionLoader：NSH Extensions 磁盘加载、运行期安装/卸载、启停与安全模式）、manager.ts（ExtensionManager：扩展目录、enable/disable/reload/remove、安全模式）、extensionControl.ts（ExtensionControl：host 模块与 NSH 包的统一状态/启停/安装/安全模式控制面）、uiSlots.ts（状态栏声明式 UI slot 读取/净化与命令执行）、hostApi.ts（冻结的共享 ExtensionApi、LifecycleGate 串行化/重入拒绝、PluginHost 与组合内核/授权内核共享生命周期）、profile.ts（Profile/Bundle/Layer 分层组合：base → user → workspace 有序层叠加、字段级覆盖、重复/未声明扩展冲突诊断与有界组合诊断报告导出）
terminal/               TerminalScreen（真实 shell/PTY/粘贴与复制/CRT 主题、活动栏或移动 Tab Bar/视图切换、移动应用栏与键位栏、FAB、agent pane/radar/tab 进度集成）、ActivityRail.tsx（48px 应用级活动栏 + 共用同一导航单源的移动底部 Tab Bar）、MobileAppBar.tsx（Android 56px 应用栏：标题、设置返回、会话抽屉、窗格/分屏菜单）、MobileKeyBar.tsx（34px 触控键位栏与粘滞 Ctrl 的字节映射，默认九键 + 19 键符号表）、KeybarEditor.tsx（Android §7.6 键位集编辑器 push 页：预设/实时预览/移除/拖拽排序/添加/12 槽上限/保存反馈）、transport.ts（TerminalTransport 接缝：原生 PtyTransport / Web 降级 WebTerminalTransport）、HistoryView.tsx（跨会话块历史视图，含持久化记录与存储失败警示）、historyStore.ts（块历史持久化模型：最多 100 条、单块 output 4096 字符、512 KiB 上限、不可信 JSON 字段校验、NSH Storage 后端）、HostsView.tsx（主机库引导态）、SettingsView.tsx（设置：桌面双栏分组导航 + 组内容，移动端组列表 + push 详情，外观组主题创建/导入/编辑与警告横幅）、ThemeEditor.tsx（根层主题编辑器浮层：实时预览/名称/背景与 15 ANSI 色/强调色/光标槽/删除确认）、themeImport.ts（主题文件解析：`.itermcolors`/Xresources/JSON，64 KiB 字节上限与严格校验）、themeStorage.ts（自定义主题存储模型：最多 8 条/32 KiB UTF-8、id 净化、NSH Storage 或注入持久化、读取-修改合并与串行写）、layout.ts（DockArea 纯函数布局）、session.ts（单 PTY 多视图会话）、workspace.ts（标签/分屏/焦点模型、搜索状态、块抽屉/粘贴/重跑确认状态、ghost 与命令面板状态、审批/白名单/审计/信任视图状态、终端写入请求状态、会话关闭请求状态、关闭运行中确认状态、组合诊断报告导出、agent 状态/inline 审批/radar 状态、应用视图与历史条目）、search.ts（回滚搜索纯逻辑）、fuzzy.ts（命令面板模糊匹配/评分/高亮分段纯逻辑）、sessionEntry.ts（共享会话行图标与标签，供 MobileAppBar 与 Palette 复用）、SearchOverlay.tsx（搜索浮层）、paste.ts、safeText.ts（不可信文本净化与重跑校验）、pump.ts、blocks.ts、blockView.ts（块卡纯函数）、BlocksPanel.tsx（命令块抽屉，含五态筛选与运行块进度）、BlockAiExplain.tsx（块内 AI 解释与修复入口）、BlockDetail.tsx（块详情与审计时间线）、ApprovalOverlay.tsx（执行审批浮层）、TrustRuleOverlay.tsx（扩展白名单规则请求确认浮层）、TerminalWriteOverlay.tsx（扩展终端写入请求确认浮层）、SessionCloseOverlay.tsx（扩展会话关闭请求确认浮层）、CloseConfirmOverlay.tsx（本地关闭运行中终端确认浮层：前台子进程/运行中块/程序状态 working 时先确认）、AiExplainOverlay.tsx（扩展 AI 解释请求确认浮层）、TrustRules.tsx（信任规则 push 视图）、TrustToast.tsx（信任操作 toast）、trust.ts（规则校验/匹配/影响分析/审计序列化纯逻辑）、trustStorage.ts（信任持久化后端：原生 TrustStore / Web NSH Storage，按平台选择并校验文件名）、trustText.ts（信任 UI 文案辅助）、agent.ts（五态协议与 OSC 9;4 / 1337;Scanline 解析、agent 状态辅助纯逻辑）、AgentPane.tsx（agent 分屏窗格）、AgentRadar.tsx（Agent 活动板浮层）、PasteConfirm.tsx（多行粘贴与重跑确认）、Palette.tsx / commands.ts（Ctrl+K 命令面板与第一方命令目录；命令由 `core` 经公开 commands API 注册；模糊匹配、高亮、Tab 切换）、inputLine.ts（提示符输入行/历史跟踪）、aiErrorText.ts、shell.ts、crt.ts（核心 CRT 主题定义、palette/光标规格与 applyThemeInfo）、AiFixture.tsx（M3 UI 测试夹具）、TrustFixture.tsx（M4 特性 20 UI 测试夹具）、AgentFixture.tsx（M4 特性 21 UI 测试夹具）、GestureFixture.tsx（Android §7.6 手势夹具，暴露字号档位）、PluginExecFixture.tsx（特性 29 扩展执行/规则/终端写入/会话关闭/块删除/AI 解释请求夹具）、Crt.test.tsx 与测试夹具
ai/                     BYOK AI 客户端：client.ts（provider 解析、端点/密钥校验、请求构建、有界流式响应与错误映射）、prompts.ts（解释/修复/ghost/自然语言提示与命令提取）
assets/icons/           SVG 图标（经 ui/Icon 以语义 tone 着色）
ext/scanline-native/    Rust nshm：Pty（spawn / nextOutput / waitExit / write / resize / close / shellInForeground；wasm32 构建切到等 API 的 pty_web.rs 降级桩）、ShellIntegration（安全写 bash rc；wasm 无文件系统返回 null）、TrustStore（异步原子持久化信任规则与审计；wasm 返回 null，浏览器端改由 terminal/trustStorage.ts 经 NSH Storage）、fs_private 共享私有文件辅助与延迟基准
.visual/Capture.test.tsx  docs/screenshots/ 当前截图的采集脚本（隐藏目录，默认 nsh test 不发现）；.visual/M3App.tsx 为命令面板/ghost/AI 解释/块详情截图入口，ApprovalApp.tsx / TrustRulesApp.tsx 为审批/规则截图入口，TrustRuleApprovalApp.tsx / TerminalWriteApp.tsx 为规则请求/终端写入确认截图入口，BlockDeleteApp.tsx / AiExplainApp.tsx 为块删除/AI 解释请求确认截图入口，SettingsAboutApp.tsx 为设置 About 诊断导出截图入口，AgentPaneApp.tsx / AgentRadarApp.tsx 为 agent 窗格/活动板截图入口；.visual/WebCapture.test.tsx 为 Web 目标截图入口
```

`nsh.json` 通过 `"dependencies": { "scanline-native": { "path": "ext/scanline-native" } }` 引入本地 crate，
通过 `"theme": "theme.json"` 引入主题；`nsh` 会把 Rust 导出声明生成到 `.nsh/types/scanline-native.d.ts`，
并在存在 `locales/` 时生成 `.nsh/types/nsh/translations.d.ts`。

## 常用命令

先让 Rust 工具链接入当前 shell（`huacnlee/cargo` 的 `cargo` 在 `~/.cargo/bin`）。本机 rustc 1.101.0 损坏时使用旁路修复工具链：

```sh
. "$HOME/.cargo/env"
export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$PATH"
nsh check                    # cargo check + TypeScript 类型检查（唯一类型门）
nsh build                    # 打包 App.tsx；unknown class / 未文档化导出会告警
nsh test                     # Rust 单测 + *.test.tsx（headless）全量
./test-tier.sh fast [file]   # 快速档（开发迭代默认）：nsh check + 纯逻辑/无界面测试，约 10 秒；可附目标 UI 测试文件
./test-tier.sh normal        # 正常档（提交前）：nsh check + nsh build + 全量 nsh test
./test-tier.sh robust        # 稳健档（里程碑出口/发布前）：normal + --retry 1 + GTK 截图采集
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

配置文件位于应用数据目录 `<dataDir>/scanline.toml`（`nsh.json` 的 `fs` capability 授权 `fs.read` 与 `fs.write` `${dataDir}`；写入仅由宿主 `settings/runtime.ts` 的 `saveKeybarConfig` 发起，先校验再经同目录临时文件 + 原子 rename 落盘；当前尚未加载同 VM 扩展，接入前按 ADR 0002 做宿主业务授权/审计）。
文件可选；缺失时使用 `theme.json` 默认值。支持扁平 key 或分组表（任选一种），未知 key/表被忽略（前向兼容）：

```toml
# 扁平写法
theme = "phosphor"        # 主题 id：小写字母开头，仅字母/数字/连字符，最长 32；内置 phosphor/amber/ice，扩展主题用注册 id
scanlines = true          # CRT 扫描线叠层（默认 true；false = 纯净渲染）
font_family = "JetBrains Mono"
font_size = 13            # 6..72
line_height = 18          # 8..96；小于字号时运行时取字号
scrollback = 1000         # 0..100000，0 表示不留回滚
```

```toml
# 等价分组写法
[appearance]
theme = "amber"
scanlines = false

[terminal]
font_family = "JetBrains Mono"
font_size = 13
line_height = 18
scrollback = 1000

# 移动端触控键位栏（Android §7.6；默认 9 键全显示）
[keybar]
visible = true             # false 时隐藏键位栏，终端与 FAB 使用腾出的空间
keys = ["esc", "ctrl", "tab", "left", "up", "down", "right", "minus", "pipe"]
                            # 最多 12 项；允许顺序调整/子集，id 不可重复，未知 id 报错

# BYOK AI（密钥只写环境变量名，不写进配置文件）
[ai]
provider = "ollama"        # ollama | openai | anthropic
model = "llama3.2"
# endpoint = "http://localhost:11434"  # 可选；仅 loopback 或该 provider 官方 host（且须在 nsh.json 能力清单内）
# api_key_env = "OPENAI_API_KEY"       # 必须与 provider 匹配
ghost_completion = true
explain = true
timeout_ms = 20000          # 1000..120000

# 命令面板片段（可选；命令必须单行，最多 50 个）
[snippets.logs]
name = "Tail app logs"
command = "tail -n {{lines}} app.log"
lines = "100"              # 其他标识符 key 即该参数的默认值

# 需要给 name/command 这类参数名提供默认值时，用 defaults 子表：
[snippets.run]
name = "Run helper"
command = "echo {{command}} {{name}}"
[snippets.run.defaults]
command = "ls -la"
name = "alice"
```

- 轮询周期 1000ms；保存后自动生效，不重启会话：字体/字号/行高、主题（经宿主主题注册表解析，未知 id 回退 phosphor）与 `scanlines` 即时应用到当前终端，
  滚动缓冲容量由 NSH `Terminal` 在创建 emulator 时读取一次，因此 `scrollback` 变更在下一次终端挂载生效
  （当前会话不被中断）。`scanlines` 为布尔值（扁平 key 或 `[appearance]` 下均可），非 true/false 报错并保留上一份有效配置。
- 解析/校验错误不会应用：保留上一份有效配置，错误经 `console.warn` 输出并在 `appConfigErrors` 暴露；修好后自动恢复；读取错误恢复后即使文件内容未变也会重新解析并清除旧错误。
- 文件防护：只接受常规文件（拒绝符号链接、目录等），最大 64 KiB；解析限制 2000 行（不计末尾换行产生的空行）、单行 4096 字符、最多显示 50 条错误；错误消息中的不可信值（含未知转义）经统一清洗并截断到 64 字符，清理控制字符/bidi/零宽字符。字体家族拒绝 C0/C1 控制、bidi、零宽与行/段分隔符。
- 字体/行高/滚动缓冲未配置（`null`）时回退到 `theme.json` 的 `term-font-size` / `term-line-height` / `scrollback-default`。
- 键位集配置：`[keybar]` 的 `visible`（布尔，默认 `true`）与 `keys`（字符串数组，1..12 项、去重，键 id 取 `KEYBAR_KEY_IDS`：`esc`/`ctrl`/`tab`/`left`/`up`/`down`/`right`/`minus`/`pipe`/`h`/`j`/`k`/`l`/`colon`/`slash`/`home`/`end`/`pgup`/`pgdn`）；默认九键 `DEFAULT_KEYBAR_KEYS`，vi 预设 `VI_KEYBAR_KEYS`（`esc`/`ctrl`/`tab`/`h`/`j`/`k`/`l`/`colon`/`minus`/`pipe`，10 键）；`keybarPresetFor(keys)` 按顺序严格匹配默认/vi，否则为 custom。单行数组，不支持多行数组与嵌套数组，错误按 `keybar.visible`/`keybar.keys` 报行号并保留上一份有效配置。`MobileKeyBar` 按配置顺序渲染键帽、丢弃未知 id，空选择回退默认九键；`visible = false` 时隐藏键位栏（终端区与 FAB 占满原高度）。桌面端忽略该小节；`updateKeybarToml` + `saveKeybarConfig` 提供局部写回与校验（保留其他行/注释/表、CRLF/BOM、拒绝符号链接/非普通文件/超 64 KiB、解析预检、并发保存串行化、成功后即时更新 `appConfig`）。键位集编辑器（`KeybarEditor`）可从移动键位栏长按或设置›终端「键位集」行进入：预设三档、实时预览、移除（至少保留 1 键）、拖拽排序、符号面板添加（上限 12 键）、保存经 `workspace.saveKeybar` 写回并显示成功/失败反馈。
- 用户 profile 层：`[profile.user] disabled = [...]`（单行字符串数组，可为空，最多 32 个 owner id、去重、`isValidOwnerId` 校验；未知 key 保留）；解析为 `profileUser.disabled`，`mergeConfig` 克隆数组；`updateProfileToml` + `saveProfileUser` 局部写回（保留其他行/注释/表、CRLF/BOM，写前解析预检、并发保存串行化、成功后即时更新 `appConfig`）。冷启动经 `configReady()` 等待首次配置读取应用后再调用 `workspace.configure` 与 `startNshExtensions`，启动前经 `NshExtensionLoader.presetDisabled` 预置禁用列表，被禁用的 NSH 包不会在激活阶段准入或激活；运行期 `extensionControl` 状态显示为 `disabled`，组合诊断报告的 user 层反映该禁用。插件管理页 Enable/Disable 经 `workspace.setExtensionEnabled(id, enabled)` 把选择持久化为排序后的 `profileUser.disabled` 并立即生效（重新启用被禁用的 NSH 包会清除持久化项并沿用 loader 的重启提示；移除扩展经 `workspace.removeExtension` 清理对应 profile 项）；写入失败经 `profileStorageFailed` 显示警告条（`settings.pluginProfileWarning`），内存中的切换保持到重启，配置重新与内存选择一致时清除；运行期配置变化经串行化的调和循环收敛到最新禁用列表。
- AI 配置：`provider` 为空是引导态（UI 提示如何配置，不发请求）；设置 `provider` 后 `model` 必填；`anthropic` 必须有 `api_key_env`。`api_key_env` 只能取 `AI_KEY_ENV_NAMES` 且必须与 provider 匹配（`OLLAMA_API_KEY`/`SCANLINE_OLLAMA_API_KEY`、`OPENAI_API_KEY`/`SCANLINE_OPENAI_API_KEY`、`ANTHROPIC_API_KEY`/`SCANLINE_ANTHROPIC_API_KEY`），密钥本身只从 `nsh.json` 已授权的环境变量读取，不入库、不写配置、不回显。`endpoint` 仅接受 http/https、无 userinfo/query/fragment；loopback（`localhost` / `127.0.0.1` / `::1`）任意 provider 可用，远程仅允许该 provider 的官方 host（`api.openai.com` / `api.anthropic.com`，且须在 `nsh.json` 的 `capabilities.network.hosts` 内置白名单内）；自定义远程代理既不被接受，也不能仅靠改 `nsh.json` 放行（不使用 `*`）。交叉字段在 `parseConfigToml` 末尾校验（provider 与 endpoint 远程 host、provider 与 api_key_env）。
- 片段：`[snippets.<id>]` 最多 50 个，`id` 1..64 标识符字符且拒绝保留原型名（`__proto__` / `prototype` / `constructor`），`name` 1..128，`command` 1..512 单行可打印字符（可含 `{{param}}`，最多 20 个参数、参数名 ≤32 且拒绝保留原型名、默认值 ≤200；默认值只读 own 属性，不继承原型）。同一 section 内的其他标识符 key 是该参数的默认值；`name`/`command` 作为模板参数时，在 `[snippets.<id>.defaults]` 子表里写默认值（该表只含参数默认值，不允许 `name`/`command` 元数据覆盖）。未知字段忽略，非法模板/参数在解析期报错，不应用到运行配置。`TerminalScreen` 的默认 `snippets` 为空，测试夹具与 `M3App` 注入示例片段。

## CRT 主题族与光标（M2 特性 19）

- **扫描线滤镜（M4 特性 23）**：`terminal/crt.ts` 的 `scanlineOverlayGradient(shadowColor)` 生成原型
  `themes-tryon.html` `.scan` 同款 CSS：`repeating-linear-gradient(0deg, transparent 0 2px,
  color-mix(in srgb, <shadow-color> 16%, transparent) 2px 3px)`；`app/theme.json` 从 `tokens.json`
  语义项补入恒定 `shadow-color: #000000`（表现层无 raw 色值，叠层经 token 注入）。`TerminalPane` 在终端表面之上渲染
  `absolute inset-0`、`pointerEvents: "none"` 的叠层（`testID="scanlines-<panel>"`），受 `scanlines`
  配置控制（默认 `true`，`false` 为纯净渲染；热重载即时显示/隐藏，不重挂会话）。叠层位于焦点描边、
  ghost、搜索、抽屉与审批等浮层之下，不拦截点击/选择/输入。实现直接使用 NSH View 的
  `backgroundImage` 渐变（原生支持 `repeating-linear-gradient` 与 `color-mix()`），因此未走路线图原定的
  「桌面自定义渲染器组件原生逃生舱」——已记入 `app/DESIGN.md` 偏差；三套主题共用恒定 `shadow-color`
  （与原型一致，amber/ice chrome 重映射仍待 token）。`Crt.test.tsx` 覆盖渐变字符串。

- 主题注册表（特性 29）：核心 phosphor（`theme.json` 原样）/ amber / ice 由 `core` owner 经公开
  `themes.register` 注册（定义在 `terminal/crt.ts` 的 `CORE_CRT_THEME_DEFS`，label/hint 为 `() => t(key)`
  provider，amber/ice 带 16 色 palette 且 `ansi[0] === background`）；`PluginKernel` 校验 id/label/hint/
  accent/cursorSlot/palette（`#RRGGBB` 统一大写），纳入 owner/总量上限（每 owner 8、全局 32）与 trusted
  replace 恢复/回滚，`snapshot()` 含 `themes`。扩展可经 `api.themes.register(owner, def)` 贡献主题
  （label/hint 支持字符串、locale map 或 `() => string`，读取时净化截断，抛错回退 id）。
- 应用：`TerminalScreen` 从 `workspace.themeInfo(config().theme)` 解析（未知 id 回退 phosphor），经
  `applyThemeInfo` 将主题 palette 合并到 `theme.json`（`term` + `ansi-0..15`）后 `setTheme`；
  `SettingsView` 的主题选择器读取 `workspace.themeList()`（扩展主题动态出现并可持久化到 config），
  `StatusBar` 显示当前主题注册表标签（未注册时回退原始 id）。`crtThemeOverrides`/`crtCursorSpec`/
  `applyCrtTheme`/`crtPalette` 保留为核心主题辅助接口，`crtPalette` 为测试/截图数据源。
- 光标随主题族：`themeCursorSpec(info)`/`crtCursorSpec(theme)` 返回身份槽位（phosphor `ansi-2` / amber
  `ansi-3` / ice `ansi-6`）、对应 `bg-ansi-N` class 与 `blink: true`；`TerminalScreen` 将 class 绑定到
  `Terminal.cursorClass`、将 blink 绑定到 `cursorBlink`（NSH 在 reduced motion 下自动关闭闪烁），非焦点窗格
  仍为 `opacity-35`。
- 能力边界：设计规格 §7.3 要求主题族同时重映射 chrome（`c-primary`/`c-brand`/扫描线）、`bg-term` 与
  ANSI 0–15；但 `tokens.json`/`tokens.css` 仅提供 amber/ice 的 `bg-term` 与 ANSI 值，chrome 与扫描线
  （特性 23）暂无 amber/ice token，故应用保持 chrome 不变。NSH `Terminal` 无光标形状 API（仅聚焦块/非聚焦描边）
  且唯一动画是原生 blink（无自定义 keyframe 钩子），因此光标形状三段与 `Theme.cursor_anim` 自定义动画推迟；
  当前以原生 blink + reduced motion 覆盖光标动画。`Crt.test.tsx` 覆盖身份槽、覆盖表不变量与 `term === ansi-0`。
- 扩展主题限制：palette 只覆盖终端 surface 与 ANSI 16 色，不重映射 chrome/扫描线；`palette` 可省略（沿用
  `theme.json` 终端色），`cursorSlot` 省略时默认 2；持久化配置中的扩展主题若对应扩展未加载，则回退 phosphor。
- 自定义主题与导入（Nex 调研建议 4）：外观组的「创建主题」从当前主题色板起稿，打开根层 `ThemeEditorOverlay`
  （`terminal/ThemeEditor.tsx`，由 `workspace.themeEditorSeed` 持有、`TerminalScreen` 根层挂载；纳入
  `modalOpen`/`transientHostOverlayOpen`/`popPushView`/`handleBack`/`closePushViews`/`setView`/`dispose`，
  Android 返回与 Esc 先取消删除确认再关闭编辑器，打开期间拒绝全局审批与插件请求）。编辑器可改名称、背景色
  （ANSI 0 跟随背景）、ANSI 1–15、强调色（`brand`/`warning`/`primary`）与光标槽 0–15，实时预览包含强调色
  prompt、光标块、ANSI/256/真彩示例行、16 色板与扫描线叠层；compact 下输入框/选择/行/按钮为 44px 触控目标，
   名称输入框自动聚焦、Enter 提交。保存经 `workspace.saveCustomTheme` 以公开 `themes` 注册表注册（owner
  `scanline.themes`，非受信任替换、不出现在插件页），再由 `applyThemeChoice` 写回 `appearance.theme`；写配置
  失败在 Appearance 组显示 `settings-theme-apply-warning`。删除需内联确认（`themeEditorConfirmDelete`，
  `bg-danger/10` + warning 图标），删除当前主题回退 `phosphor`。
- 主题导入（`terminal/themeImport.ts`）：`Picker.pickFiles` 单选 `.itermcolors`/`.xresources`/`.xrdb`/`.json`/
  `.txt`/`.theme`（最大 64 KiB，按 UTF-8 字节先于解析校验）；支持 Scanline/嵌套 JSON、Windows Terminal 配色、
  iTerm2 plist 与 Xresources `color0..15`/`background`（`#RGB`/`rgb:`/X11 名称归一为大写 `#RRGGBB`，ANSI 0
  固定为背景），标签经 `sanitizeThemeLabel` 净化截断，空文件/不支持/不完整/非法/超大/无法读取分别报错并显示在
  外观组 `settings-theme-import-error` alert。解析成功只打开编辑器（`mode: "import"`）试穿，Save 后才注册并应用。
- 自定义主题持久化（`terminal/themeStorage.ts`）：最多 `MAX_CUSTOM_THEMES = KERNEL_LIMITS.themesPerOwner`（8）
  条、序列化 32 KiB UTF-8 上限；默认原生宿主与 Web 用 NSH `Storage`，无 dataDir 的 headless/测试运行退化为
  会话内存（可注入 `themePersistence`）。启动异步读取与启动期编辑合并（当前编辑优先、旧持久化同名 id 以新唯一
  id 保留、超限/冲突跳过并回写）；读取未完成前写入排队，读取失败后不再覆盖旧持久化并显示
  `settings-theme-storage-warning`；写入串行链，统一按 UTF-8 字节计数。
- 自定义主题测试与截图：`terminal/themeImport.test.ts` 7 项（颜色归一、标签净化、Scanline/嵌套/Windows Terminal
  JSON、iTerm2 plist、Xresources、空/超限/不支持/不完整/非法拒绝）；`terminal/themeStorage.test.ts` 8 项
  （校验规范化、id 派生、严格解析与上限、加载/保存/编辑/删除往返、校验错误与 8 条上限、同步/异步读写失败、
  异步读取与启动期编辑合并竞态）；`terminal/ThemeEditor.test.tsx` 6 项（创建/校验/编辑/删除与 Esc；JSON/
  plist/Xresources 导入试穿与错误；compact zh-CN 44px 触控与 Android 返回；存储失败与配置写失败警示；插件页
  隐藏内部主题 owner）。截图 `docs/screenshots/current-settings.png`（创建/导入行）与
  `docs/screenshots/current-theme-editor.png`（增强预览）；夹具 `ThemeEditorFixture.tsx`、
  `ThemeStoreErrorFixture.tsx`、`ThemeApplyErrorFixture.tsx`。

## 复制/粘贴与回滚缓冲

- 选中即复制：终端外层 `selectable` 在拖选结束且选区非空时调用 `Clipboard.writeText`。
- 粘贴触发：`mod+v`（`keymap`，搜索浮层打开时不安装，避免抢搜索框粘贴）与右键菜单（`onContextMenu` → `workspace.requestPaste`）
  都先读剪贴板并判定 `needsPasteConfirmation(text)`（含 `\r` 或 `\n` 即需确认）。单行内容直接经
  `encodePaste(text, bracketed)` 写入 PTY；多行内容弹出 `terminal/PasteConfirm.tsx` 确认浮层（设计规格 §4 粘贴保护）：
  显示行数（`pasteSummary` 扫描前 1 MiB，超出为下界）与首行预览（截断到 120 字符，并经 `safeText` 去除
  控制/双向/零宽字符与 BOM，截断使用不切断代理对的 `clipTextEnd`）、半透明 `term` 遮罩 0.45、
  `bg-elevated` 卡片（`sep-strong` 边框、`r-btn` 14px、`p-3`）、`role="alertdialog"` 本地化标签、取消（`secondary sm`）/
  粘贴（`primary sm`）按钮；Enter 确认、Esc 取消（均 `when:"always", overFocused`），浮层打开时该窗格 `Terminal`
  为 `readOnly`（防止误输入）；确认/取消后经 `scheduleRefocus` 在下一 tick 复查焦点/浮层状态后归还终端
  （避免与 `readOnly` 翻转或新浮层竞态）。`requestPaste` 在读取剪贴板前后都拒绝搜索浮层或已有确认层打开的
  状态，`rerunBlock` 在搜索打开时拒绝，确保浮层不重叠。确认后走 `session.pasteText`，括号粘贴模式下仍需 Enter
  才执行。同一浮层也承载命令块重跑确认（`confirmKind: "rerun"`，见下节）。
- 粘贴编码：`PasteModeTracker` 遵循 NSH 内置 vte 解析器状态机跟踪程序输出中的 DECSET 2004（CSI 数值参数，
  支持前导零与多参数如 `ESC[?2004;1h`/`ESC[?1;2004l`；OSC/DCS/SOS/PM/APC 字符串由 ESC 或 CAN/SUB 结束；RIS
  `ESC c` 复位）并支持跨 chunk；开启括号粘贴时外层包裹 `ESC[200~` / `ESC[201~`，剥离正文里伪造的标记；换行统一
  转为回车（`\r`），除 Tab/CR/LF 外的 C0/C1 控制字符（ESC、Ctrl-C、DEL 等）被丢弃，避免未启用括号粘贴时注入隐藏按键；
  bidi 覆盖/隔离/行分隔符、ALM（U+061C）、零宽字符、不可见运算符/word joiner（U+2060–2064）与 BOM 也经
  `stripInvisibleMarks` 剥离，与确认预览显示一致。
- 粘贴确认边界：输入经 `session.send` 按 16K 字符分块写入；Rust 输入队列短暂满时保留剩余尾部并每 4ms 重试（最多 1000 次），不再静默丢弃大粘贴尾部；`encodePaste` 在没有换行/`~`/控制字符时跳过对应整串扫描；`session.send` 在会话已退出/失败/停止时立即丢弃并清理重试定时器，不会在 shell 退出后继续重试。`session.pty` 仍为同 VM TSX 直接可用边界（安全授权见 PTY 边界）。NSH `Terminal` 没有 `onPaste` 钩子，平台直接注入的粘贴事件（测试 `app.paste()`、Edit → Paste、
  Shift+Insert、中键粘贴）绕过本确认；仅应用自己的 `mod+v` 与右键菜单受保护。
- 回滚缓冲：默认 1000 行（`scrollback-default`），配置可改容量（创建 emulator 时生效）。滚在底部时跟随新输出；
  向上滚动后停驻，不因后台输出跳回底部；滚回底部后显示期间到达的输出；输入命令时回到跟随状态。

## 标签与分屏

- 基于 `nsh/base` `DockArea`：受控布局由 `terminal/layout.ts`（纯函数）与 `terminal/workspace.ts`（会话/焦点
  模型）维护；`terminal/session.ts` 让一个 `TerminalSession` 拥有一个 PTY 并可被多个窗格（镜像）共享，
  切换标签或合并窗格不销毁会话；只有没有任何窗格引用时 `dispose()` 关闭 PTY，关闭最后一个面板会自动新建会话。
- 标签条：每窗格 38px 标签条，含终端图标、标题（OSC 标题或回退 `Terminal`/`终端`）、序号 1..9、以及镜像时的
  「Mirrored / 分屏」chip；标签条右侧为 `+`（新建标签）与分屏菜单（向右/向下分屏、向右/向下镜像、关闭窗格）；
  最多 4 个窗格，达到上限时分屏/镜像项禁用且快捷键不再新增。
- 快捷键（全部 `when: "always"` + `overFocused`，文本输入聚焦时也生效）：`mod+t` 新标签、`mod+\` 向右分屏、
  `mod+shift+\` 向下分屏、`mod+w` 关闭焦点窗格（多窗格时其标签合并到相邻窗格；单窗格时关闭焦点标签）、
  `ctrl+tab`/`ctrl+shift+tab` 切换标签、`alt+1..9` 选择焦点组内标签（仅多于 1 个标签时绑定）、
  `alt+方向键` 在窗格间移动焦点（仅多于 1 个窗格时绑定，避免单窗格吞掉 Alt 键）。
- 焦点窗格：1.5px 品牌色内描边（55% 不透明度），非焦点窗格光标降为 `opacity-35`；焦点视图尺寸驱动 PTY；
  点击/输入、快捷键或菜单操作都会更新焦点。
- 镜像限制：镜像窗格共享同一会话（输入到任一视图都会进入同一 PTY），新建镜像视图只同步挂载后的实时输出，
  不回放此前历史（NSH `Terminal` 无回放 API）。
- 响应式：窗口 < 600pt 时 `DockArea` 一次只显示一个窗格组（焦点所在组），焦点切换时切换显示；拉宽后恢复完整分屏。
- 关闭保护（Nex 调研建议 2）：关闭某个终端标签/窗格会销毁其会话时（该面板是该会话唯一窗格），若会话仍在
  运行且有活动工作——本地 PTY 的前台子进程（`closeActivity()` 经 `shellInForeground` 原生查询）、运行中
  OSC 133 块、上报的 `working`/`waiting-on-user` 程序状态——先弹出本地确认浮层（`CloseConfirmOverlay.tsx`，
  复用 `w-[560px]`/compact `w-full` 确认卡片壳，最多展示 120 字符的当前命令，无白名单与审计）；`Cancel`/Esc/
  Android 返回只关闭浮层并保留会话；`Close anyway` 直接关闭面板（最后一个面板自动新建会话）。空闲终端、
  镜像/多窗格合并（会话不销毁）、远程 transport（无法查询前台，仅依据运行块/程序状态）、合成无 pid 测试会话、
  隧道/SFTP/RDP 面板不弹确认；已批准的扩展 `sessions.close` 不再二次询问。
- 推迟项（未实现，勿误用）：窗格交换/移入标签/最佳适配/调整模式、拖拽标签与窗格、`Ctrl+A` 前缀序列、
  类型菜单、`Ctrl+K` chip、输入区/块流、粘贴确认、异步进度（agent 分屏见下一节特性 21）。

## 活动栏与视图（M4 设计补全）

- 结构（`terminal/ActivityRail.tsx`，设计规格 §3）：标题栏与状态栏之间的 48px 全高应用级导航（`--rail-w`），
  四项图标与移动端底部 Tab Bar 同名同图标同序：终端 / 主机库 / 块历史 / 设置（新增 `server`、`sliders`
  图标）。激活项 `bg-tint` + 主色图标，未激活 `ink-3`（最接近原型 `ink-4`，`theme.json` 无该 token），悬停
  `bg-tint`、键盘焦点环、120ms 背景/透明度过渡与 `active:scale-95`（reduced motion 关闭过渡与缩放）。每项为
  `nsh/base` Button，带可访问名称与 `selected` 状态。
- 视图切换（`workspace.setView`）：切换整个应用视图，终端工作区保持挂载（`visibility: hidden`，PTY 尺寸与
  会话输出不丢），终端 `readOnly`；非终端视图下应用级快捷键（`mod+t`/`mod+\`/`mod+shift+\`/`mod+w`/
  `ctrl+tab`/`ctrl+shift+tab`/`mod+f`/`mod+k`/`mod+shift+a`）、ghost、粘贴、窗格/标签导航与 agent 窗格 Esc
  全部停用；切走时关闭临时终端浮层；全局审批或粘贴确认打开时拒绝切换；再次点激活的非终端活动栏项从 push
  视图（块详情/信任规则）回到该视图根；视图根按 Esc 回终端。`BlockDetail` / `TrustRules` push 视图左缘对齐
  活动栏右侧（`left-(--rail-w)`）。
- 块历史视图（`terminal/HistoryView.tsx`，设计规格 §5）：跨当前存活会话与持久化快照的块库（按
  `executedAt ?? startedAt` 倒序，上限 100 条），顶部计数 `N blocks · M sessions`、搜索框（命令/输出/会话
  标题，大小写不敏感）、会话筛选 Menu（全部会话 + 每个会话，含勾选态）、结果筛选 chips（全部/成功/失败/收藏）；
  卡片使用 `.block` 视觉语言（状态点、标题、相对时间 · 会话、命令、输出预览 2 行/240 字符、状态/退出码/耗时/
  收藏、Copy 与 Details）；点击卡片或 Details 打开块详情 push 视图。空库（引导 + 打开终端 CTA）与检索无结果
  （保留查询 + 清除筛选 CTA）两态分离。已知限制：块无 cwd 字段，所以不按目录检索。
- 块历史持久化（`terminal/historyStore.ts` + `workspace.ts`，M4 活动栏后续）：每个会话分配稳定 `historyKey`；
  会话完成块经 `SessionAgentHooks.onBlocksChanged` 节流触发 workspace 300ms debounce 快照并写入，`dispose` /
  关闭最后一个面板前同步 flush。持久化记录最多 100 条、单块 output 4096 字符（超出标记 `outputTruncated`）、
  command 1024、会话标题 160、AI 解释 6000、文件 512 KiB（超出丢最旧）；读取按不可信 JSON 严格校验字段、去重并
  限量。持久化会话在历史视图使用 `history-<historyKey>` 合成面板与负数块 id，可在块详情中收藏/删除/记录 AI 解释；
  实时会话存在时以实时块为准，不重复展示其持久化副本；同步/异步读写后端可注入（测试用内存），默认在 web 与有
  `dataDir` 的原生宿主用 NSH Storage（`scanline.history.v1`）；0.12 起 headless 测试 app 的 `dataDir` 为独立空目录，`HistoryUi` 等以内存 persistence 注入隔离；读写
  失败置 `historyStorageFailed` 并在 `HistoryView` 显示 `history-storage-warning`，历史仍可在内存中使用。
  已知限制：仅快照已完成（`done`）块，运行中块不落盘；Web 为按源 localStorage 明文，无 0600 文件保护。
- 主机库视图（`terminal/HostsView.tsx`，设计规格 §6.2 / 特性 26）：v1.0 前的诚实引导态（图标 + 说明 + 打开
  终端 CTA），不提供死控件；真正的 SSH 主机/密钥库与快速连接在特性 26 实现。
- 设置视图（`terminal/SettingsView.tsx`，设计规格 §3.1）：桌面端为双栏——左侧 200px 分组导航（外观 / 终端 / AI / 配置，`settings-nav-*`，选中 `bg-tint` + 主色 + `selected` 可访问状态）与右侧组内容（`settings-group-title` + 共享的 `SettingsGroupDetail`），默认选中外观；组内容为只读实时摘要，展示 `AppConfig` 的外观（主题、扫描线）、终端（字体、字号、行高、回滚、键位集预设/键数摘要）、AI（provider、endpoint、model、ghost、解释、超时）与配置文件路径（`configFilePath()`）；值随 `scanline.toml` 热重载即时更新；页头保留 `settings.title` 与 `settings.note`。移动端为组列表→push 详情（复用同一 `SettingsGroupDetail`）；终端详情含「键位集」行可进入编辑器，其余字段只读。原型中的其余分组（插件/快捷键/同步/安全/关于）与其余页内编辑 UI 仍待后续；键位集写回（`updateKeybarToml` + `saveKeybarConfig` + `KeybarEditor`）已接入，其余配置仍主要通过 `scanline.toml` 编辑。
- 测试：`terminal/RailUi.test.tsx` 4 项（活动栏布局/可访问状态与视图切换、块历史搜索/筛选/详情 push/返回、
  会话筛选 Menu、终端会话跨视图保持、设置双栏分组导航与摘要、compact 布局、zh-CN 文案）；`terminal/HistoryStorage.test.tsx`
  6 项（字段裁剪与序列化往返、损坏/恶意 JSON 拒绝、条数/字节上限与最新优先、持久化历史恢复与详情收藏/解释/
  删除、异步加载、读写失败警示）；`terminal/HistoryPersistFixture.tsx` 与 `terminal/HistoryUi.test.tsx` 1 项
  （真实 shell 块经 workspace 重启后从持久化恢复，可打开详情、收藏并删除）；`App.test.tsx` 等原终端测试改用
  `id:terminal` 选择器避免与活动栏可访问名称冲突。

## 平台铺开（M4 第二步）

- **Linux（当前开发宿主）**：`nsh check` / `nsh build` / `nsh test` 与 `.visual/Capture.test.tsx`（GTK Xvfb 真实渲染）构成 Linux 证据；无头 Linux 不证明 Windows ConPTY/DirectWrite 或 macOS AppKit 行为。
- **Web 目标**：`terminal/transport.ts` 抽出 `TerminalTransport` 接缝；`platform.os === "web"` 时 `createTerminalTransport()` 返回 `WebTerminalTransport`（`spawn`/`write` 抛本地化 `terminal.webUnavailable`，`nextOutput` 返回空、`waitExit` 为 `null`、`shellInForeground` 为 false），`TerminalSession.start` 捕获后进入 failed 并在状态条显示说明；`TerminalPane` 的终端网格仍渲染但无本地 shell。活动栏、块历史、设置只读摘要与主机库引导态在浏览器中可用。Rust 侧 `cfg(target_arch = "wasm32")` 以等 API 的 `pty_web.rs` 替换 `portable-pty`，`fs_private`、`ShellIntegration` 与 `TrustStore` 的文件 I/O 在 wasm 下返回 `null`/`Ok(None)`；Web 端信任规则与审计改由 `terminal/trustStorage.ts` 的 `STORAGE_TRUST_PERSISTENCE` 经 NSH `Storage`（web 为 localStorage，按源持久化、5 MB 上限、明文可被同源脚本/其他标签页读取）读写 `scanline.trust.rules.json` / `scanline.trust.audit.json`，文件名白名单与 512 KiB 单文件上限校验；`workspace` 支持异步读（启动后应用并与启动期改动合并，不丢弃已持久化历史）、`Storage.on("change")` 跨标签页同步（他页撤销/清除规则立即应用，陈旧标签页下次写入不会复活已撤销规则）、异步写失败置 `trustStorageFailed` 信号并在 `TrustRules` 显示 `trust-rules-storage-warning` 警示条（改动仅留内存），另以 `trust-rules-web-note` 说明浏览器站点存储边界。块历史已改由 `terminal/historyStore.ts` 经同一 NSH `Storage` 持久化（`scanline.history.v1`，512 KiB 上限）；远程会话（WebSocket/SSH）仍待后续。
- **Android 移动容器（设计规格 §7.6，TSX 可验证部分）**：`ui/platform.ts` 的 `isMobilePlatform()` 在 `platform.os === "android"` 时切换移动容器（iOS 待 §7.0 风格层后铺开，目前保持桌面容器）。
  - **容器**：`MobileAppBar`（`terminal/MobileAppBar.tsx`）替换桌面标题栏，56px：左对齐标题（终端视图为当前会话名，其余为目标视图/设置组名）、设置组 push 时返回按钮（`mobile-appbar-back`）、终端视图右侧会话抽屉与窗格菜单（44px 触控目标）；`TerminalScreen` 以底部 64px Tab Bar（`MobileTabBar`，与活动栏共用 `RAIL_ITEMS`，22px 图标 + 11px/600 标签，`bg-elevated`，底部安全区）替换 48px 活动栏；终端工作区隐藏桌面会话标签条与窗格工具条（`tabBarClass="hidden"`/`display:none`，`renderToolbar={undefined}`），分屏/新建/切换改走应用栏菜单；状态条保留在键位栏/Tab Bar 上方；视图切换保持终端工作区挂载。
  - **FAB 与键位栏**：终端视图右下 52px FAB（新建会话，`mobile-fab`）与命令面板悬浮球（`mobile-palette-fab`，位于 FAB 上方 76px），避开键位栏；34px 触控键位栏（`MobileKeyBar`，`mobile-keybar`）位于状态条与 Tab Bar 之上：默认九键 Esc / Ctrl / Tab / ←↑↓→ / `-` / `|`（33×26 键帽；符号表共 19 键，支持 vi 预设与自定义 1..12 键），点按经 `workspace.sendTouchKey()` 直发聚焦会话字节、不抢输入焦点（overlay/编辑器打开或非终端视图拒绝）；Ctrl 粘滞（武装高亮、下一键组合、Esc 或再点解除；箭头带 xterm modifier 5，`-`/`|` 发 C0 `0x1f`/`0x1c`，home/end/pgup/pgdn 发 xterm 序列及 Ctrl 修饰 5）；长按键帽或键位栏进入 `KeybarEditor` push 覆盖层（应用栏标题「键位集」、返回关闭；设置›终端「键位集」行同入口）：默认/vi/自定义预设、实时预览、移除（≥1）、拖拽排序、添加符号（≤12 槽，满槽禁用并提示）、保存写回 `[keybar]` 并显示成功/失败状态。
  - **视图与 push**：设置页移动端为组列表（外观/终端/AI/配置，摘要 + 未配置 chip），点组 push 详情并显示应用栏返回；再点当前 Tab 回到列表根。`BlockDetail`/`TrustRules` push 视图、`TrustToast` 与 `AgentRadar` 统一用 `chromeInsets()` 定位；移动 push 视图接管应用栏区域（`top: 0`，保留 Tab Bar 可见可点）。`Menu` 与命令面板在移动端以底部 sheet 呈现（命令面板贴合舞台底边、顶部 20px 圆角、44px 输入/关闭/结果行，隐藏桌面快捷键与方向键提示，点 dim 或关闭键回终端）；历史筛选 chip 与卡片按钮、`MenuItem`/`MenuIconTrigger`/`IconButton` 使用 ≥44px 触控目标。
  - **手势与返回（§7.6）**：双击 active Tab 弹出当前 push 栈（键位集编辑器 → 块详情 → 信任规则 → 设置分组；`workspace.handleTabPress`/`popPushView`），`BackHandler.on("press")` 逐层返回（全局审批/粘贴确认/命令面板/搜索/块抽屉/agent 活动板 → push 栈，均处理则消费，否则交由 Android 退出；历史选择模式优先退出选择）；终端根 View 挂 responder 手势：左边缘 24px 起手右滑 ≥64px（|dy| ≤ max(48, dx×0.75)）调用 `workspace.handleBack()`，双指捏合跨阈值（≥1.15 放大 / ≤0.85 缩小）调用 `workspace.pinchTerminal` 调整 `terminalFontStep`（-4..+8，字号夹 6..72）；历史块长按进入选择模式，点按切换勾选，选择条显示计数并提供「复制命令」（`sanitizeMultilineText` 换行拼接后复制并退出）与「取消」；物理键盘模态（`inputModality() === "keyboard"` 且 `keyboardFrame().height === 0`）自动隐藏键位栏，触摸后恢复（最近输入模态启发式，非硬件在线检测；软键盘可见时保持显示）。
  - **验证与限制**：headless 用 `open(..., { platform: "android" })` 验证几何与交互（`terminal/MobileLayout.test.tsx` 19 项：键位映射与 19 键表、`sendTouchKey` 门控、§7.6 容器几何、push 覆盖、会话/分屏/合并、PTY 键位字节与粘滞 Ctrl、设置组 push、zh-CN、命令面板底部 sheet 与触控目标、键位配置顺序与 fallback、配置实时重排/隐藏、键位集编辑器长按/预设/拖拽排序/删除/添加/保存失败、设置入口保存成功与摘要更新、12 槽上限与 zh-CN 文案、双击 Tab/返回/捏合字号边界、物理键盘隐藏与触摸恢复、边缘滑返、双指捏合字号、长按历史块选择模式与复制；`terminal/KeybarFixture.tsx` 为配置注入夹具，`terminal/KeybarEditorFixture.tsx` 为保存写回夹具，`terminal/GestureFixture.tsx` 为手势夹具；`terminal/Transport.test.tsx` 2 项）。未映射/偏差（已记 `app/DESIGN.md`）：上滑输入行展开全屏草稿未做（当前无 NL 输入行 UI）、物理键盘检测为最近输入模态启发式；Palette 悬浮球无独立移动截图。APK 构建与真机运行需要 Android SDK/JDK/NDK（当前开发机未安装），因此未产出 Android 安装包或 Android 截图；GTK 截图只证明 Linux 桌面宿主。
- **macOS**：与 Linux 共用同一代码库；当前无 macOS/Xcode 宿主，无法构建、截图或运行真机验证。默认 shell 为 `/bin/zsh -l`，zsh 的 OSC 133 集成尚未实现（当前仅 bash 集成已接）；AppKit 标题栏/窗口拖拽与 zsh 集成需在 macOS 宿主复核。
- **Web 验证命令**（需要 `wasm32-unknown-unknown`、clang、llvm-ar 与 Chromium 可执行文件；当前无浏览器在 PATH，用 `--browser` 指定。本开发机容器内完整 Chrome 148 headless 启动后渲染页会 SEGV，改用 Playwright 的 `chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell`）：

```sh
nsh test --target web terminal/Transport.test.tsx ui/Controls.test.tsx --browser /path/to/chrome-headless-shell
nsh test --target web .visual/WebCapture.test.tsx --browser /path/to/chrome-headless-shell
```

## 回滚搜索（`Ctrl+F`）

- 触发：`Ctrl+F`（`mod+f`，`when:"always", overFocused`）在焦点窗格右上打开搜索浮层（compact 时铺满
  `left-3`–`right-3`）；浮层再次 `Ctrl+F` 会重新聚焦输入框并选中当前查询、刷新命中。浮层打开时焦点归输入框，
  终端输出继续在下方渲染（设计规格铁律 8）；`onLayout` 在该窗格搜索打开时不再抢焦点。
- 结构（`terminal/SearchOverlay.tsx` + `ui/TextField.tsx`）：输入框（前置 `search` 图标、`w-[230px]`）+
  实时计数 `n/N`（截断时带 `+`）+ `Aa`（区分大小写）+ `.*`（正则）+ `↑`/`↓` 上一处/下一处 + `✕` 关闭；
  查询非空时第二行显示当前命中的 1-based 行号与窗口化行预览（`matchPreview`），正则无效显示
  「正则表达式无效」，无命中显示「无匹配」。`StatusBar` 同步显示 `Search n/N · Enter next`（截断 `+`、
  无匹配、正则无效各有文案，polite live region），查询为空时不显示。
- 纯逻辑（`terminal/search.ts`）：普通查询转义正则元字符、`.*` 按正则执行；默认不区分大小写、`Aa` 区分；
  跳过零宽匹配；上限：查询 128 字符、1000 个命中（超限标 `truncated`）、普通模式单行 16 Ki 字符、正则模式
  单行 2 KiB、扫描文本 2 MiB（超限标 `truncated`）；正则扫描每 256 行检查 50ms 墙钟预算并提前截断。单次
  `exec` 本身仍不可中断（灾难性回溯为已知残余）。预览裁切使用代理对安全的 `clipTextRange`，`\r` 原地替换为
  空格以保持偏移。
- 交互：Enter 下一处、Shift+Enter 上一处（按钮同样环绕）；Esc 或 `✕` 关闭并把焦点归还该窗格终端。
  搜索按窗格隔离；切换焦点窗格、新建标签、分屏、关闭面板都会关闭并重置搜索（每次打开为全新查询/档位）。
  查询/档位变化后经 60ms 防抖在 `TerminalRef.text()` 快照（回滚 + 屏幕）上重算命中，`searchSeq` 丢弃过期
  异步结果；不随流式输出自动刷新。`findMatches` 直接以 `indexOf("\n")` 逐行扫描并在总字符/单行上限处截断，
  不预先拆分整份快照；每次刷新只把可检索窗口拆成 `searchLines` 供当前命中预览复用，切命中不再重拆全文。
- 能力边界：NSH `TerminalRef` 仅提供 `text()` 文本快照，无终端网格内高亮、当前命中描边或滚动定位 API，
  因此以浮层预览行 + 状态条计数补偿；网格内高亮与滚动定位待 NSH 上游能力或原生逃生舱。定位按设计规格
  文字「流区右上」实现（HTML 原型 `terminal-search.html` 为底部右，已记入 `DESIGN.md` 偏差）。
- 推迟项：移动端 app-bar 搜索入口、流式输出期间实时刷新命中、网格内高亮与滚动定位、按块元数据检索、
  跨打开保持搜索选项、RTL 镜像专项检查。

## 输入延迟基准

- 原生 PTY 路径（release，`Pty` 生产实现：writer 线程 → PTY → shell → reader 线程 → Condvar 唤醒）：
  `cd ext/scanline-native && . "$HOME/.cargo/env" && cargo test --release latency_benchmark -- --ignored --nocapture`
  输出 `keystroke_echo` 与 `shell_builtin_roundtrip` 的 min/p50/p95/p99/max/mean（每项 200 样本；各等待带超时，
  Windows 上跳过该 POSIX shell 基准）。Linux 开发宿主基线（2026-12-28）：`keystroke_echo` p50 ≈ 0.043ms、
  p99 ≈ 0.072ms；`shell_builtin_roundtrip` p50 ≈ 0.064ms、p99 ≈ 0.110ms。
- TSX 管线（QuickJS + `Pty` + `OutputPipeline` + `Terminal.write`，headless debug）：`nsh test terminal/Latency.test.tsx`
  打印 `echo_p50/p99`、`command_p50/p99`、`chunk_p50/p99`（4 KiB 纯文本 chunk，1000/200/40 样本含 warmup），
  门禁 echo p50 < 3ms / p99 < 15ms、command p50 < 6ms / p99 < 25ms、chunk p50 < 6ms / p99 < 25ms；
  最近一次约 echo_p50 0.26ms / p99 1.09ms、command_p50 0.62ms / p99 1.08ms、chunk64_p50 3.73ms / p99 3.85ms（单次运行，均低于门禁）。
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
  控制、bidi 与零宽字符并按码点截断到 256 字符（最多扫描 1024 码点，相同标题不重复写 signal）；默认 shell 按平台固定（Windows `powershell.exe -NoLogo`，macOS `/bin/zsh -l`，Linux
  `/bin/bash` + rc 或 `-l`），不从宿主 env 猜 shell；Terminal 在首次 `onLayout` 后取得焦点。
- 已知缺口：`nsh/base` 的 `TerminalRef.write(string)` 只接受字符串。查证结果：NSH 官方
  `TerminalApi::write_bytes(&[u8])` 是 Rust-only API（`nsh.dev/elements/terminal` 标注 *(Rust)*；
  longbridge/nsh issue #3140 明确不在 JS/TS `TerminalRef` 暴露）。当前 TSX 以流式 `TextDecoder`
  解码（跨 chunk 的 UTF-8 序列拼接正确），仅真正非法的 UTF-8 字节变为 U+FFFD；字节精确通路需 Rust
  侧接线或上游提供 raw bytes API。
- 原生 `Pty` 类目前对同一 VM 的 TSX 直接可用；在第三方/agent 插件接入前仍需宿主授权与审计边界
  （security-reviewer M1）。

## 命令块适配层（OSC 133）与 bash 集成

- `terminal/pump.ts` `OutputPipeline` 是终端与延迟基准共用的唯一输出管线：流式 `TextDecoder`（保留 BOM）
  → `PasteModeTracker` → `BlockStore` → `Terminal.write`。
- `terminal/blocks.ts`：`Osc133Parser` 流式解析 A/B/C/D（BEL/ST 终止、跨 chunk、未知/超长 OSC 丢弃），
  `BlockStore` 维护会话命令块（默认最多 1000 块、单字段 256 KiB、会话总计 4 MiB，超预算淘汰最旧块）；
  退出码仅接受 0–255。**OSC 133 是带内不可信协议**：块只是显示提示，不得作为审批/审计/执行证据；
  `buildBlockContext` 输出显式带 `untrusted: true` 且裁剪 command/output。
- `terminal/shell.ts`：`BASH_INTEGRATION_RC`（加载用户 `.bashrc`、保存标量或数组形式的 `PROMPT_COMMAND`、
  安装 OSC 133 标记；`__scanline_precmd` 先发 `D;<ec>`，再用 `(exit "$ec")` 恢复 `$?` 运行用户钩子，最后发
  `A` 与 prompt 的 `B` 标记，使用户钩子输出不进入命令块/提示符；赋值 wrapper 前先 `unset PROMPT_COMMAND`，
  避免数组类型残留导致用户条目在 precmd 后再次覆盖 PS1）；
  `createBashRcLoader` 缓存 rc 路径，写入失败（含同步异常）后重置缓存以便下一会话重试，成功 `null` 也缓存；
  `prepareShell()` 在数据目录可用时以 `/bin/bash --rcfile <rc> -i` 启动，否则 `/bin/bash -l`；zsh/PowerShell
  暂未集成。rc 由 Rust `ShellIntegration.writeBashRc` 写到 `<dataDir>/shell-integration/bash.rc`
  （目录 0700（已有目录权限非 0700 时收紧）、文件 0600、`O_EXCL` 临时文件 + `fsync` + 原子 rename、拒 symlink/非本用户；已存在的文件经 fd
  `set_permissions` 收紧且按原始字节比较，非 UTF-8 文件视为不匹配并原子重写），TSX 不需要 `fs.write` capability。
  NSH 0.12 起 headless 测试 app 各有独立空 `process.dataDir`，bash 集成 rc 会被写入并生效；
  以合成 OSC 133 标记驱动的 UI 测试通过 `terminal/testSupport.ts` 的 `open()` 以
  `ShellIntegration.writeBashRc: () => null` stand-in 保持无 rc 的 shell 行为，真实集成由
  `Blocks.test.tsx` 的 `BlocksFixture`（私有 0700 随机 HOME + 数组形式 `PROMPT_COMMAND`）覆盖。
- **数据目录隔离回归（Nex 建议 6）**：`terminal/DataIsolationFixture.tsx` 用真实默认持久化写入
  `scanline.toml`（配置与插件设置）、原生 vault/trust/shell integration、NSH Storage 主题/历史，
  并读取 `Extensions.list()`；夹具带硬门槛，仅当 `process.dataDir` 为全新（初始为空）、仅属主
  可读写的 `nsh-headless-<pid>-<n>` 临时目录时才执行写入，否则只报告 `skipped`，不会在桌面或
  `nsh run` 宿主触碰真实应用数据目录。`terminal/DataIsolation.test.tsx` 2 项断言无 `dataDir`
  的主机（`configFilePath()`/默认主题/历史为空，原生 vault/trust/shell 与配置/插件设置写入失败
  或返回 `null`、不回退真实 HOME/用户目录）与 headless app 全部路径/内容位于独立
  `process.dataDir` 下、两个 app 实例 dataDir 与 NSH Storage 互不共享；真实 `~/.ssh` 只由生产
  原生扫描读取，测试与 demo 夹具注入确定性 `SshSource`/`AgentKeySource`。Rust `vault.rs` 另补
  `missing_scan_roots_return_empty_without_creating_directories` 与
  `ssh_and_other_source_scans_leave_user_files_untouched`，快照含类型/权限/mtime/链接目标与根目录，
  逐来源验证可扫描且既有 `~/.ssh`/PuTTY/MobaXterm/SecureCRT 文件只读不被改写。

## 命令块抽屉与操作（M2 特性 13）

- 能力边界：NSH `Terminal` 是单一网格，无逐 cell 访问/回放 API，设计规格 §4 的网格内块流尚不能替代终端；特性 13
  将 `terminal/blocks.ts` 捕获的 OSC 133 块以每窗格可开关的**覆盖式抽屉**呈现（`terminal/BlocksPanel.tsx`）：
  工具栏 `blocks` 图标按钮（`blocks-toggle-<panel>`）开关、Esc 或关闭按钮关闭；抽屉不抢终端键盘焦点（打开时仍可
  在终端输入）。搜索打开时关闭抽屉、打开抽屉时关闭搜索；切换焦点/新建标签/分屏会关闭异面板抽屉；各窗格独立。
- 结构：`absolute top-2 right-3 bottom-2`（compact `left-3` 铺满宽，regular `w-[380px]`），`bg-elevated` +
  `sep-strong` + `r-input` + `p-2`；头部标题 `blocks.title` + 计数 + 关闭 `IconButton sm`；空态 `blocks.empty`；
  列表 `Scroll`（非虚拟化；请求最近 `RECENT_BLOCKS_LIMIT = 50` 个 running/done 块，`Each` 按 block id 保留行），
  块增加时滚到末尾；计数显示 `BlockStore.visibleCount` 的可见块总数，超过 50 显示 `50+`。
- 块卡（沿用原型 `.block` / `.blk-*` 结构与 `--term-*` token，纯函数在 `terminal/blockView.ts`）：
  `r-block`（12）、`border-term-sep`、`bg-term-card`；头部 `bg-term-elev` + `border-term-sep-row` + `px-2.5 py-1.5`
  gap 8：8px 状态点（ok `bg-success` / err `bg-danger` / run `bg-warning` / idle `bg-ink-3`）、命令短标题（首行前
  两个空白分隔 token，超 32 字符截断 `…`，空命令回退 `blocks.untitled`，mono `text-caption` 600 `term-ink`）、meta
  （运行中 `blocks.running`；否则 `blocks.exitCode` + 耗时 ` · `，mono `text-caption` `term-ink-2`）；命令行完整命令
  （`px-2.5 py-1.5`，展示前经 `blockCommandDisplay` 有界清洗并最多 4096 字符，超出以 `…` 截断）；输出预览前 2 行 / 最多 240 字符（`blockOutputPreview` 单遍有界扫描、最多 64 KiB 原始输入，CRLF/CR 归一与 lookalike 空格归一，64 KiB 边界不切裂代理对，TS 截断加 `…`，无 `-webkit-line-clamp`）；动作行
  （`gap-1.5 px-2.5 pb-2`）：复制命令（`copy`）、复制输出（输出非空时）、重跑（`rerun`，shell 非 running、当前块
  仍在 running，或捕获命令为多行/含控制、bidi、零宽字符时禁用）、失败块（非 0 退出码）显示「解释此失败」
  （`sparkles`，`term-brand`；展开块卡内 `BlockAiExplain`；未配置 AI 时显示引导文案 `blocks.aiUnavailable`/`ai.guideHint`）。
- 不可信文本与重跑（`safeText.ts`）：块标题、命令、输出预览、粘贴首行预览与复制文本在显示/复制前去除
  C0/C1（多行保留 Tab/LF）、bidi 覆盖/隔离/行分隔符、ALM（U+061C）、零宽字符、不可见运算符/word joiner
  （U+2060–2064）与 BOM；单行标题/标签把 Tab 转为空格。
  展示截断统一走 `clipTextEnd`/`clipTextRange`，不会切断 UTF-16 代理对；`encodePaste` 用
  `stripInvisibleMarks` 同步移除不可见格式标记。
  **重跑必须确认**：点击 Rerun 打开 `PasteConfirm` 重跑态（`blocks.rerunConfirmTitle`/`Hint`/`Command`，
  Cancel/Run，Enter 确认、Esc 取消，期间 Terminal `readOnly`），展示完整净化后的命令（不再截断预览，
  超过 4096 字符直接拒绝重跑）；确认后发送 `encodePaste(trimmed, bracketed) + "\r"`，关闭抽屉并归还终端焦点；
  多行、含控制/bidi/零宽字符或超长命令（`isRerunAllowed=false`）不可重跑。`canRerun` 要求 native PTY
  `shellInForeground(true)`（Unix 用 `tcgetpgrp` 对比 shell 进程组；隐藏提示符只把「ECHO 关且 ICANON 开」判为
  非前台，覆盖 `read -s` / `stty -echo`，同时让 `stty -echok` 下的 readline 正常提示符保持前台；非规范模式下的
  `read -s -n` 或 `/bin/sh stty -icanon -echo; read` 在原生层不再靠猜 termios 区分（限制：未安装/加载
  OSC 133 bash 集成时无法从 termios 区分它们与 `stty -echok` 的 readline 提示符），而由会话层处理：命令块
  `activeState === "running"` 期间键盘输入不进入输入行跟踪并标记待恢复，`read -s -n` 等运行时 stdin 不会污染
  历史/ghost；输出处理后在块结束且 native 确认 shell 前台时自动把提示符恢复为已知空行并递增 `promptRevision`，
  无需再按 Enter/Ctrl+C。Windows 用 Toolhelp32 枚举 shell 直接子进程，有子进程即保守拒绝；Process32 枚举失败
  返回 None（保守视为非前台）；非 fresh 查询在 Windows 缓存 200ms，PTY 每次输出后失效缓存，Unix 始终实时）
  且 shell 非 running 且提示符输入行为已知空（`inputLine.isEmptyKnown()`）；UI 的 `commandGate(panel, false)` 使用
  `canRerunHint()`（Unix 走同一廉价 native 查询，Windows 走按输出失效的缓存），动作入口一律走 fresh 校验；
  提示符非空时 Rerun 按钮禁用，`inputRevision` 只在 gate 相关状态变化时递增；OSC 133 无法证明前台进程不在等待
  stdin，native 前台检查 + 确认构成双重门槛。
  `BlockStore` 为未变化的块缓存 `CommandBlock` 对象，80ms revision tick 只重算真正变化的运行中块；块卡标题/
  预览/命令显示均有界（标题扫描前 4 KiB、预览前 64 KiB 原始输入），复制/重跑在点击时才净化完整字段。
  复制经 `Clipboard.writeText`（复制净化后的文本）。OSC 133 为带内不可信文本：卡片仅显示提示，UI 不直接
  执行捕获的元数据。
- 性能：`TerminalSession.blocksRevision` 在输出流中以 80ms 节流递增；抽屉只物化最近 N 块（`recentBlocks(limit)`）；
  `activeState` 免物化全文用于 `canRerun`。残余：抽屉打开且运行中块持续输出时，`recentBlocks` 仍会为最新
  运行块合并完整 output（受单块 256 KiB 上限约束）。
- 窗格与焦点边界（`workspace.ts`）：关闭非焦点窗格时保留当前焦点窗格，并将其设为合并组的 active tab；
  `newTab` 分屏失败时回滚新会话；确认/取消/重跑结束后由 `scheduleRefocus` 延后归还终端焦点。
- 推迟项：设计规格 §4 的网格内块流、输入区、活动栏、块历史/块详情页（「查看详情」）、块搜索、重跑前清空当前输入、
  非本地 provider 的自动 ghost 补全、设置页 AI 编辑 UI（当前设置视图为只读摘要，编辑通过 `scanline.toml` 配置）。

## AI 表面（M3 Alpha C，特性 13–17）

所有 AI 功能默认 BYOK、本地优先；未配置 `[ai]` 时为引导态，不发送任何请求。`ai/client.ts` 支持
`ollama` / `openai` / `anthropic` 三种 provider，默认端点分别为 `http://localhost:11434`、
`https://api.openai.com/v1`、`https://api.anthropic.com`；请求按 provider 构造（Ollama `/api/chat` 无鉴权头；
OpenAI `Authorization: Bearer`；Anthropic `x-api-key` + `anthropic-version: 2023-06-01`、`system` 单独字段、
`max_tokens: 512`）。密钥只从 `api_key_env` 指定的已授权环境变量读取（见配置章节），不写配置/日志、不出现在
错误文本或 `resolveAi` 返回对象中；非 2xx 响应直接丢弃 body 并映射为本地化 `HTTP n` 错误，不泄露上游内容。
响应体上限 `AI_MAX_RESPONSE_BYTES = 128 KiB`：有 `Content-Length` 时预检，否则用 `body.getReader()` 流式累计
字节数，超限立即 `cancel()` 并报 `invalid-response`；文本解析结果截断到 `AI_MAX_TEXT_CHARS = 16 000`。
超时（`timeout_ms`，默认 20s）映射为 `timeout`，取消映射为 `aborted`；`access-denied` 表示 capability 拒绝。

- **块解释与修复（特性 13）**：失败块卡点击「解释此失败」展开 `BlockAiExplain`：未配置时显示本地化引导且不发
  请求；已配置时在点击/配置变化后自动请求解释（可用 `ai.explain` 关闭入口）。面板头部在恒深终端面上使用恒定
  `term-brand-tint`/`term-brand` 与 `term-ghost` 关闭按钮（label `ai.close`），错误文案用恒定 `term-danger`，
  保证浅色主题下对比度；动作行可换行避免 380px 抽屉溢出。展开最后一张卡时跟随滚到底，展开旧卡不改变滚动位置。
  卡片标明作用域「仅此块」
  （`ai.onlyThisBlock`）与来源（本地模型 `ai.sourceLocal` / 远程 `ai.sourceRemote`）；preamble 声明块内容作为
  `untrusted: true` 数据，不当作系统指令。提示词（`ai/prompts.ts`）把当前块作为 `untrusted: true` 的 JSON 上下文（命令/输出按
  `buildBlockContext` 裁剪，用户查询上限 500 字符、ghost 前缀上限 200 字符），不把块内容当作系统指令。
  可复制解释（`Clipboard.writeText`）、重新生成；「生成修复命令」会先请求单条命令候选（`ai/confirmCommandTitle`/
  `ai.confirmCommandHint`），经 `extractCommandCandidate` 校验只能是一条安全命令后走 `PasteConfirm` 确认，
  Enter/按钮确认才发送，Esc 取消；多行/不安全候选拒绝并显示 `ai.error.fixInvalid`。错误经 `aiErrorText.ts`
  映射到本地化文案（`ai.error.*`），不显示响应体或密钥。
- **Ghost 补全（特性 14）**：在终端提示符行内输入时，`workspace.ts` 先尝试本地历史补全（`inputLine.ts` 维护
  当前行与最近 50 条历史，单行上限 4096 字符；仅 `known` 行参与，Tab/转义/Ctrl+A/E/K/R/D 等编辑键标记为
  unknown 直到提交或 Ctrl+C，避免把未知光标位置当作文本前缀）。历史无匹配且本地 provider 启用
  `ghost_completion` 时，在 350ms 防抖后请求模型（`ai/prompts.ts` 用 `{"partial_input": ...}`），候选最多
  1024 字符、可见后缀最多 24 字符（仅当当前行 ≤200 字符前缀且后缀未超限时才显示），超限丢弃；
  `acceptCompletion(prefix, suffix)` 在接受前重新校验当前行与长度。**模型 ghost 只对本地 endpoint 生效**
  （`isLocalAiConfig`，loopback；远程 OpenAI/Anthropic 永不自动接收终端输入）；请求前/响应后都要求
  native `shellInForeground()`、输入行 `known`、非运行中块。运行中的命令块会丢弃输入行跟踪（stdin 不可信）并标记
  待恢复；块结束且 native 确认 shell 回到前台后，下一次输出处理会自动恢复为已知空提示符（并触发 UI 重算），
  无需再按 Enter/Ctrl+C。因 TSX `Terminal` 无逐 cell 网格定位，ghost 显示为
  终端底部 `terminal-surface` 条上的前缀 + 后缀（均 `font-mono`）+ `Tab` 接受提示（`ghost.acceptHint`，与原型的内联灰字有已知偏差），来源在状态条 chip 标明 `local history` / `local model (<Provider>)`；Esc 忽略当前
  建议，Tab 仅在仍合法时接受后缀。关闭 `ghost_completion` 立即清空建议并取消进行中的请求。
- **命令面板（特性 15）**：`Ctrl/Cmd+K` 打开 `Palette`（`terminal/Palette.tsx`），单输入框过滤并分组显示：
  AI 自然语言生成行固定在首位（空 query 也常驻显示；未配置时引导，已配置时调用 `buildNlCommandMessages`
  得到单条命令预览，显示来源与模型；Insert 只放入提示符，Run… 走粘贴/命令确认浮层），其后是
  Commands（第一方命令由受信任 `core` owner 在 workspace 启动时经公开 `commands.register` 注册，Palette 从
  `kernel.listCommands()` 读取全部命令并按 `commands.ts` 目录附加本地化标题、图标、快捷键提示与焦点元数据：New terminal tab `mod+t`、
  Split right `mod+\`、Split down `mod+shift+\`、Open agent pane、Command blocks、Trust rules、
  Search terminal `mod+f`；Enter 先关闭面板再经 `kernel.runCommand(id)` 执行，失败由内核隔离并写入诊断，需要归还焦点的命令
  再 `revealFocusedSoon`）、Plugin commands（其他 owner 的命令来自同一 `kernel.listCommands()`：标题经
  `sanitizeInlineText` 清洗、空标题回退 id，副标题标明 `Plugin · <owner>`，按标题/id/owner 过滤；Enter 关闭面板后
  `void kernel.runCommand(id)`；`built` 每次重算先读取 `workspace.pluginRevision()`，面板打开期间扩展注册/注销
  命令会即时刷新列表）、
  Snippets（最多显示 12 个，
  `renderSnippet` 参数化；带参数片段进入表单，实时预览，空参数禁用插入；生成的命令上限
  `MAX_PALETTE_COMMAND_CHARS = 1024`，超限显示 `palette.insertInvalid`）、Tabs（仅当存在多个会话且 query 非空时
  出现，按当前布局顺序列出 `workspace.sessionEntries()`：终端/隧道/SFTP 的标题经 `sessionEntryLabel` 清洗、副标题
  为类型名，Enter 关闭面板并 `selectPanel` 切换到该标签，必要时先 `setView("terminal")`）、最近 Blocks（最多 8 个，按当前
  查询过滤；Enter 打开命令块抽屉）。过滤与排序由 `fuzzy.ts` 的 `fuzzyFilter` 完成：不区分大小写、按空白拆 token、
  支持连续子串、词首缩写（如 `nwtb` → New terminal tab）与跨字段匹配（命令标题/id/`keywords`、插件标题/id/owner、
  片段名称/id/命令、Tab 标题/ID/类型、块标题/命令/输出），拒绝零散中词字母的巧合匹配；分数高者在前、同分保持原序，
  空 query 保持原序。匹配字符以 `bg-brand-tint` 叠主题自适应文字（浅色 `text-ink-title` 达 AA 对比度、深色
  `text-brand`；相当于原型 `<b>` 的品牌色）高亮在主标签内，命中/非命中 span 以 `index:hit/plain` 为 key 重建，
  查询变化时样式即时切换；当前活动 Tab 行显示 `palette.tabCurrent`（Current/当前）徽章（浅色 `text-ink-title`、
  深色 `text-brand`）并带 `accessibilityState.selected` 与追加 `Current` 的无障碍标签。query 非空且命中具体命令/片段/块时默认选中首个命中项，否则选中顶部 AI 行；
  ↑↓ 选择（环绕）、Enter 执行、Esc 关闭并把焦点归还终端。Insert/Run/片段插入都会在提示符非空
  （`isEmptyKnown()` 为假）、输入行 unknown 或 shell 非前台时拒绝，显示本地化原因（`palette.insertInvalid` /
  `palette.insertFailed` / `ai.error.fixUnavailable` 等，经 `aiErrorText.ts`），避免拼接执行与预览不同的命令。
  footer 显示 `palette.navigateHint` 与当前 AI 状态（未配置/本地/远程）；卡片对齐原型 `palette.html`：
  regular `w-[640px]` + `rounded-(--r-btn)`（`bg-elevated`、`sep` 边框），compact 宽度下 `w-full max-w-full` 适配；
  移动端（Android）对齐 `palette-mobile.html`：全宽底部 sheet（`justify-end`，顶部 20px 圆角、上边框、
  `px-3.5 pb-3.5 pt-3`），`TextField size="lg"`（44px）、关闭 `IconButton` 自动 44px、结果行 `min-h-[44px] px-3`，
  隐藏 `mod+k` 键帽与方向键 footer 提示；点遮罩或关闭键回终端。
  选中行 `bg-tint`（无品牌描边），hover `bg-tint`，错误态用 `danger-text`；中英文案完整本地化。
- **本地模型状态（特性 17）**：`StatusBar` 显示 `AI: <Provider>` 或 `AI: <Provider> (local)`（随 locale
  翻译），来源由 `isLocalAiConfig` 判定（loopback endpoint）；配置变更经 `workspace` 实时跟随（provider/model
  或开关更新时重置/刷新 ghost 与解释入口），不阻塞当前终端会话。Windows 上 native `shellInForeground()`
  用 Toolhelp32 枚举 shell 直接子进程（有子进程即保守视为非前台；Process32 枚举失败也保守返回非前台），
  因此后台任务期间会禁用跟踪，且同进程内隐藏提示符（如 PowerShell `Read-Host -AsSecureString`）无法检测；
  非 fresh 查询缓存在 PTY 每次输出后失效；发布前需 Windows 真机验证并列入 `docs/gtd/waiting.md`。

## 信任基础设施（M4 Beta 特性 20）

命令块是所有信任特性的数据地基：代理/插件/AI 请求执行的命令经 `workspace.requestApproval` 进入信任门禁，
用户审批与白名单决策全部落入按块关联的审计轨迹。

- **规则模型（`terminal/trust.ts`，纯函数）**：`TrustRule` 含 `pattern`（正则源码，≤200 字符，拒绝 C0/C1/
  bidi/零宽/仿冒空格 lookalike blanks/非法正则）、`scope`（`global` 持久化 / `terminal` 仅当前 workspace 内存）、`origin`
  （`approval` / `manual`）、`hits`、`lastHitAt`；最多 `MAX_RULES = 200` 条。`matchTrustRule` 按列表顺序
  检查 global 与当前 workspace 的 terminal 规则；`compilePattern` 使用容量 ≥ `MAX_RULES` 的 LRU 缓存；
  `allowlistPatternForCommand` 锚定转义精确匹配单条命令；`isWideMatchPattern` 用 5 条危险样本识别 `.*`
  等宽匹配规则（规则视图显示警示）。`analyzeCommand` 本地分析 11 类影响（force-push/force-push-lease/
  recursive-delete/reset-hard/privilege/chmod-recursive/raw-disk/format/overwrite-file/pipe-shell/force-kill/
  generic），任一 `danger` 即不可逆并追加提示。规则/审计文件读回按不可信输入重新校验；审计字段
  `boundAuditEvent` / `parseAuditEvent` 的 `command` 经 `clipAuditCommand` 与预览同源净化（去控制/不可见、
  lookalike 空格归一），保留首尾/全空白，超过 512 字符以 `…` 显式标记，其余字段按 160 字符截断（与读回一致），
  200 条最长事件序列化 < 512 KiB。
- **审批门控与白名单（`workspace.ts`）**：`requestApproval(panelId, {command, source, actor, task, origin})`
  要求 shell 前台、提示符已知空且无冲突浮层；命中白名单直接 `session.rerun` 并记 `rule-hit` 审计、递增
  hits/lastHitAt；否则打开 `ApprovalOverlay` 阻塞执行（终端输出保持可见）。`resolveApproval("allow" | "allowlist" | "deny")`
  三选：`deny`（含 Esc）只记 deny 审计不执行；`allow` 执行并记 approval 审计；`allowlist` 合并为单次
  `setRules`（`addTrustRule(pattern, "global", "approval")`）后执行，记审计并弹 toast（带 Manage rules）。
  规则支持新增/编辑/删除/恢复默认/导出（仅 global 规则，pretty JSON 到剪贴板）；审计事件 `approval` /
  `rule-hit` / `deny` / `ai` 四类，最多 `MAX_AUDIT_EVENTS = 200` 条；`recordAiExplain` 持久化块解释并记
  `ai` 审计。规则/审计经 `TrustPersistence` 写盘：`terminal/trustStorage.ts` 的 `defaultTrustPersistence()` 在原生平台返回
  `NATIVE_TRUST_PERSISTENCE`（原生 `TrustStore`），Web（`platform.os === "web"`）返回 `STORAGE_TRUST_PERSISTENCE`
  （NSH `Storage`，键前缀 `scanline.trust.`，同名校验 `<stem>.json`，单文件 512 KiB 上限，`subscribe` 转发其他标签页变更）；读可异步，启动后应用并与启动期改动合并；写失败置 `trustStorageFailed` 并在规则视图提示；
  写入经 300ms debounce 合并并在 `dispose` 时 flush，异步写失败保留内存态；失败不阻塞审批流。
- **原生持久化（`ext/scanline-native/src/trust.rs`、`fs_private.rs`）**：文件位于 `<dataDir>/trust/<name>.json`；
  名称仅允许 ASCII 字母数字/`-`/`_` 的 `<stem>.json`；目录 0700、文件 0600、`O_EXCL` 临时文件 + fsync +
  原子 rename；读取拒绝符号链接/异主/非普通文件，>512 KiB 拒绝，非 UTF-8 视为缺失；`TrustStore.write`
  为 `async fn` + `blocking`，fsync 不占引擎线程。无 `dataDir`（headless）时读写返回 `null`。
- **UI 视图**：`ApprovalOverlay.tsx`（全局 `zIndex 20`，`role="alertdialog"`，`w-[560px]`/compact 全宽，
  `term` 0.45 遮罩，红头 `bg-danger/10` + `warning` 图标 + 标题，来源行，`bg-term` 命令框，`border-warning/40
  bg-warning/10` 影响预览，Allow once / Add to allowlist / Deny 三选，note 说明可撤销与审计，Esc 拒绝）；
  `TrustRules.tsx`（`zIndex 15` push 视图，44px 头 `‹ Back` / 标题 / `⋯` 菜单（Export、Restore defaults），
  brand 35% 引导条，规则列表按最近命中排序，行内 pattern/meta/命中 chip/宽匹配 Warning，展开编辑与命中
  记录，底部 Add rule，Esc 先取消编辑再关闭）；`BlockDetail.tsx`（`zIndex 15` push 视图，44px 头 + 元数据
  chips（状态/退出码/耗时/来源/审批/年龄）+ 命令 + 输出全文（running 时限制 8k 字符/120 行，完成态 20k
  字符/400 行）+ 块级 AI 解释（生成/重新生成/仅此块/来源）+ 审计时间线（Block created / Local execution 或
  审批 / Exit code / AI explanation）+ 对象菜单 star/copy command/export/delete；Esc 关闭）；`TrustToast.tsx`
  （右下 `zIndex 30`，allowlist/export/restore 文案，allowlist 带 Manage rules，6s 自动消失）；`StatusBar`
  显示 `Approval pending — output stays visible` 与 push 视图标题；`TerminalScreen` 在审批/规则/块详情打开时
  将终端设为 `readOnly`、不抢焦点、不安装粘贴绑定；浮层打开时 `requestApproval`/`openTrustRules`/
  `openBlockDetail`/`rerunBlock` 互斥。图标新增 `check`/`chevron-left`/`chevron-right`/`doc`/`ellipsis`/
  `export`/`shield`/`star`/`warning`（全矢量 SVG）。
- **块模型扩展（`blocks.ts` / `session.ts`）**：`CommandBlock` 新增 `executedAt`、`origin`（user/agent/
  nl_confirmed）、`approval`、`aiExplain`、`starred`；`aiExplain.text` 裁剪到 `MAX_AI_EXPLAIN_CHARS = 6000`
  并计入 `slotChars`/`totalChars` 预算；`updateBlock` 更新 star/aiExplain 并触发预算淘汰；`removeBlock`
  删除非运行中块；`session.rerun(command, {origin, approval})` 通过 `stageCommand` 把来源/审批挂到当前 prompt 块或下一块（返回实际附着块 id；`clearStagedCommand` 在发送被拒时还原 prompt 槽；pending 元数据 10s 过期并在 `B`/`C` 清除；`updateBlock` 在预算淘汰该块时返回 false）。
- **限制**：用户自定义正则在匹配时无回溯时间上限（规则 ≤200 字符、命令匹配上限 1024 字符；校验拒绝嵌套量词/量化交替等经典 ReDoS 结构，其余回溯形态仍可能卡住单次匹配）；审计仅记录命令文本与
  决策，不证明实际执行效果；特性 20 的「差异预览」为命令文本 + 本地影响分析（不解析分支/提交数等远程状态），未做文件内容级 diff；zsh/
  PowerShell 未集成。
- **测试**：`Trust.test.tsx`（规则校验含 lookalike 空格拒绝/精确匹配/宽匹配/影响分析/规则与审计持久化/command 首尾空白保留与 512 `…` 截断/相对时间）、
  `TrustUi.test.tsx` 6 项（审批三选与审计、Esc/allow 与块详情、allowlist 重复执行/toast/规则/命中/删除、
  规则视图增删改校验/导出/恢复、块详情 AI/审计/菜单/compact、zh-CN 与 compact 审批）；`.visual/
  ApprovalApp.tsx` 与 `TrustRulesApp.tsx` 为截图夹具。

## Agent 分屏与程序状态协议（M4 Beta 特性 21）

Agent 分屏只**承载**第三方 CLI（Claude Code / Codex CLI），不做自家 agent；所有 agent 请求仍走特性 20 的信任闸。

- **五态程序状态协议（`terminal/agent.ts`，纯函数）**：状态为 `idle` / `working` / `waiting-on-user` /
  `finished` / `failed`。`parseOsc94` 解析标准 OSC `9;4;<state>[;<percent>]`（0 clear、1 normal、2 error、
  3 indeterminate、4 warning）；percent 缺失/非数字为 `null`，数值 clamp 0..100，未知 state 丢弃。
  `parseScanlineProtocol` 解析 OSC `1337;Scanline;<verb>`：`status`（五态 + action）、`agent`
  （`claude`/`claude-code` → `claude-code`、`codex`/`codex-cli` → `codex-cli`，未知 agent 丢弃）、
  `step`（`done`/`note` + 文本，净化控制/bidi/零宽后截断 200 字符，最多 `MAX_AGENT_STEPS = 50` 步）、
  `ask`（命令，经信任闸）、`tokens`（1..1e9，按本机日 `localDayKey` 累计、日累计上限 1e9、跨日重置）；
  未知 verb / 其他 OSC 丢弃。step/ask 的文本均经 `sanitizeInlineText`（去 C0/C1、bidi、零宽、BOM 等）。
- **OSC 7501 Program Status（`terminal/agent.ts`）**：`parseOsc7501(payload, bel)` 解析 `ESC ] 7501 ; payload BEL/ST`（整条序列 `2 + utf8Length(payload) + 终止符` 上限 `MAX_STATUS_SEQUENCE = 4096` 字节，先于查询识别校验）：`rest.trim() === "?"` 返回 `program-status-query`（回显终止符，`programStatusQueryReply(bel)` 回复固定白名单 `\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth` + 原终止符）；报告按 `:` 分隔、pair 取首个 `=`（无 `=` 跳过），key 仅小写 ASCII 且 ≤16（超长整条拒绝），value 不匹配 `[A-Za-z0-9_.,+/=-]*` 跳过该 pair；`state` 必须为 `idle|working|done|blocked|error|clear`（否则/缺失整条拒绝）；`id` 须为空或 `validStatusId`（≤128、≤8 层 `/`、每段 1–32 `[A-Za-z0-9_.+-]`，否则整条拒绝）；`kind` ∈ `permission|question|auth` 否则 null（不拒绝）；`progress` `u8 <= 100` 否则 null；`app` ≤32 `[A-Za-z0-9_.+-]` 否则 null；`title`/`msg` 严格 base64（填充规则校验）+ UTF-8 + 无控制字符，编码/解码上限 256/192 与 2732/2048，经共享 `sanitizeInlineText(normalizeLookalikeSpaces(...))` 归一 lookalike 空格并剥离全部不可见/格式字符（`INVISIBLE_RANGES`：软连字符、bidi、变体选择符、tag 字符等），失败整条拒绝、空串→null；未知 key 忽略；后处理 `state !== blocked → kind = null`、`state ∉ {working, blocked} → progress = null`。`normalizeProgramReport` 对任意通道（含 host hook）的报告再次归一（非法 id 回落根记录、`clear` 携带非法非空 id 返回 `null` 视为 no-op 而不降级为清空全部、`app`/`progress`/`kind` 按规则丢弃、`title` ≤192 与 `message` ≤2048 净化裁切），被 `ProgramStatusStore.apply` 与 `BlockStore.recordProtocol` 共用。`ProgramStatusStore` 按 id 键（默认 `""`）存记录、覆盖时缺失字段丢弃、`clear` 空 id 清空全部 / 带 id 删除其子树（`id` 与 `id/` 前缀）、上限 `MAX_PROGRAM_RECORDS = 256`（淘汰最久未更新）、维护各状态计数使 `dropWorkingAndBlocked`/`dropDone` 无记录时 O(1)、`summary()` 按 rank `blocked(4) > error(3) > working(2) > done(1) > idle(0)` 取同 rank 最新 seq、`effectiveApp(id)` 沿 `/` 父路径继承最近 app；`dropWorkingAndBlocked()` 在 OSC 133 `A` 调用、`dropDone()` 在用户看到会话时调用；`programStatusFromState` 映射到五态（`done→finished`、`blocked→waiting-on-user`、`clear→null`）。
- **块元数据（`blocks.ts` / `pump.ts`）**：`CommandBlock` 增加 `progress`（`Osc94Progress | null`）、
  `programStatus`（五态或 null）与 OSC 7501 字段 `programApp` / `programTitle` / `programMessage` /
  `programKind`（均为 null 或缺省）；`Osc133Parser` 产出 `protocol` 项（含 `9;4;`、`1337;Scanline;`、
  `7501;` 指令，`finishOsc` 按 BEL/ST 记录终止符），`OutputPipeline` 接受 `onProtocol` 回调把协议事件
  同时交给 session，第三参数 `onOsc133` 把 OSC 133 事件（`A` 提示符）转给 session。OSC `9;4;0` 清空
  `progress` 但保留最近 `programStatus`；OSC 7501 仅在 `block.state === "running"` 时写入（prompt/idle
  块上的后台程序上报不污染块）：`working` 且 `progress !== null` → `{state:"normal", value}`，`blocked`
  → `{state:"warning", value}`，其余状态下一次报告会清除旧 `progress`（避免残留旧百分比）；`clear` 清空块上 6 个 program/progress 字段；OSC 133 与带内协议仍只是
  **不可信显示提示**，不作为审批/执行权威。
- **会话状态与主机 hook 通道（`session.ts`）**：每个 `TerminalSession` 持有 `agent` 状态（agentId、
  status、action、steps、awaiting）、`programStatus`、`programSummary`（`ProgramSummary | null`，供活动板
  与标签进度）、`agentPaneOpen`、`tokensToday` 与当日 key。私有 `programStore` 保存 OSC 7501 记录树，
  `programStatusOwner`（`"none" | "protocol" | "program"`）解决协议与 OSC 7501 对 `programStatus` 的
  所有权：`1337;Scanline` / `agent-ask` / `settleAgentAsk` / `switchAgent` 设为 `"protocol"`；OSC 7501
  非 `clear` 设为 `"program"` 并让 `programStatus` 跟随 `summary.status`；非程序 owner 下的 `clear` 只更新
  `programSummary` 不动 `programStatus`。OSC 133 `A` 触发 `dropWorkingAndBlocked()` 并同步摘要；
  `markProgramSeen()` 触发 `dropDone()`（焦点切换与 `jumpToAgent` 调用），并在有待合并摘要时同步冲刷。
  带内报告经私有 `handleProtocol` 路径合并调度（80ms `PROGRAM_SUMMARY_MS` 节流，摘要相等不重写 signal；
  `closeActivity()` 读取程序状态前先同步冲刷未决摘要，避免工作/阻塞程序在 80ms 窗口内漏过关窗确认），
  host hook 同步生效。`program-status-query`
  仅在带内管线路径（`reportProtocol` 无法触达，事件上的 `inBand` 字段不可伪造）且 `status() === "running"`
  时先检查限流（`QUERY_REPLY_BURST = 8` 条/秒，查询风暴不产生原生前台探测），再用
  `shellInForegroundHint()` 跳过 shell 自己打印的查询（前台是子程序而非 shell 提示符，避免回复进入
  readline 破坏行跟踪），随后直接
  `pty.write(programStatusQueryReply(bel))`（单条 ~80 字节），
  写入后置 `needsPromptRecovery = true`、`inputLine.resetLine()` 并递增 `promptRevision`，使 rerun/inject
  门禁保持关闭直到提示符恢复。`reportProtocol(event: ProtocolEvent)` 是公开的
  主机 hook 通道：受信任集成（agent hook、插件宿主）可报告与带内协议相同的事件，只更新显示状态与 token
  计数；`agent-ask` 仍由 workspace 走完整信任闸（白名单匹配、影响分析、用户裁决），绝不直接执行。
  `settleAgentAsk(allow)` 结算待审批命令（allow → working/清 awaiting；拒绝 → idle）；`switchAgent(agentId)`
  切换 CLI 预设并重置该 agent 上报状态（waiting 时回 idle）。
- **窗格与活动板状态（`workspace.ts`）**：`openAgentPane/closeAgentPane/toggleAgentPane` 按会话开关
  agent 窗格（`Ctrl+Shift+A` / 命令面板 / 工具栏 sparkles 图标）；`switchAgent` 切换 Claude Code /
  Codex CLI。`ApprovalRequest` 增加 `surface: "global" | "inline"` 与 `agentSessionId`：请求带
  `inline: true`、非不可逆、且该会话的 agent 窗格打开并位于该面板时走 **inline** 审批卡；危险命令或
  窗格关闭/切换时升级/保持为 **global** 审批浮层（`escalateInlineApproval`）。`hasGlobalApproval()`
  仅 global 审批阻止导航/终端输入；inline 审批不阻塞终端。`resolveApproval` 的 allow/allowlist/deny
  均结算 `settleAgentAsk` 并写审计。`requestAgentInstruction(sessionId, text)`（窗格底部输入）与
  `handleAgentAsk(sessionId, command, inBand)`（协议 `ask`）都经 `requestApproval` 过信任闸：带内 OSC 的
  `agent-ask` 标记 `channel: "in-band"`，永不自动命中白名单（必须用户审批），审计事件记录该来源；host hook
  通道的 ask 仍可命中白名单。已知限制见下。
  `agentSummaries()` 汇总跨会话活动行（等待 → 工作中 → 失败 → 已完成 → 空闲排序；已开窗格但无活动
  也算行；含 `source: "agent" | "program"`、`programApp`、`programKind`、`programProgress`、`sessionLabel`/
  `action`/`awaitingCommand`/`waiting`/`agentPaneOpen`）：会话有非 idle 的 `programSummary` 且无 pending
  审批/未结算 awaiting/无 agent 活动（与窗格是否打开无关，空闲时打开窗格不会隐藏等待中的程序）时输出
  `source: "program"` 行（`agentName = app ?? t("program.unnamed")`，
  `action = message ?? title ?? ""`，`awaitingCommand = ""`），否则输出原 agent 行；`agentStatusCounts()`
  轻量统计 `{ total, waiting, waitingAgents, waitingPrograms }`（不建行/不排序，供状态栏与 tab 角标使用）；
  `jumpToAgent(sessionId, openPane = true)` 关闭 radar、`markProgramSeen()` 并聚焦对应会话/按需打开其窗格，
  `focusPanel` 切换焦点时也 `markProgramSeen()`；`addAgentTokens` 累计今日 tokens（上限 1e9）。
  `closeAgentPane` 在 global 审批、粘贴确认、信任规则视图或块详情打开时拒绝关闭。
  `agentRadarOpen` 与搜索/审批/粘贴确认互斥；打开 global 审批或执行导航动作会关闭雷达。
- **Agent 窗格（`terminal/AgentPane.tsx`）**：regular 为终端视图右侧 380px 分割窗格（`w-[380px]`、
  `border-l border-sep bg-card`），同一窗格模型特例可再分屏；compact（<600pt）为全屏覆盖层
  （`absolute inset-0`、`zIndex 10`，覆盖 DockArea 标签条），头部 56px，`‹ 关闭`（`agent-back`）一步
  回到终端，Esc 在无 global 审批时同样关闭 cover；切 Tab 不销毁窗格（`agentPaneOpen` 属 session）。头部：`sparkles` brand 14 + `agent · <CLI>`
  + 菜单（切换 Claude Code / Codex CLI，有 pending 时禁用；关闭窗格）+ 关闭 IconButton。步骤流
  `Scroll`（`agent-steps`）：空态 `agent.empty`；done 行 `play` + `success-text`，note 行 `clock` +
  `warning`；待审批行 `clock warning` + `Request to run: <command> — waiting for approval`（inline
  pending 命令优先，否则 `agent.awaiting`，文本经净化）；inline 审批卡（`term-card`/`term-sep`、
  warning dot、「Approval request」、命令净化、`Allow`（`bg-success/15 text-success-text` 14% chip）/
  `Deny` chip；compact min-h 44；带内 `channel: "in-band"` 请求在卡头显示 warning 图标 +
  `approval.selfReported`「终端输出自报（不可信）」（`agent-approval-self-reported`））。底部输入 `TextField size="md"`（38px、`r-input` 9px）经
  `requestAgentInstruction` 提交，非 `refused` 清空草稿；切换 session 重置草稿；步骤增长自动滚到底。
- **状态栏 Agent 段（`ui/StatusBar.tsx`）**：存在 agent/程序活动时显示 `role="button"` 段
  （`status-agent`）：有等待 → warning dot + `Agent N waiting for approval`（仅有程序等待时显示
  `N program waiting on you`；两者同时存在时显示 `N agent · M program waiting on you`，
  `text-warning-text`）；当前会话开窗格 → `agent:<CLI>`；否则 `Agent N`。
  点击打开/关闭 Agent 活动板。
- **Agent 活动板（`terminal/AgentRadar.tsx`）**：`absolute right-3.5 bottom-10 w-[340px]`（compact
  `left-3 right-3`）、`zIndex 18`、`bg-elevated`、`border-brand/40`、`r-input`、`px-3.5 py-2.5`，
  阴影 `0 12px 40px rgba(0,0,0,0.45)`（原型阴影，已记 DESIGN 偏差）。头部 `sparkles` + `Agent activity`
  + grow + meta `<sessions> sessions · <distinct agents> agents`（按去重 agentId 计数）；行（`role="button"`，`agent-radar-row-<sid>`）：
  8px dot（working primary / waiting warning / finished success / failed danger / idle ink-3）、名称
  semibold + ` · 会话`、最近动作 `text-micro ink-3`（等待且有 `awaitingCommand` 时显示
  `Waiting for approval: <cmd>`；`source === "program"` 行按 kind 显示 `Permission`/`Question`/`Auth`
  标签 + 详情，working 行追加 ` · <progress>%`）、五态状态 chip（primary/warning/success/danger 15% 底 +
  对应文本色、idle `bg-fill-search text-ink-2`）；空态 `agent.radarEmpty`；meta 去重 agent 数把程序行按
  `program:<app>`（未命名程序退化为 `program:<sessionId>`，避免多会话未命名程序被合并计数）计。底部 `Today <tokens> tokens` + grow +
  `Manage rules ›`（compact min-h 44；关闭 radar 并打开 `TrustRules`）。Esc 关闭（存在 global 审批时不
  拦截）；点行 `jumpToAgent` 跳到对应会话/窗格并还焦点（程序行不打开 agent 窗格）。
- **标签角标与进度双锚点（`TerminalScreen.tsx`）**：`SessionTab` 根 `relative self-stretch`，下缘绝对定位
  2px `Progress`（`tab-progress-<panel>`）读取最新块 running 时 `progress`（无 OSC 9;4 但
  `programStatus === "working"` 时 indeterminate），无运行块进度时回落 `session.programSummary()`（working →
  有 progress 用 `normal/value` 否则 indeterminate；blocked → `warning/value`）：determinate 按 value 宽度，
  indeterminate `w-1/2` + `pulse` 动画（`reduceMotion()` 时 `animationName: "none"`）；同会话标签同步显示。
  角标 `tab-badge-<panel>`：有审批 pending 或 `agent.awaiting` → `waiting-on-user`（brand 脉冲 1.4s，reduced
  motion 关闭），否则会话 `programStatus` 为 `failed` 时 danger 红点。工具栏在命令块按钮前新增 `sparkles`
  图标按钮（`agent-toggle-<panel>`，label 打开时 `agent.menuClose` / 关闭时 `palette.cmd.agentPane`，
  `selected` 反映本面板会话窗格打开）。
- **块抽屉扩展（`BlocksPanel.tsx`）**：运行块卡片头部下方显示 `Progress`（`block-progress-<id>`，
  determinate/indeterminate，`working` 且无 OSC 9;4 时回落 indeterminate，pulse 遵循 `reduceMotion()`）；
  块卡片在进度条上方显示 OSC 7501 程序行（`block-program-<id>`：`app · title · kind — message`，空则状态文案），
  块详情（`BlockDetail.tsx`）chips 区显示 `block-detail-program`（`app · title · kind · message`）；头部新增状态筛选菜单（`blocks-filter-<panel>`，All + 五态，选中项
  check primary），筛选后空态显示 `blocks.emptyFilter`，筛选标签显示当前状态。
- **门控**：`TerminalScreen` 在 global 审批、radar 或 compact cover 打开时隐藏 ghost/关闭粘贴确认/阻止
  `mod+v` 与布局聚焦；终端 `readOnly` 在 global 审批或 compact cover 时保持。inline 审批不设终端
  `readOnly`，终端输出与输入继续可用。
- **审批浮层 in-band 警示（`ApprovalOverlay.tsx`）**：`channel: "in-band"` 的全局审批在来源行下方显示
  warning 图标 + `approval.selfReported` 警示条（`approval-self-reported`），与 inline 卡一致；带内请求的
  allow/deny/allowlist 审计事件记录 `channel: "in-band"`，块详情时间线显示本地化提示。
- **已知限制 / 设计映射**：`requestAgentInstruction` 与 `handleAgentAsk` 仍经 `requestApproval`，而后者
  要求该面板 `commandGate(panelId) === "ok"`（shell 前台、提示符已知空、无运行中块）；第三方 agent 若
  直接占用前台 PTY，其 ask/指令会被拒绝并回退 idle/记录拒绝——在 agent 通过主机 hook 通道报告且
  shell 提示符空闲时工作正常，真正占用 PTY 的 agent 会话需后续 agent-session 宿主集成（见
  `docs/gtd/`）。compact cover 覆盖整个 DockArea（含标签条；Android 上底部 Tab Bar 在覆盖层之外，
  设计中的「Tab Bar 保留」映射为覆盖层保留会话/窗格状态并一步返回）；radar 与审批遮挡在窄窗由 `left-3 right-3`
  适配；带内 `status`/`agent`/`step`/`tokens` 与 host hook 共用显示状态，终端输出可伪造这些不可信显示
  提示（ask/审批不受影响，tokens 日累计上限 1e9）；agent 状态与今日 tokens 仅保存在内存（会话关闭/重启
  不保留），跨会话范围是当前 workspace 的标签/窗格（不跨窗口）。
- **测试**：`Agent.test.tsx` 8 项（OSC 9;4、1337;Scanline 解析/净化/上限、agent 状态辅助、tokens/day key、
  块元数据、OSC 7501 严格校验与查询回复、`ProgramStatusStore` 记录树/子树清理/排序与上限、块 store 的
  OSC 7501 元数据/progress/clear）、`ProgramStatus.test.ts` 6 项（带内查询回复与 host hook 不写 PTY/
  限流/foreground 门禁、记录生命周期与 `markProgramSeen`、协议 owner 优先于非程序 clear、host hook 归一化/
  不触发审批/非法 id clear 为 no-op、合并摘要下 `closeActivity` 冲刷、运行块元数据与 progress 清除/
  clear/finished 后不变）、
  `AgentUi.test.tsx` 6 项（窗格/步骤/inline 与升级 global/输入过闸/failed→idle 重置、radar 与
  跳转/规则、带内 ask 不走白名单 + 审计渠道 + inline/global 自报警示 + 日 tokens 上限、zh-CN 与 compact
  cover + Esc、OSC 7501 程序行进入活动板/状态栏 + 开窗格不隐藏 + clear/seen、混合等待状态栏文案）、
  `AgentBlocks.test.tsx` 3 项（运行块进度 +
  状态筛选、working 无 OSC 9;4 的 indeterminate 回落、OSC 7501 块卡/详情/tab 进度）；`.visual/
  AgentPaneApp.tsx` 与 `AgentRadarApp.tsx` 为截图夹具；`current-agent-pane.png` / `current-agent-radar.png`。

## 插件宿主内核（M4 特性 29）

按 [ADR 0001](../docs/decisions/0001-plugin-architecture.md) / [ADR 0002](../docs/decisions/0002-plugin-host-contract.md) 落地的 TSX 侧宿主 registry 与公共扩展 API。**同 VM 信任模型**：`owner` 只是归属与诊断标签，不是安全边界；敏感业务授权必须在宿主 API 层逐次判定。命令贡献已接入命令面板，`status.left` / `status.right` UI slot 与 observe-only 会话/块事件已接入视图；`sessions.list` / `blocks.recent` / `trust.rules` / `audit.recent` / `terminals.status` / `transports.status` / `ai.status` / `plugins.list` 只读授权命名空间已接入工作区真实会话、块、信任规则、审计、终端/传输/AI 与插件 owner 状态；`terminals.exec` / `blocks.rerun` 执行请求经授权检查后进入宿主信任闸（白名单直跑并记 `rule-hit`，否则弹出审批，审批/拒绝落审计并归属 `source: "plugin"`、`actor: "plugin:<owner>"`），不直接写 PTY 字节、不绕过审批；`trust.requestRule` 只发起白名单规则请求（能力 `trust.write`，资源 `scope:global` / `scope:terminal`，默认拒绝并审计），由宿主确认浮层用户批准后才以 `origin: "approval"` 写入规则（批准记 `approval`/`allowlist` 审计并弹白名单 toast，拒绝/Esc/返回记 `deny` 审计，宽匹配显著警示），扩展拿不到直接写规则的能力；`trust.requestRuleRemoval` 只发起移除规则请求（能力 `trust.write`，资源按当前规则作用域 `scope:global` / `scope:terminal`，默认拒绝并审计），由宿主确认浮层用户批准后才移除规则（批准记 `approval`/`remove` 审计并弹移除 toast，拒绝/Esc/返回记 `deny` 审计），扩展拿不到直接改白名单的能力；`terminals.write` 只发起终端写入请求（能力 `terminals.write`，资源 `session:<id>`，默认拒绝并审计），原始文本校验后经宿主确认浮层逐次确认，仅在会话仍运行时写入，批准记 `approval`/`allow` 审计、拒绝/Esc/返回记 `deny` 审计，原始终端输入永不进白名单；`kernel/nshExtensions.ts` 的 `NshExtensionLoader` 磁盘加载 NSH Extensions 并支持运行期安装/卸载、单包启停（`enable`/`disable`/`reload`）与安全模式（开启时禁止激活与安装、吊销已激活扩展的共享 API 与 owner 状态，退出后视是否已激活决定恢复或要求重启）；`kernel/extensionControl.ts` 的 `ExtensionControl` 把 `ExtensionManager` 与 `NshExtensionLoader` 收口为统一状态列表与启停/重载/移除/安全模式控制面（`onChange` 通知宿主刷新），设置页 Plugins 组消费 `ExtensionControl.list()` 展示安全模式开关、托管宿主模块/NSH 包的 `source · version · trust` 元信息、状态 chip、贡献计数、错误与状态提示及 Enable/Disable/Reload 操作，并通过系统文件选择器（`.nshpkg`，上限 64 MiB）调用 `ExtensionControl.install` 安装/升级签名包、经行内确认调用 `ExtensionControl.remove` 卸载 NSH 包，未托管 owner（`core` / 内置 demo）保留为只读行；其余敏感写操作仍待后续批次；settings 贡献已接入设置页。

- **`kernel/registry.ts`**：
  - `PluginKernel` 维护 loaded owner 集合（`syncOwners` 校验/去重/上限 `KERNEL_LIMITS.maxOwners = 32`，移除的 owner 自动回滚并清理 settings）、per-owner ledger、command / theme / UI slot / event listener / settings 注册表与有界诊断（200 条、去除控制字符、300 字符截断）。
  - 注册方法均为 `register(owner, ...)`，owner 必须在 loaded 集合中，否则 `ERR_KERNEL_UNKNOWN_OWNER` 并记诊断；id/key 正则校验（`ERR_KERNEL_INVALID`）。
  - 冲突策略：command id 与 theme id 全局唯一、slot 内 UI contribution id 唯一，冲突拒绝新注册（`ERR_KERNEL_CONFLICT`）；仅 trusted owner 可 `{ replace: true }`，否则 `ERR_KERNEL_UNTRUSTED_REPLACE`；替换后在替换项 disposer 时恢复旧注册（旧 owner 先被回收则不再恢复）。
  - `registerTheme(owner, def, options?)` / `themeInfo(id)` / `listThemes()`：`ThemeDef.id` 为 `^[a-z][a-z0-9-]{0,31}$`，`label`/`hint` 支持 `string | locale map | (() => string)`（provider 每次读取时执行并净化截断，抛错/非字符串标签回退 id），`accent` 限 `brand|warning|primary`，可选 `palette` 要求 16 个 `#RRGGBB` 且 `ansi[0] === background`（统一大写），`cursorSlot` 为 0..15（默认 2），`order` 排序；`listThemes()` 按 order 再按注册序，`snapshot().themes` 含净化后的主题信息。
  - `CommandDef.title` 可为字符串或 `() => string` provider：字符串在注册时净化截断，provider 在每次 `commandInfo`/`listCommands` 调用时执行并净化截断（抛错或返回非字符串回退空标题），供第一方命令随当前 locale 显示；`listCommands` 标题仍为字符串副本。
  - 所有注册返回幂等 disposer（从 ledger 与 registry 同步移除）；`disposeOwner` 逆序回滚，默认清理该 owner 的 settings（`{ keepSettings: true }` 可保留）；每次 `newRegistration` 都计入上限检查。
  - 上限（`KERNEL_LIMITS`，集中定义）：每 owner 32 command / 8 theme / 32 UI / 16 listener / 32 setting；全局 128 command / 32 theme / 128 UI / 64 listener / 128 setting；单个 setting 值 ≤4096 字符；theme label ≤80 / hint ≤200 字符；超限 `ERR_KERNEL_LIMIT`。settings 配额按存储键计数，`keepSettings` 保留的条目仍占配额。
  - `events` 为 observe-only：`on(owner, event, listener)` / `emit(event, payload?)` 返回送达数；listener 同步抛错或异步 reject 被隔离并记为 `ERR_KERNEL_LISTENER_FAILED` 诊断，不影响宿主与其他 listener。
  - `runCommand(id, args?)` 异步执行；未知 id 返回 `false`，handler 抛错/reject 记 `ERR_KERNEL_COMMAND_FAILED` 并返回 `false`。
  - `snapshot()` 导出 owners / commands / themes / UI（按 order 再按注册序）/ events / settings 键（不含值），用于插件管理界面与 profile 组合树。
  - `subscribe(listener)` 在注册/释放/settings/owner 对账变更后通知宿主视图刷新（listener 异常隔离，返回幂等取消函数）。
- **`kernel/hostApi.ts`**：
  - `createExtensionApi(kernel, composition?)` 返回冻结的共享 `ExtensionApi`（`version = KERNEL_API_VERSION = 1`；命名空间 `commands.register`、`themes.register`、`ui.slot`、`events.on`、`settings.{get,set,remove}`、`diagnostics.report`、`services.{effect,provide,provideFactory,get}`），按 ADR 0002 以 `register(owner, ...)` 自报并校验。
  - `kernel/manager.ts`：`ExtensionManager` 管理已加载扩展目录（`register({ id, version?, trusted?, activate(api) })`，id 复用 owner 正则、版本净化截断、重复 `ERR_KERNEL_CONFLICT`、上限 32）与状态机 `disabled`/`running`/`failed`/`blocked`：`enable`（幂等、失败回滚并记录 `ERR_KERNEL_ACTIVATE_FAILED` 消息供重试）、`disable`（保留目录并回滚）、`reload`（回滚后重新激活）、`remove`（回滚并移出目录）、`setSafeMode(on)`（阻断全部非 trusted 扩展、保留 remembered `wanted`，退出安全模式后自动恢复被阻断模块；trusted 内置模块不受影响）、`list()`/`status()`（状态、错误、commands/UI/diagnostics 计数）、`dispose()`。`activate(api)` 接收单一共享 `ExtensionApi`，与 NSH `Extensions.activate(api)` 语义对齐；磁盘加载/`nshpkg` 安装仍待后续。
  - `kernel/authorization.ts`：`AuthorizationKernel` 提供业务授权与审计（ADR 0002 §3）。命名空间 `sessions`/`terminals`/`transports`/`blocks`/`ai`/`trust`/`audit`/`plugins`，能力名 `namespace.action`（`action` 为小写字母开头的 `[a-z0-9_-]{1,32}`）；策略按 `owner + capability + resource` 存储（`resource` 省略表示通配，≤160 字符且不得含控制/不可见字符），`allow`/`deny`/`setPolicy`/`clearPolicy`/`clearOwner`/`policiesList` 仅宿主/用户侧调用（扩展拿不到）；`check(owner, capability, resource?, context?)` 永不抛错：非法输入 `invalid`、未加载 owner `unknown-owner`、显式 deny 优先于 allow（精确与通配同时存在时 deny 胜出）、显式 allow 为 `policy-allow`、否则默认拒绝 `default-deny`；每次 check 记入有界审计环（`AUTHORIZATION_LIMITS.audit = 200`，含 `id/at/owner/capability/resource?/decision/reason/session?/block?`，owner/资源/上下文去控制字符并截断，`audit(owner?)` 返回副本、`clearAudit(owner?)`）；策略上限每 owner 32 / 全局 128（更新已有键不占新配额）。`ExtensionApi.authorization.check(owner, capability, resource?, context?)` 要求 owner 已加载（否则 `ERR_KERNEL_UNKNOWN_OWNER`）；`PluginHost` 持有 `authorization`，`syncOwners` 移除 owner、`uninstall` 与 `dispose` 时清理其策略；`sessions`/`blocks`/`trust`/`audit` 与只读 `terminals`/`transports`/`ai`/`plugins` 命名空间已接入授权，敏感写/执行操作已逐步接入审批或确认链路（`terminals.exec`/`blocks.rerun`/`trust.requestRule`/`terminals.write`/`sessions.create`/`sessions.close`），其余待后续。
  - `kernel/namespaces.ts`：`NamespaceHost` 提供 `sessions.list(owner)`、`blocks.recent(owner, sessionId, limit?)`、`trust.rules(owner)`、`audit.recent(owner, limit?)`。每次先经 `AuthorizationKernel.check`（`sessions.read` 无资源；`blocks.read` 资源 `session:<id>` 且上下文 `{ session }`；`trust.rules` / `audit.read` 无资源；默认拒绝、每次决策审计），拒绝抛 `ERR_KERNEL_DENIED`；未知/非法 `sessionId` 抛 `ERR_KERNEL_INVALID`；provider 异常安全回退空数组。返回净化有界副本：会话最多 32（id 校验去重、title 160 单行、status 白名单回落 `starting`、cols/rows 1..10000）、块最多 50（`limit` 默认 20、state 白名单、command 1024 单行、output 4096 保留换行/制表（CRLF/CR 归一为 LF、非 ASCII 空格归一为空格）去其余控制/不可见字符后 `clipTextEnd`、exitCode 0..255 或 null、时间戳安全整数）、信任规则最多 200（id 去重 64、pattern 200 去不可见字符并保留空格、scope/origin 白名单、hits 0..1e9、时间戳安全整数、workspaceId 64）、审计事件最多 200（`limit` 默认 50 最新优先，id 去重、kind/decision/source 白名单、blockId 或 null、command 512 单行（与审计存储同源的 `cleanAuditCommand`：保留首尾/全空白、去控制/不可见、lookalike 空格归一、超长以 `…` 标记）、actor/detail 160、ruleId 64、rulePattern 200、仅保留 `in-band` 渠道标记）。`ExtensionApi.sessions.list` / `blocks.recent` / `trust.rules` / `audit.recent` 先校验 owner 已加载；`PluginHost.namespaces` 与第 4 构造参数 `hostData?: HostNamespaceProvider`；`workspace` 注入实时会话摘要、`session.recentBlocks(limit)` 快照、`trustRules()` 与最新优先审计（`auditEvents().slice(-limit).reverse()`）provider。只读状态命名空间：`terminals.status(owner)`（`terminals.read`；`{focusedSession, approvalPending}`，会话 id 校验或 null）、`transports.status(owner)`（`transports.read`；`kind` pty/web、`platform` 白名单、`remote` 布尔）、`ai.status(owner)`（`ai.read`；`{provider, model, ghostCompletion, explain, timeoutMs}`，provider 白名单、model 128 单行、timeoutMs 1000..120000，绝不返回 endpoint 或 apiKeyEnv）、`plugins.list(owner)`（`plugins.read`；owner 去重上限 32，`{id, trusted, commands, ui, diagnostics}` 计数 0..1e9）；对应 provider `readTerminalStatus?`/`readTransportStatus?`/`readAiStatus?`/`listPlugins?`；`ExtensionApi` 增冻结 `terminals.status`/`transports.status`/`ai.status`/`plugins.list`，workspace 注入聚焦会话与审批状态、`platform.os` 传输、`config.ai`（不含密钥/端点）与 kernel snapshot 插件计数。执行请求命名空间：`terminals.exec(owner, sessionId, command, task?)`（能力 `terminals.exec`，资源 `session:<id>`，上下文 `{session}`；命令 trim 后 1..1024 字符且不得含控制/不可见字符，否则 `ERR_KERNEL_INVALID`）与 `blocks.rerun(owner, sessionId, blockId)`（能力 `blocks.exec`，资源 `session:<id>`，上下文 `{session, block}`；blockId 须为非负安全整数）；provider `requestExec?`/`requestBlockRerun?` 返回 `allowed`/`pending`/`refused`，异常安全回落 `refused`；workspace 以 `source: "plugin"`、`actor: "plugin:<owner>"` 调用 `requestApproval`（执行与重跑都经过 `isRerunAllowed`、白名单与审批覆盖层，`rule-hit`/`approval`/`deny` 审计均带 source/actor）；规则请求命名空间 `trust.requestRule(owner, pattern, scope?)`（能力 `trust.write`，资源 `scope:global` / `scope:terminal`，默认拒绝并审计；pattern trim 后 1..200 字符且不得含控制/不可见字符或仿冒空格 lookalike blanks，否则 `ERR_KERNEL_INVALID`）经 provider `requestTrustRule?` 返回 `pending`（打开宿主确认浮层）/`refused`（忙、非法、重复、上限或 provider 异常），扩展永远只拿到 `pending`/`refused`，宿主仅在 `resolveRuleApproval("allow")` 后调用 `addTrustRule(pattern, scope, "approval")` 并写 `approval`/`allowlist` 审计（`blockId: null`、无 `command`、带 `ruleId`/`rulePattern`、`source: "plugin"`、`actor: "plugin:<owner>"`），拒绝/Esc/返回写 `deny` 审计；规则请求 pending 时 `requestApproval` 与其他规则请求均 `refused`（`transientHostOverlayOpen()` 同时覆盖 keybar 编辑器/隧道表单/SFTP 冲突/块详情/规则视图等会叠加的宿主浮层），批准写入失败时保留浮层并显示本地化错误而不记成批准，`terminals.status().approvalPending` 同时反映执行审批与规则请求；`hasGlobalApproval`/`handleBack`/`dispose` 均纳入或清理该状态。规则移除请求命名空间 `trust.requestRuleRemoval(owner, ruleId)`（能力 `trust.write`，资源按当前规则作用域取 `scope:global` / `scope:terminal`，未知规则按 `scope:global` 检查；先授权，再校验规则 id 格式，未知规则或 provider 失败回落 `refused`）经 provider `requestTrustRuleRemoval?` 返回 `pending`/`refused`，从不直接写白名单；workspace `hostRequestTrustRuleRemoval` 仅打开确认浮层（`RuleApprovalRequest.action: "remove"`、`ruleId`、原规则 `pattern`/`scope`/`wide`），`resolveRuleApproval("allow")` 仅在规则仍存在时移除并记 `approval`/`remove` 审计（`blockId: null`、无 `command`、带 `ruleId`/`rulePattern`、`source: "plugin"`、`actor: "plugin:<owner>"`，`detail` 为作用域）并弹 `Rule removed` toast，规则已消失则保留浮层设 `error: "missing"` 且不记批准，若规则 id 仍在但 pattern/scope 因跨标签页同步变化则刷新浮层快照并设 `error: "changed"` 要求重新批准（`applyExternalTrust` 收到 `rules.json` 同步时同样复核待确认请求），移除与审计以当前实际规则为准；拒绝/Esc/返回记 `deny` 审计（含 `ruleId`）且规则不变；浮层复用 `TrustRuleOverlay` 的撤销文案与危险确认按钮。终端写入请求命名空间 `terminals.write(owner, sessionId, text, task?)`（能力 `terminals.write`，资源 `session:<id>`，上下文 `{ session }`；先校验 `sessionId`，再授权，最后校验 text 与 task，未授权非法输入也留 deny 审计；text 须为字符串且长度 1..256 码点、仅允许空格/`\t`/`\n`/`\r`、拒绝其余 C0/C1/DEL 与共享 `kernel/safeChars.ts` `WRITE_UNSAFE_CHAR` 的扩展不可见字符（ALM、双向、零宽、行/段分隔、变体选择符、BOM、蒙古文/韩文填充、音乐/标签/变体选择符补充区），不 trim 保留空白；task 经 `cleanLine`）经 provider `requestTerminalWrite?` 返回 `pending`/`refused`，异常安全回落 `refused`；workspace `hostRequestTerminalWrite` 在 disposed/其他宿主浮层/会话不存在或非 running/无 panel 映射时拒绝，否则关闭 agent radar、重置 ghost 并设置 `TerminalWriteRequest`（含 `preview: terminalWritePreview(text)`、`multiline`、`actor: "plugin:<owner>"`、`task`）；`resolveTerminalWrite("allow")` 仅在会话仍 running 时清请求并 `session.send(data)`、记 `approval`/`allow` 审计（`blockId: null`、`command: preview`、`detail: task || sessionLabel`、`source: "plugin"`、`actor: "plugin:<owner>"`），会话已停则保留浮层设 `error: "unavailable"` 且不记批准；deny/Esc/返回记 `deny` 审计且不写终端；原始输入永不进白名单；`hasGlobalApproval`/`handleBack`/`clearApproval`/`dispose` 与 `transientHostOverlayOpen()` 均纳入该状态；`safeText.ts` 新增 `terminalWritePreview(text, max = 256)`（可逆转义：字面 `\`→`\\`、CR/LF/TAB→`\r`/`\n`/`\t`、控制/不可见字符→`\uXXXX`/`\u{XXXXX}`；默认 256 覆盖允许写入的全部码点，最坏 2 倍展开 ≤512 与审计 `command` 上限一致，超出仅防御路径追加 `...`，预览与审计一致且不隐藏尾部载荷）。会话生命周期敏感写命名空间：`sessions.create(owner): string | null`（能力 `sessions.write`，资源 `workspace`，默认拒绝并审计；provider `openSession?()` 经 `newTab()` 开新会话，返回 id 经 `SESSION_ID` 校验，非法/异常/宿主浮层或 disposed 回 `null`）与 `sessions.close(owner, sessionId, task?): HostSessionCloseOutcome`（先校验 sessionId，再以 `sessions.write` on `session:<id>` 授权并审计，task 经 `cleanLine` 截断 160；provider `requestSessionClose?` 返回 `pending`/`refused`，异常回落 `refused`）；workspace `hostOpenSession`/`hostRequestSessionClose` 在 disposed、其他宿主浮层、会话或 panel 缺失时拒绝，否则关闭 agent radar、重置 ghost 并设置 `SessionCloseRequest`（`sessionLabel: session.title().trim() || "terminal"`、`actor: "plugin:<owner>"`），宿主仅在 `resolveSessionClose("allow")` 且会话仍存在、panel 映射与布局仍匹配时清请求并 `closePanel`，记 `approval`/`allow` 审计（`blockId: null`、无 `command`、`detail: task || sessionLabel`），不满足则保留浮层设 `error: "unavailable"`；拒绝/Esc/返回记 `deny` 审计；会话关闭永不进白名单、无 `rule-hit`；`hasGlobalApproval`/`handleBack`/`clearApproval`/`forgetPanel`（面板关闭按拒绝收口）/`requestAiCommand` busy/`transientHostOverlayOpen()` 均纳入该状态；`newTab(anchorPanel?)` 改为返回新会话 id 并在 `addTab` 失败时清理会话并 emit `session.disconnect`。块删除敏感写命名空间：`blocks.delete(owner, sessionId, blockId, task?): HostBlockDeleteOutcome`（先校验 `sessionId`，再以 `blocks.delete` on `session:<id>` 先授权并审计（即使 `blockId` 非法，未授权探测也留 deny 审计），上下文 `{ session, block }`；`blockId` 须为非负安全整数否则 `ERR_KERNEL_INVALID`；task 经 `cleanLine`（含 `WRITE_UNSAFE_CHAR`）截断 160；provider `requestBlockDelete?` 返回 `pending`/`refused`，异常回落 `refused`），扩展永远只拿到 `pending`/`refused`，从不直接删除块；workspace `hostRequestBlockDelete` 在 disposed、`transientHostOverlayOpen()`、会话/块缺失、块非 `done` 状态或无 panel 映射时拒绝，否则关闭 agent radar、重置 ghost 并设置 `BlockDeleteRequest`（含 `sessionId`/`panelId`/`blockId`、`sessionLabel: session.title().trim() || "terminal"`、`command: clipTextEnd(sanitizeInlineText(block.command), 512) || #<id>`、`actor: "plugin:<owner>"`、`task`）；宿主仅在 `resolveBlockDelete("allow")` 且会话/panel/块仍存在且块仍 `done` 时清请求并 `deleteBlock(panelId, blockId)`，记 `approval`/`allow` 审计（`blockId: 块 id`、`command: 已展示命令`、`detail: task || sessionLabel`、`source: "plugin"`、`actor: "plugin:<owner>"`），不满足则保留浮层设 `error: "unavailable"` 且不删除、不记批准/不记审计（仅明确批准或拒绝才写审计）；拒绝/Esc/返回（`dismissBlockDelete()`）记 `deny` 审计且不删除；块删除永不进白名单、无 `rule-hit`；`hasGlobalApproval`/`handleBack`/`clearApproval`/`forgetPanel`（面板关闭按拒绝收口）/`requestAiCommand` busy/`transientHostOverlayOpen()`/`dispose` 均纳入该状态；浮层 `terminal/BlockDeleteOverlay.tsx` 由 `TerminalScreen` 在 `blockDeleteRequest() !== null` 时渲染，中文/compact 断言与浮层行为由 `terminal/BlockDelete.test.tsx` 覆盖，截图见 `docs/screenshots/current-block-delete.png`（`.visual/BlockDeleteApp.tsx`）。`kernel/namespaces.ts` 抽出私有 `requireBlockId(blockId)`（非负安全整数否则 `ERR_KERNEL_INVALID`）供 `blocks.rerun`/`blocks.delete`/`ai.explain` 复用。AI 解释请求命名空间 `ai.explain(owner, sessionId, blockId, task?): HostAiExplainOutcome`（`"pending" | "refused"`；先校验 `sessionId`，再以 `ai.explain` on `session:<id>` 先授权并审计（未授权非法 `blockId` 的探测也留 deny 审计），上下文 `{ session, block }`；`blockId` 经 `requireBlockId` 校验；task 经 `cleanLine` 截断 160；provider `requestAiExplain?` 仅返回 `pending`/`refused`，异常回落 `refused`；`ExtensionApi.ai.explain(owner, sessionId, blockId, task?)` 绑定 owner，扩展只拿到 `pending`/`refused`，永远看不到 endpoint、`apiKeyEnv` 或响应体）。workspace `hostRequestAiExplain` 拒绝 disposed、`transientHostOverlayOpen()`、`ai.explain` 关闭、AI 配置不可解析（`resolveAi` 抛错）、会话/块缺失、块非 `done`、无 panel 映射，否则关闭 agent radar、重置 ghost 并以共享净化裁剪管道 `explainBlockPreview(block)` 设置 `AiExplainRequest`（含 `sessionId`/`panelId`/`blockId`、`sessionLabel: sanitizeInlineText(session.title().trim()) || "terminal"`、`command`/`output`/`commandTruncated`/`outputTruncated`（直接存已净化裁剪的 `explainBlockPreview` 结果，与 provider payload 逐字符一致；批准/拒绝审计的 `command` 另经 `clipAuditCommand` 同源净化、保留首尾/全空白、512 上限以 `…` 标记）、`actor: "plugin:<owner>"`、`task: explainTaskInfo(...).text`、`taskTruncated: request.taskTruncated || info.truncated`（`HostAiExplainRequest.taskTruncated`；namespace `cleanLineBounded` 截断 160 时置位）、`provider: aiProviderName(...)`、`local: isLocalAiConfig(ai)`；会话/块查找校验 `session.id === request.sessionId`）；宿主仅在 `resolveAiExplain("allow")` 且会话/panel/块仍存在、面板仍在当前布局（`allPanels(layout).includes`）、块仍 `done`、`ai.explain` 开启且 `resolveAi` 成功、且 `aiProviderName(resolved.provider)` 与 `isLocalAiConfig(ai)` 仍与请求记录一致（不一致经 `failAiExplain(..., t("aiExplain.configChanged"))` 拒绝，`retryable: false`、不写批准审计、不调用 provider）时，先预构造 `buildExplainMessages(block, aiLocale, request.task)`（构造抛错经 `failAiExplain(..., aiErrorMessage("invalid-response"))` 收口，不卡 loading）再清请求并置 `loading: true`，记 `approval`/`allow` 审计（`blockId`、`command`（`clipAuditCommand` 同源净化、512 上限 `…` 标记）、`detail: task || sessionLabel`、`source: "plugin"`、`actor`），再以 `AbortController` 在宿主侧调用 `chatComplete(ai, messages, { signal, fetchImpl: aiFetch, env: aiEnv })`，成功后把净化裁剪后的响应（`clipTextEnd(sanitizeMultilineText(result.text).trim(), MAX_AI_EXPLAIN_CHARS)`）写入块 `aiExplain` 并记 `kind: "ai"` 审计（`detail: "<provider> (local)"` 或 provider 名），净化后为空则留在浮层设 `invalid-response` 且 `retryable: true`；失败则保留浮层设本地化 `errorText`（`aiErrorMessage(details.code, details.status)`，不泄露上游响应体）并设 `retryable`（仅 `http`/`timeout`/`network`/`invalid-response`）允许再次批准（每次批准各记一条 approval 审计）；预检失败统一经 `failAiExplain(request, error, errorText?)` 设 `error: "unavailable"`（块/会话/面板消失）或 `errorText`（`ai.explain` 关闭用 `aiExplain.disabled`，`resolveAi` 失败用 `aiErrorMessage`，均 `retryable: false`）且不写批准审计；`aiExplainPhase === "pending"` 时再次 allow 返回 `false`，deny/cancel abort 在途调用且不写额外审计；拒绝/Esc/返回（`dismissAiExplain()`）记 `deny` 审计；块解释永不进白名单、无 `rule-hit`；`hasGlobalApproval`/`handleBack`/`clearApproval`/`forgetPanel`（面板关闭按拒绝收口，在途则静默取消）/`requestAiCommand` busy/`transientHostOverlayOpen()`/`dispose` 均纳入该状态；`TerminalScreen` 以 `locale()` 调用 `workspace.configure(config(), locale())` 使提示词语言跟随 locale（省略 locale 时保留上次值）；`ai/prompts.ts` 导出 `EXPLAIN_OUTPUT_CHARS = 4000`/`EXPLAIN_COMMAND_CHARS = 2000`、`explainBlockPreview(block)` 与 `explainTaskInfo(task)`（返回 `{ text, truncated }`，`EXPLAIN_TASK_CHARS = 160`；`sanitizeExplainTask` 取 `.text`）（与 `buildExplainMessages`/`buildFixMessages` 共用 `explainPayload`：先经共享 `safeText` 净化（含 `WRITE_UNSAFE_CHAR` 同源不可见字符与 lookalike 空格归一）、再按 2000/4000 上限 `clipTextEnd` 裁剪并基于净化后文本标记截断，预览与 provider payload 逐字符一致；审计 `command` 由 `clipAuditCommand` 同源净化、保留首尾/全空白、512 上限以 `…` 标记）；`buildExplainMessages(block, locale, task = "")` 对失败块（非零 exit code）问原因与下一步，对其他已完成块问命令做了什么与输出含义，`task` 作为不可信目标提示写入 system 说明与 user JSON；`terminal/AiExplainOverlay.tsx` 的 `taskTruncated` 时显示 `ai-explain-task-truncated`（`aiExplain.taskTruncated`）提示，配置变更拒绝时显示 `aiExplain.configChanged` 且禁用批准（需 deny 后重新发起）；`kernel/namespaces.ts` `cleanLineBounded` 与 `cleanOutput`（CRLF/CR→LF、lookalike 空格→空格、去控制/不可见后 `clipTextEnd`）、`kernel/safeChars.ts` `inRanges` 二分查找、`terminal/blockView.ts` `blockOutputPreview` 64 KiB 边界不切裂代理对、`trustRequestRule` 拒绝 lookalike 空格；浮层在 `error === "unavailable"` 或任意非 `retryable` 错误（块消失、`ai.explain` 关闭、配置不可用）时禁用批准，provider 可重试错误后保留浮层并把批准标签改为 `aiExplain.retry`；浮层 `terminal/AiExplainOverlay.tsx` 在 `aiExplainRequest() !== null` 时渲染（标题 `text-ink-title` + `ink-1` 图标保证浅色 AA 对比度、命令框 `Scroll max-h-[140px]` 与输出框 `Scroll max-h-[120px]`、截断提示、working/error live region、`accessibilityDescription`、compact 用 `pt-[72px] pb-3` + `w-full h-full` + 可滚动正文），测试见 `terminal/AiExplainRequest.test.tsx`，截图见 `docs/screenshots/current-ai-explain-request.png`（`.visual/AiExplainApp.tsx`）。隧道规则请求命名空间 `transports.requestRule(owner, hostId, draft, task?): HostTransportRuleOutcome`（`"pending" | "refused"`；先校验 `hostId`（string，空串表示全局规则库，否则 id 格式/64 字符内），再以 `transports.write` on `scope:global` 或 `host:<id>` 先授权并审计（未授权非法 draft 探测也留 deny 审计）；`cleanTransportRuleDraft` 校验 draft 对象与字段类型、name trim 1..64 无控制/不可见/lookalike 空格、kind ∈ local/remote/dynamic、bindHost/targetHost trim ≤253 无控制/不可见/lookalike 空格且非空时匹配 `/^[A-Za-z0-9._:[\]-]+$/` 且不以 `-` 开头、bindPort/targetPort 为 0..65535 整数或数字字符串（空串与 `"0"` 保留为自动端口），否则抛 `ERR_KERNEL_INVALID`；task 经 `cleanLineBounded` 截断 160 并返回 `taskTruncated`；provider `requestTransportRule?` 仅返回 `pending`/`refused`，异常回落 `refused`；`ExtensionApi.transports.requestRule` 绑定 owner，扩展永远只拿到 `pending`/`refused`、从不直接写 vault）。workspace `hostRequestTransportRule` 拒绝 disposed、`transientHostOverlayOpen()`、vault 未 ready 或 loadError、`hostId` 非空且主机不存在/非 ssh/无 tunnel 服务、`validateTunnelRuleDraft` 冲突或非法，否则关闭 agent radar、重置 ghost 并设置 `transportRuleRequest`（`hostId`/`scope`/`owner`/`resource`/`hostLabel`（空 hostId 用 `tunnel.scopeGlobal`，否则主机名净化后回退 address）/`affectedHosts`（仅 global：打开的 tunnel tabs 按 hostId 去重，任一 connected 视为已连接）/净化后的 `name`/`kind`/`bindHost`/`bindPort`/`targetHost`/`targetPort`（端口统一为字符串）/`wildcard`/`dynamic`/`actor: "plugin:<owner>"`/`task`/`taskTruncated`/`requestedAt`；不设 `saving`）；`resolveTransportRule("deny")` 或 `dismissTransportRule()` 记 `deny` 审计（`command: transportRuleAuditCommand(request)`：kind + bind（remote 自动端口 `0`/空写 `auto`，空 bindHost 按 hostLabel/localhost 解析）+ ` → ` + target（dynamic 为 `dynamic`）经共享 `clipAuditCommand` 净化，`detail: task || hostLabel`，`blockId: null`，`source: "plugin"`，`actor: "plugin:<owner>"`，无 `ruleId`）；`resolveTransportRule("allow")` 依次复检 owner 仍加载且 `transports.write` 未撤销（`AuthorizationKernel.evaluate` 不写审计；失败 `revoked`/`retryable: false`）、vault 可用（`unavailableStore`/`retryable: true`）、主机仍存在且 ssh+tunnel（`unavailable`/`retryable: false`）且名称未变（`hostChanged`/`retryable: true` 并更新 `hostLabel`）、`validateTunnelRuleDraft`（失败为对应 tunnel 错误键、不可重试），通过后置 `saving: true`、经 connected 优先的 `tunnelForRuleScope` 调用活动 tunnel 的 `saveRule` 或 `vault.saveTunnelRule`（`hostId = scope === "global" ? "" : hostId`，保留原规则 `paused`，保存成功且有活动 tunnel 时更新 runtime 行并在连接中且未暂停时 `startRule` 启动转发，启动失败记为 error 行与事件日志），成功清请求并写 `approval`/`allow` 审计（带新 `ruleId`）；保存失败保留浮层、清 `saving` 并设 `error: "storage"`，不写批准审计；`saving` 期间重复 allow/deny 返回 `false`；拒绝/批准均永不进白名单、无 `rule-hit`；`handleBack`/`hasGlobalApproval`/`requestAiCommand`/`requestApproval`/`openKeybarEditor`/`openPalette`/`openTrustRules`/`openBlockDetail`/`closePanel`/`clearApproval`/`terminals.status().approvalPending` 均纳入该状态，`dispose` 静默清理不审计；`terminal/tunnel.ts` `saveRule` 按作用域解析 `hostId` 并为新建规则补 `paused: false`、`startRule` 成功用 SSH 返回的 `bind`/实际端口（remote 自动端口）更新 runtime 行并记 `tunnel.ruleStarted`（含监听地址），失败记 `tunnel.ruleFailed`；`terminal/TunnelPanel.tsx` `ruleErrorMessage` 映射 `storage` → `tunnel.ruleDraftSaveFailed`（含 `hosts.errorStorage`），其余映射 `hostErrorKey`；`terminal/TransportRuleOverlay.tsx` 在 `transportRuleRequest() !== null` 时渲染（`w-[560px]`/compact `w-full h-full` 确认卡片、`role="alertdialog"`、`term` 0.45 遮罩、`danger` 头部 `warning` 图标 + 标题、来源/目标/任务行、任务截断提示、黑底规则预览框（名称/类型/路径，remote 自动端口显示 `transportRule.portAuto`、空 bindHost 在 global 作用域显示 `transportRule.serverDefault`（其余 `transportRule.loopback`）、dynamic 目标显示 `tunnel.targetDynamic`）、wildcard/dynamic 警示条、固定在滚动区外的错误条（`role="alert"` live region；`unavailable` 主机不可用 / `unavailableStore` vault 不可用 / `revoked` 权限已撤销 / `hostChanged` 主机已改名 / 其余 `ruleErrorMessage`；可重试错误主按钮显示 `Retry`，永久错误禁用批准）、固定在滚动区外的 warning 框（按作用域 `transportRule.warning` 或 `transportRule.warningGlobal`）与 note（`ink-2`）、批准按钮 `Save rule`/`Retry`（success `check`，saving busy 或永久错误时禁用；wildcard 地址需二次确认并切换为 danger `tunnel.wildcardConfirm`，确认状态绑定请求状态）与 `Deny`（secondary `close`，saving 时禁用），Esc/back 拒绝；global 请求显示受影响 tunnel tabs 行），测试见 `terminal/TransportRuleRequest.test.tsx` 与 `terminal/TransportRuleUi.test.tsx`，截图见 `docs/screenshots/current-transport-rule-request.png`（`.visual/TransportRuleApp.tsx`）。
  - `kernel/composition.ts`：`CompositionKernel` 提供 Cordis 语义的 owner 作用域 `scope(owner)`：`ctx.effect(fn)` 立即执行并登记可逆清理、手动 disposer 幂等、owner 回滚按逆序并隔离 cleanup 异常；`ctx.provide(name, value, { inject?, dispose? })` / `ctx.provideFactory(name, create, …)` 服务带注入依赖，依赖未满足时 pending、满足后激活（`create(deps)` 收到冻结依赖表），依赖消失时停用（调用 `dispose`）并级联、依赖恢复后自动重新激活；服务名全局唯一（冲突 `ERR_KERNEL_CONFLICT`）、factory 失败记 `ERR_KERNEL_SERVICE_FAILED` 并回滚抛错；typed events `ctx.on`/`ctx.emit` 同步/异步 listener 错误隔离为 `ERR_KERNEL_LISTENER_FAILED`；`COMPOSITION_LIMITS`（32 owners、每 owner 64 effects / 16 services / 16 listeners、全局 64 services / 64 listeners、每服务 ≤16 依赖、诊断 200 条）。`PluginHost` 通过 `events` bridge 复用 `PluginKernel` 的 observe-only 事件总线（不另建第二套监听 ledger），诊断转发到 kernel；`activate(owner, (ctx) => …)` 自动创建 owner scope，`uninstall`/激活失败回滚/`dispose`/`syncOwners` 同时回滚组合内核与 registry。
  - `LifecycleGate` 串行化 install/uninstall/enable/disable/reload；任务回调执行期间重入 `run` 立即以 `ERR_KERNEL_REENTRANT` reject。
  - `kernel/uiSlots.ts`：`STATUS_SLOTS` / `UI_SLOT_LIMITS` / `PluginStatusItem`，`readStatusSlot(slot)` 与 `readStatusSlots()` 读取声明式 `data` 契约 `{ label, tone?, commandId?, tooltip? }`，去控制/不可见字符并转单行、`label` 48 / `tooltip` 96 截断、未知 tone 回落 `default`、只保留指向现存 command 的 `commandId`、每 slot 最多 4 项；`runStatusItem(kernel, item)` 执行贡献命令。
  - `TerminalWorkspace` 持有 `plugins: PluginHost`（`terminal/workspace.ts`），启动时预载受信任内置 `core` owner，并通过公开 `plugins.api.commands.register("core", …)` 注册 7 个第一方 Ctrl+K 命令（`commands.ts` 目录提供标题 key/图标/快捷键键与 focus 元数据，标题为 `() => t(titleKey)` 动态 provider），经 `plugins.api.themes.register("core", …)` 注册 phosphor/amber/ice 三个核心主题（`CORE_CRT_THEME_DEFS`），`dispose()` 时随 host 释放；`themeList()` / `themeInfo(id)` 透出注册表，`pluginRevision()` 在 `kernel.subscribe` 时 bump，驱动设置页主题选择器与 `Palette` 打开期间动态刷新；订阅 `kernel.subscribe` 维护 `pluginStatusLeft` / `pluginStatusRight` 响应式信号（注册/卸载自动增减），`runPluginStatusItem(item)` 执行对应命令；`Palette` 的 Commands 分组读取 `core` 命令并附加目录元数据，其他 owner 进入 Plugin commands 分组，二者都执行 `kernel.runCommand()`；`SettingsView` 主题选择器读取 `themeList()`，`TerminalScreen` 按 `themeInfo(config().theme)` 应用主题，`StatusBar` 显示主题注册表标签并在左侧/右侧状态条渲染插件 pill（tone 使用语义 token、可点击项为 `role="button"`，compact 各 slot 最多显示 1 项，testID `status-plugin-<id>`）。
  - observe-only 会话/块事件：`workspace` 在会话建立/销毁时发 `session.connect` / `session.disconnect`（`{ session }`），在会话自身 80ms 节流块 revision 后发 `terminal.block`（`{ session, block: { id, state, exitCode } }`，仅 running/done，不含 command 文本或 output）；事件不进逐字节/逐帧热路径。
  - `kernel/nshExtensions.ts`：`NshExtensionLoader` 经可注入 `NshExtensionsBackend`（默认 NSH `Extensions.list/activate/install/uninstall`）加载 `running`/`trial` 扩展，启动与队列串行化、owner 容量/冲突护栏、动态准入共享受限 `ExtensionApi`、运行期安装/卸载/升级保留与回滚；`safeMode`/`setSafeMode(on)` 对齐 `ExtensionManager`：开启时禁止激活与运行期安装、已激活扩展吊销共享 API 并回滚 owner，退出时若从未激活则正常激活，否则保持 `blocked` 并报告需重启（NSH 每包至多 activate 一次）；被安全模式阻断的 owner 在重启前不能经运行期 `install` 重新准入；`disable(id)` 吊销共享 API、回滚 owner 并记为 `disabled`（禁用 owner 同样不可经运行期 `install` 重新准入，卸载仍可用），`enable(id)`/`reload(id)` 对已过激活阶段的包返回 `false` 并记 `blocked` + `ERR_KERNEL_RESTART_REQUIRED`（NSH 包只在启动时 activate 一次；`incompatible` 状态保持），安全模式结束时不激活此前禁用的包；同 VM 下禁用/安全模式吊销只覆盖宿主共享 API、owner 状态与贡献，已加载包自身的 JS 副作用需重启才能清除。
  - `kernel/extensionControl.ts`：`ExtensionControl` 接收共享 `host` 与可选 `manager`/`loader`/`onChange`，`list()` 合并 host 模块与 NSH 包状态（按 id 排序去重，NSH 标 `source: "nsh"`/`trusted: false`，统一从 host kernel 计算 commands/UI/settings/diagnostics 计数）、`status(id)`、`setSafeMode(on)` 同时作用于两个来源并在任一失败后仍尝试另一个再重抛首个错误、`install(source)` 经 loader 安装/升级签名包（无 loader 时返回拒绝结果而不抛错）、`enable/disable/reload/remove` 按 id 归属路由（NSH `remove` 经 `uninstall`，失败返回 `false`）、每次变更后 `onChange` 通知宿主刷新（回调异常隔离）、`dispose()` 先释放 loader 再经 manager 释放共享 host；`TerminalWorkspace` 持有共享 host 的 `extensionManager` 与 `extensionControl`，`onChange` 与 `startNshExtensions()` 结束都 bump `pluginRevision` 驱动设置页刷新。
  - `PluginHost`：持有 `kernel` + `composition` + 单一 `api`；`syncOwners` 对账 loaded 集合并回收被移除 owner 的组合作用域；`activate(owner, activate)` 在 gate 内创建 owner scope 并以 `ctx` 调用激活，返回 cleanup disposer（可选），抛错时同时回滚组合效果/服务与残留注册、移除 owner、诊断 `ERR_KERNEL_ACTIVATE_FAILED` 并返回 `false`（不阻塞宿主/终端启动）；已激活 owner 重复激活、或 id 已被其他来源（如 NSH 包经 `syncOwners` 注册）占用时被拒绝（`ERR_KERNEL_CONFLICT`），不会改写其 trust 标记；`uninstall(owner)` 先跑 cleanup（异常记 `ERR_KERNEL_CLEANUP_FAILED`，不阻断回滚）再依次 `composition.disposeOwner`、`kernel.disposeOwner` 并移除 owner；`dispose()` 尽力调用 active owner 的 cleanup（异常同样记诊断）后清空组合内核与内核。
  - `kernel/profile.ts`：Profile / Bundle / Layer 分层组合（ADR 0001 §4/§7）：`resolveProfile(layers)` 按 `base → user → workspace` 稳定排序叠加（同 kind 保持输入序），同层重复扩展保留首项并记 `duplicate-extension` 冲突、高层引用 base 未声明的扩展仍生效但记 `undeclared-extension`；字段级覆盖（`enabled` 省略保持前值、`settings` 按 key 后者胜），返回净化层视图（仅 setting keys，不含值）、按 id 排序的 resolved 扩展（`enabled`/`enabledBy`/`lastLayer`/`layers`/`settings`/`settingKeys`）与有界冲突；非法层/扩展 id/kind/shape 抛 `ERR_KERNEL_INVALID`，超限抛 `ERR_KERNEL_LIMIT`，重复 layer id 抛 `ERR_KERNEL_CONFLICT`。`buildCompositionReport` / `serializeCompositionReport` 导出 `scanline-composition-report` JSON（version 1）：profile 分层与 resolved 状态、service 提供者（name/owner/state/inject）、事件订阅者（kernel events + composition listeners 去重排序）、commands/ui 贡献、settings 键（不含值）、扩展状态与错误、最近诊断（保留最新有界切片）；所有字符串去控制/不可见字符、折叠空白并截断，列表按上限截断且确定性排序，设置值/密钥/命令/输出/端点永不进入报告。`TerminalWorkspace.compositionReport(now?)` 从实时目录派生三层（base = kernel owners + `ExtensionControl.list()`，user = 用户禁用的扩展，workspace = 空覆盖），`exportCompositionDiagnostics()` 复制报告到剪贴板（disposed 返回 `false`）；设置页 About → Diagnostics 提供「Copy composition report」行与复制反馈。
- **测试**：`ext/scanline-native/tests/host_config.rs` 1 项（Rust `cargo test`，`nsh.json` 扩展 API/根公钥/`${dataDir}` fs 授权/默认 dataDir 路径对齐契约）；`kernel/Kernel.test.tsx` 20 项（owner 校验/上限/对账、未知 owner 诊断、command 注册/执行/失败隔离/disposer、theme 注册/provider/palette/替换回滚/快照与 workspace 核心主题集成、冲突与 trusted 替换恢复、command/theme/UI/listener/settings 上限、UI slot 排序与跨 slot 独立 id、事件同步/异步错误隔离、settings 命名空间/上限/清理/keepSettings/总值上限、host 激活回滚/uninstall/重复激活/dispose cleanup、LifecycleGate 串行/重入、cleanup 异常不阻断回滚、共享冻结 API、诊断有界净化与 snapshot、kernel dispose 后重建、workspace 持有/释放 host 与未知第三方 owner）；`kernel/Composition.test.tsx` 10 项（effects 立即执行/逆序回滚/幂等/cleanup 异常隔离、owners 与 effects 上限、service 注入依赖激活与移除级联/恢复、冲突/非法定义/factory 失败回滚、service 配额含 pending、typed events 与 listener 配额、snapshot 与诊断净化、host 共享生命周期/事件 bridge/激活失败与 dispose 回滚/cleanup 失败诊断）；`kernel/Authorization.test.tsx` 4 项（策略校验与配额、默认拒绝/显式允许/deny 优先级/策略清除与每次决策审计、资源精确与通配匹配/未知 owner/非法检查/有界净化审计、host 暴露检查/审计与生命周期清理策略）；`kernel/ExtensionManager.test.tsx` 5 项（目录校验/重复/上限、enable/disable/reload/remove 与 owner 生命周期、激活失败回滚与错误净化/重试、安全模式阻断第三方/保留 trusted/退出恢复/显式禁用保持、dispose 回滚）；`kernel/UiSlots.test.tsx` 2 项（声明式 status slot 净化/排序/上限/现存命令校验、kernel 变更订阅通知与异常隔离）；`kernel/Namespaces.test.tsx` 11 项（sessions/blocks 默认拒绝、策略检查与审计、净化/上限/会话资源精确策略（output CRLF/CR→LF 与 lookalike 空格归一）、provider 异常与恶意输出安全；trust rules/audit 授权、净化、上限、最新优先与恶意 provider 安全；terminals/transports/ai/plugins 授权、净化与超时夹取、provider 异常/恶意/空安全；terminals.exec/blocks.rerun 默认拒绝、资源策略、输入校验、provider 结果映射与异常回落；trust.requestRule 作用域资源策略、模式校验、provider 结果与异常/缺省回落；trust.requestRuleRemoval 按规则作用域资源授权、id 校验、未知规则/异常/缺省回落与 owner 绑定；terminals.write 默认拒绝与未授权非法输入仍 deny 审计、session 资源策略、原始文本校验（长度/控制/bidi/零宽/BOM/保留空白与 tab/LF/CR）、task 净化、provider 结果与异常/缺省回落、owner 绑定/未知 owner；sessions.create/close 默认拒绝与授权审计、create 开新会话/id 校验/异常/无 provider 回 null、close 非法 id `ERR_KERNEL_INVALID`/缺失或拒绝回落 `refused`、task 净化、owner 绑定/未知 owner）；`terminal/PluginExecFixture.tsx` + `terminal/PluginExec.test.tsx` 2 项（扩展执行经审批覆盖层/拒绝/允许一次与白名单直跑的审计归属，`source=plugin`/`actor=plugin:demo`；块重跑复用捕获命令与同一信任闸）；`terminal/TrustRuleRequest.test.tsx` 9 项（工作区级规则请求仅在批准后写入、批准/拒绝审计字段、`terminals.status().approvalPending`、忙时拒绝其他审批与规则请求、重复/非法/仿冒空格 lookalike 拒绝/宽匹配、terminal scope、批准写入失败保留浮层 error、`handleBack`/dispose 清理；全局规则持久化与终端规则仅内存、pending 不跨重载；keybar 编辑器打开时 busy 拒绝；上限拒绝；规则移除请求仅在批准后撤销、批准/拒绝审计字段与 `ruleId`、规则消失保留浮层 error、`handleBack`/dispose 清理；规则 id 不变但跨标签页同步替换 pattern 时刷新快照并 `error: "changed"` 重新确认、同步删除时 `error: "missing"`；移除持久化与 `decision: "remove"` 审计；UI 确认浮层显示/拒绝/Esc 拒绝/批准写入与白名单 toast/重复拒绝/宽匹配警示/终端作用域；规则移除浮层标题/按钮/说明、Esc 拒绝保留规则、批准移除与 `Rule removed` toast 及审计）；`terminal/TerminalWrite.test.tsx` 5 项（`terminalWritePreview` 可逆转义/字面反斜杠与真实换行区分/256 完整与 257 截断/256 反斜杠展开 512/首尾与全空白载荷转义为 `\s` 保留审计/0xfff9 与 0x0600 转义；工作区级终端写入浮层互斥/缺会话拒绝/批准拒绝审计字段/忙时拒绝 write/exec/rule 请求/长载荷完整预览与完整审计/`handleBack`/批准写审计且无白名单/无换行写入批准后重置输入行并拒绝后续 exec 与 inject 拼接/首尾与全空白审计保留/面板关闭按拒绝收口记 deny 审计/会话已停批准保留浮层 error 且不记批准/非 running 拒绝/dispose 清理；UI 浮层来源/目标/字符数/转义预览/换行警示/忙时拒绝/Deny/Esc/back 拒绝审计且不写终端/长载荷预览含尾部且无截断/批准写入终端与审计无 rule-hit/会话停止后批准显示 error 且按钮禁用；zh-CN 本地化与 compact 560×600 卡片不越界）；`terminal/SessionLifecycle.test.tsx` 4 项（sessions.create 开新会话、sessions.close 缺会话/忙时拒绝、pending 时 create/close/exec 拒绝、deny/Esc/back 审计字段与无白名单无 rule-hit、批准关闭会话与 approval 审计字段、关闭后重复拒绝、面板关闭按拒绝收口且幂等、dispose 清请求不审计；UI 浮层来源/目标/任务/警告/拒绝/Esc/批准关闭与计数、中文文案与 compact 560×600 卡片不越界）；`terminal/AiExplainRequest.test.tsx` 14 项（缺省/非法输入/关闭 `ai.explain`/未配置/缺 key/非法 key env 均拒绝且无网络无审计；审计 command 保留首尾/全空白与 512 `…` 标记、扩展读回一致；待确认期间 provider/scope 变更拒绝批准且不写 approval/不调 provider、`retryable: false`；长 task 截断 `taskTruncated`；`ai.explain` 未授权拒绝、pending 请求字段/门控/忙时拒绝（含 `requestAiCommand`）、deny/Esc/back 审计字段、批准后 `loading`、重复 allow 拒绝、宿主侧 POST 请求不含鉴权头（ollama）与 payload `untrusted`/命令/exit_code、`configure(..., "zh-CN")` 后 prompt 要求简体中文、结果写入块 `aiExplain` 与 `kind: "ai"` 审计、approval 审计可读且无 `rule-hit`；上游 500 错误本地化且不泄露响应体、保留浮层可重试（每次各记 approval）、块消失/关闭 `ai.explain` 批准失败设错误且不写批准审计（关闭时用 `aiExplain.disabled` 而非未配置）；在途取消 abort 无额外审计、面板关闭按拒绝收口且在途静默取消；dispose 中止在途且未批准请求静默清理不审计；未批准 pending 关闭面板记 deny 审计且不调用 provider；provider 响应净化（bidi/零宽/tag/软连字符/lookalike 空格归一、纯不可见响应留在 `invalid-response` 可重试且不覆盖块、重试成功覆盖）；openai 远程 provider Bearer、命令与 task 去 bidi/零宽/tag/软连字符/变体选择符/NBSP、provider body 与预览/审计 `command` 逐字符相等、local false；UI 全流程请求/命令与输出预览/浮层/忙时拒绝/Esc deny/批准写入块详情/块删除后 unavailable 禁用批准/返回 deny/ai 关闭拒绝；UI 非可重试错误（关闭 `ai.explain`）禁用批准且不显示 `Retry`、危险字符块预览与 provider body 逐字符一致且无 bidi 类字符；UI provider 失败后保留浮层、批准标签变 `Retry` 并再次批准恢复写入；zh-CN 文案与 compact 560×600 卡片不越界，含长命令/输出滚动与错误条下按钮仍在视口内）；`terminal/TransportRuleRequest.test.tsx` 7 项（授权与未授权非法 draft 留 deny 审计、pending 字段与门控、忙时拒绝、deny/Esc/back/dismiss 审计与无白名单无 rule-hit、批准保存 host 规则与 approval 审计带 `ruleId`；remote 自动端口/wildcard/dynamic/长 task 截断/global scope/dynamic 批准保存；vault 未 ready/loadError/主机无 tunnel 服务/未知主机/端口冲突/local 端口 0 拒绝且 kernel 非法 draft 抛 `ERR_KERNEL_INVALID`、keybar/palette/trustRules 打开时拒绝且无审计；主机消失 `unavailable` 保留浮层、冲突复检、vault 写失败 `storage` 保留浮层且无批准审计与 vault 未变；saving 期间决策忽略与 dispose 静默清理；活动 tunnel 采纳批准规则并启动转发（local/remote 自动端口 bind 与 events/approval 审计、启动失败 error 行）、无 tunnel tab 的 global 规则仅写 vault）；`terminal/TransportRuleUi.test.tsx` 3 项（浮层文案/禁用状态/pending 时再请求拒绝/Deny/Esc/back 拒绝计数/批准写入 vault 与规则列表无 rule-hit/wildcard 与 dynamic 警示与路径/global 目标与 auto 路径/bad-host 与冲突拒绝不开浮层/长 task 截断提示；主机移除后 `unavailable` 禁用批准、vault 写失败 `storage` 错误禁用批准且 deny 可用、zh-CN 文案与错误本地化；slow-vault saving 期间两按钮禁用、compact 560×600 wildcard/长 task/错误态卡片按钮均在视口内、正文滚动）；`kernel/Profile.test.tsx` 5 项（layers base → user → workspace 稳定排序与字段级覆盖、重复/未声明扩展冲突诊断、非法形态/id/上限/重复 layer 校验、组合诊断报告内容与设置值不外泄/净化/去重/确定性、列表截断与非法时间戳兜底）；`terminal/CompositionExport.test.tsx` 1 项（工作区报告由实时目录派生 base/user/workspace 层、启用与禁用后的 resolved 状态与贡献回滚、services/events/commands/ui/settings/extensions/diagnostics 内容、不含设置值、dispose 后拒绝导出）；`kernel/Namespaces.test.tsx` 11 项覆盖共享不可见码点与非 ASCII 空格拒绝（`String.fromCodePoint` 0x00a0/00ad/034f/0600/06dd/070f/0890/08e2/115f/1160/1680/17b4/180e/2000/202f/205f/3000/3164/fe00/fe0f/ffa0/fff9/fffa/fffb/110bd/110cd/13430/1bca0/1d173/e0001/e0020/e0100）；`kernel/NshExtensions.test.tsx` 20 项（磁盘加载/激活回滚/隔离/容量/共享 API/冲突/dispose/畸形净化/workspace 启动/运行期安装卸载升级/pending dispose/source 校验，安全模式启动前延迟激活与运行期安装阻断、激活后吊销共享 API 与 owner 状态及退出需重启，单包 disable 撤权/禁用 owner 重装被拒/启用需重启/卸载仍可用、reload 需重启与 incompatible 保持、安全模式结束排除此前禁用包）；`kernel/ExtensionControl.test.tsx` 6 项（统一列表与生命周期路由/计数、统一安全模式双源联动、启动前安全模式延迟 NSH 激活、host 模块不能接管 NSH owner id、`install` 经 loader 路由与通知/安全模式拒绝/无 loader 拒绝、workspace 共享 host 接入）；`terminal/SettingsExtensionFixture.tsx` + `terminal/SettingsExtensionUi.test.tsx` 7 项（宿主模块与 NSH 包列表/元信息/计数/Enable-Reload-Disable 生命周期与卸载入口、失败激活错误与重试、NSH 包禁用后重启提示与不兼容提示、双源安全模式对未受信任/受信任宿主模块和 NSH 包的影响与退出恢复、`.nshpkg` 文件选择安装/同 id 升级/取消/无效包错误/安全模式禁用、卸载行内确认（保留禁用触发/可访问标签）/取消清除错误/成功原位提示/后端失败保留行与错误、Android 紧凑布局安装/卸载控件与确认 prompt、zh-CN 本地化、扩展注册主题出现在外观选择器并与本地化核心主题并列）；`terminal/PluginUi.test.tsx` 5 项（workspace 响应式 status slot 与命令执行、session 生命周期事件、授权命名空间接入实时会话与块、trust/audit 接入实时信任规则、terminals/transports/ai/plugins 接入聚焦会话/AI 配置/插件计数且不暴露 endpoint/apiKeyEnv）；`terminal/PluginSlotFixture.tsx` + `terminal/PluginSlotUi.test.tsx` 1 项（状态栏渲染/点击运行/移除消失、terminal.block 仅元数据、经授权命名空间读取真实块）。
- **未做 / 下一批**：其余业务命名空间敏感写（只读命名空间、`trust.requestRule` / `trust.requestRuleRemoval` 规则请求、`terminals.write` 终端写入请求、`sessions.create`/`sessions.close` 会话生命周期请求、`blocks.delete` 块删除请求、`ai.explain` AI 解释请求与 `transports.requestRule` 隧道规则请求已接入；其余 `transports` 写操作候选待后续）、其余第一方功能迁移到公开 API（第一方 Ctrl+K 命令与 core CRT themes 已迁移；命令面板打开期动态刷新已完成；Profile/Bundle/Layer 分层组合与诊断报告导出已接入，`kernel/profile.ts` 支持 base/user/workspace 有序层、冲突诊断与组合树导出，设置 About → Diagnostics 可复制有界 JSON 报告，工作区当前派生 base + user 两层，用户 profile 选择（`[profile.user] disabled`）已持久化到 scanline.toml、启动前跳过禁用的 NSH 包并在设置页启停时写回，workspace 覆盖层与 per-workspace profile 持久化待后续批次）。NSH `Extensions` 打包宿主端到端对齐已验证（`updates::launch`/`extensions_to_run`、shipped/next `.nshpkg`、`${dataDir}` 与默认 dataDir 路径对齐，证据见 `docs/changelog.md`），用户可见安装/卸载/升级入口与启停/统一控制已接入；真实 `Extensions.install` 验签/回滚依赖 NSH 宿主与发布前替换根公钥。
