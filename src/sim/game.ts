// 贸易模拟核心 v2：十港十五货、航路寻路、战争状态、海贷与代理、汇票与康孟达、事件调度、月结与破产链。
// 与界面分离，供浏览器与无头跑局共用。确定性约束同 v1：浮点走 fr 与 F，随机数走分通道。

import { fr, F } from '../kernel/fp.ts';
import { makeChannelRng } from '../kernel/rng.ts';
import { dayToDate, EPOCH_MS, MS_PER_DAY } from '../kernel/clock.ts';
import {
  PORTS, GOODS, routeOpen, seasonStrict, depthFor, importRate, WOOL_DEPART_ENGLAND, isEngland,
  goodById, portById, HOLD_CAP, holdCap, cargoUsed, planRoute, WINTER_DETOUR_DAYS, BILL_PORTS, billDays,
} from './world.ts';
import type { PortId } from './world.ts';
import { CARDS, cardCtx, evalCond, applyShock } from './events.ts';

export interface PriceState { pressure: number; demand: number; phase: number }

// 汇票：在途票据，到期日进收款港代理账；不可转让、不能抵账（hist-institutions 2.2 已核）
export interface Bill { from: PortId; to: PortId; amount: number; dueDay: number }

// 康孟达契约：一契一航，返航到出资港结算（hist-institutions 1.1 已核）
export interface Partner { kind: 'single' | 'bilateral'; home: PortId; capital: number; startWorth: number; dueDay: number }

export interface PartnerSettlement { capital: number; profit: number; paid: number; short: number }

export interface VoyageReport {
  from: PortId; to: PortId;
  lines: string[];
  daysSailed: number;
  taxDepart: number; taxArrive: number; wages: number; foodCost: number;
  cashLost: number;
  losses: { good: string; name: string; unit: string; qty: number; value: number }[];
  cards: { id: string; name: string; text: string; options: { label: string }[] }[];
  partner?: PartnerSettlement;
  blocked: boolean;
}

export interface GameState {
  seed: string;
  day: number; // 开局 1469-05-03，北海西线开航日
  cash: number;
  port: PortId;
  crew: number;
  morale: number;
  food: number;
  shipLevel: 1 | 2 | 3;
  cargo: Record<string, number>;
  prices: Record<string, Record<string, PriceState>>;
  rng: Record<string, number>;
  debt: number;
  loan: { principal: number; dueDay: number } | null;
  agents: Partial<Record<PortId, boolean>>;
  reprisal: boolean;
  agentCash: Partial<Record<PortId, number>>; // 各港代理账上的存款
  bills: Bill[]; // 在途汇票
  partner: Partner | null; // 未结算的康孟达契约
  warActive: boolean;
  atWarRoute: boolean;
  seasonOpen: boolean;
  cooldowns: Record<string, number>;
  fired: Record<string, boolean>;
  pendingCards: { id: string; name: string; text: string; options: { label: string; effect: Record<string, unknown>; log: string }[] }[];
  totals: { bought: number; taxPaid: number; wages: number; lossValue: number; interest: number; sales: number };
  bankruptStage: 0 | 1 | 2;
  gameOver: '' | 'debtfall';
}

export const UPGRADE_COST = [0, 300, 900];
export const AGENT_COST = 150;
export const LOAN_MAX = 80;
export const LOAN_FACTOR = 1.3; // 海贷 30% 利，量级参考，标注推算
export const WAGES_PER_CREW = 1.5;
export const FOOD_PER_DAY = 0.1 * 4; // 口粮采购折算随航结算
export const BILL_FEE = 0.02; // 汇水：已核隐含年化约 12.5%（1399 布鲁日—巴塞罗那 600→625 埃居）折 60 天期票，推算
export const STORM_CASH_LOSS = 0.1; // 风暴抛货时钱柜落水比例，推算；代理账上的存款不受影响
export const PARTNER_SINGLE_MAX = 200; // 单边康孟达坐商出资上限，推算
export const PARTNER_BILATERAL_MAX = 100; // 双边康孟达行商出资上限，坐商出两倍，推算
export const PARTNER_TERM_DAYS = 180; // 一契一航的期限，逾期在出资港强制结算，推算

const START_CASH = 120;

