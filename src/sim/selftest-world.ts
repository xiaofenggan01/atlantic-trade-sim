// 世界自测 v2：确定性、战争时间线、事件调度、封航、破产链、无套利。
// 用法：node src/sim/selftest-world.ts，任何一条不过即退出码 1。

import { newGame, buy, sell, sailTo, endDay, quotesFor, priceOf, cargoUsed, answerCard, takeLoan, checkLoanSafe, netWorth, formatDate } from './game.ts';
import { GOODS, routePath, routeDays, routeOpen, seasonStrict } from './world.ts';
import { EPOCH_MS } from '../kernel/clock.ts';
import type { GameState } from './game.ts';

let fails = 0;
function ok(cond: boolean, name: string): void {
  if (!cond) { fails++; console.log('FAIL', name); } else console.log('ok  ', name);
}

function stable(s: GameState): string {
  const parts = [s.day, s.port, s.cash.toFixed(6), s.morale, s.food, s.debt.toFixed(6), s.shipLevel,
    Object.keys(s.agents).sort().join(','), s.warActive ? 1 : 0,
    GOODS.map((g) => s.cargo[g.id]).join(','),
    ...GOODS.flatMap((g) => s.prices['bruges'][g.id].pressure.toFixed(6) + ':' + s.prices['london'][g.id].demand.toFixed(4))];
  return parts.join('|');
}

// 机器人：按单位净利挑货，小批，能走就走，自动应答事件卡选第一项
function bot(seed: string, days: number): string {
  const s = newGame(seed);
  let guard = 0;
  while (s.day < days && !s.gameOver) {
    if (++guard > 8000) throw new Error('保险丝');
    let acted = false;
    const other = ['bristol', 'london', 'calais', 'bruges', 'rouen', 'larochelle', 'bordeaux', 'bilbao', 'porto', 'lisbon']
      .find((p) => p !== s.port) as GameState['port'];
    for (const g of GOODS) {
      const there = priceOf(s, other, g.id) * 0.95;
      const here = priceOf(s, s.port, g.id) * 1.04;
      if (there - here <= 0.5) continue;
      const q = quotesFor(s, s.port, g.id)[2];
      if (q && q.qty > 0 && q.total <= s.cash) { buy(s, s.port, g.id, 2); acted = true; break; }
    }
    if (!acted) {
      const dest = routeDays(s.port, other) < 99 ? other : s.port;
      const rep = sailTo(s, dest as GameState['port']);
      if (rep.daysSailed === 0) endDay(s);
      else while (s.pendingCards.length > 0) answerCard(s, s.pendingCards[0].id, 0);
    }
    while (s.pendingCards.length > 0) answerCard(s, s.pendingCards[0].id, 0);
  }
  return stable(s);
}

const a = bot('w-1', 900);
const b = bot('w-1', 900);
ok(a === b, '同种子两遍终局一致');
ok(bot('w-2', 900) !== a, '换种子终局不同');

// 战争时间线：1469 至 1473 开战，1474 停战
{
  const s = newGame('war');
  ok(s.warActive === true, '开局 1469 战争进行中');
  s.day = Math.round((Date.UTC(1474, 7, 1) - EPOCH_MS) / 86400000);
  // 同步战争标记由 syncCalendar 在出港与日推时做，这里借 endDay 推一天触发
  endDay(s);
  ok(s.warActive === false, '1474 条约后战争结束');
}

// 封航：北海西线 1 月封航，伦敦到布鲁日走不了
{
  const s = newGame('winter');
  s.day = Math.round((Date.UTC(1470, 0, 10) - EPOCH_MS) / 86400000);
  s.port = 'london';
  const rep = sailTo(s, 'bruges');
  ok(rep.daysSailed === 0 && rep.blocked === true, '1 月北海西线封航，出港被挡');
  s.day = Math.round((Date.UTC(1470, 5, 10) - EPOCH_MS) / 86400000);
  const rep2 = sailTo(s, 'bruges');
  ok(rep2.daysSailed > 0, '6 月同航线可走');
}

// 事件调度：卡池可被触发且冷却生效
{
  const s = newGame('events');
  let fired = 0;
  for (let i = 0; i < 400 && fired < 3; i++) { endDay(s); fired += s.pendingCards.length; while (s.pendingCards.length) answerCard(s, s.pendingCards[0].id, 0); }
  ok(fired >= 1, '400 天内至少触发一张事件卡，实际 ' + fired);
}

// 海贷与破产链
{
  const s = newGame('loan');
  ok(takeLoan(s, 80) === true, '海贷借出 80 镑');
  s.debt = 160;
  checkLoanSafe(s);
  ok(s.bankruptStage === 1, '负债 160 进入行会催缴阶段');
  s.debt = 240;
  checkLoanSafe(s);
  ok(s.gameOver === 'debtfall', '负债 240 入债狱，终局');
}

// 套利体检：同港买卖必须亏
{
  const s = newGame('arb');
  for (const g of GOODS) { buy(s, s.port, g.id, 0); sell(s, s.port, g.id); }
  ok(s.cash < 120, '同港买卖亏损，套利关闭，现金 ' + s.cash.toFixed(2));
}

// 航路：布鲁日到里斯本存在路径且天数合理
{
  const path = routePath('bruges', 'lisbon');
  ok(path[0] === 'bruges' && path[path.length - 1] === 'lisbon', '布鲁日到里斯本寻路可达，途经 ' + path.join('→'));
  ok(routeDays('bruges', 'lisbon') >= 5 && routeDays('bruges', 'lisbon') <= 12, '长航线天数在 5 到 12 之间');
  ok(seasonStrict('london', 'bruges') === true && seasonStrict('london', 'lisbon') === false, '北方线封航口径正确');
  ok(routeOpen({ year: 1470, month: 6, day: 1, weekday: 1 }, 'london', 'lisbon') === true, '南方线六月可航');
}

// 净身家与日期
{
  const s = newGame('nw');
  ok(netWorth(s) > 100 && netWorth(s) < 140, '开局净身家在 100 到 140 镑');
  ok(formatDate(42) === '1469-05-03', '开局日为 1469-05-03 开航日');
}

console.log(fails === 0 ? '世界自测全部通过' : `世界自测 ${fails} 条未过`);
process.exitCode = fails === 0 ? 0 : 1;
