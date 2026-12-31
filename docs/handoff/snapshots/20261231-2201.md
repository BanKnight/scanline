# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 批 D：首片已推送 `31d0e75`；次片移动端密钥库 FAB 三源菜单待提交推送 `main`）

## 一句话状态

HEAD 为 `31d0e75`（特性 26 批 D 首片：单密钥文件导入 + 删除主机清理 `known_hosts`，352 项门禁通过）。本段补齐移动端密钥库 FAB 三源菜单（生成新密钥 / 导入密钥文件 / 新建身份 / agent key 禁用占位），全量门禁 352 项通过，待提交推送后继续批 D 剩余项（agent 认证桥接为下一项）。

## 本 session 焦点

- **批 D 次片（移动端）**：`terminal/HostsView.tsx` 移动 FAB 按 tab 分流——Hosts 直接 `openHostEdit(null)`；Keys 打开 `Menu`（`placement="top" align="end"`，trigger 为 52px FAB `View`，`testID="hosts-fab"`，label `hosts.addMenu`="Add"），项：`hosts-mobile-menu-generate-key`（`openKeygen`）、`hosts-mobile-menu-import-key`（`openImportKey`）、`hosts-mobile-menu-new-identity`（`openIdentityEdit(null)`）、`hosts-mobile-menu-agent-key`（disabled）。对齐设计规格 §6.2（移动 FAB = 新建主机/导入密钥）与 `sessions-hosts-keys.html` 三源菜单。
- **测试**：`terminal/HostsUi.test.tsx` 移动端用例覆盖 FAB label `Add`、agent key disabled、生成 push → back、导入 push → title `Import key` → back、Android 系统返回。
- **文档**：`app/DESIGN.md` 更新 `Mobile hosts / keys` motion inventory（Menu popup transition）；`docs/changelog.md`/`STATUS.md`/`gtd/next-actions.md` 同步。

## 关键决策 / 限制

- **私钥边界**：导入页私钥文本只存局部变量 `pickedPrivateKey`，不进 signal、不渲染，取消/失败/成功清理；仅加密入库。
- **删除主机联动**：`known_hosts` 只在无任何剩余主机引用（归一化地址 + 端口）时清理。
- **page cache 污染**：仍可能复发（表现为链接 ELF 错误、rustc ICE、测试 runner 退出 SIGSEGV）；只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/registry/src`、`~/.cargo/targets/scanline-{b2d7b5cc,native-b2d7b5cc}`、`app/.nsh` 后重试；不要删/改共享缓存，不要绕过权限拒绝。
- **截图夹具**：`.visual/HostsApp.tsx` 使用确定性种子与 fake `SshSource`，不得读取真实 `~/.ssh` 或密钥。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；不得修改共享 cgroup 限制、不得 kill/干扰其他项目或会话进程。

## 进度

- **已完成**：批 D 首片（`31d0e75`）；批 D 次片移动端菜单代码/测试/文档，全量门禁 `nsh check` + `nsh build`（1.0 MB js / 2.9 MB bytecode / 35 assets）+ `nsh test` **352 项（351 通过 + 0 失败 + 1 跳过）**。
- **进行中**：提交并推送批 D 次片到 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（批 D 剩余：agent 认证桥接、PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机编辑跳转密钥库、主机密钥/凭据浮层截图；特性 29 后续；平台铺开收尾；发布前再议）。

## 阻塞 / 风险 / 环境坑

- **磁盘**：根分区（59G）约 **12GB 可用（80%）**；`~/.cargo/targets/shared-deps` 约 5.4GB（每 crate 保留最近 2 份）；勿删共享缓存。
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
- **agent 认证评估**：`russh 0.67.1` 的 `keys::agent::client::AgentClient` 非 feature-gated；Unix `AgentClient::connect_env()`（`SSH_AUTH_SOCK`）/ `connect_uds`，Windows `connect_named_pipe` / `connect_pageant`；`request_identities()` 返回 `Vec<AgentIdentity>`；`Handle::authenticate_publickey_with(user, key, hash_alg, &mut signer)` 支持 `AgentIdentity` 签名（`auth::Signer`）。`ext/scanline-native/src/ssh.rs` 已有 `background(...)` + `SshClient::authenticate_key/password` 模式；TS `HostConnector` 需加 `authenticateAgent(username)`；`workspace.connectHost` 对 `auth === "agent"` 当前报 `hosts.connectAgentUnavailable`。

## 易丢的关键上下文

- **未提交改动**（HEAD `31d0e75`）：`app/terminal/HostsView.tsx`、`app/terminal/HostsUi.test.tsx`、`app/DESIGN.md`、`docs/changelog.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、`docs/handoff/snapshots/20261231-2132.md`。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 提交并推送批 D 次片到 `main`。
2. 批 D 剩余：agent 认证桥接（Rust `SshClient::authenticate_agent` + `AgentClient`，TS `HostConnector`/`NativeHostConnector`/`workspace.connectHost` 接入与测试）、PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机编辑跳转密钥库、主机密钥/凭据浮层截图。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 需先定案）、settings 贡献接入、第一方迁移、其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 21:32 · 触发原因：特性 26 批 D 次片移动端菜单收尾（/handoff save）_
