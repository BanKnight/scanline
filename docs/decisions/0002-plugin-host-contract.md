# ADR 0002：插件宿主契约与信任层

- **状态**：已接受（2026-12-27；用户确认按提议稿作为开发基线）
- **范围**：NSH 官方 Extension 的宿主 API 注入、registry 与生命周期、capability 与业务授权边界、持久化路径与启动加载、资源上限
- **关联**：[ADR 0001](0001-plugin-architecture.md)；`AGENTS.md` 产品骨架 / 平台策略；`docs/changelog.md` 2026-12-27「nshpkg 宿主路径验证」；`docs/gtd/next-actions.md` `@dev-prep`

## 背景

`/tmp/nsh-host-ext-spike` 的 Rust `Headless` 验证（2/2，证据见 2026-12-27 changelog）确认了 NSH 官方 Extension 的实际宿主契约，且这些事实与最初假设不完全一致：

1. `Extensions.activate(api)` 把**同一个 `api` 对象**传给所有 loaded 扩展，调用时**不携带插件 id**；各扩展的 default export 返回自己的 cleanup disposer。`Extensions.list()` 才带 `{id, version, build, api, state}`。
2. NSH **没有内建 UI slot / 命令注册表**；这类贡献必须由 Scanline 自建 registry，扩展通过 `api` 调用，注册返回 disposer。
3. 扩展声明的 `capabilities` 只在**安装/加载时做 ceiling 校验**（必须 ⊆ 宿主声明）；运行时扩展与宿主**共享同一个 `Access`**。实测 `cap-v1` 仅声明 network，仍能读取宿主 `fs.read` 授权的目录；cap-bad 超出宿主声明时 `Extensions.install` 直接 reject。
4. `Extensions.install`：验证/ceiling 拒绝会 reject Promise；激活失败 resolve `{ok:false,error}` 并回滚上一代；`Extensions.uninstall` 调用 disposer 后删除磁盘状态；激活/清理回调期间禁止重入 `install`。
5. `Engine::start` **不会**自动扫描磁盘扩展；嵌入宿主 launcher 必须先调用 `updates::extensions_to_run`（或走 `updates::launch`）。运行期安装写入 `<data_dir>/updates/extensions/<id>/{current.nshpkg,...}`，而 `updates_dir(support_dir, app_id)` 为 `<support_dir>/<app_dir_name(app_id)>/updates`，两者必须按同一映射对齐。
6. 宿主 `nsh.json` 的 `fs.read` 绝对路径在 `nsh check` 会报 Windows 警告（Windows 上 grants nothing）；正式宿主应使用 `${dataDir}` 或应用内相对路径。
7. `nsh test` 的 dev host 不含 `updater_config`，运行期安装/激活需 packaged host 或 Rust engine 加载带 `updater_config` 的 bundle。

用户已于 2026-12-27 拍板：**接受官方 Extension 与宿主同 VM、共享 `Access`、无每插件沙箱**，按签名信任模型（签名包等同宿主代码、安装是用户选择）处理；更强隔离是可选增强，不阻塞插件体系。本 ADR 在此前提下定义 Scanline 宿主层的契约，避免把「声明 capability」误当作运行时沙箱。

## 决策

### 1. 宿主 API 注入与 owner 归属

- Scanline 通过 `Extensions.activate(api)` 注入**唯一的宿主 API 对象**；API 内部按 `commands`、`ui`、`events`、`settings`、`themes`、`sessions`、`terminals`、`transports`、`blocks`、`ai`、`trust`、`audit`、`plugins` 等命名空间组织（与 ADR 0001 的 service key 对齐），首版只开放窄集合：`commands.register`、`ui.slot`、受限 `events`、命名空间 `settings`、诊断上报。
- 所有注册方法采用 `register(owner, ...)` 形式并返回 disposer；`owner` 是扩展的 manifest id（自报）。宿主维护 **per-owner registration ledger**（`Map<owner, Set<registration>>`），同时：
  - 在注册时校验 `owner` 存在于 `Extensions.list()` 的 loaded 集合，且未与其它 owner 的注册 id 冲突；
  - 对每个注册包一层受控 disposer，保证重复调用幂等、清理时从 ledger 与 registry 同时移除；
  - 在每次 `activate` / `install` / `uninstall` / 重载后，将 ledger 与 `Extensions.list()` 对账，清掉已不存在的 owner（启动激活返回 `ok:false` 时也按返回的插件 id 清理其残留注册）。
