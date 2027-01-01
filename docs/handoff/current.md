# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 settings 贡献接入设置页完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29 settings 贡献切片（`be876bd`，已推送 `main`）：插件可声明 toggle/select/text 设置并由宿主设置页 Plugins 组的 `Plugin settings` 分组读写（仅会话内存，不写 `scanline.toml`）；工作区干净，全量门禁 `nsh check && nsh build && nsh test` 通过（416 项：415 通过 + 0 失败 + 1 跳过 release 延迟基准）。

## 本 session 焦点

- **特性 29 · settings 贡献接入设置页**（提交 `b877c54`、`b9884e0`、`be876bd`）：
  - `app/kernel/registry.ts`：`SettingDef`/`SettingDefInfo`、`SettingKind`（toggle/text/select）、`registerSetting`/`listSettingDefs`/`resolveSettingValue`、`setting-contrib` 注册类型与 `dispose`/trusted `replace` 回滚、`disposeOwner(..., { keepSettings: true })` 保留值回滚定义、配额（每 owner 32、总计 128、label 80/description 200/placeholder 80/option value 64/option label 60/options 8）、`snapshot().settingDefs`。
  - `app/kernel/hostApi.ts`：`ExtensionApi.settings.register(owner, def, options)`。
  - `app/terminal/workspace.ts`：`pluginRevision` signal，内核变更时递增供视图重读贡献。
  - `app/terminal/SettingsView.tsx`：`PluginGroup` 在 owner 摘要（含 `N settings` 计数）后渲染 `Plugin settings` 分组与 `PluginSettingRow`（toggle→Switch、select→Select、text→TextField + Apply；`draftFor`/`editing`/`errorAt` 处理陈旧草稿与错误清理；未改动禁用 Apply；错误 hint 用 `text-danger-text`；移动端 180px 文本框、`TextField size="lg"`、`Button compactTouch`）。
  - `app/locales/app.yml`：引导条诚实说明「贡献设置仅本次会话生效、尚未写入 scanline.toml、当前版本不支持安装/启用/禁用插件」；新增插件设置分组/提示/Apply/错误 en + zh-CN。
  - 测试：`app/kernel/SettingsContrib.test.tsx` 4 项、`app/terminal/SettingsPluginUi.test.tsx` 3 项（含 Android 布局）。
  - 视觉：`app/.visual/PluginSettingsApp.tsx` + `Capture.test.tsx` 用例生成 `docs/screenshots/current-settings-plugin.png`（GTK 36 张 + Web 1 张 = 37 张，已查看）。
  - reviewer：design 已复核并修复（诚实文案、danger token、Apply 禁用态与可访问名、移动端触控、陈旧草稿、DESIGN/README/STATUS 同步）；security/code reviewer 连续 API `unexpected EOF` 中止，已人工复核加固（text 控制字符回退默认、`hasOwner` 防卸载瞬间抛错、`checkOwnerLimit(exclude)` 使替换自身不占配额）并记录于 STATUS/changelog。
  - 文档：`app/DESIGN.md`、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md` 已同步。

## 关键决策 / 限制

- **settings 值存储**：当前仅 kernel 内存命名空间，不写 `scanline.toml`；持久化（宿主命名空间映射）与贡献文案本地化 hook 留待后续。
- **插件管理 UI / trusted chip**：设计规格 §3.4 插件管理页不作交付，未信任 owner 无 trusted chip；当前统一 `Plugin settings` 组，不做 `settings_sections` 分节。
- **SFTP 范围**：Upload/Download 与双栏中缝传输，无拖拽；RDP 特性 30 排期待定，保留诚实占位面板。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：特性 26 批 D 第一至第十片、特性 29 settings 贡献接入设置页均已推送 `main`（HEAD `be876bd`）。
- **待办**：见 `docs/gtd/next-actions.md` —— 特性 29 后续批次（业务命名空间敏感写/执行审批、NSH `Extensions` 磁盘加载与 `${dataDir}`、`nshpkg` 签名安装/升级回滚、插件管理 UI 需先定案 §3.4、settings 持久化与本地化、第一方迁移）；平台铺开收尾（macOS/zsh 复核、Android APK/真机与 §7.6 细节、Web 远程会话）；RDP 排期（非 v1.0 强制）等待用户裁决；发布前再议（Windows 真机验收/打包、app id 占位）。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined（`Map.has` 为 true），避免超长 Map 键；`app.type` 追加而非替换，输入前先 `app.clear`。
- **安全边界**：settings 贡献文案/选项作为数据渲染并做长度与控制字符校验，不执行扩展代码。

## 易丢的关键上下文

- 工作区干净，无未提交改动；提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑任何文件。

## 下一步

1. 按 `docs/gtd/next-actions.md` 推进特性 29 后续批次：优先插件 settings 持久化（宿主命名空间 / `scanline.toml`）或业务命名空间敏感写/执行审批接入信任审计链路；NSH `Extensions` 磁盘加载需先查证 NSH 当前 API 与 `nshpkg` 能力。
2. 平台铺开收尾与发布前事项按 GTD 顺序处理；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：特性 29 settings 贡献推送后收尾（/handoff save）_
