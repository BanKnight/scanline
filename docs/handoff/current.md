# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 主机库/密钥库批 C 完成并验证；全量门禁 347 项 346 通过 + 1 跳过，Rust 33 通过 + 1 忽略；GTK 截图仍被共享缓存损坏 rlib 阻塞；待提交推送 `main`）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与目标视图、平台铺开首批、Android §7.6 容器/键位集编辑器/手势、特性 29 宿主内核/组合内核/授权/扩展管理/UI slot/执行命名空间、NSH 0.12.0 升级、设置页全部 9 组与字段页内编辑、特性 26 主机库/密钥库批 A/B，以及本批**特性 26 批 C（首连/变更指纹审批 + known_hosts 校验与审计 + 真实 SSH transport 与主机 Connect）**已实现并验证（尚未提交推送 `main`）：

- **特性 26 批 C（本批）**：
  - **指纹信任（C1）**：`vault/knownHosts.ts`（地址归一化、`new/match/changed`、SHA-256 指纹校验）；`workspace.verifyHostKey` 结果 `matched/accepted/remembered/updated/rejected/refused`；`HostKeyOverlay.tsx`（新密钥接受一次/记住/拒绝，变更红警仅显式更新并保留旧指纹，Esc/Android back 拒绝）；审计 `kind: "host-key"` 记录 host/hostPort/algorithm/fingerprint/previousFingerprint/hostKeyDecision；`HostKeyUi.test.tsx` 5 项、`knownHosts.test.ts` 3 项。
  - **Rust SSH（C2）**：`ext/scanline-native` 引入 `russh 0.67.1`（ring/RSA/ECDSA/AES-CTR/GCM/DH/ECDH/SHA-1）+ `tokio`；`stream.rs` 抽出共享 4 MiB 背压输出缓冲（PTY/SSH 共用）；`ssh.rs` `SshClient`（握手暂停等 `decide_host_key`、密码/私钥认证、PTY+shell、mpsc→专用线程保序输出、2 MiB 输入队列、resize/close/exit status、严格校验、Drop 关闭）；`ssh_web.rs` wasm 桩；`lib.rs` 注册；3 个 Rust 测试（进程内 russh server 覆盖指纹门控/认证/shell 回显/退出码/校验）。
  - **TS 连接流程与 UI（C2）**：`transport.ts` `startRemote?` + `SshTransport`；`session.ts` 远程启动路径；`hostConnect.ts` `HostConnector`/`NativeHostConnector`/`parseHostKey`/`canConnectNative`；`vault/store.ts` `decryptPrivateKey`（口令错误 `passphrase`）与 `markHostConnected`；`workspace.connectHost`（身份覆盖主机认证/用户名、密码或口令最多 3 次、主机密钥拒绝即关闭、认证后新开远程标签页、记录 `lastConnectedAt`、失败净化报错、取消不连接）；`HostCredentialOverlay.tsx`（密码/口令浮层，仅内存、提交即清空）；`HostsView` 启用 Connect + 错误条/Dismiss + 仅不可用时说明；`TerminalScreen` 挂载两浮层；`HostsFixture`/`HostsMobileFixture` 显式 `hostConnector: null` 验证降级；`HostConnectFixture.tsx`/`HostConnectUi.test.tsx` 7 项；`locales/app.yml` en/zh-CN 新增 `hostCredential.*`、`terminal.remoteOnly`、`hosts.connect*`/`errorPassphrase`/`connectErrorDismiss`。
- **限制**：agent 认证桥接、隧道/SFTP/RDP/快速连接、PuTTY/MobaXterm/SecureCRT 检测与单密钥文件导入、HostEditPage ⋯ 菜单 Connect 已接入（8 项 UI 测试）（诚实报错/禁用）；Web SSH 走 wasm 桩返回明确不可用；GTK 截图未生成（环境阻塞，见下）。

## 本 session 焦点

- 完成批 C1 + C2 实现、`HostConnectUi.test.tsx` 7 项与全量门禁（`nsh test` 347 项、`cargo test` 33 项）；处理两次环境问题：`nsh check` rustc ICE（`fn_abi_of_instance` 与 `exported_generic_symbols`）由页缓存污染 + 增量缓存引起，用只读 `posix_fadvise(POSIX_FADV_DONTNEED)` + 清 `scanline-*-b2d7b5cc/*/incremental` 恢复；文档同步后提交推送 `main`。

## 关键决策 / 限制

