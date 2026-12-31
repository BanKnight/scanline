# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 主机库/密钥库批 B 完成并验证；全量门禁 327 项 326 通过 + 1 跳过；GTK 截图仍被共享缓存损坏 rlib 阻塞；待提交推送 `main`）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与目标视图、平台铺开首批、Android §7.6 容器/键位集编辑器/手势、特性 29 宿主内核/组合内核/授权/扩展管理/UI slot/执行命名空间、NSH 0.12.0 升级、设置页全部 9 组与字段页内编辑、特性 26 主机库/密钥库批 A，以及本批**特性 26 批 B（`~/.ssh` 导入预览 + 身份条目 + 主机身份绑定）**已实现并验证（尚未提交推送 `main`）：

- **特性 26 批 B（本批）**：
  - **原生扫描**（`app/ext/scanline-native/src/vault.rs`）：`VaultStore.scan_ssh()` / `read_ssh_key(file_name)`（async + `blocking`，wasm32 返回 supported=false/None；`~/.ssh` 目录非符号链接/同主，`O_NOFOLLOW` 普通文件、同主、大小上限、严格 UTF-8、合法私钥文件名；新增 2 个 Rust 单测）。
  - **导入解析与预览**（`app/vault/sshImport.ts` + `sshImport.test.ts` 5 项）：`parseSshConfig`（跳过通配/多别名/`Match`）、`parseKnownHosts`（SHA-256 指纹、`[host]:port`、逗号主机、非法/哈希行跳过）、`buildImportPreview`（新/冲突、密钥按指纹复用、重名后缀、加密/非法密钥错误、known_hosts、PuTTY/MobaXterm/SecureCRT 不支持）、`resolveImport`（冲突逐行 keep-both/merge-group、skip、单次原子导入）。
  - **私钥导入/模型/存储**：`vault/sshKey.ts` `importSshPrivateKey`；`vault/model.ts` 身份 `auth`、`identityId` 主机校验、`identityReferences`/`filterIdentities`/`validateIdentityDraft`；`vault/store.ts` `applyImport`（密钥加密入 vault、复用映射、known_hosts 合并保留旧指纹、单次 commit）、`saveIdentity`/`deleteIdentity`（引用保护）。
  - **UI**：`terminal/HostImportPage.tsx`（来源卡/摘要/诚实不可用来源、new/conflict chips、逐行开关、keep-both/merge-group、密钥与错误、known_hosts、pending 阻断/CTA/Rescan）；`terminal/IdentityPage.tsx`（名称/用户名/端口/认证 key|agent/密钥 Select、引用主机、禁删与确认删除）；`HostEditPage.tsx` 身份选择自动填充；`HostsView.tsx` 密钥库身份段、菜单与导入按钮；`workspace.ts`/`MobileAppBar.tsx`/`TerminalScreen.tsx` push 栈与返回/Esc/Android back；`HostsFixture.tsx`/`HostsMobileFixture.tsx`/`HostsUi.test.tsx`；`locales/app.yml` en/zh-CN；`.visual/HostsApp.tsx` 身份 `auth`。
- **限制**：PuTTY/MobaXterm/SecureCRT 检测、单密钥文件导入、agent key 行为未做（诚实禁用/标注）；真实 SSH transport、首连指纹审批、`known_hosts` 连接校验与旧指纹审计、隧道/SFTP/RDP/快速连接留待批 C；Web vault 为同源明文 Storage（UI 标注 web preview storage）；GTK 截图未生成（环境阻塞，见下）。

## 本 session 焦点

- 完成批 B 实现与测试修复（4 项测试预期/夹具问题已修：`validateHostDraft` 包含 `identityId`、known_hosts 第三条有效记录、密钥重名用例真实碰撞、导入 fixture 第三台主机与密钥计数）；排查并恢复 `nsh test` 页缓存污染导致的 rlib 链接失败；文档同步后提交推送 `main`。

## 关键决策 / 限制

- 原生私钥加密为 `v2.vault.<iv>.<ct>`（机器 vault key，存 `<dataDir>/vault/vault.key`）或 `v2.passphrase.<salt>.<iv>.<ct>`（PBKDF2-SHA256 210,000 + 外层 AES-GCM，AAD `scanline-vault-secret-v1`）；私钥明文不落盘、不显示；`~/.ssh` 私钥文本仅内存解析后经 `encryptSecret` 入 vault（source `imported`）。
- RSA-4096 由 Rust `VaultStore.generateRsa4096()` 生成；ed25519/ECDSA 走 WebCrypto。
- 原生 vault 文件位于 `<dataDir>/vault/`（0700 目录、0600 文件、原子写、拒绝符号链接/异主）；Web 用 NSH Storage 前缀 `scanline.vault.`（4 MiB 上限、同源明文，UI 明示 web preview storage）。
- 被主机或身份引用的密钥不可删除（`referenced`），身份被主机引用不可删除（`referenced`）；密钥/身份重名与字段校验均有本地化错误。
- 诚实 UI：主机 Connect、agent key 行、PuTTY/MobaXterm/SecureCRT 来源、单密钥文件导入均禁用并说明；`known_hosts` 导入只存 vault，尚未用于连接校验。
- **仍未做**：特性 26 批 C（首连指纹审批/`known_hosts` 校验与旧指纹审计、真实 SSH transport、隧道/SFTP/RDP、快速连接、PuTTY 等来源）；特性 29 NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI/settings 贡献/第一方迁移、其他敏感写审批 kind；上滑输入行草稿；Web 远程会话；Android APK/真机；macOS/zsh 复核；Windows 真机验收。

