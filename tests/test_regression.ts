// 回归测试：0.1.0 首版可玩的缺陷复现与防回退。
// 背景：首版把规则跑通了，但若干读数与事件对玩家撒谎，这里逐条钉住玩家可感知的行为。
// 设计意图：只断言玩家看得见的结果，不锁内部实现；种子固定，任何一条不过即退出码非零。
// 约束：Node 22.18 以上原生去类型直接跑，无需打包；类型导入必须写 import type。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newGame, sailTo, endDay, answerCard, takeLoan, repayLoan, driftOf, priceOf, attribution, WAGES_PER_CREW,
  buy, quotesFor, hireAgent, netWorth, deposit, draw, remit, takePartner, spendable, agentBalance, STORM_CASH_LOSS,
} from '../src/sim/game.ts';
import { CARDS, cardCtx, evalCond } from '../src/sim/events.ts';
import { GOODS, routeDays } from '../src/sim/world.ts';
import { EPOCH_MS } from '../src/kernel/clock.ts';
import type { GameState } from '../src/sim/game.ts';

const dayOf = (y: number, m: number, d: number): number => Math.round((Date.UTC(y, m - 1, d) - EPOCH_MS) / 86400000);

function drawCard(s: GameState, id: string): void {
  const c = CARDS.find((x) => x.id === id);
  assert.ok(c, `卡池里没有 ${id}`);
  s.pendingCards.push({ id: c.id, name: c.name, text: c.text, options: c.options });
}

function answerAll(s: GameState): void {
  while (s.pendingCards.length > 0) answerCard(s, s.pendingCards[0].id, 0);
}

test('缺陷 1：景气读数是数字，卖压下读作滞销、买压下读作热销', () => {
  const s = newGame('reg-drift');
  assert.equal(typeof driftOf(s, 'london', 'wool'), 'number');
  s.prices.london.wool.pressure = -0.3;
  assert.ok(driftOf(s, 'london', 'wool') < -0.04, '卖压把价格压到常态以下时应读作滞销');
  s.prices.london.wool.pressure = 0.3;
  assert.ok(driftOf(s, 'london', 'wool') > 0.04, '买压把价格抬到常态以上时应读作热销');
});

test('缺陷 2：舱位条件可求值，依赖舱位的 S06 与 P20 能被抽到', () => {
  const s = newGame('reg-hold');
  s.cargo.wool = 8;
  const ctx = cardCtx(s);
  assert.equal(ctx.hold, 8);
  assert.equal(ctx.holdMax, 12);
  assert.equal(evalCond('hold >= 6', ctx), true);
  const seen = new Set<string>();
  for (let i = 0; i < 600; i++) {
    s.cargo.wool = 8;
    s.cash = 500;
    endDay(s);
    for (const c of s.pendingCards) seen.add(c.id);
    answerAll(s);
  }
  assert.ok(seen.has('S06'), '600 天满舱歇港没抽到共同海损');
  assert.ok(seen.has('P20'), '600 天满舱歇港没抽到行会抽检');
});

test('缺陷 3：1474 年乌得勒支条约卡会触发', () => {
  const s = newGame('reg-treaty');
  s.day = dayOf(1474, 6, 1);
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    endDay(s);
    for (const c of s.pendingCards) seen.add(c.id);
    answerAll(s);
  }
  assert.ok(seen.has('M04'), '1474 年 6 月起 60 天内没抽到乌得勒支条约');
});

test('缺陷 4：聘代理卡扣钱后真的聘到代理', () => {
  const s = newGame('reg-agent');
  s.cash = 200;
  drawCard(s, 'P23');
  const log = answerCard(s, 'P23', 0);
  assert.equal(s.cash, 50, '扣 150 镑后应剩 50 镑');
  assert.equal(s.agents[s.port], true, '扣了 150 镑却没聘到本港代理');
  assert.notEqual(log, '');
});

test('缺陷 5：航程回执带进港税与工资，亏损归因按最大开销桶说话', () => {
  const s = newGame('reg-report');
  s.cash = 200;
  s.cargo.cloth = 10;
  const rep = sailTo(s, 'london');
  let cargoValue = 0;
  for (const g of GOODS) cargoValue += priceOf(s, 'london', g.id) * s.cargo[g.id];
  assert.equal(rep.wages, WAGES_PER_CREW * s.crew);
  assert.ok(rep.taxArrive > 0, '进港税没进回执');
  assert.ok(Math.abs(rep.taxArrive - cargoValue * 0.05) < 1e-4, `进港税 ${rep.taxArrive} 与到港货值 5% 不符`);
  const buckets: [string, number][] = [
    ['海损', rep.losses.reduce((n, l) => n + l.value, 0)],
    ['关税', rep.taxDepart + rep.taxArrive],
    ['工资口粮', rep.wages + rep.foodCost],
  ];
  buckets.sort((a, b) => b[1] - a[1]);
  assert.ok(attribution(s, rep).includes(buckets[0][0]), `最大开销是${buckets[0][0]}，归因却没说`);
});