- **owner id 只是归属与诊断标签，不是安全边界**：同 VM 信任模型下扩展可以伪造 owner；安全判定不得依赖 owner 自报。宿主记录 owner mismatch / 未知 owner 注册并拒绝，但即使绕过也不改变授权结论。
- 第三方扩展只能通过上述 registry 扩展；不得直接改宿主视图树、热路径状态或核心 service。第一方功能同样走这套 API；仅内置插件或经用户明确授权的可信包可替换核心 service，且须在宿主层显式登记。

### 2. Registry、生命周期与回滚

- 宿主自有 registry 至少覆盖：commands、UI slot 贡献、typed events、settings、themes、service provider（由组合内核管理）、诊断/错误上报。
- **冲突策略**：同一 slot 内 contribution id、全局 command id 默认唯一，冲突时拒绝新注册并保留旧注册（第三方不可静默覆盖）；显式覆盖仅限受信任内置插件或用户授权，并记入诊断。
- **回滚**：扩展激活失败、升级、卸载、禁用、重载都通过 disposer 回滚；回滚顺序为注册逆序。`Extensions.install` 的失败回滚由 NSH 负责调用旧/新 disposer，宿主侧确保 disposer 幂等且清理 ledger；宿主自身不依赖扩展的异常行为。
- **启动失败隔离**：单个扩展激活失败不得阻塞终端启动；宿主记录 `activated` 结果与错误并继续以安全模式运行。提供「安全模式」禁用全部第三方扩展的开关。
- **禁用 / 重载 UI**：贡献的 UI 只从 registry 渲染；卸载或禁用时由 disposer 移除，不直接操作视图树。插件内存状态可丢，持久状态写宿主命名空间（见 §4）。
- **串行化**：所有 install / uninstall / enable / disable / reload 操作由宿主串行执行，禁止在扩展激活/清理回调内重入。

### 3. Capability、业务授权与审计

- 区分两层权限，**两层都必须存在**：
  1. **NSH capability ceiling**：安装/加载期校验扩展声明 ≤ 宿主声明；这是包准入条件，不是运行时沙箱。
  2. **Scanline 业务授权**：宿主 API 在每次敏感调用时按「调用方 owner + 操作 + 资源 + 用户策略」检查。因为运行时共享宿主 `Access`，不能假设扩展声明的 capability 会收窄访问；敏感操作（写终端、执行命令、会话读取、网络、文件系统、密钥、审批）必须经过宿主 API，由宿主层显式判定。
- **审计**：所有敏感调用记审计事件：时间、owner（声明值）、操作、目标/资源、决定（允许/拒绝/待审批）、关联会话/命令块；owner 伪造风险按同 VM 信任模型接受，但记录 mismatch。危险动作接入 ADR 0001 的信任链路（差异预览 → 本地审批 → 可撤销白名单 → 审计回放）。
- **密钥**：不进入扩展 VM；宿主只暴露受控句柄或最小结果。
- **宿主声明最小化**：正式宿主 `nsh.json` 的 `fs.read`/`fs.write` 使用 `${dataDir}` 或应用内相对路径，不写绝对路径；默认 capabilities 只授予宿主自身运行必需的最小集合。
- **安装/升级校验**：除 NSH 的签名、root 信任、host/API 与 capability ceiling 校验外，宿主层再校验 manifest/贡献声明与业务策略；未通过不进入 `Extensions.list()`；升级失败回退上一代；所有安装/卸载由用户显式触发。

### 4. 持久化与启动加载契约

- 嵌入宿主 launcher 必须在 `Engine::start` 前调用：
  `nsh_engine::updates::extensions_to_run(&mut bundle, shipped, Some(support_dir), &nsh_engine::host_profile(&ui_sets))`
  （或走 `updates::launch` 路径），并把同一 `support_dir` 交给 `EngineConfig`；否则磁盘扩展不会被加载。
- 路径契约：`updates_dir(support_dir, app_id)` = `<support_dir>/<app_dir_name(app_id)>/updates`，需与 `EngineConfig` 的 `support_dir` / `data_dir` 和运行期安装写入的 `<data_dir>/updates` 一致；实现时集中封装路径计算并加测试，禁止在插件代码中硬编码路径。
- 宿主 bundle 必须带有效的 `updater_config`（`id`、`version`、`github`、`build`、`extensions.api`、`extensions.roots`），`id` 与 `bundle.app_id` 一致；`extensions.api` 与宿主 API 版本对齐。开发期 `nsh test` 无此配置，安装/激活的自动化测试使用 Rust engine 注入 `updater_config` 的路径。
- 持久状态分两类：会话、PTY、块日志、审批与审计归原生存活与宿主命名空间；扩展自身状态放宿主分配的 per-extension 命名空间，卸载时按策略清理或保留（默认清理，用户可导出）。插件重载不得中断终端会话。

