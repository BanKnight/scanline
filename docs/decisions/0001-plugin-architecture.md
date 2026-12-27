# ADR 0001：NSH 官方能力优先与全插件化架构

- **状态**：已接受（2026-12-26；2026-12-27 修订插件隔离模型与 OSC 133 路径说明）
- **范围**：模拟器与组件选型、插件化组成模型、内核边界、扩展契约、信任与生命周期
- **关联**：`AGENTS.md` 技术栈 / 产品骨架 / nsh 风险对冲；`docs/feature-roadmap.md` 特性 12、29；`docs/gtd/next-actions.md` `@m0-tech-validation`

## 背景

Scanline 的技术基线需要同时满足三件事：

1. **终端基础设施不自研模拟器**：使用成熟实现，避免把团队精力耗在 VT 解析、字素、resize reflow、终端协议兼容等长期维护面上。
2. **NSH 官方能力优先**：NSH 已提供 `Terminal`、`nsh/base`、`nsh/desktop`、标准模块及 `TerminalEmulator` 替换接口；能用官方组件与能力的，不重复造轮子。
3. **整个产品插件化组成**：插件使用 TS/TSX，可以修改 UI、增删功能；不仅“可扩展”，第一方功能本身也应以插件形式组装，避免官方私有旁路。

参考对象：

- **Pi 官方客户端**：扩展是 TypeScript 模块，通过 factory 接入生命周期事件，可注册工具、命令、快捷键、UI、渲染与 provider，支持热重载；但其扩展在进程内拥有完整系统权限，只适合可信来源。我们吸收其开发者体验，不照搬其安全模型。
- **DeepSeek Harness / Cordis**：整个产品由插件树组成，model adapter、tool registry、session log、agent loop 都是可替换插件；插件通过共享 context 提供 service、typed events、reversible effects；profile / bundle 分层组合；区分 durable session events、live runtime events、capability/policy events；没有必须打补丁的特权核心。我们吸收其组合语义与扩展面设计。
- **NSH**：提供原生 UI 与平台文字引擎、内置 `Terminal`（Rust + `vte`）、`TerminalEmulator` swap API、原生组件逃生舱，以及 `nshpkg` 签名 TSX 包、QuickJS VM、capabilities 与资源限制；但插件包不能携带 Rust，第三方插件能力不能超过宿主已提供的能力面。

## 决策

### 1. NSH 官方能力优先

- **模拟器**：默认使用 NSH 内置 `Terminal`（`nsh/base`，Rust + `vte`，平台原生文字引擎）。Scanline **不自研模拟器**，也不把 libghostty-vt 等外部库作为默认依赖。
- **组件**：默认使用 `nsh/base`、`nsh/desktop` 与标准模块；CRT 视觉优先用 tokens / style / Tailwind 表达。只有官方组件无法满足且经记录确认时，才使用 `Canvas`、原生组件或自定义渲染器逃生舱。
- **兜底**：仅当 M0 实测发现 NSH 内置模拟器存在硬缺口（如鼠标上报、结构化网格访问或性能不达标；OSC 133 已确认可走应用层原始字节 tee + 解析器，不构成 swap 理由）时，才通过官方 `TerminalEmulator` swap API 接入成熟库（如 libghostty-vt）；视图、键盘与事件仍留在 NSH `Terminal`。这属于替换 provider，不是自研模拟器。

### 2. 全插件化 = 组合层面无特权功能核心

插件化分为两个层面，二者不矛盾：

- **组合层面**：除最小内核外，所有功能都是插件。包括会话管理、本地 shell、SSH、命令块、UI 壳层、命令面板、设置、主题、AI provider、审批策略、插件管理器，以及第一方功能。
- **执行层面**：终端热路径保持原生，不进入插件调度：PTY 字节流、VT 解析、网格/回滚、OSC 133 捕获、块存储、渲染循环。插件只在粗粒度服务边界与批量事件上工作。

**内核最小集**：

1. NSH host / TSX runtime / `nshpkg` 加载与信任桥接
2. 插件组合内核：service registry、依赖注入、typed events、commands、effects / disposer、生命周期
3. 原生终端运行时：传输原语、NSH Terminal、块捕获、会话/块日志、渲染循环
4. 信任与持久化底座：审批 / 白名单 / 审计、密钥库、设置存储

第一方功能与第三方插件使用同一套公开扩展 API 注册；差异仅在信任等级、打包方式和可用 capability，不设置“官方私有路径”。