test('缺陷 6：冬季绕行封航段要花天数，且不断粮', () => {
  const s = newGame('reg-winter');
  s.port = 'london';
  s.day = dayOf(1469, 12, 10);
  const rep = sailTo(s, 'porto');
  const planned = routeDays('london', 'porto');
  assert.ok(rep.daysSailed >= planned, `实走 ${rep.daysSailed} 天，少于航线天数 ${planned}`);
  assert.ok(rep.lines.some((l) => l.includes('绕行')), '回执没写绕行');
  assert.ok(!rep.lines.some((l) => l.includes('断粮')), '绕行多出的天数没备足口粮');
});

test('缺陷 8：现金不够还清时只还付得起的部分，余债留着', () => {
  const s = newGame('reg-loan');
  assert.equal(takeLoan(s, 80), true);
  s.cash = 10;
  assert.equal(repayLoan(s), 10);
  assert.equal(s.cash, 0);
  assert.ok(s.loan !== null, '只还了 10 镑就注销了 80 镑海贷');
  assert.ok(Math.abs(s.loan.principal * 1.3 - 94) < 1e-4, `剩余应还 ${s.loan.principal * 1.3} 镑，应为 94`);
});

test('缺陷 11b：事件卡选项文案不含英文与首尾空白', () => {
  for (const c of CARDS) {
    for (const o of c.options) {
      assert.ok(!/[A-Za-z]/.test(o.label) && o.label.trim() === o.label, `${c.id} 选项「${o.label}」文案不干净`);
    }
  }
});

// ---------- 汇票：代理港存款、异地调拨、钱柜风险 ----------

test('缺陷 7a：代理处可以存款与提款，没有代理则不能', () => {
  const s = newGame('reg-deposit');
  assert.equal(deposit(s, 10), false, '本港没有代理');
  s.cash = 400;
  assert.equal(hireAgent(s, 'bruges'), true);
  assert.equal(s.cash, 250);
  assert.equal(deposit(s, 100), true);
  assert.equal(s.cash, 150);
  assert.equal(agentBalance(s, 'bruges'), 100);
  assert.equal(draw(s, 40), true);
  assert.equal(s.cash, 190);
  assert.equal(agentBalance(s, 'bruges'), 60);
  assert.equal(deposit(s, 999), false, '不能存超过手头现金');
  assert.equal(draw(s, 999), false, '不能提超过代理账上的钱');
});

test('缺陷 7b：汇票两端都要代理，扣汇水，到期才入账', () => {
  const s = newGame('reg-bill');
  s.cash = 400;
  hireAgent(s, 'bruges');
  hireAgent(s, 'london');
  assert.equal(deposit(s, 100), true);
  const day0 = s.day;
  assert.equal(remit(s, 'bruges', 'london', 100), 98);
  assert.equal(agentBalance(s, 'bruges'), 0);
  assert.equal(agentBalance(s, 'london'), 0, '到期前不能动用');
  assert.equal(s.bills.length, 1);
  assert.equal(s.bills[0].dueDay, day0 + 30, '伦敦线出票后 30 天');
  for (let i = 0; i < 29; i++) endDay(s);
  assert.equal(agentBalance(s, 'london'), 0);
  endDay(s);
  assert.equal(agentBalance(s, 'london'), 98);
  assert.equal(s.bills.length, 0);
});

test('缺陷 7c：汇票只走四城，缺代理或余额不足都不成立', () => {
  const s = newGame('reg-bill-limit');
  s.cash = 1000;
  hireAgent(s, 'bruges');
  hireAgent(s, 'london');
  hireAgent(s, 'rouen');
  hireAgent(s, 'porto');
  assert.equal(deposit(s, 300), true);
  assert.equal(remit(s, 'bruges', 'porto', 100), 0, '波尔图不在首版汇票四城');
  assert.equal(remit(s, 'bruges', 'lisbon', 100), 0, '里斯本没有代理');
  assert.equal(remit(s, 'bruges', 'london', 301), 0, '超过代理账上的余额');
  assert.equal(remit(s, 'bruges', 'london', 100), 98);
});

