# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 26 批 D 第九片 reviewer 修复收尾、测试补强、截图刷新与文档同步完成，待提交推送）

## 一句话状态

HEAD 为批 D 第八片（真实 SSH 端口转发引擎 L/D/R，`f8dc42b`）。工作区含第九片全部改动：隧道管理 UI（`TunnelPanel.tsx`、`tunnel.ts`、规则白名单/持久化、Connect options 菜单、状态条隧道段、移动 AppBar/会话抽屉）、会话类型接缝（类型菜单 + SFTP/RDP 诚实占位）、快速连接；三个 reviewer 发现已修复；全量门禁 `nsh check`/`nsh build`/`nsh test`（386 项：385 通过 + 0 失败 + 1 跳过）通过；GTK 截图 `current-tunnel.png`/`current-tunnel-form.png` 已刷新并查看；文档（DESIGN/STATUS/GTD/changelog/README）已更新。

## 本 session 焦点

- **Reviewer 修复（第九片）**：冲突语义统一（local/dynamic 合并按规范化监听+端口，`localhost`/`127.0.0.1`/空串归一 `127.0.0.1`；remote 仅 remote 比较监听+目标）；`TunnelRuleForm` 保存前同步 `validateDraft`；通配监听二次确认（`Save on all interfaces` danger）；删除规则内联确认条；暂停/恢复 busy 防重入；`tunnel.ts` `starting` 态与 pause/delete/disconnect 竞态收尾、持久化失败回滚与 `rulePersistFailed`、`refreshStats` 缓存、标题/事件/错误净化；`shellQuote` 引用；`parseVault` 严格校验；`HostEditPage` 删除断隧道 + Connect 菜单按已保存 services 判定 + SFTP/RDP 禁用项；表单提升到 `TerminalScreen` 根级全窗口浮层；`Segmented` 新增 `touch`；`MobileAppBar` 会话抽屉共用 + 占位 `⋯` 抽屉；占位面板 compact 隐藏关闭钮；`StatusBar` 占位身份段与桌面隧道 `pluginRight`；文案对齐（`Saved to/保存到`、`Close tunnel tab`、`session.typeTunnelHint`）。
- **测试补强**：`tunnel.test.ts` 4 → 8 项（竞态、写失败回滚、净化与 stats、`validateDraft`）；`TunnelUi.test.tsx` 7 项同步新冲突端口/通配确认/删除确认/移动卡片展开/占位抽屉关闭。
- **文档**：`app/DESIGN.md` motion inventory（隧道面板/表单/占位/Connect options/移动 AppBar）与偏差段、Typography/Spacing checklist、阴影已知偏差；`docs/STATUS.md`、`docs/changelog.md`、`docs/gtd/next-actions.md`、`docs/screenshots/README.md` 同步。

## 关键决策 / 限制

- **隧道 UI 语义**：规则仅持久化配置（`hostId === ""` 为全局库）；运行态端口/流量/事件不落盘；connect as tunnel 要求 ssh 协议 + host services 含 `tunnel`，不申请 shell transport，记 `lastConnectedAt`；删除主机连带删除 host 级规则、保留全局规则。
- **会话类型**：桌面标签条 `+` 旁独立 chevron 类型菜单（保留 `new-tab-*` 直接新建）；菜单按主机 services 过滤，「隧道」项恒禁用并提示走主机库 Open tunnel；移动端类型项在 `⋯` 会话抽屉；SFTP/RDP 打开诚实占位面板（不伪装客户端）。
- **RDP 排期**：特性 30 排期待定，不列入 v1.0 强制清单；SFTP 文件传输属 v1.0 强制清单，当前仅占位，下一片接入 Rust SFTP 子系统与传输队列 UI。
- **移动端截图**：GTK `--target linux` 不能 `open(..., { platform: "android" })`，隧道移动端布局仅由 `TunnelUi.test.tsx` Android headless 覆盖，无移动端 PNG。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：批 D 第一至第八片已提交（最新 `f8dc42b`）；第九片全部实现 + reviewer 修复 + 测试 + 截图 + 文档在工作区，门禁全过。
- **进行中**：分片提交并推送 `main`。
- **待办**：见 `docs/gtd/next-actions.md`（批 D 剩余 SFTP 文件传输真实实现 / RDP 排期待定；特性 29 后续；平台铺开收尾；发布前再议）。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "current-tunnel"`。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。

## 易丢的关键上下文

- 工作区未提交文件（第九片）：见 `git status`；提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。

## 下一步

1. 分片提交并推送 `main`（第九片）。
2. SFTP 文件传输真实实现（v1.0 强制）：Rust `SshClient` 增加 `sftp` 子系统通道 + SFTP v3 协议 + TS 客户端/队列 + 文件传输 UI。
3. 特性 29 后续、平台铺开收尾、发布前再议事项见 GTD。

_最后更新：2027-01-01 · 触发原因：第九片 reviewer 修复收尾、门禁全过后提交（/handoff save）_
