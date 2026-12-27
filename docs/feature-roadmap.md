# Scanline 特性列表与里程碑提案

> 依据:[competitive-landscape.md](research/competitive-landscape.md)(2026-11-08 调研)。
> 编号约定:P# = 调研文档痛点编号,G# = 机会缺口编号。
> 架构前提:nsh 应用外壳 + nsh 官方组件(nsh/base、nsh/desktop)+ NSH 内置 Terminal 模拟器(Rust/vte，平台原生文字引擎)+ portable-pty(ConPTY)/SSH 传输 + 微内核 + 全插件化(见 [ADR 0001](decisions/0001-plugin-architecture.md))+ 可插拔本地优先 AI。

---

## 一、定位一句话(经调研校准)

**全六平台原生(非 Electron)的 MIT 开源终端,自带 BYOK/本地优先的 AI 与本地审批执行范式,CRT 美学作为第一设计语言,免订阅。**

调研校准说明:缺口 G1 的原始表述是「GPU 原生渲染 + 全平台 + MIT + 内置 AI + 免订阅」;采用 nsh 后我们的渲染是「平台原生文字引擎」而非自研 GPU shader——但组合缺口依然成立且更宽:**六平台覆盖(Termius 有移动端但闭源订阅;Tabby 有 Web 但 Electron)+ MIT + BYOK AI + 免订阅,零竞品同时具备**(G1、G9、G10 交叉)。

## 二、特性列表(按优先级分层)

> **跨切面要求（2026-12-27 用户要求）**：界面支持多语言（NSH `locales/` + `t()`，当前 en / zh-CN，可扩展）与响应式布局（按窗口宽度 / `horizontalSizeClass` 自适应，RTL 随 locale）；所有里程碑交付均需满足。

### P0 — MVP 必备(v0.1)

| # | 特性 | 依据 | 说明 |
|---|---|---|---|
| 1 | 三桌面(Win/macOS/Linux)原生打包 | P1、G4 | nsh 三端原生(AppKit/Win32/GTK4);Windows 为验收基准平台(竞品最弱处+开发者主力机) |
| 2 | spawn shell + PTY/ConPTY 接线 | — | `write`/`onData`/`onResize` 三件套接 portable-pty |
| 3 | 键盘输入 → 字符输出的完整回路 | — | 一切的地基;nsh 内置 vte 模拟器先行 |
| 4 | 回滚缓冲区(跟随底部/停驻) | P4 | nsh 元素自带,scrollback 行数可配 |
| 5 | 文本复制/粘贴(含括号粘贴) | — | 元素支持括号粘贴;OSC 52 待验,不行走系统剪贴板 |
| 6 | 窗口 resize(含 PTY 同步) | — | onResize → 程序 |
| 7 | 基础配置文件(字体/字号/主题/scrollback) | P14 | TOML 单文件;「文件优先」范式从第一天确立 |
| 8 | 一个 CRT 配色主题 | G3 | 品牌锚点:ANSI 16 色重定义 + 光标样式;依赖「自定义配色」能力验证(M0) |
| 9 | 输入延迟预算测量 | P5 | 每次打包输出延迟数字;「快是特性」的可量化承诺 |

### P1 — 日常驱动 + 首批 AI(v0.2–v0.4)

| # | 特性 | 依据 | 说明 |
|---|---|---|---|
| 10 | 标签 + 分屏 | P4 | nsh 原生控件成本低;键盘优先导航 |
| 11 | 回滚搜索 | P4 | Ghostty 2026-03 才补上的 most-requested,我们不能缺 |
| 12 | **命令块核心适配层** 上线 | G5 | 在原生层 tee PTY 字节流并解析 OSC 133，建立命令块 / 会话日志与 AI 上下文模型；沿用 NSH 内置 Terminal 模拟器，缺口时才经 `TerminalEmulator` swap API 接入成熟库 |
| 13 | **命令块 UI**:每条命令一块,可复制/重跑/解释 | G5 | 所有 AI 特性的地基 |
| 14 | **解释这段输出**(块级) | P11 | 第一个 AI 特性:选块→LLM 解释,零执行风险 |
| 15 | 幽灵补全(prompt 处内联建议) | — | 灰字建议,Tab 采纳 |
| 16 | Ctrl+K 自然语言 → 命令 | — | 生成后进审批流,不直接执行 |
| 17 | BYOK 模型接入 | P9、P10、G6 | OpenAI 兼容端点 + Anthropic + Ollama 本地;无账号、无遥测、无抽成 |
| 18 | 连字/emoji/字体回退链 | P5 | 受平台文字引擎能力约束,能力验证后定深度 |
| 19 | CRT 主题族(≥3 套)+ 光标动画 | G3 | 主题层能做的复古,做到位 |