function premOf(goodId: string, port: PortId): number {
  const g = goodById(goodId);
  if (g.producers.includes(port)) return 0.9;
  const ci = g.consumers.indexOf(port);
  if (ci >= 0) return ci === 0 ? 1.3 : 1.18;
  return 1.0;
}

export function newGame(seed = '1469-atlantic-1'): GameState {
  const market = makeChannelRng(seed, 'market');
  const prices: GameState['prices'] = {};
  for (const p of PORTS) {
    prices[p.id] = {};
    for (const g of GOODS) {
      prices[p.id][g.id] = { pressure: 0, demand: depthFor(g.id, p.id).cap, phase: market.next() * 6.283 };
    }
  }
  const cargo: Record<string, number> = {};
  for (const g of GOODS) cargo[g.id] = 0;
  return {
    seed, day: 42, cash: START_CASH, port: 'bruges', crew: 4, morale: 80, food: 10,
    shipLevel: 1, cargo, prices,
    rng: { market: market.getState(), weather: makeChannelRng(seed, 'weather').getState(), events: makeChannelRng(seed, 'events').getState() },
    debt: 0, loan: null, agents: {}, reprisal: false, agentCash: {}, bills: [], partner: null,
    warActive: true, atWarRoute: false, seasonOpen: true,
    cooldowns: {}, fired: {}, pendingCards: [],
    totals: { bought: 0, taxPaid: 0, wages: 0, lossValue: 0, interest: 0, sales: 0 },
    bankruptStage: 0, gameOver: '',
  };
}

// 舱位规则住世界表，这里转出去给界面与自测沿用原导入路径。
export { HOLD_CAP, holdCap, cargoUsed };

// 代理账余额与可动用总额：手头现金加本港代理账上的存款。
// 背景：现金分成船上现金与各港代理存款后，买货、还贷、付款都要先知道此刻能动用多少。
// 设计意图：旧存档没有 agentCash 字段，这里按 0 读，不要求迁移。
// 约束：只有本港代理账上的钱可动用，外港存款要靠汇票或亲自去提。
export function agentBalance(s: GameState, port: PortId): number { return s.agentCash?.[port] ?? 0; }
export function spendable(s: GameState): number { return fr.add(s.cash, agentBalance(s, s.port)); }

// 付款：先动手头现金，不够再从本港代理账上取。
// 背景：存款进了代理账仍是玩家的钱，本港付款不该因为钱在账上而失败。
// 设计意图：只在付款当下划转，不改存钱时的账目；外港代理账不动。
// 约束：两处都扣光后现金可以为负，负到 -40 触发货栈强制清舱。
function pay(s: GameState, amount: number): void {
  s.cash = fr.sub(s.cash, amount);
  const bal = agentBalance(s, s.port);
  if (s.cash < 0 && bal > 0) {
    const take = Math.min(bal, -s.cash);
    s.cash = fr.add(s.cash, take);
    s.agentCash[s.port] = fr.sub(bal, take);
  }
}

// 汇票到期入账：每天推进后调用，到期日当天进收款港代理账。
// 背景：汇票在途期间不能动用、不能转让、不能抵账，到期才变成代理账上的钱。
// 约束：旧存档没有 bills 字段时直接返回。
function settleBills(s: GameState, onDue?: (b: Bill) => void): void {
  if (!s.bills || s.bills.length === 0) return;
  const left: Bill[] = [];
  for (const b of s.bills) {
    if (s.day >= b.dueDay) {
      if (!s.agentCash) s.agentCash = {};
      s.agentCash[b.to] = fr.add(agentBalance(s, b.to), b.amount);
      if (onDue) onDue(b);
    } else left.push(b);
  }
  s.bills = left;
}

function chan<T>(s: GameState, name: string, run: (r: { next(): number; getState(): number }) => T): T {
  const r = makeChannelRng(s.seed, name);
  r.setState(s.rng[name]);
  const out = run(r);
  s.rng[name] = r.getState();
  return out;
}

function warOf(s: GameState): boolean {
  const y = dayToDate(s.day).year;
  return y >= 1469 && y < 1474; // 英汉战争：1469 开打，1474 乌得勒支条约收尾，已核
}

function syncCalendar(s: GameState): void {
  const war = warOf(s);
  if (s.warActive && !war) {
    s.reprisal = false; // 条约后报复状作废
  }
  s.warActive = war;
  const d = dayToDate(s.day);
  s.seasonOpen = routeOpen(d, s.port, s.port === 'bruges' ? 'london' : 'bruges');
  s.atWarRoute = war && isEngland(s.port);
}

