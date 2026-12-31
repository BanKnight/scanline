# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 主机库/密钥库批 A 完成；全量门禁 314 项 313 通过 + 1 跳过；GTK 截图被共享依赖缓存链接问题阻塞；待 reviewer 结论与提交推送）

## 一句话状态

M1、M2 Alpha B、M3 Alpha C、M4 Beta 特性 20/21/23、48px 活动栏与目标视图、平台铺开首批、Android §7.6 容器/键位集编辑器/手势、特性 29 宿主内核/组合内核/授权/扩展管理/UI slot/执行命名空间、NSH 0.12.0 升级、设置页全部 9 组与字段页内编辑，以及本批**特性 26 主机库/密钥库批 A**（vault 模型 + 加密 + 原生存储 + 主机/密钥管理 UI）已实现并验证（尚未提交推送 `main`）：

- **特性 26 批 A（本批）**：`app/vault/model.ts`（主机/密钥/身份/known_hosts/agent key 模型、严格解析 vault JSON、主机草稿校验、分组/筛选/密钥引用/相对日期/算法标签）；`app/vault/sshKey.ts`（WebCrypto ed25519/ECDSA P-256，RSA-4096 原生 `VaultStore.generateRsa4096()` 优先、WebCrypto 回退；OpenSSH 私钥/公钥编码、SHA-256 指纹；AES-256-GCM `v2.vault.*`/`v2.passphrase.*`（PBKDF2-SHA256 210k + 外层 AES-GCM））；`app/vault/store.ts`（`VaultController` 串行读改写、主机增删改复制、密钥生成/重命名/引用保护删除、原子整文件写、Web Storage 回退）；`app/ext/scanline-native/src/vault.rs`（`VaultStore` 0700/0600 原子写、拒绝符号链接/异主、`generate_rsa4096` 异步 + 4 Rust 单测）；`terminal/HostsView.tsx`（主机|密钥分段、搜索、分组卡、密钥行、＋菜单、Connect/导入/agent key 诚实禁用、空/错误/存储失败态、移动 FAB）、`HostEditPage.tsx`、`KeygenPage.tsx`、`KeyDetailPage.tsx`、`HostsShared.tsx`；`workspace.ts` push 状态/弹栈/Esc 与视图门控；`MobileAppBar` 标题/返回与 Android back；`locales/app.yml` en/zh-CN；3 个 SVG 图标 + `ui/Icon`/`TextField` 扩展；`vault/{model,sshKey,store}.test.ts` 14 项 + `terminal/HostsUi.test.tsx` 3 项；`.visual/HostsApp.tsx` 与 `Capture.test.tsx` hosts 采集用例（待 GTK 恢复）。
- **限制**：真实 SSH 连接/首连指纹审批/`known_hosts`/隧道/SFTP/RDP/快速连接/导入 `~/.ssh` 与 PuTTY/身份 UI 未做（批 B/C）；Web vault 为同源明文 Storage（UI 标注 web preview storage）；GTK 截图未生成（环境阻塞）。

## 本 session 焦点

- 完成特性 26 批 A 实现、测试、文档同步；排查 GTK 截图链接失败根因（共享依赖缓存 `quickjs-jit-stdlib/ffee39b7a9bfb0e3` rlib `cgu.06`/`cgu.11` 重复 `as_slice` 符号，与本次代码无关）；并行启动 security-reviewer + design-reviewer，待结果处理后提交推送 `main`。

## 关键决策 / 限制

- 原生私钥加密为 `v2.vault.<iv>.<ct>`（机器 vault key，存 `<dataDir>/vault/vault.key`）或 `v2.passphrase.<salt>.<iv>.<ct>`（PBKDF2-SHA256 210,000 + 外层 AES-GCM，AAD `scanline-vault-secret-v1`）；私钥明文不落盘、不显示；只存 `encryptedPrivateKey` blob 与公钥/指纹。
- RSA-4096 由 Rust `VaultStore.generateRsa4096()` 生成（NSH 内嵌 JS 单次调用预算 2s；WebCrypto RSA-4096 可能超时）；ed25519/ECDSA 走 WebCrypto。
- 原生 vault 文件位于 `<dataDir>/vault/`（0700 目录、0600 文件、原子写、拒绝符号链接/异主）；Web 用 NSH Storage 前缀 `scanline.vault.`（4 MiB 上限、同源明文，UI 明示 web preview storage）。
- 被主机或身份引用的密钥不可删除（`referenced`，展示引用列表）；密钥名重复/非法名称/主机字段校验均有本地化错误。
- 诚实 UI：主机 Connect、导入主机、导入密钥、agent key 行均禁用并说明（真实 transport/导入未做）；同步/安全组等沿用此前设置页诚实禁用。
- **仍未做**：特性 26 批 B/C（真实 SSH transport、首连指纹审批/known_hosts/审计、导入 `~/.ssh`/PuTTY、身份 UI、隧道/SFTP/RDP、快速连接）；特性 29 NSH `Extensions` 磁盘加载/`nshpkg`/插件管理 UI/settings 贡献/第一方迁移、其他敏感写审批 kind；上滑输入行草稿；Web 远程会话；Android APK/真机；macOS/zsh 复核；Windows 真机验收。

