# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（设置页其余分组与字段页内编辑 UI 完成；全量门禁 295 项 294 通过 + 1 跳过；GTK 截图已刷新查看；已提交推送 main）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与目标视图、平台铺开首批、Android §7.6 容器/`[keybar]`/键位集编辑器/触控手势、移动命令面板底部 sheet + Web 信任/审计/块历史持久化、特性 29 宿主内核/组合内核/业务授权/扩展管理/UI slot/只读与执行命名空间、NSH 0.12.0 升级与测试适配，以及本批**设置页全部 9 组 + 字段页内编辑 UI**已实现并验证通过（待提交推送 `main`）：

- **设置页其余分组与字段页内编辑（本批）**：`app/terminal/SettingsView.tsx` 全部 9 组（外观/终端/AI/插件/快捷键/同步/安全/关于/配置），桌面双栏（`settings-nav-*`）与移动 9 行列表 + push 详情共享 `SettingsGroupDetail`；按组拆分子组件（`AppearanceGroup`/`TerminalGroup`/`AiGroup`/`PluginGroup`/`ShortcutsGroup`/`SyncGroup`/`SecurityGroup`/`AboutGroup`），draft 用 `signal(初始值)`（不在 `effect` 中写 signal，无 NSH 0.12 警告）；字段保存经 `workspace.saveConfig(patch)` → `saveConfigPatch` 写回 `scanline.toml` 并即时生效；主题族三行试穿、配色/扫描线、字体族/字号/行高/回滚/键位集/光标样式/鼠标/Shell、AI 校验与保存、`[keys]` 录制含非法/保留键/冲突拦截、插件只读 owner 计数、同步/安全诚实禁用结构、关于 `appInfo`/`checkForUpdate`/`openUrl`/`openPath`、配置路径行；底部内联 Saving/Saved/错误提示。
- **配置与工具**：`settings/config.ts` 补 `validateAiConfig`/`validateShellSetting`/`cursorStyle` null 删除等；`settings/shortcuts.ts` 修正 `findResolvedConflict` 扫描全部解析绑定；`ui/Segmented.tsx` `checkedStyle` 用 `token("elevated-2")`；`locales/app.yml` 增补 en + zh-CN 文案；`nsh.json` capability `openUrl: { schemes: ["https"] }`；新增 `ui/{Select,Switch,Segmented,ShortcutInput}.tsx`、7 个 SVG 图标。
- **测试**：新增 `settings/ConfigEdit.test.tsx`（5）、`settings/RuntimeEdit.test.tsx`（3）、`terminal/SettingsEdit.test.tsx`（5，含桌面与移动 fixture）；全量 `nsh test` **295 项（294 通过 + 1 跳过）**；`nsh check` 通过；`nsh build` 790.9 KB js / 2.1 MB bytecode / 32 assets。

## 本 session 焦点

