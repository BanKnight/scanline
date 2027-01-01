# 变更日志（Changelog）

> 项目变更 / 交付 / 规则进化的**唯一流水账**（倒序追加）。
> 当前状态快照见 [STATUS.md](STATUS.md)；待办见 [gtd/next-actions.md](gtd/next-actions.md)；会话交接见 [handoff/current.md](handoff/current.md)。

## 2027-01-01 — 🔐 特性 29（sessions 生命周期敏感写：创建/关闭请求经授权与宿主确认）

- **背景**：ADR 0001/0002 要求第一方功能与第三方扩展同走公开业务 API 且敏感业务写入由宿主确认；此前 `sessions` 命名空间只读（`sessions.list`），扩展无法请求新开会话或关闭会话，`newTab` 也不暴露会话 id。
- **内核与 Host API（`app/kernel/namespaces.ts`、`app/kernel/hostApi.ts`）**：新增 `NAMESPACE_LIMITS.sessionIdChars = 64`、`HostSessionCloseOutcome = "pending" | "refused"`、`HostSessionCloseRequest`、可选 provider `openSession?`/`requestSessionClose?` 与 `NamespaceHost.sessionsCreate(owner)`（能力 `sessions.write`，资源 `workspace`，默认拒绝并审计；provider 经 `newTab()` 开新会话，返回 id 经 `SESSION_ID` 校验，非法/异常/宿主浮层或 disposed 回 `null`）与 `NamespaceHost.sessionsClose(owner, sessionId, task = "")`（先校验 `sessionId`，再以 `sessions.write` on `session:<id>` 授权，task 经 `cleanLine` 截断 160；provider 异常回落 `refused`，仅返回 `pending`/`refused`）；`ExtensionApi.sessions` 增加 `create`/`close`（owner 绑定与已加载校验）。
- **工作区确认状态（`app/terminal/workspace.ts`）**：`newTab(anchorPanel?)` 改为返回新会话 id，`addTab` 失败时清理会话（delete + `sessionHistoryKeys` + dispose + emit `session.disconnect`）并返回 `null`；`hostOpenSession` 在 disposed 或其他宿主浮层打开时拒绝；`hostRequestSessionClose` 拒绝 disposed/忙/会话或 panel 缺失，否则关闭 agent radar、重置 ghost 并设置 `SessionCloseRequest`（`sessionLabel: session.title().trim() || "terminal"`、`actor: "plugin:<owner>"`），从不直接关闭；`resolveSessionClose("allow")` 仅在会话仍存在且 panel 映射/布局仍匹配时清请求并 `closePanel`，记 `approval`/`allow` 审计（`blockId: null`、无 `command`、`detail: task || sessionLabel`），不匹配则保留浮层设 `error: "unavailable"`；deny/Esc/返回记 `deny` 审计；关闭会话永不进白名单、无 `rule-hit`；`hasGlobalApproval`/`handleBack`/`clearApproval`/`forgetPanel`（面板关闭按拒绝收口）/`requestAiCommand` busy/`transientHostOverlayOpen()` 均纳入该状态；`dispose` 清请求不审计。
- **UI 与文案（`app/terminal/SessionCloseOverlay.tsx`、`TerminalScreen.tsx`、`locales/app.yml`）**：同款 `w-[560px]` trust 确认卡片（`role="alertdialog"`、`term` 0.45 遮罩、zIndex 20）挂在 `TerminalWriteOverlay` 之后；红头 `sessionClose.title` + `warning` 图标，来源/目标/可选任务行，关闭即终止会话与 shell 进程警示，unavailable 错误条禁用确认按钮，`Close session`（danger，error 时禁用）/`Deny`（secondary）两选，底部说明会话关闭永不进白名单且两种选择均记审计；Esc/back 走 `dismissSessionClose`；en/zh-CN 文案齐全，compact 宽度 `w-full`。
- **测试与截图**：`kernel/Namespaces.test.tsx` 8→9 项（默认拒绝与授权审计、create 合法/非法 id/空/超长/null/抛错/缺 provider、close 非法 id `ERR_KERNEL_INVALID`、拒绝/允许、task 净化、provider 抛错与缺省、owner 绑定与未知 owner）；新增 `terminal/SessionLifecycle.test.tsx` 4 项（工作区创建/关闭/缺会话/忙时互斥/deny/Esc/back/批准/重复关闭/面板关闭按拒绝收口/dispose 不审计；UI 浮层来源/目标/任务/警告/拒绝/Esc/批准关闭/计数、中文文案与 compact 560×600 卡片不越界）；`terminal/PluginExecFixture.tsx` 新增第二列会话夹具（compact 隐藏）；`.visual/SessionCloseApp.tsx` + Capture 用例 + `docs/screenshots/current-session-close.png` 已生成并查看；快速档目标测试通过，全量门禁 `nsh check`/`nsh build`/`nsh test` 通过（**496 项：495 通过 + 0 失败 + 1 跳过 release 延迟基准**）。
- **reviewer**：`code-reviewer` 与 `security-reviewer`（security 含重试一次）均因 API `unexpected EOF` 中止，未产出自动审查结论（与此前批次相同的环境故障）；已人工复核确认无阻断：`sessions.write` 默认拒绝并审计（`workspace` / `session:<id>` 资源策略）、owner 绑定与已加载校验在 Host API 入口执行、session id 经 `SESSION_ID` 校验且长度 ≤64、provider 异常/非法输出安全回落 `null`/`refused`、扩展只能得到 `pending`/`refused` 且从不直接关闭、`resolveSessionClose` 在会话/panel/布局不匹配时保留浮层设 `error` 且不记批准、deny/Esc/back/面板关闭/dispose 路径状态一致并正确审计、无白名单或 `rule-hit`、浮层互斥由 `hasGlobalApproval`/`transientHostOverlayOpen()` 保证；全量门禁 496 项通过。
- **文档**：同步 `app/README.md`、`app/DESIGN.md`（Session close request 浮层与动效清单）、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`。
- **限制 / 后续**：会话关闭永不进白名单；其余业务命名空间敏感写（如 `blocks`/`ai`/`transports` 写操作）与其余第一方功能迁移仍待后续；无真实 Windows 真机验证，截图仅证明 Linux GTK 开发宿主渲染。

## 2027-01-01 — 🎨 特性 29（公开 themes 主题注册表、扩展主题与命令面板动态刷新）

- **背景**：ADR 0001/0002 要求第一方功能与第三方扩展同走公开扩展 API。此前 core CRT 主题（phosphor/amber/ice）由 `terminal/crt.ts` 与 `SettingsView`/`TerminalScreen`/`StatusBar` 各自硬编码，`scanline.toml` 的 `theme` 只接受固定三值，扩展无法贡献主题；`Palette` 打开期间也不会响应插件命令的注册/注销。
- **主题注册表（`app/kernel/registry.ts`、`app/kernel/hostApi.ts`）**：`KERNEL_LIMITS` 新增 `themesPerOwner: 8`、`totalThemes: 32`、`themeLabelChars: 80`、`themeHintChars: 200`；新增 `ThemeDef`/`ThemeInfo`/`ThemePaletteInfo`/`ThemeAccent`/`ThemeText` 与 `registerTheme(owner, def, options?)`、`themeInfo(id)`、`listThemes()`。校验 id `^[a-z][a-z0-9-]{0,31}$`、label/hint 支持字符串、locale map 或 `() => string` provider（provider 每次读取执行并去控制/不可见字符、截断，抛错或非字符串回退 id）、accent 限 `brand|warning|primary`、`cursorSlot` 整数 0..15（默认 2）、`order` 排序；可选 `palette` 要求 `#RRGGBB` background 与 16 个 ANSI 色（统一大写且 `ansi[0] === background`）。主题 id 全局唯一，冲突 `ERR_KERNEL_CONFLICT`，仅 trusted owner 可 `{ replace: true }` 且 disposer/owner 回滚恢复旧注册；计入 owner ledger、`disposeOwner`/`dispose` 清理与 `snapshot().themes`。`ExtensionApi.themes.register(owner, def, options?)` 走 owner 匹配与 replace 门控。
- **第一方主题与配置（`app/terminal/crt.ts`、`workspace.ts`、`settings/config.ts`）**：`crt.ts` 改为 `CORE_CRT_THEME_DEFS`（phosphor 无 palette，amber/ice 带原 16 色 palette，label/hint 用 `() => t(key)` 动态本地化），新增 `themePaletteOverrides`/`themeCursorSpec`/`applyThemeInfo`；保留 `crtThemeOverrides`/`crtCursorSpec`/`applyCrtTheme`/`crtPalette` 作为核心辅助/测试接口。`workspace` 构造时经公开 `plugins.api.themes.register("core", …)` 注册三套核心主题（失败记 `ERR_KERNEL_THEME_FAILED` 诊断）并暴露 `themeList()`/`themeInfo(id)`。`settings/config.ts` 的 `CrtTheme` 改为 `string`，theme 解析/写回从固定三值改为安全 slug 校验（`THEME_ID`/`isThemeId`，错误文案更新），支持扩展主题持久化。
- **终端应用与设置 UI（`app/terminal/TerminalScreen.tsx`、`SettingsView.tsx`、`app/ui/StatusBar.tsx`、`app/settings/runtime.ts`）**：`TerminalScreen` 从 `workspace.themeInfo(config().theme)` 解析（未知/未加载回退 phosphor），用 `effect` + `setTimeout(..., 0)` 延迟调用 `applyThemeInfo` 应用 palette（避免 effect 内写 theme signal 告警），光标规格来自注册表 `cursorSlot`，状态栏传入注册表标签；`SettingsView` 外观选择器与摘要改为读取 `workspace.themeList()`（随 `pluginRevision()` 刷新，扩展主题动态出现并可点选保存），预览 accent 由 `ThemeAccent` 映射；`StatusBar` 优先显示 `themeLabel`，缺省回退核心标签/id；`settings/runtime.ts` 不再直接应用主题（由挂载的 `TerminalScreen` 按注册表驱动）。`Palette.tsx` 的 `built` computed 读取 `workspace.pluginRevision()`，打开期间插件注册/注销命令即时刷新。
- **测试与截图**：`kernel/Kernel.test.tsx` 新增主题用例（动态 provider/locale hint、控制字符净化、palette 归一化、非法 id/palette/slot 拒绝、标签截断、provider 抛错回退 id、冲突与 trusted replace 恢复、dispose 与 snapshot；workspace 集成断言 core 三主题与 `nsh-neon` 扩展夹具）；`terminal/SettingsExtensionFixture.tsx` 激活时注册 `nsh-neon` 主题；`terminal/SettingsExtensionUi.test.tsx` 6→7 项（核心主题行与扩展主题行文案）；`terminal/PluginPaletteFixture.tsx` 打开面板后注册新 owner/命令；`terminal/PaletteUi.test.tsx` 新增打开期动态刷新用例；`settings/Config.test.tsx`、`ConfigEdit.test.tsx`、`RuntimeEdit.test.tsx` 更新非法主题样例与错误文案断言（接受合法 slug）。全量门禁 `nsh check`/`nsh build`（1.4 MB js / 4.3 MB bytecode / 38 assets）/`nsh test` 通过（**491 项：490 通过 + 0 失败 + 1 跳过 release 延迟基准**）；快速档 277 项通过；GTK 截图 `current-settings.png`/`current-history.png` 重新采集并查看（画面无变化）。
- **reviewer**：`code-reviewer` 与 `security-reviewer` 各两次调用均因 API `unexpected EOF` 中止（与上一批相同的环境故障），未产出自动审查结论；已人工复核主题注册表的校验/权限/回滚边界（palette 16 色与 `#RRGGBB`、id/owner/trusted replace、provider 净化、dispose 快照）与前端消费链路，确认无阻断项。
- **文档**：同步 `app/README.md`（registry themes、Host API、workspace 核心主题、TerminalScreen/SettingsView/StatusBar 消费、配置 theme slug、Palette 动态刷新）、`app/DESIGN.md`（主题注册表、扩展主题限制与设置动效清单）、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`。
- **限制 / 后续**：扩展主题 palette 仅覆盖终端 surface（`term`）与 ANSI 16 色，不重映射 chrome/扫描线/光标形状；`palette` 可省略（沿用基础主题色），`cursorSlot` 默认 2；持久化配置中的扩展主题若对应扩展未加载，回退 phosphor，状态栏/设置摘要回退原始 id；第一方其余功能（sessions/terminals 等）与其余业务命名空间敏感写仍待迁移。

## 2027-01-01 — 🧩 特性 29（第一方 Ctrl+K 命令迁移到公开 commands API）

- **背景**：ADR 0001/0002 要求第一方功能与第三方扩展同走公开扩展 API；此前 `terminal/commands.ts` 的内置命令直接由 `Palette.tsx` 调用 `BuiltinCommand.run`，绕过 `commands.register`/`kernel.runCommand`，Palette 也无法把第一方命令与插件贡献统一处理。
- **内核**：`kernel/registry.ts` `CommandDef.title` 扩展为 `string | (() => string)`；`CommandEntry` 存 `titleSource`，字符串注册时净化截断，provider 在每次 `commandInfo`/`listCommands` 时求值并 `cleanText` 净化截断（≤120 字符），抛错或返回非字符串回退空字符串；`registerCommand` 不执行 provider，避免注册期副作用。
- **第一方贡献与执行**：`terminal/workspace.ts` 构造时在预载 `core` 后调用 `registerCoreCommands()`，经公开 `plugins.api.commands.register("core", { id, title: () => t(titleKey), run })` 注册 `BUILTIN_COMMANDS` 的 7 个命令（`new-tab`/`split-right`/`split-down`/`agent-pane`/`blocks`/`trust-rules`/`search`），注册失败记 `ERR_KERNEL_COMMAND_FAILED` 诊断；`terminal/commands.ts` 改为目录（`titleKey`/`actionId`/`shortcutKey`/`icon`/`revealFocus`/`run(workspace)`），去掉直接 `closePalette`；`terminal/Palette.tsx` 从 `kernel.listCommands()` 读取 `core` 命令并按目录附加本地化标题、图标、快捷键提示与 `revealFocus`，其他 owner 仍进 Plugin commands 分组；`activate` 对命令统一先 `closePalette(false)` 再 `void kernel.runCommand(commandId)`，`revealFocus` 时调 `onFocusChanged()`；testID `palette-row-cmd-<id>`、分组标题、插件副标题与排序保持。
- **UI 与截图**：命令面板画面不变（`current-palette.png` 已重新采集查看）；插件设置页 `core` 行由 `0 commands` 变为 `7 commands`（`current-settings-plugin.png` 已重新采集查看；`PluginSettingsApp`/`SettingsExtensionFixture` 经 `TerminalWorkspace` 自动包含 core 命令）。
- **测试**：`kernel/Kernel.test.tsx` 新增 1 项动态标题 provider 用例（每次 listing 更新、控制字符净化、抛错回退空标题）；`terminal/PluginUi.test.tsx` core 计数断言更新为 `commands: 7`；`terminal/PaletteUi.test.tsx` 插件面板用例补充 core 命令留在 Commands 分组且不出现在 Plugins 行的断言；快速档 276 项、目标 UI 测试（`PaletteUi`/`PluginUi`）通过；全量门禁 `nsh check`/`nsh build`（1.4 MB js / 4.3 MB bytecode / 38 assets）/`nsh test` 通过（**488 项：487 通过 + 0 失败 + 1 跳过 release 延迟基准**）。
- **reviewer**：code/security reviewer 各两次调用（含重试）均因 API `unexpected EOF` 中止；已人工复核无阻断：标题 provider 求值受 try/catch + `cleanText`（去控制/不可见字符、≤120 字符、非字符串回退空串）保护且不在注册期执行；`core` 命令 id 由可信 `core` 注册，未信任 owner 冲突/替换仍被 `ERR_KERNEL_CONFLICT`/`ERR_KERNEL_UNTRUSTED_REPLACE` 拦截；Palette 仅按 `owner === "core"` 分组，其他 owner 标题仍经 `sanitizeInlineText`/`clipTextEnd` 净化，执行统一走 `kernel.runCommand`；命令目录/焦点语义逐项对照原实现（new-tab/split/blocks 归还焦点，agent-pane/trust-rules/search 不归还，closePalette 先于执行）。
- **文档**：同步 `app/README.md`（命令面板、注册表动态标题与 workspace core 注册说明）、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`。
- **限制 / 后续**：`core` 命令仅在 workspace 构造时注册，运行期热更新 core 目录不在本批；其余第一方功能（themes/sessions 等）尚未迁移；Palette 仍不订阅内核变更。

## 2027-01-01 — 🧪 测试分档（快速 / 正常 / 稳健）

- **背景**：全量 `nsh test` 约 1 分 35 秒（487 项，71 文件；打开应用的 `*Ui.test.tsx` 占绝大部分耗时，如 `HostsUi` 23s、`MobileLayout` 23s、`HostConnectUi` 22s、`TunnelUi` 21s），堆特性阶段每次迭代跑全量拖慢开发（2027-01-01 用户反馈）。
- **入口 `app/test-tier.sh`**：`fast` = `nsh check` + 纯逻辑/无界面测试（排除 `*Ui.test.tsx` 与 `App.test.tsx`、`MobileLayout`、`Workspace`、`TerminalWrite`、`TrustRuleRequest`、`Latency`、`Settings`、`HistoryStorage`、`AgentBlocks`、`Clipboard`、`PluginExec`、`Scrollback`、`vault/sshKey` 等慢文件；可附目标 UI 测试文件），实测 275 项约 9–10 秒；`normal` = `nsh check && nsh build && nsh test` 全量（提交前门禁）；`robust` = `normal` + `nsh test --retry 1` + GTK `Capture.test.tsx` 截图采集（里程碑出口/发布前）。
- **规则同步**：`AGENTS.md` 全局质量门、`docs/STATUS.md` 开发环境、`.claude/skills/dev-loop/SKILL.md`（新增「测试分档」章节并重排编号）、`app/README.md` 常用命令更新为三档；堆特性阶段默认 `fast`，提交前 `normal`，里程碑出口/发布前 `robust`。
- **限制**：`fast` 依赖文件名清单维护（新增非 UI 测试自动纳入，新增 UI 测试需作为参数传入或归入 `normal`）；不改变全量门禁内容。

## 2027-01-01 — 🧩 特性 29（信任规则移除请求命名空间接入确认与审计）

- **授权与命名空间（`app/kernel/namespaces.ts`、`app/kernel/hostApi.ts`）**：新增 `HostTrustRuleRemovalRequest { owner, ruleId }` 与 `AUDIT_DECISIONS` 的 `"remove"`；`ExtensionApi.trust` 新增 `requestRuleRemoval(owner, ruleId)`（绑定 owner 校验 + 已加载 owner 检查）；`trustRequestRuleRemoval` 从 provider `listTrustRules` 查找规则的 `scope` 决定授权资源（`scope:global` / `scope:terminal`，未知规则按 `scope:global`），经 `trust.write` 授权检查后再校验 `ruleId`（非空、长度上限、id 格式、无不可见字符），未知规则返回 `"refused"` 而不触碰 provider，provider 抛错或缺少方法回落 `"refused"`；扩展不能直接写白名单。
- **工作区确认浮层与审计（`app/terminal/workspace.ts`、`TrustRuleOverlay.tsx`、`TrustToast.tsx`、`app/terminal/trust.ts`、`app/locales/app.yml`）**：`RuleApprovalRequest` 增加 `action: "add" | "remove"` 与可选 `ruleId`；`hostRequestTrustRuleRemoval` 在 disposed/浮层冲突时拒绝、规则已不存在时拒绝，否则打开移除模式确认浮层（`removeTitle`/`removeExplanation`/`removeApprove`/`removeNote`，danger `Remove rule` + secondary `Deny`）；`resolveRuleApproval` 批准移除才调用 `removeTrustRule`（规则消失时保留浮层并设 `error: "missing"`），成功记录 `approval`/`remove` 审计（含 `ruleId`/`rulePattern`/`detail`）并显示 `Rule removed` toast；拒绝/Esc/back 记 `deny` 审计（请求带 `ruleId` 时一并记录）；`ApprovalDecision` 与持久化审计解析支持 `"remove"`。
- **测试与截图**：`app/kernel/Namespaces.test.tsx` 7→8 项（global/terminal 规则作用域授权、未授权拒绝、全局授权允许、非法 id 抛 `ERR_KERNEL_INVALID`、未知规则不调用 provider、owner 绑定、provider 异常/缺方法回落、审计净化保留 `remove`）；`app/terminal/TrustRuleRequest.test.tsx` 5→9 项（移除请求同意后撤销、互斥与拒绝审计含 `ruleId`、未知规则 refused、规则消失 `missing`、跨标签页同步替换规则时刷新快照并 `error: "changed"` 重新确认、同步删除时 `error: "missing"`、back 拒绝、dispose 清理、持久化 rules/audit、UI 移除模式浮层与 Esc/批准流程）；`app/terminal/PluginExecFixture.tsx` 增加 `fixture-plugin-request-remove` 按钮；新增 `.visual/TrustRuleRemovalApp.tsx` 与捕获用例，生成并查看 `docs/screenshots/current-trust-rule-removal.png`（GTK 39 张 + Web 1 张，共 40 张；`Capture.test.tsx` 25 项）。
- **验证与 reviewer**：全量门禁 `nsh check` 通过、`nsh build` 通过（1.4 MB js / 4.3 MB bytecode / 38 assets）、`nsh test` **487 项（486 通过 + 0 失败 + 1 跳过 release 延迟基准）**；security reviewer 无高/中危阻断，提出 2 项已处理：低危「移除批准只按 ruleId 执行、跨标签页 `rules.json` 同步替换规则时可能移除用户未复核的规则且审计快照失真」→ `resolveRuleApproval` 移除分支校验当前规则的 `pattern`/`scope` 快照，不一致时刷新浮层并设 `error: "changed"` 要求重新批准（`applyExternalTrust` 同步时调用 `reconcileRuleApprovalRequest` 同样复核），移除与审计改用当前实际规则；加固建议 `ApprovalDecision` 不再包含 `"remove"`，拆出 `AuditDecision = ApprovalDecision | "remove"` 仅用于审计，并在 `resolveApproval` 增加未知 decision 拒绝护栏；code/design reviewer 各两次调用均因 API `unexpected EOF` 中止，人工复核无阻断（授权顺序、确认浮层、审计字段、UI 移除文案/按钮/说明与截图一致）
- **限制**：规则移除仍须用户在宿主确认浮层批准并记审计，扩展无法静默修改白名单；provider 未实现 `listTrustRules` 时按 `scope:global` 授权且所有移除请求返回 `refused`；其余业务命名空间敏感写、`updates::extensions_to_run`/`${dataDir}` 对齐与第一方功能迁移待后续。

## 2027-01-01 — 🧩 特性 29（NSH Extensions 端到端对齐验证与配置契约）

- **配置契约测试（`app/ext/scanline-native/tests/host_config.rs`、`Cargo.toml` dev-dependency `serde_json`）**：读取 `app/nsh.json` 断言 `extensions.api` 为 `MAJOR.MINOR`、`extensions.roots` 为非空 44 字符 base64 Ed25519 根公钥、`capabilities.fs.read/write` 非绝对路径/不含 `..` 且全部位于 `${dataDir}`、无自定义 `dataDir`（保证运行时 `data_dir/updates` 与 `updates_dir(support_dir, app_id)` 同名对齐）；随 `nsh test` 的 `cargo test` 运行 1 项。
- **打包宿主端到端验证（临时产物，不入库）**：`nsh package --target linux --offline` 生成 `nsh-updater.json`（含 `id`/`version`/`build` 与 `extensions.api`/`roots`）；用 dev-only 占位根私钥（`/tmp/scanline-extroot/extroot.secret`）签发临时 release 证书与 `com.example.demoext` 扩展（`nsh publish --extension --app app`）。把扩展包放入打包资源 `nsh/assets/extensions/` 后以 `XDG_DATA_HOME=/tmp/scanline-e2e-data` 启动打包 runner（`xvfb-run`）：launcher 经 `updates::launch` → `extensions_to_run` 校验签名并安装到 `<dataDir>/updates/extensions/com.example.demoext/current.nshpkg`（信任楼层写入 `updates/trust/nsh-trust.json`），`Extensions.activate` 调用应用 `NshExtensionLoader` 注入的受限 API，扩展成功执行 `host.commands.register` 并在 `${dataDir}` 写入标记文件；再放置 build 2 的 `next.nshpkg` 重启，launcher 以 trial 运行并在健康后晋升 `current.nshpkg`（日志 `running extension ... on trial` → `build 2 is healthy: installed`）。据此确认默认 dataDir 下 `updates_dir(support_dir, app_id)` 与运行期安装目录一致、扩展 `${dataDir}` 能力上限校验通过。
- **测试与门禁**：`nsh check` 通过、`nsh build` 通过（1.4 MB js / 4.3 MB bytecode / 38 assets）、`nsh test` **482 项（481 通过 + 0 失败 + 1 跳过 release 延迟基准）**（新增 Rust `host_config` 1 项；Rust `cargo test` 45 项 44 通过 + 1 跳过）；链接阶段再次遭遇已知共享缓存页缓存问题，只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试通过。
- **限制**：端到端使用 dev-only 占位根密钥与临时 `/tmp` 扩展/数据目录，不提交私钥、扩展包或数据；打包 runner 的 GUI 安装按钮（经 `Picker` 选文件触发 `Extensions.install`）未在真实打包宿主中点击验证，由 NSH 引擎安装路径与 `ExtensionControl`/`NshExtensionLoader` 自动化测试覆盖；`nsh.json` 的 dev-only 扩展根公钥仍在发布前替换；第一方功能迁移与其余业务命名空间敏感写待后续。

## 2027-01-01 — 🧩 特性 29（插件包安装/升级/卸载入口）

- **控制面（`app/kernel/extensionControl.ts`）**：`ExtensionControl.install(source: Uint8Array | ArrayBuffer | string)` 把签名包字节/暂存 id 路由到 `NshExtensionLoader.install` 并返回 `{id, ok, error}`；无 NSH loader 时返回拒绝结果而不抛错；与既有 mutator 一样在 `finally` 通知 `onChange` 刷新宿主。
- **设置页 Plugins 组（`app/terminal/SettingsView.tsx`、`app/locales/app.yml`）**：安全模式行下新增 `Plugin package` `SettingRow` + `Install package…` 按钮：经 `Picker.pickFiles` 选择单文件 `.nshpkg`（`filters` 扩展名 `nshpkg`、`maxSize` 为 `NSH_EXTENSION_MAX_PACKAGE_BYTES` 64 MiB）并把字节交给 `ExtensionControl.install`；按安装前 id 集合区分 `Installed`/`Updated`（同 id 即升级，说明放在引导条）；取消选择静默并保留上次结果；无效包/后端拒绝显示 `Could not install the package.` + 经 `sanitizeInlineText` 单行净化并截断 300 字符的 loader 详情，过大/不可读分别提示；结果块为 polite status/alert live region；安全模式开启时安装按钮禁用且 hint 说明原因。NSH 托管行新增 danger `Uninstall` 触发（宿主模块不提供），点击展开行内 `border-danger bg-card p-3` 确认 prompt（卸载说明 + `Cancel` / danger `Uninstall`，两按钮带 id 可访问标签，容器与错误为 polite alert live region，错误显示在 prompt 内、取消即清除），打开 prompt 时动作行保留但禁用以免焦点丢失；确认调用 `ExtensionControl.remove`：成功在列表已排序的原位置替换为 `Uninstalled <id>.` 提示（polite status live region），后端失败保留行、显示 `The package could not be uninstalled.` 并保留 prompt 允许重试。`settings.pluginGuide` 改述安装/升级/卸载行为；新增 `pluginInstall*`/`pluginUninstall*`/`pluginRemoveFailed`/`pluginCancel`/`pluginCancelLabel` en/zh-CN 文案。
- **测试与截图**：`app/terminal/SettingsExtensionFixture.tsx` 桩 NSH 后端扩展为可变列表 + `install`（解析测试包字节、模拟新建/升级/激活失败/无效包、注册新包命令）+ `uninstall`（`com.example.incompatible` 模拟后端失败）；`app/kernel/ExtensionControl.test.tsx` 新增 1 项（install 路由、通知计数、安全模式拒绝、无 loader 拒绝）；`app/terminal/SettingsExtensionUi.test.tsx` 4→6 项（安装/同 id 升级/选择器参数/取消保留上次结果/无效包错误/安全模式禁用与 hint、卸载触发/确认 prompt 保留禁用触发与可访问标签/取消清除错误/确认成功原位提示/后端失败保留行与错误与重试、Android 紧凑布局安装/卸载控件与确认 prompt、zh-CN 安装 hint 与卸载标签）；`.visual/PluginSettingsApp.tsx` 截图反映 `Plugin package` 行与 `Install package…` 按钮，刷新并查看 `docs/screenshots/current-settings-plugin.png`；同步 `app/DESIGN.md` 插件组与动效清单、`app/README.md`、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`。
- **验证与 reviewer**：全量门禁 `nsh check` 通过、`nsh build` 通过（1.4 MB js / 4.3 MB bytecode / 38 assets）、`nsh test` **481 项（480 通过 + 0 失败 + 1 跳过 release 延迟基准）**；design reviewer 无阻断，9 项发现中 7 项已修（确认 prompt 保留禁用触发/alert live region/带 id 可访问标签、卸载反馈原位替换提示、`border-danger bg-card p-3` 与 danger 触发、错误随取消清除、取消选择保留上次结果、文案去重与行标题改为 `Plugin package`、Android 紧凑布局覆盖安装/卸载与截图说明精确化），#8 卸载失败通用文案在 `app/DESIGN.md` 记录为有意收敛（`remove` 返回 boolean），#9 `scanline-uiux/src/design_spec.md` §3.4/§10.2 探索稿漂移记为限制（只读设计包不改）；残余：移除行后焦点未显式迁移、深色/NSH 包行未纳入截图、卸载提示保留到下一次安装/卸载操作。code/security reviewer API `unexpected EOF` 中止，人工复核：包字节仅在内存交给 NSH 验签/安装（TSX 侧不解析/不执行/不落盘），选择器限制单文件 64 MiB，安装受安全模式双重禁用（按钮 + loader），卸载需行内确认，错误详情单行净化截断，夹具不触碰真实文件/网络/凭据无阻断。
- **限制**：真实 `.nshpkg` 验签/落盘/升级回滚/清理仍由 NSH `Extensions.install` 承担，`nsh test` dev host 无 `updater_config`，自动化测试用注入后端验证；`nsh.json` 扩展根公钥仍为 dev-only 占位（发布前替换）；`updates::extensions_to_run`/`${dataDir}` 对齐与第一方功能迁移待后续；安装/卸载 UI 不展示签名者信息或以进度条包装安装（NSH install 无进度回调）；`scanline-uiux/src/design_spec.md` §3.4/§10.2 仍将插件管理写为探索稿（设计包只读，交付落在既有 Plugins 组）；无移动端截图（Android 紧凑布局的安装/卸载控件由 headless 用例覆盖）。

## 2027-01-01 — 🧩 特性 29（插件管理 UI）

- **控制面刷新（`app/kernel/extensionControl.ts`、`app/terminal/workspace.ts`）**：`ExtensionControl` 增加可选 `onChange` 回调，`setSafeMode`/`enable`/`disable`/`reload`/`remove` 在 `finally` 中通知且隔离回调异常；`ManagedExtensionContributions` 增加 `settings` 计数（`host.kernel.listSettingDefs(id).length`）；工作区将 `onChange` 与 `startNshExtensions()` 的 `.finally` 接到 `pluginRevision`，安全模式/启停/重载或 NSH 启动完成后设置页即时刷新。
- **设置页 Plugins 组（`app/terminal/SettingsView.tsx`、`app/locales/app.yml`）**：新增 `PluginOwnerRow`/重写 `PluginGroup`：顶部安全模式 `SettingRow` + `Switch`（`ExtensionControl.setSafeMode`，失败文案进 hint）；托管行来自 `ExtensionControl.list()`，未托管 kernel owner（`core`/demo）保留只读行，按 id 排序；显示 id、中性状态 chip + 语义圆点（Running/Active/Trial/Disabled/Blocked/Failed/Incompatible；host `activation-failed` 映射 Failed）、`source · version · trust` 元信息、commands/UI/settings/diagnostics 计数、激活错误与状态提示（安全模式阻断未受信任宿主模块；NSH 包被安全模式阻断提示关闭安全模式并重启；NSH 禁用/激活失败提示重启；不兼容不可启用）；操作按钮为 `Enable`（非激活宿主模块；安全模式阻断未受信任模块时禁用）、`Disable`（激活中）、`Reload`（仅激活宿主模块；NSH 包仅启动时激活故不提供），按中动作显示 busy 且同行动作暂时禁用，拒绝/失败行内显示（`role="alert"` polite live region），状态 chip 为 polite status live region；`settings.plugin*` 新增/改写 en/zh-CN 文案（`pluginStateTrial` 中文“试用中”）；保留 `settings-plugin-owner-<id>` / `-value` testID 兼容既有测试。
- **测试与截图**：新增 `app/terminal/SettingsExtensionFixture.tsx`（host 模块 + 桩 NSH 后端：活跃/不兼容/激活失败包）与 `app/terminal/SettingsExtensionUi.test.tsx` 4 项（宿主模块与 NSH 包列表/元信息/计数/Enable-Disable-Reload 生命周期、失败激活错误与重试、NSH 禁用重启与不兼容提示、NSH 激活失败重启提示、双源安全模式对未受信任/受信任宿主模块与 NSH 包的影响及退出恢复、移动端紧凑布局操作、zh-CN 本地化）；`.visual/PluginSettingsApp.tsx` 增加禁用 `demo.host`，刷新并查看 `docs/screenshots/current-settings-plugin.png`（含 Safe mode 行与托管宿主模块行）；同步 `app/DESIGN.md` 插件组与动效清单、`app/README.md`、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`。
- **验证与 reviewer**：`nsh check` 通过、`nsh build` 通过（1.4 MB js / 4.3 MB bytecode / 38 assets）、`nsh test` **478 项（477 通过 + 0 失败 + 1 跳过 release 延迟基准）**；design reviewer 无阻断，8 项发现中已修 6 项（彩色 chip 浅色对比度不足 → 改中性 chip + 语义圆点、NSH 被安全模式阻断提示补安全模式归因、NSH 激活失败补重启提示、busy 仅按中按钮显示、修正 DESIGN 按钮态/busy 描述、同步截图 README 与 `pluginStateTrial` 中文），剩余 live region 焦点恢复与英文计数单复数记为低优先残余；code/security reviewer 均 API `unexpected EOF` 中止，人工复核 onChange 异常隔离、busy 重入、安全模式双源语义与夹具不写真实配置/凭据无阻断。
- **限制**：NSH 包仍只在启动时激活（禁用/重载/安全模式回滚后需重启，界面以提示而非假按钮呈现）；安全模式与启停状态仅内存；未提供安装/卸载/升级入口；插件管理 UI 落在既有 Plugins 组，未交付 §3.4 探索稿；按钮切换后焦点不迁移（已用 live region 播报状态与错误）；英文计数未做单复数；截图仅覆盖 Linux GTK 浅色 en-US，彩色状态圆点与错误/安全模式阻断态仅由 headless 测试覆盖。

## 2027-01-01 — 🧩 特性 29（NSH Extensions 启停与统一控制）

- **单包启停（`app/kernel/nshExtensions.ts`、`app/kernel/NshExtensions.test.tsx`）**：`NshExtensionLoader` 新增 `enable(id)`/`disable(id)`/`reload(id)`（串行队列内执行）与记录状态 `disabled`；`disable` 吊销共享 API、回滚 owner 状态并保留安装，`disabledOwners` 拒绝 `admitOwner` 与运行期 `install`（含后端解析命中 disabled id 时回滚并 `undoInstalled`），`uninstall` 仍可用且清理禁用/列表状态；`enable` 在安全模式开启时保持 `blocked`，对已过激活阶段（`activateAttempted`）的包返回 `false` 并记 `blocked` + `ERR_KERNEL_RESTART_REQUIRED`（NSH 每包只 activate 一次），`listedStates` 保留 `incompatible` 原状态；`reload` 同一队列内 disable+enable；安全模式退出不激活此前禁用包，已因安全模式回滚的包被禁用后再启用也要求重启；`NshExtensions.test.tsx` 17→20 项。
- **统一控制面（`app/kernel/extensionControl.ts`、`app/kernel/ExtensionControl.test.tsx`、`app/terminal/workspace.ts`）**：新增 `ExtensionControl` 接收共享 `host` 与可选 `manager`/`loader`：`list()`/`status()` 合并 host 模块与 NSH 包（按 id 排序去重、NSH `source:"nsh"`/`trusted:false`、从 host kernel 统计 commands/UI/diagnostics）、`setSafeMode(on)` 同时作用于两个来源且一侧失败仍尝试另一侧后重抛首个错误、按 id 归属路由 `enable/disable/reload/remove`（NSH remove 经 `uninstall`，失败返回 `false`）、`dispose()` 先释放 loader 再经 manager 释放共享 host；工作区构造共享 host 的 `extensionManager` 与 `extensionControl` 并以 control 收口释放；`PluginHost.activate` 新增 owner 冲突护栏：id 已被其他来源（如 NSH 包经 `syncOwners` 注册）占用时报告 `ERR_KERNEL_CONFLICT` 并返回 `false`，不再接管该 owner 或改写其 trust 标记；新增 `ExtensionControl.test.tsx` 5 项（统一列表/路由、双源安全模式、启动前安全模式延迟激活、host 模块不能接管 NSH owner id、工作区接入）。
- **验证与文档**：`nsh check` 通过、`nsh build` 通过（1.4 MB js / 4.1 MB bytecode / 38 assets）、`nsh test` **474 项（473 通过 + 0 失败 + 1 跳过 release 延迟基准）**；code reviewer 与 security reviewer 本批均 API `unexpected EOF` 中止，人工复核发现并修复上述 owner 冲突边界；同步 `app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`；无 UI 改动，截图不变。
- **限制**：单包启停状态仅内存（重启后按 NSH 列表恢复），NSH 包激活后启用/重载需重启；同 VM 下禁用/安全模式吊销只覆盖宿主共享 API、owner 状态与贡献，已加载包自身的 JS 副作用需重启才能清除；用户可见安装/卸载入口、`updates::extensions_to_run`/`${dataDir}` 对齐与插件管理 UI 仍待后续。

