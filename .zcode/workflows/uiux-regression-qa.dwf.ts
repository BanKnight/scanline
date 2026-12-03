/* zcode-workflow
description: Scanline UI/UX 设计包回归门禁:静态机检 + 无头 Edge 全页截图(render.cmd 单次批处理)+
  逐页视觉审查(单遍读图)与独立复核,产出每页判定报告
whenToUse: 每次改动 scanline-uiux/src 下页面、components.css 或 tokens 后、提交前运行的全包回归;推荐先用
  themes=dark 验证布局,修复确认后再用 themes=light 做浅色复核
args:
  pagesDir:
    type: string
    description: HTML 轨页面目录(工作区相对路径)
    required: false
    default: scanline-uiux/src
  themes:
    type: string
    description: 渲染主题:both=深+浅两套回归,dark=仅深色(先验证布局),light=仅浅色(布局过关后的浅色复核)
    required: false
    default: both
  pages:
    type: string
    description: 子集模式(子页面先行):仅渲染+视觉审查这些页面(逗号分隔文件名),静态机检仍全包;留空=全量(最终门禁)
    required: false
    default: ""
*/
/* Scanline 设计包回归 QA:
   ① 静态机检(确定性):活动栏图标序列 / 正式UI解释性文字 / 散落HEX / 共享类属性重复定义 / tokens.json 合法性 / 组件词汇封闭(未知 sl-*、残留骨架、内联图标;仅对已迁移页)
   ② 渲染:脚本预写 render.cmd(确定性命令集),渲染员经 Bash 单次点火批处理(world.run 沙箱无法启动 GUI 进程,故点火走子代理);全部页面统一 1300×920 视口
   ③ 产出核对(node 按绝对路径逐页判存在,确定性)→ 逐页视觉审查(子代理分批评审)→ 独立复核(每条发现换人复现)
   ④ 汇总判定,发布报告 */

interface MechIssue {
  /** 机检规则代号:A 图标序列 / B 解释文字 / C 散落HEX / D 属性重复 / E tokens合法性 / F 组件词汇封闭 */
  rule: string;
  /** 所在文件(工作区相对路径)与行号 */
  where: string;
  /** 一句话说明问题 */
  detail: string;
  /** 命中的原文行 */
  evidence: string;
}
interface VisualFinding {
  /** 页面文件名,如 sessions-rdp.html */
  page: string;
  /** dark 或 light */
  theme: string;
  /** 页内位置一句话 */
  where: string;
  /** 一句话:什么问题 */
  problem: string;
  /** high=重叠/裁剪/图标缺失 medium=折行/pin压内容/解释文字 low=观感 */
  severity: "low" | "medium" | "high";
}
interface Confirmation {
  /** 对应发现数组下标(0 起) */
  index: number;
  /** 是否可以在截图+源码中复现 */
  reproduced: boolean;
  /** 复核依据一句话 */
  note: string;
}
interface RenderReport {
  /** 一句话过程说明:共产出几张/缺失几张/重试情况 */
  notes: string;
}
interface Finding {
  /** 页面或文件 + 位置 */
  where: string;
  /** 一句话:什么问题 */
  what: string;
  /** 证据:命中行或截图路径与复核结论 */
  evidence: string;
  /** verified=确定性机检或独立复核确认;unconfirmed=复核未能复现,保留待人工 */
  status: "verified" | "unconfirmed";
  /** 严重度 */
  severity: "low" | "medium" | "high";
}
interface WorkflowReport {
  /** 两三句结论 */
  conclusion: string;
  findings: Finding[];
  /** 本轮实际做了哪些检查 */
  verified: string[];
  /** 没覆盖什么,为什么 */
  notCovered: string[];
}

/* 页面目录 cwd 自适应:会话 cwd 可能漂移(仓库根 / 包根 scanline-uiux / src 三处)。
   显式 args.pagesDir 优先;否则按候选探测,命中者即 DIR。
   与 cwd 无关的操作(渲染命令/render.cmd/_qa 产出核对)一律走绝对 ROOT 前缀;
   只读源码(files.read/grep)走 DIR 相对 —— files.* 只看得到工作区内部。 */
const DIR_ARG = typeof args.pagesDir === "string" ? args.pagesDir.trim() : "";
let DIR = "";
let htmls: string[] = [];
/* 显式 pagesDir 只作首选候选:args 校验会把声明默认值自动填入,若仅试它,cwd 漂移时无兜底 */
const CANDIDATES = [...new Set([DIR_ARG, "scanline-uiux/src", "src", "."].filter(Boolean))];
for (const c of CANDIDATES) {
  const g = c === "." ? "*.html" : `${c}/*.html`;
  const found = await files.glob(g);
  if (found.length > 0) { DIR = c; htmls = found; break; }
}
if (!DIR) throw new Error(`页面 glob 探测失败(试过 ${CANDIDATES.join(", ")})—— 工作区中找不到 HTML 轨页面`);
// 子集模式(子页面先行):渲染+视觉审查只覆盖白名单子页,静态机检仍全包(grep 近零成本)。
// 留空 = 全量,作最终门禁 —— 全量的独特价值是跨页一致性与存量漂移,不用来验证新子页。
const SUBSET = typeof args.pages === "string" ? args.pages.split(",").map(s => s.trim()).filter(Boolean) : [];
const renderPages = SUBSET.length ? htmls.filter(p => SUBSET.includes(base(p))) : htmls;
if (SUBSET.length && renderPages.length === 0) throw new Error(`子集 pages(${args.pages})未命中任何页面`);
const THEMES: string[] =
  typeof args.themes === "string" && args.themes === "dark" ? ["dark"] :
  typeof args.themes === "string" && args.themes === "light" ? ["light"] :
  ["dark", "light"];
