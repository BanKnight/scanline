# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-02（Nex 调研建议 1 命令面板模糊匹配/高亮/Tab 搜索完成并推送 `main`）

## 一句话状态

HEAD 为 `16c8652`（`feat(m4): palette fuzzy search, highlight and tab search`）；正常档全量 `nsh check && nsh build && ./test-tier.sh normal` 通过（**561 项：560 通过 + 0 失败 + 1 跳过 release 延迟基准**）；本批目标 17 项全过。

## 本 session 焦点

- **Nex 调研建议 1（`16c8652`）**：`terminal/fuzzy.ts` 单字段 token 模糊匹配/评分/高亮分段；`Palette.tsx` 统一排序过滤、嵌套 `<Text>` 高亮、Tabs 第五作用域（多会话且 query 非空，激活 tab `Current` 徽章 + `accessibilityState.selected` + 无障碍标签）、移动端底部 sheet 44px 行高/输入；共享 `terminal/sessionEntry.ts`（`SESSION_ICON`/`sessionEntryLabel`/`sessionTypeLabel`，供 `MobileAppBar`/`Palette`/`TerminalScreen` 复用）；`commands.ts` `keywords` 别名；`ui/Icon.tsx` 新增 `ink-title` tone。
- **reviewer 修复**：
  - code-reviewer：Unicode 大小写长度变化索引映射、连续字符阈值注释对齐、tab 激活先 `setView("terminal")` 成功再关闭、`blockDisplayCache`、（随后自查发现）`<Each of={segments()} key="index">` 按位置复用导致查询变化时命中/非命中 `If` 分支不更新的真因并改为 `${index}:${hit ? "h" : "p"}` key，补回归断言；`sessionTypeLabel` 单次调用；删除未使用 `IconName` 与重复 `SESSION_TYPE_ICON`。
  - design-reviewer：浅色高亮/徽章/活动 tab 图标对比度（浅色 `text-ink-title`、深色 `text-brand`，保留 `bg-brand-tint`）、截图 fixture 改用 `.visual/PaletteSearchApp.tsx`（`shell: "/bin/sh"` dash 避免 bash 集成 rc 启动块泄露构建机提示符）并重拍 `docs/screenshots/current-palette-search.png`（像素验证选中行 `Tail` 高亮混色 `(197,225,233)` 生效）、DESIGN.md 记 Tabs 第五作用域 documented deviation、补 Android 底部 sheet 多会话长标题 + `Current` 徽章测试（`PaletteUi.test.tsx` 13 项）。
  - `docs/screenshots/README.md` 第 23/59 行、`app/README.md`、`app/DESIGN.md`、`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md` 已同步。

## 关键决策 / 限制

- 高亮/徽章/活动 tab 图标在浅色用 `text-ink-title`（brand on brand-tint 低于 AA）、深色用 `text-brand`；Tabs 是规格 `design_spec.md` §6「四合一输入」外的第五作用域（documented deviation，待规格/用户裁决）。
- `palette.empty` 改为通用「No matching results / 没有匹配结果」；zh-CN keywords 暂未本地化（命中依赖本地化标题）。
- NSH `Each` 教训：按 `index` key 复用行时，行内 `If` 分支/`<Text class>` 不会随 item 变化重建——命中态翻转需把状态编码进 key（`${index}:${hit ? "h" : "p"}`）。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权）。

## 进度

- **已完成并推送 `main`**：特性 29 各批、`ai.explain`、`transports.requestRule`（HEAD `fa6d63e`）与 Nex 建议 1（HEAD `16c8652`）。
- **待办**：见 `docs/gtd/next-actions.md` 第 69-70 行；下一步 Nex 建议 2 关闭运行中程序/标签前确认（`CloseConfirmRequest` + `CloseConfirmOverlay.tsx`），随后建议 3（OSC 7501 Program Status）、4（`themeImport` + ThemeEditor）、6（隔离数据目录行为测试与 demo 夹具）、7（交互细节）；建议 5/8 待用户裁决。

## 阻塞 / 风险 / 环境坑

- 快速档：`cd /home/deploy/workspace/scanline/app && export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc && export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin" && ./test-tier.sh fast [目标 UI 测试文件]`；正常档 `./test-tier.sh normal`（当前 561 项约 1m50s）；稳健档 `./test-tier.sh robust`（含 GTK Capture）。
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<name>"`（约 48s）；截图泄露检查：用纯 Python `zlib`+`struct` 解码 PNG 做像素验证（Pillow/ImageMagick 不可用）。
- 测试怪癖：QuickJS `Map.get` 约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；`TextField` 的 `testID` 在内层 Input（15px 高），44px 触控外壳在其父 `View`（`layoutTree` 用 `node.frame`）；`layout()` 仅用于带 testID 的节点；`horizontalSizeClass() === "compact"` 与 `platform: "android"` fixture 需 `testSupport.open`；effect 内写 signal 触发 NSH 告警（用 `setTimeout(..., 0)`）；reviewer API 偶发 524 超时，中止时人工复核并在 changelog 如实记录。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为 dev-only 占位私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按 GTD 推进 Nex 调研建议 2：关闭运行中程序/标签前确认（有前台子进程或运行中块时 `closePane` 弹确认，复用现有确认浮层壳）。
2. 之后建议 3、4、6、7；建议 5、8 待用户裁决；平台铺开收尾与 RDP 排期等待用户裁决；发布前公钥替换与 Windows 真机验收/打包。

_最后更新：2027-01-02 · 触发原因：Nex 建议 1 推送后收尾（/handoff save）_
