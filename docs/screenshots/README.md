# 当前版本 UI 截图

本目录始终保存最新版本的真实渲染截图。UI 改动后必须刷新、查看并随改动同步（约定见 `AGENTS.md`「关键约定」）。

> 采集环境：Linux 无头 GTK 开发宿主（`xvfb-run` + `nsh test --target linux --headless`），最后刷新 2026-12-29（共 13 张）。
> 截图只证明 Linux GTK 开发宿主的渲染，不能替代 Windows 真机验收（见 `docs/gtd/waiting.md`）。
> 采集脚本会先在终端执行清洁命令（`PS1='scanline$ '`、清空 `PROMPT_COMMAND`、OSC 标题设为 `Scanline`、`clear`），
> 因此仓库里的截图不含构建机的用户名/主机名提示符或窗口标题。

| 文件 | 内容 |
| --- | --- |
| `current-light.png` | 默认桌面窗口（请求 1240×710，内容 1236×706），light，en-US，真实 shell |
| `current-dark.png` | 同尺寸，dark |
| `current-compact.png` | 窄窗口（请求 560×600，内容 556×596），light，en-US；compact 布局隐藏副标题、PID 与主题标签 |
| `current-zh-CN.png` | 默认桌面尺寸，light，zh-CN；状态条等文案显示中文（「运行中」） |
| `current-amber.png` | 默认桌面尺寸，light，en-US；CRT 主题 `amber`（终端面 `#0F0D08`，ANSI 16 色按 `tokens.json` `$amber`） |
| `current-ice.png` | 默认桌面尺寸，light，en-US；CRT 主题 `ice`（终端面 `#080D11`，ANSI 16 色按 `tokens.json` `$ice`） |
| `current-split.png` | 默认桌面尺寸，light，en-US；标签 + 分屏：左窗格 2 个标签（第 2 个激活）、右窗格 1 个标签（焦点窗格带品牌内描边），每窗格标签条含 `+` 与分屏菜单 |
| `current-search.png` | 默认桌面尺寸，light，en-US；回滚搜索：`Ctrl+F` 后输入 `healthcheck`，右上浮层显示 `1/3`、`Aa`/`.*`/`↑`/`↓`/`✕`、`Line 2` 预览，状态条同步 `Search 1/3 · Enter next` |
| `current-blocks.png` | 默认桌面尺寸，light，en-US；命令块抽屉：右上 `w-[380px]` 面板列出 5 个伪造 OSC 133 块（`git pull` ok、`cargo test` exit 101 + Explain failure、`git status`、`docker logs`、`cargo build`），终端清屏为 `scanline$`；抽屉滚在末尾，捕获的第一条清洁命令块在视口上方；2026-12-28 reviewer 修复后按新命令行/动作行间距重拍 |
| `current-paste-confirm.png` | 默认桌面尺寸，light，en-US；多行粘贴确认浮层：`Ctrl+V` 后显示「Paste multiple lines?」「The clipboard has 3 lines.」「First line: git pull --ff-only」与 Cancel/Paste 按钮，`term` 0.45 遮罩 |
| `current-palette.png` | 默认桌面尺寸，light，en-US；`Ctrl+K` 命令面板：`w-[640px]`、`r-btn` 圆角卡片，AI 生成行置顶并默认选中（`bg-tint`、无品牌描边），其后 Commands / Snippets 分组（示例片段 `Greet`、`Tail app logs`、`Show files`），footer 显示 `↑↓ select · Enter run · Esc close` 与 `Ollama` 本地状态 |
| `current-ghost.png` | 默认桌面尺寸，light，en-US；历史 ghost 补全：`echo scan` 后终端底部 `terminal-surface` 条显示完整候选 `echo scanline-completion`（`font-mono`，前缀 `term-ink` + 后缀 `term-ink-2`）与 `Tab to accept · Esc to ignore`，状态条 chip 为 `Completion: local history` |
| `current-ai-explain.png` | 默认桌面尺寸，light，en-US；清屏（隐藏 OSC 133 脚手架）后命令块抽屉内展开第 5 个失败块（`cargo test`，exit 101）的 AI 解释：恒深终端面 `term-brand-tint`/`term-brand` 头部（`sparkles` + `AI explanation` + `term-ghost` close）、来源行 `Only this block · Ollama (local)`、本地 mock 返回的解释正文、Copy explanation / Regenerate / Generate fix 动作 |

## 刷新

截图由 `app/.visual/Capture.test.tsx` 生成。`.visual/` 是隐藏目录，默认 `nsh test` 不会发现它（headless 运行不绘制画面，截图需要真实平台目标）：

```sh
cd app
. "$HOME/.cargo/env"
xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless
```

运行后十三张图覆盖写入本目录。请先确认 `nsh check && nsh build && nsh test` 通过，再刷新并打开截图核对。