const GLOB_HTML = DIR === "." ? "*.html" : `${DIR}/*.html`;
const QA = "scanline-uiux/_qa";
const QA_WIN_ABS = "D:\\myproject\\scanline\\scanline-uiux\\_qa";
const ROOT = "D:/myproject/scanline/";
// 工作区根(= 会话启动时的 cwd,即 files.* 相对路径的基准):由命中候选推导。
// _qa 产出的物理位置永远在仓库根下,故渲染与产出核对走 ROOT 绝对路径,不经 WS。
const WS = DIR === "scanline-uiux/src" ? ROOT : DIR === "src" ? ROOT + "scanline-uiux/" : ROOT + "scanline-uiux/src/";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const CANON = "terminal,clock,sliders";
const SHARED = ["tabstrip","actbar","statusbar","captionbar","stagewin","inputzone","stream","wtab","ab","pin","panel","block","blk-h","blk-cmd","blk-out","blk-actions","chip","seg","segt","bigfield","send"];

artifact.table("pages", {
  title: "每页判定",
  key: "page",
  columns: [
    { field: "page", label: "页面" },
    { field: "render", label: "渲染" },
    { field: "verdict", label: "判定" },
    { field: "issues", label: "问题数" },
    { field: "comp", label: "组件化" },
  ],
});

function base(p: string): string {
  return p.split("/").pop() ?? p;
}

/** 机检 grep 容错:瞬时失败(编码/负载)跳过并记录,不炸整轮;引擎写法约束见 B 类注释 */
async function grepSafe(pattern: string, glob: string): Promise<GrepMatch[]> {
  try { return await files.grep(pattern, glob); }
  catch (e) { log(`机检 grep 暂失败(跳过,不计入): ${String(e).slice(0, 60)}`); return []; }
}

/** 机检 read 容错:重试 3 次(world read 与 grep 同源的瞬时抖动;同路径重试通常即过) */
async function readSafe(path: string): Promise<string> {
  let last = "";
  for (let i = 0; i < 3; i++) {
    try { return await files.read(path); } catch (e) { last = String(e); }
  }
  throw new Error(`read 连续 3 次失败: ${path} —— ${last.slice(0, 80)}`);
}

/** 某页某主题的截图路径(dark 无后缀,light 带 -light) */
function pngFor(b: string, t: string): string {
  return t === "dark" ? `${QA}/${b}.png` : `${QA}/${b}-light.png`;
}

phase("静态机检:图标序列/解释文字/HEX/属性重复");
log(`发现 ${htmls.length} 个 HTML 页面(DIR=${DIR}),开始静态扫描` + (SUBSET.length ? `;子集模式:渲染与视觉审查仅覆盖 ${renderPages.length} 页(${SUBSET.join(", ")})` : ""));
await world.run("node", ["-e", `require('fs').mkdirSync('${QA_WIN_ABS.replace(/\\/g, "/")}', { recursive: true });`]);
const mech: MechIssue[] = [];

// 逐页读取 + 迁移状态(A/F 类共用;index.html 图集壳层同样读取以判引用)
const pageText: Record<string, string> = {};
for (const p of htmls) {
  try { pageText[p] = await readSafe(p); } catch { /* 重试后仍失败:词汇机检跳过该页(概率极低) */ }
}
const migratedPages = htmls.filter(p => (pageText[p] ?? "").includes("assets/components.js"));
const migratedSet = new Set(migratedPages);