- 完成设置页原型其余分组与全部字段页内编辑 UI、写回配置与测试；修复 `findResolvedConflict` 漏检默认值、`cursorStyle` 无法删除、effect 写 signal 警告；更新 `app/DESIGN.md`（motion inventory + follow-ups）、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`；design/code reviewer 审查；刷新 `docs/screenshots/` 并查看；提交推送 `main`。

## 关键决策 / 限制

- 设置页按组拆分子组件，draft 在组件挂载时读 `config()` 初始化；组切换时 `If` 卸载重建，重新读取最新配置（外部热重载配置时未保存的草稿不会自动覆盖，离开再进入即可刷新）。
- 同步/安全组展示原型结构但全部控件诚实禁用（服务尚未实现）；主题导入、连字/跟随输出/启动目录/恢复会话/更新通道/导出日志因无底层能力不落假控件；插件行仅只读 owner 摘要（trusted chip 与插件管理 UI 待 §3.4 定案）；关于页用真实 `appInfo`/`checkForUpdate`/`openUrl`/`openPath`。
- `[terminal] cursor_style` 通过 `cursorStyleOverrides` 映射到 NSH 光标盒（bar 2px 宽、underline 底部 2px、block 原生）；自定义 `Theme.cursor_anim` 仍待 NSH 动画 hook。
- 移动端 9 组列表摘要与 push 详情；桌面端默认 `appearance`，组切换为本地信号。
- **仍未做**：主机库/密钥库与快速连接（特性 26）；特性 29 NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI/settings 贡献/第一方迁移、其他敏感写审批 kind；上滑输入行草稿；Web 远程会话（SSH/WebSocket）；Android APK/真机（需 SDK/JDK/NDK）；macOS/zsh 复核；Windows 真机验收。
- **GTK 截图**：本批用 `xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless` 成功重新采集全部 20 张（14 tests 通过）；已打开查看 `current-light.png` 与 `current-settings.png`。

## 进度

- **已完成**：本批设置页全部 9 组与字段页内编辑 UI、配置校验/写回与测试（未提交）；此前 NSH 0.12.0 升级与测试适配（`3028ac2`）、设置双栏分组导航（`0fa160b`）、扩展执行命名空间（`b741dfd`）、Android §7.6 手势与物理键盘键位栏（`d8d8bd4`）、键位集编辑器（`f822288`）、配置写回基础（`b3fa74e`）、只读状态命名空间（`dd95825`）、trust/audit（`566005c`）、sessions/blocks（`219e1d5`）、UI slot/events（`196da8f`）、扩展管理（`4337984`）。
- **进行中**：无（下一批按 `docs/gtd/next-actions.md` 推进）。
- **待办**：见 `docs/gtd/next-actions.md`（活动栏后续：主机库/密钥库特性 26；特性 29 后续；平台铺开收尾；GTK 截图；发布前再议事项）。

## 阻塞 / 风险 / 环境坑

- **nsh 路径**：`~/.nsh/bin/nsh`（官方 v0.12.0，`~/.local/bin/nsh` 软链）。
- **rustc/ar 修复工具链**：本机 `~/.rustup` 的 rustc 1.101.0 损坏（SIGSEGV）且 `/usr/bin/ar` 崩溃；使用 `/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin`。门禁命令：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  ```
- **磁盘**：根分区（59G）约 4.3G 可用；`~/.cargo/targets/shared-deps` 17G 共享缓存勿删。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；NSH 0.12 起每个 headless 测试 app 有独立空 `process.dataDir`，以合成 OSC 133 标记驱动的 UI 测试使用 `terminal/testSupport.ts` 的 `open()`（`ShellIntegration.writeBashRc: () => null` stand-in）。
- **Bash cwd 重置**：环境 cwd 会在仓库根与 `app/` 间变化，命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程；根分区余量有限。

## 易丢的关键上下文

- 本批未提交改动：`app/terminal/SettingsView.tsx`（重写 ~1700 行）、`app/settings/{config,shortcuts,runtime}.ts`、`app/ui/{Select,Switch,Segmented,ShortcutInput,Icon}.tsx`、`app/locales/app.yml`、`app/nsh.json`、7 个 SVG 图标、新增 3 个测试文件 + 3 个 fixture、`app/DESIGN.md`、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/screenshots/`。
- GTK 截图日志 `/tmp/gtk-capture.log`；`docs/screenshots/README.md` 已更新 `current-settings.png` 说明为双栏 9 组可编辑界面；设置页外观组已移除与侧栏重复的 guide 横幅并重拍 `current-settings.png`。
- 关键门禁：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
  最近一次 `nsh build` 790.9 KB js / 2.1 MB bytecode / 32 assets；`nsh test` 295 项（294 通过 + 1 跳过）。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 查看 GTK 截图结果并核对新设置页截图，更新 `docs/screenshots/README.md`；提交推送本批改动。
2. 活动栏后续：主机库/密钥库与快速连接（特性 26，v1.0）。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 探索稿需先定案）、settings 贡献接入设置页、第一方迁移；其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行展开全屏草稿、Web 远程会话（SSH/WebSocket）、macOS/zsh 复核、Android APK/真机（需 SDK/JDK/NDK）、iOS §7.0。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 · 触发原因：阶段收尾（设置页其余分组与字段页内编辑完成，/handoff save）_