export function priceOf(s: GameState, port: PortId, goodId: string): number {
  const g = goodById(goodId);
  const p = s.prices[port][goodId];
  const drift = fr.mul(F.sin(fr.add(fr.div(s.day, 34), p.phase)), 0.12);
  return fr.mul(g.base, fr.mul(premOf(goodId, port), Math.max(0.5, fr.add(1, fr.add(drift, p.pressure)))));
}

// 景气读数：价格相对常态的偏离，等于周期漂移加买卖与事件留下的压力。
// 背景：市场表的景气列用它标热销与滞销，首版漏了返回值，列里恒显示平稳。
// 设计意图：只返回周期项会让读数忽略玩家自己的买卖与事件冲击，刚卖空仍显示热销，故两项相加。
// 约束：与 priceOf 用同一漂移与同一压力字段，改动任一处须同步；阈值 ±0.04 在客户端。
export function driftOf(s: GameState, port: PortId, goodId: string): number {
  const p = s.prices[port][goodId];
  const drift = fr.mul(F.sin(fr.add(fr.div(s.day, 34), p.phase)), 0.12);
  return fr.add(drift, p.pressure);
}

function regenWorld(s: GameState): void {
  for (const p of PORTS) {
    for (const g of GOODS) {
      const st = s.prices[p.id][g.id];
      const dep = depthFor(g.id, p.id);
      st.demand = Math.min(dep.cap, st.demand + dep.regen);
      st.pressure = Math.abs(st.pressure * 0.65) < 0.01 ? 0 : st.pressure * 0.65;
    }
  }
}

// 报价三选一：大批批发行价 85%，小批零售全价；报价即实付
export function quotesFor(s: GameState, port: PortId, goodId: string): { qty: number; unitPrice: number; total: number }[] {
  const base = priceOf(s, port, goodId);
  const space = holdCap(s) - cargoUsed(s);
  const affordable = Math.floor(fr.div(spendable(s), base));
  const want = Math.min(holdCap(s) - cargoUsed(s), space, affordable);
  const mk = (qty: number, disc: number) => {
    const up = fr.mul(base, fr.mul(Math.max(0.5, fr.add(1, Math.min(0.35, fr.mul(0.02, qty)))), disc));
    return { qty, unitPrice: up, total: fr.mul(up, qty) };
  };
  return [mk(want, 0.85), mk(Math.ceil(want / 2), 0.92), mk(Math.ceil(want / 4), 1.0)];
}

export function buy(s: GameState, port: PortId, goodId: string, choice: number): { qty: number; spent: number } {
  const q = quotesFor(s, port, goodId)[Math.max(0, Math.min(2, choice))];
  if (!q || q.qty <= 0 || q.total > spendable(s)) return { qty: 0, spent: 0 };
  pay(s, q.total);
  s.cargo[goodId] += q.qty;
  s.totals.bought = fr.add(s.totals.bought, q.total);
  const st = s.prices[port][goodId];
  // 买压上限 0.2：自家抬的价永远盖不过批发折扣加卖压折扣，同港翻转无利可图
  st.pressure = Math.max(-0.35, Math.min(0.2, st.pressure + 0.05 * q.qty));
  return { qty: q.qty, spent: q.total };
}

// 卖出：默认清空该货；传入 want 只卖其中一部分，康孟达结算按缺口补货时用。
// 约束：数量推价与需求扣减按实卖件数计；返回的 qty 是实际卖出的件数。
export function sell(s: GameState, port: PortId, goodId: string, want?: number): { qty: number; accepted: number; revenue: number } {
  const qty = Math.min(s.cargo[goodId], want ?? s.cargo[goodId]);
  if (qty <= 0) return { qty: 0, accepted: 0, revenue: 0 };
  const base = priceOf(s, port, goodId);
  const eff = fr.mul(base, Math.max(0.5, fr.add(1, -fr.mul(0.015, qty))));
  const d = s.prices[port][goodId];
  const accepted = Math.min(qty, Math.floor(d.demand));
  const rejected = qty - accepted;
  let revenue = fr.mul(eff, accepted);
  if (rejected > 0) revenue = fr.add(revenue, fr.mul(fr.mul(eff, 0.7), rejected));
  s.cash = fr.add(s.cash, revenue);
  s.totals.sales = fr.add(s.totals.sales, revenue);
  s.cargo[goodId] -= qty;
  d.demand = Math.max(0, d.demand - accepted);
  d.pressure = Math.max(-0.35, Math.min(0.35, d.pressure - 0.04 * qty));
  return { qty, accepted, revenue };
}