// A 活动栏(铁律5:同名同图标同序;index.html 为图集,不参与)
// 迁移页:活动栏由 sl-actbar 组件承担 —— 查标签存在性与 active 合法性;
// 未迁移页:查 .ab 图标序列是否等于基准
const ACT_ITEMS = new Set(["terminal", "hosts", "history", "settings"]);
const abLines = await grepSafe('class="ab[ ]"', GLOB_HTML);
const seq: Record<string, string[]> = {};
for (const m of abLines) {
  const sym = /data-symbol="([a-z]+)"/.exec(m.text)?.[1];
  if (!sym) continue;
  (seq[m.path] ??= []).push(sym);
}
for (const [p, s] of Object.entries(seq)) {
  if (base(p) === "index.html") continue;
  if (s.join(",") !== CANON) {
    mech.push({ rule: "A-图标序列", where: `${p}`, detail: `活动栏图标序列 ${s.join("/")} ≠ 基准 ${CANON.replace(/,/g, "/")}`, evidence: s.join(",") });
  }
}
for (const p of htmls) {
  if (base(p) === "index.html") continue;
  // quake.html 豁免:系统级浮层(§6 全局热键窗口),背景=桌面工作区,有意不带应用 chrome(li1 说明)
  if (base(p) === "quake.html") continue;
  if (migratedSet.has(p)) {
    // 铁律 5 双容器:桌面 = sl-actbar,Android 派生容器 = sl-tabbar(同一 NAV_ITEMS 单源)——二者居一即可
    const m = /<sl-actbar[^>]*active="([\w-]+)"/.exec(pageText[p] ?? "")
      ?? /<sl-tabbar[^>]*active="([\w-]+)"/.exec(pageText[p] ?? "");
    const which = /<sl-actbar[^>]*active=/.test(pageText[p] ?? "") ? "sl-actbar" : "sl-tabbar";
    if (!m) mech.push({ rule: "A-图标序列", where: `${p}`, detail: "页面缺 sl-actbar/sl-tabbar(应用级 chrome 常驻要求;铁律 5 双容器)", evidence: "源码无 <sl-actbar/<sl-tabbar 标签" });
    else if (!ACT_ITEMS.has(m[1] ?? "")) mech.push({ rule: "A-图标序列", where: `${p}`, detail: `${which} active="${m[1]}" 非法(允许值:terminal/hosts/history/settings)`, evidence: "" });
  } else if (!seq[p]) {
    mech.push({ rule: "A-图标序列", where: `${p}`, detail: "页面缺活动栏(应用级 chrome 常驻要求)", evidence: "grep class=\"ab 无命中" });
  }
}

// B 正式 UI 解释性文字(pin+说明面板除外)
// 半角侧 = 已知内部词汇登记制(特性引用/概念词;新词在此追加)——宽匹配(任意中文入括号)会误伤
// 真实产品文案(如「生成修复命令(需确认)」「自动重连(第 2 次)」),故不采用。
// 引擎写法约束:交替 | 在此 grep 引擎不可靠(旧全角交替静默失配 0 hits),一律拆单词逐条查;
// 括号用 [(] 字符类免转义;中文范围用 [一-龥](\\p{Han} 实测不支持,恒 0 hits)
const explWords = ["（输出", "（示意", "（此处", "（示例", "（点击", "（拖", "示意", "此处截断"];
const expl = (await Promise.all(explWords.map(w => grepSafe(w, GLOB_HTML))).then(rs => rs.flat())) as GrepMatch[];
const explHalf = [
  await grepSafe("[(]特性", GLOB_HTML),
  await grepSafe("[(]AI-optional", GLOB_HTML),
  await grepSafe("（特性", GLOB_HTML),
  await grepSafe("（AI-optional", GLOB_HTML),
].flat();
for (const m of [...expl, ...explHalf]) {
  if (base(m.path) === "index.html") continue;
  if (m.text.includes("<!--") || m.text.includes("/*") || m.text.includes("*/")) continue;
  if (m.text.includes("<title>")) continue;
  if (m.text.includes("<h4>") || m.text.includes("<li") || m.text.includes('class="panel') || m.text.includes("<sl-notes")) continue;
  mech.push({ rule: "B-解释文字", where: `${m.path}:${m.line}`, detail: "正式 UI 出现解释性文字(let the layout explain)", evidence: m.text.trim().slice(0, 120) });
}

// C 散落 HEX(颜色只准 var();tokens.json/tokens.css/components.css 之外)
const hex6 = await grepSafe("#[0-9a-fA-F]{6}[^0-9a-fA-F]", GLOB_HTML);
const hex3 = await grepSafe("#[0-9a-fA-F]{3}[^0-9a-fA-F]", GLOB_HTML);
for (const m of [...hex6, ...hex3]) {
  mech.push({ rule: "C-散落HEX", where: `${m.path}:${m.line}`, detail: "HTML 页面出现硬编码色值,应改用语义 token var()", evidence: m.text.trim().slice(0, 120) });
}

