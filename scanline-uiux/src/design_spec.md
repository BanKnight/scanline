# Scanline · 导航架构与交互规格说明书

> 版本:v1.10(2026-12-04——CRT 主题族 ANSI 16 色层落 token:16 槽位 × 磷光/琥珀/冰蓝三值(`[data-crt]` 换值不换名)、终端底色随主题族换值且与 `ansi-0` 同值、§7.3 补实现级约束「按索引查表只解释 0–15,256 色/真彩直通 + 色相语义不可牺牲」、themes-tryon 三卡改为真实 ANSI 彩色输出 + 16 色标条;v1.9=2026-12-03 封版(分屏终版 / Rex 第三轮增补 / 计数口径校正),历轮见 §10.4 台账)
> 交付对象:实现 AI / 开发
> 设计语言:Apple Human Interface Guidelines 基线(SF Pro/苹方、SF Symbols、原生控件)——**按平台落地各自风格**(见 §7.0 平台风格映射),结构唯一、不强制外观统一
> 配套资产:`index.html`(图集,含深浅主题联动)+ 54 个 HTML 轨页面原型(39 桌面 + 10 Android 派生容器 + 5 iOS 派生页,含 1 HIG 对照稿)+ `01-ia-flow.svg` 双主题(SVG 轨)+ `tokens.json`;探索稿 `_drafts/` 不计入交付
> 冲突时以本文件文字为准;本文未覆盖处遵循 nsh 官方《设计指南》(platform-first 原则)

## 0. 如何使用本规格

| 你要做什么 | 看哪里 |
|---|---|
| 理解整体结构 | §2 + `01-ia-flow.svg` |
| 实现某个界面 | §3–§6 对应节 + 同名 HTML 原型(可直接读代码) |
| 取颜色/圆角/字号 | `tokens.json`(唯一事实源;禁止写死 HEX) |
| 判断某功能放哪 | §1 铁律 + §10.1 归属判断流程 |
| 验收 | §9 清单逐项勾 |

优先级:**本文文字 > HTML 原型 > SVG > 旧文档**。

## 1. 全局铁律(逐条可验收)

1. 层级封顶 ≤3 层;PTY 会话在任何导航下保持运行
2. 跨层只走 sheet/popover;**回到终端永远 ≤1 步**(Esc / 活动栏)
3. 命令块单例、两种呈现:终端内 inline(调用)+ 块历史/块详情(管理);数据层唯一(同一 block store)
4. 目的地 = 平级,目的地内不放内容展开;详情一律 push
5. **同名同图标同序,只换容器**:手机底部 Tab Bar ↔ 桌面活动栏;Android=手机容器,Web=桌面容器
6. 常驻工具 ≤5 组(新建会话/分屏/agent/命令面板/设置),低频进 ⋯
7. AI 上下文来源必须显式标注(如「只依据本块」「只依据本会话」);未配模型时 AI 入口显示**引导态**而非报错
8. 浮层不抢终端焦点:审批阻塞执行但输出可见;面板 Esc 关闭即回终端

## 2. 信息架构总览

```
Scanline 窗口
├─ 标题栏(Win32:应用名居左,控制钮右置)…………… 全部视图常驻
├─ 活动栏(应用级,48px;会话之外)……………… rail-terminal-view / blocks-history / settings
│   ├─ 终端视图(默认)
│   │   ├─ 会话标签条(只属于本视图)……… rail-terminal-view.html
│   │   ├─ 输入区(NL 常驻)+ 块流
│   │   ├─ 状态矩阵 7 态 ………………………… terminal-*.html
│   │   └─ 会话内工具浮层:回滚搜索 ……… terminal-search.html
│   ├─ 块历史视图(搜索/筛选/卡片)…………… blocks-history.html
│   │   └─ push:块详情 ………………………… block-detail.html
│   ├─ 主机库视图(连接资产地址簿;分段 主机|密钥)… sessions-hosts.html / sessions-hosts-keys.html
│   │   └─ push:主机编辑 ……………………… sessions-host-detail.html
│   └─ 设置视图(分组导航 + 内容)……………… settings.html
├─ 全局浮层(非层)………………………………… palette.html / trust-approval.html
│   ├─ 命令面板(Ctrl+K;命令/NL/块检索)
│   └─ 执行审批(差异预览+三选)
└─ 状态栏(cwd/分支/延迟/BYOK/主题)………… 全部视图常驻(内容随视图切换)
```

对应图:`01-ia-flow.svg`。

## 3. 活动栏(应用级导航)

**结构**:全高(标题栏→状态栏)、48px、图标四项连排:终端 / 主机库 / 块历史 / 设置——与移动端底部 Tab Bar 同名同图标同序(铁律 5 同构映射)。
**交互**:点击切换整个视图;PTY 与工作状态永不销毁。
**状态**:激活 = `c-tint` 底 + 主色图标;未激活 = `ink-4`。
**设计理由**:入口显性化且与应用层/会话层解耦;宽侧栏 220px(图标+文字)为可选形态,默认窄栏。
**文件**:`rail-terminal-view.html`(终端 active)、`sessions-hosts.html`(主机库 active)、`blocks-history.html`(块历史 active)、`settings.html`(设置 active)。
**可选形态**:宽侧栏见 `_drafts/terminal-rail-sidebar.html`(探索稿,不作交付)。

### 3.1 设置视图(应用层第四视图)

**结构**:双栏——左分组导航(200px:外观 / 终端行为 / AI 模型 / 插件 / 快捷键 / 关于)+ 右内容;**内容页 = HIG 行式分组**(分组卡片内 label + 次级描述 + 状态 chip + chevron 行,点行 push 配置子页;开关类用 switch)——禁止营销卡布局;分组随插件注册动态增减(微内核:各插件可注册设置分区)。
**AI 模型页**(BYOK):引导态横幅(未配模型不报错)+ 「模型提供方」组(Ollama 本地[推荐·零云依赖]/ OpenAI 兼容 / Anthropic,点行 push 配置)+ 「AI 行为」组(幽灵补全 / 命令解释 switch——AI-optional 的最小粒度)。
**三端同构**:桌面 = 活动栏第四项 + 双栏视图;手机 = Tab 4 → 组列表 push → 组内容页——**分组、顺序、内容一一对应**,仅容器不同。
**安全组(应用锁;内核注册第八组)**:移动端生物识别锁(Face/指纹,启动与回前台校验)+ 桌面失焦自动锁(关|1 分|5 分三段)+ 解锁后备口令(不与同步短语混用)+ 锁定后隐藏块输出预览/通知内容脱敏——vault 主机库/密钥库与 AI 密钥在锁后面(SSH 管理工具的安全底线)。**文件**:`settings-security.html`;rail/手机组列表与各设置组页同范式增行。