## 2027-01-01 — ✍️ 特性 29（终端写入评审修复 + NSH Extensions 安全模式）

- **终端写入评审修复（`app/terminal/workspace.ts`、`app/kernel/safeChars.ts`、`app/terminal/safeText.ts`）**：code reviewer 对 `terminals.write` 提出 4 项发现并已修复——(P1) 批准无换行写入（如 `"sudo "`）后原 `session.send` 不更新 `inputLine`，后续 `terminals.exec`/`blocks.rerun`/`injectCommand` 会以空行提示把 `rm -rf build` 拼接到未提交字节后，浮层/审计只显示后半段；现批准后立即 `session.inputLine.resetLine()` + `resetGhost()` + `bumpInputRevision()`，工作区与 UI 回归测试验证后续 exec 被拒、inject 返回 false；(低) 面板关闭（`forgetPanel`/`handlePanelRemove`）此前不处理 pending `terminalWriteRequest`，现按拒绝收口调用 `dismissTerminalWrite()` 记 `deny` 审计（幂等）并补工作区回归；(低) `WRITE_UNSAFE_CHAR` 漏 U+FFF9–FFFB 等 Cf 与非 ASCII 空格，现补全 Unicode 15.1 Cf（U+0600–0605、06DD、070F、0890–0891、08E2、FFF9–FFFB、110BD、110CD、13430–1343F，保留 034F）及 Zs 空格分隔符，`Namespaces.test.tsx` 与 `TerminalWrite.test.tsx` 增加断言；(低) `boundAuditEvent` 的 `boundedString().trim()` 会裁剪首尾空白/全空白载荷，现 `terminalWritePreview` 将首尾/全空白中的空格可逆转义为 `\s`（如 `" echo "` → `\secho\s`、`" "` → `\s`），审计值不变、仍满足 256 码点最坏 2 倍 ≤512；`TerminalWrite.test.tsx` 4→5 项（新增预览空白/0xfff9/0x0600、审计首尾/全空白、无换行写入后 exec 拒绝、面板关闭 deny）。
- **NSH Extensions 安全模式（`app/kernel/nshExtensions.ts`、`app/kernel/NshExtensions.test.tsx`）**：`NshExtensionLoader` 新增 `safeMode` 与 `setSafeMode(on)`，对齐 `ExtensionManager`：安全模式在 `start()` 前开启时不调用 `backend.activate`，候选记为 `blocked`；运行期 `install` 在安全模式中返回 `{ok:false,error:"extension blocked by safe mode"}` 并报告 `ERR_KERNEL_SAFE_MODE`；激活后开启安全模式对每个 owner 执行 `dropOwner` 回滚 owner 注册/组合/授权与共享 API，并记入 `stoppedBySafeMode`；退出安全模式时若此前从未尝试激活则清除 `blockedOwners` 并正常 `run()` 激活，若已回滚则因 NSH 每包至多 activate 一次而保持 `blocked` 并报告需重启诊断（`ERR_KERNEL_SAFE_MODE`）；`uninstall`/`rollbackAdded` 清理相关集合，`buildRecords` 输出 `state: "blocked"`；blocked owner 在重启前不可经运行期 `install` 重新准入（`admitOwner` 拒绝、安装结果命中 blocked id 时回滚并 `undoInstalled`）；新增 2 项测试（启动前安全模式延迟激活/阻断安装/关闭后激活；激活后吊销共享 API 与 owner 状态/退出需重启/blocked owner 重新安装被拒），`NshExtensions.test.tsx` 15→17 项；security reviewer API `unexpected EOF` 中止，人工复核补上 blocked owner 重新准入防护。
- **门禁与文档**：`nsh check` 通过、`nsh build` 通过（1.4 MB js / 4.1 MB bytecode / 38 assets）、`nsh test` **466 项（465 通过 + 0 失败 + 1 跳过 release 延迟基准）**；同步 `app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`；无 UI 改动，截图不变。

## 2027-01-01 — ✍️ 特性 29（终端写入请求接入确认与信任审计）

- **终端写入命名空间（`app/kernel/namespaces.ts`、`app/kernel/hostApi.ts`）**：新增 `NAMESPACE_LIMITS.writeChars = 256`（最坏 2 倍预览转义后 512 匹配审计 `command` 上限）、`HostTerminalWriteOutcome = "pending" | "refused"`、`HostTerminalWriteRequest`、可选 provider `requestTerminalWrite?` 与 `NamespaceHost.terminalsWrite(owner, sessionId, text, task = "")`：先校验 `sessionId`，再经 `AuthorizationKernel.check(owner, "terminals.write", \`session:<id>\`, { session })`（默认拒绝、未授权非法输入也留 deny 审计），最后校验 text 为 1..256 码点、允许空格/`\t`/`\n`/`\r`（不 trim 保留空白）、拒绝其余 C0/C1/DEL 及共享 `kernel/safeChars.ts` `WRITE_UNSAFE_CHAR` 的不可见字符，task 经 `cleanLine`；provider 仅返回 `pending`/`refused`，异常回落 `refused`；`hostApi.ts` 暴露冻结 `terminals.write`，先校验 owner 匹配与 loaded owner。
- **确认浮层与审计（`app/terminal/workspace.ts`、`app/terminal/TerminalWriteOverlay.tsx`、`app/terminal/safeText.ts`、`app/terminal/TerminalScreen.tsx`、`app/locales/app.yml`）**：`TerminalWriteRequest`/`terminalWriteRequest` 信号与 `hostRequestTerminalWrite`（disposed/`transientHostOverlayOpen()`/会话不存在或非 running/无 panel 映射拒绝，关闭 agent radar、重置 ghost，生成 `preview`/`multiline`/`actor: "plugin:<owner>"`）；`resolveTerminalWrite("allow")` 仅会话仍 running 时清请求并 `session.send(data)`、记 `approval`/`allow` 审计（`source: "plugin"`、`actor`、`blockId: null`、`command: preview`、`detail: task || sessionLabel`）；会话已停保留浮层 `error: "unavailable"`、approve 禁用且不记批准；deny/Esc/back 记 `deny` 审计且不写终端；原始输入永不进白名单；`hasGlobalApproval`/`transientHostOverlayOpen()`/`handleBack`/`clearApproval`/`requestAiCommand`/`dispose` 接入。`terminalWritePreview(text, max = 256)` 可逆转义：字面 `\`→`\\`、CR/LF/TAB→`\r`/`\n`/`\t`、控制/不可见字符→`\uXXXX`/`\u{XXXXX}`；默认 256 完整覆盖允许载荷，预览与审计一致且不隐藏尾部。浮层复用信任确认几何、`role="alertdialog"`、来源→目标→可选任务、预览标签 `term-ink-2` + 可滚动预览框（`max-h-[140px]`）、换行警示条（正文 `ink-1`）、error 条、说明框（按实际：文本原样写入、绕过审批/白名单、预览转义）、Write to terminal / Deny，无白名单按钮；`terminalWrite.*` 中英文案。
- **测试与验证**：`app/kernel/Namespaces.test.tsx` 7 项（新增 `terminals.write` 策略/校验/provider/owner 绑定与共享不可见码点 0x00ad/034f/115f/1160/17b4/180e/3164/fe00/fe0f/ffa0/1bca0/1d173/e0001/e0020/e0100 拒绝）；新增 `app/terminal/TerminalWrite.test.tsx` 4 项（预览可逆转义/字面反斜杠 vs 真实换行/256 完整与 257 截断/256 反斜杠展开 512；工作区互斥/缺会话/忙时拒绝/长载荷完整预览与完整审计/`handleBack`/批准审计无白名单/会话停止保留 error 不记批准/非 running 拒绝/dispose 清理；UI 浮层/Deny/Esc/back 拒绝审计不写终端/长载荷无截断/批准写入终端与审计无 rule-hit/error 禁用；zh-CN 本地化与 compact 560×600 卡片不越界）；`PluginExecFixture.tsx` 扩展写入/返回/停止会话按钮；`.visual/TerminalWriteApp.tsx` + `Capture.test.tsx`（24 项）刷新并查看 `docs/screenshots/current-terminal-write.png`；全量门禁 `nsh check`/`nsh build`/`nsh test` 通过（**463 项：462 通过 + 0 失败 + 1 跳过 release 延迟基准**），GTK 截图 38 张 + Web 1 张 = 39 张。
- **reviewer 与修复**：security reviewer 返回 1 高危 + 3 低：预览/审计默认 120 截断可隐藏 4096 写入上限内的合法尾部载荷 → 写入上限收紧为 256（允许字符最坏 2 倍展开 ≤512 审计上限）、可逆变预览、扩展共享不可见字符集（`safeChars.ts`，覆盖 C0/C1/DEL 除 `\t\n\r`、ALM、双向、零宽、行/段分隔、变体选择符、BOM、蒙古文/韩文填充、音乐/标签/变体选择符补充区）并补回归测试；dispose 清理不写 deny 审计按既有 approval/trust request 清理语义保留；design reviewer 无阻断，9 项中低已修（`term-ink-2` 标签、警示文案准确、换行条正文 `ink-1`、error 禁用 approve、元信息行距、zh-CN/compact 测试、DESIGN 条目/偏差与浮层阴影登记）；code reviewer 因 API connection reset 中止，人工复核 owner 校验/授权顺序/仅宿主批准写入/审计字段/无白名单路径无阻断。
- **限制**：原始输入永不进白名单；审计 `command` 为完整转义预览（≤512）；`dispose` 静默清理 pending 请求不记 deny 审计；无真实 PTY/ConPTY 端到端 Windows 验证（写入经既有 `session.send`，本机 Linux headless 行为验证）；其余业务命名空间敏感写仍待后续批次。

## 2027-01-01 — 🔐 特性 29（扩展信任规则请求接入审批与信任审计）

- **规则请求命名空间（`app/kernel/namespaces.ts`、`app/kernel/hostApi.ts`）**：新增 `HostTrustRuleOutcome = "pending" | "refused"`、`HostTrustRuleRequest`、可选 provider `requestTrustRule?` 与 `NamespaceHost.trustRequestRule(owner, pattern, scope = "global")`：先校验 scope 白名单 `global`/`terminal`（否则 `ERR_KERNEL_INVALID`），再经 `AuthorizationKernel.check(owner, "trust.write", "scope:<scope>")`（默认拒绝、每次决策审计，未授权非法输入也留 deny 审计），最后校验 pattern 为字符串、trim 后 1..200 字符且不含控制/不可见字符；provider 仅能返回 `pending`/`refused`，异常安全回落 `refused`；冻结 `ExtensionApi.trust.requestRule(owner, pattern, scope?)` 先做 owner 匹配（含 `boundOwner` 与受限 `allowedOwners`）与 loaded owner 校验。扩展永远拿不到直接写白名单的能力。
- **宿主确认浮层与审计（`app/terminal/workspace.ts`、`app/terminal/TrustRuleOverlay.tsx`、`app/terminal/TerminalScreen.tsx`、`app/locales/app.yml`）**：新增 `RuleApprovalRequest`/`ruleApprovalRequest` 信号与 `hostRequestTrustRule`（`transientHostOverlayOpen()` 统一拒绝执行审批/粘贴确认/搜索/命令面板/规则视图/块详情/keybar 编辑器/隧道表单/SFTP 冲突/全局审批等会叠加的浮层，并关闭 agent radar；非法正则、重复规则、`MAX_RULES` 上限一律 `refused`；`isWideMatchPattern` 标记宽匹配）；`resolveRuleApproval` 仅在 `"allow"` 且 `addTrustRule(pattern, scope, "approval")` 成功时写入规则并记 `approval`/`allowlist` 审计（`source: "plugin"`、`actor: "plugin:<owner>"`、`ruleId`、`rulePattern`、`blockId: null`、无 `command`）与白名单 toast；写入失败（如规则已被添加）保留浮层并在 `RuleApprovalRequest.error` 显示本地化错误、不记成批准；`"deny"`/Esc/Android back 记 `deny` 审计且不写规则；新增独立 `TrustRuleOverlay`（复用执行审批浮层几何、遮罩、按钮与警告条，宽匹配显示 `rules.wideMatch` 警示，`ruleApproval.*` 中英文案）并在 `TerminalScreen` 渲染；`hasGlobalApproval` 纳入规则请求（阻塞面板切换/粘贴/搜索/导航等），`requestApproval`/`verifyHostKey`/`promptHostCredential`/`requestAiCommand` 复用同一 busy 判断（含 `ruleApprovalRequest`/keybar/隧道表单/SFTP 冲突）；`handleBack` 优先拒绝规则请求，`dispose`/`clearApproval` 清理 pending 状态；`terminals.status().approvalPending` 同时反映执行审批与规则请求。
- **测试与验证**：`app/kernel/Namespaces.test.tsx` 由 5 项增至 6 项（新增 `trust.requestRule` 默认拒绝/资源精确策略/模式校验/provider 结果映射与异常/缺省回落；未授权非法 pattern 仍 `ERR_KERNEL_DENIED` 且留 deny 审计；`host.apiFor("demo")` 跨 owner 与未知 owner 拒绝）；新增 `app/terminal/TrustRuleRequest.test.tsx` 5 项（工作区级批准后写入 origin `approval`、审计字段归属、`terminals.status().approvalPending`、忙时拒绝其他审批与规则请求、重复/非法/宽匹配、terminal scope、批准失败保留 error 不记批准、`handleBack` 拒绝、dispose 清理；全局规则跨重载持久化、终端规则仅内存且 pending 不跨重载；keybar 编辑器打开时 busy 拒绝；上限拒绝；UI 确认浮层显示、Esc/Deny 拒绝、批准写入/审计/白名单 toast、重复拒绝、宽匹配警示、终端作用域）；扩展 `app/terminal/PluginExecFixture.tsx` 规则请求按钮与规则/审计字段；新增 `.visual/TrustRuleApprovalApp.tsx` 与 `Capture.test.tsx` 用例，刷新并查看 `docs/screenshots/current-trust-rule-approval.png`；全量门禁 `nsh check`/`nsh build`/`nsh test` 通过（**458 项：457 通过 + 0 失败 + 1 跳过**）；`app/README.md`、`app/DESIGN.md`、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md` 同步。
- **reviewer 与修复**：code reviewer 无阻断级安全绕过，提出并已修：兄弟宿主浮层（host key/credential/AI 命令/审批/规则请求）互相叠层与 Esc 双绑 → `transientHostOverlayOpen()` 统一 busy 门控（并修正 `activeSftp()?.conflict() ?? null` 的可选链判断，避免无 SFTP 时误拒密码登录）；批准写入失败静默记 deny → 保留浮层显示 `rule-approval-error`；未授权非法 pattern 无 deny 审计 → `require` 先于 pattern 校验；`terminals.status().approvalPending` 漏规则请求与 agent radar 未关闭 → 修正；README 移除不存在的 `{ scope }` 授权上下文描述；补充持久化/owner 绑定/keybar busy/approvalPending/trust toast 回归测试。security reviewer 两次调用均因 API 失败（connection reset by peer / unexpected EOF）中止，已人工复核确认 owner 绑定与受限 owner 集对 `requestRule` 生效、扩展仅能取得 `pending`/`refused` 且无直接写规则路径、浮层渲染在所有 AppView 之上。
- **限制**：规则请求审计沿用 `approval`/`deny` 事件并置 `blockId: null` 且无 `command`，因此不进入块详情时间线，但可由 `audit.recent`/审计存储读取；`trust.requestRule` 只覆盖白名单规则写请求，其余业务命名空间敏感写（如终端写入）仍待后续批次；扩展仍只能经宿主用户确认写入，无静默写入路径。

## 2027-01-01 — 🧩 特性 29（NSH Extensions 运行期安装/卸载与升级保留护栏）

- **运行期安装/卸载（`app/kernel/nshExtensions.ts`）**：`NshExtensionsBackend` 增加可选 `install(source)`/`uninstall(id)`（默认映射 `nsh/extensions` 的 `Extensions.install`/`Extensions.uninstall`，可注入后端测试）；`NshExtensionLoader` 新增 `install(source)` 与 `uninstall(id)`，以内部串行队列承接启动与运行期操作；`start()` 即使零候选也调用一次 `backend.activate(受限 api)`（NSH 需首次 activate 保存 API 才能 install）；`install` 校验 source（string 须为合法扩展 id；Uint8Array/ArrayBuffer 非空且 ≤64 MiB，导出 `NSH_EXTENSION_MAX_PACKAGE_BYTES`）、后端支持与 owner 容量（staged 新包预检，升级不受满载阻断），返回净化后的 `{id, ok, error?}`；`uninstall` 仅允许本 loader 列出的非宿主 NSH 包，拒绝宿主 owner/未知 id/非法 id，后端失败时保留 owner 与允许集合状态；成功卸载回滚注册/组合/授权状态、移除 owner 集与记录并即时撤销共享 API；`dispose` 清理 pending 安装准入与队列状态。
- **共享 API 动态 owner 准入（`app/kernel/hostApi.ts`、`nshExtensions.ts`）**：`createExtensionApi(..., allowedOwners?, admitOwner?)` 与 `PluginHost.apiForOwners(owners, admitOwner?)` 在共享 facade 上增加受限准入回调：仅安装窗口内、仅一个未知且合法且非宿主 owner 可被准入（先同步进 kernel owner 集，失败/不匹配返回 id/拒绝时回滚）；升级 staged 已安装 id 时禁用新准入；升级失败由 NSH 恢复旧 generation 时保留旧 owner 状态，仅回滚本次新准入或新装失败 owner；`refreshRecords` 合并列表与记录并按需合成失败/成功条目。
- **测试与验证**：`app/kernel/NshExtensions.test.tsx` 由 8 项增至 15 项（新增：空列表仍保存共享 api、运行期安装准入/卸载撤权、新装仅准入一个未知 owner 且拒绝宿主/secret/失败回滚、失败升级保留旧 owner 且成功升级不重复、卸载拒绝宿主/未管理 id 与后端失败保留状态、source/后端/容量校验、pending 安装 dispose 撤权与回滚、畸形安装结果/后端错误净化）；全量门禁 `nsh check`/`nsh build`/`nsh test` 通过（**452 项：451 通过 + 0 失败 + 1 跳过**）；`docs/STATUS.md`、`docs/gtd/next-actions.md` 同步。
- **reviewer 与人工复核**：code reviewer 与 security reviewer 均因 API `unexpected EOF` 中止，未返回结论；人工复核发现并修复：满载时升级被容量预检阻断（预检仅针对 staged 新包）、dispose 后迟到 activate 错误置 `apiReady`、`refreshRecords` 未补充非宿主列表包到可卸载集合与列表失败时缺成功记录；并补 pending install dispose 回归测试。同批已加载包与安装中新包共用同一共享 API、安装窗口内理论上可由同 VM 已加载包干扰唯一准入（ADR 0002 同 VM 信任模型接受范围，不构成宿主/secret 越权）；准入最终仅在结果 id 匹配成功安装时保留。
- **限制**：NSH 运行期 `install`/`uninstall` 桥接以注入后端测试 + `nsh check`/`nsh build` 验证，尚无签名 `.nshpkg` 真实磁盘安装/升级/卸载端到端证据且 `nsh test` 无启动器扩展；包仍不进入 `PluginHost.loaded`，未接安全模式/启用禁用、`updates::extensions_to_run` 与 `${dataDir}` 对齐、用户可见的安装/卸载入口与管理 UI；`app/nsh.json` 扩展根公钥仍为 dev-only 占位，发布前替换。

## 2027-01-01 — 🧩 特性 29（NSH Extensions 磁盘加载与共享 API 限制）

- **NSH 扩展加载器（`app/kernel/nshExtensions.ts`）**：新增 `NshExtensionLoader`（`start()` 幂等、`statuses()`、`dispose()`）与默认可注入后端 `DEFAULT_NSH_EXTENSIONS_BACKEND`（`nsh/extensions` 的 `Extensions.list()`/`activate(api)`）；校验并去重 manifest id（`isValidOwnerId`）、仅加载 `running`/`trial`；跳过与既有宿主 owner（含 `core`）冲突的 id 并报 `ERR_KERNEL_CONFLICT`；按现有 owner 数计算容量（`KERNEL_LIMITS.maxOwners`）并报 `ERR_KERNEL_LIMIT`；`list()`/`activate()` 抛错、畸形条目与异常激活结果均被隔离、上报诊断并回滚本次新增 owner；成功 owner 保留、失败 owner 清理注册/组合/授权状态并从 kernel owner 集移除；`dispose()`（含 pending 激活）回滚本次新增 owner、撤销共享 API 集合并忽略迟到结果；`statuses()` 对 id/version/api/error 做控制字符剥离与长度截断；错误文本净化、不回显敏感内容。
- **共享 API 限制（`app/kernel/hostApi.ts`）**：`createExtensionApi(..., boundOwner?, allowedOwners?)` 在 `allowedOwners` 模式下只允许已安装扩展 owner 调用，拒绝宿主/受信任 owner（防冒充 `core` 写 settings/注册贡献/调用命名空间）、拒绝 `{ replace: true }` 贡献替换、拒绝经共享 API 读取 `secret` 设置；新增 `PluginHost.apiForOwners(owners)` 返回共享受限 facade（集合实时读取，回滚/卸载/取消后立即撤权）；`PluginHost.api` 与 `apiFor(owner)` 语义不变。
- **启动接线与清单（`app/terminal/workspace.ts`、`app/terminal/TerminalScreen.tsx`、`app/nsh.json`）**：`TerminalWorkspaceOptions.nshExtensions` 可注入后端（`null` 禁用），`startNshExtensions()` 启动一次且吞掉异常并报诊断，`dispose()` 先释放 loader；`TerminalScreen` 在 configure 后的 effect 中调用；`nsh.json` 增加 `"extensions": { "api": "1.0", "roots": ["IXt+…N30="] }`（当前为 dev-only 占位根公钥，私钥未入库；发布前必须替换为离线正式根密钥，已登记 GTD）。
- **测试与验证**：新增 `app/kernel/NshExtensions.test.tsx` 8 项（正常激活/失败回滚与 owner 保留、list/activate 抛错隔离、owner 上限、共享 API 拒绝宿主 owner/替换/secret 读取、与宿主 owner 冲突跳过并保留宿主状态、pending 激活时 dispose 回滚与撤权、畸形元数据/错误净化、workspace 幂等启动）；全量门禁 `nsh check`/`nsh build`/`nsh test` 通过（**445 项：444 通过 + 0 失败 + 1 跳过**）；`docs/STATUS.md`、`docs/gtd/next-actions.md` 同步。
- **reviewer 结论与加固**：security reviewer 返回 6 项发现，已修 #1 共享 API 未绑定（改为受限 facade + 拒绝 replace/secret 读取）、#2 宿主 owner 冲突会被回滚销毁（候选跳过 + 仅回滚本次新增 owner）、#5 pending dispose 残留与不撤权（dispose 回滚 + 实时集合）、#6 畸形结果/元数据净化与错误隔离；#3 同一批 NSH 包之间仍可互用 owner（NSH 单一共享 API 无包身份，属 ADR 0002 同 VM 信任模型已接受范围）与 #4 占位根公钥风险登记为限制/发布前事项；code reviewer 因 API `unexpected EOF` 中止，已人工复核加载状态机、回滚顺序与测试边界。
- **限制**：NSH 单一共享 `api` 不携带包身份，无法为每个包绑定独立 owner（同批已安装包之间仍可冒名，宿主/受信任 owner、secret 读取与 replace 已封堵）；受 NSH 生命周期约束，加载的包未进入 `PluginHost.loaded`，暂不支持单独 uninstall/安全模式/包级 cleanup（后续管理 UI 批次）；`nsh test` 无启动器扩展（`Extensions.list()` 为空），磁盘包真实激活仅能由打包/启动器路径端到端验证，本批以注入后端测试 + `nsh check`/`nsh build` 清单校验为证据；`nsh.json` 根公钥为 dev-only 占位，发布前替换；仍无插件安装/启停/管理 UI（§3.4 待定案）。

## 2027-01-01 — 🔐 特性 29（settings 安全收紧：secret 类型与调用方 owner 绑定）

- **调用方 owner 绑定（`app/kernel/hostApi.ts`、`app/kernel/manager.ts`）**：`createExtensionApi` 新增可选 `boundOwner`，每个带 owner 参数的 API 先校验调用方 owner（不匹配抛 `ERR_KERNEL_DENIED`），覆盖 commands/ui/events/settings/diagnostics/services/authorization 与全部业务命名空间；`PluginHost.apiFor(owner)` 校验 owner id 并返回绑定 facade；`ExtensionManager.start` 改用 `apiFor(id)` 激活模块，阻止模块跨 owner 写 settings、注册贡献或调用命名空间；共享 `host.api` 保留为宿主受信任表面。
- **secret 设置类型（`app/kernel/registry.ts`、`app/terminal/workspace.ts`、`app/terminal/SettingsView.tsx`、`app/locales/app.yml`）**：`SettingKind` 增加 `secret`（允许 placeholder、默认值按文本校验；新增 `isSecretSetting(owner, key)`）；workspace 在 `hydratePluginSettings` / `reconcilePluginSettings` / `queuePluginSettingSave` 跳过 secret，`scrubHydratedSecrets` 在 secret 定义晚于水合时清除与持久值相同的已水合内存值（不改写 `scanline.toml`）；UI 用 `TextField masked` 渲染，字段始终不回显（未编辑时为空），Apply 成功后清空，hint 追加「仅内存、不写入 scanline.toml」，空 placeholder 回退本地化「Enter a new value / 输入新值」；引导条改为提示文本设置明文保存、凭据使用 secret 设置。
- **测试与验证**：`app/kernel/ExtensionManager.test.tsx` 新增 1 项（绑定 facade 对全部 API 跨 owner 拒绝、非法 owner 拒绝、模块激活跨 owner 写入失败回滚）；`app/kernel/SettingsContrib.test.tsx` 新增 1 项（secret 注册/解析/placeholder 限定/回滚与 `isSecretSetting`）；`app/terminal/PluginSettingsPersist.test.tsx` 新增 3 项（secret 不水合/不落盘/外部刷新不覆盖/晚注册清除已水合值；与旧持久值相同的显式 secret 写入不被清除；set 后立刻注册 secret 不落盘、晚注册清理不复活）；`app/terminal/SettingsPluginUi.test.tsx` 新增 1 项并补外部写入回退陈旧草稿断言（secret 掩码输入清空、无保存调用、hint 与中英文 label）；夹具 `SettingsPluginFixture.tsx` / `.visual/PluginSettingsApp.tsx` 增加 secret 行；刷新并查看 `docs/screenshots/current-settings-plugin.png`；全量门禁 `nsh check`/`nsh build`/`nsh test` 通过（**437 项：436 通过 + 0 失败 + 1 跳过**）；`app/DESIGN.md`、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md` 同步。
- **reviewer 结论与加固**：security/design reviewer 因 API `unexpected EOF` 中止（人工复核 owner 绑定覆盖、secret 掩码/文案/引导条与视觉）；code reviewer 无阻断级，发现 5 项已修：`scrubHydratedSecrets` 改为按 `hydratedPluginSettings` 来源记录判定，显式写入清除来源，避免误删与旧持久值相同的用户 secret；`queuePluginSettingSave` 在任务执行体内与写入后复查 `isSecretSetting`，阻止 set-before-register 落盘；`reconcile` 更新来源记录并按旧水合值清理过期 secret；scrub 同时删除内存文件镜像条目（不改写文件），避免重新声明为 `text` 时复活旧明文；`PluginSettingRow` 增加值变更 epoch，外部写入后陈旧草稿（含 secret）不再因值回退而复燃；补 2 项持久化回归测试与 1 项 UI 陈旧草稿断言。
- **限制**：secret 仅会话内存（无 vault 后端或跨重启 secret 存储，重载/重启后丢失）；`scanline.toml` 中与 secret 键同名的既有明文值不会自动删除，仅不再被水合（晚注册 secret 在注册前的短暂文字定义窗口内仍可能读到该值，注册时即按来源记录清除）；owner 绑定覆盖通过 `apiFor`/`ExtensionManager` 激活的模块，宿主共享 `host.api` 仍为受信任表面；仍无插件安装/启停/管理 UI（§3.4 待定案）。

## 2027-01-01 — 💾 特性 29（插件 settings 持久化到 scanline.toml 与贡献文案本地化）

- **内核与文案本地化（`app/kernel/registry.ts`、`app/terminal/SettingsView.tsx`、`app/locales/app.yml`）**：`SettingText` 改为 `string | Readonly<Record<string, string>>`——`normalizeSettingText` 接受 1..8 个合法 locale tag（≤24 字符）的字符串映射，逐值单行净化/截断并按既有字段上限裁剪，空值跳过、全空视为缺失；默认回退优先 `en` 否则按字典序首个；`SettingDefInfo` 暴露 `labelLocales`/`descriptionLocales`/`placeholderLocales` 与选项 `labelLocales`（`listSettingDefs` 返回副本）；新增 `localizedSettingText(text, locales, locale)`（精确 tag → 大小写不敏感 → 基础语言/前缀 → 回退文本）；`SettingsView` 的 `PluginSettingRow` 经 `locale()` + `localizedSettingText` 响应式渲染 label/description/placeholder/option，并在 `PluginGroup` 增加 `settings-plugin-storage-warning` 警告块（warning 语义 token，随 `pluginSettingsStorageFailed` 显示，下次成功保存清除）；引导条文案更新为「贡献设置保存到 `scanline.toml` 的 `[plugin_settings]` 并在启动时恢复；设置值以明文保存，请勿存放密钥等敏感信息；当前版本不支持安装/启用/禁用插件」；新增 `settings.pluginStorageWarning` en/zh-CN。
- **设置变更观察（`app/kernel/registry.ts`）**：新增 `onSettingChange(listener)`（返回幂等 disposer，非函数抛 `ERR_KERNEL_INVALID`，listener 异常隔离）；`setSetting` 仅在值实际变化时通知，`removeSetting` 成功删除后通知 `value: null`；批量 `disposeOwner`/`clearSettings` 不触发逐键删除，避免卸载/激活失败清空用户持久化值。
- **配置模型与 TOML 写回（`app/settings/config.ts`、`app/settings/runtime.ts`）**：`AppConfig.pluginSettings`（`Record<owner, Record<key, string>>`）、默认 `{}`、`clonePluginSettings` 丢弃非法 owner/key 与非字符串值；`parseConfigToml` 支持 `[plugin_settings."<owner>"]` 与 `[plugin_settings.<owner>]` 表头、裸 key 或带引号 key、字符串与布尔值（布尔规范化为 `"true"`/`"false"`），拒绝非法表头/key、数字值、危险/控制字符、超 4096 字符值以及 owner/每 owner/总量超限；`mergeConfig` 合并并克隆持久化值；新增并导出 `updatePluginSettingToml(source, owner, key, value: string | null)`：校验 owner/key/value，保留 BOM/CRLF/注释/其他表，缺失表追加规范 `[plugin_settings."<owner>"]`，已有表按行更新/移除（含引号 key 与带 `#` 值），删除后空表头一并清理，值统一写为 TOML 字符串；`savePluginSetting(owner, key, value, options?)` 复用 `enqueueConfigSave` 串行 read-modify-write、写前 `parseConfigToml` 预检、原子写、成功后更新 `appConfig.pluginSettings` 并净化错误；`sameConfig` 深度比较 `pluginSettings`。
- **工作区水合与写回（`app/terminal/workspace.ts`）**：`pluginSettingsStorageFailed` 信号与 `pluginSettingSave` 注入接缝（默认 `savePluginSetting`，`null` 禁用持久化）；构造时订阅 `kernel.onSettingChange` 并将显式写入/删除排入串行保存队列（成功后记录持久化值、失败置 warning，下次成功清除）；`configure(next)` 调和旧/新持久化值——kernel 当前值仍等于旧持久化值时跟随文件（含外部删除），本地分歧保留会话值并写回文件；owner 在配置之后才加载时由 kernel 订阅回调静默水合；`flushPluginSettings()` 供测试/收尾等待队列；`dispose()` 取消订阅。
- **测试与验证**：`app/kernel/SettingsContrib.test.tsx` 增至 6 项（locale map 校验/解析/截断、`localizedSettingText`、`onSettingChange` 仅显式写入/删除通知与异常隔离）；新增 `app/settings/PluginSettingsConfig.test.tsx` 7 项（解析/拒绝/限额/TOML 注入与危险字符、克隆/合并、`updatePluginSettingToml` 追加/更新/删除/BOM/CRLF、`savePluginSetting` 成功/失败/并发路径拒写）；新增 `app/terminal/PluginSettingsPersist.test.tsx` 4 项（configure 水合与迟到 owner、显式写入/删除队列与 dispose 不清值、失败 warning 与清除/禁用持久化、外部变更/本地分歧写回/外部删除）；`app/terminal/SettingsPluginUi.test.tsx` 增至 5 项（新增 zh-CN 文案与存储失败 warning 用例），`SettingsPluginFixture.tsx` / `settingsFixture.ts` 补内存 `pluginSettingSave` 替身与失败开关；`.visual/PluginSettingsApp.tsx` 传 `pluginSettingSave: null` 防视觉采集写文件；刷新并查看 `docs/screenshots/current-settings-plugin.png`（引导条文案更新）；`app/DESIGN.md`、`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md` 同步。
- **security reviewer 结论与加固**：无阻断级发现；1 项中低风险设计缺口（`text` 设置可能把用户输入明文写入 `scanline.toml` 并回显，暂无 `secret` 类型）→ 引导条补充「明文保存、勿存放密钥」中英文警示，并在 GTD 登记后续 `secret` 类型/敏感值排除；1 项可复现缺陷（`CONTROL_CHARS` 带 `g` 标志被 `validSettingText` 复用导致 `lastIndex` 状态泄漏，重复校验含控制字符的存储值可绕过净化显示）→ 拆分为非全局 `CONTROL_TEXT` 测试正则，并让 `setSetting` 拒绝控制/双向/ZWNJ/孤立代理项值；字符集与 `config.ts` `UNSAFE_TEXT` 对齐（补 U+061C、U+2066–U+2069）；`hasUnsafeChars` 与 `cleanText` 增加孤立代理项校验与代理对截断保护；`updatePluginSettingToml` 对转义后超 4096 字符行给出明确错误；`configErrorMessage` 同步清理双向/零宽字符；`hostApi.settings` 未绑定调用方 owner（可写其他已加载 owner 并残留）登记为已知限制与后续项。补充重复净化、bidi、孤立代理项、转义超长与 emoji 往返测试。
- **门禁与审查**：全量 `nsh check` / `nsh build` / `nsh test` 通过——**431 项（430 通过 + 0 失败 + 1 跳过 release 延迟基准）**；design reviewer 与 code reviewer 均因 API `unexpected EOF` 中止，已人工复核解析状态机/TOML 写入边界/队列与失败路径并补 TOML 注入与危险字符测试；security reviewer 已产出结论（见上）；提交推送 `main`。
- **限制**：仍不提供插件安装/启用/禁用/管理 UI（§3.4 插件管理页待定案）；只持久化显式 kernel 设置写入，不持久化贡献定义本身；本地分歧写回依赖下一次成功保存，期间保留会话值并显示 warning；`text` 设置值为明文存储（无 `secret` 类型，用户不应存放凭据）；`hostApi.settings` 沿用显式 `owner` 参数、未绑定调用方身份，跨 owner 写入与卸载后残留待在后续批次收紧。

## 2027-01-01 — 🔌 特性 29（settings 贡献接入设置页：声明式控件、内核命名空间读写与回滚）