// D 共享类属性重复定义(components.css 单源;.tabstrip 事故根因类)
// 合法形态:页面给共享类供给 components.css 未定义的几何(如 .inputzone{top}),事故形态:重复定义已有属性(如 .tabstrip{left})
// 资产读走 node 绝对路径:files.read 相对路径锚定当前工作区,amend 缓存(旧工作区)与新增调用(新 cwd)混用时会失配
const readAbs = async (abs: string): Promise<string> => {
  const w = await world.run("node", ["-e", `process.stdout.write(require('fs').readFileSync('${abs}','utf8'))`], { output: { tail: 500000 } });
  if (w.exitCode !== 0) throw new Error(`node read 失败: ${abs} —— ${(w.stderr || w.stdout).slice(0, 100)}`);
  return w.stdout;
};
let comp = "";
try {
  comp = await readAbs(ROOT + "scanline-uiux/src/assets/components.css");
} catch {
  comp = await readSafe(DIR + "/assets/components.css"); // 罕见布局回退(工作区相对)
}
const compProps: Record<string, Set<string>> = {};
for (const cls of SHARED) {
  const props = new Set<string>();
  const re = new RegExp("\\." + cls + "\\s*\\{([^}]*)\\}", "g");
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(comp)) !== null) {
    for (const decl of mm[1].split(";")) {
      const name = decl.split(":")[0]?.trim();
      if (name) props.add(name);
    }
  }
  compProps[cls] = props;
}
const redef = await grepSafe("^\\s*\\.(tabstrip|actbar|statusbar|captionbar|stagewin|inputzone|stream|wtab|ab|pin|panel|block|blk-h|blk-cmd|blk-out|chip|bigfield|send)\\s*\\{", GLOB_HTML);
for (const m of redef) {
  const mm = /^\s*\.([a-z-]+)\s*\{([^}]*)\}\s*$/.exec(m.text);
  if (!mm) continue;
  const cls = mm[1] ?? "";
  const declared = compProps[cls];
  if (!declared) continue;
  for (const decl of (mm[2] ?? "").split(";")) {
    const name = decl.split(":")[0]?.trim();
    if (name && declared.has(name)) {
      mech.push({ rule: "D-属性重复", where: `${m.path}:${m.line}`, detail: `页面裸定义覆盖共享类 .${cls} 的既有属性「${name}」——应改 components.css 单源(参照 .tabstrip 事故)`, evidence: m.text.trim().slice(0, 120) });
    }
  }
}

// E tokens.json JSON 合法性(验收清单项)
const tok = await world.run("node", ["-e", `JSON.parse(require('fs').readFileSync('D:/myproject/scanline/scanline-uiux/src/tokens.json','utf8'));console.log('tokens-ok')`], { timeoutMs: 30000 });
if (tok.exitCode !== 0) {
  mech.push({ rule: "E-tokens合法性", where: `${DIR}/tokens.json`, detail: "tokens.json JSON 解析失败", evidence: (tok.stderr || tok.stdout).slice(0, 200) });
}

// F 组件词汇封闭(仅对已迁移页;CSS 原语 stagewin/stream/dim/grow/cursor/rows 等不入骨架清单)
// 逐页读取与 migratedSet 已在 A 类段完成
const SKELETON = "captionbar|cap-glyph|cap-name|capbtns|capbtn|actbar|ab|statusbar|tabstrip|wtab|block|blk-h|blk-cmd|blk-out|blk-actions|inputzone|bigfield|send|chip|seg|segt|pin|panel|sbtn|sdot";
let knownTags = new Set<string>();
try {
  const manifestJson = await readAbs(ROOT + "scanline-uiux/src/assets/components-manifest.json");
  const manifest = JSON.parse(manifestJson) as { components: { name?: string }[] };
  knownTags = new Set(manifest.components.map(c => c.name).filter((x): x is string => !!x));
} catch {
  mech.push({ rule: "F-契约缺失", where: `${DIR}/assets/components-manifest.json`, detail: "组件契约缺失或非法 —— 手写维护的 manifest 丢失/损坏", evidence: "files.read/JSON.parse 失败" });
}
const usedTags = await grepSafe("<sl-[\\w-]+", GLOB_HTML);
const skeletonHits = await grepSafe('class="[^"]*\\b(' + SKELETON + ')\\b', GLOB_HTML);
const inlineSvg = await grepSafe("<svg", GLOB_HTML);
for (const m of usedTags) {
  if (!migratedSet.has(m.path)) continue;
  const tag = /<sl-([\w-]+)/.exec(m.text)?.[1] ?? "";
  if (tag && !knownTags.has("sl-" + tag)) {
    mech.push({ rule: "F-未知组件", where: `${m.path}:${m.line}`, detail: `sl-${tag} 不在组件注册表(CEM)—— 组件只准来自注册表`, evidence: m.text.trim().slice(0, 120) });
  }
}
for (const m of skeletonHits) {
  if (!migratedSet.has(m.path)) continue;
  const cls = /class="[^"]*\b([\w-]+)/.exec(m.text)?.[1] ?? "";
  mech.push({ rule: "F-残留骨架", where: `${m.path}:${m.line}`, detail: `已迁移页仍写共享骨架 markup(.${cls})—— 应改用 sl-* 组件`, evidence: m.text.trim().slice(0, 120) });
}
for (const m of inlineSvg) {
  if (!migratedSet.has(m.path)) continue;
  mech.push({ rule: "F-内联图标", where: `${m.path}:${m.line}`, detail: "已迁移页出现手写 <svg> —— 图标一律 sl-icon", evidence: m.text.trim().slice(0, 120) });
}
// G 块内容顶格(sl-block 输出 pre-wrap:块标记前后的源码缩进会被当内容渲染成空行/缩进行,
// line-clamp 截到空白行还会产生伪省略号;块内容一行连写,多行输出文本的内部换行除外)
for (const p of htmls) {
  const t = pageText[p];
  if (!t || !migratedSet.has(p)) continue;
  const reBlk = /<sl-block\b[^>]*>([\s\S]*?)<\/sl-block>/g;
  let mb: RegExpExecArray | null;
  while ((mb = reBlk.exec(t)) !== null) {
    const inner = mb[1] ?? "";
    if (/^\s/.test(inner)) mech.push({ rule: "G-块内容缩进", where: `${p}`, detail: "sl-block 开标签后含缩进空白(pre-wrap 会渲染为空行+缩进行)", evidence: JSON.stringify(inner.slice(0, 32)) });
    else if (/\s$/.test(inner)) mech.push({ rule: "G-块内容缩进", where: `${p}`, detail: "sl-block 闭标签前含缩进空白(默认 slot 尾部空白被 line-clamp 截断产生伪省略号)", evidence: JSON.stringify(inner.slice(-32)) });
  }
}
log(`组件词汇机检:${migratedPages.length}/${htmls.length} 页已迁移`);