- 主机密钥信任：`known_hosts` 存 vault（不落明文）；新主机可选「接受一次（不存）」或「记住」；变更密钥永不提供接受一次/记住，仅显式「更新并连接」/拒绝，旧指纹留存 `previousFingerprint`；所有决定写审计。
- SSH 连接：握手在 KEX 后暂停等待指纹决定，拒绝不认证；密码/私钥明文仅内存、不落盘/不回显；口令错误最多 3 次，取消/Esc/Android back 不连接；认证成功后由 `SshTransport` 接管 `SshClient`，新开终端标签页并更新 `lastConnectedAt`。
- 原生 vault 文件位于 `<dataDir>/vault/`（0700 目录、0600 文件、原子写、拒绝符号链接/异主）；Web 用 NSH Storage 前缀 `scanline.vault.`（4 MiB 上限、同源明文，UI 明示 web preview storage）。
- 诚实 UI：agent 认证、PuTTY/MobaXterm/SecureCRT 来源、单密钥文件导入、HostEditPage Connect 菜单仍禁用/报错说明；Web SSH 返回不可用。

## 进度

- **已完成**：特性 26 批 C 实现、测试与全量门禁（未提交）；此前特性 26 批 B（`a0b65d3`）、批 A（`44699c8`）、设置页（`1cd3bc5`）、NSH 0.12.0（`3028ac2`）等均已合入 `main`。
- **进行中**：文档已同步 → 提交推送 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（特性 26 批 D；特性 29 后续；平台铺开收尾；GTK 截图补拍；发布前再议事项）。

## 阻塞 / 风险 / 环境坑

- **页缓存/增量缓存污染**：`nsh check`/`nsh test` 链接或增量编译偶发 ELF 符号错误或 rustc ICE，处置：只读 `os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/targets/scanline-b2d7b5cc`、`~/.cargo/targets/scanline-native-b2d7b5cc`、`~/.cargo/registry/src` 页缓存，并清 `~/.cargo/targets/scanline-*-b2d7b5cc/*/incremental`。**不要修改共享缓存，不要绕过权限拒绝**。恢复后全量 Rust 33 通过 + 1 忽略、TS 347 项（346 通过 + 1 跳过）通过。
- **GTK 截图仍阻塞（环境）**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless` 链接 `nsh-app-scanline-native-linux-host` 失败：`regex-syntax/984442aa12b071c6` rlib 符号表条目位翻转（`rust-lld: invalid binding: 5`）及 `quickjs-jit-stdlib/ffee` 重复符号；`nsh check`/`nsh build`/`nsh test` 不受影响；待共享缓存重建/环境恢复后补拍 `current-{hosts,host-edit,host-import,identity,keys,key-detail}.png`。
- **nsh 路径**：`~/.nsh/bin/nsh`（官方 v0.12.0，`~/.local/bin/nsh` 软链）。
- **rustc/ar 修复工具链**：使用 `/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin`。门禁命令：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **磁盘**：根分区（59G）约 1.2G 可用；`~/.cargo/targets/shared-deps` 共享缓存勿删；`/tmp` 为 15G tmpfs。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；合成 OSC 133 标记驱动的 UI 测试用 `terminal/testSupport.ts` 的 `open()`。
- **Bash cwd 重置**：命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程。

## 易丢的关键上下文

- 本批未提交改动见 `git status --short`：`app/ext/scanline-native/{Cargo.toml,Cargo.lock,src/{lib.rs,pty.rs,stream.rs,ssh.rs,ssh_web.rs}}`、`app/kernel/namespaces.ts`、`app/locales/app.yml`、`app/terminal/{HostsShared.tsx,HostsView.tsx,TerminalScreen.tsx,Trust.test.tsx,trust.ts,workspace.ts,session.ts,transport.ts,HostKeyOverlay.tsx,HostKeyFixture.tsx,HostKeyUi.test.tsx,hostKey.ts,hostConnect.ts,HostCredentialOverlay.tsx,HostConnectFixture.tsx,HostConnectUi.test.tsx,HostsFixture.tsx,HostsMobileFixture.tsx}`、`app/vault/{model.ts,store.ts,store.test.ts,knownHosts.ts,knownHosts.test.ts}`；文档 `docs/{STATUS.md,changelog.md,gtd/next-actions.md,handoff/current.md,screenshots/README.md}`（README 未改）、`app/DESIGN.md`。
- 关键门禁结果：`nsh check` OK；`nsh build` 1013.4 KB js / 2.9 MB bytecode / 35 assets；`nsh test` **347 项（346 通过 + 0 失败 + 1 跳过）**；`cargo test` 33 通过 + 1 忽略。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 提交推送批 C 改动到 `main`。
2. 特性 26 批 D：agent 认证桥接、PuTTY/MobaXterm/SecureCRT 检测与单密钥文件导入、隧道/SFTP/RDP、快速连接、HostEditPage Connect 菜单、主机/密钥删除与 known_hosts 联动。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 探索稿需先定案）、settings 贡献接入设置页、第一方迁移；其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 环境恢复后重跑 GTK 截图补齐 hosts/host-edit/host-import/identity/keys/key-detail（及 host-key/host-credential 如需）。
6. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 · 触发原因：特性 26 批 C 阶段收尾（/handoff save）_
