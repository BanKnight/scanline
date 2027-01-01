# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 26 批 D 第十片 SFTP 文件传输真实实现完成，reviewer 修复、截图刷新、文档同步完成，待分片提交推送）

## 一句话状态

HEAD 为批 D 第九片（`4f092da`，隧道管理 UI、会话类型接缝与快速连接）。工作区含第十片全部改动：SFTP 文件传输真实实现（Rust SFTP v3 通道与传输 + TS `SftpSession` 队列/冲突/双栏 + `SftpPanel.tsx` 桌面/移动 UI + 主机 Connect 菜单 Open SFTP）、安全/代码/设计 reviewer 修复（含截图核对发现的队列行 `props.transfer` 快照问题）、三张 GTK SFTP 截图已刷新查看、文档（DESIGN/STATUS/GTD/changelog/screenshots README）已同步；全量门禁 `nsh check`/`nsh build`/`nsh test`（409 项：408 通过 + 0 失败 + 1 跳过）与 Rust `cargo test`（43 通过 + 1 忽略）通过。

## 本 session 焦点

- **SFTP 实现（第十片）**：`ext/scanline-native/src/sftp.rs`（SFTP v3 帧/解码/边界校验，`FXP_NAME` 无尾部 EOF 字节，`MAX_PACKET=128KiB`/`MAX_READ=64KiB`/`MAX_WRITE_CHUNK=16KiB`/`MAX_DIR_ENTRIES=5000`/`MAX_PATH_BYTES=4096`/`MAX_NAME_BYTES=255`/`MAX_LONG_NAME_BYTES=1024`/`MAX_HANDLES=64`）、`ssh.rs`（SFTP 通道、`SftpState` 句柄表、分块上传、临时文件流式下载 + Unix 原子 replace / Windows 备份回滚 / 非 replace `hard_link`、`shutdown` 唤醒 pending、错误路径清理临时文件）、`ssh_web.rs` stub；`terminal/sftp.ts` `SftpSession`（队列/暂停恢复取消重试清空、冲突 replace/keepBoth(2..50 耗尽报错)/skip/apply-all、双栏、移动/新建目录/重命名/删除/reveal、generation 防 stale、失败/暂停上传保留 File、256 MiB 上传上限、展开 200 文件/500 目录）；`hostConnect.ts` sftp 方法（修复 `handedOver` 误置）与 `parseSftpListing`；`workspace.openSftpTab`、`newSession` sftp 开真实标签（RDP 仍占位）、HostsView/HostEditPage Open SFTP 按 services 启用；`SftpPanel.tsx` 单/双栏、162px 队列、根级冲突浮层（仅多个排队冲突显示 apply-all）、移动端列表/选择条/队列条/sheet/44px FAB；`Icon` 新增 download/upload；`locales/app.yml` en/zh-CN 并删死键。
- **Reviewer 修复**：security（名称/路径/本地文件名/句柄/队列/展开/临时文件）；code 14 项（NAME 协议、`handedOver`、uploadBytes 保留、Windows 覆盖备份回滚、句柄上限回滚、`download_step` 写盘不持锁、`shutdown` 唤醒 pending、目录 generation、keepBoth 耗尽、目录展开暂停态、`sftpErrorText`、去死字段/参数）；design P1–P3（冲突文案/apply-all 条件、FAB、队列状态词与 retry/remove、双栏标签、过渡/hover、`role="alert"`、aria、死键、状态栏计数、DESIGN 偏差）；另修复截图核对中发现的队列行动作集读取 `props.transfer` 快照（完成行仍显示暂停图标）→ 改 `computed` 并在 `SftpUi.test.tsx` 断言。
- **测试**：`terminal/sftp.test.ts` 9 项、`terminal/SftpUi.test.tsx` 6 项；Rust `cargo test` 43 通过 + 1 忽略（新增 10 项 SFTP 相关）。
- **截图**：`.visual/SftpApp.tsx` + `Capture.test.tsx` 用例生成 `current-sftp.png`/`current-sftp-dual.png`/`current-sftp-conflict.png`，逐张查看确认（队列行状态操作正确、冲突浮层单冲突无 apply-all、双栏标题 `Dual pane · Local ⇄ Remote`）；GTK 35 张 + Web 1 张共 36 张。GTK 链接失败仍以只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐页缓存后恢复。

## 关键决策 / 限制

- **SFTP 范围（v1.0 强制）**：传输用 Upload/Download 按钮或双栏中缝按钮，无拖拽传输；双击远端文件为下载而非在线查看；移动端无 GTK 截图（Android 布局由 `SftpUi.test.tsx` headless 覆盖）；远端条目名含 `:`/`\` 仍被 `expect_names` 过滤（安全纵深）；`SftpSession.dispose()` 同步，依赖 Rust 关闭清理临时文件。
- **RDP**：特性 30 排期待定，不列入 v1.0 强制清单；当前保留诚实占位面板（`rdp-placeholder`）。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：批 D 第一至第九片已提交（最新 `4f092da`）；第十片 SFTP 实现 + 三 reviewer 修复 + 测试 + 截图 + 文档在工作区，门禁全过。
- **进行中**：分片提交并推送 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（批 D 仅剩 RDP 排期待定占位；特性 29 后续；平台铺开收尾；发布前再议）。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "current-sftp"`。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined（`Map.has` 为 true），避免超长 Map 键。

## 易丢的关键上下文

- 工作区未提交文件（第十片）：见 `git status`；提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。

## 下一步

1. 分片提交并推送 `main`（第十片：Rust SFTP 核心 / TS 客户端与连接 / UI 与测试 / 截图与文档）。
2. 按 GTD 继续：平台铺开收尾（macOS/zsh、Android APK/真机与细节、Web 远程会话）与特性 29 后续（业务命名空间写/执行审批、NSH 磁盘加载/`nshpkg`/管理 UI、settings 消费与第一方迁移）。
3. RDP 排期（非 v1.0 强制）等待用户裁决。

_最后更新：2027-01-01 · 触发原因：第十片完成、门禁全过后提交（/handoff save）_