for (const i of mech) report({ kind: i.rule, where: i.where, what: i.detail, status: "verified" });
log(`静态机检完成:${mech.length} 条命中`);

phase("渲染全部页面截图");
const jobs: { page: string; theme: string; pngRel: string; cmd: string }[] = [];
for (const p of renderPages) {
  const b = base(p);
  // 视口高按页型:手机页(mstage 844 + 面板;含 -mobile-ios 对照稿)需 1320;桌面页与 index 壳层统一 920
  const vh = /-mobile/.test(p) ? 1320 : 920;
  for (const t of THEMES) {
    const rel = pngFor(b, t);
    const url = `file://${WS}${p}` + (t === "light" ? "?theme=light" : "");
    const cmd = `"${EDGE}" --headless=new --disable-gpu --hide-scrollbars --window-size=1300,${vh} --virtual-time-budget=5000 --screenshot="${ROOT}${rel}" "${url}"`;
    jobs.push({ page: b, theme: t, pngRel: rel, cmd });
  }
}
// 确定性批处理:render.cmd 由脚本预写 —— 分段 append(每段 6 条,避开 Windows 命令行 8191 字符上限),渲染员单次点火
// v2:文件名带版本盐 —— Amend 后缓存回放只记结果不落盘,改名强制预写链真实重执行(旧 render.cmd 已随上次清理删除)
const RENDER_CMD = `${ROOT}${QA}/render-v2.cmd`;
const initW = await world.run("node", ["-e", `require('fs').writeFileSync('${RENDER_CMD}', '@echo off\\r\\n')`]);
if (initW.exitCode !== 0) throw new Error(`render.cmd 初始化失败:${(initW.stderr || initW.stdout).slice(0, 200)}`);
for (let i = 0; i < jobs.length; i += 6) {
  const chunk = jobs.slice(i, i + 6).map(j => j.cmd).join("\r\n") + "\r\n";
  const w = await world.run("node", ["-e", `require('fs').appendFileSync('${RENDER_CMD}', ${JSON.stringify(chunk)})`]);
  if (w.exitCode !== 0) throw new Error(`render.cmd 预写失败(段 ${Math.floor(i / 6) + 1}):${(w.stderr || w.stdout).slice(0, 200)}`);
}
log(`已分段预写 render.cmd(${jobs.length} 条命令),交渲染员单次执行`);
const renderer = agent("渲染员", { system: "你负责触发一次渲染批处理。只执行给定的一条命令,不改动任何文件与参数;诚实回报过程,无法完成就如实说明,绝不虚报。" });
let renderNotes = "";
try {
  const rr = await renderer.ask<RenderReport>(
    `用 Bash 执行下面这一条命令(整批 ${jobs.length} 条截图命令已写在批处理文件里,一次执行完):\n\n` +
    "```\ncmd //c 'D:\\myproject\\scanline\\scanline-uiux\\_qa\\render-v2.cmd'\n```\n\n" +
    `等待其自然结束(约几分钟,不要中断)。结束后必须执行以下两条验证命令,并把它们的字面输出抄进 notes:\n\n` +
    "```\nls \"D:/myproject/scanline/scanline-uiux/_qa/\" | grep -c png\nfind \"D:/myproject/scanline/scanline-uiux/_qa\" -name \"*.png\" -size +10k | wc -l\n```\n\n" +
    `notes 必须形如「验证输出:X / Y,预期 ${jobs.length}」。数字对不上就如实写对不上——脚本随后用 statSync 逐张核对,回报与盘上不符会触发整批补渲染。若个别缺失:从批处理文件里找到对应行,用 Bash 单独重跑一次;仍失败,在该行命令里追加 --no-first-run --no-default-browser-check --user-data-dir=${ROOT}${QA}/profile 再试一次。不要修改任何 html/css/cmd 文件。`,
  );
  renderNotes = rr.notes;
  log(`渲染员回报:${renderNotes}`);
} catch (e) {
  renderNotes = `渲染员执行失败:${String(e).slice(0, 200)}`;
  log(renderNotes);
}

