// D5 客户端：海面、昼夜、雨、人群四项的渲染验证。
// 时间由内核日期驱动，天气与人群随机数走内核分通道；画面本身不要求跨引擎一致，模拟状态要求。

import { dayToDate, northSeaSeasonOpen } from '../kernel/clock.ts';
import { makeChannelRng } from '../kernel/rng.ts';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const clockEl = document.getElementById('clock') as HTMLElement;
const seasonEl = document.getElementById('season') as HTMLElement;
const fpsEl = document.getElementById('fps') as HTMLElement;

const params = new URLSearchParams(location.search);
const W = 640, H = 360;
const SEA_TOP = 286;

// 调色板取自 assets/palette-64.json 的锚点色
const C = {
  skyDay: '#47adfc', skyDayHi: '#70c7fc', seaDeep: '#045d96', seaGlint: '#cae9fc',
  ink: '#170d0a', wood: '#763e25', woodDark: '#4b2717', woodDark2: '#30180f', wood2: '#653019',
  parchment: '#faf8f4', gold: '#fde1ab', tan: '#f9c28e', stone: '#acb5c0', olive: '#a8a84c',
};

// 时间：hour 为游戏内小时，浮点。默认 8 点，慢速一格真实秒走 6 游戏分。
let day = 3;
let hour = Number(params.get('hour') ?? 8);
let raining = params.get('rain') === '1';
let fast = false;

const weather = makeChannelRng('1469-bruges', 'weather');
const crowdRng = makeChannelRng('1469-bruges', 'market');

// 人群：三十人，各有颜色、横向位置、速度、方向，走市场通道派生。
interface Walker { x: number; speed: number; hue: string; bob: number }
const walkers: Walker[] = Array.from({ length: 30 }, () => {
  const pick = [C.wood, C.woodDark2, C.stone, C.olive, C.tan];
  return {
    x: crowdRng.next() * (W - 40) + 20,
    speed: 8 + crowdRng.next() * 14,
    hue: pick[Math.floor(crowdRng.next() * pick.length)],
    bob: crowdRng.next() * Math.PI * 2,
  };
});

// 雨：整屏十条，倾角 26.6 度即横向位移是纵向的一半。
interface Drop { x: number; y: number }
const drops: Drop[] = Array.from({ length: 10 }, () => ({ x: weather.next() * W, y: weather.next() * H }));
let flashFrames = 0;
let nextFlashSec = 2 + weather.next() * 3;

