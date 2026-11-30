// D7 无头跑局：三策略加摆烂基线，各一百局，输出收益分布与反套利体检。
// 复用 src/sim 的模拟核心，本文件只提供策略与统计，不新增任何机制。
// 用法：esbuild 打包后 node 执行，报告写 assets/mc-report.json。

import { newGame, buy, sell, sailTo, endDay, quotesFor, priceOf, cargoUsed, answerCard } from './game.ts';
import { GOODS, PORTS } from './world.ts';
import type { GameState } from './game.ts';

const GAMES = 100;
const DAY_CAP = 200;
const SEED_PREFIX = '1469-mc-';
const OTHER = (p: string) => (p === 'bruges' ? 'london' : 'bruges');
// 每单位净利估计：对岸卖价乘压力折扣，减去本港买入价加推价损耗。固定开销由总量覆盖，排序看单位净利。
function unitMargin(s: GameState, goodId: string, other: string): number {
  const there = priceOf(s, other as 'bruges' | 'london', goodId) * 0.95;
  const here = priceOf(s, s.port, goodId) * 1.04;
  return there - here;
}
function rankedByMargin(s: GameState): typeof GOODS[number][] {
  const other = OTHER(s.port);
  return [...GOODS].sort((a, b) => unitMargin(s, b.id, other) - unitMargin(s, a.id, other));
}

interface Metrics {
  finalWorth: number; minCash: number; voyages: number; storms: number;
  taxPaid: number; wages: number; lossValue: number; bankrupt: boolean;
}

function worth(s: GameState): number {
  let v = s.cash;
  for (const g of GOODS) v += priceOf(s, s.port, g.id) * s.cargo[g.id];
  return v;
}

// 策略返回一次动作；模拟器循环调用直到天数上限。
// 保守：只碰每单位净利 2.2 镑以上的货，只买最小优惠批，舱满四件才走。到港由 play 统一清舱。
function stepConservative(s: GameState): void {
  const other = OTHER(s.port) as 'bruges' | 'london';
  const ranked = rankedByMargin(s).filter((g) => unitMargin(s, g.id, other) >= 2.2);
  for (const g of ranked) {
    const q = quotesFor(s, s.port, g.id)[2];
    if (q && q.qty > 0 && q.total <= s.cash) { buy(s, s.port, g.id, 2); return; }
  }
  if (cargoUsed(s) >= 4) {
    const rep = sailTo(s, other);
    if (rep.daysSailed === 0) endDay(s);
  }
  else endDay(s);
}

// 标准：按单位净利挑货，买小批，能买就走。
function stepStandard(s: GameState): void {
  const other = OTHER(s.port) as 'bruges' | 'london';
  const ranked = rankedByMargin(s).filter((g) => unitMargin(s, g.id, other) > 0);
  for (const g of ranked) {
    const q = quotesFor(s, s.port, g.id)[2];
    if (q && q.qty > 0 && q.total <= s.cash) { buy(s, s.port, g.id, 2); return; }
  }
  const rep = sailTo(s, other);
  if (rep.daysSailed === 0) endDay(s);
}

// 激进：只挑单位净利最高的一种货，买最大批，买完立刻走。
function stepAggressive(s: GameState): void {
  const other = OTHER(s.port) as 'bruges' | 'london';
  const ranked = rankedByMargin(s).filter((g) => unitMargin(s, g.id, other) > 0);
  for (const g of ranked) {
    const q = quotesFor(s, s.port, g.id)[0];
    if (q && q.qty > 0 && q.total <= s.cash) { buy(s, s.port, g.id, 0); return; }
    const small = quotesFor(s, s.port, g.id)[1];
    if (small && small.qty > 0 && small.total <= s.cash) { buy(s, s.port, g.id, 1); return; }
  }
  const rep = sailTo(s, other);
  if (rep.daysSailed === 0) endDay(s);
}

// 摆烂：什么都不买，只在港口休息，检验不作为是否会被惩罚。
function stepIdle(s: GameState): void {
  endDay(s);
}

function play(seed: string, step: (s: GameState) => void): { s: GameState; m: Metrics } {
  const s = newGame(seed);
  const m: Metrics = { finalWorth: 0, minCash: s.cash, voyages: 0, storms: 0, taxPaid: 0, wages: 0, lossValue: 0, bankrupt: false };
  let guard = 0;
  while (s.day < DAY_CAP && !s.gameOver) {
    if (++guard > 6000) throw new Error('步数保险丝触发：seed=' + seed + ' day=' + s.day + ' cash=' + s.cash.toFixed(2) + ' port=' + s.port + ' cargo=' + cargoUsed(s));
    const wages0 = s.totals.wages;
    step(s);
    // 无头局自动应答事件卡，一律选第一项
    while (s.pendingCards.length > 0) answerCard(s, s.pendingCards[0].id, 0);
    if (s.totals.wages > wages0) {
      // 到港清舱：策略只管进货与出港，卖出在到港后立即执行
      m.voyages++;
      for (const g of GOODS) if (s.cargo[g.id] > 0) sell(s, s.port, g.id);
    }
    m.minCash = Math.min(m.minCash, s.cash);
  }
  m.finalWorth = worth(s);
  m.taxPaid = s.totals.taxPaid;
  m.wages = s.totals.wages;
  m.lossValue = s.totals.lossValue;
  // 破产口径：终局身家不足二十镑，即已无力凑齐下一趟的固定开销；航次中出现负现金算作赊账，不算破产
  m.bankrupt = m.finalWorth < 20;
  return { s, m };
}