### 3. 插件分层与信任边界

| 层 | 组成 | 权限与约束 |
|---|---|---|
| 内核 / 原生热路径 | NSH host、组合内核、原生终端运行时、信任底座 | 不经过逐字节或逐帧 JS 调用；仅通过粗粒度服务暴露 |
| 内置插件 | 随应用构建发布的第一方功能 | 使用公开 API；可信；可按策略提供或替换核心 service |
| 第三方插件 | `nshpkg` 签名的 TSX/TS 功能包 | 只扩展、不替换内核与核心 service；官方 Extension 与宿主同 VM（无每插件沙箱），按签名信任模型接受；capabilities 最小授权 |

- **隔离模型（2026-12-27 用户拍板）**：接受 NSH 官方 Extension 与宿主同 VM、共享 `Access`、没有每插件沙箱的现状——签名包即信任等同宿主代码，安装是用户选择；capability 在加载期做 ceiling 校验，Scanline 宿主侧业务 capability 检查独立成立。需要更强隔离的不可信代码可选走独立引擎的 mini app/其他沙箱，作为增强能力而非当前阻塞项。
- 第三方插件**不得**替换内核、热路径、信任/审计、密钥库或核心 service；这些替换只授予内置插件或经用户明确授权的可信包。
- 第三方插件不能携带 Rust；所需的原生能力必须由宿主预先构建为 Rust nshm / NSH 服务，再通过受限接口暴露。
- 签名、加载、VM 限制、语言加固与基础 capabilities 复用 NSH `nshpkg`；Scanline 在宿主侧定义更细的业务 capability 并在原生层执行检查。
- 涉及终端写入、命令执行、会话读取、网络、文件访问、密钥的操作必须经过 Scanline capability 授权；危险动作进入现有的信任链路（差异预览 → 本地审批 → 可撤销白名单 → 审计回放），审计记录包含插件 id。
- 密钥不进入插件 VM，只提供受控句柄或结果。

### 4. 组合语义借鉴 Cordis / DeepSeek Harness，但保持轻量并适配 NSH

采用如下契约与语义：

- **Context / Service**：插件通过共享 `ctx` 提供与查找 service，不直接 import 具体实现；service 采用 **Service Definition / Provider / Consumer** 三角色。
- **inject 依赖**：插件声明所需 service；加载器按依赖就绪顺序激活，不手写启动顺序。
- **Typed Events**：事件声明与派发模式绑定，区分 observe / intercept / decision；采用 `emit`、`waterfall`、`serial`、`parallel`、`bail` 语义。
- **Reversible effects**：所有注册（命令、监听、UI 贡献、provider、工具、投影）返回 disposer；禁用、重载、卸载时按序回滚。
- **Profile / Bundle / Layer**：运行组合由有序层叠加决定：基础 bundle → 场景/用户 bundle → 工作区覆盖；支持导出当前组合树与冲突诊断。
- **实现选型**：语义对齐 Cordis，但先在 M0 实测 Cordis 核心是否能在 NSH QuickJS 下运行、是否引入 Node 依赖；可用则复用，否则实现一个很小的 TypeScript 组合内核。框架名称不是决策核心，契约与语义才是。

### 5. Service 与事件契约

首批 service key（按实际模块逐步收口）：

- `ctx.sessions`：会话生命周期与会话日志
- `ctx.terminals`：终端视图/模拟器适配与终端能力
- `ctx.transports`：本地 PTY/ConPTY、SSH 等传输 provider
- `ctx.blocks`：OSC 133 命令块捕获、存储与查询
- `ctx.ai`：模型 provider、上下文组装、工具与 agent 事件
- `ctx.commands`：命令、快捷键、菜单动作分发
- `ctx.ui`：slot、面板、标签页、状态栏、设置页贡献
- `ctx.settings` / `ctx.themes`：配置与主题 token 贡献
- `ctx.trust` / `ctx.audit`：审批、白名单、审计
- `ctx.plugins`：插件发现、加载、启停、诊断

事件分为三个域：

1. **Durable events**：追加到会话日志、必须可回放的事实（会话创建、命令块开始/结束、审批、审计等）；是 AI 上下文与审计的唯一来源，插件只能通过受控投影扩展其解释。
2. **Live events**：可丢弃的运行时事件（状态变化、焦点、布局、输出批次、块完成通知）；供 UI 消费，不写入日志。
3. **Capability / policy events**：可拦截的能力边界（`transport/connect`、`terminal/input`、`fs/*`、`ai/request`、`trust/approve` 等）；用 waterfall / serial 执行观察、改写、批准或拒绝。

