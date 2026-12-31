# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（特性 26 批 D 第七片已提交；准备下一片）

## 一句话状态

HEAD 为批 D 第七片（主机密钥/凭据浮层截图纳入采集；`current-host-credential.png` / `current-host-key.png`）。全量门禁 365 项通过。下一步做批 D 剩余的隧道/SFTP/RDP/快速连接。

## 本 session 焦点

- **Rust**：`ext/scanline-native/src/vault.rs` 新增 `#[class] scan_other_sources()`（wasm 返回三项 `supported:false`；非 wasm `blocking`）与 `scan_other_sources_at`（PuTTY `~/.putty/sessions` 与 `%APPDATA%/PuTTY/sessions`、MobaXterm `MobaXterm.ini` 三处、SecureCRT `Sessions` 三处；`check_ssh_dir`/`open_ssh_file` 私有文件检查，`MAX_OTHER_SOURCE_BYTES = 512 KiB`，每源 `{id,supported,available,config,error}` JSON）；测试 `scans_other_terminal_session_sources`。
- **TS / Vault**：`vault/sshImport.ts` 新增 `OtherSourceId`/`OtherSourceScan`/`OtherSourcesScan`/`parseOtherSources`、`SshSource.scanOther`、`parsePuttySessions`/`parseMobaxtermBookmarks`/`parseSecurecrtSessions`（仅 SSH 类协议、主机名校验、冲突检测、`source` 字段）、`ImportHostItem.source`、`OtherSourceSummary`/`ImportPreview.otherSources`、`buildImportPreview(..., other)` 合并主机与摘要。
- **UI**：`terminal/HostImportPage.tsx` 并行扫描两来源；来源卡 ~/.ssh 计数仅 SSH，其他三源显示摘要（host found / read error / unavailable / unsupported）与 `Detected` chip；`locales/app.yml` 新增 `sourceOtherHosts`/`sourceOtherHostsOne`/`sourceReadError`。
- **测试/截图**：`HostsFixture.tsx`/`.visual/HostsApp.tsx` 注入 `scanOther`；`HostsUi.test.tsx` 导入用例断言来源摘要与 6 台主机；`vault/sshImport.test.ts` 3 项新单测；刷新 `current-host-import.png` 并查看。

## 关键决策 / 限制

- **其他来源边界**：只读本地会话配置文本（不写回、不导入 RDP/Telnet 等非 SSH 会话）；Rust 仅负责安全读取与定位，解析在 TS；每源 512 KiB 上限、仅 `.ini`/`session.ini`、拒绝符号链接/异主。
- **page cache 污染**：复发时只读 `POSIX_FADV_DONTNEED` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/registry/src`、`~/.cargo/targets/scanline-{b2d7b5cc,native-b2d7b5cc}`、`app/.nsh` 后重试；不删/改共享缓存，不绕过权限拒绝。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；不得修改共享 cgroup 限制、不得 kill/干扰其他项目或会话进程。

## 进度

- **已完成**：批 D 首片（`31d0e75`）、次片（`339c8ae`）、第三片（`471cada`）、第四片（`73e962a`）、第五片（`2da1119`）、第六片（`7ea8885`）；`nsh check` 无 warning、`nsh build`（1.0 MB js / 3.0 MB bytecode / 35 assets）、全量 `nsh test` **365 项（364 通过 + 0 失败 + 1 跳过）**；GTK `current-host-import` 截图通过。
- **进行中**：调研批 D 剩余（隧道/SFTP/RDP/快速连接）。
- **待办**：见 `docs/gtd/next-actions.md`（批 D 剩余：隧道/SFTP/RDP/快速连接；特性 29 后续；平台铺开收尾；发布前再议）。

## 阻塞 / 风险 / 环境坑

- **磁盘**：根分区约 9.9GB 可用；`~/.cargo/targets/shared-deps` 约 5.4GB；勿删共享缓存。
- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "current-host-import"`。

## 易丢的关键上下文

- 待提交/推送批 D 第七片（`.visual/HostOverlayApp.tsx`、`Capture.test.tsx`、2 张截图与文档）。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 批 D 剩余：隧道/SFTP/RDP/快速连接（诚实不可用或实现）。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 需先定案）、settings 贡献接入、第一方迁移、其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 23:20 · 触发原因：批 D 第六片已推送，纠正 handoff 状态（/handoff save）_