## 进度

- **已完成**：特性 26 批 B 实现、测试修复与全量门禁（未提交）；此前特性 26 批 A、设置页全部 9 组（`1cd3bc5`）、NSH 0.12.0 升级（`3028ac2`）、设置双栏（`0fa160b`）、扩展执行命名空间（`b741dfd`）等均已合入 `main`。
- **进行中**：文档已同步 → 提交推送 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（特性 26 批 C；特性 29 后续；平台铺开收尾；GTK 截图补拍；发布前再议事项）。

## 阻塞 / 风险 / 环境坑

- **`nsh test` 页缓存污染根因与处置**：cargo 链接先后在 `nsh-core`/`crypto-bigint`/`nsh-base` 报 ELF 符号表错误，确认是页缓存内容污染（同对象两次读取哈希不同），使用只读 `os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/registry/src`、项目 target 页缓存后恢复；重跑后 Rust 31 项（30 通过 + 1 跳过）与 TS 全量 327 项（326 通过 + 1 跳过）通过。**不要修改共享缓存，不要绕过权限拒绝**。
- **GTK 截图仍阻塞（环境）**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless` 链接 `nsh-app-scanline-native-linux-host` 失败：`regex-syntax/984442aa12b071c6` rlib 的 `cgu.09` 符号表条目 `Bound::min_value` binding/value 位翻转（`rust-lld: invalid binding: 5`），此前另有 `quickjs-jit-stdlib/ffee` 重复符号；该 rlib 磁盘上已损坏（非页缓存），在 `/tmp` 生成修复副本并以 `cc` 包装器替换链接参数的尝试被自动模式权限分类器拒绝，未绕过。`nsh check`/`nsh build`/`nsh test`（无 target）不受影响；待共享缓存重建/环境恢复后补拍 `current-{hosts,host-edit,host-import,identity,keys,key-detail}.png`。
- **nsh 路径**：`~/.nsh/bin/nsh`（官方 v0.12.0，`~/.local/bin/nsh` 软链）。
- **rustc/ar 修复工具链**：使用 `/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin`。门禁命令：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **磁盘**：根分区（59G）约 2.6G 可用；`~/.cargo/targets/shared-deps` 共享缓存勿删；`/tmp` 为 15G tmpfs。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；合成 OSC 133 标记驱动的 UI 测试用 `terminal/testSupport.ts` 的 `open()`。
- **Bash cwd 重置**：命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程。

## 易丢的关键上下文

- 本批未提交改动（`git status --short`）：`app/.visual/HostsApp.tsx`、`app/ext/scanline-native/src/vault.rs`、`app/locales/app.yml`、`app/terminal/{HostEditPage.tsx,HostsFixture.tsx,HostsMobileFixture.tsx,HostsUi.test.tsx,HostsView.tsx,MobileAppBar.tsx,TerminalScreen.tsx,workspace.ts}`、`app/vault/{model.test.ts,model.ts,sshKey.ts,store.test.ts,store.ts}` + 新增 `app/terminal/{HostImportPage.tsx,IdentityPage.tsx}`、`app/vault/{sshImport.test.ts,sshImport.ts}`；文档 `docs/{STATUS.md,changelog.md,gtd/next-actions.md,screenshots/README.md,handoff/current.md}`、`app/DESIGN.md`。
- 关键门禁结果：`nsh check` OK；`nsh build` 970.0 KB js / 2.8 MB bytecode / 35 assets；`nsh test` **327 项（326 通过 + 0 失败 + 1 跳过）**；`cargo test` 31 项（30 通过 + 1 跳过）。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 提交推送批 B 改动到 `main`。
2. 特性 26 批 C：首连指纹审批 overlay + `known_hosts` 校验/更新/旧指纹审计；真实 SSH transport（评估 russh + tokio/ring，注意磁盘余量）与主机 Connect；隧道/SFTP/RDP、快速连接；PuTTY/MobaXterm/SecureCRT 检测与单密钥文件导入。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 探索稿需先定案）、settings 贡献接入设置页、第一方迁移；其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 环境恢复后重跑 GTK 截图补齐 hosts/import/identity/keys/key-detail。
6. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 · 触发原因：特性 26 批 B 阶段收尾（/handoff save）_

## 提醒
- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。
- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。
