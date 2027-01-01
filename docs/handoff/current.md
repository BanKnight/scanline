# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（NSH Extensions 启停与统一控制完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「NSH Extensions 启停与统一控制」（`4f05a33`，已推送 `main`）：`NshExtensionLoader` 新增单包 `disable/enable/reload`，新增 `ExtensionControl` 统一控制面并接入工作区，`PluginHost.activate` 增加 owner id 冲突护栏；全量门禁 `nsh check && nsh build && nsh test` 通过（**474 项：473 通过 + 0 失败 + 1 跳过 release 延迟基准**）；GTK 截图 38 张 + Web 1 张 = 39 张（无 UI 改动，未重拍）。

## 本 session 焦点

- **NSH Extensions 单包启停（`app/kernel/nshExtensions.ts`、`app/kernel/NshExtensions.test.tsx`）**：
  - 新增记录状态 `disabled`、`disabledOwners`、`listedStates`（保留 NSH 上报 `incompatible`）。
  - `disable(id)`：串行队列内要求已启动且 id 在 `packageIds`；加入 `disabledOwners`、从 `blockedOwners` 删除、清错误；若活跃则 `dropOwner` 吊销共享 API/回滚 owner/组合/授权；保留 `stoppedBySafeMode` 以保证安全模式回滚→禁用→安全模式下启用→关闭安全模式仍要求重启。
  - `enable(id)`：移除禁用；`incompatible` 保持原状态返回 false；安全模式开启时加回 `blockedOwners` + `ERR_KERNEL_SAFE_MODE`；已活跃返回 true；`activateAttempted` 后加 `blockedOwners` + `ERR_KERNEL_RESTART_REQUIRED` 返回 false；未尝试激活则刷新返回 true。
  - `reload(id)`：同一队列内 disable+enable（NSH 包激活后必然需重启）。
  - 禁用 owner 不可经运行期 `install` 重新准入：`admitOwner` 拒绝 `blockedOwners || disabledOwners`；`install` 预检 disabled stagedId 拒绝并记 `ERR_KERNEL_DENIED`；安装结果命中 disabled 时 `dropOwner` + `undoInstalled` + 回滚。
  - `run()` 排除禁用包（安全模式启动与正常启动均如此）；`setSafeMode(false)` 报告重启时跳过 `disabledOwners`；`uninstall`/`rollbackAdded` 清理禁用/列表状态。
- **统一控制面（`app/kernel/extensionControl.ts`、`app/kernel/ExtensionControl.test.tsx`、`app/terminal/workspace.ts`）**：
  - `ExtensionControl` 接收 `{ host, manager?, loader? }`：`list()`/`status()` 合并 host 模块与 NSH 包（按 id 排序去重、host 优先、NSH `source:"nsh"`/`trusted:false`、从 host kernel snapshot/diagnostics 统计 contributions）；`safeMode` getter OR 双源；`setSafeMode(on)` 依次作用两个来源，一侧失败仍尝试另一侧后重抛首个错误；`enable/disable/reload/remove` 按 `sourceOf(id)` 路由（NSH remove 走 `uninstall`，异常返回 false）；`dispose()` 先 `loader?.dispose()` 再经 manager 释放共享 host（无 manager 时直接 `host.dispose()`）。
  - `TerminalWorkspace` 新增 `extensionManager`、`extensionControl` 字段并共享 `plugins`，`dispose()` 经 `extensionControl.dispose()` 收口。
- **owner 冲突护栏（`app/kernel/hostApi.ts`）**：`PluginHost.activate` 在 `loaded.has` 之后检查 `kernel.hasOwner(owner.id)`，命中即报 `ERR_KERNEL_CONFLICT` 返回 false，避免 host 模块接管 NSH loader 已 `syncOwners` 注册的 owner 或改写其 trust 标记；`ExtensionControl.test.tsx` 新增对应测试。
- **测试**：`NshExtensions.test.tsx` 17→20 项、`ExtensionControl.test.tsx` 5 项；全量 474 项（473 通过 + 0 失败 + 1 跳过）。
- **reviewer**：code reviewer 与 security reviewer 本批均 API `unexpected EOF` 中止，已人工复核并补 owner 冲突护栏，如实记录于 changelog/STATUS/GTD。
- **文档**：`app/README.md`、`docs/STATUS.md`、`docs/gtd/next-actions.md`、`docs/changelog.md` 已同步；无 UI 改动，`app/DESIGN.md` 与截图未动。

## 关键决策 / 限制

- NSH 包只在启动时 activate 一次：禁用后重新启用/重载须重启（`ERR_KERNEL_RESTART_REQUIRED`）；安全模式回滚后的包同理。
- 启停/安全模式状态仅内存，重启后按 NSH 列表恢复；同 VM 下吊销只覆盖宿主共享 API、owner 状态与贡献，已加载包自身的 JS 副作用需重启清除。
- 跨来源 id 冲突：host 模块不能接管已存在 kernel owner（`ERR_KERNEL_CONFLICT`）；NSH loader 的 `run`/`admitOwner` 同样拒绝已有 host owner；`ExtensionControl.list()` 在重复 id 时 host 条目优先显示。
- 此前批次约束仍有效：同 VM 信任模型；无真实 `.nshpkg` 端到端；`nsh.json` 扩展根公钥为 dev-only 占位（发布前替换）；插件管理 UI §3.4 不作交付；RDP 待用户裁决；settings `secret` 仅内存。
- 全局约束：密钥/凭证不入库/不回显；系统命令 argv 数组；不可逆动作先确认（开发期直接提交推送 `main` 已授权）；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案走 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染；page cache 污染只读 fadvise 驱逐后重试。

## 进度

- **已完成**：特性 29 宿主内核/组合内核/授权审计/扩展管理/UI slot/settings 贡献与持久化/NSH Extensions 磁盘加载、运行期安装卸载、trust.requestRule、terminals.write、安全模式、单包启停与统一控制；全部已推送 `main`（HEAD `4f05a33`）。
- **待办**：见 `docs/gtd/next-actions.md` line 57 后续批次（其余业务命名空间敏感写；NSH Extensions `updates::extensions_to_run` / `${dataDir}` 端到端对齐、用户可见安装/卸载/升级入口；`nshpkg` 应用侧签名包导入/升级；插件管理 UI（消费 `ExtensionControl`）；第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机/§7.6 细节、Web 远程会话）；RDP 待裁决；发布前替换公钥与 Windows 真机验收/打包。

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

1. 从 `docs/gtd/next-actions.md` 特性 29 后续批次继续（建议先做其余业务命名空间敏感写，或 NSH Extensions `updates::extensions_to_run`/`${dataDir}` 端到端对齐与用户可见安装/卸载/升级入口）。
2. 之后按 GTD 推进 `nshpkg` 导入/升级、插件管理 UI（消费 `ExtensionControl`）、第一方功能迁移、平台铺开收尾与发布前事项；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：NSH Extensions 启停与统一控制推送后收尾（/handoff save）_
