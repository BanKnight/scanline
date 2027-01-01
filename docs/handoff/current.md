# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（第一方 Ctrl+K 命令迁移到公开 commands API 完成并推送 `main`）

## 一句话状态

HEAD 为 `f720488`（特性 29：第一方 Ctrl+K 命令经 `core` owner 公开 commands API 注册/执行）；全量门禁 `nsh check && nsh build && nsh test` 通过（**488 项：487 通过 + 0 失败 + 1 跳过 release 延迟基准**），`current-palette.png` 与 `current-settings-plugin.png` 已刷新并查看。

## 本 session 焦点

- **第一方 Ctrl+K 命令迁移（`f720488`）**：
  - `kernel/registry.ts`：`CommandDef.title` 支持 `string | (() => string)`；`CommandEntry.titleSource` 在每次 `commandInfo`/`listCommands` 求值并 `cleanText` 净化截断（≤120 字符，抛错/非字符串回退空串），注册期不执行 provider。
  - `terminal/workspace.ts`：构造时在预载 `core` 后 `registerCoreCommands()`，经公开 `plugins.api.commands.register("core", { id, title: () => t(titleKey), run })` 注册 `commands.ts` 目录 7 个命令（new-tab/split-right/split-down/agent-pane/blocks/trust-rules/search）；失败记 `ERR_KERNEL_COMMAND_FAILED` 诊断。
  - `terminal/commands.ts`：改为第一方命令目录（`titleKey`/`actionId`/`shortcutKey`/`icon`/`revealFocus`/`run(workspace)`），去掉直接 `closePalette`/`revealFocused`。
  - `terminal/Palette.tsx`：从 `kernel.listCommands()` 读取 `core` 命令并附加目录元数据（本地化标题/图标/快捷键/焦点），其他 owner 保留 Plugin commands 分组；`activate` 统一先 `closePalette(false)` 再 `void kernel.runCommand(commandId)`，`revealFocus` 时 `onFocusChanged()`；testID 与视觉不变。
  - 测试：`kernel/Kernel.test.tsx` 新增动态标题 provider 用例并在 workspace 集成用例断言 core 7 命令与 dispose 清空；`terminal/PluginUi.test.tsx` core 计数 `commands: 7`；`terminal/PaletteUi.test.tsx` 断言 core 命令留在 Commands 分组且不出现 plugin 行。
  - UI/截图：`current-palette.png` 画面不变；`current-settings-plugin.png` core 行显示 `7 commands`；README 说明同步 `docs/screenshots/README.md`。
  - reviewer：code/security reviewer 各两次调用均 API `unexpected EOF` 中止，已人工复核无阻断（记录于 changelog）。
  - 测试档位：迭代 `fast`（276 项约 9–10s）；提交前 `normal`（488 项约 1m36s）。

## 关键决策 / 限制

- 第一方命令必须经 `core` 公开 `commands.register` 注册、经 `kernel.runCommand` 执行；`commands.ts` 只保留展示元数据与动作映射，不再直接控制面板/焦点。
- `CommandDef.title` provider 只用于动态本地化标题，读取时净化截断；不可信任 owner 的冲突/替换仍由 kernel 拦截。
- 测试档位：堆特性阶段默认 `fast` + 目标 UI 测试；推送 `main` 前必须 `normal` 全过；里程碑出口/发布前 `robust`。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 宿主内核/组合内核/授权审计/扩展管理/UI slot/settings/NSH Extensions 加载与运行期安装卸载/trust.requestRule/terminals.write/安全模式/统一控制/插件管理 UI/插件包安装升级卸载/NSH Extensions 端到端对齐/`trust.requestRuleRemoval`/测试三档/第一方 Ctrl+K 命令迁移（HEAD `f720488`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。
- 定向测试：`nsh test kernel/Kernel.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量。
- reviewer API 偶发 `unexpected EOF` / connection reset（本 session code/security reviewer 多次失败）；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余业务命名空间敏感写或其余第一方功能迁移到公开 API（Palette 动态刷新、themes 等候选待评估）。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 17:52 · 触发原因：第一方 Ctrl+K 命令迁移推送后收尾（/handoff save）_