test('缺陷 7d：买入与还贷可以动用本港代理账上的钱', () => {
  const s = newGame('reg-spend');
  s.cash = 200;
  hireAgent(s, 'bruges');
  assert.equal(deposit(s, 50), true);
  assert.equal(s.cash, 0);
  assert.equal(spendable(s), 50);
  const q = quotesFor(s, 'bruges', 'grain')[2];
  assert.ok(q.qty > 0 && q.total <= 50, '报价应按可动用总额计算');
  const r = buy(s, 'bruges', 'grain', 2);
  assert.ok(r.qty > 0, '代理账上有钱却买不了货');
  assert.equal(s.cash, 0);
  assert.ok(Math.abs(agentBalance(s, 'bruges') - (50 - r.spent)) < 1e-6);

  const t = newGame('reg-repay-agent');
  t.cash = 200;
  hireAgent(t, 'bruges');
  takeLoan(t, 80);
  assert.equal(deposit(t, 100), true);
  assert.equal(t.cash, 30);
  assert.equal(repayLoan(t), 104);
  assert.equal(t.cash, 0);
  assert.equal(agentBalance(t, 'bruges'), 26);
  assert.equal(t.loan, null);
});

test('缺陷 7e：风暴抛货时钱柜落水一成，代理账上的钱不受影响', () => {
  let seed = '';
  for (let i = 0; i < 200 && !seed; i++) {
    const t = newGame('reg-storm-' + i);
    t.cash = 50;
    t.cargo.wool = 10;
    const r = sailTo(t, 'london');
    if (r.losses.length === 1 && r.cashLost > 0) seed = t.seed;
  }
  assert.ok(seed, '两百个种子里没有一次带抛货的风暴');
  const s = newGame(seed);
  s.cash = 500;
  hireAgent(s, 'bruges');
  assert.equal(deposit(s, 300), true);
  assert.equal(s.cash, 50);
  s.cargo.wool = 10;
  const rep = sailTo(s, 'london');
  assert.ok(Math.abs(rep.cashLost - STORM_CASH_LOSS * (50 - 1.2)) < 1e-3, `钱柜损失 ${rep.cashLost}，应为一成`);
  assert.equal(agentBalance(s, 'bruges'), 300, '代理账上的钱不该受风暴影响');
});

test('缺陷 7f：私掠按选项抽钱柜，出示报复状不损', () => {
  const run = (opt: number): GameState => {
    const s = newGame('reg-plunder-' + opt);
    s.cash = 200;
    s.cargo.wool = 10;
    drawCard(s, 'W01');
    answerCard(s, 'W01', opt);
    return s;
  };
  const a = run(0);
  assert.equal(a.cash, 160);
  assert.equal(a.cargo.wool, 8);
  const b = run(2);
  assert.equal(b.cash, 120);
  assert.equal(b.cargo.wool, 6);
  const c = run(1);
  assert.equal(c.cash, 200);
  assert.equal(c.cargo.wool, 10);
});

// ---------- 康孟达：单边与双边两档 ----------

test('缺陷 9a：单边康孟达，坐商出全资，亏损坐商独担', () => {
  const s = newGame('reg-single');
  const w0 = netWorth(s);
  const cap = takePartner(s, 'single');
  assert.equal(cap, Math.min(Math.floor(w0), 200));
  assert.equal(s.cash, 120 + cap);
  assert.equal(s.partner?.home, 'bruges');
  const rep = sailTo(s, 'london');
  assert.ok(s.partner !== null, '在外港不结算');
  assert.equal(rep.partner, undefined);
  const back = sailTo(s, 'bruges');
  assert.equal(s.partner, null, '返航即结算');
  assert.ok(back.partner!.profit < 0, '空跑一趟必然亏损');
  assert.ok(Math.abs(back.partner!.paid - (cap + back.partner!.profit)) < 1e-3, '亏损全由坐商承担');
  assert.ok(Math.abs(netWorth(s) - w0) < 1e-3, '行商自己的本钱不该少');
});

test('缺陷 9b：单边盈利时行商只留四分之一', () => {
  const s = newGame('reg-single-profit');
  const w0 = netWorth(s);
  const cap = takePartner(s, 'single');
  sailTo(s, 'london');
  s.cash += 100;
  const rep = sailTo(s, 'bruges');
  const p = rep.partner!;
  assert.ok(p.profit > 80 && p.profit < 100, `利润 ${p.profit} 应为 100 减去往返成本`);
  assert.ok(Math.abs(p.paid - (cap + 0.75 * p.profit)) < 1e-3);
  assert.ok(Math.abs(netWorth(s) - w0 - 0.25 * p.profit) < 1e-3);
});

