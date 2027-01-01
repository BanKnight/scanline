# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 NSH `Extensions` 运行期安装/卸载与升级保留护栏完成、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「NSH `Extensions` 运行期安装/卸载与升级保留护栏」（`3d18227`，已推送 `main`）：`NshExtensionLoader` 新增 `install(source)`/`uninstall(id)`、零候选也先 `activate` 保存共享 API、动态 owner 准入与失败/卸载回滚；全量门禁 `nsh check && nsh build && nsh test` 通过（**452 项：451 通过 + 0 失败 + 1 跳过 release 延迟基准**）。

## 本 session 焦点

- **特性 29 · NSH Extensions 运行期安装/卸载（`3d18227`）**：
  - `app/kernel/nshExtensions.ts`：`NshExtensionsBackend` 增加可选 `install(source)`/`uninstall(id)`（默认映射 NSH `Extensions.install`/`uninstall`）；`NSH_EXTENSION_MAX_PACKAGE_BYTES = 64 MiB`；`start()` 无论是否有候选都调用一次 `backend.activate(受限 api)`（NSH install 前置）；内部队列串行启动/安装/卸载；`install` 校验 source（合法扩展 id；非空且 ≤64 MiB 的 Uint8Array/ArrayBuffer）、后端支持、staged 新包 owner 容量（升级不受满载阻断）；返回净化 `{id, ok, error?}`；`admitOwner` 仅在安装窗口准入至多一个未知合法非宿主 owner（升级 staged 已安装 id 禁用新准入），结果 id 不匹配/失败回滚；失败升级保留旧 owner（NSH 恢复旧 generation）；`uninstall` 仅允许本 loader 列出的非宿主 NSH 包，后端失败保留状态，成功后回滚注册/组合/授权并撤共享 API；`refreshRecords` 合并列表/记录、补可卸载集合与失败/成功条目；`dispose` 清理 pending 安装准入。
  - `app/kernel/hostApi.ts`：`createExtensionApi(..., allowedOwners?, admitOwner?)` 与 `PluginHost.apiForOwners(owners, admitOwner?)` 增加受限准入回调；原有绑定/受限语义不变。
  - 测试：`app/kernel/NshExtensions.test.tsx` 由 8 项增至 15 项（新增 7 项：空列表保存 API、运行期安装准入/卸载撤权、仅一个未知 owner 准入与宿主/secret/失败回滚、失败升级保留与成功升级、卸载拒绝/后端失败保留、source/后端/容量校验、pending install dispose、畸形结果/拒绝净化）。
- **reviewer**：code reviewer 与 security reviewer 均因 API `unexpected EOF` 中止；人工复核并修复满载升级预检误阻断、dispose 迟到 `apiReady`、`refreshRecords` 可卸载集合/记录补全，并补 pending install dispose 回归测试。

## 关键决策 / 限制

- **NSH 共享 API 与动态准入**：同一 VM 所有 NSH 包共用一个受限 facade；安装窗口内至多准入一个未知合法非宿主 owner，最终仅在 NSH 成功结果 id 与准入 id 匹配时保留。同批已加载包理论上可在安装窗口干扰唯一准入（ADR 0002 同 VM 信任模型接受范围，不构成宿主/secret 越权）；owner 仍是归属标签而非安全边界；受限 facade 封堵宿主/受信任 owner、`{replace:true}`、secret 读取。
- **运行期安装/卸载证据边界**：以注入后端测试 + `nsh check`/`nsh build` 验证；尚无真实签名 `.nshpkg` 磁盘安装/升级/卸载端到端证据，`nsh test` 无启动器扩展；包仍不进入 `PluginHost.loaded`；未接安全模式/启停、`updates::extensions_to_run`/`${dataDir}` 对齐、用户可见安装/卸载/升级入口与管理 UI。
- **扩展清单根公钥**：`app/nsh.json` 的 `extensions.roots` 仍为 dev-only 占位，不得用于发布包；发布前替换为离线正式根密钥并建立证书 scope/吊销轮换流程（见 GTD 发布前项）。
- **此前批次约束仍有效**：settings `secret` 仅会话内存；`scanline.toml` `[plugin_settings."<owner>"]` 明文持久化 text 设置；owner 绑定覆盖 `apiFor`/`ExtensionManager`；插件管理 UI §3.4 不作交付；RDP 排期待定；`nsh.json` app id 仍为占位 `com.example.scanline`。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：特性 26 批 D、特性 29 settings 贡献/持久化/安全加固/安全收紧、NSH `Extensions` 磁盘加载、NSH `Extensions` 运行期安装/卸载均已推送 `main`（HEAD `3d18227`）。
- **待办**：见 `docs/gtd/next-actions.md` —— 特性 29 后续（业务命名空间敏感写/执行审批接入、NSH Extensions 安全模式/启停与 `${dataDir}`/`updates::extensions_to_run` 端到端、`nshpkg` 应用侧导入/升级入口、管理 UI、第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机与 §7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前事项（替换 dev-only 扩展根公钥、Windows 真机验收/打包）。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 追加而非替换，输入前先 `app.clear`；`registerSetting` 返回幂等 disposer，重复注册需先 dispose 或 `{ replace: true }`。
- **reviewer API 怪癖**：本批 code/security reviewer 均因 API `unexpected EOF` 中止；中止时人工复核并在 changelog 如实记录。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；本 handoff 提交后工作区干净。
- `/tmp/scanline-extroot/extroot.secret` 是对应占位根公钥的临时开发私钥，仅供本地实验，不得入库或用于发布。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑任何文件。

## 下一步

1. 按 `docs/gtd/next-actions.md` 推进特性 29 后续批次：优先业务命名空间敏感写/执行操作接入审批与信任审计，或 NSH Extensions 安全模式/启停与 `${dataDir}`/`updates::extensions_to_run` 端到端、`nshpkg` 应用侧导入/升级入口。
2. 平台铺开收尾与发布前事项按 GTD 顺序处理；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：特性 29 NSH Extensions 运行期安装/卸载推送后收尾（/handoff save）_