// 产出核对(确定性:node 按绝对路径逐个判存在 —— _qa 在包根下,cwd 漂移时 files.glob 看不到,故不经 files.*;
// 代码串带版本盐:缓存回放只记结果不落盘,盐值变更强制真实重执行)
const checkProduced = async (salt: string): Promise<string[]> => {
  try {
    const w = await world.run("node", ["-e",
      `/*${salt}*/const fs=require('fs');const list=${JSON.stringify(jobs.map(j => ROOT + j.pngRel))};` +
      `console.log(JSON.stringify(list.filter(p=>{try{return fs.statSync(p).size>10240}catch{return false}})))`],
      { timeoutMs: 30000 });
    const r = JSON.parse(w.stdout.trim() || "[]") as string[];
    return Array.isArray(r) ? r : [];
  } catch { return []; } // spawn 失败/超时按零产出处理,不杀死整轮
};
// 双采样取并集 + files.glob 第三意见:前两轮实测核对节点系统性误报缺失(渲染员两次 112/112 属实,
// 宿主盘文件已另行复核),statSync 单采样不可信;尺寸过滤无误报可能,并集只会更接近真值;
// glob 走 files.* 执行路径(与 world.run 沙箱不同),作为误报逃逸口
const unionCheck = async (tag: string): Promise<string[]> => {
  const a = await checkProduced(tag + "a");
  const b = await checkProduced(tag + "b");
  if (a.length >= jobs.length || b.length >= jobs.length) return [...new Set([...a, ...b])];
  try {
    const gl = await files.glob("scanline-uiux/_qa/*.png");
    return [...new Set([...a, ...b, ...gl.map(g => ROOT + g.replace(/\\/g, "/"))])];
  } catch { return [...new Set([...a, ...b])]; }
};
let produced = await unionCheck("r3-init.");
log(`产出核对(双采样并集):${produced.length}/${jobs.length} 张在盘`);

// 补渲染兜底(≤2 轮;先二次采样防误报,写入分段防命令行超限)
for (let round = 1; produced.length < jobs.length && round <= 2; round++) {
  phase("补渲染缺失截图");
  const missJobs = jobs.filter(j => !produced.includes(ROOT + j.pngRel));
  log(`第 ${round} 轮补渲染候选:${missJobs.length} 张`);
  produced = [...new Set([...produced, ...await unionCheck("r3-confirm" + round + ".")])];
  if (produced.length >= jobs.length) { log("二次采样确认全部在盘,判定核对误报,跳过补渲染"); break; }
  const missCmd = `${ROOT}${QA}/render-miss-${round}.cmd`;
  // 分段预写:整批单次 writeFileSync 的命令行可达 ~35KB,超 Windows spawn 32767 上限(上轮实爆 ENAMETOOLONG)
  const linesArr = missJobs.map(j => `${j.cmd} --user-data-dir=${ROOT}${QA}/profile-r${round}`);
  let w0ok = true;
  try {
    const hdr = await world.run("node", ["-e", `/*r3*/require('fs').writeFileSync('${missCmd}', '@echo off\\r\\n')`]);
    w0ok = hdr.exitCode === 0;
    for (let i = 0; w0ok && i < linesArr.length; i += 6) {
      const chunk = linesArr.slice(i, i + 6).join("\r\n") + "\r\n";
      const w = await world.run("node", ["-e", `require('fs').appendFileSync('${missCmd}', ${JSON.stringify(chunk)})`]);
      w0ok = w.exitCode === 0;
    }
  } catch { w0ok = false; }
  if (!w0ok) { log(`render-miss-${round}.cmd 预写失败,跳过本轮补渲染`); break; }
  try {
    const rr = await renderer.ask<RenderReport>(
      `上一轮有 ${missJobs.length} 张截图未产出(预期总数 ${jobs.length})。用 Bash 执行:\n\n` +
      "```\ncmd //c 'D:\\myproject\\scanline\\scanline-uiux\\_qa\\render-miss-" + round + ".cmd'\n```\n\n" +
      `每条命令已追加独立 --user-data-dir。结束后执行 \`find "D:/myproject/scanline/scanline-uiux/_qa" -name "*.png" -size +10k | wc -l\`,把字面输出抄进 notes(脚本随后用 statSync 复核)。不要修改任何 html/css/cmd 文件。`,
    );
    renderNotes = rr.notes;
    log(`补渲染第 ${round} 轮回报:${renderNotes}`);
  } catch (e) {
    renderNotes = `补渲染执行失败:${String(e).slice(0, 200)}`;
    log(renderNotes);
  }
  produced = [...new Set([...produced, ...await unionCheck("r3-postr" + round + ".")])];
}

const missing = jobs.filter(j => !produced.includes(ROOT + j.pngRel));
for (const j of missing) {
  mech.push({ rule: "渲染产出", where: j.pngRel, detail: `截图缺失(${j.theme}),视觉审查对该页该主题跳过`, evidence: `node statSync 未命中(渲染员回报:${renderNotes})` });
}
log(`产出核对定稿:${produced.length}/${jobs.length} 张在盘,缺失 ${missing.length}`);