### 3.2 设置 › 外观页(主题/质感/字体)

**结构**:与 AI 模型页同构(组内容页,外观组 active):「CRT 主题族」组(磷光[默认]/琥珀/冰蓝三行,色样 = mini 终端条、强调色经 `--pv` 注入演示皮肤层)+「界面外观」(深|浅|跟随系统 分段;终端面恒深不受影响)+「质感」(扫描线 switch)+「终端字体」(字号档位/连字 switch)。光标样式随主题族提供,不单设。
**动线**:主题行 / Ctrl+Shift+T / 终端 ⋯ → 主题试穿 cover(→ §6.3)——试穿确认后才写配置,不裸切。
**文件**:`settings-appearance.html`。

### 3.3 设置 › 其余组页(终端行为 / 快捷键 / 关于)

与外观页同构(组内容页,各自组 active):
**终端行为**(`settings-behavior.html`):「光标与滚动」(光标样式三段覆盖层[主题族给默认,闪烁随样式]/ 回滚缓冲区档位 / 跟随输出——上滚即暂停跟随、出现回到底部浮标)+「鼠标」(选中即复制 / 右键粘贴)+「会话启动」(默认 shell / 启动目录 / 恢复上次会话)**;恢复规则(Resume Rules)**:恢复会话时哪些程序自动重启走白名单配置(agent / shell 集成标记的程序优先)——程序自报的恢复提示是「提示非保证」,规则外仅恢复环境不重启程序(§4 程序状态协议同源)。
**快捷键**(`settings-keys.html`):§10.3 总表的 UI 化——全局/会话内两组行列表,每行动作 + kbd 键帽 + 改键 chev;点行进录制态,冲突保存即提示,全表唯一由设置层保证;Esc 一键两义按上下文分派不改键。
**关于**(`settings-about.html`):品牌块(提示符字形 + 定位三句「免订阅/无遥测」立场常驻)+ 版本组(nightly 通道,检查更新不自动安装)+ 开源组(仓库 / MIT / 组件致谢:nsh·portable-pty·IronRDP·CRT 主题族)+ 诊断组(日志导出声明「不含命令输出内容」/ 配置目录直通 TOML)。

### 3.4 设置 › 插件管理页(微内核的管理面;**探索稿阶段**)

**状态**:插件功能设计未定型,管理页以探索稿暂存 `_drafts/settings-plugins.html`,不作交付;插件功能设计确认后收编(骨架/组件已验证可用)。
**UI 扩展点(Rex rex.action/rex.ui 范式)**:插件除命令注册外,可注册**窗格类型 / 浮层 / 设置分区**,且自定义动作可**中途暂停向用户发起输入/选择提问**(rex.ui.input/pick 同范式)——提问走审批/确认浮层同视觉(信任闸不绕过);UI 扩展面收敛为这三类,防插件 UI 泛滥。

### 3.5 设置 › 同步页(自托管 · 端到端加密;特性 28)

与外观页同构(组内容页,同步组 active——分组导航新增第七组,全部设置页 rail 与手机组列表同步增行):
**服务端**组:同步服务端行(自架 Scanline Sync 或兼容实现,地址/端口 push 配置,默认「未配置」)+ **端到端加密行(立场不是开关)**——AES-256-GCM,密钥由同步短语在本机派生永不上传,「始终开启」chip 表达不可关闭;服务端只存密文,反云锁定(P12)。
**同步范围**组四开关:主机库 / 密钥库元数据 / 设置 TOML / 片段库(§6.0,含参数默认值);红线 = 私钥文件与 AI 密钥永不离开本机,同步的是引用与元数据。
**设备与冲突**组:设备清单(设备名/最近同步时间,可移除丢失设备)+ 冲突策略分段(双保留 | 以新为准)——合并规则显式化,不做静默覆盖。
**引导态**:未配置 = 引导横幅(陈述 + 价值说明,铁律 7 同范式),不做自家云、不设账号体系。
**文件**:`settings-sync.html`;`settings-sync` 组行已入全部设置页 rail 与 `settings-mobile.html` 组列表(三端同构,§3.1)。

## 4. 终端视图(默认;会话之内采用 C 方案块流)

