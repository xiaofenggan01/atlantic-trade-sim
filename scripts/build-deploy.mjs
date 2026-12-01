#!/usr/bin/env node
// 静态部署产物打包：GitHub Pages 从 docs/ 发布。
// 背景：入口页用根路径 /dist、/fonts，在 github.io/<repo>/ 子路径下会 404，
// 因此复制到 docs/ 时统一改写为相对路径；本地 dev-server 仍走根路径不受影响。
// 约束：字体直接从 node_modules 全量拷贝，不做子集裁剪（浏览器按 unicode-range 按需取）。
import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs');

const PAGES = ['index.html', 'd3.html', 'demo.html'];
const DIRS = ['dist', 'assets'];
const FONTS = [
  ['fusion', 'node_modules/@vp-tw/cjk-web-fonts-fusion-pixel-font/dist'],
  ['wenkai', 'node_modules/lxgw-wenkai-gb-web'],
  ['noto', 'node_modules/@fontsource/noto-sans-sc'],
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const page of PAGES) {
  const html = await readFile(join(root, page), 'utf8');
  const rewritten = html
    .replaceAll('href="/fonts/', 'href="./fonts/')
    .replaceAll('src="/fonts/', 'src="./fonts/')
    .replaceAll('href="/dist/', 'href="./dist/')
    .replaceAll('src="/dist/', 'src="./dist/');
  await writeFile(join(out, page), rewritten);
}

for (const dir of DIRS) {
  await cp(join(root, dir), join(out, dir), { recursive: true });
}

for (const [name, src] of FONTS) {
  await cp(join(root, src), join(out, 'fonts', name), { recursive: true });
}

console.log('打包完成：docs/');
