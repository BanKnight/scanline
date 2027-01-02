# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-02（Nex 调研建议 2 关闭运行中终端前确认完成并推送 `main`）

## 一句话状态

HEAD 为 `b985418`（`feat(m4): confirm before closing a running terminal`）；正常档全量 `nsh check && nsh build && ./test-tier.sh normal` 通过（**571 项：570 通过 + 0 失败 + 1 跳过 release 延迟基准**）；快速档 347 项通过；本批 `CloseConfirm.test.tsx` 10 项全过；GTK 截图 `docs/screenshots/current-close-confirm.png` 已重拍并查看。

## 本 session 焦点

- **Nex 调研建议 2（`b985418`）**：关闭运行中程序/标签前确认。
  - `terminal/session.ts`：`SessionActivityReason = "foreground" | "running" | "working" | "waiting"`；`closeActivity(fresh=true)` 先判 remote/synthetic，非 synthetic 且非 remote 才查 `shellInForeground`，再检查运行中 OSC 133 块与 `programStatus()`（working/waiting-on-user）。
  - `terminal/workspace.ts`：`CloseConfirmRequest { panelId, sessionId, sessionLabel, reason, command, commandTruncated, requestedAt }` + `closeConfirmRequest` 信号；`requestTerminalClose`（仅 terminal 面板且 `sessionPaneCount <= 1`；收起同/异面板 search/blocks/paste、palette、radar、push 视图、ghost、tunnel 规则表单与 SFTP 冲突）；`resolveCloseConfirm("allow")` 先复验 session/panel/layout；`modalOpen()` 谓词统一约 35 处守卫；`clearApproval` 不再清 `closeConfirmRequest`；`handleBack` 顺序对齐 zIndex（tunnel 表单/SFTP 冲突在 closeConfirm 之前）。
  - `terminal/CloseConfirmOverlay.tsx`：桌面 `pt-[110px] px-3` + `w-[560px] max-h-full`，compact `pt-[72px] pb-3` + `w-full h-full`，body `Scroll`（`close-confirm-body-scroll`）；头部 `bg-danger/10` + `Icon warning tone="ink-1"` + `text-ink-title`；`accessibilityDescription={warning()}`；`targetUntitled`；命令 120 字符 + `commandTruncated` 时 `…`；`warningWaiting`；`compactTouch` 按钮；note `ink-2`。
  - `locales/app.yml`：`closeConfirm.*` en/zh-CN（新增 `targetUntitled`、`warningWaiting`）。
  - `terminal/CloseConfirm.test.tsx` 10 项：idle 直关/busy 确认拒绝允许、foreground+back、working/waiting、长命令 120 字符、镜像/remote/无 pid、扩展关闭不二次确认、forget/dispose、tunnel 表单/SFTP 冲突互斥（`LayerConnector` + 内存 vault + fake SFTP 树）、zh-CN 浮层（alertdialog label/description、标题、长命令 `…`、560×600 与 420×420 视口、Android 返回/确认）、Android 前台关闭。
- **reviewer（code / design）发现均已修复**：
  - design：头部对比度（`ink-1` 图标 + `ink-title` 标题）、compact/矮视口滚动（`h-full` + body `Scroll`）、收起同面板 search/blocks/paste、新增 `waiting` reason 与 `warningWaiting`、`accessibilityDescription`、note `ink-2`、`commandTruncated` 省略号。
  - code：tunnel 表单/SFTP 冲突互斥 + `handleBack` 顺序、`modalOpen()` 谓词、`clearApproval` 误清、未命名标题回退、`closeActivity` 合并、`resolveCloseConfirm` 复验、AgentPane/AgentRadar Esc 补 closeConfirm 检查。
- **文档**：`app/DESIGN.md`（关闭确认段 / motion / deviation / checklist）、`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/changelog.md` 已同步。

## 关键决策 / 限制

- 本地关闭确认是提示不是信任决策：无白名单、无审计、无扩展 actor；已批准的扩展 `sessions.close` 不二次弹窗。
- 远程 transport 无法查本机前台进程（仅依据运行块/程序状态）；合成无 pid 会话视为 idle；镜像/多 pane 合并（会话不销毁）不弹；tunnel/SFTP/RDP 面板不弹。
- 命令预览取最新运行块命令，`clipTextEnd(..., 120)` 并显式标记 `…`；测试里设置标题需先 `PS1='scanline$ '; PROMPT_COMMAND=; printf '\033]0;…\007'`（bash 集成会重置标题）。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权）。

## 进度

- **已完成并推送 `main`**：特性 29 各批、`ai.explain`、`transports.requestRule`、Nex 建议 1（`16c8652`）与建议 2（HEAD `b985418`）。
- **待办**：见 `docs/gtd/next-actions.md` 第 71 行；下一步 Nex 建议 3「OSC 7501 Program Status 与命令块集成」，随后建议 4（`themeImport` + ThemeEditor）、6（隔离数据目录行为测试与 demo 夹具）、7（交互细节）；建议 5/8 待用户裁决。

## 阻塞 / 风险 / 环境坑

- 快速档：`cd /home/deploy/workspace/scanline/app && export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc && export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin" && ./test-tier.sh fast [目标 UI 测试文件]`；正常档 `./test-tier.sh normal`（当前 571 项约 2m0s）；稳健档 `./test-tier.sh robust`（含 GTK Capture）。
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<name>"`；本次 `current-close-confirm` 13.5s 一次通过（未遇 DRI 页缓存污染）。
- 测试怪癖：QuickJS `Map.get` 约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；`layout()` 仅用于带 testID 的节点；`horizontalSizeClass() === "compact"` 与 `platform: "android"` fixture 需 `testSupport.open`；effect 内写 signal 触发 NSH 告警（用 `setTimeout(..., 0)`）；reviewer API 偶发 524 超时，中止时人工复核并在 changelog 如实记录。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为 dev-only 占位私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。
- 建议 3 调研资料：`/tmp/nex-research/crates_nex-core_src_osc.rs` 等只读文件在（可能过期）；OSC 7501 语法 `ESC ] 7501 ; key=value:... BEL/ST`，state∈{idle,working,done,blocked,error,clear}，查询 `OSC 7501;?` 回复 `\x1b]7501;?:states=...:kinds=...`；Scanline `blocks.ts` 的 `finishOsc` 目前只分发 `9;4;`、`1337;Scanline;`、`133;`，`agent.ts` 有五态协议与净化/BASE64 经验可复用。

## 下一步

1. 按 GTD 推进 Nex 调研建议 3：OSC 7501 Program Status 与命令块集成（把 ai/editor 等程序状态映射进现有五态协议/块元数据/Agent 活动板，保持只读安全：程序上报是不可信显示提示，不授权执行）。
2. 之后建议 4、6、7；建议 5、8 待用户裁决；平台铺开收尾与 RDP 排期等待用户裁决；发布前公钥替换与 Windows 真机验收/打包。

_最后更新：2027-01-02 23:45 · 触发原因：Nex 建议 2 推送后收尾（/handoff save）_
