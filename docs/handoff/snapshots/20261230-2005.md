# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-30（活动栏后续第九批：配置写回基础 `updateKeybarToml` + `saveKeybarConfig` 原子保存；`nsh check`/`nsh build`/`nsh test` 270 项通过，提交推送 `main`；GTK 截图仍因本机 rustc SIGSEGV 未刷新）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与三目标视图、平台铺开首批、Android §7.6 容器与 `[keybar]` 配置、移动命令面板底部 sheet + Web 信任/审计/块历史持久化、特性 29 宿主内核/命令面板/组合内核/业务授权原语/扩展管理/UI slot 与 observe-only 事件，以及八个业务命名空间只读授权接入与本批**配置写回基础**已落地 `main`：

- **配置写回基础（本批）**：`app/settings/config.ts` 导出 `KEYBAR_MAX_KEYS`、新增 `updateKeybarToml(source, keybar)`（仅替换/追加 `[keybar]` 表，保留表外行/注释/其他表/CRLF/BOM，校验 `visible` 与 `keys` 1..12 去重白名单）；`app/settings/runtime.ts` 新增 `ConfigStore` 注入接缝与 `saveKeybarConfig(keybar, options?)`（默认 `<dataDir>/scanline.toml`、并发串行队列、写前解析预检、同目录临时文件 + `rename` 原子写、`lstat` 拒 symlink/非普通文件/超 64 KiB、成功后即时更新 live `appConfig`、错误净化单行）；`app/nsh.json` `capabilities.fs.write` 授权 `${dataDir}`。
- **只读状态命名空间（第八批）**：`terminals.status` / `transports.status` / `ai.status` / `plugins.list`（`NamespaceHost`，默认拒绝+审计，provider 异常/恶意输出安全回退）。
- **授权命名空间（第六/七批）**：`sessions.list`、`blocks.recent`、`trust.rules`、`audit.recent`。
- **测试**：全量 `nsh test` **270 项（269 通过 + 1 跳过 release 延迟基准）**；`nsh build` 646.9 KB js / 1.7 MB bytecode / 25 assets。

## 本 session 焦点

- 活动栏后续第九批配置写回基础（`settings/config.ts`、`settings/runtime.ts`、`nsh.json`、`settings/Config.test.tsx`、`settings/Runtime.test.tsx`、文档与 handoff）；全量门禁；提交推送 `main`。（第八批只读状态命名空间见 `dd95825`。）

## 关键决策 / 限制

- 配置写回只做局部 `[keybar]` 表替换，不重写整文件；写入路径固定默认 `configFilePath()`（测试经 `ConfigStore` 注入），`fs.write` 仅授权 `${dataDir}`；写前解析预检防止保存破坏已损坏配置。
- `saveKeybarConfig` 串行化并发保存避免读-改-写丢更新；原子写使用同目录临时文件 + rename，拒绝符号链接与非普通文件；错误文本去控制字符并截断，不泄漏内部异常细节。
- **仍未做**：键位集编辑器 push 页与设置页页内编辑 UI（写回 API 已具备）；`KEYBAR_KEY_IDS` 仍为 9 键（设计稿 vi 预设需扩展）；物理键盘自动隐藏键位栏、触控手势；Web 远程会话（WebSocket/SSH）；特性 29 业务命名空间写/执行审批链路、NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI/settings 消费/第一方迁移；主机库/密钥库（特性 26）；iOS §7.0。
- **GTK 截图阻塞**：本机 rustc 1.101.0 对非平凡程序确定性 SIGSEGV；`nsh check`/`nsh build`/`nsh test` 不受影响，但 GTK Xvfb 宿主重编失败；`docs/screenshots/` 保留 20 GTK + 1 Web 截图。本批无 UI 渲染改动，未刷新 GTK 截图。未擅自重装工具链。

## 进度

- **已完成**：配置写回基础（提交推送 `main`，第九批）；此前第八批只读状态命名空间（`dd95825`）、第七批 trust/audit（`566005c`）、第六批 sessions/blocks（`219e1d5`）、第五批 UI slot/events（`196da8f`）、扩展管理（`4337984`）；全量门禁；文档同步。
- **进行中**：无。
- **待办**：见 `docs/gtd/next-actions.md`（平台铺开收尾：macOS/zsh、Android APK/真机与未映射细节、Web 远程会话；特性 29 后续：业务命名空间写/执行审批链路、NSH 磁盘加载/`nshpkg`/插件管理 UI、settings 消费、第一方迁移；活动栏后续：设置页编辑 UI、主机库/密钥库特性 26）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`/tmp/nsh-download/release/nsh/bin/nsh`（官方 v0.11.1）；`~/.nsh/bin/nsh` 已损坏未改动；命令需 `export PATH="/tmp/nsh-download/release/nsh/bin:$PATH"` 并先 `. "$HOME/.cargo/env"`。
- **rustc 故障**：本机 rustc 1.101.0 对使用 std 集合等非平凡输入确定性 SIGSEGV；headless runner 用既有产物可跑，重编 GTK 宿主失败。未擅自重装工具链。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；截图才用 `xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless`。测试进程 `process.dataDir === null`。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。

## 易丢的关键上下文

- 本批扩展 `app/settings/config.ts`（`KEYBAR_MAX_KEYS`、`updateKeybarToml`）、`app/settings/runtime.ts`（`ConfigSaveResult`/`ConfigStore`/`SaveConfigOptions`/`saveKeybarConfig`/`writeConfigFileAtomic`/`configSaveTail`）、`app/nsh.json`（`capabilities.fs.write`）。
- 关键 API：`updateKeybarToml(source, keybar)` 纯函数；`saveKeybarConfig(keybar, { store?, path?, apply? }) => Promise<{ ok, error? }>`；`saveKeybarConfig` 默认路径 `configFilePath()`。

## 下一步

1. 平台铺开收尾 · Android §7.6 键位集编辑器 push 页：入口（键位栏长按 / 设置›终端行为「键位集」行）、预设（默认/vi/自定义）、实时预览、键位行移除/添加（上限 12）、保存调用 `saveKeybarConfig`；先定 `KEYBAR_KEY_IDS` 扩展范围（vi 预设需 h/j/k/l 等）并同步解析/MobileKeyBar/keybarSequence 与测试。
2. 特性 29 后续：业务命名空间敏感写/执行操作的审批与信任审计链路、NSH `Extensions` 磁盘加载与 `nshpkg` 安装、settings 贡献接入设置页、插件管理 UI（需先定案设计）、第一方迁移。
3. 其余平台铺开收尾：物理键盘自动隐藏键位栏、触控手势、Web 远程会话（SSH/WebSocket）、macOS/zsh 复核。
4. 活动栏后续：设置页双栏分组与页内编辑 UI（写回 API 已具备）、主机库/密钥库（特性 26）。
5. 环境修复后重跑 GTK 截图 `.visual/Capture.test.tsx` 并打开查看/同步 `docs/screenshots/`。
6. 发布前再议：Windows 真机验收与打包、app id 定案。

_最后更新：2026-12-30 · 触发原因：阶段收尾（配置写回基础完成，/handoff save）_
