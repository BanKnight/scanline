# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（终端写入评审修复 + NSH Extensions 安全模式完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「NSH Extensions 安全模式与终端写入评审修复」（`66866bd`，已推送 `main`）：终端写入 P1/3 低评审问题全修；`NshExtensionLoader` 新增 `safeMode`/`setSafeMode(on)` 对齐 `ExtensionManager`；全量门禁 `nsh check && nsh build && nsh test` 通过（**466 项：465 通过 + 0 失败 + 1 跳过 release 延迟基准**）；GTK 截图 38 张 + Web 1 张 = 39 张（无 UI 改动，未重拍）。

## 本 session 焦点

- **终端写入评审修复（code reviewer 4 项，均已修）**：
  - `terminal/workspace.ts` `resolveTerminalWrite("allow")` 在 `session.send(data)` 后 `session.inputLine.resetLine()` + `resetGhost()` + `bumpInputRevision()`，无换行写入后后续 `terminals.exec`/`blocks.rerun`/`injectCommand` 不能以空行提示拼接（工作区 + UI 回归）。
  - `forgetPanel` 对目标面板 pending `terminalWriteRequest` 调用 `dismissTerminalWrite()` 按拒绝收口记 `deny` 审计（幂等测试）。
  - `kernel/safeChars.ts` `WRITE_UNSAFE_CHAR` 补全 Unicode 15.1 Cf（U+0600–0605、06DD、070F、0890–0891、08E2、FFF9–FFFB、110BD、110CD、13430–1343F）及非 ASCII 空格分隔符（00A0、1680、2000–200A、202F、205F、3000），保留 U+034F；`Namespaces.test.tsx` 增加拒绝码点断言。
  - `terminal/safeText.ts` `terminalWritePreview` 将首尾/全空白中的空格可逆转义为 `\s`，避免审计 `boundedString().trim()` 改写/丢弃空白载荷；仍满足 256 码点最坏 2 倍 ≤512；`TerminalWrite.test.tsx` 4→5 项。
- **NSH Extensions 安全模式（`kernel/nshExtensions.ts`）**：
  - 新增 `safeMode` 与 `setSafeMode(on)`：`start()` 前开启不调用 `backend.activate`、候选记 `blocked`；运行期 `install` 返回 `{ok:false,error:"extension blocked by safe mode"}` 并诊断 `ERR_KERNEL_SAFE_MODE`。
  - 激活后开启安全模式：对所有 `nshOwners` `dropOwner`（回滚 owner/组合/授权并撤销共享 API）并记 `stoppedBySafeMode`；退出时若从未尝试激活则清 blocked 后 `run()` 激活；已回滚则保持 `blocked` + 诊断需重启（NSH 每包至多 activate 一次）。
  - `uninstall`/`rollbackAdded` 清理集合；`buildRecords` 输出 `state:"blocked"`；blocked owner 重启前不可经运行期 `install` 重新准入（`admitOwner` 拒绝；安装结果命中 blocked id 时回滚并 `undoInstalled`）。
  - `NshExtensions.test.tsx` 15→17 项（启动前安全模式；激活后吊销与重启要求 + blocked 重新安装被拒）。
- **reviewer**：security reviewer 本批 API `unexpected EOF` 中止，已人工复核并补 blocked owner 重新准入防护，记录于 changelog；code reviewer 对 terminals.write 的 4 项已全部修复并覆盖测试。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md` 已同步；无 UI 改动，`app/DESIGN.md` 与截图未动。

## 关键决策 / 限制

- 安全模式退出语义：安全模式回滚后不重启不能重新运行已激活 NSH 包；blocked owner 重启前不能经运行期 install 重新准入；新包安装（安全模式关闭时）不受影响。
- 终端写入边界：批准后输入行标记 unknown，后续 exec/rerun/inject 均须拒绝；原始输入永不进白名单；审计 command 为完整可逆转义预览（首尾空白以 `\s` 显示）。
- 此前批次约束仍有效：同 VM 信任模型；无真实 `.nshpkg` 端到端；`nsh.json` 扩展根公钥为 dev-only 占位（发布前替换）；插件管理 UI §3.4 不作交付；RDP 待用户裁决；settings `secret` 仅内存。
- 全局约束：密钥/凭证不入库/不回显；系统命令 argv 数组；不可逆动作先确认（开发期直接提交推送 `main` 已授权）；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案走 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染；page cache 污染只读 fadvise 驱逐后重试。

## 进度

- **已完成**：特性 29 宿主内核/组合内核/授权审计/扩展管理/UI slot/settings 贡献与持久化/NSH Extensions 磁盘加载、运行期安装卸载、trust.requestRule、terminals.write、安全模式及终端写入评审修复；全部已推送 `main`（HEAD `66866bd`）。
- **待办**：见 `docs/gtd/next-actions.md` line 57 后续批次（其余业务命名空间敏感写；NSH Extensions 启停与统一控制、`updates::extensions_to_run` / `${dataDir}` 端到端、用户可见安装/卸载/升级入口；`nshpkg` 应用侧签名包导入/升级；插件管理 UI；第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待裁决；发布前替换公钥与 Windows 真机验收/打包。

## 阻塞 / 风险 / 环境坑

- 门禁命令：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- GTK 截图：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- 测试怪癖：QuickJS `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 前先 `app.clear`；Escape 用 `app.keyboard.press("escape")`；按钮 disabled 用 `app.accessibility(...)?.disabled` 断言；工具调用中避免直接写 `\uXXXX` 字面量（会被解析成真实字符），用 `String.fromCodePoint`/`fromCharCode` 或 Python 生成 ASCII 转义。
- reviewer API 偶发 `unexpected EOF` / connection reset；中止时人工复核并在 changelog 如实记录。
- 链接偶发 `ld` 崩溃/`section ... greater than file size`：仅只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐共享缓存后重试。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；工作区干净。
- `/tmp/scanline-extroot/extroot.secret` 为对应 dev-only 占位根公钥的临时私钥，不得入库或用于发布。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑 harness 文件。

## 下一步

1. 从 `docs/gtd/next-actions.md` 特性 29 后续批次继续（建议先做 NSH Extensions 启停与统一控制，或其余业务命名空间敏感写）。
2. 之后按 GTD 推进平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：安全模式与终端写入评审修复推送后收尾（/handoff save）_
