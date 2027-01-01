# Scanline — 项目记忆入口（AGENTS.md）

> AI-native、原生跨平台终端（类 Xshell + 现代 SSH 管理）。当前处于 M4 Beta「Differentiated」特性 20「信任基础设施」实现阶段（`app/` 为 NSH mixed 应用，M1、M2 Alpha B、M3 Alpha C 与特性 20 改动在 `main`）。
> 本文件是唯一常驻入口：全局底线 + 影响大局的项目记忆 + 目录索引。局部方法论在 `.claude/skills/` 按需加载。

## 启动纪律（每次开干前）

1. **恢复上下文**：SessionStart hook 自动注入 `docs/handoff/current.md`；若未注入则手动读。
2. **看下一步**：`docs/gtd/next-actions.md` 决定本次推进什么，确保实现环节不走偏。
3. **看现状**：`docs/STATUS.md` 了解当前阶段、健康度与风险。
4. **守底线**：本文件的全局底线；局部判据按需加载对应 skill。
5. **里程碑内连续推进**：进入里程碑或已认领任务后，连续完成实现 → 验证 → reviewer → 文档 → 汇报，不在中间步骤反复请示；仅在不可逆动作（初始化/部署/删除/外发）需确认、需求裁决或里程碑出口时停下（2026-12-28 用户要求）。开发期直接在 `main` 上开发，验证后直接提交/推送 `main`（默认合入 `main`，无需逐次询问；2026-12-28 用户要求）。

## 全局底线（不可违背）

1. **上下文不丢**：到达里程碑、阶段收尾、或感知即将 compact 时，主动 `/handoff save`。
2. **确认后才动**：初始化、部署、删除、外发等不可逆动作先征得用户确认；一次授权不跨场景延续。开发期直接开发并推送 `main` 属已授权例外（2026-12-28 用户要求），不适用于上述其他动作。
3. **质量门**：改动按既有门禁验证；开发迭代默认用快速档（`app/test-tier.sh fast` + 目标 UI 测试），commit 前跑正常档（`nsh check && nsh build && nsh test`）全过，里程碑出口/发布前跑稳健档（`app/test-tier.sh robust`）；实现完成后按需由相关 reviewer 审查。当前 UI 设计包改动走既有 `.zcode/workflows/uiux-regression-qa.dwf.ts` 工作流，**不改动该工作流本体**。
4. **安全边界**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；文件/路径输入按不可信处理。
5. **持续进化**：教训经 `reflect` 分流沉淀；过时内容及时删除；非平凡变更与规则进化记入 `docs/changelog.md`。
6. **中文交流**：面向用户一律中文；代码标识符保持原样。

## 项目大局记忆（稳定裁决）

- **定位**：六平台原生（非 Electron）、MIT 开源、BYOK/本地优先 AI、免订阅、CRT 美学作为第一设计语言的终端。
- **技术栈基线**：Rust + NSH 原生外壳 + 平台原生文字引擎 + NSH 内置 `Terminal` 模拟器（Rust + `vte`；缺口时才经 `TerminalEmulator` swap API 接入成熟库）+ portable-pty（ConPTY）+ huacnlee/cargo（NSH 官方推荐的 Cargo 替代；跨项目共享 Rust 构建产物并限制 build 目录体积）+ 可插拔 AI 后端。
- **平台策略**：Windows 为 M0–M3 的交付目标平台，之后按 macOS/Linux → Web → Android → iOS 铺开。当前开发机为 Linux 无头环境：日常可用 headless / web / TUI 验证通用层；Windows 真机实测延后到发布前再议（2026-12-27 用户裁决），不作为当前开发前置条件；真机结论仍以 Windows 证据为准。
- **开发反馈与验收分离**：无头 Linux 负责日常快反馈；Windows 真机验收安排在发布前（2026-12-27 用户裁决，届时再商量细节），不阻塞当前开发。出包可行性不单列验证（市场已验证，2026-12-27 用户裁决）；web/TUI/headless 不能作为 ConPTY、DirectWrite 与性能的真机验收证据。
- **TSX 优先、少编译**：开发期大多数 UI、插件、交互与策略逻辑用 TSX 完成；Rust nshm 只承载原生热路径与平台能力，保持小而稳定。mixed 模式下 TSX 热更新，Rust 改动需重编译重启；“少编译”不等于跳过 `nsh check` / `nsh build`。headless 只证明行为，涉及界面的改动必须看截图或 cell 快照。操作矩阵见 `.claude/skills/dev-loop/SKILL.md`。
- **多语言与响应式（2026-12-27 用户要求）**：界面用户可见文案统一走 NSH `locales/` + `nsh/i18n` 的 `t()`（当前 `en`、`zh-CN`，可扩展；不硬编码），布局随窗口宽度 / `horizontalSizeClass` 响应式降级，RTL 随 locale；所有里程碑交付均需满足。
- **TSX 无 PTY，真实会话需小型 Rust nshm**：NSH TSX 标准模块的 `process` 仅提供管道子进程（`run`/`spawn`），内置 `Terminal` 不启动程序；纯 TSX 可无编译开发 UI、插件、解析与策略（用 mock/replay 字节源驱动 Terminal），真实 PTY/ConPTY 由 Rust nshm 桥接承担、需一次编译并保持小而稳定。
- **产品骨架**：命令块（OSC 133）是所有 AI 特性的数据地基；信任基础设施 = 差异预览 → 本地审批 → 可撤销白名单 → 审计回放；微内核 + 全插件化（ADR 0001）：第一方功能同走公开扩展 API，第三方插件走 NSH `nshpkg` 签名 TSX/QuickJS/capabilities 且只扩展不替换核心服务（官方 Extension 与宿主同 VM、无每插件沙箱，按签名信任与用户选择接受；隔离作为可选增强），VT 解析/网格/块存储/渲染留在原生热路径、不经过插件边界；agent 分屏只承载第三方 agent，不做自家 agent。
- **设计权威**：`scanline-uiux/src/design_spec.md`（冲突时：文字 > HTML 原型 > SVG > 旧文档）；结构唯一、风格随平台；`tokens.json` 是唯一数值源。
- **nsh 风险对冲**：官方内置能力优先；不自研模拟器。仅当 NSH 能力验证发现硬缺口时，才通过 `TerminalEmulator` swap API 接入成熟库，或以原生组件逃生舱补齐；视图与事件仍留在 NSH。
- **不做**：自家云/账号/遥测、团队协作、自研 mux、自研模拟器、自研 GPU 渲染（M0 裁决前）、自家 Agent、Scanline 自身做 TUI 应用。

