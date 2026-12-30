# 状态看板（STATUS）

> 只保留当前状态快照：当前阶段 / 里程碑基线 / 健康度与风险 / 当前焦点。
> **不设「下一步候选」、不复述待办、不写变更流水**——待办见 [gtd/next-actions.md](gtd/next-actions.md)，变更流水见 [changelog.md](changelog.md)，会话交接见 [handoff/current.md](handoff/current.md)。更新时覆盖改写，不追加历史。

## 当前阶段

- **设计阶段基本完成**：`scanline-uiux/src/` 已到设计规格 v1.10（54 个 HTML 轨页面原型 + `index.html` 图集 + `design_spec.md` + `tokens.json` + 组件层）；文档调研与路线图已就位。
- **架构方向已定案**：NSH 官方能力优先（内置 `Terminal` 模拟器、`nsh/base` / `nsh/desktop`）+ 全插件化（[ADR 0001](decisions/0001-plugin-architecture.md)）。
- **开发环境**：当前开发机为 Linux 无头环境，开发期以 Linux 为 target（2026-12-30 用户确认）；日常以 headless / GTK Xvfb / web 快反馈；Windows 真机实测（ConPTY、DirectWrite、性能、目标宿主行为）延后到发布前再议（2026-12-27 用户裁决，见 [gtd/waiting.md](gtd/waiting.md)），不阻塞当前开发（见 [dev-loop skill](../.claude/skills/dev-loop/SKILL.md)）。
- **实现进度**：M1 终端壳层第一片、M2 Alpha B、M3 Alpha C「AI surfaces」（特性 13–17）与 M4 Beta 特性 20「信任基础设施」已合入 `main`（`35135e5`）；M4 Beta 特性 21「Agent 分屏（仅承载第三方 agent）」、特性 23「CRT 扫描线滤镜」、活动栏/块历史/设置/主机库视图与 M4 第二步平台铺开（Web target 接缝、Android 移动容器 §7.6 TSX 可验证容器）已完成实现与全量门禁（提交推送 `main`）；M4 特性 29「微内核 + 全插件化」首批宿主内核已落地 `main`：
  - **信任规则与影响分析**（`terminal/trust.ts`）：规则校验（空/超长 200/不可见字符/非法正则/嵌套量词或重叠量化交替 ReDoS 结构）、正则 LRU 缓存（容量 ≥ `MAX_RULES`）、`matchTrustRule`（global + 当前 workspace 的 terminal 规则，按列表顺序；命令匹配上限 1024 字符）、`allowlistPatternForCommand`（锚定转义精确匹配）、`isWideMatchPattern` 宽匹配警示、`analyzeCommand` 11 类影响（force-push/recursive-delete/reset-hard/privilege/chmod-recursive/raw-disk/format/overwrite-file/pipe-shell/force-kill/generic）与不可逆判定、`parseRules/serializeRules`（只持久化 global）、`parseAudit/serializeAudit`/`boundAuditEvent`（审计字段按 512/160 字符截断，200 条最长事件 < 512 KiB）。
  - **审批门控与白名单**（`workspace.ts`）：`requestApproval` 命中白名单即执行并记 `rule-hit`，否则打开审批浮层阻塞执行（终端输出仍可见）；`resolveApproval` 三选（allow / allowlist / deny，Esc 记为 deny）均落审计；白名单可新增/编辑/删除/恢复默认/导出（仅全局规则），allowlist toast 可跳转规则视图；规则与审计经 `TrustPersistence` debounce 300ms 写入并在 `dispose` flush。
  - **原生持久化**（`ext/scanline-native/src/trust.rs`、`fs_private.rs`）：`TrustStore.read/write` 存 `<dataDir>/trust/<name>.json`；`write` 为 `async fn` + `blocking` 移出引擎线程；名称白名单、512 KiB 上限、0700/0600、`O_EXCL` 临时文件 + fsync + 原子 rename、拒绝符号链接/异主/非普通文件；读取错误回退默认，下次写入原子替换。
  - **信任 UI**（`ApprovalOverlay.tsx` / `TrustRules.tsx` / `BlockDetail.tsx` / `TrustToast.tsx`）：审批浮层（`w-[560px]`/compact 全宽、红头 danger 12%、来源/命令/影响预览、三选按钮、note、`role="alertdialog"`）；规则 push 视图（44px 头 + Back/标题/⋯、引导条、规则行 pattern/meta/命中 chip/宽匹配警示、新增/编辑实时校验、命中记录展开、导出/恢复默认）；块详情 push 视图（元数据 chips、命令、输出全文、块级 AI 解释、审计时间线、对象菜单 star/copy/export/delete）；toast（allowlist/export/restore，带 Manage rules）；状态条显示审批中与视图标题。
  - **块模型**（`blocks.ts` / `session.ts`）：`CommandBlock` 增加 `executedAt/origin/approval/aiExplain/starred`；`aiExplain.text` 裁剪至 6000 字符并计入块字符预算；`updateBlock`/`removeBlock`/`blockById`；`session.rerun` 携带 origin/approval；OSC 133 仍只作不可信显示提示，不作审批/执行权威。
  - **Agent 协议与状态（特性 21）**：`terminal/agent.ts`（五态 `idle/working/waiting-on-user/finished/failed`、OSC `9;4` 进度、OSC `1337;Scanline` `status/agent/step/ask/tokens` 解析与净化截断、tokens 按本机日累计且日上限 1e9）；块元数据 `progress`/`programStatus`；`session.reportProtocol` 主机 hook 通道（默认同步活跃块元数据；`ask` 仍过信任闸）；`Agent` 窗格（compact Esc 关闭、in-band 自报警示）/状态栏 Agent 段/Agent 活动板（去重 agents 计数）/标签五态角标与下缘进度条（`working` 无 9;4 回落 indeterminate，`reduceMotion()` 关脉冲）/块抽屉进度条与五态筛选；带内 `status/agent/step/tokens` 为不可信显示提示（可能与 host 状态混淆，ask 不依赖）。
  - **Agent 信任门控（特性 21）**：`ApprovalRequest.surface: "global" | "inline"` + `agentSessionId`；inline 仅限非不可逆且该会话窗格在打开的面板，危险命令或窗格关闭/切换升级 global；allow/allowlist/deny 结算 `settleAgentAsk` 并写审计；`requestAgentInstruction` 与协议 `ask` 均走 `requestApproval`；带内协议 `ask` 标记 `channel: "in-band"`，永不自动命中白名单（必须审批）、inline/global UI 显示「终端输出自报（不可信）」警示且审计记录渠道（含 refused deny），host hook 通道仍可按白名单放行；`hasGlobalApproval` 门控终端输入/导航/浮层，`closeAgentPane` 在 global 审批/粘贴确认/信任规则/块详情打开时拒绝关闭。
  - **CRT 扫描线滤镜（特性 23）**：`app/theme.json` 补入 `tokens.json` 恒定语义 `shadow-color: #000000`；`terminal/crt.ts` `scanlineOverlayGradient()` 生成原型 `.scan` 渐变（`repeating-linear-gradient(0deg, transparent 0 2px, color-mix(in srgb, <shadow-color> 16%, transparent) 2px 3px)`）；`TerminalPane` 渲染 `absolute inset-0` + `pointerEvents: "none"` 叠层（`scanlines-<panel>`），在终端表面之上、焦点描边/ghost/搜索/抽屉/审批之下；`scanline.toml` `scanlines`（扁平或 `[appearance]`，默认 `true`，布尔校验，热重载即时开关，不重挂会话）。使用 NSH `View.backgroundImage` 原生渐变与 `color-mix()`，未走路线图原定「桌面自定义渲染器组件逃生舱」（偏差记入 DESIGN）。
  - **活动栏与视图（M4 设计补全）**：`terminal/ActivityRail.tsx` 48px 应用级导航（终端/主机库/块历史/设置，与移动 Tab Bar 同名同图标同序；激活 `bg-tint` + 主色、未激活 `ink-3`、焦点环、120ms 过渡与 reduced-motion 关闭缩放）；`workspace.view`/`setView` 切换视图并保持终端挂载（`visibility: hidden`，PTY/会话不丢）且 `readOnly`，非终端视图禁用应用级快捷键/ghost/粘贴/导航/agent Esc，切走关闭临时浮层，全局审批或粘贴确认时拒绝切换，激活项再点 pop push 视图，视图根 Esc 回终端；`HistoryView.tsx` 跨会话块历史（搜索命令/输出/会话、会话 Menu、结果 chips、块卡、空库/无结果两态、复制/详情、块详情 push；上限 100 条，后续已接入持久化快照并保留实时会话合并，无 cwd 检索）；`HostsView.tsx` v1.0 诚实引导态 + 打开终端 CTA；`SettingsView.tsx` 单列只读 `AppConfig` 实时摘要 + 配置路径（双栏导航与页内编辑推迟）；`BlockDetail`/`TrustRules` push 视图左缘对齐 `left-(--rail-w)`；新增 `server`/`sliders` 图标；`RailUi.test.tsx` 4 项（含会话筛选 Menu）；原终端测试选择器改 `id:terminal` 避免与活动栏可访问名冲突。
  - **平台铺开（M4 第二步：Linux + Web target + Android 完整 §7.6 容器 TSX 部分）**：`terminal/transport.ts` 抽出 `TerminalTransport` 接缝（`PtyTransport`；Web 用 `WebTerminalTransport`，`spawn`/`write` 抛本地化 `terminal.webUnavailable`，`nextOutput` 空、`waitExit` null、`shellInForeground` false），`session.ts` 注入可选 transport，`start()` 失败进入 failed；Rust `ext/scanline-native` 在 `wasm32` 下以 `pty_web.rs` 等桩替换 `portable-pty`，文件 I/O 返回 `null`/`Ok(None)`，Web 信任规则与审计改由 `terminal/trustStorage.ts` 经 NSH `Storage`（`scanline.trust.rules.json` / `scanline.trust.audit.json`，单文件 512 KiB 上限，异步读并与启动期改动合并，`Storage.on("change")` 跨标签页同步，写失败置 `trustStorageFailed` 并在 `TrustRules` 提示，另保留 `trust-rules-web-note` 站点存储说明）持久化。`ui/platform.ts` `isMobilePlatform()`（仅 android）+ `chromeInsets()`：`MobileAppBar`（56px，标题/设置返回/会话抽屉/窗格分屏菜单，44px 触控目标）、`MobileTabBar`（64px，与活动栏共用 `RAIL_ITEMS`、22px 图标、11px/600 标签、`bg-elevated`、底部安全区）、隐藏桌面会话标签条与窗格工具条、`MobileFabs`（52px 新建会话 FAB + 命令面板悬浮球，避开键位栏）、`MobileKeyBar`（34px、33×26 键帽九键 Esc/Ctrl/Tab/←↑↓→/-/|，`workspace.sendTouchKey` 直发字节不抢焦点、Ctrl 粘滞、xterm modifier 5、C0 控制字节）；`SettingsView` 移动端组列表（摘要/未配置 chip）→ push 详情 + 应用栏返回、再点当前 Tab 回列表根；`BlockDetail`/`TrustRules` push 视图移动端接管 appbar 区域（`top: 0`）且保留 Tab Bar；`HistoryView` 移动隐藏标题、compact chips/卡片按钮 44px，`HostsView` 移动隐藏标题头；`Menu` 与命令面板移动端 44px 底部 sheet（命令面板全宽贴底、顶部 20px 圆角、44px 输入/关闭/行，隐藏桌面键帽与方向键提示）。`theme.json` 新增 `appbar-h` 56 / `tabbar-h` 64 / `keybar-h` 34 / `keycap-w` 33 / `keycap-h` 26 / `fab-size` 52；`locales/app.yml` en/zh-CN 新增 appbar/keybar/settings summary 文案。测试：`terminal/Transport.test.tsx` 2 项、`terminal/TrustStorage.test.tsx` 7 项（异步加载、启动期规则/审计改动合并、dispose 刷新跨实例读回、跨标签页撤销不复活、写失败警示、Storage 前缀/非法名/512 KiB 上限）、`terminal/MobileLayout.test.tsx` 11 项（键位映射、`sendTouchKey` 门控、容器几何、push 覆盖、会话/分屏/合并、PTY 键位字节与粘滞 Ctrl、设置组 push、zh-CN、命令面板底部 sheet 与 44px 触控目标、键位配置顺序与 fallback、配置实时重排/隐藏）；`[keybar]` TOML 配置（`settings/config.ts` `KeybarConfig`/`DEFAULT_KEYBAR_CONFIG`/`KEYBAR_KEY_IDS`，`visible` 与 `keys` 单行数组校验 1..12、去重、未知 id 报 `keybar.keys` 行号，`runtime.ts` 比较并入热重载，`MobileKeyBar` 按配置排序/过滤并空集回退默认九键，`visible=false` 时 `TerminalScreen` 隐藏键位栏并释放 34px 给终端与 FAB）；`settings/Config.test.tsx` 2 项与 `terminal/KeybarFixture.tsx` 夹具；Web 目标 `terminal/Transport.test.tsx` + `ui/Controls.test.tsx` 3 项与 `.visual/WebCapture.test.tsx` 1 项通过（Chromium headless shell）。
  - **插件宿主内核（M4 特性 29，首批）**：`kernel/registry.ts`（`PluginKernel`：loaded owner 校验/对账（`syncOwners` 移除即回滚+清 settings）、per-owner ledger、commands / UI slot / events（observe-only）/ settings / diagnostics、`KERNEL_LIMITS`：32 owners、每 owner 32 command / 32 UI / 16 listener / 32 setting、全局 128 / 128 / 64 / 128、setting 值 ≤4096 字符、诊断 200 条、disposer 幂等与逆序回滚、仅 trusted owner `{replace:true}` 且替换项回收后恢复旧注册、command handler 与同步/异步 listener 错误隔离为诊断、`snapshot()` 组合快照）；`kernel/hostApi.ts`（冻结共享 `ExtensionApi` v1：`commands.register` / `ui.slot` / `events.on` / `settings.{get,set,remove}` / `diagnostics.report`；`LifecycleGate` 串行化并拒绝回调内重入 `ERR_KERNEL_REENTRANT`；`PluginHost` 激活失败回滚 `ERR_KERNEL_ACTIVATE_FAILED` + 清理残留注册、重复激活 `ERR_KERNEL_CONFLICT`、`uninstall` 先 cleanup（异常 `ERR_KERNEL_CLEANUP_FAILED` 不阻断回滚）再 `disposeOwner`、`dispose` 尽力 cleanup）；`TerminalWorkspace` 持有 `plugins: PluginHost` 并预载受信任 `core` owner（`dispose()` 释放）；命令贡献已接入命令面板（`Palette` Plugin commands 分组，标题净化、owner 副标题、按标题/id/owner 过滤、Enter 经 `kernel.runCommand` 执行且失败隔离诊断），UI slot 贡献尚未渲染到视图；`kernel/Kernel.test.tsx` 18 项；`terminal/PluginPaletteFixture.tsx` 夹具与 `terminal/PaletteUi.test.tsx` 新增 1 项（插件命令出现在分组、标题控制字符净化、owner 副标题、搜索过滤、运行打开新标签）；code/security reviewer 两次调用均因 API `unexpected EOF` 中止，已人工复核并补强 setting 值/配额与 host dispose cleanup（见 changelog）。
  - **组合内核（M4 特性 29，第二批）**：`kernel/composition.ts`（`CompositionKernel`/`CompositionScope`，Cordis 语义 `scope(owner)` 下的 `effect`（立即执行、逆序幂等回滚、cleanup 异常隔离）、`provide`/`provideFactory`（`inject` 依赖 pending→active，依赖移除停用并级联、恢复重新激活，`create(deps)` 冻结依赖表，factory 失败回滚并抛 `ERR_KERNEL_SERVICE_FAILED`）、typed events `on`/`emit`（同步/异步 listener 错误隔离为 `ERR_KERNEL_LISTENER_FAILED`）、`COMPOSITION_LIMITS`（32 owners、每 owner 64 effects / 16 services / 16 listeners、全局 64 / 64、每服务 ≤16 依赖、诊断 200 条））；`kernel/hostApi.ts` `ExtensionApi` 增加 `services.{effect,provide,provideFactory,get}`，`PluginHost` 持有 `composition`，通过 `events` bridge 复用 kernel observe-only 事件总线（不另建第二套监听 ledger），`activate(owner, (ctx) => …)` 自动创建 scope，`uninstall`/激活失败/`dispose`/`syncOwners` 同时回滚组合层与 registry；`kernel/Composition.test.tsx` 10 项；全量门禁通过。
  - **业务授权与审计（M4 特性 29，第三批）**：`kernel/authorization.ts`（`AuthorizationKernel`：命名空间 `sessions`/`terminals`/`transports`/`blocks`/`ai`/`trust`/`audit`/`plugins`、能力 `namespace.action`；宿主/用户侧 `allow`/`deny`/`setPolicy`/`clearPolicy`/`clearOwner`/`policiesList`，按 `owner+capability+resource` 存储、通配与精确 deny 优先、每 owner 32 / 全局 128 策略；`check(owner, capability, resource?, context?)` 永不抛错并返回 `{allowed, decision, reason}`（`invalid`/`unknown-owner`/`policy-deny`/`policy-allow`/`default-deny`）；每次决策记入 200 条有界净化审计环 `id/at/owner/capability/resource?/decision/reason/session?/block?`，`audit(owner?)`/`clearAudit(owner?)`）；`ExtensionApi.authorization.check`（要求 owner 已加载）与 `PluginHost.authorization`；`PluginHost` 在 `uninstall`/`syncOwners` 移除/`dispose` 清理策略（审计保留至 dispose），业务命名空间实际宿主操作尚未接入；`kernel/Authorization.test.tsx` 4 项；全量门禁通过。
  - **扩展管理（M4 特性 29，第四批）**：`kernel/manager.ts`（`ExtensionManager`：目录 `register({id, version?, trusted?, activate(api)})`、上限 32、状态 `disabled`/`running`/`failed`/`blocked`；`enable`/`disable`/`reload`/`remove` 复用 `PluginHost` owner 生命周期与回滚，失败记录 `ERR_KERNEL_ACTIVATE_FAILED` 诊断消息并可重试；`setSafeMode(on)` 阻断非 trusted 扩展并记住 `wanted`、退出后自动恢复，trusted 内置不受影响；`list()`/`status()` 汇总量/UI/诊断计数与错误；`activate(api)` 对齐 NSH 单一共享 `ExtensionApi` 语义）；`kernel/ExtensionManager.test.tsx` 5 项；全量门禁通过。磁盘 `Extensions` 加载/`nshpkg` 安装/插件管理 UI 仍待后续。
  - **UI slot 与 observe-only 事件接入（M4 特性 29，第五批）**：`kernel/registry.ts` 新增 `subscribe(listener)`（注册/释放/settings/owner 对账后通知宿主视图，异常隔离）；`kernel/uiSlots.ts` 定义 `status.left` / `status.right` 声明式数据契约（`{label, tone?, commandId?, tooltip?}`），`readStatusSlot(s)` 净化控制/不可见字符、单行化与截断（label 48 / tooltip 96）、未知 tone 回落 `default`、只链接现存命令、每 slot 最多 4 项，`runStatusItem` 执行贡献命令；`workspace` 订阅内核维护 `pluginStatusLeft`/`pluginStatusRight` 信号并执行命令，同时在会话建立/销毁发 `session.connect`/`session.disconnect`（`{session}`），在 80ms 节流块 revision 后发 `terminal.block`（`{session, block:{id,state,exitCode}}`，仅 running/done，不含 command/output，不进逐字节/逐帧热路径）；`StatusBar` 渲染左右插件 pill（语义 tone、可点击 `role="button"`、compact 每 slot 1 项）；测试 `kernel/UiSlots.test.tsx` 2 项、`terminal/PluginUi.test.tsx` 2 项、`terminal/PluginSlotFixture.tsx`/`PluginSlotUi.test.tsx` 1 项；全量门禁通过。
  - **块历史持久化（M4 活动栏后续）**：`terminal/historyStore.ts`（`PersistedHistoryRecord`/`HistoryPersistence`/`STORAGE_HISTORY_PERSISTENCE`/`defaultHistoryPersistence()`；最多 100 条、单块 output 4096 字符并标记 `outputTruncated`、command 1024、会话标题 160、AI 解释 6000、文件 512 KiB 超限丢最旧；`parseHistory` 将存储 JSON 视为不可信输入，严格校验 id/键/枚举/时间/字段类型并去重；`recordFromBlock`/`historyRecordBlock`/`boundHistoryRecords`/`serializeHistory`）；`terminal/session.ts` 增加 `SessionAgentHooks.onBlocksChanged`；`workspace.ts` 为每会话分配 `historyKey`，`onBlocksChanged` 触发 300ms debounce 快照，`dispose`/关闭最后面板前 flush，异步加载与当前快照合并，`historyEntries` 合并实时会话与持久化快照（持久化用 `history-<key>` 面板与负数块 id，实时会话不重复展示），`blockDetailEntry`/`openBlockDetail`/`toggleBlockStar`/`deleteBlock`/`recordAiExplain` 支持持久化记录，读写失败置 `historyStorageFailed`；headless 测试（`dataDir` 为空）默认禁用以防串扰，web 与有 `dataDir` 原生宿主用 NSH Storage `scanline.history.v1`；`BlockDetail` 改用统一查询，`HistoryView` 增加 `history-storage-warning` 与 `history.storageWarning` 文案（en/zh-CN）。测试：`terminal/HistoryStorage.test.tsx` 6 项、`terminal/HistoryPersistFixture.tsx` + `terminal/HistoryUi.test.tsx` 1 项（真实 shell 块经 workspace 重启后恢复，详情收藏/删除）；全量门禁通过。
  - **门禁**：`nsh check` 通过、`nsh build` 无 warning（631.8 KB js / 1.7 MB bytecode / 25 assets）、`nsh test` **259 项（258 通过 + 1 跳过 release 延迟基准）**；GTK 截图刷新受阻（见健康度风险：本机 rustc 1.101.0 对任意含 debuginfo 编译 SIGSEGV，待环境修复后重跑 `.visual/Capture.test.tsx` 并复核 `docs/screenshots/`；桌面代码路径未变，上次 20 张 GTK 截图仍代表桌面基线）与 1 张 Web 目标截图 `current-web.png`。
