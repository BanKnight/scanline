# 下一步行动（Next Actions）

> 开干前先看这里；**只放当前可执行动作**。完成后勾选，定期 `/gtd review` 归档到 `docs/archive/`。
> 现状看 [../STATUS.md](../STATUS.md)；里程碑出口标准看 [../feature-roadmap.md](../feature-roadmap.md)。

## @m0-tech-validation（仅 Windows；对应 `docs/feature-roadmap.md` M0）

项目档案：[projects/m0-tech-validation.md](projects/m0-tech-validation.md)

- [ ] nsh Windows hello app 跑通：`nsh run --target windows`
- [ ] nsh Terminal 元素 + ConPTY 接线 spike：重输出场景（cat 大文件 / yes / htop）测延迟与吞吐
- [ ] 验证自定义 ANSI 配色能力（CRT 主题前提）
- [ ] 验证连字能力（DirectWrite 表现）
- [ ] 鼠标上报缺口：向上游提 issue 并评估 PR 可行性
- [ ] Android 样例 APK 可行性验证（约半天，仅可行性、非移植）：nsh Android 样例出包 + Terminal 元素连 SSH 会话