**结构**(自上而下):会话标签条(38px;标签带**类型图标**——终端 ❯ / 文件 / 隧道 / 远程桌面,会话类型是一等属性[特性 29];+ 打开**类型菜单**:终端[MVP]/文件(SFTP)[v1.0]/隧道[v1.0]/远程桌面[v1.0]/agent 窗格[MVP,split];激活标签 = 卡片式[bg-card+描边,两主题皆有浮起感];右端 = agent split 入口、Ctrl+K 芯片;标签带序号角标(1..9,Alt+数字直达切换,§10.3)→ 输入区(NL chip + 等宽输入 + 发送)→ 块流(命令块卡片流,**恒深表面 .termsurface**)→ 状态栏。
**交互**:回车执行(生成新块);NL 生成命令 → 预览确认 → 执行;点块 → 块内快捷动作(解释/详情);点 ☰ 类控件无——块历史走活动栏。
**Quick Select**:输出中的 URL / IP / hash / 文件路径悬停即识别高亮,点击复制——与块复制动作并存(块级 vs 片段级两个作用域)。
**粘贴保护**:粘贴多行(≥3 行)或含换行的内容 → 确认浮层(审批层同视觉:展示行数与首行预览,「粘贴 / 取消」)——防误贴大段内容直接执行。
**草稿态**:⇧Enter 换行起草(输入区自动增高,右上角行数标),回车整块下发——与 NL 输入同一输入区,不分两套。
**异步感知**:命令经 OSC 9;4 上报进度 → 写入块元数据并在运行块头部显示进度条;命令完成且会话**失焦/后台** → OS 级完成通知(点通知一步回会话,铁律 2);同会话通知 5s 合并,前台不通知。
同会话标签下缘同步显示细进度条(标签切走后进度仍一眼可见)——块头与标签双锚点,异步感知不依赖停留位置。
**程序状态协议**:采纳五态枚举(idle / working / waiting-on-user / finished / failed,程序经转义序列自报)——working 驱动进度条,waiting-on-user = 标签角标品牌脉冲 + 状态栏「Agent N 等待审批」段(§6 Agent 活动板),failed = 标签红点;五态写入块元数据,供块历史筛选与 Agent 活动板(§6)取数。
**状态矩阵**(骨架不变,每态一页):

| 状态 | 文件 | 要点 |
|---|---|---|
| 空闲 | `terminal-idle.html` | 提示符+光标;连接保持 |
| 重输出 | `terminal-streaming.html` | 黄点运行块;自动跟随;不锁输入;内核热路径 |
| 幽灵补全 | `terminal-ghost.html` | 灰字内联(非浮层);Tab 采纳/Esc 忽略;来源标注于状态栏;未配模型 = 本地命令历史候选(AI-optional 降级,铁律 7) |
| 块失败 | `terminal-block-fail.html` | 红点+退出码进块头;块内快捷动作(解释/详情) |
| AI 解释 | `terminal-ai-explain.html` | popover 锚定失败块;来源透明;「生成修复命令」需确认 |
| 断线重连 | `terminal-disconnect.html` | 黄横幅+倒计时+手动重连;内容 .faded 保留;输入闸门 |
| 全屏程序(网格接管) | `terminal-takeover.html` | 会话表面切换为传统网格(vim/htop 100%);活动栏/标签条/状态栏常驻;Esc 退出回块流 |
| 图片输出 | `terminal-image.html` | kitty/Sixel/imgcat 解码为**图片面**入块输出(§4.3);块模型不变;点图 lightbox |
| 终端分屏 | `terminal-split.html` | 标签条随窗格变多(§4.4;VSCode editor group 式);多窗格同时查看不同会话;标签可跨窗格移动/镜像;焦点路由 |

**设计理由**:块流吸收 C 方案的 AI-native 优势;「全屏接管」守住 TUI 应用兼容红线(vim/htop 等跑在终端内的程序,与「Scanline 自身不做 TUI 应用」无关,见 §10.4);两者由 VT 序列自动切换(应用不可配置)。

### 4.1 会话内工具浮层:回滚搜索(特性 11)

**触发**:Ctrl + F(§10.3);手机 = 应用栏搜索图标。
**结构**:浮层锚定流区右上(不遮当前块头部):输入框 + 实时计数(n/N)+ Aa(区分大小写)/.*(正则)档位 + ↑↓ 导航 + ✕;命中高亮即时——当前项强调描边、其余弱化;块内全文与回滚缓冲区一并检索。
**铁律 8**:浮层获得键入焦点但输出持续流入可见;Enter = 下一处、⇧Enter = 上一处、Esc = 关闭并回提示符(焦点无缝归还终端);状态栏同步计数。
**文件**:`terminal-search.html`。

### 4.2 会话内工具浮层:性能 HUD(特性 27)

**触发**:状态栏「输入延迟」段点开展开,再点收起——无新增快捷键;锚定状态栏上方右角,不遮块流内容。
**结构**:六项指标——输入延迟 p50/p99(「快是特性」的可量化承诺)/ 渲染帧率与单元格绘制 / PTY 吞吐 / 网格与渲染器(平台原生文字引擎)/ 内存;展开源高亮(状态栏延迟段变品牌底色带 ▲)——浮层与状态的因果可见。
**定位**:面向极客的透明度,也是我们自己的回归测试工具;铁律 8——悬浮可见不抢输入焦点。
**文件**:`terminal-hud.html`。

### 4.3 会话内图片输出(特性 24)

**触发**:命令产生图形输出(kitty graphics / Sixel / imgcat 三协议),VT 序列解码为**图片面**进入块输出区——与文本行同一块内混排。
**结构**:图片面 = 块输出内圆角位图卡(独占输出宽度上限,底行 = 元数据行:文件名 · 原始尺寸 · 体积);原图尺寸与协议名**入块元数据**——块模型不变(复制/收藏/重跑/入块历史照常),只是输出渲染多一种。
**交互**:点图片任意处 → lightbox 放大(跨层 popover 语义,Esc/✕ 关闭一步回终端,铁律 2);图片随块滚动,与回滚缓冲区一体,不脱块。
**降级**:终端不支持某协议时该输出降级为占位行(文件名 + 尺寸),不阻塞块流;三协议全支持 = 特性 24 验收口径(全支持者为零的竞品空位)。
**渲染出口**:桌面走自定义渲染器组件、Web 端 Canvas 叠层——与扫描线滤镜(特性 23)共用同一原生逃生舱。
**文件**:`terminal-image.html`(状态矩阵新增态;`sl-block` 新增 `media` 档——媒体块输出容器切普通块盒,绕开行盒嵌套限制)。

### 4.4 终端分屏(特性 10 分屏半边)

**触发**:标签条 split 图标 → 菜单:分屏右(Ctrl+\)/ 分屏下(Ctrl+Shift+\)/ 关闭焦点窗格(Ctrl+W)——与类型菜单同范式;agent 窗格 = 同一窗格模型的特例(Ctrl+Shift+A),可再分屏。
**结构**(VSCode editor group 式):**分屏 = 标签条变多,多窗格并存、各自查看不同会话**——每个窗格自带完整终端视图(标签条 + 输入区 + 块流);单窗格 = 现状一个标签条,分屏后标签条随窗格变多;此后各窗格标签独立管理,左右屏可同时查看不同会话(互不干扰,铁律 1)。会话在窗格间两种动作:**移动**(拖拽标签跨窗格,从原窗格消失)与**镜像**(同一会话两侧同时显示,分屏视图,标签带「分屏」chip);关窗格时其标签**合并回相邻窗格**(铁律 1:会话永不因分屏操作销毁);分隔条可拖拽调宽;输入与快捷键路由至焦点窗格(品牌内描边,非焦点光标半透明);非焦点窗格块流照常流入。
**语义红线**:分屏是**同一标签内的视图切分**,不是会话合并——块仍各归各的会话存储(铁律 3);标签(会话维度)与分屏(视图维度)正交。
**上限 4 窗格**(防键盘/触控导航死角);分屏布局随会话记忆,关窗格回单窗格;Esc 级联:关浮层 → 退全屏接管 → 关焦点窗格。
**窗格操作全家桶**:窗格菜单(窗格头右端)= 交换对侧窗格 / 移入标签(窗格退化为标签,迁回标签条)/ 最佳适配(按当前块内容宽高比自动选分屏方向)——操作条与分隔条把手并存,键盘可达(调整模式内方向键互换焦点亦可)。
**调整模式**(Key Mode 范式):分隔条拖拽之外,窗格菜单「调整」进入命名模式——方向键=调宽高,数字=预设比例(50/50、60/40、40/60),Esc 或回车退出;普通键在模式内改功能,状态栏标注当前模式(与 vi 复制模式 §8 同范式)。
**键位序列前缀**(§10.3):Ctrl+A 为默认前缀(可改),前缀后 2s 内单键触发动作——为未来动作扩容预留键位空间,不与既有单组合键冲突。
**文件**:`terminal-split.html`(状态矩阵新增态)。

## 5. 块历史视图 + 块详情

**块历史**(`blocks-history.html`):搜索(命令/输出/目录)+ 筛选 chips(全部/成功/失败/收藏 + 会话筛选)+ 管理卡片(元数据:退出码/来源会话/耗时/收藏)。作用域 = 跨会话全库——与终端视图的会话内输出是**两个作用域**,分工写明。
**空态两分**(状态细化,一态一页):**空库**(`blocks-history-empty.html`)= 引导而非报错(铁律 7 同范式)——表意图标 + 陈述 + 价值说明 + 唯一 CTA「打开终端」(一步回终端,铁律 2);**检索无结果**(`blocks-history-noresult.html`)= 检索词保留在框、状态栏区分「检索 0 / 全库 N」(子集为空 ≠ 库空),唯一 CTA「清除筛选」——两态共用一套空态词汇(图标 + 陈述 + 说明 + 单 CTA)。
**块详情**(`block-detail.html`,push):‹ 返回 + 标题 + 对象 ⋯(收藏/复制命令/导出/删除)→ 元数据 chips → 命令 → 输出全文 → AI 解释(只依据本块)→ 审计轨迹(创建/审批/执行/退出/AI 生成,时间轴)。
**设计理由**:铁律 3 的两种呈现;审计轨迹是信任基础设施的回放面。

## 6. 全局浮层

**命令面板**(`palette.html`):Ctrl+K(手机=悬浮球,→ `palette-mobile.html` §7.6 容器)唤起,任何视图可用;**四合一输入**,作用域显式分工:命令执行 / NL 生成(**必须预览确认**) / 块检索 / 片段(§6.0)。命令列表来自命令注册表——由各插件注册,面板不内置具体命令。
### 6.0 片段库(参数化命令模板;Warp Workflows + Termius Snippets 范式,2026-11-27 产品决策)
**模板**:`name` + `command 模板`(含 `{{参数}}` 占位)+ 参数表(名/提示/默认值);创建 = 块详情 ⋯「存为片段」(`{{}}` 自动识别,与收藏同范式),面板片段行内编辑/删除——**不设独立管理页**(铁律 6 不加常驻目的地)。
**注入**(单一信任路径):面板选中片段 → 有参数就地展开参数表单(Warp 心智)→「注入输入行」→ **用户 Enter 才执行**——不做 Termius RUN 直发,与 NL 生成同一「预览确认」信任闸;无参数片段一步注入。
**存储**:scanline.toml 片段小节(特性 7 范式);入同步范围第 4 开关(§3.5,含参数默认值,不含运行状态)。
**移动端**:面板第四段点片段行 → 底部 sheet 填参数 → 注入(Termius 移动注入范式;触控键位栏旁不打架,键位栏只放字节键)。
**执行审批**(`trust-approval.html`):触发 = agent/插件请求执行需审批命令。结构:红头(来源+会话+任务依据)→ 命令 → 影响预览(自然语言+事实)→ 三选(本次允许/加入白名单(可撤销)/拒绝)→ 审计落档。阻塞执行但输出可见(铁律 8)。
**信任规则管理**(push):入口 = 审批弹层「加入白名单」后的 toast「管理规则」+ 命令面板「信任规则」;结构 = 规则列表(命令模式[正则] + 作用域[全局|会话类型] + 来源[审批时加入|手动] + 最近命中时间)+ 增删改(编辑走录制态同范式)+ 危险宽匹配模式警示(如 `.*`);点规则 → 命中记录(审计轨迹互链);**下半场承诺:白名单「只进不出」到此为止——规则可删可改,删除后命中该命令恢复审批**。**文件**:`trust-rules.html`。
**Agent 活动板**(`agent-radar.html`;浮层,Rex rex-radar 范式):触发 = 状态栏「Agent」段点开——跨会话 agent 状态总览,agent 是一等公民不该挨个会话翻找。行 = agent 名 + 所在会话 + 最近动作 + 状态(五态映射:工作中/等待你/已完成/失败);「等待你」行点击 → 审批浮层就地展开;底部 = 今日 tokens 汇总(BYOK 用户自付,用量透明)+ 管理规则入口。**移动端** = Tab Bar 角标 + OS 通知(状态变化走 §4 完成通知同通道)。**文件**:`agent-radar.html`。
**全局热键窗口(Quake)**:§10.3 Alt+` 的对应页——系统级迷你终端浮层(顶部下拉 660px,任意应用上方),显示**与主窗口同一会话**(同一 PTY/块存储,铁律 3);唤起即聚焦,NL/审批浮层就地展开不绕闸。**文件**:`quake.html`。
**设计理由**:对抗 agent 幻觉/谎报(P11;行业空位 G5)——解释可以随便给,执行必须过闸。

### 6.1 会话类型视图(文件 / 隧道 / 远程桌面 / agent 窗格)

| 视图 | 文件 | 要点 |
|---|---|---|
| 文件会话(SFTP) | `sessions-file.html`(单栏基准)· `sessions-file-dual.html`(双栏可选) | 单栏基准:Xshell 式路径栏+文件表+传输队列,拖拽 = 传输,同名冲突「替换/双保留/跳过」与同步/导入同范式(§3.5/§6.2);**双栏 = 可选开关**(设置›终端行为):本地 ⇄ 远端双列表 + 中缝 →/← 传输动作条,手机端不出双栏(宽度特权,§7.6);两种布局共享同一队列数据层 |
| 隧道会话 | `sessions-tunnel.html` | 会话级仪表(连接态/时长/双向流量)+ 规则表(本地 L/远程 R/动态 SOCKS5,单规则可暂停)+ 近期事件(恒深 log);规则持久化到 Host 或全局库(随主机/随应用两级作用域),规则行 ⋯ =「复制等效 ssh 命令」(-L/-R/-D 对照,可粘贴到任何终端) |
| 远程桌面 | `sessions-rdp.html` | IronRDP 帧画面 + 悬浮工具条(整窗接管/缩放/剪贴板/CAD/断开)+ 状态栏分辨率/帧率/延迟/带宽;**整窗接管语义归此类型独享** |
| agent 窗格 | `agent-pane.html` | 终端视图内右 split(380px);agent 步骤流 + inline 审批卡(危险升级全局弹层)+ 窗格输入(过审批闸);手机端 = 全屏 cover |

共同约束:均为**会话类型**(住标签条,带类型图标,特性 29);应用层 chrome 常驻;块模型目前仅终端作用域,文件/隧道产生各自记录类型(活动库泛化议题,v1.0 设计再议)。

### 6.2 主机库与密钥库(应用层目的地 · 活动栏第 2 项;特性 26)

**定位**:连接类会话(终端 SSH / 文件 SFTP / 隧道 / 远程桌面)的共享地址簿——会话之外持久存在的连接资产,与块历史同范式(管理面目的地);本地 vault:私钥不出机器、不绑云(对 P12 云锁定的回答)。
**结构**:顶部分段「主机 | 密钥」(同一目的地的两个作用域,同骨架仅内容域不同,各画一张)+ 搜索 + 分组卡片行列表;「＋」= 新建主机 / 导入密钥。
**主机行**:名称 + 地址:端口 + 开放服务 chips + 最近连接 +「连接」钮(Xshell 式动线:连接 = 以该主机建立对应类型会话);分组本地维护不绑云;行首图标 = 首要服务类型(与会话类型图标同源)。
**密钥行**:名称 + 算法 + 指纹(SHA256 截断展示)+ 引用主机数 + 导入时间;**引用中不可删**;agent 转发组承载第三种认证方式(引用本机 ssh-agent,私钥不落盘)。
**「＋」密钥三源菜单**(与终端类型菜单同范式):**生成新密钥** / 导入密钥文件 / 引用 agent 密钥。
**生成密钥**(push,Termius 范式):算法三选(Ed25519 推荐默认 / RSA-4096 兜兼容 / ECDSA 设备要求时)+ 名称就地编辑 + 口令加密私钥(可选第二层)+ 生成闭环(指纹就地核对 → 入 vault → 可被主机引用,公钥一键复制)——全程私钥不出机器。
**文件**:`sessions-hosts.html` / `sessions-hosts-keys.html` / `sessions-keygen.html` / `sessions-host-detail.html`。
**主机编辑**(push,铁律 4):连接组(协议/地址/端口)→ 认证组(方式三选:密码/密钥/agent;密钥行引用密钥库条目,指纹就地核对)→ 会话类型组(该主机开放的类型开关,与「＋」类型菜单**联动**——关闭的类型不出现在新建菜单);⋯ = 连接/复制/删除(删除仅断开引用中的会话,不删其历史块)。
**首连与指纹**(SSH 安全基线):
**身份条目**(认证组引用共享):主机编辑认证组除直接引用密钥外,可引用「身份条目」= 密钥/agent + 用户名 + 端口的组合模板——同一身份连多台主机只维护一份,改密钥引用一处生效;条目住密钥库第二段(与密钥行并列,管理面同范式)。
**首连与指纹**(SSH 安全基线):首次连接新主机 → 全局审批弹层展示服务器主机密钥指纹(SHA256)→ 三选:一次接受 / **接受并记住**(落本地 known_hosts,属本地 vault 不入同步范围 §3.5)/ 拒绝;后续连接**指纹变更** → 红色警告弹层(中间人风险),必须显式「更新指纹」才可继续,旧指纹留审计。
**迁移动线**(push,Termius 范式):hbar import 钮 → 扫描 ~/.ssh(ssh_config + known_hosts + 私钥)与 PuTTY 注册表,顺带探测 MobaXterm / SecureCRT;预览三态:**新增**(直入)/ **冲突**(同名或同地址已存在——逐条选「保留两者 | 合并分组」,未处理完不可导入,杜绝静默覆盖)/ 跳过;私钥复制入本地 vault;导入完成后逐台仍走首连指纹确认。
**文件**:`sessions-hosts.html` / `sessions-hosts-keys.html` / `sessions-keygen.html` / `host-import.html` / `sessions-host-detail.html`。
**文件**:`sessions-hosts.html` / `sessions-hosts-keys.html` / `sessions-host-detail.html`。

### 6.3 主题试穿(全屏 cover;L3 沉浸层)

**定位**:CRT 主题族的试穿面——入口 = 设置›外观主题行 / 终端 ⋯ / Ctrl+Shift+T(§10.3)。
**结构**:沉浸页头三要素(‹ 完成 + 居中「主题试穿」+ ⋯ 对象菜单:应用当前试穿/恢复默认/导出配置)+ 三主题并排预览卡(预览 = 完整终端表面,强调色/光标/扫描线随主题重映射)+「当前/应用」标记——**应用才写 scanline.toml(特性 7),试穿不生效**(与执行审批同一信任范式:预览随便看,生效须显式确认)。
**chrome 常驻**:cover 只换内容层,活动栏/状态栏保留;整窗接管语义归远程桌面会话独享(§6.1)。
**主题族**:磷光 CRT(默认)/ 琥珀 CRT / 冰蓝 CRT = 语义 token 之上的皮肤层(§7.3),≥3 套满足特性 19。
**文件**:`themes-tryon.html`。

## 7. 设计语言与 Token

### 7.0 设计语言基线与平台风格映射
基线 = Apple HIG(本包图面即 HIG 表达);**结构唯一,风格随平台**:

| 平台 | chrome 材质 | 密度/交互 | 控件 |
|---|---|---|---|
| Windows(基准) | Mica/Acrylic 等效或高不透明降级 | 紧凑(Fluent);键盘优先;控制钮右置 | nsh Win32 原生 |
| macOS | 原生 Liquid Glass glassEffect(iOS/macOS 26) | HIG 惯例 | nsh AppKit 原生 |
| Linux | GTK 主题跟随 | GNOME HIG | nsh GTK4 原生 |
| Android | Material 3 表面 | 触摸目标/安全区/返回手势 | nsh 原生视图 |
| iOS | Apple HIG 原生(iOS 26 Liquid Glass) | 大标题导航/边缘滑返/安全区 | nsh 原生视图 |

**iOS 风格映射规范(皮肤层机制,2026-11-26)**:手机页结构标签与 Android 版逐字节同源,iOS = 风格层换值(`data-platform="ios"` 等效,CRT 主题族同范式),不出重复结构稿。映射对照:顶部应用栏 → 大标题导航(24/800 左对齐,滚动收合居中 17px);chrome/Tab Bar → 半透明毛玻璃(backdrop-filter)+ 0.5px 发丝线;字体栈 → -apple-system/SF Pro + 苹方;返回 → 边缘滑返(‹ 前导位保留);控件 → iOS 原生形态(开关/分段同尺寸语义);触控键位栏(§7.6)→ 输入附件视图(input accessory view,同范式)。**HIG 对照稿** = `terminal-mobile-ios.html`(验证页,与 Android 版并列核对映射成本);核心动线 4 页已铺开(`sessions-hosts-mobile-ios.html` / `blocks-history-mobile-ios.html` / `settings-mobile-ios.html` / `block-detail-mobile-ios.html`——结构标签与 Android 版逐字节同源 + 风格层换值,几何偏移仅为 96px 大标题让位),其余手机页仍按本规范映射不出稿。
| Web | CSS backdrop-filter(原型即此) | 指针/触摸自适应 | HTML/CSS |

**Web 同形核验(2026-11-24 结论)**:本包 HTML 原型即 Web 端同形基准——全部页面浏览器 file:// 直开即 Web 形态,历轮门禁深浅双主题渲染通过;`theme.js` 主题运行时 + tokens.css 语义 token 即 Web 端换肤层,无需独立 Web 页面批次。

### 7.1 字阶
`tokens.json › typography.scale`(large-title 30/800 → micro 10.5/400);终端文本用 `mono-stack`;UI 文本用 `stack`。
### 7.2 Token 摘要
全量见 `tokens.json`(深色为 `$value`,浅色 `$light`,换值不换名);品牌双轨:`c-primary`(交互,HIG 蓝)+ `c-brand`(磷光绿,CRT 身份,CRT 皮肤层可重映射)。
### 7.3 主题
深色优先;终端内容面**恒深**:`bg-term` + 恒定 token 组(`term-ink/term-card/term-elev/term-sep`,两主题同值),终端视图的流区域套 `.termsurface` 作用域类——浅色 chrome + 深色内容面并存;CRT 主题族 = 语义 token 之上的皮肤层(配色/光标/扫描线),主题试穿 = 全屏 cover(§6.3)。
**主题族的作用域(含 ANSI 16 色,实现级约束)**:一套 CRT 主题族必须同时重映射三层——① 应用 chrome(`c-primary`/`c-brand`/扫描线质感)② 终端底色 `bg-term`(与 `ansi-0` 同值,保证程序画的「黑底」与终端底无缝;`term-ink/term-card/term-elev/term-sep` 恒深组保持不变,只换底不改字色)③ **程序输出使用的 16 个索引色(ANSI 0–15)**。第三层是主题身份的主体(磷光=绿系、琥珀=黄系、冰蓝=青系),规格要求它是「按索引色查表替换」而非「整体染色滤镜」:256 色索引 16–231 与 24-bit 真彩输出**不做重映射**(程序指定了具体颜色就尊重它,只解释 0–15 这 16 个「调色板槽位」)。色相语义不可牺牲——`git diff` 的红/绿是功能色,主题只做温度偏移与明度重排,不做单色化(真单色 CRT 会把增删压成同色,与「正确优先」冲突)。主题试穿预览必须同时呈现三段真实输出(ANSI 彩色 / 256 色 / 真彩)以暴露差异。
**配置热重载**:scanline.toml 外部修改保存即生效,不打断运行中会话;与 UI 同时改动时以 UI 为准并横幅提示「配置文件已重载,以界面为准」——文件优先范式(特性 7)不与 GUI 对立。
### 7.4 图标
单色矢量(24 网格/圆头/`currentColor`),SF Symbols 对照注释;禁 emoji;`components.js` 的 ICONS 段注册表统一供体。
### 7.5 多端字体
不捆绑字体;system-ui 栈按端回退(Apple→SF Pro/苹方,Android→Roboto/思源黑体,Windows→Segoe UI/雅黑);不加载 CJK webfont;一致性 = 字阶/字重/行高/间距,不比像素级字体一致。

### 7.6 Android 派生容器(390×844;手机 = Tab Bar 容器)

**铁律 5 代码化**:桌面 `sl-actbar` 与手机 `sl-tabbar` 组件层共用 `NAV_ITEMS` 单源(终端/主机库/块历史/设置)——同名同图标同序,只换容器;新增目的地改一处全端生效。
**容器映射**:窗口 chrome → `sl-appbar`(Material:leading 前导位 = 返回/导航件 + 左对齐标题 + 右侧动作);活动栏 → 底部 Tab Bar(图标 + 文字标签);桌面会话标签条 → 收敛为应用栏当前会话名(切换/新建走 ⋯);工具条「＋」→ FAB;push 保留 Tab Bar(Navigation Stack,铁律 1 回终端 = 直接点终端 Tab)。
**画布**:`.mstage` 390×844(组件 css 布局原语);风格 = Material 3 表面(§7.0 映射),结构唯一。
**触控纪律**:行/钮触控目标 ≥44px;块内快捷动作与桌面逐项一致,不因端裁功能。
**触控键位栏**(终端会话页;Termux 范式):
**触控手势表**(全局,§7.6 各页通用):
**键位集编辑器**(push 子页):入口 = 终端键位栏长按(或设置›终端行为「键位集」行);预设三档(默认/vi 模式/自定义)+ 实时预览条 + 键位行列表(名称/行为/✕ 移除,拖拽排序,上限 12 槽);保存写入 scanline.toml 键位集小节(特性 7)。**文件**:`keybar-editor-mobile.html`。双击 Tab 图标 = 该目的地内返回上一级(push 栈弹出);双指捏合 = 终端字号档位;长按块 = 进选择模式;边缘左滑 = 边缘滑返(iOS 同语义,Android 版);上滑输入行 = 展开全屏草稿。手势与触控键位栏互补:手势管导航,键位栏管字节。NL 输入行之下、Tab Bar 之上常驻一条 34px 键位栏——Esc / Ctrl / Tab / ←↑↓→ / 常用符号(`-` `|` 等),补软键盘缺失的修饰与方向键;点按直发字节**不抢输入焦点**(铁律 8);Ctrl 为粘滞修饰键(点按武装高亮,下一键组合,Esc 或再点解除);物理键盘接入时自动隐藏;键位集随 TOML 可配置(特性 7),桌面 §10.3 总表不适用于触控端。iOS 同范式 → 输入附件视图(input accessory view,§7.0)。
**页面**:`terminal-mobile.html`(Tab 1 终端)· `sessions-file-mobile.html`(文件会话:路径条 + 单列文件表 + 队列收起单行 + 上传 FAB)· `sessions-tunnel-mobile.html`(隧道会话:横幅卡 + 规则卡栈 + 近期事件)· `sessions-hosts-mobile.html`(Tab 2 主机库,列表 + FAB)· `blocks-history-mobile.html`(Tab 3 块历史,检索/筛选/块卡窄列)· `settings-mobile.html`(Tab 4 组列表,点组 push 组内容)· `block-detail-mobile.html`(块历史 Tab 内 push,审计轨迹只读回放)· `agent-pane-mobile.html`(agent 全屏 cover,‹ 关闭一步回终端)· `palette-mobile.html`(命令面板悬浮球展开态:全屏 dim + 底部 sheet,四合一输入与桌面同源)· `keybar-editor-mobile.html`(键位集编辑器 push 子页)。

## 8. 数据模型与实现要点

```
Session { id, type: terminal|file|tunnel|rdp(插件可扩展), name, host_ref,
          status: running|disconnected|closed, created_at }
Block   { id, session_id, seq, cmd, output, exit_code, duration_ms, created_at,
          origin: user|agent|nl_confirmed, starred,
          output_media: null | { kind: image, proto: kitty|sixel|imgcat, w, h, size_bytes },   // §4.3 图片面,解码后随块持久化
          approval: null | { decision: allow|allowlist|deny, actor, at },
          ai_explain: null | { provider_id, model, text, created_at } }
Provider{ id, kind: openai_compat|anthropic|ollama, endpoint, key_ref(本机钥匙串), model }
Plugin  { id, version, permissions[], commands[], views[], settings_sections[] }
Host    { id, group, name, proto: ssh|sftp|tunnel|rdp, host, port,
          auth: password|key|agent, key_ref, services[], last_used }
KeyEntry{ id, name, algo, fingerprint, ref(文件|agent), created_at, used_by[] }
Theme   { id, name, accent_ref, scanlines, cursor_anim }   // 皮肤层 = 语义 token 重映射,不改结构
Snippet { id, name, command, params: [{ name, hint, default }], origin: saved|from_block }   // §6.0;TOML 存储,入同步范围
SyncCfg { endpoint, devices[], scope: { hosts, key_meta, settings_toml },
          conflict: keep_both|newest_wins, e2e: "aes-256-gcm"(常量,不可关闭) }   // §3.5;私钥/AI 密钥不在 scope
```

关键规则:
- **vi 键盘复制模式**:块输出选区支持 vi 语义(v/Ctrl+v 进入,`hjkl`/`w`/`b` 移动,`y` 复制,`Esc` 回块流)——与鼠标选择并存,鼠标优先;模式态在状态栏标注(「COPY:v」),与全屏接管(§3)同为键盘语义层,不新增导航层。
- **富预览与远程文件编辑(v1.x 方向)**:`Block.output_media.kind` 扩展枚举(image 之外增 text-diff/mermaid/终端录屏等富块类型,同协议降级纪律);远程文件编辑 = 编辑器插件(经 SFTP 会话落盘,走同一审批闸与审计)——插件化架构(特性 29)的视图扩展位,UI 形态随插件注册,不预设计。
1. **块生命周期**:回车/确认执行 → 创建块(running)→ 输出流入 → 退出码落档 → 审计追加;NL 生成的命令必须带 `origin=nl_confirmed` 且执行前过审批。
2. **AI 上下文组装顺序**:当前块 → 当前会话最近 N 块摘要 → 无任何全局隐式上下文;每次调用在 UI 标注来源。
3. **审批链路**:插件请求执行 → 影响预览 → 三选 → 写审计 → allowlist 存本地可撤销。
4. **全屏程序(网格接管)**:VT 全屏序列 → 会话表面切换为传统网格;应用级 chrome(活动栏/标签条/状态栏)常驻不隐藏;程序退出或 Esc 退出回块流。**整窗接管**(含活动栏隐藏)预留给远程桌面类会话(v1.0 波,session type = rdp)。
5. **主机库 = 连接资产单源**:四类连接类会话的连接对象一律引用 Host;删除主机仅断开引用中的会话、不删其历史块;密钥(KeyEntry)本地加密存储,引用中不可删;会话类型开关(services)驱动类型菜单选项。
5. 边界:超长输出(块内全文可滚动,流视图截断+「查看详情」);断线(内容保留/输入闸门/自动重连);多会话并发(块按 session_id 归档,块历史聚合);插件关闭(AI 插件组可整体关闭 = AI-optional)。

## 9. 验收清单

- [ ] 架构:层级 ≤3;切视图 PTY 存活;回终端 ≤1 步
- [ ] 活动栏:四项连排,与移动 Tab 同名同图标同序;激活态 `c-tint`
- [ ] 主机库:四类连接类会话共用地址簿;密钥本地加密、引用中不可删;会话类型开关与类型菜单联动
- [ ] 终端视图:7 态齐备(文件名逐一对上)+ 回滚搜索浮层(§4.1);全屏接管隐藏活动栏/输入区/块流
- [ ] 块模型:inline 与管理视图数据同源;审计轨迹 4 类事件齐全
- [ ] 浮层:面板三区作用域不重叠;审批三选 + 影响预览 + 审计落档
- [ ] BYOK:未配模型全 AI 入口 = 引导态;Ollama 路径离线可用
- [ ] HTML 轨:引四资产;无业务 script;无散落 HEX;stage 固定尺寸;pin 连续且与面板一一对应
- [ ] Token:全包无 HEX(tokens.json/tokens.css 之外);深浅两主题渲染通过
- [ ] **正式 UI 零解释性文本**:开发/设计说明只存在于 pin + 面板与图集 caption;示例内容为真实感内容(grep 无「示意」「此处截断」等字样)——let the layout explain
- [ ] 图标:全部矢量(components.js ICONS 注册表),无 emoji
- [ ] 快捷键全表唯一(见 §10.3)
- [ ] 基准端 = Windows 桌面;风格随平台(§7.0 映射表)

## 10. 附录

### 10.1 新功能归属判断流程
会话之外且无会话可存在 → 活动栏目的地;附着连接/会话 → 终端视图内(窗格/标签/会话属性);调用类 → 命令面板;横切执行安全 → 审批层。先答归属,再动笔。

### 10.2 资产索引(域词表登记)
域词表(8):`terminal / blocks / palette / trust / agent / settings / themes / sessions`。
当前资产:`01-ia-flow.svg`(§2)· `rail-terminal-view.html`(§4 基准)· `blocks-history.html`(§5)· `block-detail.html`(§5)· `blocks-history-empty.html` / `blocks-history-noresult.html`(§5 空态)· `sessions-hosts.html` / `sessions-hosts-keys.html` / `sessions-keygen.html` / `host-import.html`(§6.2 迁移动线) / `sessions-host-detail.html`(§6.2)· `settings.html`(§3/§5)· `settings-appearance.html`(§3.2)· `settings-behavior.html` / `settings-keys.html` / `settings-about.html`(§3.3)· `settings-sync.html`(§3.5)· `themes-tryon.html`(§6.3)· `palette.html`(§6/§6.0 片段)· `trust-approval.html`(§6)· `trust-rules.html`(§6 信任规则管理)· `quake.html`(§6 全局热键窗口)· `agent-radar.html`(§6 Agent 活动板)· `settings-security.html`(§3.1 安全组)· `keybar-editor-mobile.html`(§7.6 键位集编辑器)· `sessions-file-dual.html`(§6.1 双栏变体)· `sessions-hosts-mobile-ios.html` / `blocks-history-mobile-ios.html` / `settings-mobile-ios.html` / `block-detail-mobile-ios.html`(§7.0 iOS 铺开)· `sessions-file.html` / `sessions-tunnel.html` / `sessions-rdp.html` / `agent-pane.html`(§6.1)· `terminal-{idle,streaming,ghost,block-fail,ai-explain,disconnect,takeover}.html`(§4 矩阵)· `terminal-image.html`(§4.3 图片输出)· `terminal-split.html`(§4.4 终端分屏)· `terminal-search.html`(§4.1)· `terminal-hud.html`(§4.2)· `terminal-mobile.html` / `sessions-file-mobile.html` / `sessions-tunnel-mobile.html` / `sessions-hosts-mobile.html` / `blocks-history-mobile.html` / `settings-mobile.html` / `block-detail-mobile.html` / `agent-pane-mobile.html` / `palette-mobile.html`(§7.6 Android 派生容器)· `terminal-mobile-ios.html`(§7.0 iOS HIG 对照稿)。探索稿(不作交付):`_drafts/settings-plugins.html`(§3.4)。
命名法:`{域}-{语义名}[-{状态}][-{端}]`;基准端 = Windows 桌面(偏离技能默认 iPhone 的理由:开发/验收主平台 + 终端主力形态;手机容器为 Android 派生)。

### 10.3 快捷键总表(桌面;已查重)

> 触控端(Android/iOS)无物理键盘:常用键位由终端页**触控键位栏**承载(§7.6),本表不适用于触控端。

| 快捷键 | 动作 |
|---|---|
| Ctrl + K | 命令面板 |
| Ctrl + F | 回滚搜索(§4.1) |
| Ctrl + T | 新建终端会话 |
| Ctrl + Shift + A | 打开 agent 窗格 |
| Ctrl + Shift + T | 主题试穿 cover |
| Tab / Esc | 采纳 / 忽略幽灵补全 |
| Esc | 关闭浮层 / 退出全屏接管 |
| Alt + ` | 全局热键窗口(Quake 式:任意应用上方下拉召唤/再按收起;系统级注册,可改键) |
| Ctrl + \ / Ctrl + Shift + \ | 分屏右 / 分屏下(§4.4) |
| Ctrl + W | 关闭焦点窗格(单窗格时关闭会话标签) |
| Alt + ←→↑↓ | 焦点窗格切换(§4.4) |
| Alt + 1..9 | 切换到序号标签(标签带序号角标;超出 9 个用 Ctrl+Tab 轮转) |
| Ctrl + A → 单键 | 键位序列前缀模式(前缀进入监听态,后续单键触发动作;默认序列表见 §4.4 分屏菜单;与输入监听互斥,超时 2s 回落) |

### 10.4 待办批次(确认第一批后)
插件管理页(探索稿已绘 `_drafts/settings-plugins.html`,待插件功能设计定型后收编,§3.4)

台账(按时间序;历轮明细同见各版本行):
- **2026-11-09 v1.0 第一批**:37 页基线 + 类型选择菜单 / SFTP / 隧道 / RDP 视图
- **2026-11-22**:增补主机库三页(§6.2)与主题试穿批次(§3.2/§6.3)
- **2026-11-23**:增补回滚搜索(§4.1)与 Android 派生容器三页(§7.6)
- **2026-11-24**:增补块历史空态两页(§5);Web 同形核验(§7.0 结论:HTML 原型即 Web 同形基准,无需独立批次)
- **2026-11-26**:Android 动线收口与 iOS HIG 对照稿批次(§7.6/§7.0)
- **2026-11-27 v1.6 范围修订**:产品确认 **Scanline 不做 TUI 应用**——删除映射表 TUI(fast-follow) 行与铁律 5 的「(预留)TUI 菜单」;终端内运行 TUI 应用的兼容行为(§3 全屏接管)不受影响;页面计数校正 29→37
- **2026-11-27 竞品审计五批(v1.7,docs/research/ui-pattern-audit.md)**:片段库决策定案并落地(§6.0,Warp+Termius 范式;面板四合一/参数表单注入/TOML+同步第4开关)+ 批A 规格六条(§6.2 首连指纹 / §10.3 全局热键 Alt+` / §4 异步感知 / 幽灵补全降级 / §7.3 热重载 / §6 信任规则管理面)+ 批B1 信任规则页与密钥生成(§6.2)+ 批B2 SSH 导入(§6.2)+ 触控键位栏(§7.6)+ 批B3 Android 文件/隧道两页;片段/参数化命令库挂产品决策
- **2026-11-28 审计收尾批(v1.7)**:A 类规格九条(标签进度/Quick Select/粘贴保护/⇧Enter 草稿/SFTP 冲突策略/隧道持久化+等效 ssh/身份条目/触控手势表/应用锁)+ 导入配色行 + 会话抽屉 + quake 页——审计 23 条建议动作全部落地(除 v1.x 候选 4 条与「有意不做」)
- **2026-11-28~29 v1.x 清账批(v1.8)**:批1 安全组页(§3.1,八组,rail×6+手机组行)/ 批2 键位集编辑器(§7.6 子页)/ 批3 双栏 SFTP 变体(§6.1)+vi 复制模式+富预览方向(§8)/ 批4 iOS 核心动线铺开 4 页(§7.0 决策修订:对照稿+4 页,其余仍映射不出稿)
- **2026-12-01 分屏终版(v1.9 前奏)**:终端分屏页重构定稿(§4.4,VSCode editor group 式——分屏 = 标签条随窗格变多、多窗格并存同时查看、会话拖拽跨窗格迁移、同一会话镜像并存;用户两轮纠正收敛)
- **2026-12-01~02 Rex 第三轮竞品增补(v1.9)**:程序状态五态协议(§4)+ agent-radar.html(§6 Agent 活动板)+ 归属确认 Mitchell Hashimoto/Superlogical(docs/research §5)+ Resume Rules(§3.3)+ 插件 UI 扩展点(§3.4)+ 参考清单②④——键位序列前缀 / 调整模式 / 窗格操作全家桶(§4.4)+ Alt+1..9 标签序号(§10.3);战略层项挂起备忘(用户确认,docs/research §5.2)
- **2026-12-03 封版校正(v1.9)**:计数口径实测(徽章 57→55,分组 1+19+5+4+9+2+15 = 磁盘 54 HTML + 1 SVG)、§10.2 资产索引核对(54 页零缺漏)、头行构成 39→54(39 桌面 + 10 Android + 5 iOS)、index 第六节嵌套 figure 结构修复、tokens.json ↔ tokens.css 全量比对(67 变量一一对应)
- **2026-12-04 CRT 主题族 token 化(v1.10)**:补上「三套主题只有话术、没有调色板」的洞——tokens.json 新增 `color.ansi` 组(16 槽位 × `$value` 磷光 / `$amber` / `$ice`),`bg-term` 增琥珀/冰蓝两值并规定与 `ansi-0` 同值(否则程序画的「黑底」与终端底对不上,三套里只有磷光无缝);tokens.css 加 `--ansi-0..15` 与 `[data-crt]` 覆盖块(终端面恒深故无 `$light` 变体);§7.3 补实现级约束 = 只按索引查表解释 0–15、256 色与 24-bit 真彩直通不重映射、色相语义不可牺牲(diff 红绿是功能色,不做单色化);themes-tryon.html 三卡挂 `data-crt`、提示符色改取各自身份槽位、每卡加 16 色标条 + 真实 ANSI 彩色输出 + 256 色/真彩直通反证行。核对:探针读计算样式确认三主题调色板各自解析、16 色互不重复、底色与 `ansi-0` 一致、无溢出、浅色主题下 ANSI 不变