- **里程碑基线**：M3 出口标准（纯本地模型路径零云依赖可用）已达成；M4 Beta「Differentiated」第一步（特性 20 信任基础设施、21 agent 分屏、23 CRT 扫描线滤镜）、设计规格 §3 活动栏及三目标视图与 M4 第二步（Linux 开发宿主、Web target 降级与截图、Android 完整 §7.6 容器 TSX 部分）已落地 `main`；特性 29 微内核 + 全插件化首批宿主内核（registry/owner ledger/Host API/上限/生命周期）、第二批组合内核（effects/services/inject/typed events，与 Host API 共享生命周期）、第三批业务授权/审计（默认拒绝策略、能力+资源检查、决策审计）与第四批扩展管理（enable/disable/reload/remove/安全模式，未接磁盘加载与管理 UI）与第五批 UI slot/observe-only 事件接入（状态栏插件贡献、会话/块元数据事件）已落地；平台铺开剩余：macOS/zsh（无宿主未验证）、Android APK 构建/真机验证（无 SDK/JDK/NDK）与 §7.6 未映射细节（物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势；`[keybar]` TOML 配置已接入）、Web 远程会话（SSH/WebSocket，信任/审计/块历史已用 NSH Storage 持久化）；特性 29 剩余：业务命名空间（sessions/terminals/transports/blocks/ai/trust/audit 实际宿主操作调用授权检查）、NSH `Extensions` 磁盘加载与 `${dataDir}`/`updates::extensions_to_run` 对齐、`nshpkg` 安装/签名、插件管理 UI、settings 消费与第一方功能迁移到公开 API（命令已接入命令面板，status UI slot 与会话/块事件已接入视图，组合内核与授权原语已接入 Host API，扩展状态/启停/安全模式已有 ExtensionManager）。Windows 真机验收仍延后到发布前。当前里程碑范围见 [feature-roadmap.md](feature-roadmap.md)；具体动作见 GTD；app id 仍为占位 `com.example.scanline`。

