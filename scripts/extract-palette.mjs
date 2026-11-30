#!/usr/bin/env node
// 从风格锚点图提取全局色板：中位切分压到 64 色，按用途分出子色板。
// 用法：node scripts/extract-palette.mjs [锚点图路径]，默认取风格锚点 1 号。
// 产物：assets/palette-64.json 与 资产/色板预览.html，后者在浏览器里看。
import { PNG } from 'pngjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcPath = process.argv[2] || join(root, '..', '中世纪航海贸易游戏-调研', '风格锚点', '锚点-1-开罗暖色.png');
const MAX = 64;

const png = PNG.sync.read(readFileSync(srcPath));
const { width, height, data } = png;
const samples = [];
const STEP = Math.max(1, Math.round(Math.sqrt((width * height) / 160000)));
for (let y = 0; y < height; y += STEP) {
  for (let x = 0; x < width; x += STEP) {
    const i = (y * width + x) * 4;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  }
}

function medianCut(list, depth) {
  if (depth >= 6 || list.length < 2) return [list];
  let ch = 0, best = -1;
  for (let c = 0; c < 3; c++) {
    let lo = 255, hi = 0;
    for (const p of list) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
    if (hi - lo > best) { best = hi - lo; ch = c; }
  }
  if (best <= 0) return [list];
  list.sort((a, b) => a[ch] - b[ch]);
  const mid = list.length >> 1;
  return [...medianCut(list.slice(0, mid), depth + 1), ...medianCut(list.slice(mid), depth + 1)];
}

const boxes = medianCut(samples.slice(), 0);
const centers = boxes.map((b) => {
  let r = 0, g = 0, bl = 0;
  for (const p of b) { r += p[0]; g += p[1]; bl += p[2]; }
  const n = b.length;
  return [r / n, g / n, bl / n];
});
// 中位切分的盒大小天然趋同，占比不可信；把全部采样点按最近代表色重新归类后重数
const counts = new Array(centers.length).fill(0);
for (const p of samples) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < centers.length; i++) {
    const c = centers[i], dr = p[0] - c[0], dg = p[1] - c[1], db = p[2] - c[2];
    const d = dr * dr + dg * dg + db * db;
    if (d < bd) { bd = d; bi = i; }
  }
  counts[bi]++;
}
const all = centers.map((c, i) => ({
  hex: c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''),
  count: counts[i],
})).sort((a, b2) => b2.count - a.count).slice(0, MAX);

function hsv([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h, s, l };
}

const buckets = {
  天空: [], 水面: [], 木作: [], 石作: [], 植被: [], 点缀: [], 深色线稿: [], 亮部: [],
};
for (const c of all) {
  const { h, s, l } = hsv([parseInt(c.hex.slice(0, 2), 16), parseInt(c.hex.slice(2, 4), 16), parseInt(c.hex.slice(4, 6), 16)]);
  let k;
  if (l < 0.14) k = '深色线稿';
  else if (l > 0.92 && s < 0.25) k = '亮部';
  else if (s < 0.16 && l >= 0.14 && l <= 0.92) k = '石作';
  else if (h >= 185 && h < 255) k = l >= 0.55 ? '天空' : '水面';
  else if (h >= 60 && h < 170) k = '植被';
  else if (h >= 10 && h < 55) k = '木作';
  else k = '点缀';
  buckets[k].push('#' + c.hex);
}

const out = {
  generatedFrom: srcPath,
  samples: samples.length,
  colors: all.length,
  subpalettes: buckets,
  all: all.map((c) => ({ hex: '#' + c.hex, share: +(c.count / samples.length * 100).toFixed(2) })),
};
mkdirSync(join(root, 'assets'), { recursive: true });
writeFileSync(join(root, 'assets', 'palette-64.json'), JSON.stringify(out, null, 1));

const sw = Object.entries(buckets).map(([k, list]) =>
  `<h2>${k}（${list.length}）</h2><div class="row">${list.map((h) => `<div class="sw"><i style="background:${h}"></i><code>${h}</code></div>`).join('')}</div>`).join('\n');
const html = `<!doctype html><meta charset="utf-8"><title>色板预览 · 锚点 1 号</title>
<style>body{font:15px/1.7 PingFang SC,sans-serif;margin:24px;background:#F7F5F0;color:#222}
.row{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 20px}
.sw{width:96px;text-align:center}
.sw i{display:block;height:56px;border-radius:6px;border:1px solid #0002}
code{font-size:11px;color:#666}</style>
<h1>全局色板 64 色，来自锚点 1 号</h1>
<p>来源 ${srcPath.split('/').pop()}，采样 ${samples.length} 点。子色板 ${Object.values(buckets).filter(v => v.length).length} 组。全量清单在 assets/palette-64.json。</p>
${sw}`;
writeFileSync(join(root, '资产', '色板预览.html'), html);

console.log('采样', samples.length, '点，输出', all.length, '色');
for (const [k, v] of Object.entries(buckets)) console.log('  ', k, v.length, '色', v.slice(0, 3).join(' '));
const top = out.all.slice(0, 8).map((c) => c.hex + ' ' + c.share + '%').join('，');
console.log('占比前八：', top);
