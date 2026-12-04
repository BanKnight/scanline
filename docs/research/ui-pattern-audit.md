# Scanline UI 交互范式差距审计(UI Pattern Audit)

> 调研日期:2026-11-27。方法:WebFetch 直取官方文档/README/官网特性页(一手来源);WebSearch 当周配额耗尽,竞品发现依赖既有调研 + 官方站点直取。ghostty.org 本期不可达(2026-04 迁自托管),其条目经 [competitive-landscape.md](competitive-landscape.md)(2026-11-08,含官网一手链接)复核后引用,标注「基线复核」。
> 范围:**UI 交互范式层**——「竞品普遍有/做得好,而 Scanline 设计包没有或未考虑」。战略/痛点层见 [competitive-landscape.md](competitive-landscape.md)(P1–P15、G1–G10),本文不重复。
> 对照面:`scanline-uiux/src/design_spec.md` v1.6(§0–§10)+ `index.html`(40 页)+ [feature-roadmap.md](../feature-roadmap.md)(明确不做清单)。「Scanline 现状」列均经设计包原文/原型逐条核对,未臆断。
> 条目数:44(已覆盖/等价验证 6 条,差距 38 条)。查不到一手来源的不单列:JuiceSSH(官网不可达、无公开仓库)并入触控键位栏既有结论。

---

## 阅读动线

- **快速看差距** → 本节下方 TL;DR(10 条,按支撑度×成本排序);
- **复核某条现状是否属实** → 「审计口径」判例 + §一对应 1.x 表(现状列均标注规格节/原型文件);
- **排期与派工** → 「三、建议动作汇总」(A/B/C/D 四档共 23 条,其中 12 条为纯规格行,零页面成本);
- **需要拍板的分叉** → 「开放问题」(6 条,均牵动铁律或归属判断流程,本审计不替答);
- **查证出处** → 「四、来源链接汇总」(全部一手来源)。

---

## TL;DR(差距 TOP 10)

> 排序按「对产品定位(信任基础设施/移动端/AI-optional)的支撑度 × 补齐成本」综合;每条在本表之后的一、三两节有落点与成本。
1. **片段/参数化命令库缺失**——Termius Snippets、Warp Workflows、Xshell 快速命令三家共有;Scanline 只有块历史重跑与 NL 生成,没有用户自建、可检索、可注入的命令资产层(§6 命令面板无「片段」作用域)。
2. **SSH 迁移动线缺失**——Termius 支持 ~/.ssh(ssh_config/known_hosts/密钥)与 PuTTY/MobaXterm/SecureCRT 一键导入;Scanline 主机库(§6.2)只能手工新建。
3. **信任基础设施只有上半场**——Warp 有权限档位(Agent Decides / Always ask / Always allow / Never)+ 正则白/黑名单管理;Scanline 审批三选的「白名单(可撤销)」没有管理面。
4. **SSH 安全基线未规格化**——首连主机指纹确认与 known_hosts 管理(Termius 标准 vault 数据)在 Scanline 全包无着落。
5. **全局热键窗口(Quake)缺位**——iTerm2 Hotkey Window、Tabby Quake console 是桌面终端标配;§10.3 快捷键总表无全局唤起行。
6. **移动端只覆盖终端流**——手机七页(§7.6)无 SFTP/隧道页;Termius 移动端三者皆有。
7. **密钥库只能导入**——Termius 支持应用内生成 Ed25519/ECDSA/RSA/FIDO2/生物识别密钥;Scanline 密钥段原型只有「导入」。
8. **异步感知缺失**——OSC 9;4 进度(Tabby/Ghostty)与完成 OS 通知(Tabby)均无;长任务切走后没有回来看看的理由提示。
9. **AI-optional 的输入降级缺环**——幽灵补全(§4)是 AI 路径;未配模型时输入辅助空缺,而 WindTerm/iTerm2 的非 AI 本地历史补全零模型可用。
10. **配置热重载未承诺**——WezTerm「configuration file with hot reloading」;Scanline「文件优先」(特性 7 + §3.3 TOML 直通)未写明改文件即生效。

---

## 审计口径(现状判例)

「Scanline 现状」列按五级判定,判例如下,便于复核:

| 判级 | 含义 | 判例 |
|---|---|---|
| 缺失 | 设计包全无对应概念 | 首连指纹确认:§6.2 主机库只管「连接前」,不管「第一次连接时的身份核验」 |
| 部分有 | 相邻能力存在,但关键交互面缺口 | 密钥生成:密钥库三页(§6.2)有指纹/引用/agent 转发,但原型只有「导入」入口 |
| 等价覆盖 | 形态不同但职责已被更强范式承担,不建议照抄 | Instant Replay:块历史(§5)按命令维度留存全输出,时间轴回放失去必要性 |
| 已覆盖 | 设计包已画/已写,本表仅作验证性对照 | AI Autofix:§4 terminal-ai-explain 的「生成修复命令需确认」与 Warp 同范式 |
| 有意不做 | 与 roadmap「明确不做」或设计铁律冲突 | tmux -CC:归入自研 mux 不做决策;Workspace 与层级铁律冲突 |

> 列说明:已有页面与规格节随文标注,不臆断;回滚搜索(§4.1)、性能 HUD(§4.2)、图片输出(§4.3)等已核对为「已有」的条目不再出现在差距表。建议分为:改规格一行 / 改现有页 / 新页 / 新批次 / 低优 / 不做。

---

## 一、逐界面面范式对照

### 1.1 终端输入与执行