function stats(xs: number[]): { mean: number; median: number; p5: number; p25: number; p75: number; p95: number; min: number; max: number } {
  const a = [...xs].sort((x, y) => x - y);
  const q = (p: number) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  const mean = a.reduce((n, x) => n + x, 0) / a.length;
  return { mean, median: q(0.5), p5: q(0.05), p25: q(0.25), p75: q(0.75), p95: q(0.95), min: a[0], max: a[a.length - 1] };
}

const fmt = (n: number) => n.toFixed(1);

function runStrategy(name: string, step: (s: GameState) => void) {
  const ms: Metrics[] = [];
  for (let i = 0; i < GAMES; i++) ms.push(play(SEED_PREFIX + name + '-' + i, step).m);
  const worths = ms.map((m) => m.finalWorth);
  const st = stats(worths.map((w) => w / 120)); // 本金 120 镑，报 ROI
  const bankrupt = ms.filter((m) => m.bankrupt).length;
  const storms = ms.reduce((n, m) => n + m.storms, 0);
  const voyages = ms.reduce((n, m) => n + m.voyages, 0);
  const row = { name, roi: st, bankrupt, storms, voyages, perVoyageTax: ms.reduce((n, m) => n + m.taxPaid, 0) / Math.max(1, voyages) };
  console.log(
    name.padEnd(4, '　') +
    ' ROI 中位 ' + st.median.toFixed(2) + '，均值 ' + st.mean.toFixed(2) +
    '，五分位 ' + st.p5.toFixed(2) + ' 到 ' + st.p95.toFixed(2) +
    '，区间 ' + st.min.toFixed(2) + ' 到 ' + st.max.toFixed(2) +
    '，破产 ' + bankrupt + ' 局，航次 ' + voyages);
  return row;
}

console.log('== 收益分布：' + GAMES + ' 局每策略，' + DAY_CAP + ' 天上限，本金 120 镑，ROI = 终局身家比本金 ==');
const rows = [
  runStrategy('保守', stepConservative),
  runStrategy('标准', stepStandard),
  runStrategy('激进', stepAggressive),
  runStrategy('摆烂', stepIdle),
];

// 反套利体检一：同港买卖必须亏（买入均价被推高，卖出均价被压低）
{
  const s = newGame('arbitrage-same');
  for (const g of GOODS) {
    buy(s, s.port, g.id, 0);
    sell(s, s.port, g.id);
  }
  console.log('体检一 同港买卖：四货各买最大批再全部卖回，现金', s.cash.toFixed(2),
    '镑；结论', s.cash < 120 ? '亏损，套利关闭' : '有利可图，套利未关');
}

// 反套利体检二：同航线来回梭同一对货，需求与压力闸门应防止单轮利润暴涨
{
  const s = newGame('arbitrage-shuttle');
  const perLoop: number[] = [];
  for (let loop = 0; loop < 6; loop++) {
    const before = s.cash;
    for (let pass = 0; pass < 6; pass++) {
      const other = OTHER(s.port);
      let acted = false;
      for (const g of rankedByMargin(s)) {
        if (unitMargin(s, g.id, other) <= 0) continue;
        const q = quotesFor(s, s.port, g.id)[2];
        if (q && q.qty > 0 && q.total <= s.cash) { buy(s, s.port, g.id, 2); acted = true; break; }
      }
      if (!acted) break;
    }
    sailTo(s, OTHER(s.port));
    for (const g of GOODS) sell(s, s.port, g.id);
    perLoop.push(s.cash - before);
  }
  const peak = Math.max(...perLoop);
  const saturating = perLoop[perLoop.length - 1] < perLoop[0];
  console.log('体检二 航线梭哈：六轮单轮利润', perLoop.map((n) => n.toFixed(1)).join(' → '),
    '镑；结论', saturating ? '递减转亏，闸门生效，持续磨同一航线会被需求饱和惩罚' : '未递减，闸门可疑');
}

import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('assets', { recursive: true });
writeFileSync('assets/mc-report.json', JSON.stringify({ games: GAMES, dayCap: DAY_CAP, rows }, null, 1));
console.log('报告已写 assets/mc-report.json');
