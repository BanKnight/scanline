# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 插件管理 UI 完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「插件管理 UI」（`c20daa1`，已推送 `main`）：设置页 Plugins 组接入 `ExtensionControl` 的安全模式开关与托管宿主模块/NSH 包状态/贡献/错误/提示及启用/禁用/重载操作，`ExtensionControl` 增加 `onChange` 与 `settings` 计数；全量门禁 `nsh check && nsh build && nsh test` 通过（**478 项：477 通过 + 0 失败 + 1 跳过 release 延迟基准**）；GTK 截图 38 张 + Web 1 张 = 39 张（刷新 `current-settings-plugin.png`）。

## 本 session 焦点

- **控制面刷新（`app/kernel/extensionControl.ts`、`app/terminal/workspace.ts`）**：`ExtensionControl` 增加可选 `onChange` 回调（`setSafeMode`/`enable`/`disable`/`reload`/`remove` 在 `finally` 通知、回调异常隔离）与 `ManagedExtensionContributions.settings`（`listSettingDefs` 计数）；工作区 `onChange` 与 `startNshExtensions()` `.finally` bump `pluginRevision`。
- **设置页 Plugins 组（`app/terminal/SettingsView.tsx`、`app/locales/app.yml`）**：
  - 安全模式 `SettingRow` + `Switch`（`testID settings-plugin-safe-mode` / `-switch`，`ExtensionControl.setSafeMode`，失败文案进 hint）。
  - `PluginOwnerRow` 合并 `ExtensionControl.list()` 托管条目与 kernel snapshot 未托管 owner（`core`/demo 只读），按 id 排序；保留 `settings-plugin-owner-<id>` / `-value` testID。
  - 行内容：id、中性状态 chip + 语义圆点（Running/Active/Trial/Disabled/Blocked/Failed/Incompatible；host `activation-failed` 映射 Failed；chip 为 polite status live region）、`source · version · trust` 元信息、commands/UI/settings/diagnostics 计数、激活错误、状态提示（host blocked 安全模式；NSH blocked+safeMode 提示关闭安全模式并重启；NSH disabled/blocked 重启；NSH failed/activation-failed 重启；incompatible 不可启用）、动作拒绝/失败行内显示（`role="alert"` polite live region）。
  - 操作：`Enable`（非激活宿主模块；安全模式阻断未受信任 host 时禁用）、`Disable`（激活中）、`Reload`（仅激活 host；NSH 包不提供）；按中动作显示 busy 且同行动作暂时禁用；`testID settings-plugin-enable/disable/reload-<id>`。
  - `settings.plugin*` en/zh-CN 文案（`pluginStateTrial` 中文“试用中”）。
- **测试与截图**：新增 `terminal/SettingsExtensionFixture.tsx`（host 模块 + 桩 NSH 后端：活跃/不兼容/激活失败包）与 `terminal/SettingsExtensionUi.test.tsx` 4 项（桌面生命周期/错误重试/NSH 禁用重启与不兼容提示/NSH 失败重启、双源安全模式、移动端紧凑布局、zh-CN 本地化）；`.visual/PluginSettingsApp.tsx` 增加禁用 `demo.host`，刷新并查看 `docs/screenshots/current-settings-plugin.png`。
- **reviewer**：design reviewer 无阻断，8 项已修 6 项（彩色 chip 对比度 → 中性 chip + 语义圆点；NSH 安全模式提示补归因；NSH 激活失败重启提示；busy 仅按中按钮；修正 DESIGN 按钮态/busy 描述；同步截图 README 与 `pluginStateTrial` 中文），剩余 live region 焦点恢复与英文计数单复数记为低优先残余；code/security reviewer 均 API `unexpected EOF` 中止，人工复核 onChange 异常隔离、busy 重入、安全模式双源语义与夹具不写真实配置/凭据无阻断。
- **文档**：`app/DESIGN.md`（插件组与动效清单）、`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md`、`docs/screenshots/README.md` 已同步。

## 关键决策 / 限制

- 插件管理落在既有设置页 Plugins 组，不交付 §3.4 探索稿。
- NSH 包只在启动时 activate 一次：禁用/重载/安全模式回滚后需重启（`ERR_KERNEL_RESTART_REQUIRED`）；界面以重启提示而非假 Enable/Reload 呈现。
- 安全模式与启停状态仅内存；未托管 owner（`core`/demo）保留只读行以兼容既有贡献概览与测试。
- 同 VM 信任模型；无真实 `.nshpkg` 端到端；`nsh.json` 扩展根公钥为 dev-only 占位（发布前替换）；尚未提供安装/卸载/升级入口；RDP 待用户裁决；settings `secret` 仅内存。
- 全局约束：密钥/凭证不入库/不回显；系统命令 argv 数组；不可逆动作先确认（开发期直接提交推送 `main` 已授权）；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案走 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染；page cache 污染只读 fadvise 驱逐后重试。

## 进度

- **已完成**：特性 29 宿主内核/组合内核/授权审计/扩展管理/UI slot/settings 贡献与持久化/NSH Extensions 磁盘加载、运行期安装卸载、trust.requestRule、terminals.write、安全模式、单包启停与统一控制、插件管理 UI；全部已推送 `main`（HEAD `c20daa1`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写；NSH Extensions `updates::extensions_to_run` / `${dataDir}` 端到端对齐、用户可见安装/卸载/升级入口；`nshpkg` 应用侧签名包导入/升级；第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 门禁命令：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量（会被解析成真实字符），用 `String.fromCodePoint`/`fromCharCode` 或 Python 生成 ASCII 转义。
- reviewer API 偶发 `unexpected EOF` / connection reset（本批 code/security 再次中止）；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；工作区干净。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 从 `docs/gtd/next-actions.md` 特性 29 后续批次继续（建议先做其余业务命名空间敏感写，或 NSH Extensions `updates::extensions_to_run`/`${dataDir}` 端到端对齐与用户可见安装/卸载/升级入口）。
2. 之后按 GTD 推进 `nshpkg` 导入/升级、第一方功能迁移、平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：插件管理 UI 推送后收尾（/handoff save）_
