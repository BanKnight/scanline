# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 批 D 第五片：主机编辑跳转密钥库保留草稿，361 项门禁通过；待提交推送 `main`）

## 一句话状态

HEAD 为 `73e962a`（特性 26 批 D 第四片：密钥库引用 agent 密钥）。本段落地批 D 第五片：**主机编辑跳转密钥库（保留草稿）**（`workspace.ts` `HostEditDraft`/`keyLibraryReturn`/`openKeyLibraryFromHostEdit`/`returnToHostEdit`、`HostEditPage` 草稿恢复与跳转入口、密钥库/agent 页返回横幅、草稿往返测试、`DESIGN.md`/文档同步、刷新 `current-host-edit.png`）；全量门禁 361 项通过。当前改动待提交推送 `main`。

## 本 session 焦点

- **Rust**：`ext/scanline-native/src/ssh.rs` 新增 `json_escape`、`do_list_agent_keys`/`list_agent_keys_with`/`#[class] list_agent_keys()`（Unix `connect_env` / Windows named pipe + Pageant / 15s 超时，仅返回 `label`/`algorithm`/`fingerprint` JSON，私钥不出 agent）；`ssh_web.rs` 补 stub；Rust 测试 `agent_auth_signs_with_loaded_identity` 增加 listing 断言（label/指纹、空 `[]`、不存在 socket 报错前缀）。
- **TS / Vault**：`vault/agentKeys.ts`（`liveAgentKey`、`parseAgentKeys`、`AgentKeySource`、`NATIVE_AGENT_KEY_SOURCE`）；`vault/store.ts` 新增 `addAgentKey`（去控制字符、`isHostKeyFingerprint` 校验、按指纹去重、100 条上限）与 `removeAgentKey`；`workspace.ts` 增加 `agentKeySource`、`agentKeysOpen`、`openAgentKeys`/`closeAgentKeys`、`closeHostsPush` 分支与互斥清理。
- **UI**：`terminal/AgentKeysPage.tsx`（本机 agent 公钥列表、单条/全部引用、已登记区移除、Rescan、诚实错误态；从主机表单进入时显示返回主机横幅）；`HostsView.tsx` 桌面/移动 `＋` 菜单启用 `hosts.agentKey`，密钥库 agent 组卡可点击，跳转后显示返回主机横幅；`HostEditPage.tsx` 从 `draft` 恢复表单，密钥选择旁「打开密钥库」与 agent 认证行「引用 agent 密钥」；`locales/app.yml` 跳转/返回文案。
- **测试/截图**：`HostsUi.test.tsx` 新增草稿往返用例（原 agent keys 用例保持），全量 **361 项**；刷新 `current-host-edit.png`（重新采集 hosts/host-edit/keys/key-detail）。

## 关键决策 / 限制

- **agent 密钥边界**：私有密钥只在 ssh-agent 内，经 socket 仅传公钥 blob 与签名；app 不读、不存、不回显 agent 私钥；`addAgentKey` 只存 label + fingerprint；host-key 审批始终在认证之前。
- **agent key 引用语义**：引用登记仅用于密钥库展示/计数与后续宿主选择；实际连接仍走 `agent` 认证（`authenticate_agent`）。
- **page cache 污染**：复发时用只读 `POSIX_FADV_DONTNEED` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/registry/src`、`~/.cargo/targets/scanline-{b2d7b5cc,native-b2d7b5cc}`、`app/.nsh` 后重试；不删/改共享缓存，不绕过权限拒绝。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；不得修改共享 cgroup 限制、不得 kill/干扰其他项目或会话进程。

## 进度

- **已完成**：批 D 首片（`31d0e75`）、次片（`339c8ae`）、第三片（`471cada`）、第四片（`73e962a`）、第五片（本段，待提交）；`nsh check` 无 warning、`nsh build`（1.0 MB js / 3.0 MB bytecode / 35 assets）、全量 `nsh test` **361 项（360 通过 + 0 失败 + 1 跳过）**；GTK `current-hosts/host-edit/keys/key-detail` 截图通过。
- **进行中**：提交并推送批 D 第五片到 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（批 D 剩余：PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机密钥/凭据浮层截图；特性 29 后续；平台铺开收尾；发布前再议）。

## 阻塞 / 风险 / 环境坑

- **磁盘**：根分区约 12GB 可用；`~/.cargo/targets/shared-deps` 约 5.4GB；勿删共享缓存。
- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "current-agent-keys"`。

## 易丢的关键上下文

- **未提交改动**（HEAD `73e962a`）：`app/terminal/{workspace,HostEditPage,HostsView,AgentKeysPage,HostsUi.test}.tsx|ts`、`app/locales/app.yml`、`app/DESIGN.md`、`docs/{STATUS,changelog,gtd/next-actions,handoff/current}.md`、`docs/screenshots/current-{hosts,host-edit,keys,key-detail}.png`、`docs/handoff/snapshots/20261231-2222.md`。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 提交并推送批 D 第五片到 `main`。
2. 批 D 剩余：PuTTY/MobaXterm/SecureCRT 检测、隧道/SFTP/RDP/快速连接、主机密钥/凭据浮层截图。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 需先定案）、settings 贡献接入、第一方迁移、其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 22:40 · 触发原因：特性 26 批 D 第五片主机编辑跳转密钥库收尾（/handoff save）_