// 歇一日：港内推进一天；返回值是当日触发的康孟达到期结算，供界面播报。
export function endDay(s: GameState): PartnerSettlement | null {
  s.day += 1;
  settleBills(s);
  syncCalendar(s);
  regenWorld(s);
  s.morale = Math.min(80, s.morale + 2);
  pay(s, 0.2);
  checkLoan(s);
  const settled = s.partner && s.day >= s.partner.dueDay ? settlePartner(s, []) : null;
  scheduleEvents(s);
  return settled;
}

function checkLoan(s: GameState): void {
  if (s.loan && s.day > s.loan.dueDay) {
    const owed = fr.mul(s.loan.principal, LOAN_FACTOR);
    s.debt = fr.add(s.debt, fr.mul(owed, 1.5));
    s.morale = Math.max(0, s.morale - 10);
    s.loan = null;
  }
  // 破产链：负债 150 镑行会催缴，220 镑入债狱
  if (s.debt >= 220 && s.bankruptStage < 2) {
    s.bankruptStage = 2;
    s.gameOver = 'debtfall';
  } else if (s.debt >= 150 && s.bankruptStage < 1) {
    s.bankruptStage = 1;
  }
}

export function checkLoanSafe(s: GameState): void { checkLoan(s); }

export function takeLoan(s: GameState, amount: number): boolean {
  if (s.loan) return false;
  const cap = LOAN_MAX + Object.keys(s.agents).length * 40;
  const amt = Math.min(amount, cap);
  if (amt <= 0) return false;
  s.cash = fr.add(s.cash, amt);
  s.loan = { principal: amt, dueDay: s.day + 90 };
  return true;
}

// 还海贷：付得起多少还多少，没还清的余债留着；本港代理账上的存款也算付得起的钱。
// 背景：首版只要现金够不上全额就把整笔贷款注销，等于白送钱。
// 设计意图：30% 利在借出时已定，部分还款只缩短余债、不重新计息；余债折回本金，沿用同一到期日。
// 约束：余债不足半便士视为结清，避免留下一笔永远还不完的碎账。
export function repayLoan(s: GameState): number {
  if (!s.loan) return 0;
  const owed = fr.mul(s.loan.principal, LOAN_FACTOR);
  const amount = Math.min(spendable(s), owed);
  if (amount <= 0) return 0;
  const principalPart = fr.div(amount, LOAN_FACTOR);
  const rest = fr.sub(owed, amount);
  pay(s, amount);
  s.totals.interest = fr.add(s.totals.interest, fr.sub(amount, principalPart));
  s.loan = rest > 0.005 ? { principal: fr.div(rest, LOAN_FACTOR), dueDay: s.loan.dueDay } : null;
  return amount;
}

export function hireAgent(s: GameState, port: PortId): boolean {
  if (s.agents[port] || spendable(s) < AGENT_COST) return false;
  pay(s, AGENT_COST);
  s.agents[port] = true;
  return true;
}

// 存款与提款：本港代理账与手头现金之间划转，不收费。
// 背景：代理账上的钱在风暴与私掠里不受损，这是把现金留在岸上的理由。
// 约束：只在本港有代理时可用；金额不得超过手头现金或代理账余额。
export function deposit(s: GameState, amount: number): boolean {
  if (!s.agents[s.port] || amount <= 0 || amount > s.cash) return false;
  if (!s.agentCash) s.agentCash = {};
  s.cash = fr.sub(s.cash, amount);
  s.agentCash[s.port] = fr.add(agentBalance(s, s.port), amount);
  return true;
}

export function draw(s: GameState, amount: number): boolean {
  const bal = agentBalance(s, s.port);
  if (!s.agents[s.port] || amount <= 0 || amount > bal) return false;
  s.agentCash[s.port] = fr.sub(bal, amount);
  s.cash = fr.add(s.cash, amount);
  return true;
}