### 5. 组合内核与 Host API 的衔接

- 组合内核采用 Cordis 语义（已验证 Cordis 4.0.0-rc.16 核心可在 NSH QuickJS 下运行），在 TSX 侧维护 service/inject/typed events/effects。NSH 扩展拿到的 `api` 是组合内核 service 的**薄适配层**：注册调用转为 `ctx.effect` 或等价的可逆注册，disposer 与 Cordis effect 绑定，避免出现两套生命周期。
- 事件分域沿用 ADR 0001：durable / live / capability-policy；扩展订阅只拿到限频快照或块级事件，不进入逐字节/逐帧热路径。终端输出、PTY 与块存储由原生层持有。
- Host API 从 1.0 起版本化，只增不破；扩展只依赖公开声明，不访问宿主内部模块。API 变更走 ADR/版本升级策略。

### 6. 资源上限与滥用约束（同 VM 下的运维边界）

- 宿主对 registry 强制上限并做回滚：每扩展的 command / UI contribution / event listener / settings entry 数量上限，以及全局扩展总数与贡献总数上限；具体默认值在实现中集中定义、可配置并有测试，超限注册抛错并使本次激活失败回滚。
- 这些上限是**运维与稳定性边界，不是安全隔离**；同 VM 扩展仍可消耗 CPU/内存。CPU/内存硬限制需 NSH 运行时支持或走可选的独立引擎 mini app 隔离（见 `docs/gtd/someday.md`）。
- 扩展诊断/错误由宿主统一收集并在插件管理界面展示（加载状态 `trial`/`running`、贡献列表、错误、禁用/重载/卸载入口）；不因扩展错误弹出阻塞终端启动的对话框。

## 选项与权衡

| 选项 | 结论 | 理由 |
|---|---|---|
| 让扩展自带 owner 并把它当安全身份 | 拒绝 | `Extensions.activate(api)` 共享同一 `api` 且不传 id；同 VM 下自报可伪造；只能作归属/诊断标签 |
| 依赖扩展声明的 capability 做运行时隔离 | 拒绝 | 实测扩展共享宿主 `Access`；声明只在安装期 ceiling 校验；业务授权必须在宿主 API |
| 宿主自建 UI slot / 命令 registry | 采用 | NSH 无内建 registry；实测注册 + disposer 可覆盖升级/回滚/卸载 |
| 第三方插件直接替换核心 service | 拒绝 | 与 ADR 0001 一致；只允许受信任内置插件或显式授权 |
| 现在为第三方做独立引擎/进程隔离 | 暂缓 | 用户 2026-12-27 裁决按签名信任模型接受同 VM；更强隔离列为可选增强 |
| 使用 `updates::launch` 还是手工调 `extensions_to_run` | 均可，封装统一 | 两者都要求路径与 `updater_config` 对齐；实现时封装成一个启动入口并测试重启 |

## 后果

**正面**：

- 插件宿主契约可落地为一组可测试的宿主 registry + disposer + 审计/授权检查，不依赖未验证的 NSH 沙箱假设。
- 生命周期行为（安装、升级回滚、卸载、多插件隔离、重启持久化、ceiling 拒绝）已有实测基线，可直接转为仓库内验收测试。
- owner 归属与安全边界分离，避免后续把声明 capability 误当沙箱。

**代价与待办**：

- 需要实现宿主 registry、owner ledger、业务授权/审计与资源上限；这是 M1/M2 前置基础设施。
- 同 VM 扩展可读取宿主 `Access` 允许的任意资源；安全依赖签名信任、最小宿主声明与宿主 API 检查；不可信代码只能走可选隔离。
- QuickJS 不卸载已求值模块，升级/卸载依赖 disposer 清理钩子；宿主必须保证 disposer 幂等、ledger 对账完整。
- 具体 registry 上限默认值、业务 capability 策略 schema、插件管理 UI、禁用/重载的 UI 细节待在实现中确定并测试。
- Windows 目标宿主行为按 2026-12-27 用户裁决延后到发布前再议（见 `docs/gtd/waiting.md`）。

**关联动作**见 `docs/gtd/next-actions.md` 的 `@dev-prep`。
