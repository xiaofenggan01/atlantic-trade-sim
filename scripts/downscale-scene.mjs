#!/usr/bin/env node
// 把高清场景稿缩成场景层用的 640x360 真像素底图。
// 步骤：中心裁成 16:9，再最近邻缩到 640x360，不做平滑，保留硬边像素感。
// 用法：node scripts/downscale-scene.mjs [输入.png] [输出.png]
import { PNG } from 'pngjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2] || join(root, '资产', '场景-布鲁日码头-v1.png');
const out = process.argv[3] || join(root, 'assets', 'scene-bruges-640.png');

const img = PNG.sync.read(readFileSync(src));
const W = 640, H = 360;
const cropH = Math.round(img.width * (H / W));
const y0 = Math.round((img.height - cropH) / 2);

const png = new PNG({ width: W, height: H });
for (let y = 0; y < H; y++) {
  const sy = y0 + Math.floor((y * cropH) / H);
  for (let x = 0; x < W; x++) {
    const sx = Math.floor((x * img.width) / W);
    const si = (sy * img.width + sx) * 4;
    const di = (y * W + x) * 4;
    for (let k = 0; k < 4; k++) png.data[di + k] = img.data[si + k];
  }
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, PNG.sync.write(png));
console.log('已生成', out, W + 'x' + H, '，源', img.width + 'x' + img.height, '裁至', img.width + 'x' + cropH);
