# 当前状态（current.md — 滚动更新）

> 最后更新：2027-01-01（特性 29 NSH `Extensions` 磁盘加载与共享 API 限制完成、reviewer 加固、门禁全过并推送 `main`）

## 一句话状态

HEAD 为特性 29「NSH `Extensions` 磁盘加载」（`3072048`，已推送 `main`）：新增 `NshExtensionLoader` 并在 `TerminalScreen` 启动时加载已安装扩展；共享 API 改为仅限已安装扩展 owner 的受限 facade（拒绝宿主/受信任 owner、`{replace:true}`、`secret` 读取）；`nsh.json` 增加 `extensions` 清单与 dev-only 占位根公钥；全量门禁 `nsh check && nsh build && nsh test` 通过（**445 项：444 通过 + 0 失败 + 1 跳过 release 延迟基准**）。

## 本 session 焦点

- **特性 29 · NSH `Extensions` 磁盘加载（`3072048`）**：
  - `app/kernel/nshExtensions.ts`：`NshExtensionLoader`（`Extensions.list()`/`activate(api)` 默认可注入后端、`start()` 幂等、`statuses()` 净化有界副本、`dispose()`）；manifest id 校验去重、仅 `running`/`trial`；与既有宿主 owner 冲突跳过并报 `ERR_KERNEL_CONFLICT`；按现有 owner 数计算容量并报 `ERR_KERNEL_LIMIT`；list/activate 抛错、畸形条目/结果隔离上报；失败 owner 清理注册/组合/授权并移出 owner 集，成功 owner 保留；pending dispose 回滚本次新增 owner 并清空实时允许集合；`statuses()` 剥离控制/双向字符并截断。
  - `app/kernel/hostApi.ts`：`createExtensionApi(..., boundOwner?, allowedOwners?)` 新增受限模式（只允许集合内 owner、拒绝 `{replace:true}`、拒绝经共享 API 读取 secret 设置）；新增 `PluginHost.apiForOwners(owners)` 返回共享受限 facade（读取实时集合）；`PluginHost.api` 与 `apiFor(owner)` 语义不变。
  - `app/terminal/workspace.ts` / `TerminalScreen.tsx`：`TerminalWorkspaceOptions.nshExtensions` 注入后端（`null` 禁用）、`startNshExtensions()` 单次启动并将异常转为诊断、`dispose()` 先释放 loader；`TerminalScreen` 在 configure 后的 effect 中启动。
  - `app/nsh.json`：增加 `"extensions": { "api": "1.0", "roots": ["IXt+…N30="] }`；该公钥为 dev-only 占位根（对应临时私钥在 `/tmp/scanline-extroot`，未入库），发布前必须替换为离线正式根密钥。
  - 测试：`app/kernel/NshExtensions.test.tsx` 8 项（正常激活/失败回滚、list/activate 抛错隔离、owner 上限、共享 API 拒绝宿主 owner/替换/secret 读取、宿主 owner 冲突保留宿主状态、pending dispose 回滚与撤权、畸形元数据/错误净化、workspace 幂等启动）。
- **reviewer**：security reviewer 返回 6 项发现，已修 4 项（共享 API 未绑定、宿主 owner 冲突回滚销毁、pending dispose 残留/不撤权、畸形结果/元数据净化）；其余为同批 NSH 包无包身份隔离与占位根公钥风险，已登记为限制/发布前事项。code reviewer 因 API `unexpected EOF` 中止，已人工复核。

## 关键决策 / 限制