## 文档职责（单一事实源）

| 文件 | 回答的问题 | 时态 / 粒度 | 明确不写 |
|---|---|---|---|
| `AGENTS.md` | 什么必须始终成立？大局裁决是什么？ | 长期 · 稳定 | 当前进度、待办 |
| `docs/STATUS.md` | 项目现在处于哪个阶段？健康吗？风险是什么？ | 现在 · 里程碑/阶段 | 具体待办、勾选框、变更流水 |
| `docs/gtd/` | 下一步具体做什么？谁在等谁？ | 未来 · 原子动作/项目 | 长叙事、验证证据、长期决策 |
| `docs/changelog.md` | 发生过什么？为什么？证据是什么？ | 过去 · 单次交付/规则进化 | 未决待办、当前状态 |
| `docs/handoff/current.md` | 本会话到哪了？下次怎么接着干？ | 会话 · 当下交接 | 全量待办、长期决策、完整验证记录 |
| `docs/feature-roadmap.md` | 产品范围与里程碑定义 | 产品长期 | 当前执行队列 |

**单一事实源规则**：同一件事只在一处写正文，其他地方只链接、不复述。
出现勾选框/具体动作 → 搬去 GTD；出现验证证据/交付过程 → 搬去 changelog；出现长期裁决 → 搬去 `AGENTS.md`；出现会话恢复细节 → 搬去 handoff。

## 目录索引

| 路径 | 作用 |
|---|---|
| `AGENTS.md` | 本文件：常驻入口、全局底线、大局记忆、索引 |
| `docs/feature-roadmap.md` | 产品特性清单与里程碑（M0–M4、v1.0 强制清单、决策记录） |
| `docs/research/` | 竞品格局与 UI 范式审计 |
| `docs/STATUS.md` | 当前状态快照 |
| `docs/changelog.md` | 唯一变更/交付/规则进化流水账 |
| `docs/gtd/` | GTD：`inbox.md` / `next-actions.md` / `projects/` / `waiting.md` / `someday.md` |
| `docs/handoff/` | `current.md` + `snapshots/` 会话交接 |
| `docs/screenshots/` | 当前版本 UI 截图（与最新版本保持一致；刷新方式见其 `README.md`） |
| `docs/decisions/` | ADR 架构决策记录 |
| `docs/archive/` | 已完成待办、旧状态快照等归档 |
| `scanline-uiux/` | UI/UX 设计包（`src/design_spec.md`、`tokens.json`、HTML 原型、组件层） |
| `.zcode/workflows/uiux-regression-qa.dwf.ts` | 既有 UIUX 回归门禁（原样保留，不改） |
| `.claude/skills/` | 局部方法论：`handoff` / `gtd` / `reflect` / `evolve` / `no-prose` / `correct` / `dev-loop`；官方 `nsh` skill（`nsh/SKILL.md` + `references/`） |
| `.claude/agents/` | reviewer 子代理：code / security / design / perf |
| `.claude/hooks/` | SessionStart / PreCompact hook（`.claude/settings.json` 仅注册 hooks） |

## 关键约定

- **沉淀路由**：全局稳定裁决 → `AGENTS.md`；局部/领域方法 → `.claude/skills/<skill>/`；一次性过程与交付证据 → `docs/changelog.md`；当前执行任务 → `docs/gtd/`；新想法先进 `docs/gtd/inbox.md`。
- **删除纪律**：过时内容通过 `reflect` / `evolve` / `gtd review` 删除或改写，并在 changelog 记一条原因。
- **旧路径禁用**：不新建 `CLAUDE.md`、`.claude/rules/`、`.claude/gtd/`、`.claude/handoff/` 或 `.claude/projects/*/memory/`；全部走本文件与 `docs/`。
- **当前截图同步**：UI 改动后刷新 `docs/screenshots/`（`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`）并打开查看；截图仅证明 Linux GTK 开发宿主渲染，不作为 Windows 真机验收证据。
- **工具优先**：涉及 NSH 开发/评估先加载项目内官方 `nsh` skill（`.claude/skills/nsh/`）及其 references；日常开发选择验证手段时加载 `dev-loop` skill；仓库存在 `.codegraph/` 时优先用 codegraph 理解代码；库/框架文档优先用时用 Context7；不编造版本号、API、flag。
- **`.zcode` 工作流**：原样保留，只作为既有 UI 回归门禁引用；若想加 skill 化入口，先提出再议，不做静默包装或修改。