- **内核与 Host API（`app/kernel/registry.ts`、`hostApi.ts`）**：新增 `SettingKind`（`toggle`/`text`/`select`）、`SettingOption`、`SettingDef`/`SettingDefInfo` 与 `registerSetting(owner, def, {replace?})`——key 按 owner 唯一且符合 `SETTING_KEY`，label/description/placeholder 单行去控制字符并截断，select 要求 2..8 个值非空去重选项（默认值必须在选项内），toggle 默认 `"false"` 且只接受 `"true"`/`"false"`，text 默认 ≤4096 字符且无控制字符；冲突 `ERR_KERNEL_CONFLICT`，覆盖仅 trusted owner（`ERR_KERNEL_UNTRUSTED_REPLACE`，disposer 释放时恢复旧定义）；新增上限 `settingDefsPerOwner: 32`、`totalSettingDefs: 128`、`settingLabelChars: 80`、`settingDescriptionChars: 200`、`settingPlaceholderChars: 80`、`settingOptionValueChars: 64`、`settingOptionLabelChars: 60`、`settingOptions: 8`；`listSettingDefs(owner?)` 按 owner/order/seq 排序返回防御性副本；`resolveSettingValue(def, stored)` 对非法/超长/含控制字符的存储值回退默认值；`snapshot().settingDefs`、`setting-contrib` 注册随 disposer/owner 回滚/`dispose()` 清理，`disposeOwner(keepSettings)` 回滚定义但保留值；`checkOwnerLimit` 支持替换自身不再计入配额（command/ui/setting-contrib 共用）；`ExtensionApi.settings.register(owner, def, options?)` 暴露注册入口。
- **工作区响应式（`app/terminal/workspace.ts`）**：新增 `pluginRevision` 信号，kernel `subscribe` 回调同时刷新状态条与递增版本，使设置页在注册/释放/写入后重新读取贡献；`disposed` 后不再递增。
- **设置页 UI（`app/terminal/SettingsView.tsx`、`app/locales/app.yml`）**：`SettingRow` 新增 `error` 警示 hint（`text-danger-text`）与 `${testID}-hint`；Plugins 组 owner 摘要增加 settings 计数；新增 `Plugin settings` 分组（无贡献时不渲染），按贡献渲染 `Switch`/`Select`/`TextField`+`Apply`：toggle/select 立即写 `kernel.setSetting`，text 保留草稿、未改动时 Apply 禁用（Enter 提交）、外部写入丢弃陈旧草稿并显示存储值、写入失败按 `ERR_KERNEL_LIMIT`/`ERR_KERNEL_UNKNOWN_OWNER`/通用错误显示本地化 hint 并于编辑或值变化后清除；移动端文本控件 `size="lg"` + `compactTouch`，可访问名 `Apply %{label}`；引导条如实说明贡献设置仅本次会话生效、尚未写入 `scanline.toml`、当前版本不支持安装/启用/禁用插件；新增 en/zh-CN 文案（`pluginSettingsGroup`/`pluginSettingHint`/`pluginSettingApply`/`pluginSettingError`/`pluginSettingLimit`/`pluginSettingUnloaded`，更新 `pluginGuide`/`pluginCounts`）。
- **截图与文档**：新增 `app/.visual/PluginSettingsApp.tsx` 与 `Capture.test.tsx` 用例生成 `docs/screenshots/current-settings-plugin.png`（GTK 36 张 + Web 1 张 = 37 张，README 同步）；`app/DESIGN.md` 更新 Plugins 组说明与 motion inventory；`docs/STATUS.md` 同步。
- **Reviewer 复核**：design reviewer 报告已处理（诚实会话范围与去除设计过程文案、`text-danger-text`、Apply 禁用态与可访问名、编辑清错/陈旧草稿丢弃、移动端触控与宽度、DESIGN/README 同步）；security/code reviewer 两次调用均因 API `unexpected EOF` 中止，人工复核后加固：text 存储值控制字符回退、owner 已卸载时安全读取、替换自身不计配额与 replace-at-cap 测试。
- **验证**：`nsh check` 通过（scanline-native 2 warnings）、`nsh build` 通过（1.3 MB js / 3.9 MB bytecode / 38 assets）、全量 `nsh test` **416 项（415 通过 + 0 失败 + 1 跳过）**（新增 `kernel/SettingsContrib.test.tsx` 4 项、`terminal/SettingsPluginUi.test.tsx` 3 项 + `SettingsPluginFixture.tsx`）；GTK `Capture.test.tsx --filter "current-settings-plugin"` 1/1 通过并查看截图。
- **限制**：贡献值仅在 kernel 内存命名空间（不持久化 `scanline.toml`，引导条已如实说明）；贡献 label/description/options 为扩展提供的数据（本地化 hook 待 API 后续）；未信任 owner 无 trusted chip（随 §3.4 插件管理定案）；渲染在宿主统一 `Plugin settings` 组而非规格的按插件 `settings_sections` 模型；本次未做 §3.4 插件管理页。

## 2027-01-01 — 📁 特性 26 批 D 第十片（SFTP 文件传输真实实现：SFTP v3 通道、双栏/队列/冲突、移动端）

- **Rust SFTP 协议与传输（`app/ext/scanline-native/src/sftp.rs`、`ssh.rs`、`ssh_web.rs`）**：新增 `sftp.rs` 手写 SFTP v3 帧编解码与边界校验（INIT/VERSION、OPEN/CLOSE/READ/WRITE/OPENDIR/READDIR/STAT/LSTAT/REMOVE/MKDIR/RMDIR/RENAME/REALPATH；`SSH_FXP_NAME` 按协议**无尾部 EOF 字节**，目录结束由 `SSH_FXP_STATUS(EOF)` 或空批判定；上限 `MAX_PACKET=128KiB`、`MAX_READ=64KiB`、`MAX_WRITE_CHUNK=16KiB`、`MAX_DIR_ENTRIES=5000`、`MAX_PATH_BYTES=4096`、`MAX_NAME_BYTES=255`、`MAX_LONG_NAME_BYTES=1024`、`MAX_HANDLES=64`；`is_safe_segment` 过滤 `.`/`..`/控制符/路径分隔符/冒号；`validate_local_name` 拦截 Windows 保留名与尾点尾空格）；`ssh.rs` 新增 SFTP 子系统通道、`SftpState` 句柄表与 `insert_handle` 上限检查（超限回滚远端句柄）、分块上传与流式下载（临时文件 + `replace` 覆盖：Unix 原子 rename，Windows 备份/回滚 `replace_file`；非 replace 用 `hard_link` 原子不覆盖）、`download_step` 写盘经 `blocking` 不持 SFTP 锁、`shutdown` 唤醒 pending 并清理未完成下载临时文件、`drop_handles`/`close_handle` 错误路径删除临时文件；`ssh_web.rs` 同名 wasm stub（诚实不可用）；Rust 测试新增 10 项（协议帧/畸形包/长名截断/不安全名过滤/临时文件清理/句柄上限等），`cargo test` 43 通过 + 1 忽略。
- **TS 客户端与连接（`app/terminal/sftp.ts`、`hostConnect.ts`、`workspace.ts`）**：`SftpSession` 状态机（连接/列目录/进入返回/刷新、上传 16 KiB 分块、下载、文件夹展开上限 200 文件/500 目录、上传队列总字节上限 256 MiB、暂停/恢复/取消/重试/清空已完成、冲突 replace/keepBoth（2..50 后缀耗尽报错）/skip/apply-all、双栏本地列表与 Transfer to remote/local、移动/新建目录/重命名/删除/Reveal、目录 stale 回复用 `generation` 丢弃、失败/暂停上传保留 File 供 retry/resume、本地化错误文案）；`HostConnector` 增加 sftp 方法，`NativeHostConnector` 转发（修复 sftp 调用误置 `handedOver` 导致 `close()` 空操作）；`workspace.openSftpTab` 接入，`newSession` 的 sftp 打开真实 SFTP 标签（RDP 仍为诚实占位），`HostsView`/`HostEditPage` Connect 菜单 `Open SFTP` 按已保存 services 启用/提示。
- **UI（`app/terminal/SftpPanel.tsx`、`TerminalScreen.tsx`、`ui/Icon.tsx`、`assets/icons/{download,upload}.svg`、`locales/app.yml`）**：桌面单栏（40px 路径条：up/`user@host:/path`/selected count/Connected chip/Dual pane/Upload/Download；34px 表头文件表 Name/Size/Modified/Permissions；162px 传输队列）与双栏（本地 `bg-card` + 130px 中缝 Transfer to remote/local + 远端 `bg-term`；路径条收敛为 `Dual pane · Local ⇄ Remote` + Single pane 切换）；根级同名冲突浮层 `w-[440px]`（compact 全宽；标题 + 描述仅含文件名 + 单次 mono 目标路径 + Replace danger / Keep both primary / Skip；仅当排队冲突 >1 时显示 `Apply to all remaining conflicts` footer 与独立无障碍名；Esc/scrim/关闭均 Skip）；队列行操作 `computed` 随状态响应式切换（live pause/cancel、paused resume、error/cancelled retry、done download reveal/remove、done upload 仅 remove），行无障碍标签 `Transfer <name>: <state>`，进度条 fill 语义（上传 primary / 下载与完成 success / 错误 danger）；内联错误 `role="alert"`；移动端 Android 应用栏（标题 + 上传 IconButton + `⋯` 菜单）、路径条、44px 行列表与元数据详情行、多选操作条、底部 42px 队列条（状态词/百分比 + pause/resume/cancel/retry/remove）、可展开队列 sheet、连接且队列收起时显示 44px 上传 FAB；`TerminalScreen` 状态条队列数为传输条数；`locales/app.yml` en/zh-CN 新增 `sftp.*` 并删除死键（`uploading`/`downloading`/`refresh`/`dualHint`/`mobileDetails`）。
- **截图与文档**：新增 `app/.visual/SftpApp.tsx` 与 `Capture.test.tsx` SFTP 用例（确定性 fake `HostConnector` + 内存本地文件系统），刷新并逐张查看 `docs/screenshots/current-sftp.png`、`current-sftp-dual.png`、`current-sftp-conflict.png`（GTK 35 张 + Web 1 张，共 36 张）；`app/DESIGN.md` SFTP motion inventory 与偏差段（无拖拽传输、双击文件为下载而非查看、移动端上传按钮/FAB、权限在详情行、队列抽屉无高度动画、阴影 `0 24px 64px rgba(0, 0, 0, 0.5)`）更新；`docs/screenshots/README.md` 同步描述与计数；`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md` 同步。
- **Reviewer 修复（security / code / design）**：安全审查加固 SFTP 名称/路径/本地文件名/句柄上限/队列与展开上限/临时文件清理；代码审查 14 项（`SSH_FXP_NAME` 协议无 EOF 字节并同步假服务器与单测、`handedOver`、失败/暂停上传保留文件、Windows 覆盖备份回滚、`insert_handle` 超限回滚远端句柄、`download_step` 写盘不持锁、`shutdown` 唤醒 pending、目录 `generation`、keepBoth 耗尽报错、目录展开暂停态、`sftpErrorText` 补全、清理死字段/死参数）并补 Rust/TS 单测；设计审查 P1–P3（冲突描述去重路径、apply-all 条件显示、移动 FAB、队列条状态词与 retry/remove、双栏标题标签、状态 chip/行 hover 与过渡、`role="alert"`、aria 标签、死键清理、状态栏计数、DESIGN 偏差与阴影值）；重拍截图核对时又发现并修复队列行动作集读取 `props.transfer` 快照导致完成行仍显示暂停图标（改用 `computed` 并在 `SftpUi.test.tsx` 断言完成下载/上传行无暂停、含 reveal/remove）。
- **验证**：`nsh check` 通过（scanline-native 2 warnings）、`nsh build` 通过（1.3 MB js / 3.9 MB bytecode / 38 assets）、全量 `nsh test` **409 项（408 通过 + 0 失败 + 1 跳过）**、Rust `cargo test` **43 通过 + 0 失败 + 1 忽略**；GTK `Capture.test.tsx --filter "current-sftp"` 1 项通过并逐张查看三张截图。
- **限制**：无拖拽传输（使用 Upload/Download 与双栏中缝按钮）；双击远端文件执行下载而非在线查看；移动端无 GTK 截图（Android 布局由 headless 用例覆盖，无 PNG）；RDP 会话仍为诚实占位（排期待定，不列入 v1.0 强制清单）；SFTP 会话 `dispose()` 为同步释放、依赖 Rust 关闭时清理未完成下载临时文件；远端条目名含 `:`/`\` 仍会被 `expect_names` 过滤（安全纵深）。

## 2027-01-01 — 🔌 特性 26 批 D 第九片（隧道管理 UI、会话类型接缝、SFTP/RDP 诚实占位、快速连接 Connect as…）

- **Vault/模型（`app/vault/model.ts`、`store.ts`）**：新增 `TunnelRuleKind`/`TunnelRuleEntry`（`hostId === ""` 为全局库，其余归主机；仅持久化配置，运行态端口/流量/事件不落盘）与 `vault.tunnelRules`；`parseVault` 严格校验规则条目（dynamic 允许 `targetPort: 0`；旧 vault 缺字段按空数组兼容）；`validateTunnelRuleDraft` 校验名称/主机/端口范围（remote 允许 bindPort 0、dynamic 无目标）与同 scope 同类型冲突（`bindHost` 大小写不敏感 + `bindPort` + 目标，dynamic 仅按监听地址），返回新 `VaultErrorCode`（`tunnelName`/`tunnelKind`/`bindHost`/`bindPort`/`targetHost`/`targetPort`）；`tunnelSshCommand` 生成等价 `ssh -N -L/-R/-D …` 命令；`VaultController` 新增 `saveTunnelRule`/`deleteTunnelRule`/`setTunnelRulePaused`（scope/存在性检查，失败保留旧数据），`deleteHost` 同步删除该主机的隧道规则并保留全局规则。
- **连接与转发会话（`app/terminal/hostConnect.ts`、`tunnel.ts`）**：`HostConnector` 新增 `startForward`/`stopForward`/`forwardStats`/`close`（`NativeHostConnector` 转发到 Rust `SshClient`），`parseForwardStart`（畸形 JSON 抛 `forward response is malformed`）与防御式 `parseForwardStats`（丢弃非法条目、负值归零）；新增 `TunnelSession`（`start` 记 `tunnel.tunnelConnected`、加载全局 + 本机规则、未暂停规则逐条启动、1s tick 刷新 elapsed 与统计；`pauseRule`/`resumeRule`/`deleteRule`/`saveRule`、`disconnect` 停所有转发并 `close()`、`dispose` best-effort 清理；错误经 `sanitizeInlineText`；`forwardIdFor` 映射到 `[A-Za-z0-9_-]` ≤64；`formatTraffic`/`formatDuration`）。
- **UI**：`app/terminal/TunnelPanel.tsx` 桌面横幅（连接状态 chip / `via <host>` / elapsed / 流量 / `+ New rule` / `Disconnect tunnel`）、规则表（Name/Type/Listen → Target/Status/Actions，行内错误与暂停/恢复、`⋯` 复制 ssh/删除规则）、`Recent events` 日志、断开提示条 + Close、空状态、新建规则浮层表单（名称/类型 Segmented/监听 host+port/目标 host+port/scope Segmented/校验错误/冲突提示）；移动为卡片栈 + 表单；`SessionPlaceholder` 为 SFTP/RDP 诚实占位（说明未接线/排期、Close 返回前一标签）；`app/terminal/workspace.ts` 新增 `SessionType`/`sessionTypeService`、`panelSessionType`/`tunnelForPanel`/`activeTunnel`、`hostServices`/`sessionTypeAvailable`、`newSession`（sftp/rdp 走占位）、`connectHostTunnel`（要求 ssh 协议 + tunnel 服务、不申请 shell transport、打开隧道标签并记 `lastConnectedAt`）、`sessionEntries` 带类型、Esc 关闭规则表单；`TerminalScreen.tsx` 标签条 `chevron` 类型菜单（终端/文件(SFTP)/隧道禁用+提示/远程桌面/Agent 分屏，按主机 services 过滤）并挂载隧道/占位面板、标题栏副标题取隧道标题；`HostsView.tsx`/`HostEditPage.tsx` 主机卡与编辑页 `Connect as…` 菜单（Connect terminal / Open tunnel、SFTP/RDP 诚实禁用、缺 tunnel 服务时禁用并提示）；`MobileAppBar.tsx` 隧道/占位标题、隧道 `+`/`⋯` 菜单（会话列表/断开/关闭）、占位关闭按钮、会话抽屉的类型项（同 services 过滤，隧道项禁用 + `session.typeTunnelHint`）；`ui/StatusBar.tsx` 新增隧道段（标题、规则摘要、SOCKS5 端口）；`ui/Icon.tsx` 与 `app/assets/icons/pause.svg`；`app/locales/app.yml` 新增 `tunnel.*`、`sftp.*`、`rdp.*`、`session.type*`、`hosts.connect*` 等 en/zh-CN 文案；`app/DESIGN.md` 追加隧道/类型菜单/占位/Connect as…/移动 AppBar motion inventory、偏差与完成清单记录。
- **测试**：`app/vault/model.test.ts` 3 项（规则 round-trip/畸形拒绝、`validateTunnelRuleDraft` 校验与冲突、`tunnelSshCommand`）；`app/vault/store.test.ts` 2 项（规则保存/更新/暂停/删除与 scope 检查、删主机清理 host 级规则保留全局）；`app/terminal/tunnel.test.ts` 4 项（格式化、`forwardIdFor`、解析器、`TunnelSession` 状态机）；`app/terminal/TunnelFixture.tsx` + `TunnelUi.test.tsx` 7 项（桌面 6：Connect as… 隧道连接与 calls/无 transport、横幅/规则表/事件/统计/状态条、表单校验与冲突/remote 空端口/dynamic、复制 ssh/删除/启动失败、断开与关闭、切标签存活、类型菜单与占位；Android 1：主机编辑页连接、移动 AppBar/卡片/表单/会话抽屉/占位/断开）；`HostConnectFixture.tsx`/`.visual/HostOverlayApp.tsx` 补齐新 `HostConnector` 方法与测试断言。
- **截图**：新增 `app/.visual/TunnelApp.tsx`（确定性 fake host connector）与 `Capture.test.tsx` 隧道用例，生成 `docs/screenshots/current-tunnel.png`、`current-tunnel-form.png` 并查看确认；`docs/screenshots/README.md` 更新为 GTK 32 张 + Web 1 张（共 33 张），注明移动端由 Android headless 测试覆盖（`--target linux` 无法切换 android）。
- **Reviewer 修复（code/security/design）**：规则冲突语义统一为 local/dynamic 合并为同一监听类（按规范化监听地址 + 端口整体冲突，`localhost`/`127.0.0.1`/空串归一为 `127.0.0.1`），remote 仅与 remote 比较监听 + 目标；`validateTunnelRuleDraft` 校验顺序 name → kind → bindHost → bindPort → target → conflict，表单保存前同步 `validateDraft`；通配监听（`0.0.0.0`/`::`/`*`）首次保存先警示，按钮变为 `Save on all interfaces`（danger）二次确认；删除规则改为内联确认条；暂停/恢复按钮 busy 防重入；`tunnel.ts` 新增 `starting` 态（DTO）、`starting` 期间 pause/delete/disconnect 的竞态收尾、持久化失败回滚与日志 `tunnel.rulePersistFailed`、`refreshStats` 缓存、标题/事件/错误净化；shell 等价命令改为 `shellQuote` 引用 + 安全字符集；vault `parseVault` 严格校验规则条目；`HostEditPage` 删除主机时 `closeTunnelsForHost`、Connect 菜单按已保存 host services 判定并补 SFTP/RDP 诚实禁用项；新规则表单提升到根级全窗口浮层（`zIndex: 22`，scrim 点击/Esc 关闭、字段 Enter 提交、错误与通配警示 live region、compact `size="lg"` 44pt + 卡片内滚动、SOCKS 未认证提示）；移动 AppBar 重构（终端/隧道/占位共用会话抽屉，占位 `⋯` 抽屉含关闭项，提示紧跟隧道项）；占位面板桌面关闭按钮在 compact 隐藏；状态条占位身份段（不伪造终端状态/尺寸）与桌面隧道 `pluginRight`；`segmented` 新增 `touch`；`pause.svg` 补 SF Symbols 注记；文案对齐（`Saved to/保存到`、`Close tunnel tab`、`session.typeTunnelHint` 指向主机库 `Open tunnel`）。
- **测试（补强）**：`tunnel.test.ts` 增至 8 项（starting 期间 pause/delete/disconnect 竞态、vault 写失败回滚/日志与删除失败恢复转发、标题/事件/错误净化与 stats 缓存、`validateDraft` 跨 scope/类冲突）；`TunnelUi.test.tsx` 7 项同步新冲突端口、通配二次确认、删除确认流、移动卡片流量展开、占位 `⋯` 抽屉关闭。
- **验证**：`nsh check` 通过、`nsh build` 通过（1.1 MB js / 3.4 MB bytecode / 36 assets）、全量 `nsh test` **386 项（385 通过 + 0 失败 + 1 跳过）**。
- **限制**：SFTP 文件传输与 RDP 会话仅诚实占位（未接线，RDP 排期待定不列 v1.0 强制）；会话类型菜单中「隧道」仅经主机库 Connect options → Open tunnel 打开；移动端无 GTK 截图。

## 2027-01-01 — 🔌 特性 26 批 D 第八片（真实 SSH 端口转发引擎 L/D/R）

- **Rust（`ext/scanline-native/src/ssh.rs`、`ssh_web.rs`）**：`SessionState` 句柄改为 `Arc<Handle>`（认证后经 `Arc::get_mut` 独占）；`ClientHandler` 接受服务器 `forwarded-tcpip` 通道（仅匹配的远程规则）并中继到本地目标；新增 `ForwardHandle`/`ForwardKind` 与 `SshClient::start_forward`/`stop_forward`/`forward_stats`：Local/Dynamic 用 `TcpListener` + `direct-tcpip` 通道中继、Dynamic 实现 RFC 1928 最小 SOCKS5、Remote 用 `tcpip_forward`/`cancel_tcpip_forward`（支持 0 端口由服务器分配）；按方向累计字节；`close()` 中止监听并断开；`ssh_web.rs` 同步 wasm stub（诚实不可用）；Rust 测试覆盖 L/D/R 中继、字节计数、启停与参数校验。
- **验证**：提交 `f8dc42b`。

## 2026-12-31 — 特性 26 批 D 第七片：主机密钥/凭据浮层截图纳入采集

- **采集 fixture**：新增 `app/.visual/HostOverlayApp.tsx`——种子 1 台 SSH 主机 + 确定性 `HostConnector`（伪 `SHA256:BBBB…` 指纹、空认证），经真实 `TerminalScreen` 连接流程触发 `hostCredentialRequest` 与 `hostKeyRequest`。
- **用例/截图**：`app/.visual/Capture.test.tsx` 新增 `refreshes docs/screenshots/current-host-credential.png and current-host-key.png`（点击 Connect → 凭据浮层 → 输入测试口令提交 → 主机密钥浮层）；GTK 采集通过，生成 2 张新图并打开查看（现 30 GTK + 1 Web 共 31 张）；`docs/screenshots/README.md` 更新计数、加入两行说明并移除「尚未纳入」。
- **文档**：`docs/gtd/next-actions.md` 批 D 条目标记浮层截图已完成；`docs/handoff/current.md` 同步。
- **未做**：批 D 剩余隧道/SFTP/RDP/快速连接仍待后续片。

## 2026-12-31 — 🔑 特性 26 批 D 第六片（PuTTY / MobaXterm / SecureCRT 检测）

- **Rust（`ext/scanline-native/src/vault.rs`）**：新增 `VaultStore.scan_other_sources()`（async + `blocking` 移出引擎线程；wasm32 返回三项 `supported:false` 数组）；`scan_other_sources_at` 在 HOME/APPDATA 下检测 PuTTY sessions（`~/.putty/sessions`、`%APPDATA%/PuTTY/sessions`）、MobaXterm（`MobaXterm.ini` 常见位置）、SecureCRT（`~/.securecrt/Sessions`、macOS Application Support、`%APPDATA%/VanDyke/SecureCRT/Config/Sessions`）；目录与文件经 `check_ssh_dir`/`open_ssh_file`（拒绝符号链接/异主/非普通文件、512 KiB 上限、严格 UTF-8），只读 `.ini`/`session.ini`，每源返回 `{ id, supported, available, config, error }` JSON；Rust 测试 `scans_other_terminal_session_sources` 覆盖三源解析与空目录不可用。
- **TS（`vault/sshImport.ts`）**：新增 `OtherSourceId`/`OtherSourceScan`/`OtherSourcesScan`/`parseOtherSources`（严格解析、缺失补 `supported:false`）与 `SshSource.scanOther`（`NATIVE_SSH_SOURCE` 调 `VaultStore.scanOtherSources`）；新增 `parsePuttySessions`（`[Session]` 块，仅 ssh/raw/空协议）、`parseMobaxtermBookmarks`（`[Bookmarks*]`，仅 `#109#0%host%port%user`，仅 proto 0）、`parseSecurecrtSessions`（仅 SSH2/SSH1/ssh），校验主机名/端口、冲突检测、来源标记 `source`；`buildImportPreview(..., other)` 合并其他来源主机与 `otherSources` 摘要（`hostCount`/`available`/`error`），无扫描结果时输出三项 `supported:false`。
- **UI（`terminal/HostImportPage.tsx`、`locales/app.yml`）**：`load()` 并行扫描 `~/.ssh` 与其他来源；来源卡按来源显示摘要（`1 host found` / `%{count} hosts found`、读取错误、不可用、不支持）与 `Detected` chip（仅 available 且有主机）；~/.ssh 摘要计数仅统计 SSH 来源；新增文案 `hosts.sourceOtherHosts`/`sourceOtherHostsOne`/`sourceReadError`（en + zh-CN）。
- **测试/截图/文档**：`HostsFixture.tsx`/`.visual/HostsApp.tsx` 注入 `scanOther` fake（三源各 1 台有效主机 + 被跳过的 RDP/TELNET）；`HostsUi.test.tsx` 导入预览用例断言来源摘要与 6 台主机最终导入；`vault/sshImport.test.ts` 新增 `parseOtherSources`、三解析器与合并预览 3 项单测；刷新 `current-host-import.png`（查看确认三源 Detected 与 6 new 预览）；`DESIGN.md` motion inventory、STATUS、GTD、handoff 同步。
- **验证**：`nsh check` 通过、`nsh build` 通过（1.0 MB js / 3.0 MB bytecode / 35 assets）、全量 `nsh test` **365 项（364 通过 + 0 失败 + 1 跳过）**；Rust 定向 `scans_other_terminal_session_sources` 通过；GTK `current-host-import` 截图用例通过（链接前遇 page cache 污染，以只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后恢复）。

## 2026-12-31 — 🔑 特性 26 批 D 第五片（主机编辑跳转密钥库，保留草稿）

- **Workspace（`terminal/workspace.ts`）**：新增 `HostEditDraft`（表单草稿）、`keyLibraryReturn` signal、`openKeyLibraryFromHostEdit(hostId, draft, "keys" | "agents")` 与 `returnToHostEdit()`；`openHostEdit(hostId, draft?)` 可从草稿恢复；`closePushViews`/`setHostsTab`/`openHostEdit` 清理返回状态，避免遗留横幅。
- **HostEditPage（`terminal/HostEditPage.tsx`）**：表单初值来自 `target.draft`；抽取 `currentDraft()` 供保存与跳转共用；密钥选择旁 `host-edit-jump-keys`（打开密钥库）与 agent 认证行 `host-edit-jump-agent-keys`（引用 agent 密钥）入口（每态最多一个跳转控件）。
- **HostsView / AgentKeysPage**：密钥库顶部显示 `hosts-return-host-banner` + `hosts-return-host` 返回恢复草稿；从主机表单进入 agent 密钥页时显示 `agent-keys-return-banner` + `agent-keys-return-host`，标题栏返回按钮也回到主机表单。
- **文案/测试/文档**：`locales/app.yml` 新增 `hosts.keyLibraryBanner`/`keyLibraryReturn`/`jumpKeyLibrary`/`agentAuthJumpDesc`/`agentAuthReturnNote`/`agentAuthReturn`（en + zh-CN）；`HostsUi.test.tsx` 新增「host edit jumps to the key library and returns with its draft intact」（草稿往返与 agent 跳转）；`DESIGN.md` motion inventory 增加 host edit 跳转行与本片说明；刷新 `current-host-edit.png`。
- **验证**：`nsh check` 通过、`nsh build` 通过（1.0 MB js / 3.0 MB bytecode / 35 assets）、全量 `nsh test` **361 项（360 通过 + 0 失败 + 1 跳过）**。

## 2026-12-31 — 🔑 特性 26 批 D 第四片（密钥库引用 agent 密钥）

- **Rust（`ext/scanline-native/src/ssh.rs`）**：新增 `SshClient::list_agent_keys()`（`background` 包 `do_list_agent_keys`，Unix `connect_env()` / Windows named pipe + Pageant，15s 超时，返回 `label`/`algorithm`/`fingerprint` JSON，`json_escape` 转义控制字符；仅公钥信息，私钥不出 agent）；`ssh_web.rs` 补同名 stub；`agent_auth_signs_with_loaded_identity` 增加 listing 断言（已加载身份 label + SHA-256 指纹、空 agent `[]`、不存在 socket 报错前缀）。
- **TS / Vault**：`vault/agentKeys.ts`（`LiveAgentKey`/`AgentKeyScan`/`AgentKeySource`、`parseAgentKeys` 严格校验、`NATIVE_AGENT_KEY_SOURCE`）；`vault/store.ts` 新增 `addAgentKey`（label 去控制字符 trim 截断 120、`isHostKeyFingerprint` 校验、按指纹去重、100 条上限）与 `removeAgentKey`；`workspace.ts` 增加 `agentKeySource` option、`agentKeysOpen` signal 与 `openAgentKeys`/`closeAgentKeys`、`closeHostsPush` 分支与各 open 互斥清理。
- **UI**：`terminal/AgentKeysPage.tsx`（push 页：说明卡、本机 agent 密钥列表含 label / 算法 · 短指纹、单条 Reference、Reference all、已登记区 Remove、Rescan、loading/empty/unavailable/timeout/action error 本地化）；`HostsView.tsx` 桌面/移动 `＋` 菜单 `hosts-menu-agent-key`/`hosts-mobile-menu-agent-key` 启用并打开 push 页，密钥库 agent 组卡改为可点击行（计数 + chevron，移除「桥接待接入」占位文案）；`MobileAppBar.tsx` 标题 `Agent keys` 与 `Keys` 返回；`TerminalScreen.tsx` Esc 守卫；`locales/app.yml` 新增 `hosts.agentKey`/`agentKeys*`/`agentKeyReference(d)`/`agentKeyRemove` 文案并删除 `hosts.agentKeySoon`/`hosts.agentSoon`。
- **测试**：`HostsUi.test.tsx` 新增「agent keys scan, reference, register all, remove and keep private keys out」与「agent keys page reports unavailable, empty and timeout states honestly」（`AgentKeysErrorFixture.tsx`），更新原菜单 disabled 断言；`vault/store.test.ts` 新增 agent key 注册/去重/校验/持久化/移除测试；`vault/agentKeys.test.ts` 覆盖解析器；`HostsFixture`/`HostsMobileFixture`/`.visual/HostsApp.tsx` 注入 fake `agentKeySource`；`vault.store` 暴露 `agentKeys`。
- **截图**：新增 `docs/screenshots/current-agent-keys.png`（`.visual/Capture.test.tsx` 新用例，确定性 fake agent，不含真实 agent 内容）；`docs/screenshots/README.md` 更新为 GTK 28 张 / 共 29 张。
- **验证**：`nsh check` 通过、`nsh build` 通过（1.0 MB js / 3.0 MB bytecode / 35 assets）、全量 `nsh test` **360 项（359 通过 + 0 失败 + 1 跳过）**；Rust 定向 `agent_auth` 通过；GTK `current-agent-keys` 截图用例通过。

## 2026-12-31 — 🔑 特性 26 批 D 第三片（真实 SSH agent 认证）

- **Rust（`ext/scanline-native/src/ssh.rs`）**：`SshClient::authenticate_agent(user)` 经 `russh` `AgentClient` 连接本地 ssh-agent（Unix `connect_env()` 读 `SSH_AUTH_SOCK`；Windows `connect_named_pipe(\\.\pipe\openssh-ssh-agent)`，失败回退 Pageant；其他平台返回不可用），`request_identities()` 后逐一尝试 `authenticate_publickey_with`（RSA 用服务器支持的 hash）与证书身份 `authenticate_certificate_with`；agent 私有密钥不出 agent，仅公钥 blob 与签名经 socket；错误分类为 `ssh agent: unavailable: …` / `ssh agent: no identities` / `ssh auth: agent key rejected`，空身份直接拒绝。`ssh_web.rs` 补同名 web stub（诚实返回不可用）。
- **TS（`terminal/hostConnect.ts`、`terminal/workspace.ts`）**：`HostConnector` 增加 `authenticateAgent(username)`；`NativeHostConnector` 转发 `SshClient.authenticateAgent`；`workspace.connectHost` 移除 `agent` 早退，走正常 host-key 审批/`decideHostKey` 后调用 `authenticateAgent`（不弹密码/口令），错误映射到新文案 `hosts.connectAgentNoKeys` / `hosts.connectAgentRejected` / 更新后的 `hosts.connectAgentUnavailable`（en + zh-CN）；其余失败仍 `hosts.connectFailed`。
- **测试**：Rust 新增 `agent_auth_signs_with_loaded_identity`（在临时目录启动独立 `ssh-agent -D -a <sock>` + `ssh-add` 测试密钥，绝不触碰用户 agent/密钥；覆盖成功签名、空 agent `no identities`、不存在 socket `unavailable`）；`HostConnectFixture` 增加 `authenticateAgent` 日志与 `h-agent-fail` 拒绝主机，补齐 `h-agent` 的 `known_hosts`；`HostConnectUi.test.tsx` 覆盖 agent 免提示登录成功（`connect → decide:true → authAgent:deploy → transport → startRemote`）与拒绝时本地化错误并 `close`。
- **安全审查与加固（security-reviewer 复核通过，无 High/Medium）**：agent 连接与认证整体 15s 超时（避免挂起 agent 永久卡住 `hostConnectPending`，Windows named pipe 无限重试也被超时截断）；单个 identity 签名失败不再中止后续 identity（记录最后错误，全部失败才回报）；未匹配的 agent 失败映射为本地化 `hosts.connectAgentFailed`，不再直出内部英文前缀；`hosts.connectAgentUnavailable` 改为平台中立文案（不再只提 `SSH_AUTH_SOCK`）；主机编辑 `hosts.authAgentNote` 去掉「桥接待接入」过期措辞；Rust 测试服务器可配置拒绝公钥，覆盖 `ssh auth: agent key rejected` 分支，临时目录 0700，缺 `ssh-agent`/`ssh-add` 时跳过；UI 测试覆盖 unavailable / no keys / generic failure 三个映射。
- **验证**：`nsh check` 通过（无 warning）；`nsh build` 通过（1.0 MB js / 2.9 MB bytecode / 35 assets）；全量 `nsh test` **356 项（355 通过 + 0 失败 + 1 跳过）**。
- **限制**：密钥库「引用 agent 密钥」列表/导入仍为占位（宿主/身份选 `agent` 认证已真实可用）；PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机编辑跳转密钥库仍待后续。

## 2026-12-31 — 📱 特性 26 批 D 次片（移动端密钥库 FAB 三源菜单）

- **移动端密钥库 FAB**：`terminal/HostsView.tsx` 的移动端 FAB 按 tab 分流——Hosts 仍直接打开新建主机 push 页；Keys 打开 `Menu`（`placement="top" align="end"`）：生成新密钥 / 导入密钥文件 / 新建身份 / agent key 禁用占位，镜像桌面 `＋` 密钥菜单（设计规格 §6.2：移动 FAB = 新建主机/导入密钥；`sessions-hosts-keys.html` 三源菜单），使单密钥文件导入在手机端可达。
- **测试 / 文档**：`terminal/HostsUi.test.tsx` 移动端用例覆盖 FAB 菜单（label `Add`、agent key 禁用）、生成密钥与导入密钥两条 push 路径及 Android 系统返回；`app/DESIGN.md` 更新 `Mobile hosts / keys` motion inventory。
- **验证**：`nsh check` 通过；`nsh build` 通过（1.0 MB js / 2.9 MB bytecode / 35 assets）；全量 `nsh test` **352 项（351 通过 + 0 失败 + 1 跳过）**。

## 2026-12-31 — 🔐 特性 26 主机库/密钥库 批 D 首片（删除主机清理 known_hosts + 单密钥文件导入）+ 共享依赖缓存清理

