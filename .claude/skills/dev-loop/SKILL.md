---
name: dev-loop
description: Scanline 的日常开发与验证循环：TSX 优先/少编译、Linux 无头快反馈（headless / tui / web / Xvfb GTK）、Windows 真平台验收边界与 CI/远程机。开始 NSH 开发、选择验证手段或判断某风险能否在本机验证时用。
---

# dev-loop — 日常开发与验证循环

当前开发机为 **Linux 无头环境**；Windows 是 M0–M3 唯一验收平台。先加载官方 `nsh` skill 与对应模式指南；本 skill 只写 Scanline 的项目裁决与操作矩阵，不复制 NSH 文档。

## 1. TSX 优先、少编译

- 开发期大多数改动落在 TSX：UI、slot、命令块展示、插件/策略逻辑、设置与交互状态。
- Rust nshm 只承载原生热路径与平台能力（PTY、VT/网格/块存储、原生组件逃生舱等）；保持 Rust 面小、稳定，避免日常 Cargo 重编译。
- mixed 模式：TSX 编辑热更新；Rust 编辑会重建并重启，状态重置。
- “少编译”不等于跳过检查：每次改动按模式跑 `nsh check` + `nsh build`；headless 测试证明行为，不证明视觉。
- Rust 构建使用 `huacnlee/cargo`（共享构建产物并限制 build 目录体积）。

## 2. 验证阶梯（从快到慢）

| 层 | 命令 | 能证明 | 不能证明 |
|---|---|---|---|
| 类型/打包 | `nsh check`；`nsh build` | 类型、打包错误 | 运行行为、视觉 |
| 行为 | `nsh test`（默认 headless） | 逻辑、组件交互、插件、OSC 133 解析；可用 `modules`/`network` stub | 不绘制界面 |
| 终端 | `nsh test --target tui` | 内存 terminal renderer；`app.screenshot("cells.json")` 输出 `nsh-tui-cells` JSON | 桌面 GUI 布局与像素 |
| Web 视觉 | `nsh test --target web` | 无头 Chrome/Edge/Chromium 中的真实 HTML/CSS、真实输入、PNG 截图 | 本地 PTY；Windows 原生渲染 |
| Linux GTK | `nsh test --target linux --headless`（需 Xvfb） | 真实 GTK/Pango 宿主、PNG 截图 | Windows DirectWrite/ConPTY |
| Windows 验收 | `nsh test --target windows`；`nsh run --target windows` | Win32 宿主、ConPTY、DirectWrite、打包、性能 | 需要 Windows 环境 |

- 命令与选项细节以 `.claude/skills/nsh/` 及其 references 为准。
- `app.screenshot(path)` 在图形目标返回 PNG，在 `tui` 返回 cell JSON；只保存路径不检查内容不算验证。
- 可见改动至少完成一次截图或 cell 快照复核；headless 通过不能替代视觉检查。

## 3. 无头环境的人工查看

- 本地交互预览：`nsh run --target tui`（SSH/当前终端可用）。
- 远程浏览器预览：服务器跑 `nsh run --target web`；dev server 会在局域网监听并打印 URL。无本地浏览器时用 SSH 端口转发（例如 `ssh -L 8790:127.0.0.1:8790 <host>`）；端口以实际输出为准。
- 开发服务器没有 hardening，不要直接暴露公网。
- 截图和 cells JSON 作为测试 artifact 保存/审阅。

## 4. 让 Scanline 能在 Linux 上先开发

- 抽象终端字节源（如 `TerminalTransport` / `ByteSource`）：web/test 使用 mock 或 replay 字节流；真实 portable-pty/ConPTY 仅桌面宿主接入。
- 原因：NSH 的 `modules` stub 只支持 headless；`--target web` 下 native module 导出是占位值，不能依赖测试层注入。因此 mock 要放在应用层。
- 这样 CRT 主题、命令块 UI、插件 slot、设置页、OSC 133 解析都能先在 Linux 无头环境发展，不依赖 Windows 机器。
- Linux 上可用 portable-pty 的 Linux PTY 路径先验数据通路与吞吐；ConPTY 仍需 Windows 必验。

## 5. Windows 必验项（不能用 Linux/web 代替）

- ConPTY 路径与 Windows PTY 行为、吞吐、延迟；
- DirectWrite 字体、连字、Windows 渲染与性能；
- Win32 宿主、Windows 打包/WebView2；
- 目标 Windows 宿主上的 `nshpkg` 沙箱/隔离发布级验证；
- 任何仅 Windows 的 platform 分支。

接入方式：CI runner（如 GitHub Actions `windows-latest` + 官方 `setup-nsh`）跑回归门禁；需要交互调试的 spike 用远程 Windows 机。

## 6. 快反馈习惯

- 改 UI 先跑 headless 行为测试，再出 web/GTK 截图；修改 `Terminal`/命令块优先用 TUI cells 快照。
- 用 `nsh test --trace` 定位多余 mount/视图重建；`--limits` 检查宿主资源限制；`nsh run --fps` 看帧率与资源。
- 测试按 `platform` 参数化，避免把 Linux/web 行为写死进 Windows 断言。
- Linux 无头开发机工具链尚未安装时，先完成安装与 hello app 回路验证，再把结果记为验证证据。
