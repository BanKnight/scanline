# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 插件包安装/升级/卸载入口完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「插件包安装/升级/卸载入口」（`5e11100`，已推送 `main`）：设置页 Plugins 组通过 `Picker` 选择 `.nshpkg` 调用 `ExtensionControl.install` 安装/升级，NSH 包行支持行内确认卸载；`ExtensionControl.install` 经 `NshExtensionLoader.install` 路由；全量门禁 `nsh check && nsh build && nsh test` 通过（**481 项：480 通过 + 0 失败 + 1 跳过 release 延迟基准**）；GTK 截图 `current-settings-plugin.png` 已刷新并查看。

## 本 session 焦点

- **控制面（`app/kernel/extensionControl.ts`）**：`ExtensionControl.install(source: Uint8Array | ArrayBuffer | string)` 路由 `NshExtensionLoader.install`，返回 `{id, ok, error}`；无 loader 时返回拒绝结果而不抛错；`finally` 通知 `onChange`。
- **设置页 Plugins 组（`app/terminal/SettingsView.tsx`、`app/locales/app.yml`）**：
  - 安全模式行下新增 `Plugin package` `SettingRow` + `Install package…` 按钮：`Picker.pickFiles({ multiple: false, filters: [{ name: t("settings.pluginPackageFilter"), extensions: ["nshpkg"] }], maxSize: NSH_EXTENSION_MAX_PACKAGE_BYTES })`，限制单文件 64 MiB；选择文件后读取 `arrayBuffer()` 交给 `ExtensionControl.install`；按安装前 id 集合区分 `Installed`/`Updated`；取消选择静默且保留上次结果；过旧结果在新文件选中时清除；失败详情经 `sanitizeInlineText` 单行净化并截断 300 字符；过大/不可读分别提示；安全模式禁用按钮并在 hint 说明原因；结果块 polite status/alert live region。
  - NSH 托管行新增 danger `Uninstall` 触发（宿主模块不提供），点击展开 `border-danger bg-card p-3` 行内确认 prompt（说明 + `Cancel` / danger `Uninstall`，均有带 id 可访问标签；prompt `role="alert"` polite；错误在 prompt 内显示、取消清除）；打开 prompt 时动作行保留并全部禁用以免焦点丢失，确认调用 `ExtensionControl.remove`；成功移除行并在列表已排序原位置替换为 `Uninstalled <id>.` 提示（polite status live region）；后端失败保留行、显示通用 `The package could not be uninstalled.` 并保留 prompt 重试。
  - `settings.pluginGuide` 改述安装/升级/卸载；新增 `pluginInstall*`/`pluginUninstall*`/`pluginRemoveFailed`/`pluginCancel`/`pluginCancelLabel` en/zh-CN。
- **测试与截图**：`terminal/SettingsExtensionFixture.tsx` 桩 NSH 后端支持 install（解析测试包字节模拟新建/升级/激活失败/无效包并注册命令）与 uninstall（`com.example.incompatible` 失败）；`kernel/ExtensionControl.test.tsx` 6 项（新增 install 路由/通知/安全模式拒绝/无 loader 拒绝）；`terminal/SettingsExtensionUi.test.tsx` 6 项（新增安装/升级/取消保留上次结果/无效包/安全模式、卸载确认与可访问标签/取消/成功原位提示/失败重试、Android 紧凑布局安装/卸载控件与确认 prompt）；截图 `docs/screenshots/current-settings-plugin.png` 已刷新查看（显示 `Plugin package` 行、`Install package…` 按钮、`demo.host` 行等）。
- **reviewer**：design reviewer 无阻断，9 项中已修 7 项（确认 prompt 保留禁用触发/alert live region/带 id 可访问标签、卸载反馈原位提示、`border-danger bg-card p-3` + danger 触发、错误随取消清除、取消选择保留上次结果、文案去重与行标题改 `Plugin package`、Android 紧凑布局覆盖安装/卸载与截图说明精确化）；#8 卸载失败通用文案在 `app/DESIGN.md` 记为有意收敛（`remove` 返回 boolean），#9 `design_spec.md` §3.4/§10.2 探索稿漂移记为限制（只读设计包不改）；残余：行移除后焦点未显式迁移、深色/NSH 包行未纳入截图、卸载提示保留到下一次安装/卸载操作。code/security reviewer API `unexpected EOF` 中止，人工复核无阻断（字节仅在内存交 NSH、选择器限制、安全模式双重禁用、确认后卸载、错误净化、busy 防重入、夹具不触碰真实文件/凭据）。
- **文档**：`app/DESIGN.md`、`app/README.md`、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md` 已同步。

## 关键决策 / 限制

- 插件管理落在既有设置页 Plugins 组，不交付 `scanline-uiux/src/design_spec.md` §3.4 探索稿；设计包只读，其 §3.4/§10.2 漂移由设计负责人/用户裁决。
- 卸载失败保留通用文案（`ExtensionControl.remove` 返回 boolean，不透传后端详情）；安装失败显示净化后的 loader 详情。
- NSH 包只在启动时 activate 一次：禁用/重载/安全模式回滚后需重启（`ERR_KERNEL_RESTART_REQUIRED`）；界面以重启提示而非假 Enable/Reload 呈现。
- 安全模式与启停状态仅内存；未托管 owner（`core`/demo）保留只读行。
- 真实 `.nshpkg` 验签/落盘/回滚仍由 NSH `Extensions.install` 承担（dev host 无 `updater_config`，测试用注入后端）；`nsh.json` 扩展根公钥为 dev-only 占位（发布前替换）；`updates::extensions_to_run`/`${dataDir}` 对齐与第一方迁移待后续。
- 全局约束：密钥/凭证不入库/不回显；系统命令 argv 数组；不可逆动作先确认（开发期直接提交推送 `main` 已授权）；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案走 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染；page cache 污染只读 fadvise 驱逐后重试。
- 本 session 曾再次遇到链接器缓存问题，按既有办法只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐 `/home/deploy/.cargo/targets/shared-deps` 后重试成功。

## 进度

- **已完成**：特性 29 宿主内核/组合内核/授权审计/扩展管理/UI slot/settings 贡献与持久化/NSH Extensions 磁盘加载、运行期安装卸载、trust.requestRule、terminals.write、安全模式、单包启停与统一控制、插件管理 UI、插件包安装/升级/卸载入口；全部已推送 `main`（HEAD `5e11100`）。
- **待办**：见 `docs/gtd/next-actions.md` 特性 29 后续批次（其余业务命名空间敏感写；NSH Extensions `updates::extensions_to_run` / `${dataDir}` 端到端对齐；第一方功能迁移到公开 API）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 门禁命令：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量。
- reviewer API 偶发 `unexpected EOF` / connection reset；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。
- 工作区有一个未跟踪的既有 `app/ext/scanline-native/rustc-ice-2027-01-01T07_59_04-1945639.txt`，未纳入提交，勿误提交。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；提交推送后工作区仅余上述未跟踪 ICE 文件。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 从 `docs/gtd/next-actions.md` 特性 29 后续批次继续：其余业务命名空间敏感写，或 NSH Extensions `updates::extensions_to_run`/`${dataDir}` 端到端对齐，或第一方功能迁移。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：插件包安装/升级/卸载入口推送后收尾（/handoff save）_
