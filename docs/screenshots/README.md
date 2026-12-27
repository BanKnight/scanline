# 当前版本 UI 截图

本目录始终保存最新版本的真实渲染截图。UI 改动后必须刷新、查看并随改动同步（约定见 `AGENTS.md`「关键约定」）。

> 采集环境：Linux 无头 GTK 开发宿主（`xvfb-run` + `nsh test --target linux --headless`），最后刷新 2026-12-28。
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

## 刷新

截图由 `app/.visual/Capture.test.tsx` 生成。`.visual/` 是隐藏目录，默认 `nsh test` 不会发现它（headless 运行不绘制画面，截图需要真实平台目标）：

```sh
cd app
. "$HOME/.cargo/env"
xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless
```

运行后六张图覆盖写入本目录。请先确认 `nsh check && nsh build && nsh test` 通过，再刷新并打开截图核对。