## 里程碑基线

- **当前目标**：M4 Beta / MVP——特性 20 信任基础设施、21 agent 分屏、23 CRT 扫描线滤镜、活动栏/视图、平台铺开（Linux、Web 降级、Android §7.6 容器 TSX 部分）与特性 29 首批宿主内核已实现；下一步补 macOS/zsh、Android APK/真机与未映射细节、Web 远程会话，并推进 29 业务命名空间授权接入、NSH 磁盘加载/`nshpkg`/管理 UI、settings 消费与第一方迁移。Linux 无头路径日常验证，Windows 真机与打包验收延后发布前。
- **后续路径**：M4 Beta 平台铺开收尾（macOS + Android APK/细节 + Web 远程会话）→ MVP 公开发布 → v1.0 强制清单。

## 健康度 / 阻塞风险

- **[风险] Windows 真机未验证**：本机无 Windows target；ConPTY、DirectWrite/连字、Win32 交互、Windows 前台检测与性能延后到发布前（见 [gtd/waiting.md](gtd/waiting.md)）。Windows 前台检测用 Toolhelp32 枚举 shell 直接子进程，后台任务会保守禁用 ghost/注入/重跑；同进程隐藏提示符（如 PowerShell `Read-Host -AsSecureString`）无法检测。
- **[风险] OSC 133 为带内不可信内容**：任何程序输出都可伪造 A/B/C/D 标记与退出码；块内容仅作为 `untrusted: true` 数据交给模型，不作为审批/执行权威。无会话 nonce、块输出未脱敏（AI 上下文已按 `buildBlockContext` 裁剪，但脱敏策略仍是后续项）；zsh/PowerShell 集成未做。
- **[风险] 信任基础设施边界**：白名单规则为用户自定义正则，匹配无回溯时间上限（规则 ≤200 字符、命令匹配上限 1024 字符；已拒绝嵌套量词/量化交替等经典 ReDoS 结构（`(ls|pwd)+`、`(a{x})+` 等安全形态仍允许），其余回溯形态仍可能卡住单次匹配）；审计轨迹按块 id 关联，块被删除/淘汰后对应审计事件仍在但详情视图不再可达；块内容仍不可信，审计只记录命令文本与审批决策，不证明命令实际执行效果；特性 20 的「差异预览」以命令文本 + 本地影响分析呈现（不解析分支/提交数等远程状态），未做文件内容级 diff。
- **[风险] Agent 分屏信任与能力边界**：第三方 agent 直接占用前台 PTY 时，协议 `ask`/窗格输入经 `requestApproval` 会因 `commandGate(panelId) !== "ok"`（shell 非前台/提示符非空/运行中块）被拒绝并回退 idle，需后续 agent-session 宿主集成或 hook 模式；带内 `1337;Scanline` 与 OSC 9;4 仍只是不可信显示提示（展示前净化、不直接执行，`ask` 必经审批且带内 ask 永不自动放行白名单）；agent 状态与今日 tokens 仅存内存（不持久化），radar 范围为当前 workspace 会话；compact cover 覆盖 DockArea 标签条（无移动端底部 Tab Bar 映射），移动端 OS 通知后续。
- **[风险] 设计权威偏差（待产品/设计裁决）**：`light.term` 与 `light.ansi-0` 不一致；`on-accent` 浅色对比度偏低；line-height token 未消费；搜索浮层文字锚定右上（原型底部右）、边框/阴影/圆角无 token 映射；命令块抽屉替代规格 §4 网格内块流（NSH `Terminal` 单一网格）；ghost 位于底部 `terminal-surface` 条而非原型输入区内联灰字（TSX 无网格定位）；AI 解释在块卡内展开而非独立 popover；CRT chrome 无 amber/ice token；NSH 无光标形状/自定义动画 API；活动栏未激活项用 `ink-3` 替代原型 `ink-4`（无 token）；块历史已持久化（最多 100 条、单块 output 截断 4096 字符；实时会话与持久化快照合并展示，无 cwd 检索）；设置视图为单列只读摘要（双栏导航与页内编辑推迟）；主机库为 v1.0 引导态；平台铺开偏差：`appbar-h`/`tabbar-h`/`keybar-h`/`keycap-w`/`keycap-h`/`fab-size` 取自原型 CSS 而非 `tokens.json`、移动 Tab Bar 用 `bg-elevated` 而非胶囊 `bg-tabbar`、标签 11px/600 与图标 22px、未激活 `ink-3`（无 `ink-4`）、移动命令面板为底部 sheet 但顶部圆角 20px 为原型字面量（无 token）；Android 物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势未做（`[keybar]` TOML 配置读取与实时生效已接入）；Web 信任/审计与块历史经 NSH Storage 持久化（5 MB 配额、信任单文件 512 KiB / 块历史 512 KiB、按源存储、明文可被同源脚本读取，无 0600 文件保护；信任跨标签页同步与失败警示、块历史存储失败警示已做）。记录见 `app/DESIGN.md`。
- **[风险] 平台能力边界**：NSH `Terminal` 无逐 cell 访问/网格内高亮/滚动定位、`write_bytes` 为 Rust-only、`onPaste` 缺失（平台直接粘贴绕过多行确认）、`scrollback` 仅挂载时读取；web/TUI 不支持原生 PTY crate。平台铺开限制：Web 无本地 PTY（仅降级提示，远程会话/WebSocket/SSH 未做；`TrustStore`/`ShellIntegration` 在 wasm 返回 null（信任/审计与块历史由 TSX 经 NSH Storage 持久化））；Android §7.6 容器仅 headless 行为验证（11 项 MobileLayout 测试，无 SDK/JDK/NDK 未出 APK 或真机截图；物理键盘隐藏键位栏、键位集编辑器 push 页/写回 TOML、触控手势未做（`[keybar]` TOML 配置已接入）；iOS 待 §7.0 风格层）；macOS 无宿主未构建/未验证，默认 `/bin/zsh -l` 的 OSC 133 集成未做；桌面端 TrustToast/AgentRadar 因 `chromeInsets()` 上移（12→40 / 40→68px）；本机 rustc 1.101.0 对任意 `-C debuginfo>0` 编译 SIGSEGV（`dbg_scope_fn`），GTK Xvfb 宿主截图暂无法刷新（`nsh check`/`nsh build`/`nsh test` 不受影响），待环境修复后重跑 `.visual/Capture.test.tsx`。
- **[风险] Linux 无头开发机磁盘**：根分区余量有限（共享 Rust 构建缓存占主要空间），编译前需检查并按需清理；不得修改共享 cgroup 限制。
- **[风险] 性能证据仅 Linux 无头开发宿主**：release `Pty` 基准与 TSX 管线（echo/command/4 KiB chunk p50/p99 门禁）已通过；显示帧绘制与 Windows ConPTY/DirectWrite 真机数据未测，不能作为 Windows 性能验收证据。残余 perf 项：抽屉打开且运行中块持续输出时 `recentBlocks` 仍合并完整 output（单块 256 KiB 上限）、搜索正则单次 `exec` 回溯不可中断（已加 2 KiB 行上限与 50ms 行间预算）、`LatencyFixture` 未覆盖抽屉/搜索/大粘贴。
- **[风险] 插件与信任基础设施**：ADR 0002 契约与 Linux 扩展宿主尖刺已验证（同 VM 共享 `Access`，按签名信任模型接受）；TSX 宿主内核首批（registry/owner ledger/Host API/上限/生命周期，18 项测试）、组合内核（effects/services/inject/typed events 与 Host API 共享生命周期，10 项测试）、业务授权/审计原语（默认拒绝策略、能力+资源检查、200 条决策审计环，4 项测试）扩展管理（目录状态机、enable/disable/reload/remove、安全模式，5 项测试）与 UI slot/observe-only 事件接入（status.left/right 状态栏贡献、session.connect/disconnect 与 terminal.block 元数据事件，5 项测试）已落地；但 owner 仅为归属/诊断标签（同 VM 可伪造），授权检查尚未接入具体敏感业务操作（sessions/terminals/transports/blocks/ai/trust/audit 命名空间），策略仅存内存；扩展仍通过宿主侧 `ExtensionManager.register` 加入，NSH 磁盘加载（`Extensions.activate(api)`/`updates::extensions_to_run`）、插件管理 UI、`nshpkg` 签名安装、第一方功能迁移、正式 `${dataDir}` 对接、Windows 宿主行为待后续里程碑。