## 进度

- **已完成**：特性 26 批 A 实现与门禁（未提交）；此前设置页全部 9 组（`1cd3bc5`）、NSH 0.12.0 升级（`3028ac2`）、设置双栏（`0fa160b`）、扩展执行命名空间（`b741dfd`）、Android 手势（`d8d8bd4`）等均已合入 `main`。
- **进行中**：安全/设计 reviewer 审查收尾 → 文档 → 提交推送 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（特性 26 批 B/C；特性 29 后续；平台铺开收尾；GTK 截图补拍；发布前再议事项）。

## 阻塞 / 风险 / 环境坑

- **GTK 截图链接失败（环境阻塞）**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless` 报 `rust-lld: duplicate symbol: ...hybrid_array::Array<...U8...>::as_slice`（`quickjs-jit-stdlib-ffee39b7a9bfb0e3.rlib` 的 cgu.06 与 cgu.11 重复定义）；已用还原 HEAD 的 `ext/scanline-native` 验证与本批代码无关；干净变体 `bb838d924400df96` 存在但 cargo 选 ffee。不能修改共享缓存（权限拒绝）且根分区仅余 ~2.7G，无法换目录全量重编译；**不要绕过权限**，记录为待补拍事项，`.visual/Capture.test.tsx` 已含 hosts/keys 采集用例。
- **nsh 路径**：`~/.nsh/bin/nsh`（官方 v0.12.0，`~/.local/bin/nsh` 软链）。
- **rustc/ar 修复工具链**：使用 `/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin`。门禁命令：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **磁盘**：根分区（59G）约 2.7G 可用；`~/.cargo/targets/shared-deps` 18G 共享缓存勿删。
- **Web 浏览器**：`chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 作为 `--browser`。
- **日常行为测试**：`nsh test` 不加 `--target linux --headless`；合成 OSC 133 标记驱动的 UI 测试用 `terminal/testSupport.ts` 的 `open()`。
- **Bash cwd 重置**：命令用显式 `cd` 或绝对路径。
- **磁盘/进程纪律**：不得修改共享 cgroup 限制；不得 kill/干扰其他项目或会话进程。

## 易丢的关键上下文

- 本批未提交改动（`git status`）：`app/ext/scanline-native/{Cargo.toml,Cargo.lock,src/lib.rs}` + 新增 `src/vault.rs`；`app/vault/`（model/store/sshKey + 3 测试）；`app/terminal/{HostsView.tsx,HostsShared.tsx,HostEditPage.tsx,KeygenPage.tsx,KeyDetailPage.tsx,MobileAppBar.tsx,TerminalScreen.tsx,workspace.ts,RailUi.test.tsx,HostsUi.test.tsx,HostsFixture.tsx,HostsMobileFixture.tsx}`；`app/ui/{Icon.tsx,TextField.tsx}`；`app/assets/icons/{import,monitor,tunnel}.svg`；`app/locales/app.yml`；`app/.visual/{HostsApp.tsx,Capture.test.tsx}`；`app/DESIGN.md`、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md`、`docs/handoff/current.md` + snapshot。
- 关键门禁结果：`nsh check` OK；`nsh build` 904.4 KB js / 2.5 MB bytecode / 35 assets；`nsh test` **314 项（313 通过 + 0 失败 + 1 跳过）**。`vault/sshKey.test.ts` 中会打印 embedded host JS 单次调用 2000ms budget 警告但测试通过。
- `/tmp/{lib.rs.vault.bak,vault.rs.rsa.bak,Cargo.toml.rsa.bak,Cargo.lock.rsa.bak}` 是排查时的工作树备份，可忽略/清理。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 处理 security/design reviewer 发现（如有），复跑相关门禁；提交推送本批改动。
2. 特性 26 批 B/C：首连指纹审批/`known_hosts`/审计、导入 `~/.ssh`/PuTTY 预览、身份 UI、真实 SSH transport（如 russh）与 Connect、隧道/SFTP/RDP、快速连接。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 探索稿需先定案）、settings 贡献接入设置页、第一方迁移；其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 环境恢复后重跑 GTK 截图补齐 `current-{hosts,host-edit,keys,key-detail}.png`。
6. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 · 触发原因：特性 26 批 A 阶段收尾（/handoff save）_