// 开汇票：把 from 港代理账上的钱拨到 to 港代理账，扣汇水，到期日才入账。
// 背景：首版只有扣汇水的空壳；现按调研稿补完，两端都须有代理、只走四城、不可转让、不能抵账。
// 设计意图：汇水与到期天数都落表（BILL_FEE、billDays），四城之外直接拒绝。
// 约束：金额不得超过 from 港代理账余额；船不必在 from 港，代理之间对拨。
export function remit(s: GameState, from: PortId, to: PortId, amount: number): number {
  if (!s.agents[from] || !s.agents[to]) return 0;
  if (from === to || !BILL_PORTS.includes(from) || !BILL_PORTS.includes(to)) return 0;
  if (amount <= 0 || amount > agentBalance(s, from)) return 0;
  const net = fr.sub(amount, fr.mul(amount, BILL_FEE));
  s.agentCash[from] = fr.sub(agentBalance(s, from), amount);
  if (!s.bills) s.bills = [];
  s.bills.push({ from, to, amount: net, dueDay: s.day + billDays(from, to) });
  return net;
}

// 签康孟达契约：本港坐商出资，一契一航，返航到本港结算。
// 背景：PRD 4.4 列为首版内容，首版只留了一段拿累计销售额当基数的清算空壳。
// 设计意图：比例照已核原文，单边坐商全资、分利润四分之三、亏损坐商独担；双边出资三分之二比三分之一、
//   利润对半、亏损同比例。额度上限没有史料，按「坐商只投给有对等本钱的行商」推算。
// 约束：同一时间只有一份契约；startWorth 记签契后的净身家，结算时与当时的净身家相减得航次利润。
export function takePartner(s: GameState, kind: 'single' | 'bilateral'): number {
  if (s.partner) return 0;
  let capital: number;
  if (kind === 'single') {
    capital = Math.min(Math.floor(netWorth(s)), PARTNER_SINGLE_MAX);
    if (capital < 20) return 0;
    s.cash = fr.add(s.cash, capital);
  } else {
    const mine = Math.min(Math.floor(s.cash), PARTNER_BILATERAL_MAX);
    if (mine < 20) return 0;
    capital = mine * 2;
    s.cash = fr.add(s.cash, capital); // 你出的三分之一先进契约，连同坐商的两倍回到你手上
  }
  s.partner = { kind, home: s.port, capital, startWorth: netWorth(s), dueDay: s.day + PARTNER_TERM_DAYS };
  return capital;
}

// 结算康孟达：船在本港或契约已逾期时执行，先还本金再分利。
// 背景：已核原文是「船抵本港即行结账」，不是首版空壳里的到岸即按累计销售额分成。
// 设计意图：航次利润 = 结算时净身家 − 签契时净身家；盈利按已核比例分，亏损按已核比例担。
//   现金不够先在本港卖货（返航卖货还本），只卖补足缺口所需的件数；仍不够的部分记入行会欠款。
// 约束：逾期未返航则到港即清算，堵住「拿坐商的钱一直不回来」的漏洞；只动本港代理账，外港存款与在途汇票不参与结算。
function settlePartner(s: GameState, lines: string[]): PartnerSettlement | null {
  const p = s.partner;
  if (!p || (s.port !== p.home && s.day < p.dueDay)) return null;
  const profitNow = (): number => fr.sub(netWorth(s), p.startWorth);
  const dueOf = (profit: number): number => {
    const share = profit > 0 ? (p.kind === 'single' ? 0.75 : 0.5) : (p.kind === 'single' ? 1 : 2 / 3);
    return Math.max(0, fr.add(p.capital, fr.mul(share, profit)));
  };
  let profit = profitNow();
  let amount = dueOf(profit);
  const byPrice = [...GOODS].sort((a, b) => fr.sub(priceOf(s, s.port, b.id), priceOf(s, s.port, a.id)));
  // 每卖一批就重算应付：卖货会压价、改变净身家，缺口随之变化；没有货可卖时退出，余下记欠款
  for (let guard = 0; spendable(s) < amount && guard < 60; guard++) {
    const g = byPrice.find((x) => s.cargo[x.id] > 0);
    if (!g) break;
    const need = Math.max(1, Math.ceil(fr.div(fr.sub(amount, spendable(s)), priceOf(s, s.port, g.id))));
    const r = sell(s, s.port, g.id, Math.min(s.cargo[g.id], need));
    lines.push(`结算卖货：${g.name} ${r.qty} ${g.unit}，得 ${r.revenue.toFixed(2)} 镑。`);
    profit = profitNow();
    amount = dueOf(profit);
  }
  const paid = Math.min(amount, Math.max(0, spendable(s)));
  pay(s, paid);
  const short = fr.sub(amount, paid);
  if (short > 0) s.debt = fr.add(s.debt, short);
  s.partner = null;
  lines.push(`康孟达结算：航次${profit >= 0 ? '盈利' : '亏损'} ${Math.abs(profit).toFixed(2)} 镑，付坐商 ${paid.toFixed(2)} 镑` +
    (short > 0 ? `，欠 ${short.toFixed(2)} 镑记入行会欠款。` : '。'));
  return { capital: p.capital, profit, paid, short };
}

