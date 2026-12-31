# 当前状态（current.md — 滚动更新）

> 最后更新：2026-12-31（GTK 截图环境恢复与特性 26 主机/密钥库截图补拍完成；全量 `Capture.test.tsx` 15 项通过 + `host-import` filter 1 项通过，现 16 项覆盖 26 张 GTK + 1 张 Web 共 27 张；本次 `.visual` 夹具/测试 + 截图 + 文档改动待提交推送 `main`）

## 一句话状态

特性 26 主机库/密钥库批 A/B/C（含首连/变更指纹审批、known_hosts 校验与审计、真实 SSH transport 与主机 Connect）已推送 `main`（`a41401a`、`818c6db`、`ead18ce`，HEAD `ead18ce`）。本 session 完成 GTK 截图环境恢复（根因是瞬时 page cache 污染，非磁盘 rlib 损坏），重拍 20 张原有 GTK 图并补齐 6 张主机/密钥库新图；本次改动（`.visual` 夹具/测试、27 张截图中的 22 张变动、文档）待提交推送 `main`。

## 本 session 焦点

- 按用户确认执行恢复：删除过期 `app/target/describe`（833MB）与可重建 headless 测试二进制及 hardlink（释放 441MB）；只读 `POSIX_FADV_DONTNEED` 驱逐 `~/.cargo/targets/shared-deps`、`~/.cargo/targets/scanline-{b2d7b5cc,native-b2d7b5cc}`、`~/.cargo/registry/src`、`app/.nsh` 页缓存并清项目 incremental；成功运行 `Capture.test.tsx --target linux --headless`（当时 15 项全过，9m30s），重写 20 张原有 GTK 图。
- 发现 `current-host-import.png` / `current-identity.png` 无采集用例：`.visual/HostsApp.tsx` 增加确定性 fake `SshSource`（fake `~/.ssh` config/known_hosts/私钥，不含真实数据），`.visual/Capture.test.tsx` 新增 `refreshes docs/screenshots/current-host-import.png and current-identity.png`；`--filter "host-import"` 1 passed（14.9s），补齐 6 张新图（hosts/host-edit/host-import/identity/keys/key-detail），单张 Read 核对 host-import 与 identity。
- 同步文档并修正旧结论：`docs/screenshots/README.md`、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`；本文件归档到 `docs/handoff/snapshots/20261231-2019.md`。

## 关键决策 / 限制

- **page cache 污染**：故障 rlib 的 buffered 读与 `O_DIRECT` 读 sha256 不一致，磁盘 rlib 正常；恢复只能只读 `posix_fadvise(POSIX_FADV_DONTNEED)` + 清项目 incremental，**不要删除/修改共享缓存，不要绕过权限拒绝**。同日已多次复发，原因未根治，可能再次出现。
- **截图夹具**：`.visual/HostsApp.tsx` 使用确定性种子数据与 fake `SshSource`，不得读取真实 `~/.ssh` 或包含真实密钥/路径；`.visual/` 是隐藏目录，不在普通 `nsh test` 发现范围内。
- **截图范围**：26 张 GTK + 1 张 Web（`current-web.png` 仍为 2026-12-30，未变）= 27 张；host-key/host-credential 浮层截图尚未纳入采集。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作（初始化/部署/删除/外发）先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径（`CLAUDE.md`、`.claude/rules/`、`.claude/gtd/`、`.claude/handoff/`、`.claude/projects/*/memory/`）；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；不得修改共享 cgroup 限制、不得 kill/干扰其他项目或会话进程。

## 进度

- **已完成**：批 C 已推送 `main`（`a41401a`、`818c6db`、`ead18ce`）；GTK 截图管线恢复；20 张旧图重拍 + 6 张新图补齐；`.visual` 夹具/测试与文档同步；`nsh check` 通过、`nsh build` 通过（1013.6 KB js / 2.9 MB bytecode / 35 assets）。
- **进行中**：核对 `git diff` / `git status` 后提交并推送本次改动到 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（特性 26 批 D；特性 29 后续；平台铺开收尾；发布前再议事项）。

## 阻塞 / 风险 / 环境坑

- **page cache 污染复发风险**：`nsh check`/`nsh test`/GTK host 链接偶发 ELF 符号错误或 rustc ICE；处置：对 `~/.cargo/targets/shared-deps`、`~/.cargo/targets/scanline-b2d7b5cc`、`~/.cargo/targets/scanline-native-b2d7b5cc`、`~/.cargo/registry/src`、`app/.nsh` 做只读 `POSIX_FADV_DONTNEED`，清 `~/.cargo/targets/scanline-*-b2d7b5cc/*/incremental` 后重试。
- **磁盘**：根分区（59G）约 **612M 可用（99%）**；`~/.cargo/targets/shared-deps` 约 21G 勿删；`/tmp` 为 15G tmpfs。因前次删除 headless 测试二进制，普通 `nsh test` 重跑会重建并消耗空间，提交前未重跑全量 `nsh test`；此前批 C 全量结果 348 项（347 通过 + 1 跳过）、Rust 33 通过 + 1 忽略。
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
  单张用例追加 `--filter "<名称>"`。
- **其他**：`~/.nsh/bin/nsh` v0.12.0（`~/.local/bin/nsh` 软链）；Web 浏览器用 `chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell`；Bash cwd 会重置，命令用显式 `cd`/绝对路径；合成 OSC 133 UI 测试用 `terminal/testSupport.ts` 的 `open()`。

## 易丢的关键上下文

- **未提交改动**（`HEAD` 仍为 `ead18ce`）：
  - `app/.visual/HostsApp.tsx`（fake `sshSource`）
  - `app/.visual/Capture.test.tsx`（新增 host-import/identity 采集用例；现共 16 项）
  - `docs/screenshots/current-{agent-pane,agent-radar,ai-explain,amber,block-detail,blocks,dark,ghost,ice,light,palette,paste-confirm,search,split,trust-approval,zh-CN}.png`（16 张重写）
  - 新增 `docs/screenshots/current-{hosts,host-edit,host-import,identity,keys,key-detail}.png`（6 张）
  - `docs/screenshots/README.md`、`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/handoff/current.md`、`docs/handoff/snapshots/20261231-2019.md`
- 未变截图：`current-compact.png`、`current-settings.png`、`current-trust-rules.png`、`current-web.png`。
- 验证结果：GTK 全量 15 项通过（旧 20 图）+ host-import filter 1 项通过；`nsh check` 通过、`nsh build` 1013.6 KB js / 2.9 MB bytecode / 35 assets。
- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；开发期直接提交/推送 `main` 已授权。

## 下一步

1. 检查 `git diff --stat` / `git status --short`，提交并推送本次截图/夹具/文档改动到 `main`。
2. 特性 26 批 D：agent 认证桥接、PuTTY/MobaXterm/SecureCRT 检测与单密钥文件导入、端口映射/隧道、SFTP、RDP、快速连接、主机/密钥删除与 known_hosts 联动等。
3. 特性 29 后续：NSH `Extensions` 磁盘加载、`nshpkg` 签名安装/升级回滚、插件管理 UI（§3.4 探索稿需先定案）、settings 贡献接入设置页、第一方迁移；其他敏感写审批 kind。
4. 平台铺开收尾：上滑输入行全屏草稿、Web 远程会话、macOS/zsh 复核、Android APK/真机、iOS §7.0。
5. 发布前再议：Windows 真机验收/打包、app id 定案（占位 `com.example.scanline`）。

_最后更新：2026-12-31 20:19 · 触发原因：GTK 截图恢复与特性 26 截图补拍收尾（/handoff save）_