## 当前 UI 截图

最新版本（2026-12-30，Linux GTK 开发宿主 20 张 + Chromium Web 目标 1 张；清洁 prompt `scanline$` 与标题 `Scanline`；共 21 张，说明与刷新方式见 [screenshots/README.md](screenshots/README.md)）：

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

![Command palette](screenshots/current-palette.png)

![Ghost completion](screenshots/current-ghost.png)

![AI explain](screenshots/current-ai-explain.png)

![Execution approval](screenshots/current-trust-approval.png)

![Trust rules](screenshots/current-trust-rules.png)

![Block detail](screenshots/current-block-detail.png)

![Block history](screenshots/current-history.png)

![Settings](screenshots/current-settings.png)

![Agent pane](screenshots/current-agent-pane.png)

![Agent activity radar](screenshots/current-agent-radar.png)

![Web target](screenshots/current-web.png)

## 当前焦点

- M4 Beta 特性 20/21/23、48px 活动栏/目标视图、平台铺开（Web target 降级与截图、Android §7.6 容器 TSX 部分与 `[keybar]` TOML 配置、`chromeInsets()`）与特性 29 首批插件宿主内核、第二批组合内核、第三批业务授权与审计、第四批扩展管理、第五批 UI slot 与 observe-only 事件接入完成：信任基础设施（审批/白名单/审计）、Agent 分屏（五态协议、inline/global 审批分级、活动板）、CRT 扫描线滤镜、移动应用栏/键位栏/FAB/会话分屏菜单/设置组 push、`[keybar]` 键位集 TOML 配置与 Web 降级、TSX 插件 registry/owner ledger/公共 `ExtensionApi`/`PluginHost` 生命周期、组合内核（effects/services/inject/typed events）、业务授权/审计原语、扩展管理、命令面板插件命令接入、UI slot 状态栏贡献与会话/块 observe-only 事件、块历史持久化已落地 `main`。下一步按路线图收尾平台铺开（macOS/zsh、Android APK/真机与未映射细节、Web 远程会话）并推进特性 29 后续批次（业务命名空间授权接入、NSH 磁盘加载/`nshpkg`/管理 UI、settings 消费与第一方迁移）。
- 优先级：保持「纯本地模型路径零云依赖」可用与信任链路（审批 → 白名单 → 审计）完整；Linux 作为开发期目标宿主，Windows 真机与打包项发布前再议；远程桌面（IronRDP）排期待定，不列入 v1.0 强制清单。

## 指引

- 具体待办：`docs/gtd/next-actions.md`
- 架构裁决：[decisions/0001-plugin-architecture.md](decisions/0001-plugin-architecture.md)、[decisions/0002-plugin-host-contract.md](decisions/0002-plugin-host-contract.md)
- 里程碑定义：`docs/feature-roadmap.md`
- 最近变更：`docs/changelog.md`
