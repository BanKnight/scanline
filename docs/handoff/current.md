# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-29（M3 Alpha C「AI surfaces」已完成实现、reviewer 修复、全量门禁与 13 张截图，已提交并推送 `main`；下一步进入 M4 信任基础设施）

## 一句话状态

M1、M2 Alpha B 与 M3 Alpha C 均已落地 `main`。当前 M3 特性 13–17 完成：BYOK 三端点（`app/ai/`，loopback/官方 host + 环境变量密钥 + `redirect: "error"`）、块级 AI 解释/修复（`BlockAiExplain.tsx`，修复经 `PasteConfirm`）、ghost 补全（`inputLine.ts` / `session.ts` / `workspace.ts`）、Ctrl+K 命令面板与 NL 生成（`Palette.tsx` / `commands.ts`，AI 行置顶、默认选择、snippet defaults 子表）、本地模型状态（`AI: <Provider> (local)` / `Completion: local history / local model`）。全量门禁 `nsh check` 通过、`nsh build` 无 warning（304.3 KB js / 741.3 KB bytecode / 12 assets）、`nsh test` **147 项（146 通过 + 1 跳过 release 延迟基准；19 Rust + 128 TS）**通过；`docs/screenshots/` 13 张 GTK 截图已刷新并查看（新增 palette/ghost/ai-explain）。Windows 真机与打包验收延后发布前；app id 仍为占位 `com.example.scanline`；开发期按用户授权直接在 `main` 提交推送。

## 关键实现裁决 / 限制

- **前台检测**：Unix `tcgetpgrp` + canonical/echo-off 判非前台（`read -s`/`stty -echo`），`stty -echok` readline 保持前台；Windows Toolhelp32 枚举 shell 直接子进程保守判定，枚举失败返回未知/非前台，缓存按 PTY 输出失效。无/未加载 OSC 133 bash 集成时，非规范 `read -s -n` 与 `stty -echok` 无法仅靠 termios 区分（已记录）。
- **运行/隐藏输入恢复**：运行中 OSC 133 块在会话层抑制 stdin 并清行；块结束且 shell 前台后经输出自动恢复已知空提示符并递增 `promptRevision`，无需 Enter/Ctrl+C；UI 重跑门禁用 `canRerunHint()` 并依赖 `promptRevision`。
- **安全与隐私**：块内容以 `untrusted: true` JSON 交给模型；密钥只读白名单环境变量、不入库不回显；非本地 provider 永不接收自动输入；错误文案不泄露响应 body；fix 错误保留真实 HTTP status。OSC 133 仍是带内不可信显示提示，不作审批/执行权威。
- **设计 token**：新增恒深终端角色 `term-brand` / `term-brand-tint` / `term-danger`；`scanline-uiux/src/tokens.json` 与 `app/theme.json` 同步。
- **Snippet 配置**：`[snippets.<id>.defaults]` 子表为 `name`/`command` 参数提供默认值；片段 id/参数拒绝原型保留名，默认值只读 own 属性。
- **UI 边界**：ghost 位于底部 `terminal-surface` 条；命令块抽屉替代规格 §4 网格内块流；AI 解释在块卡内展开；CRT chrome 尚未映射 amber/ice token；NSH 无光标形状/自定义动画 API。详见 `app/DESIGN.md`。

## 验证与操作坑

- 日常行为验证用 `nsh test`（不要加 `--target linux --headless`，否则 GTK host 下 Terminal sink `app.type` 会被 covered）。
- 视觉截图单独跑：`cd app && . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`（8 项通过、13 张 PNG；截图仅证明 Linux GTK 宿主渲染）。
- headless `AiFixture` 无 dataDir，真实 bash 没有 OSC 133 集成；非规范隐藏输入测试用伪造 OSC 133 标记验证 session 层抑制（测试名 `a running OSC 133 block suppresses non-canonical stdin and ghost`）。
- Rust 单测 `stty_echok_prompt_stays_foreground` 需等 `printf` 子进程退出后再断言前台，只等输出标记会瞬时 false。
- `nsh test` 失败显示 “condition never held” 时先核对前置 `waitUntil` 的 testID；别把 `block-explain-text-1` 写成 `block-ai-text-1`。
- 当前 Linux 根分区余量有限，Rust 编译前检查磁盘；不得修改共享 cgroup 限制。

## 本 session 已完成（M3 Alpha C）

- 特性 13 剩余块级 AI 解释/修复、14 ghost、15 命令面板、16 NL 生成、17 BYOK 三端点与本地状态；新增 `app/ai/`、`terminal/{BlockAiExplain,Palette,AiFixture,inputLine,commands}.tsx/ts` 与对应测试。
- design reviewer 修复：终端恒深品牌色、动作行换行、AI close label、展开滚动、Palette AI 行置顶/默认选择/选中样式/错误色/120ms、ghost mono。
- code-reviewer 12 项修复：自动提示符恢复与 `promptRevision`、去 ECHOK 误判、Windows 缓存按输出失效与枚举失败保守、fix HTTP status、snippet defaults 子表、UI hint 前台检查、explain timer 签名校验、newTab/split 清 ghost 与 completionStatus 门控、Process32 失败处理、CRLF fence、blocks 命令 refocus、gate 清理/去死条件/endpoint 尾随 `?`/`#`。
- 门禁：`nsh check` 通过；`nsh build` 无 warning；`nsh test` 147 项（146 通过 + 1 跳过）；`.visual/Capture.test.tsx` 8 项通过，13 张截图刷新并查看。
- 文档：`AGENTS.md`、`app/README.md`、`app/DESIGN.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/changelog.md`、本文件；`.zcode` 与 `scanline-uiux/` 未改动。
- 提交：按用户授权在 `main` 上提交并推送本次 M3 改动（前次基线 `79acb33`）；下一步进入 M4 Beta / MVP（差异预览、本地审批、回放审计、agent 分屏、CRT 扫描线、微内核插件化）。

## 下一步

1. 遵循 `AGENTS.md` 启动纪律：看 `docs/gtd/next-actions.md` 与 `docs/STATUS.md`。
2. 进入 M4 规划/实现：信任基础设施（差异预览 → 本地审批 → 可撤销白名单 → 审计回放）、agent 分屏（仅承载第三方 agent）、CRT 扫描线、微内核插件化；先按路线图在 GTD 拆解并在 `main` 连续推进。
3. 发布前再议：Windows 真机验收（ConPTY、DirectWrite、Win32 交互、前台检测与性能）与打包、app id。