- **删除主机联动清理 known_hosts**：`vault/knownHosts.ts` 新增 `pruneUnusedKnownHosts(hosts, knownHosts)`（按 `normalizeHostAddress` 地址 + 端口保留仍被剩余主机引用的记录）；`vault/store.ts` `deleteHost` 过滤主机后同步裁剪 `knownHosts` 并单次提交；`knownHosts.test.ts` 新增 1 项、`store.test.ts` 新增 1 项（共享保留/独占清理/归一化）。
- **单密钥文件导入**：`nsh.json` 增加 `capabilities.picker`；`vault/sshImport.ts` `keyNameFromFile`（去路径、过滤非法字符、重名加 `-2`、空回退 `imported-key`）；`vault/sshKey.ts` `SshKeyImportError` + `classifySshKeyImportError`（`encrypted` / `unsupported` / `invalid`）；`vault/store.ts` `VaultKeyImportError`/`VaultKeyImportResult` 与 `importKey`（名称校验、128 KiB 上限、解析 OpenSSH 私钥、按指纹去重返回 `existing: true`、重名 `nameTaken`、`encryptSecret` 加密入库 `source: "imported"`、失败保留旧数据）；`terminal/ImportKeyPage.tsx`（`Picker.pickFiles({ multiple: false, maxSize: 128*1024 })`，处理取消/过大/读取失败/解析错误/选择器失败，预览算法 + 指纹 + 公钥与可编辑名称，私钥文本仅存内存局部变量、不渲染，保存成功后清空并跳转密钥详情）；`HostsView.tsx` 密钥 `＋` 菜单启用 `hosts-menu-import-key`（agent key 仍禁用）、`workspace.importKeyOpen` push 栈与互斥/弹栈、`MobileAppBar` 标题与返回、`TerminalScreen` Esc 门控；`locales/app.yml` 新增 `hosts.importKey`/`importKeyTitle`/`importKeyNote`/`importKeyDetails`/`importKeyFileLabel`/`importKeyChoose`/`importKeyChange`/`importKeyNoFile`/`importKeyTooLarge`/`importKeyReadFailed`/`importKeyPickerFailed`/`importKeyCta`/`importingKey`（en/zh-CN）；测试：`store.test.ts` 1 项（加密/去重/重名/空白名/不支持格式/坏 base64/加密信封/未知密钥类型）、`HostsUi.test.tsx` 1 项（选择/预览/导入/详情/取消/解析错误/Esc）、`knownHosts.test.ts` 1 项；`ImportKeyPage` 初版误用 `hosts.nameSection`（显示 "Name and passphrase"）已改专用 `hosts.importKeyDetails`（Key details / 密钥信息）。
- **截图**：`.visual/Capture.test.tsx` 新增 `refreshes docs/screenshots/current-import-key.png`（`app.onPick` 注入运行时生成的 ed25519 测试私钥），`--filter "import-key"` 通过（14.5s），新增第 27 张 GTK 图（27 GTK + 1 Web = 28 张）；`docs/screenshots/README.md` 同步。
- **环境 / 磁盘清理（用户授权）**：`~/.cargo/targets/shared-deps/debug/build` 存在每 crate 多份 hash 版本堆积（nsh-core 21 份、nsh-base 11 份等，共 17.96GB）；按每 crate 保留最近使用 2 份（覆盖 host/test/describe 变体）、删除其余 2166 个旧 hash 目录，释放 12.51GB（根分区由 60MB 可用 → 12GB 可用，79%）；未动共享 cgroup 限制。清理后 `nsh test` 退出曾出现 SIGSEGV（用例全过之后），经只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐 shared-deps/registry/src/scanline targets/app/.nsh 页缓存后恢复，仍是已记录的 page cache 污染现象。
- **验证**：`nsh check` 通过；`nsh build` 通过（1.0 MB js / 2.9 MB bytecode / 35 assets）；全量 `nsh test` **352 项（351 通过 + 0 失败 + 1 跳过 release 延迟基准）**（含 Rust 33 通过 + 1 跳过、TS 324 项 323 通过 + 1 跳过）；`Capture.test.tsx --filter "import-key"` 1 项通过并单张 Read 核对截图。
- **限制**：agent 认证桥接、PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机编辑跳转密钥库仍待后续；移动端尚无单密钥导入入口（移动 FAB 仍进密钥生成）；主机密钥/凭据浮层截图尚未纳入采集。`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`app/DESIGN.md` motion inventory 已同步。

## 2026-12-31 — 🖼️ GTK 截图环境恢复与特性 26 主机/密钥库截图补拍

- **根因（修正旧结论）**：GTK host 链接失败（`walkdir`/`quickjs-jit-stdlib` 重复符号、`regex-syntax` `invalid binding`）与 rustc ICE（`exported_generic_symbols` / `Encountered invalid discriminant while decoding Option`）此前被归因为共享缓存 rlib 损坏，实际验证为**瞬时 page cache 污染**：故障 rlib 的 buffered 读与 `O_DIRECT` 读 sha256 不一致，磁盘内容正常（`nm` 无重复强定义符号，ELF section 越界仅在缓存读时出现）；对单文件 `POSIX_FADV_DONTNEED` 后 buffered 与 direct 读一致且 ELF 校验通过。
- **恢复过程**：按用户确认删除过期 `app/target/describe`（833MB）与可重建 headless 测试二进制及 hardlink（释放 441MB）；随后对 `~/.cargo/targets/shared-deps`、`~/.cargo/targets/scanline-b2d7b5cc`、`~/.cargo/targets/scanline-native-b2d7b5cc`、`~/.cargo/registry/src`、`app/.nsh` 做只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐页缓存，并清项目 incremental 目录。**未修改共享缓存内容，未绕过任何权限拒绝**。
- **截图补拍**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless` 全量 **15 项通过（9m30s）**，重写 20 张原有 GTK 图；发现 `current-host-import.png` / `current-identity.png` 缺采集用例后，`.visual/HostsApp.tsx` 增加确定性 fake `SshSource`（fake `~/.ssh` config/known_hosts/私钥，不含真实数据），`.visual/Capture.test.tsx` 末尾新增 `refreshes docs/screenshots/current-host-import.png and current-identity.png` 用例，`--filter "host-import"` 通过（1 passed，14.9s），补齐 6 张新图：`current-hosts.png`、`current-host-edit.png`、`current-host-import.png`、`current-identity.png`、`current-keys.png`、`current-key-detail.png`；现共 **26 张 GTK + 1 张 Web（`current-web.png` 未变，2026-12-30）= 27 张**，单张 Read 核对了 `host-import` 与 `identity`。
- **验证**：`nsh check` 通过；`nsh build` 无 warning（1013.6 KB js / 2.9 MB bytecode / 35 assets）。`.visual/` 不在普通 `nsh test` 发现范围内；本段未重跑全量 `nsh test`（当前根分区约 612M 可用，避免重建 headless 二进制耗尽空间），此前批 C 全量结果仍为 348 项（347 通过 + 1 跳过）、Rust 33 通过 + 1 忽略。
- **文档**：`docs/screenshots/README.md`（26 GTK + 1 Web、6 张新图说明、刷新命令补 `xvfb-run -s` 屏幕参数、修正 page cache 根因与待补拍说明）、`docs/STATUS.md`（门禁/健康度/截图列表/当前焦点）、`docs/gtd/next-actions.md`（新增恢复条目、批 D 移除已完成截图项）、`docs/handoff/current.md`。
- **限制 / 风险**：根分区仅约 612M 可用；page cache 污染同日多次复发（疑似宿主内存/迁移相关），未找到根治手段，复发时按只读 `POSIX_FADV_DONTNEED` + 清项目 incremental 处置；主机密钥/凭据浮层截图未纳入采集。

## 2026-12-31 — 🔐 特性 26 主机库/密钥库 批 C（首连指纹审批 + known_hosts 校验 + 真实 SSH transport）

- **主机密钥信任（C1）**：`vault/knownHosts.ts`（`normalizeHostAddress` DNS 小写/IPv6 去括号、`checkKnownHost` 按地址+端口返回 `new/match/changed`、`isHostKeyFingerprint` 仅接受 OpenSSH `SHA256:` 指纹）；`vault/store.ts` `rememberHostKey`/`updateHostKey`（不覆盖、保留 `previousFingerprint`）；`workspace.verifyHostKey`（`matched/accepted/remembered/updated/rejected/refused`，所有决定写 `kind: "host-key"` 审计，`hasGlobalApproval` 纳入主机密钥与凭据浮层）；`HostKeyOverlay.tsx`（新密钥：接受一次/记住/拒绝；变更密钥：红警、显示旧指纹、仅显式更新/拒绝；Esc/Android back 拒绝且不存储）；`HostKeyFixture.tsx`/`HostKeyUi.test.tsx` 5 项、`vault/knownHosts.test.ts` 3 项。
- **Rust SSH 传输（C2）**：`ext/scanline-native/Cargo.toml` 引入 `russh 0.67.1`（ring/key-rsa/key-ecdsa/cipher-aes-ctr/cipher-aes-gcm/kex-dh/kex-ecdh/hash-sha1）与 `tokio`（rt/net/time/io-util/sync）；`stream.rs` 从 `pty.rs` 抽出共享 `Shared` 输出缓冲（4 MiB 背压、条件变量、EOF/exit/close 语义，PTY 与 SSH 共用）；`ssh.rs` `SshClient`（`connect` 返回服务端主机密钥 JSON、`decide_host_key` 在 KEX 后暂停/接受/拒绝、`authenticate_key/password`（RSA 哈希协商、拒绝区分密码/公钥）、`open_shell`（PTY+shell、通道拆分、输出经 tokio mpsc → 专用 std 线程保序进缓冲）、`next_output/wait_exit/write/resize/close`；输入无界队列上限 2 MiB 非阻塞、resize 1..65535、host/port/term 严格校验；`Drop` 关闭）；`ssh_web.rs` 为 wasm32 提供同 API 不可用桩；`lib.rs` 注册 `SshClient`；3 个 Rust 测试（进程内 russh server：指纹门控、密码/公钥认证与 shell 回显/退出码、校验拒绝）。
- **TS 连接流程与 UI（C2）**：`transport.ts` `TerminalTransport.startRemote?` + `SshTransport`（远程 shell 经已连接客户端启动，禁用本地 `spawn`）；`session.ts` 优先 `startRemote`；`vault/store.ts` `decryptPrivateKey`（口令错误返回 `passphrase`，不落盘）与 `markHostConnected`；`vault/model.ts` `VaultErrorCode` 增 `passphrase`；`terminal/hostConnect.ts` `HostConnector`/`NativeHostConnector`/`parseHostKey`/`canConnectNative`/`HostCredentialRequest`；`workspace.connectHost`（身份覆盖主机认证与用户名、密码或私钥口令最多 3 次重试、主机密钥被拒/拒绝即关闭、认证成功新开远程终端标签页并 `markHostConnected`、失败净化报错、取消/Esc/Android back 不连接、busy/agent/无用户名/非 SSH 诚实报错）；`HostCredentialOverlay.tsx`（密码/解锁口令浮层，值仅驻内存，提交/取消即清空，错误提示）；`HostsView` 启用 Connect、`hosts-connect-error` 错误条与 Dismiss、仅不可用时显示 `hosts-connect-note`；`TerminalScreen` 挂载 `HostCredentialOverlay`；`HostsFixture`/`HostsMobileFixture` 显式 `hostConnector: null` 验证不可用降级；`HostConnectFixture.tsx`/`HostConnectUi.test.tsx` 8 项（含主机编辑菜单 Connect：已知主机密码登录开远程标签并记录时间、Esc/Cancel/Android back 取消、新主机先记住指纹再认证、变更指纹拒绝并关闭、受保护私钥错误口令重试与成功、三次错误关闭并报错、agent/无用户名/RDP/认证失败诚实报错）；`locales/app.yml` en/zh-CN 新增 `hostCredential.*`、`terminal.remoteOnly`、`hosts.connect*`/`errorPassphrase`/`connectErrorDismiss` 并更新 `connectUnavailable`；`app/DESIGN.md` motion inventory 补主机密钥/凭据浮层与连接错误条。
- **验证**：`nsh check` 通过；`nsh build` 1013.4 KB js / 2.9 MB bytecode / 35 assets；`nsh test` **348 项（347 通过 + 0 失败 + 1 跳过）**；`cargo test` **33 通过 + 1 忽略**。环境：`nsh test` 增量编译时 rustc 报页缓存污染 ICE（`exported_generic_symbols`），清除 `~/.cargo/targets/scanline-*-b2d7b5cc/*/incremental` 并用只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享依赖页缓存后恢复；GTK 截图仍被共享缓存 rlib 损坏阻塞，待环境恢复后补拍。限制：agent 认证桥接、隧道/SFTP/RDP/快速连接、PuTTY/MobaXterm/SecureCRT 检测与单密钥文件导入、HostEditPage Connect 菜单留待后续。

## 2026-12-31 — 🔐 特性 26 主机库/密钥库 批 B（~/.ssh 导入预览 + 身份条目 + 测试环境修复）

- **范围**：落地特性 26 第二批——`~/.ssh`（config/known_hosts/私钥）扫描与导入预览 push 页、密钥库身份条目 UI 与主机身份绑定、单次原子导入；同时修复 `nsh test` 链接失败的测试环境阻塞并验证全量门禁。
- **原生 SSH 扫描**（`app/ext/scanline-native/src/vault.rs`）：`VaultStore.scan_ssh()` 与 `VaultStore.read_ssh_key(file_name)`（async + `blocking` 移出引擎线程；wasm32 返回 `supported:false`/`Ok(None)`）；`ssh_dir()` 基于 HOME/USERPROFILE `~/.ssh`，`check_ssh_dir()` 要求真实目录、非符号链接、同主；`open_ssh_file` 使用 `O_NOFOLLOW`、仅普通文件、同主、大小上限（config/known_hosts 256 KiB、私钥 64 KiB）、严格 UTF-8；`scan_ssh_in` 只读取 `config`/`known_hosts` 与 `-----BEGIN ` 开头的合法私钥文件名（跳过 `config`/`known_hosts*`、拒绝路径分隔/`..`/控制字符、排序返回 JSON）；新增 Rust 单测 `scans_ssh_directory_and_reads_private_key` 与 `#[cfg(unix)] refuses_symlinked_ssh_files`（`cargo test` 31 项：30 通过 + 1 跳过）。
- **导入解析与预览**（`app/vault/sshImport.ts`）：`SshScan`/`SshSource`/`NATIVE_SSH_SOURCE`；`parseSshConfig`（`Host` 多别名/含 `*?!` 跳过、`Match` 结束块、`HostName`/`User`/`Port`/`IdentityFile`、默认 port 22、引号与 `key=value`）；`ParsedKnownHost` 与 `parseKnownHosts`（跳过空/`#`/`@` 行与非法字段，仅 `ssh-*`/`ecdsa-*`，base64 + `fingerprintForBlob`，逗号多主机、跳过 `|`/通配、`[host]:port`、普通主机 port 22、去重）；`buildImportPreview`（解析私钥、加密/不支持/非法错误分类 `keyErrors`、按指纹识别 `alreadyPresent` 并复用已有密钥名、新密钥名冲突追加 `-2`；主机按名称或 address+port 标冲突；`otherSources` 标记 PuTTY/MobaXterm/SecureCRT 不支持；known_hosts 预览）；`pendingConflicts`/`selectedHostCount`/`selectedKeyCount`/`resolveImport`（有未决冲突或全空返回 `null`；keep-both 用 `uniqueCopyName`，merge-group 跳过；key 复用/加密输入、主机认证 key/password、known_hosts 映射）；`existingConflictHosts`；`sshImport.test.ts` 5 项。
- **私钥导入与模型/存储扩展**：`app/vault/sshKey.ts` 新增 `importSshPrivateKey(text)`（解析 OpenSSH 私钥 `openssh-key-v1`，加密 key → `encrypted private key not supported`，非法 base64/格式 → invalid，不支持类型 → `unsupported key type`，支持 ed25519/ECDSA P-256/ssh-rsa 映射 `rsa-4096`，返回公钥与 SHA-256 指纹）；`vault/model.ts` `IdentityAuth = "key" | "agent"`、`IdentityEntry.auth`、`parseVault` 校验 `knownHosts`/`agentKeys`/身份 `auth`、`validateHostDraft` 支持 `identityId`（派生认证/密钥并校验）、`keyReferences`/`keyReferenceCount` 计入身份、`identityReferences`/`filterIdentities`/`IdentityDraft`/`validateIdentityDraft`（名称、认证、密钥存在、用户名、可空端口 1..65535、agent 清空 keyId）；`vault/store.ts` `saveIdentity`/`deleteIdentity`（不存在 `notFound`、被主机引用 `referenced`）与 `applyImport`（按 fingerprint 去重密钥、复用映射 keyId/keyName、新密钥 `encryptSecret(..., vaultKey, "")` source `imported`、主机校验与重名 `nameTaken`、known_hosts 按 address+port 合并保留 `previousFingerprint`、单次 commit 返回 `{ok, addedHosts, addedKeys, knownHosts}`）。
- **UI**：`terminal/HostImportPage.tsx`（来源卡：`~/.ssh` 扫描状态与 host/key/known_hosts 摘要 + Detected/Unavailable chip，PuTTY/MobaXterm/SecureCRT 诚实「Not available in this build」；new/conflict chips；主机行 include 开关、地址/用户名、冲突 Keep both/Merge group Segmented、跳过态；密钥行指纹与 include 开关、已存在 chip、密钥错误 `fileName · 加密/不支持/非法`；known_hosts 数量；pending 警示与禁用 CTA、导入计数 CTA、Rescan、错误态、空来源态；桌面 push header，移动端由 app bar 承载）；`terminal/IdentityPage.tsx`（名称/用户名/端口、认证 key/agent Segmented、密钥 Select 与指纹、引用主机卡、被引用禁删 + 内联确认删除、保存/删除错误）；`HostEditPage.tsx` 身份 Select 自动填充认证/密钥/用户名/端口并在绑定身份时禁用认证分段与独立密钥选择；`HostsView.tsx` 密钥库第二段身份列表（新建身份、身份行名称/认证/用户名/端口/密钥指纹、空/无结果态）、＋菜单导入主机/新建身份、顶部导入按钮启用；`workspace.ts` `hostImportOpen`/`identityEdit` push 状态、互斥打开与关闭顺序；`MobileAppBar.tsx` 标题与返回标签；`TerminalScreen.tsx` Esc 门控；`HostsFixture.tsx`/`HostsMobileFixture.tsx` 假 `SshSource`（3 台 config 主机含 `Host *`、1 条 known_hosts、`id_import` 有效私钥与 `id_locked` 非法 base64）；`HostsUi.test.tsx` 新增导入流程（预览摘要/错误/冲突阻断/keep-both/跳过/CTA/原子导入后 vault 校验/菜单入口/Esc 返回）与身份流程（新建身份/主机绑定/引用保护/解绑/删除确认）及移动端入口；`locales/app.yml` en/zh-CN 导入与身份全部文案；`.visual/HostsApp.tsx` 种子身份补 `auth: "key"`。
- **测试环境修复（交付证据）**：`nsh test` cargo 链接先后在 `nsh-core`、`crypto-bigint`、`nsh-base` rlib 报 ELF/符号表错误，排查确认非代码问题而是页缓存内容污染（同一对象两次 `ar x` 哈希不同）；以只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐 `shared-deps`/registry/project target 页缓存后重读恢复，Rust 31 项与 TS 全量测试恢复运行；`nsh test` **327 项（326 通过 + 1 跳过）**，`nsh check` OK，`nsh build` OK（970.0 KB js / 2.8 MB bytecode / 35 assets）。GTK 截图仍被共享缓存中损坏的 `regex-syntax/984442aa12b071c6` rlib（`cgu.09` 符号 `Bound::min_value` binding/value 位翻转，`rust-lld: invalid binding: 5`）阻塞；尝试在 `/tmp` 生成修复副本并以 `cc` 包装器替换链接参数时被自动模式权限分类器拒绝，未绕过，截图待环境恢复/共享缓存重建后补拍。
- **限制**：PuTTY/MobaXterm/SecureCRT 检测、单密钥文件导入、agent key 行为未做（诚实禁用/标注）；真实 SSH transport、首连指纹审批、`known_hosts` 连接校验与旧指纹审计、隧道/SFTP/RDP/快速连接留待批 C；`known_hosts` 仅导入存储尚未参与连接校验；GTK 截图未刷新。
- **文档同步**：`docs/gtd/next-actions.md`、`docs/STATUS.md`、`app/DESIGN.md`（motion inventory + 批 B 说明/限制）、`docs/screenshots/README.md`、`docs/handoff/current.md`。

## 2026-12-31 — 🔐 特性 26 主机库/密钥库 批 A