### P2 — 差异化纵深(v0.5+)

| # | 特性 | 依据 | 说明 |
|---|---|---|---|
| 20 | **AI 执行信任基础设施**:差异预览 + 本地审批 + 执行回放审计 | P11、G5 | 全行业空位:没有竞品有成熟的本地审批/回放范式;这是 Scanline AI 层的杀手特性 |
| 21 | Agent 分屏(承载 Claude Code/Codex CLI 等) | — | 终端感知 UI 包住第三方 agent,不做自家 agent |
| 22 | iOS/Android/Web 目标 | G1、G9 | nsh 独有能力;SSH 回家场景;Termius 的开源替代起点 |
| 23 | CRT 扫描线滤镜 | G3 | Web 端 CSS 叠层先行;桌面走自定义渲染器组件(原生组件逃生舱) |
| 24 | 图片协议:kitty graphics + Sixel + imgcat | P7、G8 | 四项全支持 = 超越所有竞品(G8:全支持者为零);受元素能力约束,可能需上游 PR 或自定义渲染器 |
| 25 | kitty keyboard protocol + OSC 8 超链接 | P7 | 键盘协议涉及元素键编码层,先验证再排期 |
| 26 | SSH 会话管理(主机库/密钥库,本地加密)+ **端口映射/隧道管理** + **SFTP 文件传输**(Xshell 式) | G9 | Termius 核心付费点的开源替代;本地 vault,不绑云;隧道与 SFTP 为用户明确需求(2026-11-09) |
| 27 | 性能 HUD(延迟/帧/单元格每秒) | P5 | 面向极客的透明度,也是我们自己的回归测试工具 |
| 28 | 自托管同步(可选) | P12、G9 | 端到端加密,服务端可自架;反 Termius 云锁定 |
| 29 | **微内核 + 全插件化组成**(2026-11-09 升格;2026-12-26 架构定案,见 [ADR 0001](decisions/0001-plugin-architecture.md)):内核 = NSH host / TSX runtime / `nshpkg` 加载与信任桥接 + 组合内核(service/inject/typed events/effects/commands)+ 原生终端热路径(PTY/VT/网格/OSC 133/块存储/渲染)+ 信任与持久化底座。第一方功能(会话类型/视图/AI/主题/命令面板/审批等)与第三方插件统一走公开扩展 API;第三方插件走 `nshpkg` 签名 TSX + QuickJS + capabilities(官方 Extension 与宿主同 VM、无每插件沙箱,2026-12-27 按签名信任模型接受;更强隔离作为可选增强),只扩展不替换核心服务;支持 profile/bundle 分层组合。红线:热路径不经过插件边界;宿主 API 先窄后宽 | — | Xshell/Termius 模式(2026-11-09 拍板)为基础,当日升格为全产品插件化;参考 Pi 官方客户端与 DeepSeek Harness/Cordis 的插件化组成。收益:API 纪律(v1.0 插件稳定性承诺从第一天为真)、生态、许可证隔离、按用户开关功能(可达「AI-optional」) |
| 30 | **远程桌面**会话类型集成(**排期待定**，2026-12-26 改为待定) | — | 候选技术路线(已查证):**IronRDP**(Rust 原生 RDP,模块化、为嵌入设计,含 WASM/Web 组件——与 Web 目标同屏复用);网易 UU 远程无公开 SDK(已证伪),后续可作为 provider 插件评估;RustDesk 为 AGPL 仅作参考实现;VNC 走现成 crate。是否进入 v1.0 及排期待定，先保留会话类型插件化接缝 |

### 明确不做(现阶段)

- 自家云服务/账号体系/遥测(P10、P12 是反面教材:Warp/Termius 的流失源头)
- 团队协作/Drive 类功能(市场已被 Warp 占,且与我们定位冲突)
- WezTerm 式自研 mux(tmux/ssh 已覆盖;持会话走 Mosh 评估)
- 自研 GPU 渲染引擎(仅当 nsh 原生引擎性能验证失败时才重新评估——M0 基准测试是裁决点)

## 三、里程碑(2026-11-08 调整:公开 MVP 门槛 = P2 完成)