export function upgradeShip(s: GameState): boolean {
  if (s.shipLevel >= 3) return false;
  const cost = UPGRADE_COST[s.shipLevel];
  if (spendable(s) < cost) return false;
  if (s.port !== 'bruges' && s.port !== 'london' && s.port !== 'bristol') return false;
  pay(s, cost);
  s.shipLevel = (s.shipLevel + 1) as 2 | 3;
  return true;
}

export function buyReprisal(s: GameState): boolean {
  if (!s.warActive || s.reprisal || spendable(s) < 25) return false;
  if (!isEngland(s.port)) return false;
  pay(s, 25);
  s.reprisal = true;
  return true;
}

function scheduleEvents(s: GameState): void {
  for (const id of Object.keys(s.cooldowns)) {
    if (s.cooldowns[id] <= 0) delete s.cooldowns[id];
    else s.cooldowns[id] -= 1;
  }
  const ctx = cardCtx(s);
  let drawn = 0;
  const roll = chan(s, 'events', (r) => r.next());
  if (roll > 0.55) return;
  const pool = [...CARDS].sort((a, b) => b.priority - a.priority);
  for (const card of pool) {
    if (drawn >= 2) break;
    if (s.fired[card.id] && card.once) continue;
    if ((s.cooldowns[card.id] ?? 0) > 0) continue;
    // 要聘本港代理的卡：本港已有代理就不再发
    if (card.options.some((o) => o.effect.agent === 'self') && s.agents[s.port]) continue;
    let ok = false;
    try { ok = evalCond(card.cond, ctx); } catch { ok = false; }
    if (!ok) continue;
    s.pendingCards.push({ id: card.id, name: card.name, text: card.text, options: card.options });
    s.cooldowns[card.id] = card.cooldown;
    if (card.once) s.fired[card.id] = true;
    drawn++;
  }
}

export function answerCard(s: GameState, cardId: string, optionIdx: number): string {
  const card = CARDS.find((c) => c.id === cardId);
  const idx = s.pendingCards.findIndex((c) => c.id === cardId);
  if (!card || idx < 0) return '';
  const opt = card.options[Math.max(0, Math.min(card.options.length - 1, optionIdx))];
  const e = opt.effect;
  // 聘本港代理的效果：只有本港还没代理时才收钱，避免同一港重复付费
  const hireSelf = e.agent === 'self' && !s.agents[s.port];
  if (e.cash && (e.agent !== 'self' || hireSelf)) {
    if (e.cash > 0) s.cash = fr.add(s.cash, e.cash);
    else pay(s, -e.cash);
  }
  // 钱柜损失只算船上现金，代理账上的存款不受影响
  if (e.loseCashPct && s.cash > 0) {
    const lost = fr.mul(s.cash, e.loseCashPct);
    s.cash = fr.sub(s.cash, lost);
    s.totals.lossValue = fr.add(s.totals.lossValue, lost);
  }
  if (e.morale) s.morale = Math.max(0, Math.min(100, s.morale + e.morale));
  if (e.food) s.food += e.food;
  if (e.debt) s.debt = fr.add(s.debt, e.debt);
  if (e.reprisal) s.reprisal = true;
  if (e.loseCargoPct) {
    for (const g of GOODS) {
      if (s.cargo[g.id] > 0) {
        const lost = Math.max(1, Math.floor(s.cargo[g.id] * e.loseCargoPct));
        const value = fr.mul(lost, priceOf(s, s.port, g.id));
        s.cargo[g.id] -= lost;
        s.totals.lossValue = fr.add(s.totals.lossValue, value);
      }
    }
  }
  if (e.shock) applyShock(s, e.shock);
  if (hireSelf) s.agents[s.port] = true;
  s.pendingCards.splice(idx, 1);
  return e.agent === 'self' && !hireSelf ? '本港已有代理，账房先生另谋高就。' : opt.log;
}

