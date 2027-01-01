# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 settings 安全收紧：`secret` 类型、owner 绑定与 reviewer 加固完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「settings 安全收紧」（`3da0cbb`，已推送 `main`）：扩展模块获得 owner 绑定的 `ExtensionApi`（`PluginHost.apiFor`），`secret` 设置类型只写内存、不落盘不回显；code reviewer 的 5 项发现已修（水合来源记录与安全清理）。全量门禁 `nsh check && nsh build && nsh test` 通过（437 项：436 通过 + 0 失败 + 1 跳过 release 延迟基准）。

## 本 session 焦点

- **特性 29 · settings 安全收紧（`3da0cbb`）**：
  - `app/kernel/hostApi.ts` / `app/kernel/manager.ts`：`createExtensionApi(..., boundOwner?)` 对所有带 owner 的 API 先校验（`ERR_KERNEL_DENIED`），`PluginHost.apiFor(owner)` 校验 owner id 并返回绑定 facade，`ExtensionManager.start` 使用 `apiFor(id)`；共享 `host.api` 保留给宿主/测试。
  - `app/kernel/registry.ts`：`SettingKind` 增加 `secret`（placeholder/default 校验、`isSecretSetting(owner, key)`）。
  - `app/terminal/workspace.ts`：`hydratedPluginSettings` 记录本轮真正从 `scanline.toml` 水合的值；`scrubHydratedSecrets` 仅清理仍等于来源记录且已被声明为 secret 的值，并从内存文件镜像移除秘密键（不改写文件）；hydrate/reconcile/save 跳过 secret；保存任务执行体内与写入后复查 `isSecretSetting`（阻止 set-before-register 落盘）；显式写入清除来源记录。
  - `app/terminal/SettingsView.tsx`：secret 行使用 `TextField masked`，始终不回显、Apply 后清空，hint 追加仅内存说明；`valueEpoch` 防止外部写入后的陈旧草稿在值回退时复燃。
  - `app/locales/app.yml`：引导条更新（明文提示 + 凭据用 secret）；新增 `pluginSecretPlaceholder` / `pluginSecretHint` en/zh-CN。
  - 夹具/视觉：`SettingsPluginFixture.tsx`、`.visual/PluginSettingsApp.tsx` 加 secret 行；刷新并查看 `docs/screenshots/current-settings-plugin.png`。
  - 测试新增 6 项与 UI 陈旧草稿断言（`ExtensionManager` 1、`SettingsContrib` 1、`PluginSettingsPersist` 3、`SettingsPluginUi` 1 + 断言）。
- **reviewer**：security 与 design reviewer 因 API `unexpected EOF` 中止，已人工复核 owner 绑定覆盖、secret 掩码/文案/引导条与视觉；code reviewer 无阻断级，5 项已修并复测（来源记录 scrub 不误删同值 secret、保存任务复查、reconcile 过期清理、内存文件镜像清理、UI 值 epoch 防复燃）。

## 关键决策 / 限制

- **持久化格式**：`scanline.toml` 的 `[plugin_settings."<owner>"]`，值为 TOML 字符串；只持久化显式 kernel 写入，不持久化贡献定义；卸载/激活失败不删除用户值。
- **水合/分歧规则**：kernel 当前值仍等于旧持久化值时跟随外部文件变更/删除；本地分歧保留会话值并排队写回；写失败置 `pluginSettingsStorageFailed` 并保留会话值，下次成功保存清除；来源记录只用于识别「来自文件的真实水合值」，显式写入即清除。
- **secret 规则**：仅会话内存，不写入 `scanline.toml`、不按定义水合；晚注册 secret 时若当前值仍是来源记录中的水合值则清除，并删除内存文件镜像（磁盘文件保留）；秘密字段掩码、不回显、Apply 后清空。已知限制：晚注册前短暂文字定义窗口仍可能读到磁盘旧值（测试覆盖）；`scanline.toml` 既有同名明文不自动删除；无 vault 后端/跨重启存储。
- **owner 绑定范围**：通过 `apiFor`/`ExtensionManager` 激活的模块受绑定；`PluginHost.api` 仍为宿主受信任表面，新激活路径须走 `apiFor`。
- **文案本地化**：扩展 label/description/placeholder/option label 支持字符串或 1..8 locale map；按 `locale()` 解析，回退文本。
- **插件管理 UI / trusted chip**：设计规格 §3.4 插件管理页不作交付；仍不提供安装/启用/禁用。
- **SFTP / RDP**：SFTP 真实实现已交付（单/双栏、队列、冲突、移动端）；RDP 特性 30 排期待定，保留诚实占位面板。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：特性 26 批 D、特性 29 settings 贡献接入、持久化/文案本地化、security 加固、settings 安全收紧均已推送 `main`（HEAD `3da0cbb`）。
- **待办**：见 `docs/gtd/next-actions.md` —— 特性 29 后续（业务命名空间敏感写/执行审批接入信任审计、NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、管理 UI 待 §3.4 定案、第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机与 §7.6 细节、Web 远程会话）；RDP 排期待用户裁决；发布前事项。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 追加而非替换，输入前先 `app.clear`；`registerSetting` 返回幂等 disposer，重复注册需先 dispose 或 `{ replace: true }`。
- **安全边界**：owner/key/label/description/placeholder/option/locale tag/设置值均按不可信输入校验（长度、控制/双向/零宽/孤立代理项、TOML 注入、原型污染），写入前 parse 预检与原子写；`locale()` 来自 `nsh`。
- **reviewer API 怪癖**：design/code/security reviewer 频繁因 API `unexpected EOF` 中止（本批 security/design 中止、code 成功）；中止时人工复核并在 changelog 如实记录。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；本 handoff 提交后工作区干净。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑任何文件。

## 下一步

1. 按 `docs/gtd/next-actions.md` 推进特性 29 后续批次：优先业务命名空间敏感写/执行操作接入审批与信任审计，或 NSH `Extensions` 磁盘加载（需先查证 NSH 0.12 API 与 `nshpkg`）与 `nshpkg` 签名安装/升级回滚。
2. 平台铺开收尾与发布前事项按 GTD 顺序处理；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：特性 29 settings 安全收紧推送后收尾（/handoff save）_