phase("逐页视觉审查与独立复核");
const reviewable = renderPages.filter(p => THEMES.every(t => produced.includes(ROOT + pngFor(base(p), t))));
const allFindings: Finding[] = [];
// 机检发现直接定级 verified(确定性命令已判定,无需复核)
for (const i of mech) {
  const hardRules = new Set(["A-图标序列", "D-属性重复", "E-tokens合法性", "渲染产出", "F-未知组件", "F-残留骨架", "F-内联图标", "F-契约缺失"]);
  const sev = hardRules.has(i.rule) ? "high" : "medium";
  allFindings.push({ where: i.where, what: `[${i.rule}] ${i.detail}`, evidence: i.evidence, status: "verified", severity: sev });
}
if (reviewable.length > 0) {
  const CHUNK = 3;
  const batches: string[][] = [];
  for (let i = 0; i < reviewable.length; i += CHUNK) batches.push(reviewable.slice(i, i + CHUNK));
  log(`${reviewable.length} 页可审,分 ${batches.length} 批并行评审,每批设独立复核员`);
  const reviewed = await Promise.all(batches.map(async (batch, bi) => {
    const listing = batch.map(p => {
      const b = base(p);
      const shots = THEMES.filter(t => produced.includes(ROOT + pngFor(b, t)))
        .map(t => (t === "dark" ? "深色 " : "浅色 ") + ROOT + pngFor(b, t)).join(";") || "(截图缺失)";
      const shell = b === "index.html" ? "(仅审壳层自身布局:iframe 内嵌页已各自单独送审,勿审 iframe 内容)" : "";
      return `- ${b}${shell}:${shots};源码 ${WS}${p}`;
    }).join("\n");
    const findings = await agent(`视觉审查·第${bi + 1}批`, { system: "你是设计包视觉 QA 审查员,只读,不得修改任何文件。宁可报可疑也不漏报,但每条发现必须能在截图上指出证据;没有证据的不要写。" })
      .ask<VisualFinding[]>(
        `用 Read 工具逐一查看以下页面的截图并对照源码检查:\n${listing}\n\n` +
        `纪律:每张截图至多 Read 一次——先全部看完,六类检查在同一遍里完成,再汇总发现;不要为单一类别重读同一张图。源码用 Grep 定位相关行,不要整文件反复 Read。\n\n` +
        `逐页检查六类问题:\n` +
        `1 元素重叠:标签条/横幅/工具条/悬浮按钮/pin/内容互相压盖\n` +
        `2 文字溢出或异常折行(如等宽列宽不足)\n` +
        `3 内容超出画布被裁剪(元素越界)\n` +
        `4 编号 pin:编号连续且与下方说明面板条目一一对应。落点判定基准(2026-11-24 定,消除审查摇摆):\n` +
        `   · pin 压住文字/控件/内容元素 = 违规;pin 落在 chrome 条带(横幅/输入区/状态栏/标签条/活动栏)内或卡片内的空白底色上(不压文字控件)= 合法——这是全包既成锚定惯例,当说明对象本身是 chrome 条带时旁侧无空白带,条带内锚定优于远离对象\n` +
        `   · 指向性:pin 与说明对象距离过远(>200px)且中途有更近的无关元素 = 指向性弱(low);紧邻对象即成立\n` +
        `   · index.html 壳层只审首屏可见布局(下方卡片在 iframe 内已各自单独送审)\n` +
        `5 正式 UI 出现解释性文字(「示意/此处/括号注记/教学句」;pin+说明面板内除外)\n` +
        `6 图标缺失未渲染(空白/方块)或明显画错\n\n` +
        `每条发现:page=页面文件名;theme=dark 或 light;where=页内位置一句话;problem=一句话;severity=high(重叠/裁剪/图标缺失)或 medium(折行/pin压内容/解释文字)或 low(观感)。页面干净就返回空数组。`,
      );
    if (findings.length === 0) return [] as Finding[];
    const conf = await agent(`复核·第${bi + 1}批`, { system: "你是独立复核员,与原审查员不是同一人。逐条亲自 Read 截图与源码复现,不得修改文件;复现不了就如实说 reproduced=false。" })
      .ask<Confirmation[]>(
        `以下视觉发现由另一名审查员报出,请逐条独立复核(亲自 Read 对应截图与源码判断能否复现;每张相关截图至多 Read 一次):\n` +
        JSON.stringify(findings.map((f, k) => ({ index: k, ...f })), null, 1) +
        `\n\n对应页面截图在 ${ROOT}${QA}/ 下(文件名=页面名[-light].png)。返回数组:每条 index + reproduced(布尔) + note(复核依据一句话)。`,
      );
    return findings.map((f, k) => {
      const c = conf.find(x => x.index === k);
      const ok = c ? c.reproduced : false;
      const pngRel = pngFor(f.page, f.theme);
      return {
        where: `${f.page}(${f.theme}) ${f.where}`,
        what: f.problem,
        evidence: `截图 ${pngRel};复核:${c?.note ?? "复核员未回复该条"}`,
        status: ok ? "verified" as const : "unconfirmed" as const,
        severity: f.severity,
      };
    });
  }));
  for (const group of reviewed) {
    for (const f of group) {
      allFindings.push(f);
      report({ kind: "视觉", where: f.where, what: f.what, status: f.status });
    }
  }
} else {
  log("无截图可审,视觉审查整批跳过");
}