let last = performance.now();
let fpsAcc = 0, fpsN = 0, fpsShown = 0;

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function mix(a: number[], b: number[], t: number): string {
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}
function hex(h: string): number[] {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

// 昼夜天空：夜到黎明到白天到黄昏回夜，四段插值，输出 css 颜色字符串。
function skyColors(h: number): { top: string; bottom: string } {
  const dayT = hex(C.skyDay), dayHi = hex(C.skyDayHi), night = hex('#10182e'), dawn = hex(C.tan);
  if (h >= 7 && h < 17) return { top: C.skyDay, bottom: C.skyDayHi };
  if (h >= 5 && h < 7) { const t = (h - 5) / 2; return { top: mix(night, dawn, t), bottom: mix(dawn, dayHi, t) }; }
  if (h >= 17 && h < 19.5) { const t = (h - 17) / 2.5; return { top: mix(dayT, dawn, t), bottom: mix(dayHi, night, t) }; }
  if (h >= 19.5 && h < 22) { const t = (h - 19.5) / 2.5; return { top: mix(dawn, night, t), bottom: mix(night, night, t) }; }
  return { top: '#10182e', bottom: '#10182e' };
}

function drawSea(time: number, sunX: number, isNight: boolean): void {
  ctx.fillStyle = C.seaDeep;
  ctx.fillRect(0, SEA_TOP, W, H - SEA_TOP);
  // 两阶亮蓝波光：横条随时间横移，近岸条更宽
  for (let i = 0; i < 6; i++) {
    const y = SEA_TOP + 8 + i * 12;
    const off = Math.sin(time * 0.001 + i * 1.7) * 14 + i * 9;
    ctx.fillStyle = i % 2 === 0 ? C.skyDay : C.skyDayHi;
    for (let x = -40; x < W; x += 90) {
      ctx.fillRect(((x + off) % (W + 60) + W + 60) % (W + 60), y, 34 + i * 6, 2 + (i > 3 ? 1 : 0));
    }
  }
  // 日月倒影：一列竖向碎光
  if (sunX > 0) {
    ctx.fillStyle = isNight ? C.parchment : C.gold;
    for (let y = SEA_TOP + 4; y < H - 4; y += 6) {
      const wob = Math.sin(time * 0.003 + y * 0.4) * 6;
      ctx.fillRect(sunX + wob, y, 3, 2);
    }
  }
}

function drawSkyline(isNight: boolean, time: number): void {
  // 远岸城郭剪影
  ctx.fillStyle = C.woodDark2;
  ctx.fillRect(0, 236, W, 50);
  // 钟楼
  ctx.fillRect(470, 150, 16, 136);
  ctx.fillStyle = C.wood2;
  ctx.beginPath(); ctx.moveTo(466, 150); ctx.lineTo(478, 132); ctx.lineTo(490, 150); ctx.fill();
  // 阶梯山墙仓库三座
  const gable = (x: number, w: number, h: number, body: string) => {
    ctx.fillStyle = body;
    ctx.fillRect(x, 286 - h, w, h);
    ctx.fillStyle = C.woodDark;
    ctx.beginPath();
    ctx.moveTo(x - 3, 286 - h); ctx.lineTo(x + w / 2, 286 - h - 18); ctx.lineTo(x + w + 3, 286 - h);
    ctx.fill();
  };
  gable(24, 90, 44, C.wood);
  gable(128, 74, 58, C.woodDark);
  gable(214, 96, 38, C.wood2);
  // 仓前码头平台
  ctx.fillStyle = C.woodDark2;
  ctx.fillRect(0, 286, W, 22);
  ctx.fillStyle = C.wood;
  for (let x = 8; x < W; x += 26) ctx.fillRect(x, 288, 18, 3);
  // 夜里点窗
  if (isNight) {
    ctx.fillStyle = C.gold;
    for (const [x, y] of [[44, 256], [60, 256], [150, 244], [166, 244], [238, 262], [254, 262], [474, 200]] as const) {
      ctx.fillRect(x, y, 3, 4);
    }
  }
  // 停泊的柯克船剪影
  ctx.fillStyle = C.woodDark;
  ctx.fillRect(330, 262, 120, 22);
  ctx.fillRect(352, 250, 76, 12);
  ctx.fillRect(386, 196, 3, 66);
  ctx.fillStyle = C.parchment;
  ctx.fillRect(392, 202, 26, 34);
  ctx.fillStyle = C.wood2;
  ctx.fillRect(330, 282, 120, 2);
  // 桅杆灯
  if (isNight) { ctx.fillStyle = C.gold; ctx.fillRect(386, 200, 2, 2); }
}

function drawWalkers(time: number): void {
  for (const wk of walkers) {
    const bob = Math.sin(time * 0.012 + wk.bob) > 0 ? 0 : 1;
    const y = 306 + bob;
    ctx.fillStyle = C.ink;
    ctx.fillRect(wk.x - 3, y - 10, 8, 11);
    ctx.fillStyle = wk.hue;
    ctx.fillRect(wk.x - 2, y - 9, 6, 9);
    ctx.fillStyle = C.tan;
    ctx.fillRect(wk.x - 2, y - 13, 6, 5);
    ctx.fillStyle = C.ink;
    ctx.fillRect(wk.x - 2, y - 13, 6, 2);
  }
}

function updateWalkers(dt: number): void {
  for (const wk of walkers) {
    wk.x += wk.speed * dt * (Math.sin(wk.bob) > 0 ? 1 : -1);
    if (wk.x < 16) wk.x = 16;
    if (wk.x > W - 16) wk.x = W - 16;
  }
}

function updateRain(dtSec: number, now: number): void {
  if (!raining) { flashFrames = 0; return; }
  for (const d of drops) {
    d.y += 300 * dtSec;
    d.x += 150 * dtSec;
    if (d.y > H) { d.y = -14; d.x = weather.next() * (W + 60) - 30; }
    if (d.x > W + 20) d.x -= W + 40;
  }
  nextFlashSec -= dtSec;
  if (nextFlashSec <= 0 && flashFrames === 0) { flashFrames = 7; nextFlashSec = 1.2 + weather.next() * 2.5; }
  if (flashFrames > 0) flashFrames--;
  void now;
}

function drawRain(): void {
  if (!raining) return;
  ctx.fillStyle = 'rgba(202,233,252,0.62)';
  for (const d of drops) ctx.fillRect(d.x, d.y, 1, 14);
}

function frame(now: number): void {
  const dtMs = Math.min(50, now - last);
  last = now;
  const dtSec = dtMs / 1000;
  const hourStep = fast ? 1.2 : 0.1; // 加速时一真实秒走 72 游戏分
  hour += (dtMs / 1000) * hourStep;
  while (hour >= 24) { hour -= 24; day += 1; }

  updateWalkers(dtSec);
  updateRain(dtSec, now);

  const isNight = hour < 5.5 || hour >= 19.5;
  const sunT = (hour - 6) / 13; // 6 到 19 时横穿天顶
  const sunX = Math.round(sunT * W);
  const sunY = 60 + Math.sin(Math.max(0, Math.min(1, sunT)) * Math.PI) * 60;

  // 天空
  const sky = skyColors(hour);
  ctx.fillStyle = sky.top;
  ctx.fillRect(0, 0, W, SEA_TOP);
  // 太阳或月亮
  if (hour >= 6 && hour < 19) {
    ctx.fillStyle = C.gold;
    ctx.fillRect(sunX - 6, Math.round(sunY) - 6, 12, 12);
    ctx.fillStyle = C.tan;
    ctx.fillRect(sunX - 6, Math.round(sunY) - 6, 12, 3);
  } else {
    const mx = ((hour + 24 - 20) % 12) / 12 * W;
    ctx.fillStyle = C.parchment;
    ctx.fillRect(Math.round(mx), 46, 9, 9);
    ctx.fillStyle = sky.top;
    ctx.fillRect(Math.round(mx) + 4, 44, 9, 9);
    // 星
    ctx.fillStyle = 'rgba(250,248,244,0.8)';
    for (let i = 0; i < 24; i++) {
      const sx = (i * 97 + 31) % W, sy = (i * 53 + 11) % 180;
      if ((i + Math.floor(now / 700)) % 3 !== 0) ctx.fillRect(sx, sy, 1, 1);
    }
  }

  drawSea(now, hour >= 6 && hour < 19 ? sunX : Math.round(((hour + 24 - 20) % 12) / 12 * W), isNight);
  drawSkyline(isNight, now);
  drawWalkers(now);
  drawRain();

  // 昼夜全局调色：夜里压蓝，黄昏压暖
  if (hour >= 19.5 || hour < 5.5) { ctx.fillStyle = 'rgba(8,14,34,0.42)'; ctx.fillRect(0, 0, W, H); }
  else if (hour >= 17 && hour < 19.5) { ctx.fillStyle = `rgba(150,60,20,${0.28 * (1 - Math.abs(18.25 - hour) / 1.75)})`; ctx.fillRect(0, 0, W, H); }
  else if (hour >= 5.5 && hour < 7) { ctx.fillStyle = `rgba(255,190,90,${0.16 * (1 - Math.abs(6.25 - hour) / 0.75)})`; ctx.fillRect(0, 0, W, H); }
  // 闪电：白屏闪烁，帧数与间隔满足光敏阈值
  if (flashFrames > 0) {
    ctx.fillStyle = flashFrames % 2 === 0 ? 'rgba(250,248,244,0.34)' : 'rgba(250,248,244,0.18)';
    ctx.fillRect(0, 0, W, H);
  }

  const d = dayToDate(day);
  const hh = String(Math.floor(hour)).padStart(2, '0');
  const mm = String(Math.floor((hour % 1) * 60)).padStart(2, '0');
  clockEl.textContent = `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')} ${hh}:${mm}`;
  seasonEl.textContent = northSeaSeasonOpen(d.month, d.day) ? '北海西线：航行季' : '北海西线：封航';

  fpsAcc += dtSec; fpsN++;
  if (fpsAcc >= 0.5) { fpsShown = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
  fpsEl.textContent = `帧率 ${fpsShown}　人群 30　雨丝 ${raining ? drops.length : 0}`;

  requestAnimationFrame(frame);
}

document.getElementById('btn-rain')?.addEventListener('click', () => { raining = !raining; });
document.getElementById('btn-speed')?.addEventListener('click', () => { fast = !fast; });
document.getElementById('btn-hour')?.addEventListener('click', () => { hour = 12; });
document.getElementById('btn-night')?.addEventListener('click', () => { hour = 23; });

requestAnimationFrame(frame);