test('缺陷 9c：双边康孟达，你出三分之一，利润对半，亏损按出资比例', () => {
  const s = newGame('reg-bilateral');
  s.cash = 300;
  assert.equal(takePartner(s, 'bilateral'), 200);
  assert.equal(s.cash, 500, '你出 100、坐商出 200，合起来 300 在你手上');
  sailTo(s, 'london');
  s.cash += 100;
  const rep = sailTo(s, 'bruges');
  assert.ok(Math.abs(rep.partner!.paid - (200 + 0.5 * rep.partner!.profit)) < 1e-3);

  const t = newGame('reg-bilateral-loss');
  t.cash = 300;
  takePartner(t, 'bilateral');
  sailTo(t, 'london');
  t.cash -= 60;
  const rep2 = sailTo(t, 'bruges');
  const p2 = rep2.partner!;
  assert.ok(p2.profit < -60);
  assert.ok(Math.abs(p2.paid - (200 + (2 / 3) * p2.profit)) < 1e-3, '坐商担三分之二亏损');
  assert.ok(Math.abs(netWorth(t) - 300 - p2.profit / 3) < 1e-3, '行商担三分之一亏损');
});

test('缺陷 9d：额度上限与一契一航', () => {
  const s = newGame('reg-cap');
  s.cash = 500;
  assert.equal(takePartner(s, 'single'), 200, '单边坐商出资上限 200 镑');
  assert.equal(takePartner(s, 'single'), 0, '已有合伙时不能再签');
  const t = newGame('reg-cap2');
  t.cash = 500;
  assert.equal(takePartner(t, 'bilateral'), 200, '双边你出 100、坐商出 200');
  const u = newGame('reg-cap3');
  u.cash = 30;
  assert.equal(takePartner(u, 'bilateral'), 60, '你出 30、坐商出 60');
});

test('缺陷 9e：结算时现金不够先卖货，仍不够记入欠款', () => {
  const s = newGame('reg-settle-sale');
  const w0 = netWorth(s);
  takePartner(s, 'single');
  sailTo(s, 'london');
  assert.equal(buy(s, 'london', 'wax', 0).qty, 12, '把现金压在货上');
  const rep = sailTo(s, 'bruges');
  const p = rep.partner!;
  assert.equal(s.partner, null);
  assert.ok(rep.lines.some((l) => l.includes('结算卖货')), '现金不够应先在本港卖货');
  assert.ok(s.cargo.wax > 0, '只卖补足缺口所需的件数，不该整舱清空');
  assert.equal(p.short, 0);
  assert.equal(s.debt, 0);
  assert.ok(Math.abs(netWorth(s) - w0 - (p.profit > 0 ? 0.25 * p.profit : 0)) < 1e-3, '行商只承担自己那一份');

  const t = newGame('reg-settle-debt');
  t.cash = 300;
  takePartner(t, 'single');
  sailTo(t, 'london');
  hireAgent(t, 'london');
  assert.equal(deposit(t, t.cash), true);
  const rep2 = sailTo(t, 'bruges');
  assert.ok(rep2.partner!.short > 0, '钱在外港代理账上，本港无货可卖，应记欠款');
  assert.ok(Math.abs(t.debt - rep2.partner!.short) < 1e-6);
  assert.ok(agentBalance(t, 'london') > 300, '外港代理账上的钱不动');
});

test('缺陷 9f：签了合伙却不出港，到期在出资港强制结算', () => {
  const s = newGame('reg-due');
  takePartner(s, 'single');
  for (let i = 0; i < 179; i++) endDay(s);
  assert.ok(s.partner !== null, '期限未到不结算');
  endDay(s);
  assert.equal(s.partner, null, '到期在出资港应结算');
});

test('缺陷 9g：逾期未返航，到港即清算，坐商本金不会一直挂着', () => {
  const s = newGame('reg-overdue-port');
  takePartner(s, 'single');
  sailTo(s, 'london');
  for (let i = 0; i < 177; i++) endDay(s);
  assert.ok(s.partner !== null, '期限未到不结算');
  // 10 月底北方线已封航，去南方港：首段绕行外线，到港时已逾期
  const rep = sailTo(s, 'larochelle');
  assert.equal(s.partner, null, '逾期后到港应清算，哪怕不是出资港');
  assert.ok(rep.partner !== undefined);
  assert.ok(rep.lines.some((l) => l.includes('康孟达结算')));

  const t = newGame('reg-overdue-rest');
  takePartner(t, 'single');
  sailTo(t, 'london');
  for (let i = 0; i < 177; i++) endDay(t);
  assert.ok(t.partner !== null);
  endDay(t);
  assert.equal(t.partner, null, '逾期后在港歇一日也应清算');
});