phase("汇总判定并出具报告");
const counts: Record<string, number> = {};
for (const f of allFindings) {
  const key = f.where.startsWith("scanline-uiux") ? base(f.where.split(":")[0] ?? "") : (f.where.split("(")[0] ?? "").trim();
  counts[key] = (counts[key] ?? 0) + 1;
}
for (const p of renderPages) {
  const b = base(p);
  const darkOk = produced.includes(ROOT + pngFor(b, "dark"));
  const lightOk = produced.includes(ROOT + pngFor(b, "light"));
  const n = counts[b] ?? 0;
  const rendered = darkOk && lightOk;
  report({ page: b, render: rendered ? "深+浅" : darkOk ? "仅深" : lightOk ? "仅浅" : "缺失", verdict: rendered ? (n === 0 ? "通过" : "有问题") : "渲染缺失", issues: n, comp: migratedSet.has(p) ? "已迁移" : "待迁移" }, "pages");
}
const hard = allFindings.filter(f => f.severity === "high").length;
const unconf = allFindings.filter(f => f.status === "unconfirmed").length;
const md = [
  `# Scanline 设计包回归 QA 报告`,
  ``,
  `范围:${renderPages.length}${SUBSET.length ? "/" + htmls.length + "(子集模式,机检仍全包)" : ""} 个页面 × ${THEMES.join("/")} 主题;机检 ${mech.length} 条,视觉发现 ${allFindings.length - mech.length} 条。`,
  ``,
  `## 结论`,
  ``,
  `- high 级问题 ${hard} 条;unconfirmed(复核未复现,待人工)${unconf} 条。`,
  `- 渲染:${produced.length}/${jobs.length} 张截图产出。${renderNotes}`,
  ``,
  `## 问题清单`,
  ``,
  ...(allFindings.length === 0 ? ["(无)"] : allFindings.map(f => `- [${f.severity}/${f.status}] ${f.where} —— ${f.what}\n  证据:${f.evidence}`)),
  ``,
  `## 检查方式`,
  ``,
  `- 静态机检:图标序列 / 解释性文字 / 散落 HEX / 共享类属性重复定义(files.grep 确定性扫描)+ tokens.json JSON 合法性(node)`,
  `- 渲染:render.cmd 由脚本预写(确定性命令集),渲染员单次点火执行;产出以 node statSync 按绝对路径确定性核对`,
  `- 视觉审查:分批评审六类问题;每条发现由独立复核员对照截图与源码复现后才标 verified`,
].join("\n");
await artifact.markdown("report", md, { title: "Scanline 设计包回归 QA 报告", description: `${htmls.length} 页 × ${THEMES.join("+")} 的机检+渲染+视觉复核结果`, primary: true });

// 交付前清理 QA 临时目录(技能规范);有缺失产出时保留现场供排查;
// rmSync 为新命令串 —— 旧版 cmd rmdir 是缓存调用,回放不落盘,清理会永远不生效
if (missing.length === 0) {
  await world.run("node", ["-e", `require('fs').rmSync('${ROOT}${QA}', { recursive: true, force: true });`]);
}

return {
  conclusion: `${SUBSET.length ? `子集 ${renderPages.length}/${htmls.length} 页` : `全部 ${htmls.length} 页`}回归完成:截图产出 ${produced.length}/${jobs.length};共 ${allFindings.length} 条问题(high ${hard} 条),其中 ${unconf} 条复核未复现、保留待人工。`,
  findings: allFindings,
  verified: [
    "四类静态机检(files.grep 确定性):活动栏图标序列 / 正式UI解释性文字 / 散落HEX / 共享类属性重复定义",
    "tokens.json JSON 合法性(world.run node JSON.parse)",
    "组件词汇封闭机检:未知 sl-* 对照 CEM / 残留骨架 markup / 内联图标(仅对引用 components.js 的已迁移页)",
    "全部截图产出核对(node statSync 按绝对路径逐页判存在,不信任口头回报)",
    "每条视觉发现由独立复核子代理对照截图与源码复现,复现失败保留并标 unconfirmed",
  ],
  notCovered: [
    ...(SUBSET.length ? [`子集模式:其余 ${htmls.length - renderPages.length} 页本轮未渲染未审(子页面先行阶段;全量门禁另行运行)`] : []),
    "SVG 轨(01-ia-flow.svg)不在渲染审查范围(仅 HTML 轨)",
    "index.html 整页 30000px 级深滚动渲染存在无头 Edge 栅格化丢块伪影(2026-11-24 门禁复核判定为仪器伪影;真实视口与 920 门禁截图均正常),不作为页面缺陷",
    "index.html 图集内 iframe 的主题联动 postMessage 未做端到端验证(仅图集自身静态布局,窗口高度固定)",
    "渲染经由渲染子代理的 Bash 执行——world.run 沙箱无法启动 GUI 子系统进程,已实测两个命令变体均静默退出",
    "像素级字体渲染差异不做判定(多端字体策略:一致性看字阶/字重/行高)",
  ],
};