> 对照面:§4 输入区(NL chip + 等宽输入)+ §6 命令面板。本面是「命令从哪来」的问题——竞品的答案普遍是「历史 + 片段库 + AI」三源,Scanline 目前只有历史(块重跑)与 AI 两条。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| 片段库/参数化工作流 | [Termius Snippets](https://docs.termius.com/terminal/snippets.md) · [Warp YAML Workflows](https://docs.warp.dev/terminal/entry/yaml-workflows/) · [Xshell 快速命令](https://www.netsarang.com/en/xshell/) | 命令可命名保存、参数化(`{{args}}`)、按名检索,侧栏/面板 PASTE 或 RUN 注入,Termius 还可 Run in all tabs | **缺失**:块历史可重跑(§5),但无用户自建命令资产层;命令面板(§6)三合一作用域无「片段」 | 命令面板加「片段」作用域 + 块详情「存为片段」;管理面并入块历史或 v1.x 新页 |
| 多会话同步输入 | [WindTerm Sync Input](https://github.com/kingToolbox/WindTerm) | 一条输入同步广播到多个已选会话,批量运维场景 | **缺失**:标签条(§4)无同步输入语义 | 规格注记(§4):同组会话「广播输入」开关,v1.x |
| 非 AI 本地历史补全 | [WindTerm Auto Completion](https://github.com/kingToolbox/WindTerm) · [iTerm2 Autocomplete](https://iterm2.com/features.html) | 基于窗口内出现过的词/历史命令零模型补全(Cmd+;) | **部分有**:幽灵补全(§4)为 AI 路径,未配模型=引导态(铁律 7),输入辅助空缺 | 规格注记(§4 幽灵态):零模型降级=本会话块历史候选,状态栏标注「本地」来源 |
| 粘贴历史栈 | [iTerm2 Paste History](https://iterm2.com/features.html) · [WindTerm Paste Dialog](https://github.com/kingToolbox/WindTerm) | 最近复制/粘贴内容可回溯再粘 | **缺失** | 低优:可作面板第四作用域;块历史已承担命令复用,宁缺勿滥 |
| 多行草稿输入 | [Xshell Compose Pane](https://www.netsarang.com/en/xshell/) | 发送前多行起草、整体下发 | **部分有**:输入区单行(NL chip + 等宽输入,§4) | 改规格一行(§4):⇧Enter 换行草稿态,回车整块下发 |

### 1.2 终端输出与块

> 对照面:§4 块流(含 §4.3 图片面)+ §5 块历史。Scanline 的块模型在此面领先,差距集中在「输出类型的丰富度」与「输出驱动的被动感知」(进度/通知/触发)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| OSC 9;4 进度入标签 | [Tabby Progress detection](https://github.com/Eugeny/tabby) · Ghostty [1.2.0](https://ghostty.org/docs/install/release-notes/1-2-0)(基线复核) | 把 OSC 9;4 任务进度渲染到标签(百分比/停止态) | **缺失**:运行块=黄点(§4 streaming),标签条无进度 | 改规格一行(§4 标签条):OSC 9;4 → 标签进度;与特性 25 协议批同验收 |
| 富内联预览 | [Wave](https://github.com/wavetermdev/waveterm) | md/图片/视频/PDF/CSV/目录输出直接块内预览 | **部分有**:仅图片面(§4.3);块模型已预留 `output_media.kind` | 新批次候选(v1.x):kind 扩展 md/csv,数据层不动 |
| 输出正则触发器 | [iTerm2 Triggers](https://iterm2.com/features.html) · [Xshell trigger actions](https://www.netsarang.com/en/xshell/) | 输出匹配正则 → 高亮/通知/动作 | **缺失** | 低优:插件方向(特性 29);规格只留扩展点注记 |
| 完成通知 | [Tabby Notification on process completion](https://github.com/Eugeny/tabby) | 命令结束发 OS 通知(失焦/后台场景) | **缺失**:退出码只落块档(§8) | 改规格一行(§3.3 终端行为):「完成通知」行 |

### 1.3 搜索与导航

> 对照面:§4.1 回滚搜索 + §5 块历史检索 + §6 命令面板三合一。检索入口已齐,差距在「结果→动作」的最后一厘米(模式选中、键盘选区)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| Quick Select 智能选中 | [WezTerm Quick Select Mode](https://wezterm.org/features.html) · [iTerm2 Smart Selection](https://iterm2.com/features.html) | URL/IP/hash/文件名模式识别,一键选中复制(支持自定义正则) | **缺失**:回滚搜索有(§4.1),模式提取无 | 改规格一行(§4 块交互):块内自然文本 URL/IP 悬停识别+点击复制(OSC 8 之外) |
| 键盘复制模式 | [WezTerm Copy Mode](https://wezterm.org/features.html) · [iTerm2 Copy Mode](https://iterm2.com/features.html) | 纯键盘移动做选区复制(vi 语义) | **缺失**:块输出选区未规格化(仅设置›鼠标「选中即复制」§3.3) | 规格注记(§8 关键规则):块内选区/复制语义;vi 模式 v1.x 低优 |
| 即时回放 | [iTerm2 Instant Replay](https://iterm2.com/features.html) | 按时间轴回放已被冲掉的屏幕内容 | **等价覆盖**:块模型按命令维度留存全输出,块历史(§5)+审计轨迹即回放面 | 不做:块范式取代时间轴回放,避免双轨 |

### 1.4 会话与标签

> 对照面:§4 会话标签条 + §10.3 快捷键总表。Scanline 以「标签条 + 会话类型图标」为骨架;竞品在「会话从哪唤起」(全局热键)与「会话如何组织」(树/工作区)两个维度有更多存量范式。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| 全局热键窗口/Quake | [iTerm2 Hotkey Window](https://iterm2.com/features.html) · [Tabby Quake console](https://github.com/Eugeny/tabby) | 全局快捷键从任何应用唤起/收起终端窗 | **缺失**:§10.3 总表无全局唤起行(设置›快捷键「全局」组可承载) | 新页候选(浮层型迷你会话窗)+总表加行;最低成本先规格注记 |
| 会话树/嵌套分组 | [WindTerm Session dialog and session tree](https://github.com/kingToolbox/WindTerm) | 会话按文件夹/树组织管理 | **部分有**:标签条平铺+类型图标(§4);块历史按会话筛选(§5) | 低优(v1.x):标签条分组折叠;不引入会话树目的地(层级铁律 1) |
| tmux -CC 控制模式 | iTerm2 tmux 集成([features](https://iterm2.com/features.html)) | tmux 会话映射为原生标签/窗格 | **有意不做**:自研 mux 明确不做(roadmap);tmux 以全屏接管(§4)兼容形态运行 | 维持;持会话走 Mosh 评估(roadmap) |
| 命名工作区 Workspace | [WezTerm Workspaces](https://wezterm.org/features.html) | 命名的标签/窗口集合整体切换 | **有意不做**:与层级铁律(≤3、目的地平级)冲突;组织职责归块历史/主机库(§2) | 不做 |

### 1.5 主机与凭据管理

> 对照面:§6.2 主机库三页 + §3.5 同步。骨架(分组/服务 chips/密钥引用)完整;差距集中在「数据的进入方式」(导入/生成)与「连接的第一信任时刻」(首连核验)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| ~/.ssh 与第三方客户端导入 | [Termius Import](https://docs.termius.com/getting-started/import-existing-hosts.md) | 导入 ~/.ssh(ssh_config/known_hosts/密钥)及 PuTTY/MobaXterm/SecureCRT/CSV | **缺失**:§6.2「＋」=新建主机/导入密钥,无主机批量导入 | 新页(导入向导 sheet:选源→预览→入库)+§6.2 补行;迁移动线优先级高 |
| 应用内密钥生成 | [Termius SSH keys](https://docs.termius.com/keychain/ssh-keys-and-certificates.md) | 生成 Ed25519/ECDSA/RSA/FIDO2/生物识别密钥,可设口令 | **缺失**:密钥段原型仅「导入」(sessions-hosts-keys.html);agent 引用已有 | 改现有页:密钥段「＋」加「生成密钥」行;§6.2 补句 |
| 共享认证身份 | [Xshell Auth profiles](https://www.netsarang.com/en/xshell/) · [Termius Identities](https://docs.termius.com/keychain/identities.md) | 认证档案建一次多主机引用,改一处全局生效 | **部分有**:密钥可被多主机引用(§6.2 KeyEntry.used_by);用户名等身份仍随主机各配 | 改规格一行(§6.2 主机编辑):认证组可引用「身份条目」,与 KeyEntry 同范式 |
| 服务器监控仪表盘 | [ServerCat](https://servercat.app)("Server Status, Docker Management and SSH client") | 服务器资源状态+容器管理与 SSH 一体化 | **缺失**:主机行只有服务 chips+最近连接(§6.2) | 不做(超范围);监控属插件生态候选(特性 29),v1.x 再议 |
| 首连指纹确认/known_hosts | [Termius(known_hosts 作 vault 数据导入管理)](https://docs.termius.com/getting-started/import-existing-hosts.md) | 首连核验主机指纹,入库后可管理 | **缺失**:§6.2 密钥行有指纹展示,主机首连确认流程与 known_hosts 管理未规格化 | 规格注记:首连确认浮层归审批层同范式(§6);known_hosts 管理 v1.x |

### 1.6 文件传输

> 对照面:§6.1 sessions-file(Xshell 式单栏)。传输的「发起」已覆盖(拖拽/队列),差距在「传输的例外处理」(冲突/续传)与「传输之外的操作」(编辑)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| 双栏 SFTP | [Termius SFTP](https://docs.termius.com/organize-and-connect-to-hosts/managing-files-with-sftp.md) | 本地/远端双栏并排,栏间拖拽(最多两个活动 SFTP 栏) | **部分有**:单栏路径栏+文件表+队列+拖入传输(§6.1 sessions-file) | 规格注记(§6.1):单栏+拖拽为基准,双栏为可选布局(v1.x) |
| 传输冲突与续传 | [Termius Transfers(冲突通知:replace / keep both)](https://docs.termius.com/organize-and-connect-to-hosts/managing-files-with-sftp.md) | 同名冲突显式询问(替换/双保留) | **缺失**:队列有暂停/取消(§6.1),冲突策略/断点续传未写 | 改规格一行(§6.1 队列):冲突策略行(替换/双保留/跳过);续传 v1.x |
| 远程文件编辑 | [Wave](https://github.com/wavetermdev/waveterm) | 内置语法高亮编辑器直接编辑远程文件 | **缺失**:文件会话仅浏览/传输(§6.1) | 新批次候选(v1.x):编辑器=插件,与会话类型注册表契合 |
| Zmodem | [Tabby](https://github.com/Eugeny/tabby) · [WindTerm](https://github.com/kingToolbox/WindTerm) | 终端内 rz/sz 触发传输(嵌入式/串口场景仍常用) | **缺失** | 低优:插件;待串口类会话(v1.x)一并评估 |

### 1.7 隧道与端口

> 对照面:§6.1 sessions-tunnel(仪表+规则表+事件)。规则类型(L/R/SOCKS5)已对齐 Termius 三分法;差距在规则的生命周期(持久化)与可解释性(等效命令)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| 规则向导+集中启停 | [Termius Port Forwarding](https://docs.termius.com/organize-and-connect-to-hosts/port-forwarding-and-tunneling.md) | 新建向导逐参解释;所有规则单页集中、双击启停 | **部分有**:规则表+单规则暂停(§6.1 sessions-tunnel);向导/集中启停缺 | 改现有页:创建走向导式分组(与主机编辑同构);规则表启停语义写明 |
| 规则持久化+等效命令对照 | [Termius(规则 ≡ ssh -L/-R/-D)](https://docs.termius.com/organize-and-connect-to-hosts/port-forwarding-and-tunneling.md) | 每条规则给出可读的标准 ssh 命令对照,规则跨会话保存 | **缺失**:§6.1 规则表为会话级,持久化归属与等效命令未写 | 改规格一行(§6.1):规则存 Host/全局规则库;详情展示等效 ssh 命令(信任透明同源) |

### 1.8 移动端触控

> 对照面:§7.6 Android 派生容器七页(触控键位栏/粘滞 Ctrl)。键位输入已吸收 Termux 范式;差距在「手势语义」「会话切换动线」与「连接类会话的移动端存在感」。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| extra keys 自定义 | [Termux Touch Keyboard](https://wiki.termux.com/wiki/Touch_Keyboard) | 键位行全可配(termux.properties `extra-keys`/`extra-keys-style`)+上滑 popup+宏键 | **部分有**:触控键位栏已建、键位集 TOML 可配(§7.6);无自定义 UI、无宏/popup 语义 | 改规格一行(§7.6):键位集编辑=设置›终端行为移动端子页;宏键/popup 低优 |
| 会话抽屉/快速切换 | [Termux Terminal Settings(会话快捷键+左抽屉)](https://wiki.termux.com/wiki/Terminal_Settings) · [Blink(swipe 切换会话)](https://github.com/blinksh/blink) | 抽屉列会话/滑动切会话,新建一键可达 | **部分有**:切换/新建收敛到应用栏 ⋯(§7.6),层级偏深 | 改现有页(terminal-mobile):应用栏 ⋯ 下拉=会话列表(现会话+新建+类型);横滑切会话作手势候选 |
| 触控手势语义表 | [Termius Mobile Terminal](https://docs.termius.com/terminal/mobile-terminal.md) · [Blink](https://github.com/blinksh/blink) | 双击=Tab、双指捏合缩放字号、长按+滑移光标、空格滑动精细移动 | **缺失**:§7.6 只定义键位栏与 44px 目标,选择/缩放手势未规格化 | 改规格一行(§7.6 补手势表):双击 Tab/双指缩放/长按选择;与 iOS 对照稿同批核 |
| 移动端片段/历史快注 | [Termius(键盘上方侧栏:扩展键盘+Snippets+历史)](https://docs.termius.com/terminal/mobile-terminal.md) | 输入附件侧栏一键注入片段、历史重跑、历史存为片段 | **部分有**:命令面板悬浮球三合一(palette-mobile,§7.6);无输入附件侧栏 | 规格注记(§7.6):键位栏上方可加「历史 chip」行;片段页 v1.x |
| 移动端 SFTP/隧道页 | [Termius mobile(SFTP+Transfers;端口转发)](https://docs.termius.com/organize-and-connect-to-hosts/managing-files-with-sftp.md) | 移动端具备完整文件传输与转发管理 | **缺失**:手机七页(§7.6)无 SFTP/隧道/桌面页 | 新批次(mobile-sftp / mobile-tunnel 各一页,铁律 5 同构;iOS 沿用 §7.0 映射) |

### 1.9 AI 交互

> 对照面:§4 AI 解释/幽灵补全 + §6 审批 + agent 窗格。信任链(解释→预览→审批→审计)已完整且领先;差距在审批的「上游配置面」(档位/名单)与「上下文的用户控制」(规则)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| AI Autofix/修复建议 | [Warp AI Autofix](https://docs.warp.dev/agents/local-agents/active-ai/) | 出错时「Generating fix」横幅→diff 预览→Accept/Dismiss | **等价覆盖**:块失败→AI 解释 popover+「生成修复命令」需确认(§4 terminal-ai-explain);建议≠执行范式一致 | 无需动作;可借鉴 diff 式「影响预览」措辞(§6) |
| Agent 权限档位+白/黑名单管理 | [Warp Agent Profiles](https://docs.warp.dev/agents/capabilities/agent-profiles-permissions/) | 每能力档位(Decides/Always ask/Always allow/Never)+正则 allowlist/denylist,黑名单优先 | **部分有**:审批三选含「白名单(可撤销)」(§6/§8 链路);无档位体系与管理面 | 新页(设置内「执行权限」页:档位分段+白名单列表+撤销;黑名单=内置默认+用户追加) |
| Agent 上下文规则 | [Warp Rules(AGENTS.md/Global)](https://docs.warp.dev/agents/capabilities/rules/) | 全局/项目两级规则自动注入 agent 上下文,引用可见 | **缺失**:上下文固定链=块→会话摘要(§8 关键规则 2),无用户规则层 | 规格注记(§3.1 AI 行为组):「agent 规则」行(本机 TOML,注入时标注来源);低优 |

### 1.10 主题与外观

> 对照面:§3.2 外观页 + §6.3 主题试穿。CRT 主题族+试穿确认是独有面;差距在生态入口(第三方配色导入),边界在恒深立场(背景图/透明不做)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| 第三方配色/主题导入 | [Blink(自定义主题与字体)](https://github.com/blinksh/blink) · [Tabby(主题生态)](https://github.com/Eugeny/tabby) · Ghostty 内置主题库(基线复核) | 社区配色方案(.itermcolors/.Xresources 等)导入即用 | **缺失**:CRT 主题族 3 套+试穿(§3.2/§6.3),无导入路径 | 改现有页(外观页):「导入配色」行→映射语义 token 生成皮肤层;主题包=插件入口(特性 29) |
| 背景图/窗口透明 | [Wave(background images/tab themes)](https://github.com/wavetermdev/waveterm) · iTerm2 Profiles | 终端背景图与透明度自由定制 | **有意不做**:终端面恒深+CRT 第一设计语言(§7.3);皮肤层只重映射语义 token | 不做;设置›外观页以「恒深立场」文案显式表达 |
| 每主机/每会话外观 | iTerm2(Automatic Profile Switching) · [Xshell per-session color schemes](https://www.netsarang.com/en/xshell/) | 按主机/会话自动切换配色或外观档 | **缺失**:主题为全局(§7.3) | 低优(v1.x):主机编辑加「会话配色」引用主题族;先不做 |

### 1.11 设置与配置

> 对照面:§3.1–3.5 设置七组 + 特性 7 TOML。GUI↔文件双向已成立;差距在「文件改了怎么办」(热重载)与插件管理的收编节奏。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| 配置热重载 | [WezTerm("configuration file with hot reloading")](https://wezterm.org/features.html) | 配置文件保存即生效,另有 ReloadConfiguration 命令 | **缺失**:TOML 单文件(特性 7)+「配置目录直通 TOML」(§3.3),热重载未承诺 | 改规格一行(§3.3):「TOML 热重载」+命令面板注册 Reload Config 命令 |
| 配置仓库化同步 | [Tabby sync-config(Gist/Gitee)](https://github.com/Eugeny/tabby) | 配置/键位同步到 Gist 等外部仓库 | **部分有**:自托管 E2E 同步(§3.5,范围含设置 TOML) | 不做(插件候选):跨设备已由 §3.5 覆盖;git 化属极客路径 |
| 插件市场/管理 UI | [Tabby(插件从设置视图直接安装)](https://github.com/Eugeny/tabby) | 设置内浏览/安装/卸载插件 | **已覆盖(探索稿)**:插件管理页暂存 `_drafts/`,待插件设计定型收编(§3.4) | 维持现状;收编时吸收「从设置内安装」动线 |

### 1.12 安全与审计

> 对照面:§6 执行审批 + §5 审计轨迹 + §3.3 诊断。审计回放面已超竞品(块维度);差距在「会话之外的安全层」(粘贴确认/应用锁)与首连核验(见 1.5)。

| 范式 | 代表竞品(链接) | 竞品做法一句话 | Scanline 现状 | 建议 |
|---|---|---|---|---|
| 不安全粘贴确认 | [Tabby(multiline paste warnings)](https://github.com/Eugeny/tabby) · Ghostty 1.2 unsafe paste confirmation(基线复核) | 粘贴含换行/命令字符时弹确认,防剪贴板投毒 | **缺失**:有括号粘贴(特性 5),无粘贴确认 UI | 改规格一行(§4 输入区):粘贴多行→确认浮层(与审批层同视觉);可设不再提醒 |
| 应用锁/生物识别 | [WindTerm(Locking screen)](https://github.com/kingToolbox/WindTerm) · [Termius SSH ID/生物识别密钥](https://docs.termius.com/ssh-id-passkeys-for-ssh/ssh-id-security.md) | 应用级锁屏/生物识别保护会话与密钥 | **缺失**:移动端页(§7.6)与设置均无锁 | 改规格一行(§3.5 新「安全」行):移动端生物锁+桌面失焦自动锁(低优) |
| 会话日志/审计回放 | [Termius Session logs](https://docs.termius.com/organize-and-connect-to-hosts/session-logs.md) | 会话级日志留存与回看(Team 付费功能) | **等价覆盖**:审计轨迹 4 类事件(§5 块详情)+日志导出不含命令输出(§3.3 关于) | 无需动作;块审计是更强范式,保持 |

---

## TOP 5 差距详述(建议优先处理的落点)

**① 片段库/参数化命令库**——竞品证据:Termius Snippets(packages 组织、PASTE/RUN 注入、Run in all tabs)、Warp YAML Workflows(`name`+`command`+`arguments`,`Ctrl+Shift+R` 检索)、Xshell Quick commands(常用命令按钮)。落点:§6 命令面板注册「片段」作用域(与块检索同级);数据模型加 `Snippet { id, name, command, params[], origin }`;入口用块详情「存为片段」(与收藏同范式)。成本:规格一节 + 面板一行,管理页可后置。

**② 主机批量导入**——竞品证据:Termius 一次导入 ~/.ssh 全量(ssh_config/known_hosts/密钥,JumpHost 转换为主机链)与 PuTTY/MobaXterm/SecureCRT 三大存量客户端。落点:§6.2 主机库「＋」菜单加「导入」;新页为 sheet(选源→勾选预览→入库),导入策略对齐 P12 反云锁定立场(纯本地解析,ProxyCommand 等不支持项显式列出不导入)。成本:一页 sheet + §6.2 两行规格。

**③ 执行权限管理面**——竞品证据:Warp Settings›Agents›Profiles 每能力四档 + 正则 allowlist/denylist(黑名单优先);Scanline §8 审批链路已有「allowlist 存本地可撤销」,但 UI 无处安放。落点:设置›AI 模型组新增「执行权限」组页(与外观页同构):档位分段(每次询问/名单内自动/全询问)+ 白名单行列表(可撤销,与 §6 审批三选同词汇)。这是特性 20 信任基础设施的闭环面,缺它则「白名单」只进不出。成本:一页,组件全部复用现有设置页骨架。

**④ 首连指纹确认**——竞品证据:Termius 将 known_hosts 作为 vault 一等数据(导入/管理);OpenSSH 生态的 TOFU(信任首次使用)是 SSH 安全基线。落点:§6 首连确认浮层(指纹+算法+「信任并连接/取消」二选),视觉走审批层红头同范式;决定写入 Host 记录,后续指纹变更 → 黄横幅警告(与断线重连同构)。规格先行,浮层可与 trust-approval 共用骨架。

**⑤ 移动端会话类型页**——竞品证据:Termius 移动端具备 SFTP(Transfers 视图+冲突通知)与端口转发规则管理;Scanline 手机七页只覆盖「终端流 + 管理面」,连接类会话(文件/隧道/桌面)在移动端无任何落点。落点:先补 mobile-sftp(列表+Transfers)与 mobile-tunnel(规则列表+启停)两页,铁律 5 与桌面同名同图标同序;远程桌面移动端可明确「只读观测」或缓行,避免整窗接管在触控端的语义混乱(§6.1 整窗接管独享语义)。成本:两页新批次。

验收口径(①–⑤ 分别挂钩 §9 验收清单的新增行):①面板四作用域可检索单一片段并注入输入区;②新建主机含「从 ~/.ssh 导入」路径且 unsupported 项有明示;③审批三选产生的白名单能在设置内找到并可撤销;④首连无指纹记录时必现确认浮层,指纹变更必现警告;⑤手机 Tab 结构里连接类会话有落点(经类型菜单可达即算)。
## 交叉发现

1. **「信任范式」是贯穿性判据**:本次 44 条中,凡竞品「静默生效」的行为(粘贴命令、改配置、agent 执行、主题应用),Scanline 均已有或应走「预览/确认才生效」的同一信任范式(§6 审批、§6.3 试穿)。补差距时优先复用该范式,不发明第三种确认形态。
2. **AI-optional 的三处缺环**:非 AI 历史补全(1.1)、agent 规则注入标注(1.9)、片段库本质上是零模型能力(①)——三者共同构成「不配模型也够用」的完整故事,与 BYOK 立场互为支撑。
3. **移动端的结构性欠账不在键位,在会话类型**:触控键位栏(§7.6)已吸收 Termux 最成熟范式;真正的缺口是连接类会话(⑤)与手势语义表——前者要新页,后者只要规格一行。
4. **「导入」是 SSH 管理工具的第一动线**:Termius 把 ~/.ssh、PuTTY、MobaXterm、SecureCRT 全部做成导入源,恰因迁移成本决定用户去留;Scanline 主机库的一切高级能力(分组/服务 chips/密钥引用)在「库里是空的」时都无从体验。
5. **竞品「管理面」普遍藏在设置里**:权限档位(Warp)、密钥生成(Termius)、插件安装(Tabby)都在设置内完成;Scanline 设置七组骨架(§3.1)能直接吸收执行权限/密钥生成/导入等管理面,不需要新目的地——与铁律 1(层级 ≤3)一致。
6. **两处竞品范式被设计包既有决策正确地拒绝**:Instant Replay(块范式更强)与 Workspace(层级铁律)——审计确认「不抄」同样成立,防止后续迭代被竞品清单绑架。

## 方法与限制

- 每条范式至少一个官方一手来源;竞品做法均取自官方文档/README/官网特性页原文,未采用评测稿。来源内容为 2026-11-27 时点快照,竞品迭代后以官方页为准。
- ghostty.org 于审计期间不可达(2026-04 起自托管),涉及 Ghostty 的 3 处引用标注「基线复核」,以 competitive-landscape.md(2026-11-08,当时官网可达并直取)所载官方链接为准。
- WebSearch/WebReader 当周配额耗尽,竞品覆盖以任务指定的 13 家为界;Windows Terminal/ConEmu 等未纳入,不构成结论偏差(它们与本包定位交集更小)。
- 范式计数:44 条(差距 38 + 已覆盖/等价验证 6);JuiceSSH 因一手来源不可达未单列,已注明。

---

## 开放问题(需产品裁决,本审计不替答)

1. **片段库的归属**:按 §10.1 归属判断流程,「调用类 → 命令面板」没有争议,但片段的管理面放块历史(同为管理面目的地)还是设置,影响 NAV_ITEMS 是否增项——牵动铁律 5 三端同构。
2. **广播输入与审批层的边界**:向多会话广播命令时,审批「来源会话」字段怎么标(逐会话?首会话?),现有 trust-approval 结构(§6)未覆盖多会话语义。
3. **热键窗口与铁律 2/8 的关系**:全局热键窗口本质是「第三个终端容器」(窗口/迷你会话窗/移动 cover),它算不算新目的地、回终端是否仍 ≤1 步,需要先答归属再画页。
4. **移动端远程桌面是否只读观测**:整窗接管语义(§6.1)在触控端无对应手势体系,「只读 + 断开」最小集 vs 缓行,影响 mobile 批次的页数。
5. **导入的降级清单口径**:Termius 明示「ProxyCommand 不支持将被忽略」;Scanline 导入向导要预先列出哪些 ssh_config 指令不导入(ProxyCommand/Match/CanonicalizeHostname 等),避免静默丢配置——与信任范式一致,但清单要工程确认。
6. **本地历史补全的隐私边界**:补全候选取「本会话块历史」还是「跨会话全库」,前者保守后者好用;涉及 §8 上下文组装规则的同类决策(AI 版已定「无全局隐式上下文」,零模型版应同口径)。

---

## 二、有意不做清单(与 roadmap「明确不做」对齐)

| 范式类候选 | 对应不做决策 | 本审计处理 |
|---|---|---|
| 自家云 vault/账号体系(Termius 式跨设备云) | roadmap 明确不做 #1(P10/P12 反面教材) | 同步=自托管 E2E(§3.5);Termius 同步相关范式只取「导入」不取「云」 |
| 团队协作/Drive 类共享(Warp Drive 共享工作流/团队规则) | roadmap 明确不做 #2 | 1.1 片段库只做本地;共享面不设计 |
| 自研 mux / tmux -CC / Workspace 持久会话 | roadmap 明确不做 #3(tmux/ssh 已覆盖;持会话走 Mosh 评估) | 1.4 两行判「有意不做」 |
| 自研 GPU 渲染引擎 | roadmap 明确不做 #4(nsh 原生引擎为准) | 不影响 UI 范式层;性能透明由 HUD(§4.2)承担 |
| TUI 应用形态 | 2026-11-27 范围修订(design_spec §10.4) | 全屏接管(§4)仅为终端内 TUI 程序的兼容行为,不是产品形态 |
| 自家 Agent(全托管 Agent Mode) | 特性 21:承载第三方 agent,不做自家 agent | 1.9 只做「权限档位/规则注入」等包装范式;Warp 式自家 agent 不做 |

---

## 三、建议动作汇总(按补齐成本排序)

> 合计 23 条:改规格一行 12(零页面成本,建议随下一版 spec 一次带入)→ 改现有页 3 → 新页 4(均小页,组件复用现有骨架)→ 新批次 4(v1.x 候选)。TOP 5 详述中的 ①②③⑤ 分别落在 C1/C2/C3/D1 之外的自有落点,不与本表重复计数。

### A. 改规格一行(12 条,零页面成本)

| # | 规格位置 | 内容 |
|---|---|---|
| 1 | §4 标签条 | OSC 9;4 → 标签进度条(与特性 25 同批验收) |
| 2 | §3.3 终端行为 | 「完成通知」行(失焦时长命令 OS 通知) |
| 3 | §4 块交互 | Quick Select:URL/IP/hash 悬停识别+点击复制 |
| 4 | §4 输入区 | 粘贴多行→确认浮层(审批层同视觉) |
| 5 | §4 输入区 | ⇧Enter 换行草稿态,回车整块下发 |
| 6 | §4 幽灵补全态 | 零模型降级=本会话块历史候选,标「本地」 |
| 7 | §6.1 SFTP | 队列冲突策略行(替换/双保留/跳过) |
| 8 | §6.1 隧道 | 规则持久化(Host/全局库)+等效 ssh 命令对照 |
| 9 | §6.2 主机编辑 | 认证组可引用共享「身份条目」 |
| 10 | §7.6 | 触控手势表(双击 Tab/双指缩放/长按选择) |
| 11 | §3.3 | TOML 热重载 + 面板注册 Reload Config 命令 |
| 12 | §3.5(或新「安全」行) | 应用锁:移动端生物锁 + 桌面失焦自动锁 |

### B. 改现有页(3 条)

| # | 页面 | 改动 |
|---|---|---|
| 1 | `sessions-hosts-keys.html` | 密钥段「＋」加「生成密钥」行(算法/口令/注释) |
| 2 | `settings-appearance.html` | 加「导入配色」行(第三方方案→语义 token 皮肤层) |
| 3 | `terminal-mobile.html` | 应用栏 ⋯ 下拉=会话列表(现会话+新建+类型菜单) |

### C. 新页(4 条,均小页)

| # | 页面 | 说明 |
|---|---|---|
| 1 | 主机导入向导(sheet) | 选源(~/.ssh/PuTTY/MobaXterm/CSV)→ 预览 → 入库;§6.2 配套 |
| 2 | 执行权限管理页 | agent 档位分段+白名单列表+撤销;挂设置›AI 模型组 |
| 3 | 全局热键窗口 | 浮层型迷你会话窗;§10.3 加全局唤起键 |
| 4 | mobile-sftp / mobile-tunnel | 铁律 5 同构两页;iOS 沿用 §7.0 风格映射 |

### D. 新批次候选(v1.x,4 条)

| # | 批次 | 说明 |
|---|---|---|
| 1 | 富预览/远程文件编辑 | 块 `output_media.kind` 扩展 + 编辑器插件 |
| 2 | extra keys 可视化编辑器 | 移动端键位集编辑 UI(§7.6 子页) |
| 3 | 双栏 SFTP 可选布局 | 单栏基准不动,双栏为开关 |
| 4 | vi 键盘复制模式 | 块输出选区的键盘语义(§8 关键规则) |

---

## 四、来源链接汇总

> 全部为官方一手来源(文档/README/官网);标注「基线复核」者,官网在本次审计期间不可达,条目经 competitive-landscape.md 所载官方链接复核。

- **Termux**:[Touch Keyboard wiki](https://wiki.termux.com/wiki/Touch_Keyboard)(extra-keys/extra-keys-style/popup/宏/文本输入视图)· [Terminal Settings wiki](https://wiki.termux.com/wiki/Terminal_Settings)(会话快捷键/margins)
- **Blink Shell**:[GitHub README](https://github.com/blinksh/blink)(Mosh、swipe 切会话、双指新建、捏合缩放、SmartKeys、自定义主题字体)
- **Termius docs**:[Snippets](https://docs.termius.com/terminal/snippets.md) · [Port forwarding](https://docs.termius.com/organize-and-connect-to-hosts/port-forwarding-and-tunneling.md) · [SFTP](https://docs.termius.com/organize-and-connect-to-hosts/managing-files-with-sftp.md) · [Import](https://docs.termius.com/getting-started/import-existing-hosts.md) · [SSH keys](https://docs.termius.com/keychain/ssh-keys-and-certificates.md) · [Identities](https://docs.termius.com/keychain/identities.md) · [Mobile terminal](https://docs.termius.com/terminal/mobile-terminal.md) · [Session logs](https://docs.termius.com/organize-and-connect-to-hosts/session-logs.md) · [SSH ID security](https://docs.termius.com/ssh-id-passkeys-for-ssh/ssh-id-security.md)
- **ServerCat**:[官网](https://servercat.app)("Server Status, Docker Management and SSH client for iOS/macOS")
- **Warp docs**:[YAML Workflows](https://docs.warp.dev/terminal/entry/yaml-workflows/) · [AI Autofix](https://docs.warp.dev/agents/local-agents/active-ai/) · [Rules](https://docs.warp.dev/agents/capabilities/rules/) · [Agent Profiles & Permissions](https://docs.warp.dev/agents/capabilities/agent-profiles-permissions/) · [Command Search](https://docs.warp.dev/terminal/entry/command-search/)
- **iTerm2**:[Features](https://iterm2.com/features.html)(Hotkey Window/Instant Replay/Paste History/Autocomplete/Triggers/Smart Selection/Badges/Copy Mode/Profiles/Global Search)
- **Tabby**:[GitHub README](https://github.com/Eugeny/tabby)(Quake console/login scripts/Zmodem/进度检测/完成通知/multiline paste warnings/插件市场/加密 vault/串口 hex)
- **WindTerm**:[GitHub README](https://github.com/kingToolbox/WindTerm)(Sync Input/Command palette/Quick Bar/Locking screen/Session tree/Auto Completion/Paste Dialog/Command sender)
- **WezTerm**:[Features](https://wezterm.org/features.html)(Quick Select Mode/Copy Mode/hot reloading/Command Palette/Launcher/Workspaces)
- **Wave**:[GitHub README](https://github.com/wavetermdev/waveterm)(富预览/远程编辑器/background images/wsh file/durable SSH)
- **Xshell**:[NetSarang 官网特性页](https://www.netsarang.com/en/xshell/)(Session manager/Quick commands/Compose pane/Script recording/Triggers/Auth profiles/per-session color schemes/内置 RDP)
- **Ghostty(基线复核)**:[1.2.0 release notes](https://ghostty.org/docs/install/release-notes/1-2-0)(unsafe paste/命令面板/OSC 9;4 标签进度)· [1.3.0 release notes](https://ghostty.org/docs/install/release-notes/1-3-0)(scrollback search/滚动条/可点击链接)
- **未单列说明**:JuiceSSH 一手来源不可达(官网拒连、无公开仓库),其「快捷键栏」范式已由 Scanline 触控键位栏(§7.6)覆盖,不构成差距;本次审计期间 ghostty.org 与 WebSearch/WebReader 配额受限,已按上文方式处理。


---

## 五、Rex 增补(2026-12-01,第三轮竞品调研)

> Rex = Superlogical 出品「the multiplexer for all work」(closed beta):server/client 架构终端工作区——会话活在 Rex Server(Linux/FreeBSD/Windows),客户端(macOS/Windows/iOS + 生态三方 Linux/Android/Web)随时 attach,全历史恢复。Lua 全栈自定义(init.lua / rex.action / rex.ui.input/pick / rex.on)+ 自文档化 Server API。已形成生态:awesome-rex 381★,三方 iOS/Android/Linux/Web 客户端,面向 Claude Code/Codex/OpenCode/Pi 的工具链。
> **归属确认(2026-12-01,官网与 mitchellh.com 双源)**:Rex 出自 **Mitchell Hashimoto**(Ghostty/libghostty 作者)联合创立的 **Superlogical**——团队含 HashiCorp 首位员工 Jack Pearkes、前 Vercel 设计 VP Alasdair Monk;投资方含 Notable Capital/Amplify 与 Patrick Collison、Tobias Lütke、Guillermo Rauch、Armon Dadgar。Ghostty OSS 未停摆(1.4.0 2026-10-27),Rex 客户端嵌入 **libghostty**(仿真内核与 Ghostty 同源)——**Ghostty 作者的商业续作,本节参考权重上调**。
> 来源:https://www.superlogical.com/rex · https://docs(w superlogical.com/rex/docs)· https://github.com/beejmaxx/awesome-rex · https://github.com/shuv1337/rex-rune

### 5.1 范式对照(逐条 → Scanline 现状 → 动作)

| Rex 范式 | 竞品做法 | Scanline 现状 | 动作 |
|---|---|---|---|
| Program Status Protocol 五态 | idle/working/waiting-on-user/finished/failed 程序自报;驱动 UI 状态 | 已有 OSC 9;4 进度+完成通知,**缺五态枚举与 waiting-on-user 高亮** | ✅ 已采:§4 程序状态协议五态 + 标签角标 + Agent 活动板取数 |
| Agent 活动板(rex-radar 系:menu bar/iPhone/Watch 三形态) | 跨会话 agent 状态总览:工作中/等待你/已完成;tokens 用量;点行接管 | **缺失**:agent 窗格是每会话的,无跨会话总览(生态为此建了 3+ 个工具,需求最强信号) | ✅ 已采:agent-radar.html 浮层(§6;状态栏「Agent」段点开;等待行→审批;tokens 汇总) |
| Resume Rules | 会话恢复时哪些程序自动恢复,规则配置 | 已有「恢复上次会话」开关,**无恢复规则粒度** | 规格行:§3.3 会话启动组加「恢复规则」行(白名单式,哪些程序恢复后自动重启;Resume Protocol 提示非保证) |
| Agent 可操作 UI(agent skill:开标签/分屏/读屏/控制已连应用) | Claude Code 等 agent 经 skill 直接操作 Rex 本体 | 缺失:agent 只能经审批闸执行 shell,不能操作应用 UI | 架构注记:依赖「命令注册表+Server API」形态,与特性 29 微内核契合,v1.x |
| 自定义动作+自定义 UI(rex.action / rex.ui.input/pick:动作可中途暂停向用户提问) | Lua 动作可绑键、进命令面板、中途弹输入/选择 | 插件可注册命令(§3.4),**无 UI 提问扩展点** | 规格行:§3.4 探索稿补「插件 UI 扩展点:可注册窗格类型/浮层/动作,动作可中途发起输入/选择提问(信任闸同范式)」 |
| MCP server(Discord 认证/OAuth 2.1)+ Telegram 发 prompt + 麦克风听写 | agent 触达面延伸到聊天与语音 | 缺失 | v1.x 候选(触达面),不进本版 |
| 终端仿真基线(Ghostty 内核:Kitty graphics/OSC 52/括号粘贴/同步输出) | rex-rune 实测清单 | 已对齐:Quick Select/图片输出/括号粘贴/连字(特性 5/18/24/25) | 无动作(能力清单互证) |
| 主题:50 内置调色板 + Ghostty/.itermcolors 导入 | 三方方案映射 | ✅ 已采:导入第三方配色行(上批落地) | 无动作 |
| 跨服务器/共享服务器(rex 系统账户 vs 每人独立账户)/Tailscale 发现 | 会话活在服务器,设备纯 attach | **架构差异**:Scanline 会话活在桌面,移动端 SSH 连主机 | ⚑ 架构候选(v2 级,产品决策):Rex 式「服务端常驻+客户端纯视图」会重定义移动端能力上限,不进本轮 |

### 5.2 Rex 增补落地清单

- ✅ 本批:程序状态五态协议(§4)+ agent-radar.html(Agent 活动板,§6)+ 移动端角标/通知注记
- ✅ 已对齐(互证):Quick Select/图片输出/主题导入/命令面板/分屏/无遥测立场
- ✅ 规格行(已落 v1.9 封版):Resume Rules 恢复规则行(design_spec §3.3 会话启动组)/ 插件 UI 扩展点三分类(§3.4:窗格类型 / 浮层 / 设置分区 + 动作中途提问)
- ⚑ 架构候选(产品决策,挂起备忘 2026-11-30):服务端常驻+客户端纯视图(Rex 核心差异,重定义移动端)——用户确认战略层项挂起,后续与产品讨论;同组挂起:v1.x 候选 MCP server/Telegram prompt/麦克风听写/agent 操作应用本体
- v1.x 候选:MCP server / Telegram prompt / 麦克风听写 / 跨服务器 attach
