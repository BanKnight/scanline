/* 组件构建:源码 assets/src → 产物 assets/components.js(打包)+ assets/custom-elements.json(CEM) */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..', 'src', 'assets', 'src');
const outDir = path.resolve(here, '..', 'src', 'assets');

// 1) 打包:IIFE 经典脚本(页面 <script src> 直引,file:// 直开)
await build({
  entryPoints: [path.join(srcRoot, 'components', 'index.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['es2020'],
  outfile: path.join(outDir, 'components.js'),
  nodePaths: [path.join(here, 'node_modules')], // 依赖不在入口祖先链上,显式指定解析路径
  logLevel: 'info',
});

// 2) CEM:机器可读组件契约(标签/属性/插槽/cssprop/csspart;生成器自有,schema 官方 CEM v1.0.0)
execSync(`node "${path.join(here, 'generate-cem.mjs')}"`, { stdio: 'inherit' });

console.log('build done → assets/components.js + assets/custom-elements.json');
