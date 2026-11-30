// D3 客户端：场景层 640×360 整数倍缩放，界面层日期与航行季走内核时钟。
// 约束：场景层不放文字；缩放只取整数；日期推进演示内核时钟复用。

import { dayToDate, northSeaSeasonOpen } from '../kernel/clock.ts';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const stage = document.getElementById('stage') as HTMLElement;
const dateEl = document.getElementById('date') as HTMLElement;
const seasonEl = document.getElementById('season') as HTMLElement;
const logEl = document.getElementById('log') as HTMLElement;
const letterDate = document.getElementById('letter-date') as HTMLElement;

const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('拿不到画布');

const scene = new Image();
scene.src = 'assets/scene-bruges-640.png';
scene.onload = () => {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scene, 0, 0);
};

function fit(): void {
  const de = document.documentElement;
  const availW = de.clientWidth - 38;
  const availH = Math.max(240, de.clientHeight - 220);
  const raw = Math.min(availW / 640, availH / 360);
  // 一倍以上取整数保像素锐利；窗口比画布还小的时候允许小数缩放，避免横向滚动
  const scale = raw >= 1 ? Math.floor(raw) : Math.max(raw, 0.4);
  canvas.style.width = 640 * scale + 'px';
  canvas.style.height = 360 * scale + 'px';
}
window.addEventListener('resize', fit);
new ResizeObserver(fit).observe(document.documentElement);
fit();

let day = 3; // 开航日 1469-03-22，展示从第 3 天起

function renderDate(): void {
  const d = dayToDate(day);
  dateEl.textContent = `${d.year} 年 ${d.month} 月 ${d.day} 日`;
  letterDate.textContent = `${d.year} 年 ${d.month} 月 ${d.day} 日，于布鲁日`;
  const open = northSeaSeasonOpen(d.month, d.day);
  seasonEl.textContent = open ? '航行季·开' : '封航';
  seasonEl.className = 'num ' + (open ? 'season-open' : 'season-closed');
}
renderDate();

function log(text: string): void {
  for (const child of Array.from(logEl.children)) child.className = 'old';
  const line = document.createElement('div');
  line.textContent = text;
  logEl.appendChild(line);
  while (logEl.children.length > 3) logEl.removeChild(logEl.firstChild as ChildNode);
}

document.getElementById('btn-market')?.addEventListener('click', () => log('市场开门，行情以本港价目为准。'));
document.getElementById('btn-book')?.addEventListener('click', () => log('账簿未开：待垂直切片。'));
document.getElementById('btn-sail')?.addEventListener('click', () => {
  const d = dayToDate(day);
  if (northSeaSeasonOpen(d.month, d.day)) log('出港：伦敦线，顺风。');
  else log('封航期出港：这是第一次亏损教学点的原型。');
});
document.getElementById('btn-rest')?.addEventListener('click', () => {
  day += 1;
  renderDate();
  const d = dayToDate(day);
  log(`休息一日，醒来是 ${d.year} 年 ${d.month} 月 ${d.day} 日。`);
});

log('1469-03-25 开航第三天。布鲁日，水街十四号。');
