# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 批 D 第三片：真实 SSH agent 认证 + 安全审查加固，356 项门禁通过；待提交推送 `main`）

## 一句话状态

HEAD 为 `339c8ae`（特性 26 批 D 次片：移动端密钥库 FAB 三源菜单）。本段落地批 D 第三片：**真实 SSH agent 认证**（Rust `SshClient::authenticate_agent` + TS `HostConnector.authenticateAgent` + `workspace.connectHost` 接入，含超时、单身份失败继续、本地化错误与 Rust/UI 测试），并完成 security-reviewer 复核与加固；全量门禁 356 项通过。当前改动待提交推送 `main`。

## 本 session 焦点

- **Rust**：`ext/scanline-native/src/ssh.rs` 新增 `SshClient::authenticate_agent(user)`（Unix `AgentClient::connect_env()` 读 `SSH_AUTH_SOCK`；Windows `connect_named_pipe(\\.\pipe\openssh-ssh-agent)` 失败回退 Pageant；其他平台不可用）；`request_identities()` 后逐一尝试 `authenticate_publickey_with` / `authenticate_certificate_with`（RSA 用服务器支持的 hash）；`AGENT_TIMEOUT = 15s` 覆盖连接与认证；单 identity 签名失败记录错误后继续其余身份；错误 `ssh agent: unavailable: …` / `ssh agent: no identities` / `ssh auth: agent key rejected` / `ssh agent: …`；`ssh_web.rs` 补 stub。Rust 测试 `agent_auth_signs_with_loaded_identity` 用临时目录 `ssh-agent -D -a <sock>` + `ssh-add` 测试密钥（缺工具时跳过，目录 0700），覆盖成功签名、空 agent、不存在 socket、拒绝服务器。
- **TS**：`terminal/hostConnect.ts` `HostConnector.authenticateAgent(username)`；`terminal/workspace.ts` 移除 `agent` 早退，agent 走 host-key 审批后免提示认证，错误映射 `hosts.connectAgentUnavailable` / `connectAgentNoKeys` / `connectAgentRejected` / `connectAgentFailed`；`locales/app.yml` 文案（en + zh-CN，平台中立）+ `hosts.authAgentNote` 去掉「桥接待接入」；`HostConnectFixture` 增加 agent 成功/拒绝/unavailable/no keys/generic failure 主机；`HostConnectUi.test.tsx` 覆盖成功与四种失败映射。
- **审查**：security-reviewer 复核通过（无 High/Medium）；5 条 Low 均已处理（见 changelog）。

## 关键决策 / 限制

- **agent 密钥边界**：私有密钥只在 ssh-agent 内，经 socket 仅传公钥 blob 与签名；app 不读、不存、不回显 agent 私钥；host-key 审批始终在认证之前。
- **密钥库「引用 agent 密钥」**：菜单/组仍为占位（`hosts.agentKeySoon` / `hosts.agentSoon`），但主机/身份选择 `agent` 认证已真实可用。
- **page cache 污染**：复发时用只读 `POSIX_FADV_DONTNEED` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/registry/src`、`~/.cargo/targets/scanline-{b2d7b5cc,native-b2d7b5cc}`、`app/.nsh` 后重试；不删/改共享缓存，不绕过权限拒绝。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；不得修改共享 cgroup 限制、不得 kill/干扰其他项目或会话进程。

## 进度

- **已完成**：批 D 首片（`31d0e75`）、次片（`339c8ae`）、第三片（本段，待提交）；`nsh check` 无 warning、`nsh build`（1.0 MB js / 2.9 MB bytecode / 35 assets）、全量 `nsh test` **356 项（355 通过 + 0 失败 + 1 跳过）**。
- **进行中**：提交并推送批 D 第三片到 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（批 D 剩余：密钥库「引用 agent 密钥」列表/导入、PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机编辑跳转密钥库；特性 29 后续；平台铺开收尾；发布前再议）。

## 阻塞 / 风险 / 环境坑

- **磁盘**：根分区约 **12GB 可用（80%）**；`~/.cargo/targets/shared-deps` 约 5.4GB；勿删共享缓存。
- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless`。
- **agent 测试依赖**：Rust 测试需要 `ssh-agent` / `ssh-add`（当前环境有；缺失时用例打印跳过并返回）。

## 易丢的关键上下文

- **未提交改动**（HEAD `339c8ae`）：`app/ext/scanline-native/src/{ssh,ssh_web}.rs`、`app/terminal/{hostConnect,HostConnectFixture,HostConnectUi.test,workspace}.ts|tsx`、`app/locales/app.yml`、`docs/{changelog,STATUS,gtd/next-actions,handoff/current}.md`、`docs/handoff/snapshots/20261231-2201.md`。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 提交并推送批 D 第三片到 `main`。
2. 批 D 剩余：密钥库「引用 agent 密钥」（Rust `list_agent_keys` + vault `agentKeys` 引用/移除 + 密钥库 agent 组/菜单入口 + 测试）、主机编辑跳转密钥库（保留草稿）、PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 需先定案）、settings 贡献接入、第一方迁移、其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 22:01 · 触发原因：特性 26 批 D 第三片 SSH agent 认证收尾（/handoff save）_
