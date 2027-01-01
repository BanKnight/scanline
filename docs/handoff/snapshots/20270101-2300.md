# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（Profile 用户层持久化完成并推送 `main`）

## 一句话状态

HEAD 为 `a3ef486`（特性 29：`[profile.user] disabled` 持久化、冷启动 `configReady` 门控、`presetDisabled` 启动前跳过、设置页启停写回与失败警示、NSH 重新启用/卸载清理、串行化调和）；全量门禁 `nsh check && nsh build && nsh test` 通过（**512 项：511 通过 + 0 失败 + 1 跳过 release 延迟基准**）。

## 本 session 焦点

- **Profile 用户层持久化（`a3ef486`）**：
  - `settings/config.ts`：`PROFILE_USER_MAX_DISABLED = 32`、`ProfileUserConfig`、`DEFAULT_PROFILE_USER_CONFIG`、`AppConfig.profileUser` 默认 `{ disabled: [] }`、`ConfigOverrides.profileUser`；`parseConfigToml` 增加 `parseQuotedArrayParts`（与 keybar 共用数组解析）及 `profile.user.disabled` 校验（非数组/嵌套数组/未闭合/尾逗号/非字符串/非法 id/重复/超限；未知 key 保留）；`mergeConfig` 克隆；抽出 `rewriteTableToml` 并新增 `updateProfileToml`（保留其他内容/CRLF/BOM，写前按解析同界校验）。
  - `settings/runtime.ts`：`configReady()`（首次读取应用/报错/停止后 resolve）；`sameConfig` 比较 profile（`sameStringList`）；`saveProfileUser`（原子写、解析预检、`enqueueConfigSave` 串行、成功后更新 `appConfig`）。
  - `kernel/nshExtensions.ts`：`presetDisabled(ids)`（先校验数组再清空；启动前预置 `disabledOwners`，上限 32、只接受合法 owner id，启动后/销毁后忽略）；`run()` 既有跳过逻辑使禁用包不参与准入/激活。
  - `terminal/TerminalScreen.tsx`：NSH 启动 effect 等待 `configReady()`，先 `workspace.configure(config())` 再 `startNshExtensions()`（修复冷启动用默认配置先启动 loader 的竞态）。
  - `terminal/workspace.ts`：`profileStorageFailed` + `profileSave`；`configure` 仅在 `profileUser.disabled` 内容变化时更新 `userDisabled` 并调和（启动前预置 loader；运行期串行化 `drainProfileReconcile`，等待进行中的 `nshStartPending`，配置与内存选择一致时延迟清除警告）；`setExtensionEnabled(id, enabled)` 持久化排序禁用列表，重新启用 disabled/blocked NSH 包清 profile 并沿 loader 重启提示；`removeExtension(id)` 卸载清理 profile 项；`startNshExtensions` 复用进行中 promise。
  - `terminal/SettingsView.tsx`：Enable/Disable 经 `workspace.setExtensionEnabled`；disabled/blocked（非安全模式）NSH 行提供 Enable、安全模式下禁用；Uninstall 经 `workspace.removeExtension`；`settings-plugin-profile-warning` 警告条（复用 `pluginStorageWarning` 样式）；`locales/app.yml` 新增 `settings.pluginProfileWarning` en/zh-CN。
  - 测试：`settings/ProfileUserConfig.test.tsx` 4 项、`settings/Runtime.test.tsx` 增 `configReady` 1 项、`terminal/UserProfile.test.tsx` 3 项、`kernel/NshExtensions.test.tsx` 增 1 项、`terminal/SettingsExtensionUi.test.tsx` 更新 NSH 断言并增失败警示/中文文案；`SettingsExtensionFixture.tsx` 记录 `profile` 并确定性触发失败。
  - 文档：`app/DESIGN.md`、`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md`（含 reviewer 记录）已同步。
  - reviewer：`code-reviewer` 5 项（2 高 + 2 中 + 低）全部修复/补测试；`design-reviewer` API `unexpected EOF` 失败，已人工复核无阻断（记录于 changelog）。
  - 测试档位：迭代 `fast` + 定向 UI；提交前 `normal`（512 项约 1m34s）；稳健档 `robust` 未跑（本批非里程碑出口）。

## 关键决策 / 限制

- 冷启动必须先应用首次读取的配置再启动 NSH 扩展（`configReady` 门控 + `TerminalScreen` 顺序）；直接调用 workspace 的测试/调用方需自行保证 `configure` 先于 `startNshExtensions`。
- 运行期重新启用被禁用的 NSH 包：清持久化项并返回接受（loader 仍按既有语义给 blocked + restart-required，需重启激活）；运行期配置调和按最新 `userDisabled` 收敛，不自动重试安全模式/重启阻挡。
- `profileSave === null` 仅用于测试，不更新 `this.config.profileUser`；UI 警告在配置重新与内存选择一致时清除（延迟出 effect）。
- 既有裁决不变：插件管理 UI §3.4 探索稿不作交付；`nsh.json` 根公钥仍为 dev-only 占位（发布前替换）；截图仅证明 Linux GTK 开发宿主渲染；`.zcode/workflows/uiux-regression-qa.dwf.ts` 与 `scanline-uiux/` 只读不改；不建旧路径；全局约束（密钥不入库/不回显、argv 数组、不可逆动作先确认、开发期直接推送 `main` 已授权、page cache 只读 fadvise 驱逐）。

## 进度

- **已完成并推送 `main`**：特性 29 内核/授权审计/扩展管理/UI slot/settings/NSH Extensions/trust/terminals.write/安全模式/插件管理 UI/插件包/端到端/规则移除/测试三档/第一方 Ctrl+K 命令/公开 themes 注册表与 Palette 动态刷新/sessions 生命周期敏感写/Profile 分层组合与组合诊断报告导出/Profile 用户层持久化（HEAD `a3ef486`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写；workspace 覆盖层与 per-workspace profile 持久化、CLI 导出；其余第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 快速档（默认）：
  ```sh
  cd /home/deploy/workspace/scanline/app
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ./test-tier.sh fast [目标 UI 测试文件]
  ```
- 正常档（提交前）：`./test-tier.sh normal`；稳健档（里程碑出口/发布前）：`./test-tier.sh robust`（含 GTK Capture，刷新截图）。注意 shell cwd 有时会切回仓库根：命令前先 `cd /home/deploy/workspace/scanline/app` 或用绝对路径。
- 定向测试：`nsh test settings/Runtime.test.tsx terminal/UserProfile.test.tsx terminal/SettingsExtensionUi.test.tsx`；GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量；effect 内写 signal 触发 NSH 告警（改用 `setTimeout(..., 0)`）；fixture 计数只在按钮 handler/refresh 时刷新；computed 依赖的非响应式模块变量需改 `signal`。
- reviewer API 近期频繁 `unexpected EOF` / 524 超时；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。本轮 `normal` 中 `vault/sshKey.test.ts` 的 `fromBase64` 出现一次 2000ms budget interrupted 但用例仍通过、退出码 0。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布；`/tmp/scanline-test-timings.json` 为测试耗时采样，未入库。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 按测试策略（迭代 `./test-tier.sh fast` + 目标 UI 测试；提交前 `normal`）继续 `docs/gtd/next-actions.md` 特性 29 后续批次：其余业务命名空间敏感写（`blocks`/`ai`/`transports` 等写操作候选待评估）、workspace 覆盖层/per-workspace profile 持久化与 CLI 导出，或其余第一方功能迁移到公开 API。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 20:51 · 触发原因：Profile 用户层持久化推送后收尾（/handoff save）_
