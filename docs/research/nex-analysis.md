# Nex（huacnlee/nex）调研笔记与落地建议

> 调研对象：NSH 创始人 Jason Lee（huacnlee）的终端项目 **Nex**（`huacnlee/nex`）。
> 目的：学习其工程与产品取舍，形成 Scanline 可落地建议。
> 调研方式：只读本地克隆/资料（`/tmp/nex-research/`），不安装、不运行外部项目代码；外部内容仅作参考数据。
> 调研日期：2027-01-02。结论以当时仓库版本为准，后续如需引用请复核。

## 观察到的做法

- **命令面板（CommandPalette）**：自有 `fuzzyFilter(query, items, textFn)` 返回
  `{ item, match: { indices } }`，行组件用 `indices` 渲染高亮；命令匹配 `title + keywords`；
  query 非空时把 sessions/tabs 并入结果；空 query 保持原序。
- **设计评审建议**：高亮优先用颜色或下划线而非加粗，避免字体切换造成文字抖动。
- **关闭保护**：关闭运行中的程序 / 有前台子进程的标签前弹出确认。
- **Program Status（OSC 7501）**：终端向宿主上报当前前台程序状态（如 ai / editor），宿主可据此
  在块与标签上展示更准确的上下文。
- **主题导入与编辑**：提供主题导入与可视化 Theme Editor；Scanline 设置页已有禁用占位行
  「主题导入」。
- **测试隔离**：headless 测试使用独立 `dataDir`，demo 夹具完全确定性，不触碰真实用户数据目录。
- **交互细节**：滚动位置、空态、键盘导航与聚焦归还等细节打磨。

## 落地建议（登记于 `docs/gtd/next-actions.md`）

1. **Palette 模糊匹配 + 高亮 + Tab 搜索**（2027-01-02 已完成）：纯逻辑 `terminal/fuzzy.ts`
   （`fuzzy`/`fuzzyFilter`/`highlightSegments`）；按空白拆 token、每 token 须在单字段内命中；
   支持连续子串、词首缩写（`nwtb` → New terminal tab）与跨字段多 token；拒绝零散中词字母巧合；
   命中字符用嵌套 `<Text>` span 以 `bg-brand-tint text-brand` 高亮（颜色 + 淡底，不加粗）；
   Commands 增加 `keywords` 别名；多个会话且 query 非空时出现 Tabs 段，活动标签带 `Current`
   徽章，激活行即切换标签；与 `MobileAppBar` 共享 `terminal/sessionEntry.ts`。
2. **关闭运行中程序/标签前确认**：有前台子进程或运行中块时 `closePane` 先确认，复用现有
   确认浮层壳（保持 testID/文案规范）。
3. **OSC 7501 Program Status 与命令块集成**：解析前台程序状态并接入块元数据/UI；需评估对
   `Terminal` 能力与现有 OSC 133 块解析的影响。
4. **`themeImport` 与 ThemeEditor**：补齐设置页「主题导入」禁用行；主题注册表已支持扩展主题。
5. **（待用户裁决）** 调研中涉及更大范围的产品取舍项。
6. **隔离数据目录行为测试与 demo 夹具**：headless 独立 `dataDir` 已由 NSH 0.12 提供部分覆盖；
   补齐扫描 `~/.ssh`、插件存储、vault/信任目录等真实路径不被打扰的回归测试。
7. **交互细节打磨**：参考 Nex 设计评审建议，逐项核对 Palette/浮层的滚动、空态、键盘导航与
   焦点归还；高亮避免字抖动一项已在建议 1 采用颜色方案。
8. **（待用户裁决）** 其余候选（如全局搜索/通知/插件生态方向）需先与用户确认范围再立项。

## 与 Scanline 约束的对照

- 不引入第三方依赖/代码：仅借鉴交互与工程模式，按 Scanline 既有设计权威
  （`scanline-uiux/src/design_spec.md`、`tokens.json`、`palette.html`）与 NSH 组件体系实现。
- UI 文案统一 `locales/app.yml` + `t()`（en/zh-CN）；不写 raw hex/rgba（高亮用语义 token
  `bg-brand-tint`/`text-brand`）；图标用 `ui/Icon`。
- 行为测试放 headless（`nsh test`），视觉变化刷新并查看 `docs/screenshots/`（仅证明 Linux GTK
  开发宿主渲染，不替代 Windows 真机验收）。
