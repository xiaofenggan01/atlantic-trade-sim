#!/usr/bin/env node
// 开发用静态服务器，零依赖。挂载项目根目录与三个字体包目录。
// 用法：node scripts/dev-server.mjs [端口]，默认 4173。
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 4173);
const mounts = [
  ['/fonts/fusion/', join(root, 'node_modules', '@vp-tw', 'cjk-web-fonts-fusion-pixel-font', 'dist') + sep],
  ['/fonts/wenkai/', join(root, 'node_modules', 'lxgw-wenkai-gb-web') + sep],
  ['/fonts/noto/', join(root, 'node_modules', '@fontsource', 'noto-sans-sc') + sep],
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

const server = createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end(); return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  let base = root, rest = pathname.slice(1);
  for (const [prefix, dir] of mounts) {
    if (pathname.startsWith(prefix)) { base = dir; rest = pathname.slice(prefix.length); break; }
  }
  const file = resolve(base, rest);
  if (file !== resolve(base) && !file.startsWith(resolve(base) + sep)) {
    res.writeHead(403).end(); return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[ext(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 ' + pathname);
  }
});
server.listen(port, () => console.log('dev server on http://localhost:' + port));

function ext(p) {
  const i = p.lastIndexOf('.');
  return i < 0 ? '' : p.slice(i).toLowerCase();
}
