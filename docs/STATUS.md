# 状态看板（STATUS）

> 只保留当前状态快照：当前阶段 / 里程碑基线 / 健康度与风险 / 当前焦点。
> **不设「下一步候选」、不复述待办、不写变更流水**——待办见 [gtd/next-actions.md](gtd/next-actions.md)，变更流水见 [changelog.md](changelog.md)，会话交接见 [handoff/current.md](handoff/current.md)。更新时覆盖改写，不追加历史。

## 当前阶段

- **设计阶段基本完成**：`scanline-uiux/src/` 已到设计规格 v1.10（54 个 HTML 轨页面原型 + `index.html` 图集 + `design_spec.md` + `tokens.json` + 组件层）；文档调研与路线图已就位。
- **架构方向已定案**：NSH 官方能力优先（内置 `Terminal` 模拟器、`nsh/base` / `nsh/desktop`）+ 全插件化（[ADR 0001](decisions/0001-plugin-architecture.md)）。
- **开发环境**：当前开发机为 Linux 无头环境；日常以 headless / GTK Xvfb / web 快反馈；Windows 真机实测（ConPTY、DirectWrite、性能、目标宿主行为）延后到发布前再议（2026-12-27 用户裁决，见 [gtd/waiting.md](gtd/waiting.md)），不阻塞当前开发（见 [dev-loop skill](../.claude/skills/dev-loop/SKILL.md)）。
- **实现进度**：M1 终端壳层第一片与 M2 Alpha B 已合并 `main`；当前 M3 Alpha C「AI surfaces」（特性 13–17）已完成并通过全部门禁，已随本次改动提交并推送 `main`：
  - **BYOK 三端点**（`ai/client.ts`）：Ollama / OpenAI / Anthropic，端点仅 loopback 或官方内置 host（且受 `nsh.json` 白名单约束），密钥只读白名单环境变量、不入库/不回显，`redirect: "error"`、128 KiB 流式响应上限、超时/取消/HTTP/拒绝映射。
  - **块级解释与修复**（`BlockAiExplain`）：失败块内展开，作用域与来源透明（恒深终端面 `term-brand-tint`/`term-brand` 头部与 `term-ghost` 关闭按钮，错误用 `term-danger`），块内容作为 `untrusted: true` JSON 数据；解释可复制/重新生成；修复命令必须经 `PasteConfirm` 确认，提示符非空时明确报错。
  - **Ghost 补全**：本地历史优先，本地 endpoint 模型 350ms 防抖；可见后缀 ≤24、前缀 ≤200，超限不显示；`Tab` 仅在仍合法时接受；非本地 provider 永不接收自动输入；`read -s` 等 canonical echo-off 隐藏提示符在 native 层判非前台，运行中 OSC 133 块在会话层抑制 stdin 并在块结束且 shell 前台后经输出自动恢复已知空提示符（无需再按 Enter/Ctrl+C）；未加载 bash 集成时非规范 `read -s -n` 与 `stty -echok` 无法仅靠 termios 区分（已记录限制）。
  - **Ctrl+K 命令面板**（`Palette`）：Commands / Snippets / Blocks / AI 生成行，`w-[640px]` + `r-btn` 对齐原型；AI 预览 Run / Insert 走确认与提示符门禁；AI 行置顶、非空 query 默认选首个具体命中、选中行 `bg-tint`；片段参数与 id 拒绝原型保留名、默认值只读 own 属性，`name`/`command` 参数默认值经 `[snippets.<id>.defaults]` 子表提供。
  - **本地模型状态**：状态条显示 `AI: <Provider> (local)` 与 `Completion: local history / local model`，配置变更实时跟随；命令块可重跑在提示符非空或运行中块时禁用，并在输入/块完成/Ctrl+C 后自动恢复；UI hint 路径走 `canRerunHint()`（Unix 实时廉价查询，Windows 按 PTY 输出失效的缓存）。
  - **安全与前台检测**：Unix PTY 前台检查结合 `tcgetpgrp` 与 canonical + echo-off（`read -s`/`stty -echo` 视为非前台，`stty -echok` 的 readline 保持前台）；Windows 通过 Toolhelp32 枚举 shell 直接子进程保守判定（枚举失败返回未知/非前台，缓存按输出失效）；OSC 133 仍只作显示提示，不作审批/执行权威。
  - **门禁**：`nsh check`、`nsh build` 无 warning、`nsh test` **147 项（146 通过 + 1 跳过 release 延迟基准；19 Rust + 128 TS）**通过；`docs/screenshots/` 已刷新 13 张 GTK 截图（新增 `palette` / `ghost` / `ai-explain`）。
- **里程碑基线**：M3 出口标准是「纯本地模型路径零云依赖可用」——本地 Ollama（loopback）路径已贯通解释、ghost、NL 生成与状态显示；Windows 真机验收仍延后到发布前。当前里程碑范围见 [feature-roadmap.md](feature-roadmap.md)；具体动作见 GTD；app id 仍为占位 `com.example.scanline`。

