# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 批 D 首片：删除主机联动清理 `known_hosts` + 单密钥文件导入；共享依赖缓存清理释放 12.51GB；全量门禁 352 项通过；新增 GTK 截图 `current-import-key.png`；本次改动待提交推送 `main`）

## 一句话状态

HEAD 为 `7049d54`（GTK 截图恢复与特性 26 主机/密钥库截图补拍）。本 session 落地特性 26 批 D 首片：**删除主机时联动清理不再被引用的 `known_hosts`**、**密钥库单密钥文件导入**（系统 `Picker.pickFiles` → OpenSSH 私钥解析/预览/命名 → AES-GCM 加密入库 → 跳转密钥详情），补拍 `current-import-key.png`；按用户授权清理 `shared-deps` 冗余旧 hash 缓存释放 12.51GB；全量门禁通过。本次改动待提交推送 `main`。

## 本 session 焦点

- **批 D 首片**：`vault/knownHosts.ts` `pruneUnusedKnownHosts` + `store.deleteHost` 联动裁剪（按归一化地址+端口）；`nsh.json` 启用 `capabilities.picker`；`vault/sshImport.ts` `keyNameFromFile`；`vault/sshKey.ts` `SshKeyImportError`/`classifySshKeyImportError`；`vault/store.ts` `importKey`（128 KiB 上限、指纹去重、`nameTaken`、加密入库 `source: "imported"`）；`terminal/ImportKeyPage.tsx` 新 push 页；`HostsView` 密钥 `＋` 菜单启用导入密钥（agent key 仍禁用）、`workspace.importKeyOpen` push 栈、`MobileAppBar`/`TerminalScreen` 返回与 Esc 门控；`locales/app.yml` en/zh-CN 文案；`HostsUi.test.tsx` 新增 UI 流程；`DESIGN.md` motion inventory 与说明同步。
- **截图**：`.visual/Capture.test.tsx` 新增 `refreshes docs/screenshots/current-import-key.png`（`app.onPick` 注入运行时生成的 ed25519 测试私钥，仓库不含私钥）；`--filter "import-key"` 1 passed（14.5s），单张 Read 核对；现 17 项采集覆盖 27 张 GTK + 1 张 Web = 28 张。初版页面误用 `hosts.nameSection`（"Name and passphrase"）已改专用 `hosts.importKeyDetails`（Key details / 密钥信息）并重拍。
- **磁盘清理（用户授权）**：`~/.cargo/targets/shared-deps/debug/build` 每 crate 多份 hash 版本（nsh-core 21、nsh-base 11 等，共 17.96GB）→ 每 crate 保留最近使用 2 份，删 2166 个旧目录，释放 12.51GB（根分区 60MB → 12GB 可用，79%）；未动共享 cgroup 限制。清理后一次 `nsh test` 退出 SIGSEGV（用例全过之后），只读 `POSIX_FADV_DONTNEED` 驱逐页缓存后恢复。

## 关键决策 / 限制

- **私钥边界**：导入页私钥文本只存局部变量 `pickedPrivateKey`，不进 signal、不渲染，取消/失败/成功清理；仅加密入库；`importSshPrivateKey` 拒绝加密私钥与未知密钥类型；`"not a key"` 归 `unsupported`，带 PEM 头但坏 base64 归 `invalid`（store 映射 `keyInvalid`）。
- **删除主机联动**：`known_hosts` 只在无任何剩余主机引用（归一化地址 + 端口）时清理；共享地址仍保留。
- **page cache 污染**：仍可能复发（表现为链接 ELF 错误、rustc ICE、测试 runner 退出 SIGSEGV）；只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/registry/src`、`~/.cargo/targets/scanline-{b2d7b5cc,native-b2d7b5cc}`、`app/.nsh` 后重试；不要删/改共享缓存，不要绕过权限拒绝。
- **截图夹具**：`.visual/HostsApp.tsx` 使用确定性种子与 fake `SshSource`，不得读取真实 `~/.ssh` 或密钥；`current-import-key.png` 用运行时测试密钥采集。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；不得修改共享 cgroup 限制、不得 kill/干扰其他项目或会话进程。

## 进度

- **已完成**：批 D 首片代码/测试/截图/文档；`nsh check` 通过、`nsh build` 通过（1.0 MB js / 2.9 MB bytecode / 35 assets）、全量 `nsh test` **352 项（351 通过 + 0 失败 + 1 跳过）**（含 Rust 33 通过 + 1 跳过）。
- **进行中**：检查 `git status` / `git diff` 后提交并推送 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（批 D 剩余：agent 认证桥接、PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机编辑跳转密钥库、移动端单密钥导入入口、主机密钥/凭据浮层截图；特性 29 后续；平台铺开收尾；发布前再议）。

## 阻塞 / 风险 / 环境坑

- **磁盘**：根分区（59G）约 **12GB 可用（80%）**；`~/.cargo/targets/shared-deps` 清理后约 5.4GB（每 crate 保留最近 2 份）；勿删共享缓存。若再次不足，可继续按最新使用时间清理 shared-deps 旧 hash 或已授权的可重建产物，避免删共享缓存/绕过权限。
- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app
  . "$HOME/.cargo/env"
  xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" \
    nsh test .visual/Capture.test.tsx --target linux --headless
  ```
  单张用例追加 `--filter "<名称>"`（新图 `--filter "import-key"`）。
- **其他**：`~/.nsh/bin/nsh` v0.12.0（`~/.local/bin/nsh` 软链）；Web 浏览器用 `chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell`；Bash cwd 会重置，命令用显式 `cd`/绝对路径；合成 OSC 133 UI 测试用 `terminal/testSupport.ts` 的 `open()`。

## 易丢的关键上下文

- **未提交改动**（HEAD `7049d54`）：
  - `app/terminal/ImportKeyPage.tsx`（新）
  - `app/nsh.json`、`app/locales/app.yml`、`app/terminal/{HostsView,MobileAppBar,TerminalScreen,workspace}.tsx|ts`、`app/vault/{knownHosts,sshImport,sshKey,store}.ts`、测试 `app/vault/{knownHosts,store}.test.ts`、`app/terminal/HostsUi.test.tsx`
  - `app/DESIGN.md`、`app/.visual/Capture.test.tsx`
  - `docs/screenshots/current-import-key.png`（新）、`docs/screenshots/README.md`
  - `docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、`docs/handoff/snapshots/20261231-2120.md`
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 检查 `git status --short` / `git diff --stat`，提交并推送本次改动到 `main`。
2. 批 D 剩余：agent 认证桥接（Rust ssh.rs + `connectAgentUnavailable`）、PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机编辑跳转密钥库、移动端单密钥导入入口、主机密钥/凭据浮层截图。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 需先定案）、settings 贡献接入、第一方迁移、其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 21:20 · 触发原因：特性 26 批 D 首片收尾与共享依赖缓存清理（/handoff save）_
