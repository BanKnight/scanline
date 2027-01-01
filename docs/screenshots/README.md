# 当前版本 UI 截图

本目录始终保存最新版本的真实渲染截图。UI 改动后必须刷新、查看并随改动同步（约定见 `AGENTS.md`「关键约定」）。

> 采集环境：Linux 无头 GTK 开发宿主（`xvfb-run` + `nsh test --target linux --headless`，40 张）与 Chromium Web 目标（`chrome-headless-shell`，`current-web.png` 1 张；Web 图最后刷新 2026-12-30），GTK 图最后刷新 2027-01-01（共 40 张；本目录共 41 张；终端面默认带 CRT 扫描线叠层 `scanlines`，特性 23；左侧为 48px 活动栏）。
> 截图只证明 Linux GTK 开发宿主与 Chromium Web 目标的渲染，不能替代 Windows 真机验收（见 `docs/gtd/waiting.md`）。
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
| `current-trust-approval.png` | 默认桌面尺寸，light，en-US；执行审批浮层（`ApprovalApp.tsx`）：`w-[560px]` 卡片 + `term` 0.45 遮罩，红头 `warning` + `Execution approval`，来源行 `agent plugin · terminal · push local 3 commits`，`git push --force origin main` 命令框，`Impact preview` 警示框（force push / cannot be undone），Allow once / Add to allowlist / Deny 三选，状态条 `Approval pending — output stays visible`，终端保持 `scanline$` 可见 |
| `current-trust-rule-approval.png` | 默认桌面尺寸，light，en-US；扩展白名单规则请求确认浮层（`TrustRuleApprovalApp.tsx`）：同款 `w-[560px]` 卡片 + `term` 0.45 遮罩，红头 `warning` + `Allowlist request · plugin asks to add a rule`，`Request source: plugin:demo`，`^cargo (build|test)$` 规则框，`Scope: Global`，说明框，Add to allowlist / Deny 两选，底部审计说明，终端保持 `scanline$` 可见 |
| `current-trust-rule-removal.png` | 默认桌面尺寸，light，en-US；扩展撤销白名单规则请求确认浮层（`TrustRuleRemovalApp.tsx`）：同款卡片与遮罩，红头 `warning` + `Revoke trust rule · plugin asks to remove`，`Request source: plugin:demo`，预先写入的 `^cargo (build|test)$` 规则框，`Scope: Global`，移除说明框，danger `Remove rule` / secondary `Deny` 两选，底部移除审计说明，终端保持 `scanline$` 可见 |
| `current-terminal-write.png` | 默认桌面尺寸，light，en-US；扩展终端写入请求确认浮层（`TerminalWriteApp.tsx`）：同款 `w-[560px]` 卡片 + `term` 0.45 遮罩，红头 `warning` + `Terminal input · plugin asks to write`，`Request source: plugin:demo`、`Target: Scanline`、`Task: inspect repo state`，黑底等宽预览框 `Input preview (22 chars)` + `git status\ncargo test\r`，换行警示条（`Contains line breaks — the session may execute the input immediately.`），文本原样写入且绕过审批/白名单、预览转义说明框，Write to terminal / Deny 两选，底部说明原始终端输入永不进白名单；未批准、终端保持 `scanline$` 可见 |
| `current-session-close.png` | 默认桌面尺寸，light，en-US；扩展会话关闭请求确认浮层（`SessionCloseApp.tsx`）：同款 `w-[560px]` 卡片 + `term` 0.45 遮罩，红头 `warning` + `Close session · plugin asks to close`，`Request source: plugin:demo`、`Target session: Scanline`、`Task: close idle session`，关闭即终止会话与 shell 进程及运行中命令的警示框，`Close session`（danger）/ `Deny`（secondary）两选，底部说明会话关闭永不进白名单且两种选择均记入信任审计；未批准、终端保持 `scanline$` 可见 |
| `current-trust-rules.png` | 默认桌面尺寸，light，en-US；信任规则 push 视图（`TrustRulesApp.tsx`）：44px 头（`‹ Back` / `Trust rules` / `⋯`）、brand 35% 引导条、4 条规则（`^git status$`、`^cargo (test|check)$` 全局；`^docker logs .*$` 终端会话；`.*` 宽匹配警示 + Warning chip）、Add rule 行、状态条 `Trust rules` |
| `current-block-detail.png` | 默认桌面尺寸，light，en-US；块详情 push 视图（`M3App.tsx` 第 4 块 `docker logs scanline-dev`）：44px 头（`‹ Back` / `Block details · docker logs` / `⋯`）、`Failed · exit code 1` 等元数据 chips、命令框、输出全文（`Error response from daemon…`）、AI explanation（`Only this block · Ollama local` + Regenerate）、审计轨迹时间轴（Block created / Local execution / Exit code 1 / AI explanation generated） |
| `current-history.png` | 默认桌面尺寸，light，en-US；活动栏「块历史」视图：`3 blocks · 1 sessions`、搜索框、会话筛选 chip、结果筛选 chips、3 张块卡（`git pull --ff-only` ok、`cargo test --release` exit 101、`git status` ok，含命令/输出预览/Copy/Details），左侧 48px 活动栏高亮第三项 |
| `current-settings.png` | 默认桌面尺寸，light，en-US；活动栏「设置」视图：桌面双栏（左侧 200px 9 组导航，右侧 Appearance 组）——主题族三行试穿（由公开 themes 注册表驱动，Phosphor/Amber/Ice 与扩展主题均可出现，选中 chip）、配色 Segmented、扫描线 Switch、主题导入禁用行；说明文案「Changes save to scanline.toml and apply without restarting.」 |
| `current-settings-plugin.png` | 默认桌面尺寸，light，en-US；设置页 Plugins 组（`.visual/PluginSettingsApp.tsx`）：引导条（插件通过签名扩展 API 扩展 Scanline；宿主模块可启用/禁用/重载；NSH 包仅在启动时激活、重启用/重载需重启；可在下方安装已签名的 `.nshpkg` 包（相同 id 会升级）并在 NSH 包行卸载；安全模式阻止未受信任插件与安装包；插件设置保存到 scanline.toml 的 `[plugin_settings]`，文本设置明文保存而凭据建议使用内存 secret 设置）；`Safe mode` Switch（关）；`Plugin package` 行（hint 说明选择已签名 `.nshpkg`）+ `Install package…` 按钮；未托管只读 owner `core`（`7 commands · 0 UI · 0 settings · 0 diagnostics`，含经公开 commands API 注册的 7 个第一方 Ctrl+K 命令）与 `demo`（`4 settings`）；托管宿主模块 `demo.host`（Host module · v2.0.0 · third-party、`0 commands · 0 UI · 0 settings · 0 diagnostics`、Disabled chip、Enable 按钮）；`Plugin settings` 分组四行——`Auto sync` Switch 开启、`Sync mode` Select `Strict`、`Mirror path` 文本框 `/srv/mirror` + 禁用的 Apply（未改动时禁用）、`Access token` 掩码输入（空值，hint 说明仅内存不写入 scanline.toml）+ 禁用的 Apply |
| `current-agent-pane.png` | 默认桌面尺寸，light，en-US；agent 窗格（`AgentPaneApp.tsx`）：右侧 380px split（`sparkles` + `agent · Claude Code` + `⋯`/`✕`）、两条 done 步骤、待审批行、inline 审批卡（`cargo bench --bench latency`，Allow/Deny）、底部输入 `Tell the agent…`，状态条 `Agent 1 waiting for approval` 与标签下缘进度/等待角标 |
| `current-agent-radar.png` | 默认桌面尺寸，light，en-US；Agent 活动板（`AgentRadarApp.tsx`）：两个会话（`dev` / `ssh home`），`2 sessions · 2 agents`，行（Claude Code · dev，Waiting on you；Codex CLI · ssh home，Finished）与五态 chip，`Today 41.2k tokens` + `Manage rules ›`，状态条 Agent 段；`chromeInsets()` 定位在状态条上方 40px |
| `current-hosts.png` | 默认桌面尺寸，light，en-US；主机库（`HostsApp.tsx`）：活动栏高亮主机库，`Hosts 4 hosts · 3 groups`，Production/Staging/Home 分组共 4 台主机（`web-prod-01`、`db-primary`、`bastion`、`nas-office`），含 SSH/SFTP/Tunnel 服务 chip、最近连接时间与可用 Connect 按钮，顶部搜索/导入/新建入口 |
| `current-host-edit.png` | 默认桌面尺寸，light，en-US；主机编辑 push 页（`Host · web-prod-01`）：Connection 卡片（Name/Group/Protocol/Address/Port/Username）与 Authentication 卡片（Identity）、底部 Save host |
| `current-host-credential.png` | 默认桌面尺寸，light，en-US；主机连接凭据浮层（`HostOverlayApp.tsx`）：`w-[480px]` 卡片 + `term` 0.45 遮罩，`key` + `Connect with password`、来源 `deploy@web-prod-01 (203.0.113.10:2222)`、Password 掩码输入框、Cancel / Connect 按钮（空输入时禁用）；采集使用确定性 fake `HostConnector`，不含真实凭据 |
| `current-host-key.png` | 默认桌面尺寸，light，en-US；首次连接主机密钥审批浮层（`HostOverlayApp.tsx`）：`w-[560px]` 卡片 + `term` 0.45 遮罩，warning 头 `New host key`、来源行、首次连接警示、恒深指纹框（`ssh-ed25519` + SHA256 指纹）、Accept once / Accept and remember / Reject 三选与审计提示；采集使用确定性 fake `HostConnector` 的伪指纹 |
| `current-host-import.png` | 默认桌面尺寸，light，en-US；导入预览 push 页（`Import connections`）：`~/.ssh` 来源卡（3 hosts · 1 key file · 1 known_hosts；PuTTY/MobaXterm/SecureCRT 不可用）、3 new / 0 conflicts、3 台主机逐行开关与密钥/known_hosts 摘要、Import selected CTA；采集使用确定性 fake `sshSource`，不含真实 `~/.ssh` 内容或密钥 |
| `current-identity.png` | 默认桌面尺寸，light，en-US；身份编辑 push 页（`Identity · Deploy`）：Name `Deploy`、Username `deploy`、Port 22、Credential Key/Agent 分段（Key 选中）、Key 选择 `deploy-key`、未引用提示与 Save identity；采集使用种子数据 |
| `current-keys.png` | 默认桌面尺寸，light，en-US；密钥库（`HostsApp.tsx` Keys 分段）：`Hosts 2 keys · local encrypted`，搜索框，`deploy-key`（3 references）与 `work-laptop`（Unreferenced）两行，Identities 区域含 `Deploy` 与 Agent forwarding |
| `current-key-detail.png` | 默认桌面尺寸，light，en-US；密钥详情 push 页（`Key · deploy-key`）：Ed25519 算法与完整指纹、可复制公钥、加密方式提示、Referenced hosts（`web-prod-01`/`db-primary`/`Deploy`）、Rename 与引用中禁用删除的确认区 |
| `current-agent-keys.png` | 默认桌面尺寸，light，en-US；ssh-agent 密钥引用 push 页（`Keys › Agent keys`）：说明卡、`In the local agent` 两把密钥（`deploy@workstation` Ed25519 已 Registered、`ops@yubikey-5` RSA + Reference）、`Registered in key library` 已登记行与 Remove；采集使用确定性 fake `agentKeySource`，不含真实 agent 内容 |
| `current-import-key.png` | 默认桌面尺寸，light，en-US；导入密钥文件 push 页（`Keys › Import key`）：明文提示卡、已选私钥 `id_import` 与 Ed25519 + SHA-256 指纹、`Choose another…`、Key details 卡（可编辑名称 `id_import` + 公钥）、底部 Import key；采集经 `app.onPick` 注入运行时生成的测试 ed25519 私钥，仓库不含私钥 |
| `current-tunnel.png` | 默认桌面尺寸，light，en-US；隧道会话（`TunnelApp.tsx`）：标签条含隧道图标 `bastion` 标签，横幅 `Tunnel established` / `via bastion` / `up 1s` / `↑ 120 MB · ↓ 340 MB` / New rule / Disconnect tunnel，规则表 3 条（`web-local` Local L、`db-remote` Remote R、`socks` Dynamic SOCKS5，路径与 Active chip、暂停/菜单操作），底部 `Recent events` 日志，状态条 `bastion Tunnel 3 rules · all active` + `SOCKS5:1080`；采集使用确定性 fake `HostConnector` |
| `current-tunnel-form.png` | 默认桌面尺寸，light，en-US；新建隧道规则浮层（`TunnelApp.tsx`）：`w-[480px]` 卡片 + `term` 0.45 遮罩，`tunnel` 图标 + `New tunnel rule`，Rule name / Type 分段（Local L 选中）/ Listen host+port / Target host+port / Saved to 分段（This host 选中），提示文案与 Cancel / Save rule；采集使用确定性 fake `HostConnector` |
| `current-sftp.png` | 默认桌面尺寸，light，en-US；SFTP 单栏会话（`SftpApp.tsx`）：`prod` 标签（folder 图标）、路径条 `deploy@prod:/srv/app` + `1 selected in this folder` + `Connected · SFTP` + `Dual pane` / Upload / Download，文件表 `logs`/`src`/`app.py`/`dist.tar.gz`（选中，18.4 MB）/`docker-compose.yml` 与大小/修改时间/权限列，底部传输队列 2 行（`app.py ← /srv/app/app.py` Done（reveal/remove）、`dist.tar.gz → /srv/app` 45% 进行中（pause/cancel））与 Pause all / Clear finished，状态条 `deploy@prod SFTP Latency 1ms` / `Transfers 2`；采集使用确定性 fake `HostConnector` 与内存本地文件系统 |
| `current-sftp-dual.png` | 默认桌面尺寸，light，en-US；SFTP 双栏（`SftpApp.tsx`）：路径条 `Dual pane · Local ⇄ Remote` + `Connected · SFTP` + `Single pane`，左本地栏 `Local · /home/deploy/dev/pkg`（`charts`/`app.py`/`dist.tar.gz` 选中/`release-notes.md`）与 `Choose local folder`，中缝 `Transfer to remote` / `Transfer to local`，右远端栏 `Remote · deploy@prod:/srv/app`；队列与状态条 `deploy@prod SFTP · Dual pane Latency 1ms` / `Transfers 2`；采集使用确定性 fake `HostConnector` |
| `current-sftp-conflict.png` | 默认桌面尺寸，light，en-US；SFTP 同名冲突浮层（`SftpApp.tsx`）：`w-[440px]` 卡片 + `term` 0.45 遮罩，warning 图标 + `A file with this name already exists`，描述 `dist.tar.gz already exists. Choose how to continue.` 与目标路径 `/srv/app/dist.tar.gz`，Replace / Keep both / Skip（仅剩一个待处理冲突，故无 `Apply to all remaining conflicts` 行；多个排队冲突时才出现）；背景为双栏与 3 行传输队列（Done 下载行 reveal/remove、Done 上传行仅 remove、Queued 上传行 pause/cancel），状态条 `Transfers 3`；采集使用确定性 fake `HostConnector` |
| `current-web.png` | Web 目标（Chromium headless shell，1240×710 内容区）：桌面活动栏与终端网格正常渲染，本地 PTY 降级为状态条 `Failed · Local terminals are not available in the browser yet; remote sessions arrive in a later milestone.`；无窗口控制按钮 |