**热路径约束**：终端输出不按字节广播给 JS，不得在每个渲染帧同步回调插件；原生层按块边界或限频快照派发。长期会话、PTY、块日志归原生存活，插件重载只重挂 UI/策略。

### 6. UI 扩展模型

- UI 壳层本身由插件贡献组装；宿主提供稳定的 slot id（如 `statusbar.*`、`sidebar.*`、`tab.*`、`pane.toolbar`、`settings.section`、`block.renderer`）与排序/分组规则。
- 插件贡献声明式 TSX / 组件与命令，不直接覆盖宿主任意视图树；需要整块视图时使用受控 slot 或原生组件注册。
- 主题通过 tokens / style 贡献，`tokens.json` 仍是设计数值源；主题插件不绕过设计权威。
- 所有 UI 贡献在卸载时自动取消挂载；插件不能在宿主渲染循环内执行同步重活。

### 7. 生命周期、组合与诊断

- 插件 manifest 至少声明：id、版本、宿主 API 兼容范围、签名、capabilities、依赖、贡献点。
- 支持启用 / 禁用 / 重载 / 卸载；失败插件隔离并回退，不阻塞终端启动；提供安全模式（禁用全部第三方插件）。
- 插件持久化状态使用宿主命名空间存储；会话、进程和块数据不依赖插件内存。
- CLI / 诊断界面可导出 profile 组合树、service 提供者列表、事件订阅者与插件错误。
- 宿主 API 从第一天做版本化契约；第三方只依赖公开声明，不访问内部模块。

## 选项与权衡

| 选项 | 结论 | 理由 |
|---|---|---|
| 自研 `ScanlineCore` / `TerminalEmulator` | 放弃 | 长期维护成本高；终端协议与 reflow 是成熟库已解决的问题；用户明确不自研模拟器 |
| 直接以 libghostty-vt 为默认底座 | 不作为默认 | 能力成熟，但违背 NSH 官方能力优先；保留为 M0 缺口时的 swap provider |
| 内置 `Terminal` + 原生适配层 | 采用 | 与 NSH 平台文字引擎、IME、视图和未来平台目标一致；Scanline 聚焦 OSC 133（应用层解析）、块存储与 AI 层 |
| 第三方插件可替换核心 service | 拒绝 | 终端持有 SSH 密钥、命令执行与会话审计，核心替换面必须受信任约束；开放扩展即可满足绝大多数需求 |
| 第一方功能使用私有 API | 拒绝 | 会产生双轨架构与 API 腐化；第一方同走公开扩展点，确保插件契约真实可用 |
| 直接引入 Cordis | 待 M0 验证 | 语义值得借鉴，但 NSH QuickJS 运行时兼容性和包体需实测；不兼容则实现轻量内核 |

## 后果

**正面**：

- 模拟器与 UI 基础组件由 NSH 官方演进，Scanline 减少自研面积。
- 插件模型有清晰的服务、事件、效果与权限边界，支持第一方和第三方统一扩展。
- 第三方插件默认无法触达热路径与密钥库，降低生态安全风险；隔离增强可后续以独立 mini app 补齐。
- 会话、PTY、块日志与插件生命周期解耦，插件重载不会中断终端。

**代价与待验证**：

- NSH 内置模拟器实测已确认：OSC 133 可由应用层 tee + 解析器处理；鼠标上报与 resize reflow 存在缺口，需评估上游/swap/原生逃生舱；OSC 133 的 shell 集成与块 UI 后续再看（2026-12-27 用户指示）。
- 官方 Extension 无每插件沙箱（同 VM、共享 `Access`），安全边界依赖签名信任、capability ceiling 与用户安装选择；需验证宿主 `updater_config` 下的激活/安装、UI slot/命令注册、卸载/重载回滚，以及 Windows 目标宿主行为。更强隔离（独立引擎 mini app/沙箱）作为可选增强另立项。
- 插件组合内核需要自建或适配，增加了早期基础设施工作；M0 先做最小内核 spike。
- 插件生态需要稳定的公开 API 与版本兼容策略，API 先窄后宽，避免过早承诺内部结构。

**M0 验证动作**见 `docs/gtd/next-actions.md` 的 `@m0-tech-validation` 分组。