- **NSH 共享 API 信任边界**：NSH `Extensions.activate(api)` 只传同一个 API、不带包身份（ADR 0002）；共享受限 facade 封堵宿主/受信任 owner（如 `core`）、贡献替换和 secret 读取，但同批已安装扩展之间仍可互相冒用 owner（同 VM 信任模型接受范围）；owner 仍是归属标签而非安全边界。
- **NSH 包生命周期**：加载的包不进入 `PluginHost.loaded`，暂不支持单独 uninstall、安全模式、enable/disable、包级 cleanup；待后续管理 UI/生命周期接入；`nsh test` 无启动器扩展（`Extensions.list()` 为空），真实磁盘包激活待打包/启动器路径端到端验证。
- **扩展清单根公钥**：`app/nsh.json` 的 `extensions.roots` 为 dev-only 占位，不得用于发布包；发布前替换并建立离线根密钥/证书 scope/吊销轮换流程（见 GTD 发布前项）。
- **此前批次约束仍有效**：settings `secret` 仅会话内存；`scanline.toml` `[plugin_settings."<owner>"]` 明文持久化 text 设置；owner 绑定覆盖 `apiFor`/`ExtensionManager`；插件管理 UI §3.4 不作交付；RDP 排期待定；`nsh.json` app id 仍为占位 `com.example.scanline`。
- **长期约束**：密钥/凭证不入库、不回显；系统命令一律 argv 数组；不可逆动作先确认，开发期直接提交推送 `main` 已授权；不改 `.zcode/workflows/uiux-regression-qa.dwf.ts`、`scanline-uiux/`；不建旧路径；UI 文案统一 `locales/app.yml` + `t()`；截图仅证明 Linux GTK 开发宿主渲染，不替代 Windows 真机验收；page cache 污染只读 `posix_fadvise(POSIX_FADV_DONTNEED)` 驱逐后重试，不删/改共享缓存。

## 进度

- **已完成**：特性 26 批 D、特性 29 settings 贡献/持久化/安全加固/安全收紧、NSH `Extensions` 磁盘加载均已推送 `main`（HEAD `3072048`）。
- **待办**：见 `docs/gtd/next-actions.md` —— 特性 29 后续（业务命名空间敏感写/执行审批接入、NSH Extensions 生命周期/uninstall/安全模式/`${dataDir}` 端到端、`nshpkg` 签名安装/升级回滚、管理 UI、第一方功能迁移）；平台铺开收尾（macOS/zsh、Android APK/真机与 §7.6 细节、Web 远程会话）；RDP 待用户裁决；发布前事项（替换 dev-only 扩展根公钥、Windows 真机验收/打包）。

## 阻塞 / 风险 / 环境坑

- **门禁命令**：
  ```sh
  export RUSTC=/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin/rustc
  export PATH="/home/deploy/.rust-toolchains/rust-1.101.0-repaired/rustc-bin:$HOME/.cargo/bin:$HOME/.local/bin:/usr/bin:/bin"
  cd /home/deploy/workspace/scanline/app && nsh check && nsh build && nsh test
  ```
- **GTK 截图命令**：`xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" nsh test .visual/Capture.test.tsx --target linux --headless --filter "<名称>"`。
- **测试运行时怪癖**：QuickJS 中 `Map.get` 对约 518+ 字符键返回 undefined；`app.type` 追加而非替换，输入前先 `app.clear`；`registerSetting` 返回幂等 disposer，重复注册需先 dispose 或 `{ replace: true }`。
- **reviewer API 怪癖**：code reviewer 本批因 API `unexpected EOF` 中止（security 成功）；中止时人工复核并在 changelog 如实记录。
- **链接失败怪癖**：偶发 `ld returned 1 exit status`/`section ... greater than file size` 时只读 fadvise 驱逐 page cache 后重跑。

## 易丢的关键上下文

- 提交 trailer：`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；本 handoff 提交后工作区干净。
- `/tmp/scanline-extroot/extroot.secret` 是对应占位根公钥的临时开发私钥，仅供本地实验，不得入库或用于发布。
- 待用户批准事项：之前发出的 reflect 请求（沉淀 Linux 无头开发验证策略与 TSX 优先、少编译原则到 harness）尚未获批，未编辑任何文件。

## 下一步

1. 按 `docs/gtd/next-actions.md` 推进特性 29 后续批次：优先业务命名空间敏感写/执行操作接入审批与信任审计，或 NSH Extensions 生命周期（包级 cleanup/uninstall/安全模式/`${dataDir}` 端到端）与 `nshpkg` 签名安装/升级回滚。
2. 平台铺开收尾与发布前事项按 GTD 顺序处理；RDP 排期等待用户裁决。

_最后更新：2027-01-01 · 触发原因：特性 29 NSH Extensions 磁盘加载推送后收尾（/handoff save）_