// 出港：沿最短航路批量推进，逐日结算；整条航线封航返回零天报告，途中封航的北方段按计划绕行外线。
// 约束：航行天数与口粮都按 planRoute 的计划走，绕行多出的天数也在出港前备足口粮。
export function sailTo(s: GameState, dest: PortId): VoyageReport {
  const from = s.port;
  if (from === dest) throw new Error('目的地与当前港相同');
  const d0 = dayToDate(s.day);
  if (!routeOpen(d0, from, dest)) {
    syncCalendar(s);
    return {
      from, to: dest, lines: ['封航期。这条航线要等 5 月 3 日开航。'], daysSailed: 0,
      taxDepart: 0, taxArrive: 0, wages: 0, foodCost: 0, cashLost: 0, losses: [], cards: [], blocked: true,
    };
  }
  const plan = planRoute(s.day, from, dest);
  const lines: string[] = [];
  const losses: VoyageReport['losses'] = [];
  let sailed = 0;
  let taxDepart = 0;
  let taxArrive = 0;
  let wages = 0;
  let cashLost = 0;
  let settled: PartnerSettlement | null = null;

  if (from !== dest && s.cargo.wool > 0 && isEngland(from)) {
    taxDepart = fr.mul(WOOL_DEPART_ENGLAND, s.cargo.wool);
    lines.push(`离港：羊毛 ${s.cargo.wool} 袋缴出口税 ${taxDepart.toFixed(2)} 镑，行规如此。`);
    pay(s, taxDepart);
    s.totals.taxPaid = fr.add(s.totals.taxPaid, taxDepart);
  } else {
    lines.push(`离港：${portById(from).name}。`);
  }

  const totalDays = plan.reduce((n, l) => n + l.days, 0);
  const winter = d0.month >= 10 || d0.month <= 2;
  const foodNeed = s.crew * (totalDays + 1);
  const foodCost = fr.mul(TAX_FOOD, foodNeed);
  pay(s, foodCost);
  s.food += foodNeed;

  s.atWarRoute = s.warActive && (isEngland(from) || isEngland(dest));

  for (const leg of plan) {
    if (leg.closed) lines.push(`途经 ${portById(leg.a).name} 外海：封航段，绕行外线，多走 ${WINTER_DETOUR_DAYS} 天。`);
    for (let d = 0; d < leg.days; d++) {
      sailed += 1;
      s.day += 1;
      settleBills(s, (b) => lines.push(`第 ${sailed} 天：汇票到期，${portById(b.to).name}代理入账 ${b.amount.toFixed(2)} 镑。`));
      regenWorld(s);
      s.food = Math.max(0, s.food - s.crew);
      if (s.food <= 0) { s.morale = Math.max(0, s.morale - 10); lines.push(`第 ${sailed} 天：断粮，水手在骂街。`); }
      // 海上事件：五成日子 roll 一次，卡片到港后逐一呈报，玩家的选择落在后续日子上
      const roll = chan(s, 'weather', (r) => r.next());
      if (roll < 0.5) scheduleVoyageCards(s);
      const w = chan(s, 'weather', (r) => r.next());
      const stormP = (winter && (!seasonStrict(leg.a, leg.b) || leg.closed) ? 0.16 : 0.08) + (s.morale < 40 ? 0.04 : 0);
      if (w < stormP) {
        const hit = GOODS.filter((g) => s.cargo[g.id] > 0);
        if (hit.length > 0) {
          const g = hit[Math.floor(w * 100) % hit.length];
          const qty = Math.max(1, Math.floor(s.cargo[g.id] * 0.2));
          const value = fr.mul(qty, priceOf(s, from, g.id));
          s.cargo[g.id] -= qty;
          s.totals.lossValue = fr.add(s.totals.lossValue, value);
          losses.push({ good: g.id, name: g.name, unit: g.unit, qty, value });
          // 钱柜随货一起落水：只损船上现金，代理账上的存款不受影响
          const lost = s.cash > 0 ? fr.mul(s.cash, STORM_CASH_LOSS) : 0;
          if (lost > 0) {
            s.cash = fr.sub(s.cash, lost);
            cashLost = fr.add(cashLost, lost);
            s.totals.lossValue = fr.add(s.totals.lossValue, lost);
          }
          lines.push(`第 ${sailed} 天：风暴，${g.name} 抛了 ${qty} ${g.unit}` + (lost > 0 ? `，钱柜里少了 ${lost.toFixed(2)} 镑。` : '。'));
        } else lines.push(`第 ${sailed} 天：风暴，空船熬了过去。`);
      } else if (w > 0.9) lines.push(`第 ${sailed} 天：顺风。`);
      else lines.push(`第 ${sailed} 天：无事。`);
    }
  }

  s.port = dest;
  {
    wages = fr.mul(WAGES_PER_CREW, s.crew);
    pay(s, wages);
    s.totals.wages = fr.add(s.totals.wages, wages);
    lines.push(`抵港：${portById(dest).name}。工资 ${wages.toFixed(2)} 镑。`);
    let cargoValue = 0;
    for (const g of GOODS) cargoValue = fr.add(cargoValue, fr.mul(priceOf(s, dest, g.id), s.cargo[g.id]));
    taxArrive = fr.mul(cargoValue, importRate(dest));
    if (taxArrive > 0) {
      pay(s, taxArrive);
      s.totals.taxPaid = fr.add(s.totals.taxPaid, taxArrive);
      lines.push(`进港税 ${taxArrive.toFixed(2)} 镑。`);
    }
    if (s.cash < -40) {
      for (const g of GOODS) if (s.cargo[g.id] > 0) { sell(s, dest, g.id); }
      lines.push('现金见红，货栈强制清舱按半价折了。');
    }
    settled = settlePartner(s, lines);
    lines.push(...losses.map((l) => `海损 ${l.name} ${l.qty} ${l.unit}，估值 ${l.value.toFixed(2)} 镑。`));
  }
  syncCalendar(s);
  return {
    from, to: dest, lines, daysSailed: sailed,
    taxDepart, taxArrive, wages, foodCost, cashLost, losses,
    cards: s.pendingCards.map((c) => ({ id: c.id, name: c.name, text: c.text, options: c.options.map((o) => ({ label: o.label })) })),
    partner: settled ?? undefined,
    blocked: false,
  };
}