## 里程碑基线

- **当前目标**：M3 Alpha C「AI surfaces」——特性 13（块 UI + 解释）、14（ghost 补全）、15（Ctrl+K 命令面板）、16（NL → 命令）、17（BYOK 模型接入）；Linux 无头路径已全部实现并验证，Windows 真机与打包验收延后发布前。
- **后续路径**：M3 Alpha C「AI surfaces」→ M4 Beta / MVP（信任基础设施：差异预览、本地审批、回放审计；agent 分屏；CRT 扫描线；微内核插件化）。

## 健康度 / 阻塞风险

- **[风险] Windows 真机未验证**：本机无 Windows target；ConPTY、DirectWrite/连字、Win32 交互、Windows 前台检测与性能延后到发布前（见 [gtd/waiting.md](gtd/waiting.md)）。Windows 前台检测用 Toolhelp32 枚举 shell 直接子进程，后台任务会保守禁用 ghost/注入/重跑；同进程隐藏提示符（如 PowerShell `Read-Host -AsSecureString`）无法检测。
- **[风险] OSC 133 为带内不可信内容**：任何程序输出都可伪造 A/B/C/D 标记与退出码；块内容仅作为 `untrusted: true` 数据交给模型，不作为审批/执行权威。无会话 nonce、块输出未脱敏（AI 上下文已按 `buildBlockContext` 裁剪，但脱敏策略仍是后续项）；zsh/PowerShell 集成未做。
- **[风险] 设计权威偏差（待产品/设计裁决）**：`light.term` 与 `light.ansi-0` 不一致；`on-accent` 浅色对比度偏低；line-height token 未消费；搜索浮层文字锚定右上（原型底部右）、边框/阴影/圆角无 token 映射；命令块抽屉替代规格 §4 网格内块流（NSH `Terminal` 单一网格）；ghost 位于底部 `terminal-surface` 条而非原型输入区内联灰字（TSX 无网格定位）；AI 解释在块卡内展开而非独立 popover；CRT chrome 无 amber/ice token；NSH 无光标形状/自定义动画 API。记录见 `app/DESIGN.md`。
- **[风险] 平台能力边界**：NSH `Terminal` 无逐 cell 访问/网格内高亮/滚动定位、`write_bytes` 为 Rust-only、`onPaste` 缺失（平台直接粘贴绕过多行确认）、`scrollback` 仅挂载时读取；web/TUI 不支持原生 PTY crate；浏览器/移动端目标未开始。
- **[风险] Linux 无头开发机磁盘**：根分区余量有限（共享 Rust 构建缓存占主要空间），编译前需检查并按需清理；不得修改共享 cgroup 限制。
- **[风险] 性能证据仅 Linux 无头开发宿主**：release `Pty` 基准与 TSX 管线（echo/command/4 KiB chunk p50/p99 门禁）已通过；显示帧绘制与 Windows ConPTY/DirectWrite 真机数据未测，不能作为 Windows 性能验收证据。残余 perf 项：抽屉打开且运行中块持续输出时 `recentBlocks` 仍合并完整 output（单块 256 KiB 上限）、搜索正则单次 `exec` 回溯不可中断（已加 2 KiB 行上限与 50ms 行间预算）、`LatencyFixture` 未覆盖抽屉/搜索/大粘贴。
- **[风险] 插件与信任基础设施**：ADR 0002 契约与 Linux 扩展宿主尖刺已验证（同 VM 共享 `Access`，按签名信任模型接受）；宿主授权/审计边界、正式 `${dataDir}` 对接、Windows 宿主行为待后续里程碑。

## 当前 UI 截图

最新版本（2026-12-29，Linux GTK 开发宿主；清洁 prompt `scanline$` 与标题 `Scanline`；说明与刷新方式见 [screenshots/README.md](screenshots/README.md)）：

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

## 当前焦点

- M3 Alpha C（特性 13–17）Linux 无头实现、验证、design/code reviewer 修复、文档与截图均已完成，本次提交并推送 `main`；下一步进入 M4 信任基础设施（差异预览、本地审批、回放审计）与 agent 分屏规划。
- 优先级：保持「纯本地模型路径零云依赖」可用；Windows 真机与打包项发布前再议；远程桌面（IronRDP）排期待定，不列入 v1.0 强制清单。

## 指引

- 具体待办：`docs/gtd/next-actions.md`
- 架构裁决：[decisions/0001-plugin-architecture.md](decisions/0001-plugin-architecture.md)、[decisions/0002-plugin-host-contract.md](decisions/0002-plugin-host-contract.md)
- 里程碑定义：`docs/feature-roadmap.md`
- 最近变更：`docs/changelog.md`
