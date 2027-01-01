# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 插件 settings 持久化/文案本地化与 security 加固完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29 插件 settings 持久化、贡献文案本地化与 security 加固（`29e784e`、`e48c572`、`1348ae5`、`ac821b0`，已推送 `main`）：插件设置写入 `scanline.toml` 的 `[plugin_settings."<owner>"]` 并在启动/owner 加载时水合，贡献文案支持 locale map 并按 `locale()` 渲染；全量门禁 `nsh check && nsh build && nsh test` 通过（431 项：430 通过 + 0 失败 + 1 跳过 release 延迟基准）。

## 本 session 焦点

- **特性 29 · 插件 settings 持久化与贡献文案本地化**（提交 `29e784e`、`e48c572`、`1348ae5`）：
  - `app/kernel/registry.ts`：`SettingText = string | locale map`、`localizedSettingText`、`onSettingChange`（仅显式写入/删除通知，批量 `disposeOwner` 不触发）。
  - `app/settings/config.ts` / `runtime.ts`：`AppConfig.pluginSettings`、`parseConfigToml` 的 `[plugin_settings."<owner>"]`、`updatePluginSettingToml`、`savePluginSetting`（串行、预检、原子写）。
  - `app/terminal/workspace.ts`：`pluginSettingsStorageFailed`、`pluginSettingSave` 注入接缝、`configure` 调和/迟到 owner 水合、串行保存队列、`flushPluginSettings()`。
  - `app/terminal/SettingsView.tsx`：`PluginSettingRow` 本地化渲染与 `PluginGroup` 存储失败 warning。
  - 测试与视觉：`SettingsContrib.test.tsx` 6 项、`PluginSettingsConfig.test.tsx` 7 项、`PluginSettingsPersist.test.tsx` 4 项、`SettingsPluginUi.test.tsx` 5 项；刷新并查看 `docs/screenshots/current-settings-plugin.png`。
- **security 加固（`ac821b0`）**：security reviewer 无阻断级；修复 `CONTROL_CHARS` 全局正则 `lastIndex` 状态泄漏（拆出非全局 `CONTROL_TEXT`、`setSetting` 拒绝控制/双向/零宽/孤立代理项值）；字符集对齐 `config.ts` `UNSAFE_TEXT`（补 U+061C、U+2066–U+2069）；`hasUnsafeChars`/`cleanText` 处理孤立代理项与截断代理对；`updatePluginSettingToml` 拒绝转义后超 4096 字符行；`configErrorMessage` 清理不可见字符；引导条补充「设置值以明文保存，请勿存放密钥」中英文警示并重拍截图；相关测试补重复净化、bidi、孤立代理项、超长转义与 emoji 往返。
- **reviewer**：design 与 code reviewer 因 API `unexpected EOF` 中止，已人工复核解析状态机/TOML 写入边界/队列与失败路径；security reviewer 已完成并产出结论（无阻断级，发现已修复或登记限制）。

## 关键决策 / 限制

- **持久化格式**：`scanline.toml` 的 `[plugin_settings."<owner>"]`，值为 TOML 字符串（解析兼容 bool 并规范化为 `"true"`/`"false"`）；只持久化显式 kernel 写入，不持久化贡献定义；卸载/激活失败不删除用户值。
- **水合/分歧规则**：kernel 当前值仍等于旧持久化值时跟随外部文件变更/删除；本地分歧保留会话值并排队写回；写失败置 `pluginSettingsStorageFailed` 并保留会话值，下次成功保存清除。
- **文案本地化**：扩展 label/description/placeholder/option label 支持字符串或 1..8 locale map；按 `locale()` 精确/大小写不敏感/基础语言/前缀解析，回退文本。
- **安全已知限制**：`text` 设置值明文写入 `scanline.toml`（暂无 `secret` 类型/掩码，已在引导条警示，后续登记在 GTD）；`hostApi.settings` 沿用显式 `owner` 参数、未绑定调用方身份（跨 owner 写入/卸载后残留待后续收紧）；`updatePluginSettingToml` 转义后超行长会明确失败，设置值仍可能因大量引号/反斜杠无法落盘并显示 warning。
- **插件管理 UI / trusted chip**：设计规格 §3.4 插件管理页不作交付；仍不提供安装/启用/禁用。
- **SFTP / RDP**：SFTP 仅 Upload/Download 双栏中缝；RDP 特性 30 排期待定，保留诚实占位面板。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：特性 26 批 D、特性 29 settings 贡献接入、插件 settings 持久化/文案本地化与 security 加固均已推送 `main`（HEAD `ac821b0`）。
- **待办**：见 `docs/gtd/next-actions.md` —— 特性 29 后续（业务命名空间敏感写/执行审批、settings `secret` 类型与调用方 owner 绑定、NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、管理 UI 待 §3.4 定案、第一方功能迁移）；平台铺开收尾；RDP 排期待用户裁决；发布前事项。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 追加而非替换，输入前先 `app.clear`。
- **安全边界**：owner/key/label/description/placeholder/option/locale tag/设置值均按不可信输入校验（长度、控制/双向/零宽/孤立代理项、TOML 注入、原型污染），写入前 parse 预检与原子写；`locale()` 来自 `nsh`。
- **reviewer API 怪癖**：design/code reviewer 连续 API `unexpected EOF` 中止；若再次中止按既有做法人工复核并如实记录。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；本 handoff 提交后工作区干净。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑任何文件。

## 下一步

1. 按 `docs/gtd/next-actions.md` 推进特性 29 后续批次：优先业务命名空间敏感写/执行审批，或 settings 安全收紧（`secret` 类型/调用方 owner 绑定），或 NSH `Extensions` 磁盘加载（需查证 NSH API 与 `nshpkg`）。
2. 平台铺开收尾与发布前事项按 GTD 顺序处理；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：特性 29 security 加固与推送后收尾（/handoff save）_