> **采集说明（2027-01-01）**：`current-terminal-write.png` 由 `.visual/TerminalWriteApp.tsx` 经授权 `terminals.write`（`session:s1`）的确定性 demo owner 调用真实 `terminals.write` 打开终端写入确认浮层采集（非真实已安装插件；未批准、不写真实终端，行为由 `terminal/TerminalWrite.test.tsx` 覆盖）。`current-session-close.png` 由 `.visual/SessionCloseApp.tsx` 经授权 `sessions.write`（`workspace` + 当前 `session:<id>`）的确定性 demo owner 调用真实 `sessions.close` 打开会话关闭确认浮层采集（非真实已安装插件；未批准、不关闭真实会话，行为由 `terminal/SessionLifecycle.test.tsx` 覆盖）。`current-trust-rule-approval.png` 由 `.visual/TrustRuleApprovalApp.tsx` 经授权 `trust.write` 的确定性 demo owner 调用真实 `trust.requestRule` 打开确认浮层采集（非真实已安装插件；未批准、不写真实白名单，行为由 `terminal/TrustRuleRequest.test.tsx` 覆盖）。`current-trust-rule-removal.png` 由 `.visual/TrustRuleRemovalApp.tsx` 在内存持久化工作区预先写入规则后，经授权 `trust.write` 的确定性 demo owner 调用真实 `trust.requestRuleRemoval` 打开确认浮层采集（非真实已安装插件；未批准、不写真实工作区，行为由 `terminal/TrustRuleRequest.test.tsx` 覆盖）。`current-settings-plugin.png` 由 `.visual/PluginSettingsApp.tsx` 的确定性 demo owner 注册 toggle/select/text/secret 四项设置贡献，并注册一个禁用的 `demo.host` 宿主模块展示托管行与 Enable 操作采集（非真实已安装插件；`pluginSettingSave: null`，不写真实 `scanline.toml`，值经内存替身镜像到 fixture config；持久化写回/水合/失败警示与 zh-CN 贡献文案由 `terminal/PluginSettingsPersist.test.tsx`、`settings/PluginSettingsConfig.test.tsx` 与 `terminal/SettingsPluginUi.test.tsx` 覆盖；插件管理 UI 的宿主模块/NSH 包生命周期、安全模式、错误/提示、`.nshpkg` 安装/升级/卸载确认、Android 紧凑布局（含安装/卸载控件与确认 prompt）与 zh-CN 由 `terminal/SettingsExtensionUi.test.tsx` 覆盖；本截图仅覆盖桌面浅色 en-US 的宿主模块列表，NSH 包行、卸载确认 prompt、安装结果块与深色主题未纳入截图；无移动端截图，截图不含真实安装或文件选择）。隧道两张（`current-tunnel.png`、`current-tunnel-form.png`）由 `.visual/TunnelApp.tsx` 经确定性 fake `HostConnector` 触发真实隧道连接流程采集（含密码凭据输入，不含真实凭据；移动端隧道布局由 `terminal/TunnelUi.test.tsx` 的 Android headless 用例覆盖，GTK `--target linux` 无法切换 android 平台故无移动端截图）。SFTP 三张（`current-sftp.png`、`current-sftp-dual.png`、`current-sftp-conflict.png`）由 `.visual/SftpApp.tsx` 经确定性 fake `HostConnector`（初始目录 `/srv/app`，上传在 45% 处短暂停留以展示进行中队列行）与内存本地文件系统采集（不含真实凭据或本地文件；Android SFTP 布局由 `terminal/SftpUi.test.tsx` 的 Android headless 用例覆盖，无移动端截图）。
> **采集说明（2026-12-31）**：主机库/密钥库 8 张由 `HostsApp.tsx` 确定性种子数据与 fake `SshSource`/`agentKeySource` 采集（不含真实 `~/.ssh` 内容或密钥）；`current-host-import.png` / `current-identity.png` 由 `.visual/Capture.test.tsx` 的 `refreshes docs/screenshots/current-host-import.png and current-identity.png` 用例采集，`current-import-key.png` 由 `refreshes docs/screenshots/current-import-key.png` 经 `app.onPick` 注入运行时测试密钥采集。主机密钥/凭据浮层两张（`current-host-credential.png`、`current-host-key.png`）由 `.visual/HostOverlayApp.tsx` 经确定性 fake `HostConnector` 触发真实连接流程采集。GTK 截图此前的链接失败/rustc ICE 根因为瞬时 page cache 污染（磁盘 rlib 未损坏），通过只读 `POSIX_FADV_DONTNEED` 驱逐页缓存并清理项目 incremental 后恢复，无需重建共享缓存。

## 刷新

截图由 `app/.visual/Capture.test.tsx` 生成。`.visual/` 是隐藏目录，默认 `nsh test` 不会发现它（headless 运行不绘制画面，截图需要真实平台目标）：

```sh
cd app
. "$HOME/.cargo/env"
xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" \
  nsh test .visual/Capture.test.tsx --target linux --headless
```

运行后四十张 GTK 图覆盖写入本目录（单张用例可追加 `--filter "<名称>"`）。请先确认 `nsh check && nsh build && nsh test` 通过，再刷新并打开截图核对。

Web 目标截图（`current-web.png`）由 `.visual/WebCapture.test.tsx` 生成：

```sh
cd app
. "$HOME/.cargo/env"
nsh test --target web .visual/WebCapture.test.tsx --browser /path/to/chrome-headless-shell
```

> 本开发机上的 Playwright `chromium-1223/chrome-linux64/chrome`（完整 Chrome 148）在容器内 headless 启动后渲染页会 SEGV；改用同目录下的 `chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell` 可正常运行。