- **范围**：落地 v1.0 特性 26 的第一批——本地加密主机/密钥库的数据模型、加密与原生持久化，以及主机库/密钥库管理 UI（`Hosts` / `Keys` 分段、搜索、分组主机卡、密钥行、＋菜单、主机编辑 push、密钥生成 push、密钥详情 push）。真实 SSH transport、首连指纹审批/`known_hosts`、导入 `~/.ssh`/PuTTY、身份 UI、隧道/SFTP/RDP/快速连接留待批 B/C。
- **数据模型**（`app/vault/model.ts`）：`HostEntry`（id/name/group/protocol/address/port/username/auth/keyId/identityId/services/lastConnectedAt/时间戳）、`KeyEntry`（algorithm/publicKey/fingerprint/encryptedPrivateKey/passphraseProtected/source）、`IdentityEntry`、`KnownHostEntry`、`AgentKeyEntry`；`emptyVault`/`parseVault`（把 vault JSON 当不可信输入严格校验字段/枚举/长度/重复 id，允许省略可选段）/`serializeVault`；`validateHostDraft`（名称、分组、地址 IPv4/IPv6/主机名格式、端口 1..65535、用户名、服务集合、密钥引用存在性）与 `validateKeyName`；`groupHosts`（分组排序 + 主机排序）、`filterKeys`、`keyReferences`/`keyReferenceCount`、`defaultKeyName`/`uniqueCopyName`、`relativeDay`/`formatDate`、`algorithmLabel`。
- **密钥与加密**（`app/vault/sshKey.ts`）：WebCrypto 生成 ed25519、ECDSA P-256；RSA-4096 优先调用原生 `VaultStore.generateRsa4096()`（规避 NSH 内嵌 JS 单次调用 2s 预算），Web/回退走 WebCrypto；OpenSSH 公钥 blob 与私钥格式编码、`SHA256:` 指纹与 `shortFingerprint`；AES-256-GCM 两层加密：`v2.vault.<iv>.<ct>`（机器 vault 密钥）与 `v2.passphrase.<salt>.<iv>.<ct>`（PBKDF2-SHA256 210,000 次派生 + 外层 AES-GCM，AAD `scanline-vault-secret-v1`）；`randomVaultKey`/`encodeVaultKey`/`decodeVaultKey`、`encryptSecret`/`decryptSecret`；私钥明文不落盘、不回显。
- **Vault 控制器**（`app/vault/store.ts`）：`VaultController` 响应式 `data`/`ready`/`loadError`/`storageFailed`，读写经队列串行化；首次启动生成并写入 `vault.key`；`saveHost`/`deleteHost`/`duplicateHost`/`generateKey`/`renameKey`/`deleteKey`（被主机或身份引用时返回 `referenced` 并展示引用列表；密钥名重复 `nameTaken`）；整文件原子提交，写失败保留旧数据并置 `storageFailed`；`NATIVE_VAULT_PERSISTENCE`（Rust `VaultStore`）与 `STORAGE_VAULT_PERSISTENCE`（Web NSH Storage，前缀 `scanline.vault.`，单文件 4 MiB 上限，UI 明示 web preview storage）。
- **原生存储**（`app/ext/scanline-native/src/vault.rs`、`lib.rs`、`Cargo.toml`/`Cargo.lock`）：`VaultStore.read/write/generate_rsa4096`（`write` 异步 + `blocking` 移出引擎线程；`<dataDir>/vault/` 0700、文件 0600；名称白名单；拒绝符号链接/异主/非普通文件；`O_EXCL` 临时文件 + fsync + 原子 rename；RSA-4096 生成返回 `[publicKey, privateKey, fingerprint]`，使用 `rsa`/`sha2`/`base64`/`getrandom`）；4 个 Rust 单测（私有写入读回、拒绝未知名称/缺失目录、拒绝符号链接目录/文件、OpenSSH RSA-4096 输出）。
- **UI**：`app/terminal/HostsView.tsx` 重写为主机|密钥库（`hosts-tab-hosts`/`hosts-tab-keys`、搜索、`hosts-summary`、`hosts-vault-chip`、分组卡 + 主机行服务 chips/最近连接时间禁用状态的 Connect、密钥行算法/指纹/引用计数/日期、＋菜单新建主机/导入主机（禁用）/生成密钥/导入密钥（禁用）/agent key（禁用）、加载/加载错误/存储失败/空库/无结果态、`hosts-connect-note`、移动 FAB 按 Tab 切换标签）；`HostEditPage.tsx`（连接、认证、会话类型三段；协议切换联动默认端口；认证 Segmented password/key/agent + 密钥 Select；服务 Switch；保存校验错误内联；⋯菜单 Connect（禁用）/Duplicate/Delete + 内联删除确认）；`KeygenPage.tsx`（ed25519/rsa-4096/ecdsa-p256 算法选择、可选 passphrase 第二层开关与输入、名称、生成中/错误/结果卡（指纹 + 公钥 + 复制 + Done））；`KeyDetailPage.tsx`（完整指纹、可复制公钥、加密方式（本机/口令/Web）、引用主机与身份卡、内联重命名、引用中禁用删除 + 确认删除）；`HostsShared.tsx`（本地化错误映射、push 头、卡片、chips、服务图标/标题/描述）；`workspace.ts` 新增 `vault`、`hostEdit`/`keygenOpen`/`keyDetail`、`open/closeHostEdit`/`open/closeKeygen`/`open/closeKeyDetail` 与统一弹栈、视图切换/Esc 门控；`MobileAppBar.tsx`/`TerminalScreen.tsx` 接入 push 标题、返回、Android 系统返回；`ui/Icon.tsx` 新增 `import`/`tunnel`/`monitor` 图标与 3 个 SVG；`ui/TextField.tsx` 扩展；`locales/app.yml` en/zh-CN 全量文案；`.visual/HostsApp.tsx` 种子数据 fixture 与 `.visual/Capture.test.tsx` hosts 采集用例（待 GTK 环境恢复后生成 4 张截图）。
- **测试**：`app/vault/model.test.ts` 5 项、`app/vault/sshKey.test.ts` 3 项（含 RSA-4096 原生/WebCrypto 与 passphrase 加解密）、`app/vault/store.test.ts` 4 项；`app/terminal/HostsUi.test.tsx` 3 项（桌面主机增删改复制/校验/搜索、密钥生成/复制/重命名/引用保护/删除、移动 FAB + app-bar back + Android `app.back()`）；fixture `HostsFixture.tsx`/`HostsMobileFixture.tsx`。
- **验证**：`nsh check` 通过；`nsh build` 904.4 KB js / 2.5 MB bytecode / 35 assets；`nsh test` **314 项（313 通过 + 1 跳过 release 延迟基准）**。GTK 截图未能刷新：`xvfb-run ... nsh test .visual/Capture.test.tsx --target linux --headless` 在链接 `nsh-app-scanline-native-linux-host` 时因共享依赖缓存 `~/.cargo/targets/shared-deps/quickjs-jit-stdlib/ffee39b7a9bfb0e3` rlib 的 `cgu.06`/`cgu.11` 重复定义 `hybrid_array::Array<...>::as_slice`（`rust-lld: duplicate symbol`）失败；还原 HEAD 的 `ext/scanline-native` 后同样失败，确认与本批代码无关；未绕过权限修改共享缓存，已在 `docs/screenshots/README.md` 与 `docs/STATUS.md` 如实登记待补拍。
- **审查**：security-reviewer 与 design-reviewer 子代理均因 API `unexpected EOF` 中止（同此前批次的服务端错误），已人工复核并修正：`keyReferenceCount` 改为统计主机 + 身份引用（与删除保护一致，密钥行 chip 文案改「%{count} references / 引用 %{count} 处」并更新测试）；`parseVault` 对 identities/knownHosts/agentKeys 逐字段类型校验（不可信 vault 文件不再可能把非字符串字段送入渲染/搜索）；修正 `EncryptedSecret` 注释为 `v2.*`；确认私钥仅以 `v2.vault.*`/`v2.passphrase.*` 加密 blob 存储、UI 不展示私钥、测试夹具不含真实私钥、新 UI 无 raw hex/rgba、原生写入 0700/0600 原子写并拒绝符号链接/异主。
- **文档**：`app/DESIGN.md`（motion inventory 主机/密钥行 + 偏差/限制收口）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md`。

## 2026-12-31 — ⚙️ 设置页其余分组与字段页内编辑

- **范围**：完成设置页原型其余分组（插件/快捷键/同步/安全/关于）与全部字段的页内编辑 UI，写回 `scanline.toml` 并即时生效。
- **设置视图**（`app/terminal/SettingsView.tsx`）：9 组（外观/终端/AI/插件/快捷键/同步/安全/关于/配置），桌面双栏（`settings-nav-*`）与移动 9 行列表 + push 详情共享 `SettingsGroupDetail`；按组拆出 `AppearanceGroup`/`TerminalGroup`/`AiGroup`/`PluginGroup`/`ShortcutsGroup`/`SyncGroup`/`SecurityGroup`/`AboutGroup`，draft 以 `signal(初始值)` 初始化（组件挂载时读 `config()`，不在 `effect` 中写 signal，消除 NSH 0.12 警告）；保存走 `workspace.saveConfig(patch)` → `saveConfigPatch`，内联 `Saving…`/`Saved`/错误提示。
  - 外观：主题族三行试穿（Phosphor/Amber/Ice 预览 + 选中 chip）、配色 Segmented、扫描线 Switch；主题导入诚实禁用。
  - 终端：字体族 TextField + Apply、字号/行高/回滚 Select、键位集（移动入口/桌面摘要）、光标样式 Segmented（`cursorStyleOverrides` 映射 NSH 光标盒）、复制即选/右键粘贴 Switch、Shell Select、会话说明只读行。
  - AI：provider/endpoint/model/key-env/ghost/explain/timeout 草稿 + Save 按钮，`validateAiConfig` 校验错误内联显示，保存后 live 摘要与 guide 消隐。
  - 插件：内核 snapshot 只读 owner 行（commands/UI/diagnostics 计数）；空态。
  - 快捷键：`SHORTCUT_DEFS` 录制器（`ShortcutInput`）、非法/系统保留/冲突拦截与提示、清除恢复默认；会话快捷键只读 Kbd 行。
  - 同步/安全：按原型展示服务未配置/始终开启/设备 1 台/冲突策略与锁屏/自动锁/隐藏块/通知脱敏等结构，全部诚实禁用。
  - 关于：品牌块 + `appInfo` 版本/build 标签、`checkForUpdate` 检查更新、`openUrl` 打开仓库、`openPath` 打开配置目录、license/credits/导出说明。
  - 配置：`scanline.toml` 路径只读行。
- **配置与工具**：`app/settings/config.ts` 补 `cursorStyle` null 删除；`app/settings/shortcuts.ts` 修正 `findResolvedConflict` 扫描全部解析后的绑定（能发现 override 与默认值冲突）；`app/ui/Segmented.tsx` `checkedStyle` 改用 `token("elevated-2")`；`app/locales/app.yml` 增补全部新文案（en + zh-CN）；`app/nsh.json` capability 增加 `openUrl: { schemes: ["https"] }`。
- **测试**：新增 `settings/ConfigEdit.test.tsx`（5 项：配置解析/非法设置与冲突/快捷键跨平台校验/Shell 校验/TOML 原位更新保留注释 CRLF BOM/`[ai]`+`[keys]` 表替换）、`settings/RuntimeEdit.test.tsx`（3 项：写回校验应用、拒绝未知路径/无效文件/坏 patch/写错误脱敏、并发串行无丢更新）、`terminal/SettingsEdit.test.tsx`（5 项：桌面外观+终端编辑、AI 校验与保存、快捷键录制/冲突/保留键/清除、插件/同步/安全/关于、移动端 9 行与 push 编辑），fixture `SettingsEditFixture.tsx`/`SettingsEditMobileFixture.tsx`/`settingsFixture.ts`。
- **验证**：`nsh check` 通过；`nsh build` 790.9 KB js / 2.1 MB bytecode / 32 assets；`nsh test` **295 项（294 通过 + 1 跳过）**。
- **文档**：`app/DESIGN.md`（motion inventory + follow-ups）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — ⬆️ NSH 0.12.0 升级与官方 skill 同步

- **范围**：将开发工具链从 NSH 0.11.1 升级到官方最新版 0.12.0（`nsh 0.12.0 (7b4d3a7)`，安装于 `~/.nsh`，`~/.local/bin/nsh` 软链），并按用户要求同步项目内官方 `nsh` skill 到 v0.12.0 标签；修复升级引入的 20 项 headless 测试失败。
- **NSH 0.12.0 升级**：安装包 sha256 校验后替换 `~/.nsh`（旧版备份 `~/.nsh.old`）；读取 0.12 release notes 的 breaking changes（`selectionMenu`→`contextMenu`、RichEditor `kind: "widget"`→`"view"`、`JsObject` 泛型、`lineHeight` 语义、测试 selectors 跟随 transform 等），确认应用代码无受影响 API；`ext/scanline-native/Cargo.toml` 与 `Cargo.lock` 的 `nsh-core` 由 `0.11.1` 升至 `0.12.0`（`nsh update` 确认锁文件最新）。
- **官方 skill 同步**：从 `longbridge/nsh` v0.12.0 标签拉取 `skills/nsh/`，覆盖 `.claude/skills/nsh/`；实际变化在 `references/mixed.md`（`JsObject` 泛型、热更新 120→300ms、module stand-in 错误保留 `code`）、`references/rust-ui.md`（input `spell_check` setter）、`references/tooling.md`（dev server token/`--without-token`、热更新 300ms、package 符号链接输出拒绝、updater `channels`/`replaces`），其余文件一致。
- **测试适配（0.12 每测试 app 独立非空 `process.dataDir`）**：0.12 下 `ShellIntegration.writeBashRc` 在 headless 成功写入 bash 集成 rc，bash 自身对键入的 `printf '\033]133;...'` 外层命令也产生 OSC 133 块，导致 20 项以合成块标记驱动的 UI 测试块计数/首块断言错位。新增 `app/terminal/testSupport.ts` `open()` 包装：以 `modules: { "scanline-native": { "ShellIntegration.writeBashRc": () => null } }` 让这些 UI 测试保持「无 rc」的 shell 行为（真实 bash 集成仍由 `terminal/Blocks.test.tsx` 与视觉截图覆盖），10 个测试文件改用该包装；`MobileLayout.test.tsx` 键位集保存错误改由新增 `KeybarSaveErrorFixture.tsx`（注入 `keybarSave` 返回 `config path unavailable`）驱动，拖拽前先 `scroll` 使末尾行可见（0.12 selectors 对 Scroll 裁剪）；`HistoryUi`/`TrustUi`/`RailUi`/`PluginExec`/`PluginSlotUi`/`AiUi`/`PaletteUi`/`AgentBlocks`/`BlocksUi` 恢复通过。
- **本机 rustc/ar 环境修复（门禁前提）**：本机 rustc 1.101.0 的 `libcore`/`liballoc` rmeta 与 `librustc_driver` 损坏（与官方 tarball sha256 不符）导致 SIGSEGV、`/usr/bin/ar` 归档操作 ld.so 断言崩溃；从官方 rustc/rust-std tarball 在 `/home/deploy/.rust-toolchains/rust-1.101.0-repaired/` 旁路组装干净工具链（`rustc-bin/` 含 `rustc`/`rustdoc` 软链与 `ar` 副本），门禁命令需 `export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc` 且 `PATH` 前置 `.../rustc-bin`。
- **验证**：`nsh check` 通过；`nsh build` 输出 690.9 KB js / 1.9 MB bytecode / 25 assets；`nsh test` **281 项（280 通过 + 1 跳过 release 延迟基准）**。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — ⚙️ 活动栏后续：设置视图桌面双栏分组导航

- **范围**：按设计规格 §3.1 与 `settings.html` 把桌面设置视图从单列滚动摘要改为双栏（左分组导航 200px | 右组内容），并把组内容抽成移动 push 详情与桌面共用的单一组件；字段仍为只读实时摘要（键位集写回沿用既有编辑器）。
- **`app/terminal/SettingsView.tsx`**：新增 `DESKTOP_GROUPS`（外观/终端/AI/配置，图标 `sliders`/`terminal`/`sparkles`/`doc`，testID `settings-nav-*`）与本地 `selected` 信号（默认 `appearance`）；桌面布局 `settings-desktop`（`flex-row`）左列 `settings-nav-col`（`w-[200px]`、`bg-elevated`、`border-r border-sep`，页头 `settings-title` + `settings-note`，`Scroll` 列表行 `min-h-[36px]`、`selected` 可访问状态、选中 `bg-tint`/`text-primary`/semibold）；右列 `settings-body` 显示 `settings-group-title` 与当前组 `SettingGroup`。新增 `SettingsGroupDetail` 组件承载四组内容（外观：主题/扫描线；终端：字体/字号/行高/回滚 + 移动「键位集」入口或桌面只读键位集摘要；AI：provider/endpoint/model/ghost/解释/超时；配置：配置文件路径），移动端 `settings-mobile-detail` 复用同一组件。
- **测试**：`app/terminal/RailUi.test.tsx` 更新首项为双栏断言（导航列宽 200 且 x=48、默认外观、点击终端/AI/配置切换内容与标题、`selected` 状态不变式）与 zh-CN 导航标签；`MobileLayout.test.tsx` 19 项保持通过（共享组件未改变移动行为）。全量 `nsh check` 通过、`nsh build` 输出 690.9 KB js / 1.9 MB bytecode / 25 assets、`nsh test` **281 项（280 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：原型其余分组（插件/快捷键/同步/安全/关于）与其余字段页内编辑 UI 仍待后续；桌面端仅 4 组；GTK 截图仍因本机 rustc SIGSEGV 未刷新（仅 headless 布局/行为验证）。
- **文档**：`app/README.md`、`app/DESIGN.md`（偏差与 Motion inventory）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🛡️ M4 特性 29 后续：扩展执行命名空间接入审批与信任审计

- **范围**：为插件宿主补上敏感执行请求通道——扩展请求在活会话中执行单行命令或重跑捕获块时，必须先过宿主授权策略，再进入现有信任闸（白名单 → 审批覆盖层 → 审计），归属 `source: "plugin"`、`actor: "plugin:<owner>"`；不直接写 PTY 字节、不新增第二条审批路径、不改热路径。
- **`app/kernel/namespaces.ts`**：导出 `HostExecOutcome = "allowed" | "pending" | "refused"`、`HostExecRequest`、`HostBlockRerunRequest`；`HostNamespaceProvider` 增加可选 `requestExec?` / `requestBlockRerun?`；`NamespaceHost` 新增 `terminalsExec(owner, sessionId, command, task?)`（`terminals.exec`，资源 `session:<id>`，上下文 `{session}`；命令 trim 后 1..1024 字符、拒绝控制/不可见/多行字符 `ERR_KERNEL_INVALID`，task 单行截断 160）与 `blocksRerun(owner, sessionId, blockId)`（`blocks.exec`，上下文 `{session, block: String(blockId)}`；blockId 须非负安全整数），provider 异常回落 `refused`。
- **`app/kernel/hostApi.ts`**：冻结 `ExtensionApi.terminals.exec(owner, sessionId, command, task?)` 与 `ExtensionApi.blocks.rerun(owner, sessionId, blockId)`，先校验 owner 已加载再转调 `NamespaceHost`。
- **`app/terminal/workspace.ts`**：provider 接线 `requestExec`/`requestBlockRerun` → `hostRequestExec`/`hostRequestBlockRerun`：通过 `panelForSession` 找到会话面板后调用 `requestApproval`（`source: "plugin"`、`actor: plugin:<owner>` 截断 160、exec 带 task；块重跑取 `session.blockById` 的命令）；`rule-hit` 审计事件补记 `source`，使白名单直跑同样可归属来源。
- **测试**：`app/kernel/Namespaces.test.tsx` 新增执行命名空间测试（默认拒绝与审计、资源精确策略、非法 sessionId/命令/blockId、provider 结果映射与异常回落）；新增 `app/terminal/PluginExecFixture.tsx` 与 `app/terminal/PluginExec.test.tsx` 2 项（真实工作区：无规则时审批覆盖层显示 `plugin:demo` 与 task、拒绝写 deny 审计、允许一次写 approval 审计、加白名单后直跑并写 `rule-hit` 且不弹审批；块重跑捕获命令、无规则弹审批、白名单直跑）。全量 `nsh check` 通过、`nsh build` 输出 690.4 KB js / 1.9 MB bytecode / 25 assets、`nsh test` **281 项（280 通过 + 1 跳过 release 延迟基准）**。
- **审查**：security-reviewer 再次因 API `unexpected EOF` 中止，已人工复核（授权先于宿主操作、命令/块 id 校验、审批冲突回落 `refused`、审计归属与截断、provider 异常回落）。
- **已知限制**：其他敏感写操作（规则写入、配置写入等）尚未接入对应审批 kind；扩展可自行注册白名单策略的能力仍由宿主持有（`AuthorizationKernel` 不暴露给 `ExtensionApi`）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 📱 平台铺开收尾：Android §7.6 触控手势与物理键盘键位栏自动隐藏

- **范围**：补齐设计规格 §7.6 触控手势表（双击 Tab 弹栈、边缘左滑返回、双指捏合字号档位、长按历史块选择模式）与物理键盘接入自动隐藏键位栏，并接入 Android 系统返回键逐层返回；不改热路径，不引入新依赖。
- **`app/terminal/workspace.ts`**：新增 `TERMINAL_FONT_STEP_MIN = -4` / `TERMINAL_FONT_STEP_MAX = 8` 与 `terminalFontStep` 信号；`handleTabPress(view, clickCount)`（已激活 Tab 双击 `clickCount >= 2` 弹一层 push；`clickCount === 0` 按普通切换）、`popPushView()`（键位集编辑器→块详情→信任规则→设置分组）、`handleBack()`（全局审批→粘贴确认→命令面板→搜索→块抽屉→agent 活动板→push 栈，未处理返回 false 交 Android 退出）、`stepTerminalFont(delta)`（整数步进夹紧）、`pinchTerminal(scale)`（≥1.15 放大一步 / ≤0.85 缩小一步）。
- **`app/terminal/ActivityRail.tsx`**：移动 `TabBarItemButton` 由 `BaseButton` 改为 `View role="button" focusable` 以读取 `PressEvent.clickCount` 并调用 `workspace.handleTabPress`；桌面 `RailItemButton` 不变。
- **`app/terminal/TerminalScreen.tsx`**：`fontSize` 叠加 `terminalFontStep()` 并夹在 6..72；注册 `BackHandler.on("press", () => workspace.handleBack())`；`keybarAutoHidden = computed(() => mobile && inputModality() === "keyboard" && keyboardFrame().height === 0)`，键位栏据此隐藏、触摸后恢复；根 View（`testID="terminal-shell"`）挂 responder 手势：双指用 `touchDistance` 算比值调 `pinchTerminal`，单指于左边缘 24px 内起手右滑 ≥64px 且 |dy| ≤ max(48, dx×0.75) 调 `handleBack()`（未处理不消费）。
- **`app/terminal/HistoryView.tsx`**：移动端长按历史卡进入选择模式；选择条（`history-selection-bar`）显示计数与「复制命令」「取消」，点按卡片切换勾选，复制用 `sanitizeMultilineText` 净化命令后 `\n` 拼接复制并退出；选择模式中 Android 返回键先退出选择；卡片选中描边 `border-primary` 与复选框（`history-select-*`），`accessibilityState.selected`。
- **`app/terminal/GestureFixture.tsx`（新）**：手势测试夹具，包装 `TerminalScreen` 并以 `pointerEvents: none` 浮层暴露 `fixture-font-step`。
- **`app/locales/app.yml`**：en/zh-CN 新增 `history.selectedCount`（%{count}）、`history.copySelected`、`history.cancelSelection`。
- **测试**：`app/terminal/MobileLayout.test.tsx` 改为在 PTY 键位字节测试前设 `setKeyboardHeight(300)` 模拟软键盘；设置组单测改为双击 active Tab 弹栈；新增 5 项（`workspace` 级双击 Tab/返回/捏合边界单测；Android 物理键盘模态隐藏键位栏、触摸恢复、软键盘可见时保持；左边缘滑返（非边缘不触发）；双指捏合字号档位增减；长按历史块进入选择模式、勾选、复制与退出），共 19 项。全量 `nsh check` 通过、`nsh build` 输出 685.9 KB js / 1.9 MB bytecode / 25 assets、`nsh test` **278 项（277 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：上滑输入行展开全屏草稿未做（当前应用没有 NL 输入行 UI，仅 `inputLine.ts` 跟踪器）；物理键盘隐藏基于最近输入模态 + `keyboardFrame().height === 0` 的启发式，不是硬件键盘在线检测（NSH 无该 API），触摸后键位栏恢复显示；选择模式与手势仅 headless 行为验证，GTK 截图仍因本机 rustc 1.101.0 SIGSEGV 未刷新。
- **文档**：`app/README.md`、`app/DESIGN.md`（移动偏差与 Motion inventory 新增 5 行）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 📱 平台铺开收尾：Android §7.6 键位集编辑器（预设/预览/排序/写回联动）

- **范围**：落地设计规格 §7.6 与 `keybar-editor-mobile.html` 的键位集编辑器 push 页，并把读取/编辑/保存串成闭环；不改热路径，不引入其他配置字段写回。
- **`app/settings/config.ts`**：`KeybarKeyId` / `KEYBAR_KEY_IDS` 扩展为 19 键（新增 `h`/`j`/`k`/`l`/`colon`/`slash`/`home`/`end`/`pgup`/`pgdn`）；拆出 `DEFAULT_KEYBAR_KEYS`（原默认 9 键）与 `VI_KEYBAR_KEYS`（10 键），新增 `KeybarPreset = "default" | "vi" | "custom"` 与顺序严格比较的 `keybarPresetFor(keys)`；默认配置仍为 9 键，解析/写回白名单随 19 键扩展。
- **`app/terminal/MobileKeyBar.tsx`**：`EXTRA_TOUCH_KEYS` 补齐 10 键字节与 Ctrl 映射（h/j/k/l、colon、slash `0x1f`、home/end/pgup/pgdn xterm 序列与 modifier 5）；`TOUCH_KEY_DEFS` 19 键；键帽改为 `View role="button"` 以支持 `onLongPress`，键位栏/键帽长按打开编辑器；默认仍渲染 `TOUCH_KEYS` 9 键，空选择回退默认九键。
- **`app/terminal/KeybarEditor.tsx`（新）**：push 覆盖层（`keybar-editor`）；预设三档（default/vi/custom，custom 保留当前顺序）、实时预览横滚（`keybar-preview-*`）、键位行（描述、删除 ≥1 键、拖拽 `dragValue`/`canDrop`/`onDrop` 重排）、虚线添加入口与符号面板（≤12 槽，满槽禁用并显示上限文案）、固定底部保存区（saving/saved/error 状态；失败经 `sanitizeInlineText` 截断 200 字符）；保存调用 `workspace.saveKeybar`，卸载后忽略异步结果。
- **`app/terminal/workspace.ts`**：`TerminalWorkspaceOptions.keybarSave` 注入接缝（默认 `saveKeybarConfig`）；新增 `keybarEditorOpen` / `keybarEditorOrigin` 信号、`openKeybarEditor(origin)`（按视图与 overlay 门控）、`closeKeybarEditor()`、`saveKeybar(keybar)`（disposed 拒绝）；并入 `setView` 的 push 关闭、`closePushViews` 与 `sendTouchKey` 门控。
- **`app/terminal/MobileAppBar.tsx` / `SettingsView.tsx` / `TerminalScreen.tsx`**：编辑器打开时应用栏标题「键位集」、返回按来源回终端或设置；移动端设置›终端新增「键位集」行（摘要 preset · 键数）与桌面端只读摘要；终端内容区渲染编辑器，FAB/键位栏/粘贴快捷键/完成状态/Esc 门控加入 `keybarEditorOpen`（Esc 先关闭编辑器）。
- **`app/locales/app.yml`**：en/zh-CN 新增 19 键标签与 `keybar.desc.*`、预设/预览/添加/上限/删除/保存/成功/失败/摘要与 `settings.keybar` 文案。
- **测试**：`app/settings/Config.test.tsx` 更新 19 键/默认 9 键/vi 预设/`keybarPresetFor` 断言；`app/terminal/MobileLayout.test.tsx` 扩展 19 键映射、新增 3 项（长按入口/预设/拖拽排序/删除/添加/headless 保存失败；设置入口 vi 编辑保存成功与摘要；12 槽上限与 zh-CN），新增 `KeybarEditorFixture.tsx` 保存写回夹具。全量 `nsh check` 通过、`nsh build` 无 warning（676.8 KB js / 1.8 MB bytecode / 25 assets）、`nsh test` **273 项（272 通过 + 1 跳过 release 延迟基准）**。
- **审查**：code/design reviewer 调用均因 API `unexpected EOF` 中止，已人工复核（修正拖拽向后放置语义并补 headless 拖拽测试）。
- **已知限制**：物理键盘自动隐藏键位栏、触控手势未做；GTK 截图仍因本机 rustc 1.101.0 SIGSEGV 未刷新（移动编辑器仅 headless 行为验证）。
- **文档**：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — ✍️ 活动栏后续：配置写回基础（键位集局部 TOML 更新 + 原子保存）

- **范围**：为键位集编辑器与设置页页内编辑提供安全写回底座；只写 `<dataDir>/scanline.toml` 的 `[keybar]` 表，不触碰其他配置/注释/表。
- **`app/settings/config.ts`**：导出 `KEYBAR_MAX_KEYS`；新增 `updateKeybarToml(source, keybar)`：校验 `visible` 严格布尔、`keys` 1..12、id 属于 `KEYBAR_KEY_IDS` 且不重复；仅替换现有 `[keybar]` 表或追加新表，保留表外行/注释/其他表、CRLF 与 BOM，空源生成带尾换行文本。
- **`app/settings/runtime.ts`**：新增 `ConfigSaveResult`、`ConfigStore`、`SaveConfigOptions`；`saveKeybarConfig(keybar, options?)` 默认路径 `configFilePath()`，经串行队列（防并发丢更新）读 → `updateKeybarToml` → `parseConfigToml` 预检（已有错误时拒绝保存）→ 原子写（同目录临时文件 + `rename`，`lstat` 拒绝符号链接/非普通文件，UTF-8 字节上限 64 KiB，失败 best-effort 清理临时文件）；`apply !== false` 时即时更新 live `appConfig`；错误去控制字符并截断为单行 `{ ok: false, error }`。
- **`app/nsh.json`**：`capabilities.fs.write` 授权 `${dataDir}`。
- **测试**：`app/settings/Config.test.tsx` 新增 `updateKeybarToml` 覆盖（表外保留/替换/CRLF+BOM/空源/非法输入/往返解析）；`app/settings/Runtime.test.tsx` 新增 3 项（读写并应用、无路径/非法文件/写错误拒绝、并发保存串行不丢更新）。全量 `nsh check` 通过、`nsh build` 无 warning（646.9 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **270 项（269 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：键位集编辑 UI 与设置页编辑 UI 尚未接入；`KEYBAR_KEY_IDS` 仍为现有 9 键；GTK 截图仍因本机 rustc 1.101.0 SIGSEGV 未刷新（无渲染改动）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🔎 M4 特性 29 第八批：只读状态命名空间（terminals / transports / ai / plugins）

- **范围**：补齐剩余四个业务命名空间的只读状态访问，统一走 `AuthorizationKernel` 默认拒绝、策略检查与决策审计；不暴露任何写入、命令执行、端点或密钥信息。
- **`app/kernel/namespaces.ts`**：
  - 新增 `HostAiStatus`、`HostTransportStatus`、`HostTerminalStatus`、`HostPluginInfo` 与默认值 `DEFAULT_AI_STATUS` / `DEFAULT_TRANSPORT_STATUS` / `DEFAULT_TERMINAL_STATUS`；`HostNamespaceProvider` 增加可选 `readAiStatus?()` / `readTransportStatus?()` / `readTerminalStatus?()` / `listPlugins?()`（空 provider 返回安全默认/空数组）。
  - `terminalStatus(owner)`：`terminals.read`；`focusedSession` 严格会话 id 校验或 `null`，`approvalPending` 严格布尔。
  - `transportStatus(owner)`：`transports.read`；`kind` 白名单 `pty/web` 回落 `web`，`platform` 白名单（linux/windows/macos/web/android/ios/unknown）回落 `unknown`，`remote` 严格布尔。
  - `aiStatus(owner)`：`ai.read`；`provider` 白名单 `ollama/openai/anthropic` 或 `null`，`model` 128 单行或 `null`，`ghostCompletion`/`explain` 严格布尔，`timeoutMs` 夹取 1000..120000（非法回落 20000）；**不返回 endpoint 或 apiKeyEnv**。
  - `pluginsList(owner)`：`plugins.read`；owner id 校验去重、最多 32，`trusted` 严格布尔，`commands/ui/diagnostics` 计数夹取 0..1e9；非法条目跳过。
  - 四个方法均在授权通过后调用 provider，provider 异常/恶意对象安全回退默认值或空数组。
- **`app/kernel/hostApi.ts`**：`ExtensionApi` 增加冻结 `terminals.status(owner)` / `transports.status(owner)` / `ai.status(owner)` / `plugins.list(owner)`，先 `requireLoadedOwner`（未知 owner `ERR_KERNEL_UNKNOWN_OWNER`）。
- **`app/terminal/workspace.ts`**：provider 注入聚焦会话与审批状态、`platform.os` 推导的传输状态、`config.ai`（不含端点/密钥）与 kernel snapshot 的 owner 贡献计数。
- **测试**：`app/kernel/Namespaces.test.tsx` 新增第 4 项（四命名空间默认拒绝与审计、未知 owner、允许后净化、hostile/异常 provider 回退默认与超时夹取）；`app/terminal/PluginUi.test.tsx` 新增第 5 项（workspace 接入聚焦会话、传输、配置后的 AI 状态、插件 owner 计数与授权审计；断言不暴露 endpoint/apiKeyEnv）。全量 `nsh check` 通过、`nsh build` 无 warning（646.8 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **266 项（265 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：仅只读状态命名空间；终端写入/执行等敏感写操作与审批/信任审计写链路未接入；策略与审计仅存内存；GTK 截图仍因本机 rustc 1.101.0 SIGSEGV 未刷新（无渲染改动）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🛡️ M4 特性 29 第七批：信任规则与审计命名空间（trust / audit）

- **范围**：在 sessions/blocks 之后把 `trust.rules` 与 `audit.recent` 两个只读业务命名空间接入授权检查与审计，返回净化有界副本；不新增写能力或审批 UI。
- **`app/kernel/namespaces.ts`**：
  - 新增 `HostTrustRule`、`HostAuditEvent`，`HostNamespaceProvider` 增加可选 `listTrustRules?()` / `readTrustAudit?(limit)`（空 provider 返回空数组），保持已有 provider/夹具兼容。
  - `trustRules(owner)`：`authorization.check(owner, "trust.rules")` 默认拒绝并审计；provider 异常安全回退 `[]`；规则最多 200、id 去重净化 64、pattern 200 单行化且仅去控制/不可见字符（保留空格与正则转义）、scope `global/terminal` 与 origin `approval/manual` 白名单、`createdAt/lastHitAt` 非负安全整数、`hits` 0..1e9、`workspaceId` 净化 64。
  - `auditRecent(owner, limit=50)`：`authorization.check(owner, "audit.read")`；`limit` 夹取 1..200、最新优先；id 去重净化 64、kind 白名单、`blockId` 安全整数或 `null`、`command` 512 单行、decision/source 白名单、actor/detail 160、ruleId 64、rulePattern 200、仅保留 `in-band` 渠道标记；非法条目跳过。
- **`app/kernel/hostApi.ts`**：`ExtensionApi` 增加冻结 `trust.{rules(owner)}` 与 `audit.{recent(owner, limit?)}`，先 `requireLoadedOwner`（未知 owner `ERR_KERNEL_UNKNOWN_OWNER`）。
- **`app/terminal/workspace.ts`**：provider 增加 `listTrustRules: () => this.trustRules()` 与 `readTrustAudit: (limit) => this.auditEvents().slice(-limit).reverse()`。
- **测试**：`app/kernel/Namespaces.test.tsx` 新增第 3 项（trust/audit 默认拒绝与授权审计、未知 owner、规则/事件净化与白名单、最新优先与 limit、恶意/空 provider 安全）；`app/terminal/PluginUi.test.tsx` 新增第 4 项（workspace 默认拒绝、允许后读取实时规则与 workspaceId、授权审计）。全量 `nsh check` 通过、`nsh build` 无 warning（641.6 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **264 项（263 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：terminals/transports/ai 命名空间仍待接入；策略与审计仅存内存；未接入审批/信任审计写链路；GTK 截图仍因本机 rustc 1.101.0 SIGSEGV 未刷新（无渲染改动）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🔐 M4 特性 29 第六批：业务命名空间授权接入（sessions / blocks）

- **范围**：按 [ADR 0002 §1/§3](decisions/0002-plugin-host-contract.md) 将 `sessions` 与 `blocks` 两个业务命名空间的实际宿主数据接入授权检查与决策审计，返回净化有界副本；不改变热路径，不引入审批 UI、settings 消费或插件管理 UI。
- **`app/kernel/namespaces.ts`（新）**：`NAMESPACE_LIMITS`、`HostSessionSummary`、`HostBlockSnapshot`、`HostNamespaceProvider`、`EMPTY_NAMESPACE_PROVIDER`、`NamespaceHost(owner)`：
  - `sessionsList(owner)`：先经 `authorization.check(owner, "sessions.read")`（默认拒绝并审计），拒绝抛 `ERR_KERNEL_DENIED`；provider 异常安全回退 `[]`；过滤非法/重复会话 id、`title` 单行净化 160、`status` 白名单回落 `starting`、`cols`/`rows` 夹取 1..10000、最多 32 项。
  - `blocksRecent(owner, sessionId, limit=20)`：校验 `sessionId`（非法抛 `ERR_KERNEL_INVALID`）；`limit` 夹取 1..50；`authorization.check(owner, "blocks.read", "session:<id>", { session })` 拒绝抛 `ERR_KERNEL_DENIED`；provider 返回 `undefined`/异常回退 `[]`；过滤非法条目，`command` 1024 单行、`output` 4096 保留换行/制表并去其余控制/不可见字符、`state` 白名单、`exitCode` 0..255 或 `null`、时间戳夹取非负安全整数。
- **`app/kernel/registry.ts`**：`KernelErrorCode` 增加 `"ERR_KERNEL_DENIED"`。
- **`app/kernel/hostApi.ts`**：`ExtensionApi` 增加冻结的 `sessions.list(owner)` 与 `blocks.recent(owner, sessionId, limit?)`，先经 `requireLoadedOwner` 校验（未知 owner `ERR_KERNEL_UNKNOWN_OWNER`）；`createExtensionApi` 增加可选 `namespaces` 参数；`PluginHost` 持有 `namespaces: NamespaceHost`，构造新增第 4 参数 `hostData?: HostNamespaceProvider`。
- **`app/terminal/workspace.ts`**：`plugins` 在构造函数中初始化并向 `PluginHost` 注入 `hostData`（`listSessions` 映射当前会话 `id/title/status/cols/rows`，`readBlocks` 读取 `session.recentBlocks(limit)` 快照，未知会话返回 `undefined`）。
- **测试**：新增 `app/kernel/Namespaces.test.tsx` 2 项（默认拒绝 `ERR_KERNEL_DENIED` + 审计、未知 owner、允许后会话净化/去重/回落、blocks 资源级精确策略与上下文、输出净化/截断/limit、非法 session id、provider 异常与恶意输出安全）；`app/terminal/PluginUi.test.tsx` 新增第 3 项（workspace 默认拒绝、允许后列出真实会话、新标签页实时更新、按会话 deny/allow 策略与审计）；`app/terminal/PluginSlotFixture.tsx` + `PluginSlotUi.test.tsx` 扩展断言（经授权命名空间读取真实块 command/output）。全量 `nsh check` 通过、`nsh build` 无 warning（652.4 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **262 项（261 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：仅 sessions/blocks 两个命名空间；terminals/transports/ai/trust/audit 仍待接入；策略与审计仅存内存；未接入审批/信任审计链路；GTK 截图仍因本机 rustc 1.101.0 SIGSEGV 未刷新（无 UI 渲染改动，仅夹具/测试）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🧩 M4 特性 29 第五批：UI slot 与 observe-only 事件接入视图

- **范围**：让插件贡献的 `status.left` / `status.right` UI slot 由真实状态栏渲染，并让宿主会话/块生命周期以最小元数据事件通知订阅扩展；不改变逐字节/逐帧热路径，不引入 settings 消费或插件管理 UI。
- **`app/kernel/registry.ts`**：新增 `subscribe(listener)`（返回幂等取消函数；注册 command/UI/listener、settings 变更、释放注册、owner 对账后通知宿主视图；listener 抛错隔离，不影响注册/回滚）。
- **`app/kernel/uiSlots.ts`（新）**：`STATUS_SLOTS`、`UI_SLOT_LIMITS`（每 slot 4 项、label 48、tooltip 96）、`StatusSlotTone`、`PluginStatusItem`、`readStatusSlot(s)` 与 `runStatusItem(kernel, item)`。声明式 `data` 契约 `{ label, tone?, commandId?, tooltip? }`：去除控制/不可见字符、压缩空白、截断；未知/非法数据项跳过；tone 仅 `default`/`accent`/`warning`/`danger`；`commandId` 仅在其 command 当前存在于内核时保留。
- **`app/terminal/workspace.ts`**：构造时订阅内核维护 `pluginStatusLeft` / `pluginStatusRight` 响应式信号（值相等时避免重复 set），提供 `runPluginStatusItem(item)`；`createSession`/`forgetPanel`/`dispose` 发 `session.connect` / `session.disconnect`（`{ session }`）；会话 80ms 节流块 revision 后发 `terminal.block`（`{ session, block: { id, state, exitCode } }`，仅 running/done，不含 command 文本与 output）。事件只在粗粒度生命周期/块 revision 触发，不进逐字节/逐帧路径；listener 错误由内核隔离记诊断。
- **`app/ui/StatusBar.tsx` / `app/terminal/TerminalScreen.tsx`**：状态栏渲染左右插件 pill（语义 token tone、无命令时为 `role="status"`/有命令时为 `role="button"`、点按执行 `runPluginStatusItem`、tooltip 进 accessibilityLabel、compact 每 slot 最多 1 项、testID `status-plugin-<id>`）；贡献移除/禁用后随内核通知自动消失。
- **测试**：`app/kernel/UiSlots.test.tsx` 2 项（声明式数据净化/排序/上限/现存命令校验/执行、变更订阅通知与异常隔离）、`app/terminal/PluginUi.test.tsx` 2 项（workspace 响应式状态栏贡献与命令、会话生命周期事件）、`app/terminal/PluginSlotFixture.tsx` + `app/terminal/PluginSlotUi.test.tsx` 1 项（状态栏渲染/点击运行/移除隐藏、terminal.block 仅元数据）。全量 `nsh check` 通过、`nsh build` 无 warning（631.8 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **259 项（258 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：仅 left/right 状态栏 slot；事件为最小元数据（块内容读取需后续授权命名空间）；settings 尚未在设置页消费；无插件管理 UI；GTK 截图仍因本机 rustc 1.101.0 SIGSEGV 未刷新（UI 改动仅 headless/UI 测试验证）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🧰 M4 特性 29 第四批：扩展管理（enable / disable / reload / 安全模式）

- **范围**：补齐宿主侧扩展目录与生命周期状态机，支持启用/禁用/重载/卸载与安全模式（ADR 0002 §2/§6）；NSH `Extensions` 磁盘加载、`nshpkg` 安装与插件管理 UI 仍待后续批次。
- **`app/kernel/manager.ts`（新）**：
  - `ExtensionManager` 持有 `PluginHost`，`register({ id, version?, trusted?, activate(api) })` 校验 id/activate/版本（净化截断 32 字符）、重复 `ERR_KERNEL_CONFLICT`、目录上限 `KERNEL_LIMITS.maxOwners = 32`（`ERR_KERNEL_LIMIT`）；`activate(api)` 接收单一共享 `ExtensionApi`，与 NSH `Extensions.activate(api)` 语义对齐。
  - 状态 `disabled` / `running` / `failed` / `blocked`；`enable`（运行中幂等；失败回滚并记录净化后的 `ERR_KERNEL_ACTIVATE_FAILED` 消息，可重试）、`disable`（回滚效果/服务/注册并保留目录）、`reload`（回滚后重新激活）、`remove`（回滚并移出目录）。
  - `setSafeMode(on)`：开启时卸载所有运行中的非 trusted 扩展并置 `blocked`（保留用户 `wanted` 意图），退出时自动重新激活被阻断且仍想启用的模块；trusted 内置模块不受影响；显式禁用（`wanted=false`）不因切换安全模式而改变；被阻断时 `enable`/`reload` 返回 `false` 并记 `ERR_KERNEL_SAFE_MODE` 诊断。
  - `list()`/`status()` 返回 `{ id, version, trusted, state, error?, contributions: { commands, ui, diagnostics } }` 供未来插件管理 UI 使用；`dispose()` 清空目录并释放宿主。
- **测试**：新增 `app/kernel/ExtensionManager.test.tsx` 5 项（目录校验/重复/上限、enable/disable/reload/remove 与 owner 生命周期及贡献计数、激活失败回滚与错误净化/重试、安全模式与 trusted/显式禁用/恢复、dispose 回滚）。全量 `nsh check` 通过、`nsh build` 无 warning（624.1 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **254 项（253 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：模块由宿主侧 `register` 注入，尚未读取磁盘 NSH Extension（`updates::extensions_to_run`/`${dataDir}`）或 `nshpkg`；`reload` 经 `uninstall` 会清理该 owner 的授权策略（策略仅存内存）；无插件管理 UI。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🛡️ M4 特性 29 第三批：业务授权与审计原语

- **范围**：按 [ADR 0002 §3](decisions/0002-plugin-host-contract.md) 补齐「敏感调用按 owner + 操作 + 资源检查并记录审计」的 TSX 宿主层原语；实际业务命名空间（sessions/terminals/… 的宿主操作）与审批/信任审计链路接入仍待后续批次。
- **`app/kernel/authorization.ts`（新）**：
  - 命名空间 `sessions`/`terminals`/`transports`/`blocks`/`ai`/`trust`/`audit`/`plugins`，能力名 `namespace.action`；owner 沿用 64 字符正则；资源非空 ≤160 且禁止控制/不可见字符；上下文 `session`/`block` 净化截断。
  - 策略按 `owner + capability + resource`（省略资源表示通配）存显式 `allow`/`deny`，每 owner 32 / 全局 128，更新已有键不占配额；`allow`/`deny`/`setPolicy`/`clearPolicy`/`clearOwner`/`policiesList` 仅宿主/用户侧可用。
  - `check(owner, capability, resource?, context?)` 永不抛错，返回 `{allowed, decision, reason}`：非法输入 `invalid`、未加载 owner `unknown-owner`（可注入 `ownerExists`）、精确/通配中存在 deny 即 `policy-deny`（deny 优先于 allow）、否则存在 allow 为 `policy-allow`、否则默认拒绝 `default-deny`。
  - 每次决策写入 200 条有界审计环：`{id, at, owner, capability, resource?, decision, reason, session?, block?}`（去除控制/不可见字符并截断）；`audit(owner?)` 返回副本，`clearAudit(owner?)` 可清理；策略变更经可选 `report` 写诊断（`ERR_KERNEL_AUTHORIZATION_POLICY`）。
- **Host 接入**（`app/kernel/hostApi.ts`）：`ExtensionApi` 增加冻结 `authorization.check(owner, capability, resource?, context?)`（先校验 owner 已加载，否则 `ERR_KERNEL_UNKNOWN_OWNER`）；`PluginHost` 持有 `authorization`（`ownerExists` 指向 `kernel.hasOwner`），`uninstall` 与 `syncOwners` 移除 owner 时 `clearOwner`（审计保留），`dispose` 清理策略与审计。
- **测试**：新增 `app/kernel/Authorization.test.tsx` 4 项（策略输入校验与每 owner/全局配额、默认拒绝/显式允许/deny 优先级/清除策略与决策审计、资源精确与通配匹配/未知 owner/非法检查/净化与有界审计、host 暴露检查/审计与生命周期清理）。全量 `nsh check` 通过、`nsh build` 无 warning（624.1 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **249 项（248 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：策略与审计仅存内存（未持久化）；尚无敏感业务命名空间的实际宿主操作调用 `check`，也未接入 workspace 信任审计/审批链路；owner 仍是自报归属标签（同 VM 可伪造）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🧩 M4 特性 29 第二批：组合内核（effects / services / inject / typed events）

- **范围**：按 [ADR 0002 §5](decisions/0002-plugin-host-contract.md) 落地 Cordis 语义组合内核，与 `PluginHost` / `ExtensionApi` 共享同一 owner 生命周期；业务授权/审计命名空间、扩展加载与管理 UI、第一方迁移仍待后续批次。
- **`app/kernel/composition.ts`（新）**：
  - `CompositionKernel` / `CompositionScope`：`scope(owner)` 创建 owner 作用域（owner id 正则校验、`COMPOSITION_LIMITS.maxOwners = 32`、`ERR_KERNEL_LIMIT`）。
  - `effect(fn)` 立即执行并登记清理；返回幂等 disposer；owner 回滚按注册逆序执行，cleanup 抛错隔离为 `ERR_KERNEL_CLEANUP_FAILED` 诊断且不阻断回滚；`fn` 抛错时撤销本次登记并重新抛出。
  - `provide(name, value, { inject?, dispose? })` / `provideFactory(name, create, …)`：服务全局同名唯一（`ERR_KERNEL_CONFLICT`）；`inject` 依赖未全部 active 时保持 pending，满足后激活，`create(deps)` 收到冻结依赖表；依赖消失时 active 服务停用（调用 `dispose`）并传递级联，依赖恢复后自动重新激活；factory 抛错记 `ERR_KERNEL_SERVICE_FAILED`、回滚并抛错；限制每 owner 16 services、全局 64、每服务 ≤16 依赖。
  - typed events `on`/`emit`：事件名/监听校验（`ERR_KERNEL_INVALID`）、每 owner 16 / 全局 64 listener、同步抛错与异步 reject 隔离为 `ERR_KERNEL_LISTENER_FAILED`；可选 `events` bridge 复用外部事件总线。
  - `snapshot()`、`diagnostics()`（200 条有界、去控制字符、300 字符截断）、`disposeOwner()`、`dispose()`。
- **Host 接入**（`app/kernel/hostApi.ts`）：`ExtensionApi` 增加冻结的 `services.{effect,provide,provideFactory,get}`（校验 kernel 已加载 owner，`ERR_KERNEL_UNKNOWN_OWNER`）；`PluginHost` 持有 `composition`，诊断转发到 kernel、`events` bridge 复用 `PluginKernel` observe-only 事件总线（避免第二套监听 ledger）；`activate(owner, (ctx) => …)` 自动创建并传入 owner scope；`uninstall` 顺序 cleanup → `composition.disposeOwner` → `kernel.disposeOwner`；激活失败、`dispose`、`syncOwners` 同步回滚组合层；`registry.ts` 增加 `ERR_KERNEL_SERVICE_FAILED` 错误码与 `hasOwner`。
- **测试**：新增 `app/kernel/Composition.test.tsx` 10 项（effects 逆序/幂等/cleanup 异常隔离、owner 与 effect 上限、service 注入激活/移除级联/恢复、冲突/非法定义/factory 失败回滚、service 配额含 pending、typed events 与 listener 配额、snapshot 与诊断净化、host 共享生命周期与事件 bridge、激活失败/dispose/uninstall cleanup 失败回滚）。全量 `nsh check` 通过、`nsh build` 无 warning（615.2 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **245 项（244 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：组合内核仅向扩展开放 services/effects 与事件桥接，尚无 sessions/terminals/transports/blocks/ai/trust/audit 业务命名空间与业务授权/审计事件；服务不支持 trusted owner 覆盖（同名一律冲突）；typed events 在 `PluginHost` 下复用 kernel 监听上限（每 owner 16 / 全局 64）。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🗂️ M4 活动栏后续：块历史持久化（跨重启快照）

- **范围**：补齐活动栏块历史「仅内存、只覆盖存活会话」的已知限制，让已完成命令块经 NSH Storage 跨重启保留，并在历史视图/块详情中继续收藏、删除与记录 AI 解释；Web 远程会话仍待后续。
- **存储模型**（`app/terminal/historyStore.ts`，新）：`PersistedHistoryRecord`、`HistoryPersistence`、`STORAGE_HISTORY_PERSISTENCE`（NSH Storage `scanline.history.v1`）、`defaultHistoryPersistence()`（web 与有 `dataDir` 原生宿主启用，headless 无 `dataDir` 禁用避免测试串扰）、`recordFromBlock`/`historyRecordBlock`/`boundHistoryRecords`/`serializeHistory`/`parseHistory`/`historyPanelId`/`historyKeyFromPanelId`。上限：最多 100 条、单块 output 4096 字符（超出置 `outputTruncated`）、command 1024、会话标题 160、AI 解释 6000、文件 512 KiB（超出丢最旧）。存储 JSON 视为不可信输入：版本/数组、负数 id、`historyKey` 正则、块 id、枚举 origin/decision、有限时间戳、字段类型校验；重复 id/键与非法记录丢弃。
- **会话与 workspace 接入**：`session.ts` 的 `SessionAgentHooks` 新增 `onBlocksChanged`（节流 revision bump 时通知）；`workspace.ts` 新增 `historyPersistence` 选项、每会话稳定 `historyKey`、`historyRecords`/`historyStorageFailed` 信号、300ms debounce 快照写入与 `dispose`/关闭最后一个面板前 flush、异步加载与启动期快照合并（按 `historyKey + sourceBlockId` 去重，id 冲突重编号）；`historyEntries()` 合并实时会话与持久化快照（持久化使用 `history-<historyKey>` 面板与负数块 id，实时会话不重复展示其快照）；新增 `blockDetailEntry()` 统一 live/persisted 查询；`openBlockDetail`/`toggleBlockStar`/`deleteBlock`/`recordAiExplain` 支持持久化记录并立即更新信号与持久化；读写异常不破坏内存历史，置 `historyStorageFailed` 供 UI 警示。
- **UI 与本地化**：`BlockDetail.tsx` 改用 `blockDetailEntry()`（标题取自会话或持久化 `sessionTitle`，审计事件不误关联 live 块）；`HistoryView.tsx` 顶部在存储失败时显示 `history-storage-warning`；`locales/app.yml` 新增 `history.storageWarning`（en/zh-CN）。
- **测试**：新增 `app/terminal/HistoryStorage.test.tsx` 6 项（字段裁剪与序列化往返、损坏/恶意 JSON 拒绝、条数/字节上限与最新优先、持久化恢复与详情收藏/解释/删除、异步加载、读写失败警示）与 `app/terminal/HistoryPersistFixture.tsx`、`app/terminal/HistoryUi.test.tsx` 1 项（真实 shell 完成块经 workspace 重启后从持久化恢复，历史卡片可打开详情、收藏并删除）。全量 `nsh check` 通过、`nsh build` 无 warning（597.0 KB js / 1.6 MB bytecode / 25 assets）、`nsh test` **235 项（234 通过 + 1 跳过 release 延迟基准）**。
- **已知限制**：仅快照已完成（`done`）块，运行中块不落盘；Web 持久化在 localStorage（按源、5 MB 配额、512 KiB 上限、明文可由同源脚本读取）；持久化 output 截断至 4096 字符；块无 cwd 字段，仍不按目录检索；GTK 截图仍因本机 rustc SIGSEGV 未刷新。
- **文档**：`app/README.md`（历史视图/持久化/Web 目标/测试）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🧩 M4 特性 29：插件命令接入命令面板（Plugin commands）

- **范围**：补齐特性 29 首批宿主内核遗留的「命令贡献渲染到命令面板」，让 `kernel.registerCommand` 注册的命令在 Ctrl+K 面板中可搜索、可执行；UI slot / events / settings 贡献仍待后续视图批次。
- **实现**（`app/terminal/Palette.tsx`）：`PaletteItem` 新增 `plugin` 分支（`commandId` + `owner` 来源由内核提供）；构建分组时遍历 `workspace.plugins.kernel.listCommands()`，标题 `sanitizeInlineText(clipTextEnd(title, 120)).trim()` 且空标题回退 id，副标题 `palette.pluginCommand`（`Plugin · <owner>`），按标题/id/owner 大小写不敏感过滤；新增 `Plugin commands` 分组位于 Commands 之后、Snippets 之前。`activate` 关闭面板后 `void kernel.runCommand(id)`，异步失败由内核隔离为 `ERR_KERNEL_COMMAND_FAILED` 诊断并返回 false，不阻塞 UI。限制：面板打开期间不订阅内核注册变更（当前扩展仅启动期加载，动态安装/卸载刷新随扩展加载批次）。
- **本地化**（`app/locales/app.yml`）：新增 `palette.sectionPlugins`（Commands/插件命令）与 `palette.pluginCommand`（`Plugin · %{owner}` / `插件 · %{owner}`）。
- **测试**：新增 `app/terminal/PluginPaletteFixture.tsx`（注入 workspace、`demo` owner 注册带控制字符标题的 `demo-hello` 命令）；`terminal/PaletteUi.test.tsx` 新增 1 项（分组展示、标题净化、owner 副标题、按 owner/标题过滤、Enter 运行打开新标签并关闭面板），并在 AiFixture 用例断言无插件命令时分组隐藏。全量 `nsh check` 通过、`nsh build` 无 warning（579.8 KB js / 1.6 MB bytecode / 25 assets）、`nsh test` **228 项（227 通过 + 1 跳过 release 延迟基准）**。
- **文档**：`app/README.md`（命令面板与插件宿主内核章节）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — ⌨️ M4 平台铺开：Android §7.6 键位集 TOML 配置（`[keybar]`）

- **范围**：补齐 Android §7.6 键位集配置读取与实时生效（键位集编辑器 push 页与写回 TOML 仍待配置写能力）；开发期直接 `main` 开发、验证后提交推送。
- **配置模型与解析**（`app/settings/config.ts`）：新增 `KeybarKeyId`（`esc`/`ctrl`/`tab`/`left`/`up`/`down`/`right`/`minus`/`pipe`）、`KEYBAR_KEY_IDS`、`KeybarConfig { visible, keys }`、`DEFAULT_KEYBAR_CONFIG`、`AppConfig.keybar` 与 `ConfigOverrides.keybar`；解析 `[keybar]` 小节：`visible` 必须布尔（错误 `keybar.visible`），`keys` 为单行字符串数组（1..12 项、去重、只接受已知九键 id；嵌套数组/尾逗号/未知 id/非字符串/空数组报 `keybar.keys` 行号与原因）；未知子 key 忽略（前向兼容）。`mergeConfig` 复制 `keys` 数组避免与默认配置共享引用。限制：不支持多行 TOML 数组。
- **运行时与 UI**：`settings/runtime.ts` `sameConfig` 比较 `keybar.visible` 与 `keybar.keys`，配置热重载即时生效；`terminal/MobileKeyBar.tsx` 新增 `touchKeysFor(ids)`（按配置顺序映射键帽、丢弃未知 id、去重、空集回退默认九键）且 `MobileKeyBar` 接收 `config: Accessor<AppConfig>`；`terminal/TerminalScreen.tsx` 仅在 `config().keybar.visible` 为 true 时渲染键位栏，隐藏时终端区与 FAB 占满腾出的 34px。桌面端不受影响。
- **测试**：`settings/Config.test.tsx` 新增 2 项（默认值/解析/部分合并/不共享引用；非法 `visible`、非数组、空数组、重复、未知 id、非字符串、尾逗号、行尾注释、12 项上限）；`terminal/MobileLayout.test.tsx` 新增 2 项（`touchKeysFor` 顺序/去重/未知丢弃/空集回退；`terminal/KeybarFixture.tsx` 注入配置验证实时重排、恢复默认与隐藏后终端/FAB 仍挂载）。全量 `nsh check` 通过、`nsh build` 无 warning（578.8 KB js / 1.6 MB bytecode / 25 assets）、`nsh test` **227 项（226 通过 + 1 跳过 release 延迟基准）**。
- **文档**：`app/README.md` 配置与 Android 限制、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。

## 2026-12-30 — 🧩 M4 特性 29 首批：TSX 插件宿主内核（registry / owner ledger / Host API）

- **范围**：按 [ADR 0001](decisions/0001-plugin-architecture.md) / [ADR 0002](decisions/0002-plugin-host-contract.md) 落地微内核 + 全插件化首批 TSX 宿主内核与公共扩展 API；按用户「所有里程碑连续推进、验证后提交推送 `main`」授权直接开发。同 VM 信任模型：`owner` 仅为归属/诊断标签，不是安全边界；首批不暴露敏感业务能力。
- **`app/kernel/registry.ts`（新）**：
  - `PluginKernel`：`syncOwners` 校验 owner id（`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`）/去重/`maxOwners = 32`，移除的 owner 自动 `disposeOwner`（逆序回滚、默认清 settings）；unknown owner 注册抛 `ERR_KERNEL_UNKNOWN_OWNER` 并记诊断。
  - `KERNEL_LIMITS`：32 owners、每 owner 32 command / 32 UI / 16 listener / 32 setting、全局 128 command / 128 UI / 64 listener / 128 setting、setting 值 ≤4096 字符、诊断 200 条；超限 `ERR_KERNEL_LIMIT`。settings 配额按存储键计数（`keepSettings` 保留条目仍占配额），`disposeOwner(owner, { keepSettings: true })` 保留键值。
  - 注册表：commands（全局唯一 id、`runCommand` 异步执行，未知返回 `false`，抛错/reject 记 `ERR_KERNEL_COMMAND_FAILED`）、UI slots（slot 内唯一 id，按 `order`+注册序排序）、observe-only typed events（同步抛错/异步 reject 隔离并记 `ERR_KERNEL_LISTENER_FAILED`）、per-owner settings 命名空间、`report`/`diagnostics`（去控制/不可见字符、300 字符截断、200 条有界）、`snapshot()` 组合树。
  - 冲突与替换：默认 `ERR_KERNEL_CONFLICT` 保留旧注册；仅 trusted owner 可 `{ replace: true }`（否则 `ERR_KERNEL_UNTRUSTED_REPLACE`），替换项 disposer 时恢复旧注册（旧 owner 已回收则不恢复）；每个注册返回幂等 disposer。
- **`app/kernel/hostApi.ts`（新）**：
  - `createExtensionApi(kernel)`：冻结的共享 `ExtensionApi`（`version = 1`；`commands.register`、`ui.slot`、`events.on`、`settings.{get,set,remove}`、`diagnostics.report`），所有注册 `register(owner, ...)` 自报并校验 loaded 集合。
  - `LifecycleGate`：串行化 install/uninstall/enable/disable/reload；激活/清理回调执行期间重入 `run` 立即 `ERR_KERNEL_REENTRANT` reject。
  - `PluginHost`：持有 `kernel` + 单一 `api`；`activate(owner, activate)` 在 gate 内激活，返回 cleanup（可选），抛错时 `disposeOwner` + 移出 owner + `ERR_KERNEL_ACTIVATE_FAILED` 诊断 + 返回 `false`（不阻塞宿主启动）；重复激活 `ERR_KERNEL_CONFLICT`；`uninstall(owner)` 先 cleanup（异常记 `ERR_KERNEL_CLEANUP_FAILED` 不阻断回滚）再回滚并移除 owner；`dispose()` 尽力调用 active cleanup 后清空内核。
- **`app/terminal/workspace.ts`**：`TerminalWorkspace` 持有 `readonly plugins = new PluginHost()`，构造时预载 `{ id: "core", trusted: true }`，`dispose()` 释放（内核进入应用 bundle）。
- **测试**：`app/kernel/Kernel.test.tsx` 18 项（owner 校验/上限/对账、未知 owner 诊断、command 注册/执行/失败隔离/disposer、冲突与 trusted 替换恢复链、command/UI/listener/settings 上限与 keepSettings 配额、UI slot 排序与跨 slot 独立 id、事件同步/异步错误隔离、settings 命名空间/值上限/清理、host 激活回滚/uninstall/重复激活/dispose cleanup、LifecycleGate 串行/重入、cleanup 异常不阻断回滚、共享冻结 API、诊断有界净化与 snapshot、kernel dispose 后重建、workspace 集成）。
- **Reviewer**：code-reviewer 与 security-reviewer 两次调用均因 API Error `unexpected EOF` 中止，未产出报告；已人工复核 diff 并补强：setting 值 4096 上限、settings 总/owner 配额按存储键计数（覆盖 keepSettings）、`PluginHost.dispose()` 调用 active cleanup。
- **门禁与验证**：`nsh check` 通过、`nsh build` 无 warning（574.7 KB js / 1.6 MB bytecode / 25 assets）、`nsh test` **223 项（222 通过 + 1 跳过 release 延迟基准）**；无 UI 改动，GTK 截图仍因本机 rustc debuginfo SIGSEGV 未刷新（同前）。
- **文档同步**：`app/README.md`（结构 + 插件宿主内核章节）、`docs/STATUS.md`、`docs/gtd/next-actions.md`（新完成项 + 特性 29 后续批次）、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-30 — 📱 M4 第二步 移动命令面板底部 sheet + 🌐 Web 信任/审计持久化（NSH Storage）

- **范围**：补齐 Android §7.6 移动命令面板底部 sheet（`palette-mobile.html`），并用 NSH `Storage` 为 Web 构建补上信任规则与审计日志的跨刷新持久化（此前 wasm 下 `TrustStore` 返回 `null`，仅内存并显示提示条）。按用户「所有里程碑连续推进、验证后提交推送 `main`」授权直接开发。
- **移动命令面板底部 sheet**：
  - `app/terminal/Palette.tsx`：`isMobilePlatform()` 时遮罩层 `flex-col justify-end`，卡片改为全宽底部 sheet（`w-full`、`rounded-t-[20px]`、`border-t border-sep`、`bg-elevated`、`px-3.5 pb-3.5 pt-3`）；搜索框 `TextField size="lg"`（44px）、关闭 `IconButton` 自动 44px、结果行 `min-h-[44px] px-3 py-2`、分组头 `px-3`；隐藏桌面 `mod+k` 键帽与 `palette.navigateHint`，保留 AI 状态 footer；点遮罩/关闭键/Esc 行为不变，命令行执行后仍关闭回终端/新窗格。
  - `app/ui/IconButton.tsx`：新增可选 `touch`（移动端自动）→ `size-11`（44px）与 18px 图标；`app/ui/TextField.tsx`：新增 `size="lg"`（`h-11`、16px 图标），`sm`/`md` 不变。
- **Web 信任/审计持久化**：
  - `app/terminal/trustStorage.ts`（新）：`NATIVE_TRUST_PERSISTENCE`（原生 `TrustStore`）、`STORAGE_TRUST_PERSISTENCE`（NSH `Storage`，键前缀 `scanline.trust.`，校验 `<stem>.json` 名称、单文件 512 KiB 上限（与原生一致）、写入 `async` 返回 `null`、`subscribe` 经 `Storage.on("change")` 转发其他标签页对 `rules.json`/`audit.json` 的变更或清除（超限外部值忽略））、`defaultTrustPersistence()` 按 `platform.os === "web"` 选择；导出 `TRUST_STORAGE_PREFIX`/`MAX_TRUST_STORAGE_BYTES`。
  - `app/terminal/workspace.ts`：`TrustPersistence` 增加可选 `subscribe`，`read` 返回类型放宽为 `string | null | Promise<string | null>`；`loadTrust` 处理同步/异步读（失败置 `trustStorageFailed`），`applyLoadedRules`/`applyLoadedAudit` 在启动期已被用户改动时按 scope+pattern/id 合并（不丢弃已持久化历史、冲突 id 重编号并回写）；`subscribeTrust` 应用他页变更（规则撤销/清除立即可见，且清掉本地 dirty）；写入失败置 `trustStorageFailed` 并保留 dirty，成功清除；`dispose` 退订；复用 `isPromiseLike`。
  - `app/terminal/TrustRules.tsx` 与 `locales/app.yml`：去掉旧内存提示文案 `rules.webMemoryNote`，改为 `trust-rules-web-note` 站点存储说明（`rules.webStorageNote`：按站点共享 5 MB、同源脚本可读、清除站点数据移除）与 `trust-rules-storage-warning` 写失败警示（`rules.storageFailed`）。
- **测试**：`app/terminal/MobileLayout.test.tsx` 新增 1 项（9 项）：移动命令面板经悬浮球打开、卡片贴底全宽（x=0/width=390/bottom=844）、关闭按钮 44×44、结果行 ≥44px、关闭回终端、命令行新建窗格；`app/terminal/TrustStorage.test.tsx`（新）7 项：异步存储加载规则/审计并推进 id、启动期规则改动与旧规则合并、启动期审计事件与旧历史合并、`dispose` 刷新异步写且新实例读回、跨标签页撤销立即应用且陈旧标签页不复活已撤销规则、写失败保留内存并置警示、`STORAGE_TRUST_PERSISTENCE` 经真实 NSH `Storage` 往返/非法名/512 KiB 上限。
- **Reviewer**：security-reviewer 通过并提交 2 阻塞 + 3 建议，已全部修复（跨标签页 Store 变更未监听 → `subscribe` + 撤销传播测试；写失败/不可用无提示 → `trustStorageFailed` + 警示条 + 站点存储说明条；启动期异步读竞态丢弃旧数据 → 合并；Web 文件大小上限 512 KiB；文档补明文/同源可读/清除站点数据边界）。code-reviewer 与 design-reviewer 两次调用均因 API `unexpected EOF` 中止，未产出报告；已人工复核 diff（发现并修正 `TextField` `md` 图标尺寸意外从 14 变为 16 的问题）。
- **门禁**：`nsh check` 通过；`nsh build` 无 warning（552.5 KB js / 1.5 MB bytecode / 25 assets）；`nsh test` **205 项（204 通过 + 1 跳过 release 延迟基准）**。GTK 截图仍因本机 rustc SIGSEGV 未刷新（桌面路径仅 Palette 桌面分支未变）。
- **已知限制**：移动 sheet 顶部圆角 20px 为原型字面量（无 radius token）；Web 信任/审计存 `Storage`（按源、5 MB 配额、512 KiB/文件、明文可被同源脚本读取，非 0600 私有文件；审计非防篡改）；块历史仍未持久化；物理键盘隐藏键位栏、键位集编辑器/TOML、触控手势未做。
- **文档同步**：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-30 — 📱 M4 第二步 Android §7.6 完整容器（TSX 可验证部分）

- **范围**：在已落地的 Android chrome 骨架上补齐设计规格 §7.6 可由 TSX/headless 验证的完整移动容器：应用栏标题/返回/会话抽屉/窗格分屏菜单、隐藏桌面标签条与窗格工具条、52px FAB 与命令面板悬浮球、34px 触控键位栏、设置组列表 push、移动端触控目标与历史视图适配。按用户「所有里程碑连续推进、验证后提交推送 `main`」授权直接开发。
- **应用栏与 FAB**：
  - `app/terminal/MobileAppBar.tsx`（新）：56px 应用栏（`mobile-appbar`），标题计算（设置组 > 目标视图 > 当前会话标题 > 终端标签），设置组 push 时显示返回按钮（`mobile-appbar-back`，`chevron-left` + 设置标题，调 `workspace.closeSettingsGroup()`）；终端视图右侧两个 `Menu`：窗格/分屏菜单（`mobile-pane-menu`：Split right/down、Mirror right/down、Close pane；达到 `MAX_PANES` 禁用分屏项）与会话抽屉（`mobile-sessions-menu`：`workspace.sessionEntries()` 去重列出存活会话，active 行勾选；`mobile-new-session` 新建）。所有操作后调 `onFocusChanged()`（`revealFocusedSoon`）让 compact DockArea 显示新聚焦窗格。
  - `app/terminal/TerminalScreen.tsx`：终端视图改为 `flex-col`：`relative flex-1 min-w-0 min-h-0 flex-row` 放 DockArea/AgentPane/`MobileFabs`，下方渲染 `MobileKeyBar`；移动端 DockArea `renderToolbar={undefined}`、`tabBarClass="hidden"` + `tabBarStyle={{display:"none"}}`；`mobileCover` 在信任规则/块详情/agent cover 打开时隐藏应用栏（push 视图接管顶部）；`MobileFabs`：52px 新建会话 FAB（`mobile-fab`，`bottom-4`）与命令面板悬浮球（`mobile-palette-fab`，`bottom-[76px]`，避开键位栏）。
  - `app/ui/TitleBar.tsx` 移除移动分支，只保留桌面标题栏；`app/terminal/BlockDetail.tsx`/`TrustRules.tsx` 移动端根 `top: 0` 并头高 `h-(--appbar-h)`（保留 `chromeInsets()` 底部让位 Tab Bar）；`app/terminal/HistoryView.tsx` 移动端隐藏视图内标题、compact 筛选 chip 与卡片按钮 44px；`HostsView.tsx` 移动端隐藏视图内标题头。桌面布局不变。
- **触控键位栏**：
  - `app/terminal/MobileKeyBar.tsx`（新）：`TouchKeyId`/`TouchKeyDef`/`TOUCH_KEYS`（9 键：Esc/Ctrl/Tab/←↑↓→/`-`/`|`，33×26 键帽）与纯函数 `keybarSequence(id, ctrl)`；普通字节 Esc `\x1b`、Tab `\t`、箭头 `ESC [ A/B/C/D`、`-`、`|`；Ctrl 组合箭头 `ESC [ 1;5 A/B/C/D`、`-` → `0x1f`、`|` → `0x1c`。Ctrl 键仅武装/解除（武装高亮 `border-brand/45 bg-brand-tint text-brand`）；武装时 Esc 只解除不发送，其余键发送后解除。点按调 `workspace.sendTouchKey(sequence)`；`role="toolbar"`、可访问名、`mobile-keybar`/`mobile-key-<id>`。
  - `app/terminal/workspace.ts`：`SettingsGroupId`/`SessionEntry`、`settingsGroup` signal、`sessionEntries()`（布局顺序去重会话，active 按聚焦面板会话）、`openSettingsGroup()`/`closeSettingsGroup()`、`sendTouchKey(data)`（仅 terminal 视图且无全局审批/粘贴确认/搜索/命令面板/信任规则/块详情时，直接 `session.userInput(data)` + `noteInput` + `scheduleRefocus`，不抢焦点）；`setView` 记录 `hadPush`（含 `settingsGroup`），`closePushViews()` 重置 `settingsGroup`，回终端且有 push 时恢复聚焦；`split`/`newTab` 等已有 `closePushViews()` 顺带重置设置组。
- **设置移动布局**：
  - `app/terminal/SettingsView.tsx`：移动端组列表（`settings-mobile-list`，外观/终端/AI/配置四行 56px 最小高，摘要 `settings-mobile-row-*-summary`，AI 未配置 chip `settings-mobile-ai-chip`，chevron）→ 点击 `openSettingsGroup` push 详情（`settings-mobile-detail`，复用桌面 `SettingGroup`/`SettingRow` testID）→ 应用栏返回；再点当前 Tab 由 `setView` pop 回列表根。桌面分支原样保留。导出 `SETTINGS_GROUP_TITLE` 供应用栏标题复用；终端摘要字号回退用 `token("term-font-size")`（`Default · 13 px`）。
- **触控目标与菜单**：`app/ui/Menu.tsx` `MenuItem` 在移动端 `min-h-[44px] px-3`；`MenuIconTrigger` 新增 `touch`（移动端自动）`size-11`/18px 图标；`Menu` 在 compact/移动宽度下由 NSH `BaseMenu` 自动底部 sheet。`app/theme.json` 新增 `keybar-h` 34 / `keycap-w` 33 / `keycap-h` 26 / `fab-size` 52；`locales/app.yml` 新增 `appbar.back/sessions/newSession`、`keybar.*`、`settings.summaryAppearance/summaryTerminal/summaryAiUnconfigured`（en/zh-CN）。
- **测试**：`app/terminal/MobileLayout.test.tsx` 8 项（键位映射纯函数；`sendTouchKey` overlay/视图门控；§7.6 容器几何：appbar 0/0/390/56、无 rail、无桌面 tab strip、keybar 0/718/390/34、键帽 33×26、FAB/palette 52 与位置；push 块详情覆盖 appbar 保留 Tab Bar 及返回；会话抽屉新建/切换、分屏创建、关闭窗格合并 tab 与再关闭合并 tab 回退；真实 PTY 字节与粘滞 Ctrl（`stty -icanon -isig` + `od` 验证 `1b 5b 41`、`1c`）；设置组列表摘要/push/返回/Tab pop；zh-CN 应用栏/键位栏/设置摘要）。
- **门禁与证据**：
  - `nsh check` 通过；`nsh build` 无 warning（544.7 KB js / 1.5 MB bytecode / 25 assets）；`nsh test` **197 项（196 通过 + 1 跳过 release 延迟基准）**。
  - GTK 截图刷新未完成：本机 rustc 1.101.0 对任意 `-C debuginfo>0` 编译在 `dbg_scope_fn` SIGSEGV（最小复现 `rustc -C debuginfo=line-tables-only t.rs`），`nsh check`/`nsh build`/`nsh test` 不受影响；`docs/screenshots/` 保留上一批 20 张 GTK + 1 张 Web 截图（本批桌面代码路径未变，待环境修复后重跑 `.visual/Capture.test.tsx` 复核）。
  - Reviewer：未完成（见 handoff）；已人工复核 diff 与状态转移。
- **已知限制**：无 Android SDK/JDK/NDK，未产出 APK 或真机截图（GTK 只证明 Linux 桌面宿主）；移动命令面板仍为顶部卡片而非 `palette-mobile.html` 底部 sheet；物理键盘自动隐藏键位栏、键位集编辑器/TOML 键位集配置（特性 7）、双击 Tab 回根、长按/边缘滑返等触控手势未做；`TerminalRef.clearInput()` 未接入 `sendTouchKey`（直接发 PTY 字节，不经过终端隐藏输入合成状态）。
- **文档同步**：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-30 — 🧱 M4 第二步 平台铺开首批：Web target 降级、Android 移动容器 chrome 骨架与 `chromeInsets()`

- **范围**：接管并行会话 `scanline-f7` 的 Web target WIP 并补齐平台铺开首批——Linux 开发宿主（用户 2026-12-30 确认开发期以 Linux 为 target）、Web target 可编译与本地 PTY 降级、Android 移动容器（设计规格 §7.6，chrome 骨架）。按用户「所有里程碑连续推进、验证后提交推送 `main`」授权直接开发。
- **Web target 接缝**：
  - `app/terminal/transport.ts`（新）：`TerminalTransport` 接口；`PtyTransport` 包装原生 `Pty`；`WebTerminalTransport`（`spawn`/`write` 抛本地化 `terminal.webUnavailable`，`nextOutput` 返回空、`waitExit` 为 `null`、`shellInForeground` 为 false，`resize`/`close`/`invalidateForegroundCache` 空操作）；`terminalTransportFor(os)` 按 `web` 选择，`createTerminalTransport()` 绑定当前 `platform.os`。`session.ts` 构造注入可选 transport，`start()` 捕获失败进入 failed（状态条显示说明）。
  - `app/ext/scanline-native`：`portable-pty` 移到 `cfg(not(target_arch = "wasm32"))` 依赖；`src/pty_web.rs`（新）以等 API `#[class] Pty` 桩替换 `pty.rs`；`fs_private` 仅非 wasm 编译；`shell.rs` 与 `trust.rs` 文件 I/O 在 wasm 返回 `null`/`Ok(None)`（规则/审计仅内存，原生逻辑不变，单测 cfg 门控）。
  - `app/terminal/TrustRules.tsx`：`platform.os === "web"` 时显示 `rules.webMemoryNote` 提示条（`trust-rules-web-note`，`border-warning/35 bg-warning/10`）。
- **Android 移动容器（§7.6 chrome 骨架，iOS 待 §7.0）**：
  - `app/ui/platform.ts`（新）：`isMobilePlatform()`（仅 `platform.os === "android"`）与 `chromeInsets()`（桌面 `rail-w`/`captionbar-h`/`statusbar-h`；移动 `0`/`appbar-h`/`statusbar-h + tabbar-h`）。
  - `app/ui/TitleBar.tsx`：Android 渲染 56px `mobile-appbar`（品牌 glyph + 会话名为标题，无桌面拖拽/窗口控制，`appbar.label`）。
  - `app/terminal/ActivityRail.tsx`：新增 `MobileTabBar`（64px 底部 Tab Bar，与桌面活动栏共用 `RAIL_ITEMS` 单源与 `rail-*` testID；`bg-elevated`、`border-t`、`safeArea().bottom` 内边距且总高随安全区增加；22px 图标、`text-tab-label` 11/15 + `font-semibold`；`tabbar.label`）。`TerminalScreen.tsx`：桌面显示 48px `ActivityRail`，Android 隐藏 rail 并在状态条之后渲染 `MobileTabBar`；终端工作区跨视图保持挂载不变。
  - `BlockDetail.tsx`/`TrustRules.tsx` push 视图、`TrustToast.tsx` 与 `AgentRadar.tsx` 统一用 `chromeInsets()` 定位（桌面 push 视图对齐标题栏之下/状态条之上；Android 位于应用栏之下、状态条与 Tab Bar 之上，保留 Tab Bar 可见可点；桌面 toast/radar 随之上移 28px）。
  - `app/theme.json`：新增 `appbar-h` 56、`tabbar-h` 64（取自原型 `components.css`，记 DESIGN 偏差）；`locales/app.yml` 新增 `appbar.label`/`tabbar.label`/`rules.webMemoryNote`（en/zh-CN）。
- **测试**：`terminal/Transport.test.tsx` 2 项（Web 降级与本地化错误、web 目标选择 web transport）；`terminal/MobileLayout.test.tsx` 2 项（Android 390×844：无 activity-rail、56px appbar、64px Tab Bar 贴底、可访问名/selected/zh-CN、四视图切换、OSC 133 块详情 push 保留 Tab Bar 且布局为 x0/y56/w390/底边 = 844-28-64）；`RailUi.test.tsx` 补桌面不显示 `mobile-tab-bar`。
- **门禁与证据**：
  - Linux：`nsh check` 通过；`nsh build` 无 warning（520.2 KB js / 1.4 MB bytecode / 25 assets）；`nsh test` **191 项（190 通过 + 1 跳过 release 延迟基准）**；`.visual/Capture.test.tsx` 14 项通过，20 张 GTK 截图刷新并查看（block-detail/trust-rules push 视图对齐、agent-radar 上移）。
  - Web：`nsh test --target web` 编译成功（1m 51s，wasm 共享缓存 905 MB）；`terminal/Transport.test.tsx` + `ui/Controls.test.tsx` 3 项通过；`.visual/WebCapture.test.tsx` 1 项通过并生成 `docs/screenshots/current-web.png`（活动栏/终端网格渲染，状态条显示本地 PTY 降级文案；已打开核对）。环境坑：本容器内完整 Chrome 148 headless 渲染页 SEGV，改用 Playwright `chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell`。
- **Reviewer**：design-reviewer 结论已全部处理（push 视图/浮层移动端定位错位 → `chromeInsets()`；Tab Bar 测试 y 断言与总高（64 含 border，安全区另加）；标签 `font-semibold`；补 `appbar.label`/`tabbar.label`；`bg-tabbar` → `bg-elevated`；Web 内存态补 UI 提示；移动容器范围/文档改为诚实的 Android chrome 骨架并删过时表述）。code-reviewer 子代理三次因 API `unexpected EOF` 未返回报告；已人工复核 diff（平台分支、wasm cfg、transport 生命周期、i18n/可访问性、测试断言）。
- **已知限制**：Web 无本地 PTY（远程会话 WebSocket/SSH 与持久化待特性 22/26）；Android 仅 headless 行为验证的 chrome 骨架，未映射桌面标签条/窗格工具条、appbar leading/actions（会话抽屉/⋯/分屏）、FAB、34px 键位栏、设置/历史移动布局，当前无 Android SDK/JDK/NDK 未产出 APK 或真机截图；macOS 无宿主未构建/未验证，`/bin/zsh -l` 的 OSC 133 集成未做；`safeArea()` 在组件体内快照读取（运行期旋转/安全区变化不重算，重启/重挂后生效）；桌面 TrustToast/AgentRadar 因 `chromeInsets()` 上移。
- **文档同步**：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-30 — 🧭 M4 设计补全：48px 活动栏与块历史/设置/主机库视图

- **范围**：补齐设计规格 §3 的 48px 活动栏（终端 / 主机库 / 块历史 / 设置，与移动 Tab Bar 同名同图标同序）与三个应用级目标视图；终端工作区在视图切换中保持挂载，PTY 会话与输出不丢。按用户「所有里程碑连续推进、验证后提交推送 `main`」授权直接开发。
- **新增/修改**：
  - `app/terminal/ActivityRail.tsx`：48px 全高导航（标题栏与状态栏之间，`--rail-w`），四项为 `nsh/base` Button，带可访问名称与 `selected`；激活 `bg-tint` + 主色图标，未激活 `ink-3`（原型 `ink-4` 无 token），悬停 `bg-tint`、焦点环、120ms 背景/透明度过渡与 `active:scale-95`（reduced motion 关闭）。
  - `app/terminal/workspace.ts`：`AppView`/`HistoryEntry`、`view` signal、`setView`（关闭临时浮层；全局审批或粘贴确认时拒绝切走；保持终端挂载；视图根再点激活项 pop push 视图；回终端重新聚焦）、`historyEntries(limit=100)`（每会话去重、`layout()`/`blocksRevision()` 驱动响应、按 `executedAt ?? startedAt` 倒序）、`closeBlockDetail`/`closeTrustRules`/`scheduleRefocus` 仅在终端视图归还焦点。
  - `app/terminal/HistoryView.tsx`：跨存活会话块历史（计数、搜索命令/输出/会话、会话筛选 Menu、全部/成功/失败/收藏 chips、块卡、空库与无结果两态与 CTA、复制、块详情 push）。
  - `app/terminal/HostsView.tsx`：主机库 v1.0 诚实引导态（无死控件，打开终端 CTA）。
  - `app/terminal/SettingsView.tsx`：单列只读 `AppConfig` 实时摘要（外观/终端/AI/配置路径），随 `scanline.toml` 热重载更新；编辑仍走文件（双栏导航与页内编辑推迟）。
  - `app/terminal/TerminalScreen.tsx`：活动栏与视图层布局；非终端视图下应用级快捷键、粘贴、ghost、窗格/标签导航与 agent 窗格 Esc 停用；终端 `readOnly`；视图根 Esc 回终端；push 视图 `left-(--rail-w)`（`BlockDetail.tsx`/`TrustRules.tsx`）；`AgentPane.tsx` compact Esc 门控。
  - `app/ui/Icon.tsx` + `app/assets/icons/server.svg` / `sliders.svg`；`app/locales/app.yml` 新增 `rail.*` / `history.*` / `hosts.*` / `settings.*`（en/zh-CN，`On`/`Off` 加引号避免 YAML 布尔）。
  - 测试：`app/terminal/RailUi.test.tsx` 4 项（活动栏布局与可访问状态、视图切换与终端会话跨视图保持、块历史搜索/筛选/详情 push/返回、会话筛选 Menu、设置只读摘要、compact 布局、zh-CN 文案）；既有终端测试改用 `id:terminal` 选择器避免活动栏可访问名冲突（`App.test.tsx`、`Clipboard`、`PasteConfirmUi`、`BlocksUi`、`SearchUi`、`Workspace`、`Scrollback`）。
- **门禁与截图**：`nsh check` 通过、`nsh build` 无 warning（513.2 KB js / 1.4 MB bytecode / 25 assets）、`nsh test` **187 项（186 通过 + 1 跳过）**；`.visual/Capture.test.tsx` 新增 `current-history.png` / `current-settings.png` 采集（14 项），20 张 GTK 截图刷新并查看。
- **文档同步**：`app/README.md`（新「活动栏与视图」小节、结构、测试计数）、`app/DESIGN.md`（Targets、活动栏/视图、块适配层、偏差与后续）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md`。
- **已知限制**：块历史仅覆盖当前运行期间存活会话（块未落盘）且不按 cwd 检索；设置视图只读、双栏导航与页内编辑（需配置写能力）推迟；主机库仅 v1.0 引导态；未激活活动栏使用 `ink-3` 替代无 token 的 `ink-4`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-30 — 📺 M4 Beta 特性 23「CRT 扫描线滤镜」：扫描线叠层与 `scanlines` 配置

- **范围**：M4 Beta 第一步收尾特性 23——CRT 扫描线滤镜；按用户「不间断开发、每里程碑推送」在 `main` 连续实现并直接提交推送。设计依据 `design_spec §3.2`（质感/扫描线 switch）、`themes-tryon.html` `.scan` 与 `settings-appearance.html`（扫描线开关落 `scanline.toml`，原型默认开启）。
- **Token 与渐变（`app/theme.json`、`app/terminal/crt.ts`）**：`theme.json` 从 `tokens.json` 语义项补入恒定 `shadow-color: #000000`（presentation 无 raw 色值）；`scanlineOverlayGradient(shadowColor)` 生成原型 `.scan` 同款 `repeating-linear-gradient(0deg, transparent 0 2px, color-mix(in srgb, <shadow-color> 16%, transparent) 2px 3px)`。
- **终端叠层（`app/terminal/TerminalScreen.tsx`）**：`TerminalPane` 在终端表面之上渲染 `absolute inset-0`、`pointerEvents: "none"` 的 `View`（`testID="scanlines-<panel>"`），位于焦点描边、ghost、搜索、块抽屉、审批等浮层之下；`backgroundImage` 由 `token("shadow-color")` 注入，不拦截点击/文本选择/输入；每个分屏窗格各自覆盖自身终端面（regular 分屏与 compact 单窗格均正确）。
- **配置（`app/settings/config.ts`、`runtime.ts`）**：`AppConfig.scanlines: boolean`（默认 `true`），支持扁平 `scanlines` 与 `[appearance] scanlines`；非布尔报错 `expected true or false` 并保留上一份有效配置；`mergeConfig` 与 `sameConfig` 同步，热重载即时显示/隐藏叠层且不重挂会话。
- **路线图偏差**：路线图特性 23 原定「Web 端 CSS 叠层先行；桌面走自定义渲染器组件（原生组件逃生舱）」；实际 NSH `View.backgroundImage` 原生支持 CSS 重复渐变与 `color-mix()`（GTK 截图与像素校验确认 1px/3px 周期），故无需新增原生自定义渲染器——偏差记入 `app/DESIGN.md`。三套 CRT 主题共用恒定 `shadow-color`（与原型一致），amber/ice chrome 与扫描线色温重映射仍待 token。
- **测试与门禁**：`Config.test.tsx` 新增扫描线解析/默认/合并/非法类型断言；`Crt.test.tsx` 新增 `theme.json` `shadow-color` token 与渐变字符串断言；`Settings.test.tsx` 断言默认显示 `scanlines-terminal` 并可实时关闭/重开；`Runtime.test.tsx` 覆盖 `[appearance] scanlines = false` 热重载。全量 `nsh check` 通过、`nsh build` 无 warning（476.2 KB js / 1.3 MB bytecode / 23 assets）、`nsh test` **183 项（182 通过 + 1 跳过 release 延迟基准）**；`.visual/Capture.test.tsx` 13 项通过，18 张 GTK 截图刷新并查看（终端面含默认扫描线）。
- **文档同步**：`app/README.md`（配置 + 特性 23 小节）、`app/DESIGN.md`（Targets、Theme tokens、Motion inventory、Verification 与偏差）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md`。
- **Reviewer 结论**：code-reviewer 无阻塞缺陷（低优先级测试缺口：分屏/compact 双 pane 与 TOML 端到端热重载未单测，已记）；补 `Crt.test.tsx` 对 `theme.json` `shadow-color` token 的断言。design-reviewer 无阻塞问题（amber/ice 扫描线质感重映射属 `tokens.json` 设计源缺口，已记 README/DESIGN/STATUS/GTD；README 措辞 nit 已修）。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-30 — 🤖 M4 Beta 特性 21「Agent 分屏（仅承载第三方 agent）」：五态协议、inline/global 审批分级、Agent 活动板与双锚点进度

- **范围**：M4 Beta 第二步特性 21——Agent 分屏只承载第三方 CLI（Claude Code / Codex CLI），不做自家 agent；所有 agent 请求仍经特性 20 信任闸。按用户「开发加速、测试集中到里程碑收尾」指示先一次性完成实现，再统一跑全量 `nsh check` / `nsh build` / `nsh test` 与截图。
- **协议与纯逻辑（`app/terminal/agent.ts` 新）**：
  - 五态程序状态 `idle` / `working` / `waiting-on-user` / `finished` / `failed`；`parseOsc94` 解析 OSC `9;4;<?state>[;<percent>]`（0 clear、1 normal、2 error、3 indeterminate、4 warning；percent 缺失/非法 → `null`，clamp 0..100，未知 state 丢弃）。
  - `parseScanlineProtocol` 解析 OSC `1337;Scanline;<verb>`：`status`、`agent`（`claude`/`codex` 归一 `claude-code`/`codex-cli`）、`step`（`done`/`note`，净化 C0/C1/bidi/零宽后截断 200 字符，最多 50 步）、`ask`（命令过信任闸）、`tokens`（1..1e9，按本机日累计、日累计上限 1e9、跨日重置）；未知 verb / 其他 OSC 丢弃。
  - `appendAgentStep`/`applyAgentStatus`/`markAgentAwaiting`/`markAgentWorking`/`clearAgentAwaiting`/`switchAgentPreset`/`effectiveAgentStatus`/`formatTokens`/`localDayKey` 状态辅助。
- **块元数据与会话（`blocks.ts`、`pump.ts`、`session.ts`）**：
  - `CommandBlock` 增加 `progress` 与 `programStatus`；`Osc133Parser` 产出 `protocol` 项，`OutputPipeline` 接受 `onProtocol` 回调；OSC `9;4;0` 清空 progress 但保留最近程序状态；带内协议仍只是不可信显示提示。
  - `TerminalSession.reportProtocol(event)` 公开为主机 hook 通道（替代原 private `handleProtocol`）：受信任集成（agent hook、插件宿主）可报告与带内 OSC 相同事件，仅更新显示状态与 token 计数，`agent-ask` 仍由 workspace 走完整信任闸；`settleAgentAsk(allow)` 结算待审批（allow → working；拒绝 → idle）；`switchAgent` 重置该 preset 状态。
- **审批分级与 workspace（`workspace.ts`）**：
  - `ApprovalRequest` 增加 `surface: "global" | "inline"` 与 `agentSessionId`；仅当 `inline && !irreversible && 该会话 agentPaneOpen && panelForSession(agentSessionId) === 请求面板` 走 inline 审批卡，危险命令或窗格关闭/切换升级/保持 global（`escalateInlineApproval`）。
  - `hasGlobalApproval()` 仅 global 审批阻止导航/终端输入/浮层；inline 审批不阻塞终端。`resolveApproval` 的 allow/allowlist/deny 均结算 `settleAgentAsk` 并写审计。
  - `requestAgentInstruction(sessionId, text)`（窗格输入）与 `handleAgentAsk(sessionId, command, inBand)`（协议 ask）均经 `requestApproval` 过信任闸；带内 OSC `agent-ask` 标记 `channel: "in-band"`，跳过白名单快捷路径（永不自动执行，必须用户审批），allow/allowlist/deny 审计事件记录 `channel`；块详情审计时间线显示「不可信带内终端请求」；host hook 通道的 ask 仍可命中白名单；`agentSummaries()` 汇总跨会话行（等待 → 工作中 → 失败 → 已完成 → 空闲排序；已开窗格无活动也算行），`agentWaitingCount`、`jumpToAgent`（关 radar、聚焦会话/开窗格）、`addAgentTokens`；`openAgentPane/closeAgentPane/toggleAgentPane/switchAgent` 与 `openAgentRadar/closeAgentRadar/toggleAgentRadar`；radar 与搜索/审批/粘贴确认互斥。
- **UI（`AgentPane.tsx`、`AgentRadar.tsx`、`TerminalScreen.tsx`、`BlocksPanel.tsx`、`ui/StatusBar.tsx`、`ui/Icon.tsx`、`locales/app.yml`）**：
  - **Agent 窗格**：`Ctrl+Shift+A`（`mod+shift+a`）/ 工具栏 sparkles / 命令面板 `agent-pane` 打开；regular 右侧 380px split（`border-l border-sep bg-card`），compact 全屏 cover（`absolute inset-0 zIndex 10`）带 56px 头与 `‹ Close` 一步回终端；切 Tab 不销毁（`agentPaneOpen` 属 session）。头部 sparkles + `agent · <CLI>` + CLI 切换菜单（pending 时禁用）/关闭 + close；步骤流 done（`play` + `success-text`）/ note（`clock` + `warning`）/ 待审批行（`Request to run: <cmd> — waiting for approval`）；inline 审批卡（`term-card`/`term-sep`、warning dot、净化命令、Allow `bg-success/15 text-success-text` 与 Deny chip，compact 44pt）；底部 `TextField size="md"`（38px、`r-input`）提交过闸，切 session 清草稿，步骤增长自动滚底。
  - **状态栏 Agent 段**：有 agent 活动时显示 `status-agent` 按钮（等待 → warning dot + `Agent N waiting for approval`；当前会话开窗格 → `agent:<CLI>`；否则 `Agent N`），点击开关 radar。
  - **Agent 活动板**：`absolute right-3.5 bottom-10 w-[340px]`（compact `left-3 right-3`）、`zIndex 18`、`bg-elevated` + `border-brand/40` + `r-input` + 原型阴影（已记 DESIGN 偏差）；头部 sparkles + `Agent activity` + grow + `N sessions · N agents`；行含五态 dot/chip、名称 · 会话、最近动作（等待且有命令显示 `Waiting for approval: <cmd>`）、点击跳转；空态；底部 `Today <tokens> tokens` + `Manage rules ›`（关 radar 开 `TrustRules`）；Esc 关闭（global 审批时不拦截）。
  - **标签角标与双锚点进度**：`SessionTab` 根 `relative self-stretch`，下缘 2px `Progress`（`tab-progress-<panel>`）同步最新 running 块的 OSC `9;4` 进度（determinate/indeterminate pulse）；角标 `tab-badge-<panel>`：pending 或 `agent.awaiting` → brand 脉冲等待点，否则 `failed` → danger 点；工具栏 sparkles 按钮 `agent-toggle-<panel>`；切焦点/global 审批/radar/compact cover 门控 ghost/readOnly/粘贴/焦点。
  - **块抽屉**：running 块卡显示进度条（`block-progress-<id>`）；头部新增五态状态筛选菜单（All + 五态、选中 check、筛选空态 `blocks.emptyFilter`）。
  - 新图标 `play`/`clock`（矢量 SVG）；`IconTone` 新增 `success-text`；中英文案 `agent.*` / `status.agent*` / `blocks.progress/filter*`（en/zh-CN）。
- **code-reviewer 修复（5 项）**：`closeAgentPane` 在 global 审批/粘贴确认/信任规则/块详情打开时拒绝关闭；inline 与 global 审批 UI 均显示 in-band 自报警示；`switchAgent` 同时把非 idle `programStatus`（如 failed）重置为 idle；带内 ask 被 `commandGate` 拒绝也记 `deny` 审计（`channel: "in-band"`）；radar meta 改为去重 `agentId` 计数，新增轻量 `agentStatusCounts()` 供状态栏/tab 角标使用（`agentWaitingCount` 复用）。
- **security-reviewer 修复（2 项）**：in-band 审批 UI 与 host hook 不可区分（P1）→ 新增 `approval.selfReported`「终端输出自报（不可信）」警示行，inline 卡（`agent-approval-self-reported`）与全局浮层（`approval-self-reported`）都显示；带内 `status`/`agent`/`step`/`tokens` 仍与 host hook 共用显示状态、可被终端输出伪造——ask 与执行不依赖它们，tokens 日累计上限 `MAX_AGENT_TOKENS = 1e9`（防无限刷），并在 README/DESIGN/STATUS/GTD 记录为不可信显示提示限制；`AuditEvent.channel` 经 `parseAudit`/`boundAuditEvent` 保留，块详情时间线显示本地化提示。
- **design-reviewer 修复（7 项处理 6 项）**：脉冲动画（tab 五态等待点、tag/块 indeterminate 进度条）改用 `reduceMotion()` 置 `animationName: "none"`；compact cover 支持 Esc 一步关闭（`AgentPane` keymap，global 审批时不拦截）；运行块无 OSC 9;4 但 `programStatus === "working"` 时进度条回落 indeterminate（标签/抽屉/`newestProgress`）；12px 图标改为 14（check/chevron/close）；工具栏 agent toggle label 在打开时用 `agent.menuClose`；radar `Manage rules` compact `min-h-[44px]`；剩余 compact 触控目标（StatusBar 28px 高度等）记入 DESIGN 偏差。
- **perf-reviewer 修复（4 项处理 3 项+限制）**：`Osc133Parser.finishOsc` 先按前缀分发 `9;4;` / `1337;Scanline;` / `133;` 再解析，避免无关 OSC 进 133 解析；host `reportProtocol` 默认（`recorded=false`）经 `blocks.recordProtocol` 同步活跃块 progress/status，host progress 也驱动块/标签进度；`BlockStore.applyProtocol` 改为公开 `recordProtocol` 且仅对 running 块记录 progress；`agentStatusCounts()` 避免状态栏每次全量建行排序。残余：每事件闭包与 `agent` 写入节流、tokens 事件节流未做（in-band 仍受 50 步上限、tokens 日上限与净化约束）。
- **测试与门禁**：`Agent.test.tsx` 5 项（OSC 9;4、协议解析/净化/上限、状态辅助、tokens/day key、块元数据）、`AgentUi.test.tsx` 4 项（窗格/预设切换/步骤/inline 审批/输入过闸/`switchAgent` 清 failed/日 tokens 上限、radar 与跳转/规则、带内 ask 不自动命中白名单 + 审计渠道 + inline/global 自报警示、zh-CN + compact cover + Esc）、`AgentBlocks.test.tsx` 2 项（运行块进度 + 五态筛选、`working` 无 OSC 9;4 的 indeterminate 回落）；`AgentFixture.tsx`（新增 in-band danger / failed / huge-tokens / programStatus 读出）与 `.visual/AgentPaneApp.tsx`、`.visual/AgentRadarApp.tsx`；`.visual/Capture.test.tsx` 13 项通过，18 张 GTK 截图刷新并查看（新增 `current-agent-pane.png`、`current-agent-radar.png`，reviewer 修复后重拍这两张）。全量 `nsh check` 通过、`nsh build` 无 warning（474.8 KB js / 1.3 MB bytecode / 23 assets）、`nsh test` **181 项（180 通过 + 1 跳过 release 延迟基准）**。
- **已知限制 / 偏差**：第三方 agent 直接占用前台 PTY 时，`requestApproval` 的 `commandGate(panelId) === "ok"` 要求（shell 前台/提示符已知空/无运行中块）会拒绝协议 ask/窗格输入并回退 idle，需后续 agent-session 宿主集成或 hook 模式；带内 `1337;Scanline` 与 OSC 9;4 仍为不可信显示提示（展示前净化、ask 必经审批、`status`/`agent`/`step`/`tokens` 可与 host 状态混淆并被伪造，tokens 日累计上限 1e9）；agent 状态与今日 tokens 仅存内存、radar 范围为当前 workspace 会话；compact cover 覆盖整个 DockArea（本应用无移动端底部 Tab Bar，映射为保留会话状态并一步返回）；radar 与 inline 卡阴影沿用原型 rgba、部分 compact 触控目标仍不足 44pt（DESIGN 偏差）；移动端 OS 通知后续。
- **文档同步**：`app/README.md`（特性 21 章节）、`app/DESIGN.md`（Agent surfaces + Motion inventory + Finishing checklist + 偏差）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md`。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。

## 2026-12-29 — 🛡️ M4 Beta 特性 20「信任基础设施」：影响预览、本地审批、可撤销白名单与审计回放

- **范围**：M4 Beta 第一步特性 20——命令/影响预览 → 本地审批 → 可撤销白名单 → 执行回放审计；按用户「不间断开发里程碑」在 `main` 连续推进，完成 perf-reviewer 修复、全量门禁、16 张截图与文档同步。
- **信任规则与影响分析（`app/terminal/trust.ts`、`trustText.ts`）**：
  - 规则校验：空、超长（200）、不可见字符、非法正则、嵌套量词/量化交替（ReDoS 守卫 `hasNestedQuantifier`，拒绝 `(a+)+`、`(a*)*`、`(a|aa)+` 等）；`compilePattern` LRU 缓存（容量 `MAX_RULES + 64`）避免双重编译；`matchTrustRule` 按列表顺序匹配 global 与当前 workspace 的 terminal 规则（命令匹配上限 `MAX_RULE_COMMAND_CHARS = 1024`）；`allowlistPatternForCommand` 生成锚定转义精确匹配；`isWideMatchPattern` 缓存并给出宽匹配警示。
  - `analyzeCommand` 覆盖 11 类影响（force-push / recursive-delete / reset-hard / privilege / chmod-recursive / raw-disk / format / overwrite-file / pipe-shell / force-kill / generic）与不可逆判定。
  - 持久化格式：`parseRules/serializeRules`（只持久化 global 规则）、`parseAudit/serializeAudit`；`boundAuditEvent` 按 `parseAuditEvent` 上限截断字段（id 64 / command 512 / actor 160 / ruleId 64 / rulePattern 200 / detail 160），200 条最长事件 < 512 KiB 原生文件上限。
- **审批门控与白名单（`app/terminal/workspace.ts`、`blocks.ts`、`session.ts`）**：
  - `requestApproval`：命中白名单即执行并记 `rule-hit`（递增命中统计），否则打开审批浮层阻塞执行、终端输出仍可见；提示符非空/运行中/其他浮层冲突时拒绝。
  - `resolveApproval` 三选：`allow`（执行一次）、`allowlist`（新增 global 规则并执行，单次 `setRules`）、`deny`（不执行）；Esc 记为 `deny`；均落审计。
  - 白名单管理：`addTrustRule(pattern, scope, origin)` / `updateTrustRule` / `removeTrustRule` / `restoreDefaultRules` / `exportRules`（仅全局规则）；`ruleHitEvents` / `blockAuditEvents` 供详情时间线。
  - 审计事件覆盖 `created`（块创建）/ `approval` / `rule-hit` / `exit` / `ai`（+ `deny`），按块 id 关联。
  - 持久化：`TrustPersistence` 支持同步或异步写入；规则/审计 300ms debounce，`dispose` 时 `flushTrust()` 立即落盘并吞掉异步 rejection。
  - 块模型：`CommandBlock` 增加 `executedAt/origin/approval/aiExplain/starred`；`aiExplain.text` 裁剪至 6000 字符并计入块字符预算；`session.rerun` 携带 origin/approval；OSC 133 仍只作不可信显示提示，不作审批/执行权威。
- **原生持久化（`app/ext/scanline-native/src/trust.rs`、`fs_private.rs`、`lib.rs`）**：
  - `TrustStore.read/write` 存 `<dataDir>/trust/<name>.json`；`write` 为 `async fn` + `blocking` 移出引擎线程（fsync 不阻塞输入/帧）；名称白名单、512 KiB 上限、0700/0600、`O_EXCL` 临时文件 + fsync + 原子 rename、拒绝符号链接/异主/非普通文件；读取错误回退默认，下次写入原子替换；6 项 Rust 单测。
- **信任 UI（`ApprovalOverlay.tsx`、`TrustRules.tsx`、`BlockDetail.tsx`、`TrustToast.tsx`、`TerminalScreen.tsx`、`StatusBar.tsx`、`ui/Icon.tsx`、`locales/app.yml`）**：
  - 审批浮层：`w-[560px]`/compact 全宽、`term` 0.45 遮罩、红头 danger 12%、来源/命令/影响预览 warning 框（不可逆提示）、Allow once / Add to allowlist / Deny 三选、`role="alertdialog"`、Esc 拒绝；终端保持只读且输出可见。
  - 规则 push 视图：44px 头（Back / Trust rules / ⋯ 菜单）、brand 35% 引导条、规则行 pattern/meta/命中 chip/宽匹配警示、新增/编辑实时校验、命中记录展开、导出/恢复默认；Esc 先取消编辑再关闭。
  - 块详情 push 视图：元数据 chips、命令、输出全文（running 块限制 8k 字符/120 行）、块级 AI 解释（生成/重新生成/来源）、审计时间线、对象菜单 star/copy/export/delete。
  - TrustToast：allowlist/export/restore toast + Manage rules 跳转，6s 自动消失；状态条显示 `Approval pending — output stays visible` 与视图标题。
  - 新图标 `check/chevron-left/chevron-right/doc/ellipsis/export/shield/star/warning`（全矢量 SVG）；文案走 `locales/app.yml` en/zh-CN；compact 响应式。
  - Esc 层级修复：`BlocksPanel` 与 `BlockDetail` 同时挂载时 Esc 只关闭最上层（详情在时先关详情），第二次 Esc 再关抽屉。
- **perf-reviewer 修复（6 项全部处理）**：
  - High：同步 fsync 写盘 → `TrustStore.write` 异步 + 300ms debounce + `dispose` flush + allowlist 审批合并为单次 `setRules`。
  - High：审计上限不一致（200 条超长事件可能超 512 KiB 导致落盘失败）→ `boundAuditEvent` 截断 + 测试最长事件 < 512 KiB 且可回读。
  - High：正则缓存容量对齐 `MAX_RULES` + LRU + 去双重编译；Medium：`isWideMatchPattern` 缓存；Medium：`BlockDetail` running 块限制 8k 字符/120 行；Medium：`aiExplain.text` 6000 字符裁剪并计入预算。
- **测试与门禁**：`nsh check` 通过；`nsh build` 无 warning（416.7 KB js / 1.1 MB bytecode / 21 assets）；全量 `nsh test` **170 项（169 通过 + 0 failed + 1 跳过 release 延迟基准）**通过；`.visual/Capture.test.tsx` 11 项通过，`docs/screenshots/` 16 张 GTK 截图刷新并查看（新增 `current-trust-approval.png`、`current-trust-rules.png`、`current-block-detail.png`）。新增/扩展 `Trust.test.tsx`、`TrustUi.test.tsx`（6 项）、`TrustFixture.tsx`、`.visual/ApprovalApp.tsx`、`.visual/TrustRulesApp.tsx`。
- **security-reviewer 修复（1 项中危）**：白名单自定义正则存在 ReDoS → 新增 `hasNestedQuantifier` 守卫（拒绝 `(a+)+`、`(a*)*`、`(a|aa)+`、`(a+|b)+` 等嵌套量词/重叠量化交替；保留 `(ls|pwd)+`、`(a{x})+`），命令匹配上限从 4096 降至 `MAX_RULE_COMMAND_CHARS = 1024`。
- **design-reviewer 修复（6 项处理 5 项，2 项登记偏差）**：compact 44pt 触控目标（`Button compactTouch` + Back/Add 行 `min-h-[44px]`）、Add rule 独立卡片、宽匹配 `warning` 图标 + `warning-text`、错误行条件渲染、审计时间线 dot + `ink-2`、hits actor 净化；块详情 chips 无 host/cwd 与影响分析不解析远程状态记入 `app/DESIGN.md` 偏差。
- **code-reviewer 修复（8 项全部处理）**：Esc 层级（`BlocksPanel` 仅在 `blockDetail()===null` 时关抽屉 + 双 Esc 测试）；staged origin/approval 增加 `STAGED_COMMAND_TTL_MS`（10s）过期、`B`/`C` 清理与 `clearStagedCommand` 还原 prompt 槽；`ApprovalRequest` 记录 `blockId`，审批/rule-hit 审计取 `session.stagedBlockId() ?? blockId`；`updateBlock` 预算淘汰该块时返回 false；ReDoS 守卫修正 `(ls|pwd)+`/`(a{x})+` 误拒；`flushTrust` 失败恢复 dirty 且 `dispose` 先置位再 flush；`relativeHitLabel` 改日历日差（DST 安全）；`boundAuditEvent`/`parseAuditEvent` 经 `boundedString` 去控制与不可见字符；新增 `Blocks.test.tsx` staged/预算测试与 `Trust.test.tsx` 守卫/净化/1024 上限测试。
- **文档同步**：`AGENTS.md` 阶段更新为 M4 Beta 特性 20；`app/README.md`、`app/DESIGN.md`（Trust surfaces 章节 + Motion inventory + Finishing checklist）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md` 同步。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。
- **残余（后续/发布前）**：白名单正则匹配无回溯时间上限（已拒绝经典 ReDoS 结构，其余回溯形态仍可能卡住单次匹配）；审计按块 id 关联（块删除/淘汰后事件仍在但详情不可达）；块内容不可信，审计只记录命令文本与审批决策；特性 20 的「差异预览」以命令文本 + 影响分析呈现（不解析分支/提交数等远程状态），未做文件内容级 diff；块详情 chips 缺 host/cwd（块模型尚无 SSH 会话层）；Windows 真机/打包、app id 占位继续记录在 STATUS/DESIGN/GTD。

## 2026-12-29 — 🤖 M3 Alpha C「AI surfaces」交付：BYOK、块级解释/修复、ghost 补全、命令面板与本地模型状态

- **范围**：特性 13 剩余块级 AI 解释/修复、14 ghost 补全、15 Ctrl+K 命令面板、16 自然语言生成命令、17 BYOK 三端点与本地模型状态；按用户「不间断开发里程碑」在 `main` 连续推进，完成 design/code reviewer 修复、门禁与截图后直接提交推送 `main`。
- **BYOK 与 AI 客户端（`app/ai/`、`app/settings/config.ts`、`app/nsh.json`、`app/locales/app.yml`）**：
  - `ai/client.ts` 支持 Ollama / OpenAI / Anthropic 三端点；端点限 loopback 或官方内置 host，并受 `nsh.json` 白名单约束，拒绝尾随空 `?`/`#`、非白名单凭据路径；密钥仅从白名单环境变量读取、不入库不回显；请求 `redirect: "error"`，流式响应 128 KiB 上限，超时/取消/HTTP 状态映射且不泄露响应 body。
  - `ai/prompts.ts` 统一把块命令/输出作为 `untrusted: true` JSON 数据，代码围栏与命令提取归一 CRLF。
  - 状态条显示 `AI: <Provider> (local)` 与 `Completion: local history / local model`，配置变更实时跟随；非本地 provider 永不接收自动输入（ghost/NL 自动提交）。
- **块级 AI 解释与修复（`terminal/BlockAiExplain.tsx`、`BlocksPanel.tsx`、`blocks.ts`、`session.ts`）**：
  - 失败块内展开；作用域/来源透明，提示「仅此块」；解释可复制、重新生成；模型配置变更可自动启动解释（timer 内再次校验签名，避免同 tick 清理后早退）。
  - 修复命令必须经 `PasteConfirm` 确认，提示符非空/运行中/非前台时明确报错；修复错误保留真实 HTTP status（不泄露 body）。
  - 新增恒深终端角色 `term-brand` / `term-brand-tint` / `term-danger` 修复浅色对比度；动作行 `flex-wrap`；关闭按钮带本地化 `ai.close` label；展开旧卡时保持可见；`ai.explain` 关闭立即隐藏入口。
- **Ghost 补全（`terminal/inputLine.ts`、`session.ts`、`workspace.ts`、`TerminalScreen.tsx`）**：
  - 本地历史优先，本地 endpoint 模型 350ms 防抖；可见后缀 ≤24、前缀 ≤200，超限不显示；`Tab` 仅在仍合法时接受；`Esc` 忽略；`newTab`/`split` 与浮层切换清理 ghost；`completionStatus` 仅在聚焦面板无浮层时显示；ghost 条使用等宽字体。
- **Ctrl+K 命令面板与 NL → 命令（`terminal/Palette.tsx`、`commands.ts`、`config.ts`）**：
  - `w-[640px]` + `r-btn` 对齐原型；AI 生成行置顶，Commands / Snippets / Blocks 分组，非空 query 默认选首个具体命中，选中 `bg-tint` 无品牌描边；AI 预览 Run/Insert 走确认与提示符门禁；block 显示缓存；`insert-failed` / `fix-unavailable` 本地化错误。
  - `blocks` 命令关闭面板并归还终端焦点；snippet 解析拒绝原型保留名、默认值只读 own 属性，新增 `[snippets.<id>.defaults]` 子表为 `name`/`command` 参数提供默认值。
- **前台检测、隐藏输入与恢复（`ext/scanline-native/src/pty.rs`、`session.ts`、`workspace.ts`、`BlocksPanel.tsx`）**：
  - Unix 前台判据由 ECHOK 启发式改为 canonical + echo-off（`read -s`/`stty -echo` 视为非前台，`stty -echok` readline 保持前台）；Rust 增加 `stty_echok_prompt_stays_foreground` 单测。
  - 运行中 OSC 133 块在会话层抑制非规范 stdin 并清行；块结束且 shell 前台后经输出自动恢复已知空提示符（`promptRevision`），无需 Enter/Ctrl+C；`canRerun` / UI hint 均走 `canRerunHint()`（Unix 实时廉价查询，Windows 按 PTY 输出失效的 200ms 缓存）。
  - Windows Toolhelp32 枚举 shell 子进程时，`Process32FirstW` / `Process32NextW` 失败保守返回未知/非前台；缓存按每次 PTY 输出失效。
  - 记录边界限制：无/未加载 OSC 133 bash 集成时，非规范 `read -s -n` 与 `stty -echok` 无法仅靠 termios 区分。
  - 清理 `inputGateKeys` 生命周期、去掉 `noteInput` 死条件与 `injectInput` 二次 native 查询。
- **测试与门禁**：`nsh check` 通过；`nsh build` 无 warning（304.3 KB js / 741.3 KB bytecode / 12 assets）；全量 `nsh test` **147 项（146 通过 + 0 failed + 1 跳过 release 延迟基准；19 Rust + 128 TS）**通过。新增/扩展 `AiUi.test.tsx`（解释/修复/ghost/隐藏输入与自动恢复/运行中块抑制/fix HTTP status）、`PaletteUi.test.tsx`、`InputLine.test.tsx`、`Config.test.tsx` snippet defaults、`Prompts.test.tsx` CRLF fence、`AiClient.test.tsx` 尾随 `?`/`#`、`AiFixture.tsx` 及 Rust `stty_echok_prompt_stays_foreground`。
- **截图**：`xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 8 项通过，刷新并查看 `docs/screenshots/` 13 张 GTK 截图（新增 `current-palette.png`、`current-ghost.png`、`current-ai-explain.png`；AI 解释截图前清屏隐藏 OSC 133 脚手架）。截图仅作 Linux GTK 宿主渲染证据，Windows 真机验收延后发布前。
- **文档同步**：`AGENTS.md` 阶段更新为 M3 Alpha C；`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md` 同步实现、限制与门禁结果。
- **未改动**：`.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`、官方 `.claude/skills/nsh/`。
- **残余（发布前/后续）**：Windows 真机验证与打包、app id 占位 `com.example.scanline`、无 OSC 133 集成时非规范隐藏提示符限制、设计偏差/CRT chrome、`PTY write_bytes` 原生边界等继续记录在 STATUS/DESIGN/GTD。

## 2026-12-28 — 🧹 M2 Alpha B 合并 `main`、分支清理与主干开发约定

- **触发**：用户已在网页端将 PR #1（`feat/m2-alpha-b`）合入 `main`，要求删除已合并分支，并明确「默认合并 `main`，不需要向我询问」「直接在 `main` 上开发，减少摩擦」。
- **Git 清理**：`fetch --prune` 后本地 `main` 快进到 `origin/main` `0100e7e`（PR #1 合并提交）；删除远端 `origin/feat/m2-alpha-b` 与本地 `feat/m2-alpha-b`；`git branch -a` 仅剩 `main` 与旧本地分支 `feat/m1-p0-remainder`（`e64ab0d`，未动）。
- **规则进化（`AGENTS.md`）**：启动纪律第 5 条与全局底线第 2 条更新为——开发期直接在 `main` 上开发，验证后直接提交/推送 `main`（默认合入 `main`，无需逐次询问）；此授权仅限 `main` 开发流程，初始化/部署/删除/外发等其他不可逆动作仍需确认。`AGENTS.md` 顶部阶段描述更新为 M2 早期实现阶段。
- **文档同步**：`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、本文件记录 M2 Alpha B 合并（`0100e7e`）、分支删除与后续主干开发约定；无代码改动，门禁基线保持 `nsh check` / `nsh build` 无 warning / `nsh test` 102 项（101 通过 + 1 跳过）。
- **下一步**：直接在 `main` 上进入 M3 Alpha C「AI surfaces」（特性 13 剩余 AI 解释、14–17）。

## 2026-12-28 — 🧪 M2 Alpha B code-reviewer 修复：bash 集成顺序/数组兼容、浮层互斥与焦点、代理对裁切、搜索预算与 Rust rc 硬化

- **触发**：M2 Alpha B 的 code-reviewer 结论（6 CONFIRMED / 10 PLAUSIBLE）；按用户「不间断开发」连续修复并复验，本轮未提交。
- **提交**：M2 Alpha B 全部改动随后由用户确认提交 `57bda48` 并 push `origin/feat/m2-alpha-b`（2026-12-28）。
- **Bash 集成（`app/terminal/shell.ts`、`BlocksFixture.tsx`、`Blocks.test.tsx`、新增 `Shell.test.tsx`）**：
  - `createBashRcLoader` 以微任务 + identity guard 缓存 rc 路径：同步 throw/异步 reject 后重置缓存供下一会话重试，成功 `null` 仍缓存；`ensureBashIntegrationRc` 委托它。
  - `BASH_INTEGRATION_RC` 改为 `D;<ec>` → 用户 `PROMPT_COMMAND` → `A`（prompt 的 `B` 标记）顺序，用户钩子输出不再进入上一块/提示符；同时保留标量/数组两种 `PROMPT_COMMAND` 形式，并在 wrapper 赋值前 `unset PROMPT_COMMAND`（避免数组类型残留导致用户条目在 precmd 之后再次执行并覆盖 PS1 的 B 标记）。真实 bash fixture 写入数组形式 `PROMPT_COMMAND` 验证 prompt/output 隔离。
- **浮层、焦点与窗格（`app/terminal/workspace.ts`、`PasteConfirmUi.test.tsx`、`Workspace.test.tsx`）**：
  - `requestPaste` 在 `Clipboard.readText()` 前后都检查搜索/已有确认浮层与面板存在，`rerunBlock` 搜索打开时拒绝，避免浮层重叠或 Enter 被隐藏确认层劫持。
  - `confirmPaste`/`confirmRerun`/`cancelPaste` 改用 `scheduleRefocus` 延后到下一 tick 并复查 disposed/焦点/面板/浮层状态后归还焦点，避开 Terminal `readOnly` 尚未翻转的竞态；`confirmRerun` 在 `session.rerun` 返回 false 时也归还焦点。
  - `newTab` 分屏失败时 `forgetPanel` 回滚新会话；`closePane` 关闭非焦点窗格时保留焦点窗格并将其设为合并组 active tab（新增 Workspace 测试）。
- **不可信文本与编码（`safeText.ts`、`paste.ts`、`blockView.ts`、`search.ts`、`BlockView.test.tsx`）**：
  - `safeText.ts` 新增 `stripInvisibleMarks`（仅移除 bidi/隔离/行分隔符/零宽/BOM）、`clipTextEnd`、`clipTextRange`（避免切断 UTF-16 代理对）；`encodePaste` 剥离不可见格式标记，使发送字节与确认预览一致；块显示/粘贴首行/搜索预览裁切改用上述 helper。
  - `matchPreviewFromLines` 将 `\r` 原地替换为空格以保持偏移不再先删除；搜索正则模式单行上限 2 KiB，每 256 行检查 50ms 墙钟预算并标 `truncated`（单次 `exec` 回溯仍为残余）。
- **会话发送与块层（`session.ts`、`blocks.ts`、`BlocksPanel.tsx`）**：
  - `TerminalSession.acceptsInput()` 排除 stopped/exited/failed；`send`/`drainSend`/重试回调/`watchExit` 在退出或失败时清理待发送数据与定时器，不再空转重试。
  - 删除 `Osc133Parser` 未使用的 `MAX_CSI`/`csiLength` 死状态；新增 `BlockStore.visibleCount`、`session.visibleBlockCount()`，`BlocksPanel` 取最近 50 可见块并以总数显示计数（超过 50 为 `50+`）。
- **Rust rc 写入（`app/ext/scanline-native/src/shell.rs`）**：已有 rc 的 chmod 改为在已打开 fd 上 `file.set_permissions`（避免路径 TOCTOU），内容按原始字节比较，非 UTF-8 文件视为不匹配并原子重写；新增 Rust 单测。
- **定向复核追加修复**：reviewer 复核发现 2 项——`shell.rs` `ensure_private_dir` 只检查 `mode & 0o022`，`0755` 目录不会收紧到 `0700`（已改为 `mode & 0o777 != 0o700`，测试循环覆盖 `0o777`/`0o755`）；`safeText.ts` 遗漏 ALM（U+061C）与不可见运算符/word joiner（U+2060–2064，已补入共享 `INVISIBLE_BODY`，`BlockView.test.tsx` 增加净化/`isRerunAllowed`/`encodePaste` 断言）。随后 reviewer 确认两处修复并回复“无阻塞问题”。
- **测试与门禁**：新增 `Shell.test.tsx` 2 项、`PasteConfirmUi.test.tsx` 搜索/粘贴互斥 1 项、`Workspace.test.tsx` 非焦点关窗格 1 项、`Blocks.test.tsx` 数组 `PROMPT_COMMAND` 断言、`BlockView.test.tsx` 代理对裁切与 `encodePaste` 不可见标记断言、Rust 非 UTF-8 重写 1 项；`nsh check` exit 0；`nsh build` 无 warning（193.6 KB js / 429.6 KB bytecode / 11 assets）；`nsh test` **102 项（101 通过 + 1 跳过 release 延迟基准；12 Rust + 90 TS，30.3s）**通过；最新延迟 `echo_p50=0.261ms echo_p99=1.086ms command_p50=0.622ms command_p99=1.081ms chunk_p50=0.247ms chunk_p99=0.258ms chunk64_p50=3.728ms chunk64_p99=3.849ms block_p50=1.742ms block_p99=1.806ms`（单次运行，均远低于门禁）。无可见 UI 改动（计数仅在 >50 块时显示 `50+`），10 张截图保持最新。
- **文档同步**：`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、本文件。
- **残余**：搜索正则单次 `exec` 仍可能同步回溯（已限制单行 2 KiB + 行间 50ms 预算）；抽屉打开且运行中块持续输出时 `recentBlocks` 仍会合并完整 running output（上限 256 KiB/块）；`session.send` 队列长期不消费约 4s 后放弃；平台直接粘贴事件绕过确认、OSC 133 无 nonce 等既有残余不变。

## 2026-12-28 — ⚡ M2 Alpha B perf-reviewer 修复：块卡有界展示/稳定缓存、搜索逐行扫描与缓存、发送背压

- **触发**：M2 Alpha B 的 perf-reviewer 结论（1 High / 4 Medium / 1 Low）；按用户「不间断开发」连续修复并复验，本轮未提交。
- **High — 块抽屉每 80ms revision 重算全部可见块（`blockView.ts`、`BlocksPanel.tsx`、`blocks.ts`）**：
  - `blockTitle` 仅扫描前 4 KiB、逐行找首个非空行，前两个词不再全行 `split(/\s+/)`；`blockOutputPreview` 改为单遍有界扫描（最多 64 KiB 原始输入、2 行/240 字符即停、保留 Tab/LF、CRLF 归一、过滤控制/bidi/零宽/BOM）；新增 `blockCommandDisplay`（最多 4096 字符 + `…`）。
  - `BlocksPanel` 不再预计算完整命令/输出清洗串：展示用有界 helper，Copy/Copy output 在点击时 `sanitizeMultilineText` 原始字段，Rerun 传原始命令（由 `workspace.rerunBlock`/`session.rerun` 校验），输出按钮按预览非空显示。
  - `BlockStore` 为每个 slot 缓存物化 `CommandBlock`（文本/状态/退出码变更时失效），未变化的 done 块在 `recentBlocks` 间保持同一对象引用，keyed 行不因 80ms tick 重算全部卡片；`TextField.append` 合并小 chunk（8 KiB 尾块、最多 64 parts）降低小 chunk 流的数组/内存放大。
- **Medium — 搜索同步全拆分与重复预览（`search.ts`、`workspace.ts`）**：`findMatches` 改为 `indexOf("\n")` 逐行扫描并在总字符/单行上限处截断，不预拆全文；新增 `splitSearchLines`（仅可检索窗口 `MAX_SEARCH_TEXT_CHARS + MAX_SEARCH_LINE_CHARS`）与 `matchPreviewFromLines`，`workspace` 每次刷新缓存 `searchLines`，切命中不再整串 split。`matchPreview` 保留原 API 供测试/外部使用。正则回溯无超时仍有残余（见下）。
- **Medium — 重跑确认层完整长命令（`workspace.ts`、`PasteConfirm.tsx`）**：`rerunBlock` 只在打开时对前 4096 字符做一次 `sanitizeInlineText` 并加 `…` 存入 `rerunConfirmCommand`（完整命令保留在 `pendingRerun` 确认后发送，`isRerunAllowed` 仍校验完整字符串）；`PasteConfirm` 直接绑定信号，不再每次渲染二次清洗；粘贴首行同样直接绑定已净化的 `pasteConfirmFirstLine`。
- **Medium — 大粘贴同步多遍编码与静默截断（`paste.ts`、`session.ts`）**：`encodePaste` 在无换行/`~`/控制字符时跳过对应整串扫描；`pasteSummary` 行数计数改为 `indexOf` 扫描（上限 1 MiB 不变）；`session.send` 在 Rust 有界输入队列暂满时保留剩余尾部并每 4ms 重试（最多 1000 次，成功即重置），重试期间新输入追加到 pending 保持顺序，`dispose`/`fail` 清理 pending 与定时器。
- **Low — TextField 小 chunk parts 放大**：同上 `pushPart` 合并（8 KiB 尾块 / 64 parts 上限）。
- **测试**：`BlockView.test.tsx` 新增 `block display helpers bound huge untrusted text`（有界命令显示/预览、大量 bidi、超长空白标题）；`Blocks.test.tsx` `recentBlocks` 断言稳定对象引用；`nsh check` 通过；`nsh build` 无 warning（188.4 KB js / 421.2 KB bytecode / 11 assets）；`nsh test` **97 项（96 通过 + 1 跳过 release 延迟基准；11 Rust + 86 TS，15.6s）**通过；延迟基线 `echo_p50=0.266ms echo_p99=1.023ms command_p50=0.793ms command_p99=2.759ms chunk_p50=0.247ms chunk_p99=0.260ms chunk64_p50=3.717ms chunk64_p99=4.405ms block_p50=1.769ms block_p99=1.813ms`；无可见界面改动（截图保持 10 张）。
- **文档同步**：`app/README.md`（粘贴背压、搜索缓存/逐行扫描、块卡有界显示与稳定缓存、97 项）、`app/DESIGN.md`（命令显示/重跑预览 4096 上限、预览 64 KiB 扫描、throttling 稳定对象）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、本文件。
- **残余 / 后续**：搜索正则模式仍无执行超时（`searchSeq` 只能丢弃过期结果，无法中断同步回溯）；`LatencyFixture` 未覆盖抽屉打开 + 流式输出 + 50 块 / 搜索扫描 / 大粘贴编码，缺回归门禁；`session.send` 队列长期不消费时最多重试约 4s 后放弃；`BlockStore` 4 MiB 会话预算不变。

## 2026-12-28 — 🛡️ M2 Alpha B reviewer 修复：块重跑确认/文本净化、按钮与菜单 token、块卡间距与抽屉可访问态

- **触发**：M2 Alpha B feature 10/11/13/19 的 security-reviewer（2 项中风险）与 design-reviewer（5 项确认偏差）结论；按用户「不间断开发」连续修复并复验，本轮未提交。
- **Security 修复（`terminal/safeText.ts` 新增、`paste.ts`、`blockView.ts`、`session.ts`、`workspace.ts`、`BlocksPanel.tsx`、`PasteConfirm.tsx`）**：
  - 新增 `sanitizeInlineText`/`sanitizeMultilineText`/`isRerunAllowed`：剥离 C0/C1 控制、bidi 覆盖/隔离/行分隔符、零宽字符与 BOM（多行保留 Tab/LF；单行 Tab 转空格）。
  - 块卡标题/命令/输出预览、复制命令/输出、粘贴确认首行预览均使用净化文本；`pasteSummary` 首行扫描上限 8×120 字符后净化并截断。
  - 重跑不再直发：`workspace.rerunBlock` 校验 `canRerun` + `isRerunAllowed`，打开 `PasteConfirm` 重跑态展示净化后的完整命令（`confirmKind: "rerun"`、`rerunConfirmCommand`、`blocks.rerunConfirmTitle`/`Hint`/`Command`/`RerunConfirm`，Enter 确认/Esc 取消，确认前 Terminal `readOnly`）；`session.rerun` 再次校验仅接受单行可打印命令；多行或含控制/bidi/零宽字符的块 Rerun 按钮禁用。`canRerun` 仅为启用提示：OSC 133 无法证明前台进程空闲，确认作为授权门槛。
  - `workspace.pasteConfirmPanel` 统一承载粘贴/重跑确认，`confirmPaste` 按 `confirmKind` 分派（新增 `confirmRerun`），`cancelPaste`/`clearPasteConfirm` 清理两类 pending 与信号；取消时即使块抽屉仍开也归还终端焦点。
- **Design 修复（`ui/Button.tsx`、`ui/Menu.tsx`、`ui/IconButton.tsx`、`BlocksPanel.tsx`、`TerminalScreen.tsx`、`DESIGN.md`）**：
  - `Button` primary/danger 标签改用 `text-on-accent`（tokens.json `c-on-accent` 路径）。
  - `Menu` 弹层去掉写死的 Tailwind `ease-out`，使用 NSH 默认 `ease-between` 过渡并保留 `motion-reduce`；`DESIGN.md` motion inventory 更新。
  - 块卡间距对齐原型 `.blk-cmd`/`.blk-actions`：命令 `px-2.5 py-1.5`、动作行 `gap-1.5 px-2.5 pb-2`；`DESIGN.md` 收尾清单同步。
  - 工具栏块抽屉开关 `IconButton` 支持 `selected`（透传 `nsh/base` Button），打开时 label 切换为 `blocks.close`，屏幕阅读器可感知开合态。
  - `crt.ts` 34 个 HEX 与 tokens.json 唯一源问题：`app/theme.json` 仅含 light/dark，CRT 调色板作为 theme-data 镜像手写并已有 `Crt.test.tsx` 约束（`term === ansi-0`、槽位互异、关键色值），在 `DESIGN.md` 后续项记录待 token 生成器纳入 app 主题数据。
- **测试与验证**：新增/更新 `BlockView.test.tsx`（净化与 `isRerunAllowed` + 粘贴首行净化 2 项）、`BlocksUi.test.tsx`（重跑确认流程、伪造 bidi/零宽/多行块净化与禁用 1 项）、`PasteConfirmUi.test.tsx`（粘贴首行净化 1 项）；`nsh check` 通过；`nsh build` 无 warning（183.1 KB js / 411.9 KB bytecode / 11 assets）；`nsh test` **96 项（95 通过 + 1 跳过 release 延迟基准；11 Rust + 85 TS，15.5s）**通过。
- **截图**：块卡间距改动为可见变化，已重拍并查看 `docs/screenshots/current-blocks.png`；其余 9 张不受影响（Button 标签颜色值未变、Menu 缓动仅动效、抽屉开关视觉态不变）。
- **文档同步**：`app/DESIGN.md`（组件表、工具栏、块卡、净化/重跑确认、粘贴确认共用浮层、motion inventory、收尾清单、后续项）、`app/README.md`（结构 `safeText.ts`、96 项、粘贴/块卡/重跑/净化说明）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、本文件。
- **残余 / 后续**：块重跑仍无法从 OSC 133 证明前台进程空闲（已由确认门槛覆盖）；复制净化后文本会去掉不可见字符/统一 CRLF；`crt.ts` 调色板仍需手工与 tokens.json 同步；code-reviewer 与 perf-reviewer 仍需重试复审。

## 2026-12-28 — 🖥️ M2 Alpha B 特性 19：CRT 主题族与光标规格收口（身份槽光标/原生 blink + 边界审计）

- **触发 / 用户要求**：按用户「不间断开发里程碑」连续推进 M2 Alpha B；特性 13 后完成特性 19，本轮未提交。
- **审计结论（能力边界）**：
  - 设计规格 §7.3 要求 CRT 主题族重映射三层——chrome（`c-primary`/`c-brand`/扫描线质感）、`bg-term`、ANSI 0–15；`tokens.json`/`tokens.css` v1.10 仅定义 amber/ice 的 `bg-term` 与 ANSI 0–15，chrome 只有 `$value`/`$light`，扫描线质感属特性 23。应用继续只重映射 `term` + ANSI 0–15（`term === ansi-0`，256/24-bit 直通不重映射），chrome 重映射与扫描线记为设计权威后续项（不编造颜色，light 对比度需 token 裁决）。
  - NSH `TerminalProps` 仅暴露 `cursorBlink`、`cursorClass`、`cursorStyle`（单一光标外观：聚焦前景块/非聚焦描边；无光标形状 bar/underline/block API，无自定义 keyframe 动画钩子）；`cursorBlink` 在 reduced motion 下由 NSH 自动关闭。设置行为页的光标样式三段与数据模型 `Theme.cursor_anim` 的自定义动画推迟，当前主题族以身份槽配色 + 原生 blink 覆盖「光标动画」。
- **代码（`app/terminal/crt.ts`、`app/terminal/TerminalScreen.tsx`）**：
  - 导出 `CrtColorTheme`、`CrtPalette`、`CrtCursorSpec`；新增 `crtThemeOverrides(theme)`（phosphor 返回 `{}`，amber/ice 返回 `term` + `ansi-0..15`，`term === ansi-0`；`buildTheme` 复用）；新增 `crtCursorSpec(theme)`（`slot`/`className`/`blink`：phosphor `ansi-2`、amber `ansi-3`、ice `ansi-6`，`blink: true`）。
  - `TerminalScreen` 移除内联 `cursorBase` 条件分支，改为 `cursorSpec = computed(() => crtCursorSpec(theme()))` 并传给 `TerminalPane`（`cursorSpec` accessor → `cursorClass` + `cursorBlink`；非焦点仍 `opacity-35`）。
- **测试（`app/terminal/Crt.test.tsx` 新增 2 项）**：三主题身份槽/class/blink；amber/ice 调色板 16 槽、互不重复、`#RRGGBB`、`term === ansi-0`、覆盖表 17 键逐项对应，以及 amber `#0F0D08`/`ansi-3 #FFB000`、ice `#080D11`/`ansi-6 #6FE3F5`、phosphor 覆盖为空。`nsh check` 通过；`nsh build` 无 warning（178.2 KB js / 401.7 KB bytecode / 11 assets）；`nsh test` **92 项（91 通过 + 1 跳过 release 延迟基准）**；既有 `Settings.test.tsx` 继续验证三主题实际终端底色/ANSI 颜色切换。
- **截图**：本轮无可见界面改动（主题切换、身份槽光标与 amber/ice 图此前已刷新），`docs/screenshots/` 10 张保持当前版本一致。
- **文档同步**：`app/DESIGN.md`（主题族边界、motion inventory 光标行、后续项 chrome 重映射与光标形状/动画）、`app/README.md`（新增「CRT 主题族与光标」章节、结构、92 项）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`。
- **残余 / 后续**：chrome（`c-primary`/`c-brand`）amber/ice token 与扫描线（特性 23）；NSH 光标形状/自定义动画（设置行为页三段、`cursor_anim`）；主题试穿全屏 cover 与设置页（后续 UI 特性）；M2 改动待用户确认提交。

## 2026-12-28 — 🧱 M2 Alpha B 特性 13：命令块抽屉（块卡/复制/重跑/解释入口）与多行粘贴确认浮层

- **触发 / 用户要求**：按用户「不间断开发里程碑」连续推进 M2 Alpha B；在特性 11 后完成特性 13 命令块 UI 与粘贴保护，本轮未提交。
- **能力边界与设计裁决**：NSH `Terminal` 为单一网格（无逐 cell 访问/回放 API），设计规格 §4 的网格内块流暂不能替换终端；实现为每窗格可开关的覆盖式「命令块抽屉」（工具栏 `blocks` 图标 `blocks-toggle-<panel>`、Esc/关闭按钮，不抢终端键盘焦点），块卡沿用原型 `.block`/`.blk-*` 结构与 `--term-*` token。偏差与残余记入 `app/DESIGN.md`（抽屉 vs §4 完整块流、抽屉/遮罩无原型 token、无 `-webkit-line-clamp` 改用 TS 2 行/240 字符截断、平台直接粘贴事件无 `onPaste` 可拦截、重跑保留 prompt 已有半截输入）。
- **纯逻辑（`app/terminal/blockView.ts` 新增、`app/terminal/paste.ts` 追加）**：
  - `blockView.ts`：`blockDot`/`blockDotClass`（running→warning、done 退出码 0→success/非 0→danger/未知→ink-3、其他→idle）、`blockTitle`（首行前两词、32 字符截断 `…`、空回退）、`blockOutputPreview`（前 2 行、240 字符上限、`…`）、`formatBlockDuration`/`blockDuration`（`340ms`/`1.2s`/`1m 5s`）、`isBlockFailure`。
  - `paste.ts`：`needsPasteConfirmation`（含 `\r`/`\n` 即需确认）、`pasteSummary`（行数含 CRLF/CR/尾换行计空行；首行截断 `MAX_PASTE_PREVIEW_CHARS=120`；行数扫描上限 1 MiB）。
- **块存储/会话（`blocks.ts`、`session.ts`）**：
  - `BlockStore` 增加 `revision`（每次变更递增、纯文本外部输出不递增）、`recentBlocks(limit)`（只物化最新 N 块，不构建全量缓存）、`activeState`（免物化全文）、`invalidate()` 统一清缓存并递增 revision。
  - `TerminalSession`：`blocksRevision` signal（80ms 节流，`pumpOutput` 有输出时调度，`dispose`/`fail` 清理定时器）；`pasteText(text)`（替换原 `pasteFromClipboard`，走 `encodePaste` 括号模式）；`recentBlocks(limit)`；`canRerun()`（shell running 且活动块非 running）；`rerun(command)`（trim 后 `encodePaste(trimmed, bracketed) + "\r"`）。
- **工作区（`terminal/workspace.ts`）**：新增 `blocksPanel`、`pasteConfirmPanel`、`pasteConfirmLines`、`pasteConfirmFirstLine` signals 与 `pendingPaste`；`toggleBlocksPanel`/`closeBlocksPanel(returnFocus)`（归还终端焦点）、`copyText`、`rerunBlock(panelId, command)`（成功后关闭抽屉）、`requestPaste(panelId?)`（读剪贴板；单行直接 `pasteText`；含换行填充摘要并开确认层）、`confirmPaste`、`cancelPaste(returnFocus)`、`clearPasteConfirm`；`newTab`/`split`/`closePanel`/`focusPanel`/`forgetPanel`/`dispose` 关闭异面板抽屉与确认层，`openSearch` 关闭两者，`toggleBlocksPanel` 关闭搜索与确认层。
- **界面（`BlocksPanel.tsx`、`PasteConfirm.tsx` 新增；`TerminalScreen.tsx`、`ui/Button.tsx`、`ui/Icon.tsx`）**：
  - `BlocksPanel`：`absolute top-2 right-3 bottom-2`（compact `left-3`，regular `w-[380px]`），`bg-elevated` + `sep-strong` + `r-input` + `p-2`；头部 `blocks.title` + 计数 + 关闭 `IconButton sm`；空态 `blocks.empty`；`Scroll` + `Each` 按 block id 渲染最近 50 个 running/done 块并滚动跟随末尾；`escape` 关闭（`when:"always", overFocused`）。块卡：头部状态点/短标题/meta（Running 或 `exit N · 耗时`）、完整命令、输出预览、Copy/Copy output/Rerun/Explain failure（`copy`/`rerun`/`sparkles` 图标），失败块 Explain 切换 `blocks.aiUnavailable` 引导文案；`showExplain` 为卡内 signal（`Each` 行稳定）。
  - `PasteConfirm`：`absolute inset-0` 居中、`token("term")` 0.45 遮罩、`role="alertdialog"` 卡片（`w-[420px] max-w-full`、`bg-elevated`、`sep-strong`、`r-btn`、`p-3`）、标题、行数、首行预览盒、Cancel/Paste；`escape` 取消、`enter` 确认（`when:"always", overFocused`）。
  - `TerminalScreen`：条件 `mod+v` 绑定（搜索打开时不安装）；`Terminal readOnly={pasteConfirmPanel() === panelId}`；右键 `onContextMenu` 改走 `requestPaste`；按窗格渲染 `BlocksPanel`/`PasteConfirm`；工具栏新增 `blocks-toggle-${tab.panel}` 按钮（打开时 `secondary`）。
  - `ui/Button.tsx` 新增 `term-ghost`（`term-ink` 标签、透明底、hover `term-elev`）与 `term-brand`（`brand` 标签、`brand-tint` 底）variant；`ui/Icon.tsx` 新增 `blocks`/`copy`/`rerun`/`sparkles`；新增 4 个 SVG（24 网格、stroke 2、`#000` 经 tint）。
  - `locales/app.yml` 新增 `blocks.*`（14 key）与 `paste.*`（5 key），en/zh-CN。
- **既有测试适配**：`Clipboard.test.tsx` 两项右键多行剪贴板改为先等待确认浮层（验证行数/首行）再点「粘贴」，随后断言括号粘贴/立即执行；`app.paste("label:Terminal", ...)` 段落保留（平台直接粘贴事件绕过确认，作为能力边界）。
- **测试与验证（Linux 无头，`app/`）**：
  - `Blocks.test.tsx` 追加 1 项（revision/activeState/recentBlocks 及纯文本不递增、limit<=0/超量）；新增 `BlockView.test.tsx` 4 项（blockTitle/blockOutputPreview/状态·耗时·失败判定/needsPasteConfirmation+pasteSummary）；新增 `BlocksUi.test.tsx` 3 项（抽屉空态、注入 OSC 133 块卡 ok/err、复制命令与输出到剪贴板、Explain 引导态、Rerun 执行并关闭；running 块 meta/Rerun `enabled=false`、D 后 enabled 且重跑、Esc 关闭逐键输入焦点归还；zh-CN 文案、分屏关闭旧抽屉/新窗格隔离、切换焦点关闭、与搜索互斥、compact 560 抽屉不越界）；新增 `PasteConfirmUi.test.tsx` 3 项（多行 `mod+v` 显示 3 行与首行、Esc 取消无粘贴、再开 Enter 确认插入但未执行、Enter 运行两行；zh-CN 右键确认、取消/确认按钮、compact 卡片在窗内；单行直接粘贴无确认）。
  - `nsh check` 通过；`nsh build` 无 warning（177.6 KB js / 401.0 KB bytecode / 11 assets）；`nsh test` **90 项（89 通过 + 1 跳过 release 延迟基准；11 Rust + 79 TS，15.4s）**通过；延迟基线 `echo_p50=0.274ms echo_p99=1.161ms command_p50=0.622ms command_p99=1.576ms chunk_p50=0.247ms chunk_p99=0.259ms chunk64_p50=3.716ms chunk64_p99=3.919ms block_p50=1.762ms block_p99=1.980ms`。
  - `docs/screenshots/` 刷新为 **10 张**（新增 `current-blocks.png`：注入 5 个伪造 OSC 133 块的抽屉；`current-paste-confirm.png`：3 行剪贴板确认浮层；此前 8 张重采因工具栏新增 blocks 按钮），由 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 生成（4m30s + 两次重拍，其中块图 2m07s 超时放宽到 300s）并查看核对；`Capture.test.tsx` 新增 `fakeBlock` 帮助函数与两测试；`docs/screenshots/README.md`、`app/README.md`、`app/DESIGN.md`（新章节、组件表、图标、motion inventory、收尾清单、偏差）、`docs/STATUS.md`、`docs/gtd/next-actions.md`、本文件同步。
- **残余 / 后续**：块抽屉不是 §4 网格内块流；块历史/块详情页、活动栏、输入区、AI 解释真实回答待后续；平台直接粘贴事件无 `onPaste` 无法拦截；重跑附加在已有输入后；`pasteSummary` 1 MiB 扫描上限为下界；reviewer：feature 10+11 后的 code-reviewer 重试仍 API EOF，design/perf/security 尚未拿到结论（按用户指示继续重试），特性 13 完成后需一并复审 code/perf/design/security。

## 2026-12-28 — 🔍 M2 Alpha B 特性 11：回滚搜索（`Ctrl+F` 浮层、快照命中、Aa/.*、状态条同步与焦点归还）

- **触发 / 用户要求**：按用户「不间断开发里程碑」连续推进 M2 Alpha B；在特性 10 标签+分屏后完成特性 11 回滚搜索，本轮未提交。
- **能力边界与设计裁决**：NSH `TerminalRef` 仅暴露 `text()`（回滚+屏幕行文本快照），无逐 cell 样式、网格内高亮、当前命中描边或滚动定位 API；采用快照搜索 + 窗格右上浮层 + 当前命中行预览（1-based 行号 + 窗口化行文本）+ 状态栏同步计数。定位按设计规格 §4.1 文字「流区右上」实现（HTML 原型 `terminal-search.html` 为底部右，冲突已记入 `DESIGN.md` 偏差）；浮层边框沿用 `sep-strong`（同 `Menu`）、无阴影（原型 brand 40% 边框与 shadow 无 token）、输入框圆角 `r-seg`（10px，原型 8px 无 token 步进）。
- **搜索纯逻辑（`app/terminal/search.ts`，上轮已完成并沿用）**：`findMatches`/`escapeLiteral`/`stepMatch`/`matchPreview`；普通查询转义元字符、正则模式直跑；大小写开关；跳过零宽匹配；无效正则返回 `invalid`；上限 `MAX_QUERY_CHARS=128`、`MAX_MATCHES=1000`、`MAX_SEARCH_LINE_CHARS=16*1024`、`MAX_SEARCH_TEXT_CHARS=2*1024*1024`、`PREVIEW_CONTEXT=48`；`Search.test.tsx` 7 项。
- **会话与状态（`app/terminal/session.ts`、`app/terminal/workspace.ts`）**：
  - `TerminalSession.text(panelId)` 读取该视图 `TerminalRef.text()` 快照（stopped/无视图/异常返回空串）。
  - `TerminalWorkspace` 新增搜索 signals（`searchPanel`/`searchQuery`/`searchCaseSensitive`/`searchRegex`/`searchIndex`/`searchTotal`/`searchInvalid`/`searchTruncated`/`searchPreview`/`searchLineNumber`/`searchFocusTick`）与方法：`openSearch`（同面板重复触发 bump tick + 刷新；异面板切到新面板，清空查询/档位/结果）、`setSearchQuery`（clamp 128，空串立即刷新，否则 60ms 防抖）、`toggleSearchCase`、`toggleSearchRegex`（立即刷新）、`nextSearch(±1)`（`stepMatch` 环绕）、`closeSearch(returnFocus=true)`（清状态并 `session.focus(panel)` 归还终端焦点）、`refreshSearch`（`searchSeq` 防过期异步结果）。
  - 关闭时机：切换焦点窗格、新建标签、分屏、关闭面板、`forgetPanel`、`dispose` 时关闭并重置搜索；`focusPanel` 对搜索打开的面板不再 `session.focus`，防止输入框失焦；`TerminalPane.onLayout` 在该窗格搜索打开时跳过聚焦。
  - `TerminalScreen.tsx`：绑定 `mod+f`（`when:"always", overFocused`）；`searchStatus` computed 供 `StatusBar` 显示 `n/N · Enter next`（截断 `+`/无匹配/正则无效）；在焦点描边 `<If>` 后按窗格渲染 `SearchOverlay`；`SessionTab` 图标 13→14 对齐 DESIGN 最小 14px 规则。
- **界面（`app/terminal/SearchOverlay.tsx`、`app/ui/TextField.tsx`、`app/ui/StatusBar.tsx`）**：
  - 新增 `ui/TextField.tsx`：封装 `nsh/base` `Input`（`InputRef` 从 `nsh` 导入——`nsh/base` 类型未重导出），`control-sm` 高、`r-seg`、`fill-input`、前置图标、`autoFocus`/`maxLength`/`onSubmit`。
  - `SearchOverlay`：绝对定位 `top-2 right-3`（compact 加 `left-3`）；输入框 + 计数 + `Aa`/`.*` 切换 `Button`（选中 `primary`+`selected`，accessibilityLabel 本地化）+ 上一处/下一处/关闭 `IconButton`（`chevron-up`/`chevron-down`/`close`，无命中时导航禁用）；查询非空显示预览行（无效正则 `danger-text`/无匹配 `ink-3`/`Line N` + `matchPreview` mono truncate max 360pt）；effect 在挂载与 `searchFocusTick` 变化时聚焦并选中查询；Esc 关闭、Shift+Enter 上一处绑定 `when:"always", overFocused`。
  - `StatusBar`：新增可选 `search?: SearchStatus`，查询非空时在左侧 PID 后显示 `role="status" accessibilityLiveRegion="polite"` 计数/无匹配/无效正则（en/zh-CN）。
  - `locales/app.yml` 新增 `search.*`（en/zh-CN）；新增 `assets/icons/{search,chevron-up,chevron-down}.svg`（24 网格、stroke 2、`#000` 经 `Icon` 着色）。
- **测试与验证（Linux 无头，`app/`）**：
  - 新增 `SearchUi.test.tsx` 3 项：① `Ctrl+F` 搜索、Enter/Shift+Enter/按钮导航与环绕、`Aa` 大小写、状态条同步、Esc 关闭并逐键输入 `echo ok` 验证焦点归还终端；② 正则模式、无效正则提示与清空查询清除预览/状态、无匹配、关闭按钮；③ zh-CN 文案与 `搜索 1/1 · Enter 下一处`、分屏后旧搜索关闭且新窗格只搜自身会话、compact 560 宽浮层不越界。
  - `nsh check` 通过；`nsh build` 无 warning；`nsh test` **79 项（78 通过 + 1 跳过 release 延迟基准；11 Rust + 68 TS）**通过；延迟基线 `echo_p50=0.265ms echo_p99=1.391ms command_p50=0.640ms command_p99=1.908ms chunk_p50=0.246ms chunk_p99=0.284ms chunk64_p50=3.753ms chunk64_p99=4.352ms block_p50=1.753ms block_p99=1.897ms`。
  - `docs/screenshots/` 刷新为 **8 张**（新增 `current-search.png`：light en-US，三条 `healthcheck ok`，`Ctrl+F` 输入 `healthcheck` → `1/3`、`Line 2` 预览、状态条 `Search 1/3 · Enter next`；其余 7 张因 tab 图标 14 重采），由 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 生成（3 tests passed，约 2m46s）并查看核对；`docs/screenshots/README.md`、`app/README.md`、`app/DESIGN.md` 同步（DESIGN 含 TextField 组件行、搜索章节、motion inventory、收尾清单与 4 条设计偏差）。
- **残余 / 后续**：未做网格内高亮/滚动定位、流式输出期间实时刷新命中、移动端入口、跨打开保持选项、RTL 专项；搜索为快照语义；feature 10+11 后 reviewer（design/code/perf/security）待重跑（此前均因 API EOF/连接重置失败）；M2 后续命令块 UI、特性 19。

## 2026-12-28 — ✂️ M2 Alpha B 特性 10：标签 + 分屏（DockArea 多窗格、会话镜像与合并）

- **触发 / 用户要求**：按用户「不间断开发里程碑」连续推进 M2 Alpha B；在分支 `feat/m2-alpha-b` 完成特性 10（标签 + 分屏），本轮未提交。
- **布局与会话模型**：
  - 新增 `app/terminal/layout.ts`：`DockAreaLayout` 纯函数操作（`insertTab`、`splitPanel`、`removePanel`、`mergeGroupIntoNeighbor`、`nextActiveAfterRemoval`、`selectPanel`、`paneRects`、`focusDirection`、`groupCount`/`allPanels`/`findGroup`/`firstPanel`）。
  - 新增 `app/terminal/session.ts` `TerminalSession`：一个会话拥有单 PTY + `OutputPipeline` + 状态 signals（status/pid/cols/rows/title/exitCode/error），多个 `TerminalRef` 视图通过 `attach`/`detach` 共享；输入任一视图都进同一 PTY，焦点视图尺寸驱动 PTY；`detach` 最后视图不销毁（由 workspace 决定），无引用后 `dispose()`。
  - 新增 `app/terminal/workspace.ts` `TerminalWorkspace`：维护受控 `DockArea` 布局、焦点 panel、panel→session 映射；`newTab`/`split(anchor, direction, mirror)`/`closePanel`/`closeFocusedPane`/`closePane`（单组关闭标签、多组将标签合并入相邻组并保留会话）/`selectPanel`/`selectTabIndex`/`cycleTab`/`focusPane`/`focusPanel`/`handleLayoutChange`（超过 `MAX_PANES = 4` 拒绝并回设）/`handlePanelActive`/`handlePanelRemove`/`dispose`；关闭最后一个面板自动新建会话。
- **界面（`app/terminal/TerminalScreen.tsx`）**：
  - 接入 `nsh/base` `DockArea`（受控 `layout`、`renderPanel` 按 panel key 保留状态、`renderTab`、`renderToolbar`、`onLayoutChange`/`onPanelActiveChange`/`onPanelRemove`）；每窗格独立终端，`TerminalPane` 用 `Surface absolute inset-0` + `selectable` 选区复制 + 右键聚焦并粘贴；聚焦面板显示 1.5px `brand` 内描边（55%，`pointerEvents: "none"`），非焦点光标 `opacity-35`；`onFocusIn` 同步焦点；仅聚焦且尺寸 >0 时取终端焦点并驱动 resize。
  - 标签条：`tabstrip-h` 38px；`SessionTab` 含 `Icon terminal`、截断标题（OSC 标题或 `terminal.label`）、序号 1..9、镜像 chip（`tabs.mirrored`）；`PaneToolbar` 为 `+` 新建标签 + 分屏 `Menu`（向右/向下分屏、向右/向下镜像、关闭窗格；达到 4 窗格时禁用分屏/镜像；`keymap.label` 显示快捷键）。
  - 快捷键：`mod+t`、`mod+\`、`mod+shift+\`、`mod+w`、`ctrl+tab`/`ctrl+shift+tab` 静态绑定；`alt+方向键`（仅多窗格）与 `alt+1..9`（仅多标签）动态 effect 绑定并在清理时解绑。所有绑定显式 `{ when: "always", overFocused: true }`——NSH `keymap` 默认 `when: "auto"` 会对 `edits_text()` 的按键（alt+数字、alt+方向、ctrl+tab 等）在终端文本输入聚焦时跳过，这是本轮排查的核心坑。
  - `revealFocusedSoon()` 在布局提交后（`setTimeout(..., 0)`）调用 `dock.selectPanel(focusedPanel)`，保证 compact（<600pt 单组显示）跟随焦点窗格；拉宽恢复完整分屏。
  - `TitleBar` 副标题改为焦点会话标题；`StatusBar` 读取焦点会话状态。
- **图标 / 组件 / i18n**：新增 `assets/icons/{plus,split,close}.svg`（24 网格、stroke 2、round cap/join、`#000` + `Icon` tint）、`app/ui/Menu.tsx`（`Menu`/`MenuIconTrigger`/`MenuItem`/`MenuSeparator` 封装）；`locales/app.yml` 新增 `tabs.*`（en / zh-CN）并全部经 `t()`。
- **测试与验证（Linux 无头，`app/`）**：
  - 新增 `app/terminal/Workspace.test.tsx` 6 项：新标签/切换/关闭保留其他会话（`alt+1`/`alt+2`/`ctrl+tab`/`mod+w`）、`+` 按窗格加标签、分屏 + `alt+left` + 关闭合并（会话与输出保留、标签数 3、合并后继续运行）、镜像生命周期（Mirrored chip ×2、输入/输出同步、合并后仍同步、关闭镜像标签保留会话）、向下分屏 + 4 窗格上限（菜单项 disabled）、zh-CN 文案 + compact 560 宽单窗格与恢复 2 窗格。
  - `nsh check` 通过；`nsh build` 无 warning；`nsh test` **69 项（68 通过 + 1 跳过 release 延迟基准；11 Rust + 58 TS）**通过；延迟基线 `echo_p50=0.278ms echo_p99=1.162ms command_p50=0.665ms command_p99=1.357ms chunk_p50=0.249ms chunk_p99=0.273ms chunk64_p50=3.782ms chunk64_p99=4.741ms block_p50=1.769ms block_p99=1.953ms`。
  - 测试引擎边界：行为测试必须用默认 `nsh test`（headless QuickJS）；`--target linux --headless` 的真实 GTK 宿主的 `app.type` 会对 Terminal 1pt sink 报 covered（HEAD 旧实现同样复现，非回归），故截图脚本用 `keyboard.press` 逐键输入；截图脚本抽出 `CLEAN_PROMPT`/`cleanPrompt()`，每个新窗格先清理为 `scanline$` prompt / `Scanline` 标题。
  - `docs/screenshots/` 刷新为 **7 张**（新增 `current-split.png`：左窗格 2 标签、右窗格 1 标签、焦点描边、分隔线；其余 6 张重采），由 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless` 生成（2 tests passed，约 2m15s）并逐张查看；`docs/screenshots/README.md`、`app/README.md`、`app/DESIGN.md` 同步。
- **推迟项（记录在 DESIGN.md/README.md）**：窗格交换/移入标签/最佳适配/调整模式、拖拽标签与窗格、`Ctrl+A` 前缀序列、类型菜单、agent 分屏入口、`Ctrl+K` chip、输入区/块流、粘贴确认、异步进度。
- **残余 / 后续**：mirror 新视图只同步实时输出、不回放历史（NSH Terminal 无回放 API）；feature 10 后待跑 reviewer（design/code/perf/security）；M2 后续特性 11 回滚搜索、命令块 UI、特性 19。

## 2026-12-28 — 🧩 M2 Alpha B 第一片：命令块核心适配层、bash OSC 133 集成与安全强化

- **触发 / 用户要求**：M1 P0 合并 push 后按用户「不间断开发里程碑」进入 M2 Alpha B（分支 `feat/m2-alpha-b`）；先落特性 12 命令块核心适配层与 bash OSC 133 集成，并按 security-reviewer 结论加固；本轮未提交。
- **命令块适配层（`app/terminal/blocks.ts`）**：
  - `Osc133Parser` 流式解析 A/B/C/D（BEL 与 ST 终止、CAN/SUB 中止、OSC 4096 / CSI 256 上限、DCS/SOS/PM/APC 消费、ESC intermediate 丢弃、其他 OSC 不回显文本），跨 chunk 重组。
  - `BlockStore`：状态机 `prompt → command → running → done`；`D` 在 prompt 阶段（提示符未结束）忽略、`C` 重复忽略、`A` 终结未完块（exitCode `null`）；退出码仅接受 1–3 位十进制且 0–255，其余回 0；`maxBlocks` 默认 1000、每字段 `maxTextChars` 256 KiB、会话总预算 `maxTotalChars` 4 MiB（超预算淘汰最旧块，不淘汰当前块）；`normalizeField` 统一 `\r\n`/`\r` 归一并同步预算计数。
  - SECURITY 注释：OSC 133 是带内不可信协议，块仅是不可信显示提示，不得作为审批/审计/执行决策证据。`buildBlockContext` 当前块优先 + 最近 N 块，输出与 command 均按上限裁剪（默认 2000 字符），每项显式 `untrusted: true`。
  - `pump.ts` `OutputPipeline` 统一 `TextDecoder`（流式、保留 BOM）+ `PasteModeTracker` + `BlockStore`，`TerminalScreen` 与 `LatencyFixture` 共用，避免基准与生产管线漂移。
- **bash OSC 133 集成与原生安全写 rc（`app/terminal/shell.ts`、`app/ext/scanline-native/src/shell.rs`、`lib.rs`、`app/nsh.json`）**：
  - `BASH_INTEGRATION_RC` 加载用户 `.bashrc`、保留用户 `PROMPT_COMMAND`，安装 A/B/C/D 标记；`prepareShell()` 在数据目录可用时以 `/bin/bash --rcfile <rc> -i` 启动，否则回退 `/bin/bash -l`（zsh/PowerShell 暂未集成，终端仍可用）。
  - `ShellIntegration.writeBashRc(script)`（Rust nshm）经 `nsh_core::data_dir()` 写 `<dataDir>/shell-integration/bash.rc`：目录 0700（拒 symlink/非目录/非本用户；过宽权限收紧 0700）、隐藏临时文件 `create_new` + 0600 + `fsync` + 原子 rename、失败清理临时文件；无 dataDir 返回 `null`。TSX 不再需要 `fs.write`，`nsh.json` 恢复为仅 `fs.read: ["${dataDir}"]`；Rust 单测 3 项（原子写入/权限、拒 symlink 目录、收紧 group-writable 目录）。
- **security-reviewer 结论处理**：① `fs.write` 过宽 → 移到 Rust 原生 `ShellIntegration` 并移除 `fs.write`；② OSC 133 不可信 → 状态机校验、退出码范围、`untrusted: true`、command 裁剪与 SECURITY 注释（会话不可猜测 nonce 未做，列为残余）；③ 无会话内存预算 → 4 MiB 总预算 + 淘汰最旧块；④ rc 权限/symlink → 0700/0600 + `O_EXCL` + 拒 symlink/属主检查；⑤ 测试 fixture 共享 `/tmp` HOME → bash 自建随机 0700 私有 HOME + rc；⑥ 块输出全量保存且 AI 上下文未脱敏 → 已注释/文档登记为 AI 特性接入前待办。
- **M1 P0 遗留 perf/design 修复**：
  - `terminal/paste.ts`：`PasteModeTracker` ground 态用正则一次跳过普通文本（不再逐 UTF-16 码元跑状态机）；`encodePaste` 单遍构建；语义与测试不变（9 项通过）。
  - `settings/runtime.ts`：主题值未变时跳过 `setTheme`（编辑字体/scrollback 不重建全站主题）。
  - `TerminalScreen.tsx`：标题清理最多扫描 1024 码点并跳过冗余 signal 写入；光标颜色改随主题身份槽（phosphor `ansi-2` / amber `ansi-3` / ice `ansi-6`，`cursorClass` computed）；接入 `prepareShell` 与 `OutputPipeline`。
  - `pty.rs` 新增 `large_output_streams_without_deadlock`（8 MiB `/dev/zero` 流式读取、分块 ≤ `READ_CHUNK`、30s 超时）；`LatencyFixture.tsx`/`Latency.test.tsx` 改为 p50/p99 聚合（1000 echo / 200 command / 40×4 KiB chunk 样本，含 warmup），门禁 echo p50<3ms/p99<15ms、command p50<6ms/p99<25ms、chunk p50<6ms/p99<25ms；实测 echo_p50=0.284ms/p99=1.321ms、command_p50=0.805ms/p99=1.504ms、chunk_p50=3.419ms/p99=4.228ms。
- **测试与验证（Linux 无头，`app/`）**：
  - `nsh check`（scanline-native 构建 + TS 0 错误）、`nsh build`（82.1 KB js / 152.5 KB bytecode / 1 asset，无 warning）通过。
  - `nsh test`：**60 项（59 通过 + 1 跳过 release 延迟基准；11 Rust + 48 TS）**通过；新增 `Blocks.test.tsx` 11 项（含真实 bash OSC 133 端到端：prompt/command/output/exit 0/42、ANSI 清洗、Unicode 分片、预算/总字符上限、退出码与状态校验、AI 上下文裁剪与 `untrusted`）。
- **残余 / 后续**：OSC 133 块仍为不可信显示提示（nonce/脱敏待 AI 接入前）；zsh/PowerShell 集成、块 UI/标签分屏/回滚搜索/CRT 主题族余项待 M2 后续；code/perf reviewer 复审进行中。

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