const TAX_FOOD = 0.1;

function scheduleVoyageCards(s: GameState): void {
  scheduleEvents(s);
}

export function attribution(s: GameState, report: VoyageReport): string {
  if (report.daysSailed === 0) return '';
  const costs = [
    ['海损', report.losses.reduce((n, l) => n + l.value, 0) + report.cashLost],
    ['关税', report.taxDepart + report.taxArrive],
    ['工资口粮', report.wages + report.foodCost],
  ] as const;
  costs.sort((a, b) => b[1] - a[1]);
  const biggest = costs[0];
  if (biggest[0] === '海损' && biggest[1] > 0) {
    return `这趟最大的窟窿是海损 ${biggest[1].toFixed(2)} 镑。信号在出港前的天色与装载。下次轻载，或等风过再走。`;
  }
  if (biggest[0] === '关税' && biggest[1] > 0) {
    return `这趟最大的开销是关税 ${biggest[1].toFixed(2)} 镑。羊毛出英格兰每袋三分之一镑是行规，装船前就该算进成本。`;
  }
  return `这趟开销平平。留意行情的景气刻度，滞销时压舱等一天再卖。`;
}

// 净身家：手头现金加各港代理存款加在途汇票，加舱货估值，减债务。
// 背景：康孟达结算以净身家的变化量当航次利润，存款与汇票必须计入，否则钱存进代理账就算亏了。
// 约束：舱货按本港现价估值，未卖出不算已实现；旧存档缺字段时按 0 计。
export function netWorth(s: GameState): number {
  let v = fr.sub(s.cash, s.debt);
  for (const g of GOODS) v = fr.add(v, fr.mul(priceOf(s, s.port, g.id), s.cargo[g.id]));
  for (const p of PORTS) v = fr.add(v, agentBalance(s, p.id));
  for (const b of s.bills ?? []) v = fr.add(v, b.amount);
  return v;
}

export function formatDate(day: number): string {
  const d = dayToDate(day);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

export { EPOCH_MS, MS_PER_DAY };
