/* ============================================================
   CEM 生成器 —— 从组件源码 JSDoc 注解生成 Custom Elements Manifest
   (schema:官方 CEM v1.0.0,custom-elements.json;生成器为本仓库自有,
    替代 @custom-elements-manifest/analyzer CLI——后者在本机 Windows 环境
    存在 glob/cwd 痼疾:静默无产物或全盘扫描卡死。JSDoc 注解格式与 analyzer
    一致(@attr/@slot/@cssprop/@csspart/@fires),将来切换 analyzer 无需改源码)
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..', 'src', 'assets', 'src');
const outPath = path.resolve(here, '..', 'src', 'assets', 'custom-elements.json');
const compDir = path.join(srcRoot, 'components');

const files = fs.readdirSync(compDir).filter(f => f.endsWith('.js') && f !== 'index.js').sort();
const manifest = { schemaVersion: '1.0.0', readme: '', tags: [], files: [] };

for (const f of files) {
  const text = fs.readFileSync(path.join(compDir, f), 'utf8');
  const defines = [...text.matchAll(/customElements\.define\(\s*['"]([\w-]+)['"]\s*,\s*(\w+)\s*\)/g)];
  const declarations = [];
  const exports = [];

  for (const [, tagName, className] of defines) {
    // 类前 JSDoc 块(tempered dot:禁止跨越块尾 \*/,防止吞并上一个类的注释)
    const docRe = new RegExp('/\\*\\*((?:(?!\\*/)[\\s\\S])*)\\*/\\s*export\\s+class\\s+' + className + '\\b');
    const dm = docRe.exec(text);
    const doc = dm ? dm[1] : '';
    const lines = doc.split('\n').map(l => l.replace(/^\s*\*\s?/, '').trim());
    const firstTag = lines.findIndex(l => l.startsWith('@'));
    const description = lines.slice(0, firstTag === -1 ? lines.length : firstTag)
      .filter(l => l && !l.startsWith('====') && !l.startsWith('sl-'))
      .join(' ').trim();

    const attributes = [];
    const slots = [];
    const cssProperties = [];
    const cssParts = [];
    const events = [];
    const text0 = firstTag === -1 ? '' : lines.slice(firstTag).join('\n');

    for (const m of text0.matchAll(/@attr(?:ute)?\s+\{([^}]+)\}\s+(\[[^\]]+\]|[\w-]+)\s*-\s*(.+)/g)) {
      let name = m[2], def;
      if (name.startsWith('[')) {           // [name] 可选属性;[name=value] 带默认值
        const inner = name.slice(1, -1);
        const eq = inner.indexOf('=');
        if (eq >= 0) { def = inner.slice(eq + 1); name = inner.slice(0, eq); } else { name = inner; }
      }
      const attr = { name, type: { text: m[1] }, description: m[3].trim() };
      if (def !== undefined) attr.default = def;
      attributes.push(attr);
    }
    for (const m of text0.matchAll(/@slot\s+(?:\[([\w-]+)\]|([\w][\w-]*))?\s*-?\s*(.*)/g)) {
      slots.push({ name: m[1] ?? m[2] ?? '', description: (m[3] ?? '').trim() });
    }
    for (const m of text0.matchAll(/@cssprop\s+\{([^}]+)\}\s+(--[\w-]+)\s*-\s*(.+)/g)) {
      cssProperties.push({ name: m[2], type: { text: m[1] }, description: m[3].trim() });
    }
    for (const m of text0.matchAll(/@csspart\s+([\w-]+)\s*-\s*(.+)/g)) {
      cssParts.push({ name: m[1], description: m[2].trim() });
    }
    for (const m of text0.matchAll(/@fires\s+([\w-]+)/g)) {
      events.push({ name: m[1], type: { text: 'CustomEvent' } });
    }

    declarations.push({
      kind: 'class',
      name: className,
      tagName,
      description,
      attributes,
      slots,
      cssProperties,
      cssParts,
      events,
      customElement: true,
    });
    exports.push({ kind: 'js', name: tagName, declaration: { name: className, module: `components/${f}` } });
    exports.push({ kind: 'custom-element-definition', name: tagName, declaration: { name: className, module: `components/${f}` } });
  }

  manifest.files.push({ kind: 'javascript-module', path: `components/${f}`, declarations, exports: exports.filter(e => e.kind === 'custom-element-definition') });
}

fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n');
const n = manifest.files.reduce((a, x) => a + x.declarations.length, 0);
console.log(`CEM done → ${path.relative(path.resolve(here, '..'), outPath)}(${n} 个标签)`);