> 调整说明:发布策略从「尽早公开发布」改为「打磨私藏、带差异化亮相」——公开发布的门槛上移到 P2 核心完成。
> **构建顺序不变**(P0 → P1 → P2,地基逻辑不可跳过),变的只是「什么时候对外宣布」。
> 风险对冲:为避免「发布太晚、反馈太迟」,Alpha A 起即建 3–5 人 dogfood 圈,反馈闭环照常运转。

### M0 — 技术验证尖刺(现在,1–2 周当量,**Linux 无头验证**)
**目的:在写正式代码前,用一次性 spike 裁决风险。当前开发机为 Linux 无头环境,通用层用 headless / tui / web / Xvfb GTK 验证;Windows 真机实测(ConPTY、DirectWrite、Win32 宿主与性能等)延后到发布前再议,不作为 M0 或当前开发的阻塞项(2026-12-27 用户裁决)。执行动作与勾选见 `docs/gtd/next-actions.md` 的 `@m0-tech-validation`;本节只定义裁决范围。**
- NSH 内置 Terminal 元素 + PTY/ConPTY 接线:重输出场景测延迟与吞吐,验证 `write_bytes` 与非 UTF-8 字节分片
- NSH 内置模拟器能力边界:OSC 133（已确认走应用层 tee + 解析器，集成后续再看）、鼠标上报、结构化网格/文本访问、自定义 ANSI 配色、连字;确认缺口是否触发 `TerminalEmulator` swap 成熟库
- 插件体系:NSH `nshpkg` 第三方加载 / capability 收窄 / 多插件生命周期;官方 Extension 无每插件沙箱已接受（签名信任模型，隔离为可选增强）;组合内核能否复用 Cordis 核心或需轻量自建

> 2026-12-27 用户裁决：Windows 真机实测统一延后到发布前再议，不阻塞 M1–M3 的开发推进；以下各里程碑中的 Windows 真机验收项在发布前补齐（发布时再商量细节）。

### M1 = Alpha A「First light」(内部,**仅 Windows**)
P0 九项(打包仅 Windows)。不公开发布;自用 + dogfood 圈。出口标准:Windows 上开发者愿意拿它当日常 shell 窗口,延迟预算达标。

### M2 = Alpha B「Daily driver」(内部,**仅 Windows**)
特性 10–12 + 19(标签/分屏、回滚搜索、命令块核心适配层、命令块 UI、CRT 主题族)。出口标准:NSH 内置 Terminal 模拟器驱动全部界面(硬缺口时经 swap API 接成熟库),命令块数据模型落地。

### M3 = Alpha C「AI surfaces」(内部,**仅 Windows**)
特性 13–17(解释输出、幽灵补全、Ctrl+K、BYOK 三端点)。出口标准:纯本地模型路径零云依赖可用。

### M4 = Beta「Differentiated」(P2 核心 + 平台铺开)
**进入条件:Windows 侧 M1–M3 全部出口标准达成。**
- 第一步(特性):信任基础设施、agent 分屏、扫描线滤镜(20–22),信任基础设施最优先
- 第二步(平台铺开,顺序执行,每平台以「功能对齐 + 性能预算达标」为移植完成标准):
  1. **macOS + Linux** 移植(nsh 同一代码库,重点回归 GTK/AppKit 集成差异)
  2. **Web** 目标(`nsh run --target web`)
  3. **Android** 目标(APK 分发;移动端以 SSH/WS 连回开发机为主)
- iOS 不在发布门槛,发布后跟进

### **MVP = M4 完成 = 公开发布时刻**
**发布门槛:桌面三平台 + Web + Android。** 品牌 + 差异化一起亮相(HN/Product Hunt 首发)。

### 发布后 → v1.0(强制清单,非可选)
iOS、图片协议四项全支持、kitty keyboard protocol、SSH 主机库(含端口映射/隧道管理、SFTP 文件传输——Xshell 式)、会话插件机制阶段二(进程外 provider)、性能 HUD、自托管同步。（远程桌面排期待定，不列入当前强制清单。）

### v1.0「Stability = 完整版」
**最终版本必须完整:除排期待定项外特性无一豁免**(2026-11-08 拍板，2026-12-26 远程桌面改为待定)。上述强制清单全部落地 + 协议/配置/AI 插件稳定性承诺、全平台包管理器分发、文档站、发布节奏承诺(G7:活跃维护本身是卖点)。

## 四、MVP 圈定(2026-11-08 新定义)

