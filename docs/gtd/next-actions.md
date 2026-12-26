# 下一步行动（Next Actions）

> 开干前先看这里；**只放当前可执行动作**。完成后勾选，定期 `/gtd review` 归档到 `docs/archive/`。
> 现状看 [../STATUS.md](../STATUS.md)；里程碑出口标准看 [../feature-roadmap.md](../feature-roadmap.md)。

## @m0-tech-validation（仅 Windows；对应 `docs/feature-roadmap.md` M0）

项目档案：[projects/m0-tech-validation.md](projects/m0-tech-validation.md)

> **优先级（2026-12-26 拍板）**：先完成三个核心裁决——① NSH 内置模拟器缺口与 OSC 133 适配路径；② Terminal + ConPTY 接线；③ 插件内核与 `nshpkg` 隔离。三项有结论后，再补插件契约、SSH 栈、shell integration 与信任层 ADR。

- [ ] nsh Windows hello app 跑通：`nsh run --target windows`
- [ ] Rust 构建工具链：安装 huacnlee/cargo（NSH 官方推荐），验证跨项目共享构建产物与 build 目录体积限制
- [ ] NSH Terminal + ConPTY 最小接线 spike：Rust nshm 封装 portable-pty / ConPTY，`write_bytes` / `onData` / `onResize` 通路；重输出场景（cat 大文件 / yes / htop）测延迟与吞吐；验证非 UTF-8 字节分片与多会话
- [ ] NSH 内置模拟器能力清单实测：OSC 133 适配路径（内置事件 vs 原生 tee 解析）、鼠标上报（htop / vim）、结构化网格/文本访问、回滚 reflow；逐项记录「通过 / 缺口 / 替代方案」
- [ ] 命令块适配层 spike：PTY 原始字节 tee + OSC 133 A/B/C/D 解析 + 块存储原型，验证与 NSH Terminal 输出的映射；确认是否触发 `TerminalEmulator` swap API 接成熟库
- [ ] 插件内核选型 spike：实测 Cordis 核心在 NSH QuickJS 下的兼容性 vs 轻量 TS 内核；最小验证 service / inject / typed events / effects / disposer
- [ ] `nshpkg` 第三方插件 spike：自签包加载、UI slot + 命令注册、capability 收窄、多插件隔离粒度与资源限制、卸载/重载回滚
- [ ] 验证自定义 ANSI 配色能力（16 色 `palette` 与 256 色行为；CRT 主题前提）
- [ ] 验证连字能力（DirectWrite 表现）
- [ ] 鼠标上报缺口：向上游提 issue 并评估 PR 可行性（内置模拟器实测缺失时）
- [ ] Android 样例 APK 可行性验证（约半天，仅可行性、非移植）：nsh Android 样例出包 + Terminal 元素连 SSH 会话