**公开 MVP = P0 + P1 + P2 核心集全部落地:三桌面 + Web + Android 的原生终端,命令块 AI + 执行信任基础设施(差异预览/本地审批/回放)、agent 分屏、CRT 主题族与扫描线滤镜,MIT 开源,免订阅。**
(Android 首要进门槛:APK 直接分发;iOS 因商店审核门槛,发布后跟进。)
**最终版本(v1.0)必须完整:除远程桌面排期待定外，P2 全部特性无一豁免**——发布后强制清单:iOS、图片协议全支持、kitty keyboard protocol、SSH vault、自托管同步、性能 HUD。

## 五、决策记录

1. **移动端与发布门槛**(2026-11-08 拍板):**Android 首要支持、进发布门槛**——APK 直接分发无商店审核,发布门槛最低;iOS 因 App Store 审核/开发者账号费用,发布后跟进。
2. **完整性承诺**(2026-11-08 拍板,2026-11-09 扩充,2026-12-26 调整):**最终版本(v1.0)必须完整**,除远程桌面排期待定外,P2 特性无一豁免。图片协议/键盘协议/SSH vault(含文件/隧道/会话类型)/同步/HUD 为「发布后 → v1.0 强制清单」,不是可选 fast-follow,不允许无限期拖延。远程桌面排期待定，不列入 v1.0 强制清单。
3. **平台策略**(2026-11-09 拍板,2026-12-26 调整,2026-12-27 更新):**Windows 为 M0–M3 的交付目标平台**——M0–M3 产品范围仍仅 Windows,达到出口标准后才逐一兼容其他平台(顺序:macOS/Linux → Web → Android;iOS 发布后跟进)。当前开发机为 Linux 无头环境,日常可用 headless / tui / web / Xvfb GTK 做通用层快反馈;Windows 真机实测(ConPTY、DirectWrite、性能等)延后到发布前再议(2026-12-27 用户裁决),不作为当前开发前置条件;web/TUI/headless 仍不能替代 Windows 真机验收证据。不做多平台产品并行开发;每进入一个新平台,以「功能对齐 + 性能预算达标」为移植完成标准。
4. **RDP 与会话插件**(2026-11-09 拍板，2026-12-26 远程桌面排期改为待定):远程桌面（候选路线 = IronRDP）是否进入 v1.0 及排期待定，不列入当前强制清单;UU 远程作为后续扩展——会话插件机制(阶段二)就绪后,以 provider 插件形式接入;会话类型从 MVP 起走 SessionType trait 注册表,为插件化预留接缝。
5. **全产品插件化**(2026-11-09 拍板,2026-12-26 细化):Scanline = 微内核 + 插件组成(见特性 29 与 [ADR 0001](decisions/0001-plugin-architecture.md))——第一方功能同走公开扩展 API,第三方插件走 `nshpkg` 且只扩展不替换核心服务;热路径(VT 解析/网格/块存储/渲染)留原生内核;「AI-optional」成为可能(整组 AI 插件可关闭)。
6. **NSH 官方能力优先与不自研模拟器**(2026-12-26 拍板):默认使用 NSH 内置 `Terminal` 模拟器与 `nsh/base` / `nsh/desktop` 官方组件;不自研模拟器;仅当 M0 验证发现硬缺口时,才通过 `TerminalEmulator` swap API 接入成熟库或以原生组件逃生舱补齐。详见 [ADR 0001](decisions/0001-plugin-architecture.md)。
7. **插件隔离模型**(2026-12-27 拍板):接受 NSH 官方 Extension 与宿主同 VM、无每插件沙箱的现状——签名包按宿主代码同等信任，安装属于用户选择；capability ceiling 与 Scanline 宿主业务授权仍在原生层检查。更强隔离（独立引擎 mini app/其他沙箱）作为可选增强，不阻塞插件体系。
8. **OSC 133 后续再看**(2026-12-27 用户指示):OSC 133 解析/块存储与 bash 端到端原型已验证，余下 shell 集成、控制序列清洗、块 UI 与 Windows/ConPTY 侧验证暂缓，不作为当前 M0 阻塞项。
9. **Windows 真机实测延后到发布前**(2026-12-27 用户裁决):真机实测在发布时再做，届时再商量细节；不必提前验证可行性，不作为 M0 或当前开发的阻塞项。相关验收项见 `docs/gtd/waiting.md`。

> 已作废的旧决策点:标签/CRT 主题「进不进 MVP」——P2 全量视角下自然在列,无需再议。
