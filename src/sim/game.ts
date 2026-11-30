// 贸易模拟核心 v2：十港十五货、航路寻路、战争状态、海贷与代理、事件调度、月结与破产链。
// 与界面分离，供浏览器与无头跑局共用。确定性约束同 v1：浮点走 fr 与 F，随机数走分通道。

import { fr, F } from '../kernel/fp.ts';
import { makeChannelRng } from '../kernel/rng.ts';
import { dayToDate, EPOCH_MS, MS_PER_DAY } from '../kernel/clock.ts';
import {
  PORTS, GOODS, routePath, routeDays, routeOpen, seasonStrict, depthFor,
  importRate, WOOL_DEPART_ENGLAND, isEngland, goodById, portById, PortId,
} from './world.ts';
import { CARDS, cardCtx, evalCond, applyShock } from './events.ts';

export interface PriceState { pressure: number; demand: number; phase: number }

export interface VoyageReport {
  from: PortId; to: PortId;
  lines: string[];
  daysSailed: number;
  taxDepart: number; taxArrive: number; wages: number; foodCost: number;
  losses: { good: string; name: string; unit: string; qty: number; value: number }[];
  cards: { id: string; name: string; text: string; options: { label: string }[] }[];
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
  partnerFund: number; // 康孟达投资方出资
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

export const HOLD_CAP = [12, 18, 26];
export const UPGRADE_COST = [0, 300, 900];
export const AGENT_COST = 150;
export const LOAN_MAX = 80;
export const LOAN_FACTOR = 1.3; // 海贷 30% 利，量级参考，标注推算
export const WAGES_PER_CREW = 1.5;
export const FOOD_PER_DAY = 0.1 * 4; // 口粮采购折算随航结算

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
    debt: 0, loan: null, agents: {}, reprisal: false, partnerFund: 0,
    warActive: true, atWarRoute: false, seasonOpen: true,
    cooldowns: {}, fired: {}, pendingCards: [],
    totals: { bought: 0, taxPaid: 0, wages: 0, lossValue: 0, interest: 0, sales: 0 },
    bankruptStage: 0, gameOver: '',
  };
}

export function holdCap(s: GameState): number { return HOLD_CAP[s.shipLevel - 1]; }
export function cargoUsed(s: GameState): number { return GOODS.reduce((n, g) => n + s.cargo[g.id], 0); }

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

export function driftOf(s: GameState, port: PortId, goodId: string): number {
  const p = s.prices[port][goodId];
  const drift = fr.mul(F.sin(fr.add(fr.div(s.day, 34), p.phase)), 0.12);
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
  const affordable = Math.floor(fr.div(s.cash, base));
  const want = Math.min(holdCap(s) - cargoUsed(s), space, affordable);
  const mk = (qty: number, disc: number) => {
    const up = fr.mul(base, fr.mul(Math.max(0.5, fr.add(1, Math.min(0.35, fr.mul(0.02, qty)))), disc));
    return { qty, unitPrice: up, total: fr.mul(up, qty) };
  };
  return [mk(want, 0.85), mk(Math.ceil(want / 2), 0.92), mk(Math.ceil(want / 4), 1.0)];
}

export function buy(s: GameState, port: PortId, goodId: string, choice: number): { qty: number; spent: number } {
  const q = quotesFor(s, port, goodId)[Math.max(0, Math.min(2, choice))];
  if (!q || q.qty <= 0 || q.total > s.cash) return { qty: 0, spent: 0 };
  s.cash = fr.sub(s.cash, q.total);
  s.cargo[goodId] += q.qty;
  s.totals.bought = fr.add(s.totals.bought, q.total);
  const st = s.prices[port][goodId];
  // 买压上限 0.2：自家抬的价永远盖不过批发折扣加卖压折扣，同港翻转无利可图
  st.pressure = Math.max(-0.35, Math.min(0.2, st.pressure + 0.05 * q.qty));
  return { qty: q.qty, spent: q.total };
}

export function sell(s: GameState, port: PortId, goodId: string): { qty: number; accepted: number; revenue: number } {
  const qty = s.cargo[goodId];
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
  s.cargo[goodId] = 0;
  d.demand = Math.max(0, d.demand - accepted);
  d.pressure = Math.max(-0.35, Math.min(0.35, d.pressure - 0.04 * qty));
  return { qty, accepted, revenue };
}

export function endDay(s: GameState): void {
  s.day += 1;
  syncCalendar(s);
  regenWorld(s);
  s.morale = Math.min(80, s.morale + 2);
  s.cash = fr.sub(s.cash, 0.2);
  checkLoan(s);
  scheduleEvents(s);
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

export function repayLoan(s: GameState): number {
  if (!s.loan) return 0;
  const owed = fr.mul(s.loan.principal, LOAN_FACTOR);
  const pay = Math.min(s.cash, owed);
  if (pay <= 0) return 0;
  s.cash = fr.sub(s.cash, pay);
  s.totals.interest = fr.add(s.totals.interest, fr.sub(pay, s.loan.principal));
  s.loan = null;
  return pay;
}

export function hireAgent(s: GameState, port: PortId): boolean {
  if (s.agents[port] || s.cash < AGENT_COST) return false;
  s.cash = fr.sub(s.cash, AGENT_COST);
  s.agents[port] = true;
  return true;
}

export function remit(s: GameState, from: PortId, to: PortId, amount: number): number {
  if (!s.agents[from] || !s.agents[to]) return 0;
  const fee = fr.mul(amount, 0.02);
  s.cash = fr.sub(s.cash, fee);
  return fr.sub(amount, fee);
}

export function upgradeShip(s: GameState): boolean {
  if (s.shipLevel >= 3) return false;
  const cost = UPGRADE_COST[s.shipLevel];
  if (s.cash < cost) return false;
  if (s.port !== 'bruges' && s.port !== 'london' && s.port !== 'bristol') return false;
  s.cash = fr.sub(s.cash, cost);
  s.shipLevel = (s.shipLevel + 1) as 2 | 3;
  return true;
}

export function buyReprisal(s: GameState): boolean {
  if (!s.warActive || s.reprisal || s.cash < 25) return false;
  if (!isEngland(s.port)) return false;
  s.cash = fr.sub(s.cash, 25);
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
  if (e.cash) s.cash = fr.add(s.cash, e.cash);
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
  s.pendingCards.splice(idx, 1);
  return opt.log;
}

// 出港：沿最短航路批量推进，逐日结算；封航返回零天报告
export function sailTo(s: GameState, dest: PortId): VoyageReport {
  const from = s.port;
  if (from === dest) throw new Error('目的地与当前港相同');
  const d0 = dayToDate(s.day);
  if (!routeOpen(d0, from, dest)) {
    syncCalendar(s);
    return {
      from, to: dest, lines: ['封航期。这条航线要等 5 月 3 日开航。'], daysSailed: 0,
      taxDepart: 0, taxArrive: 0, wages: 0, foodCost: 0, losses: [], cards: [], blocked: true,
    };
  }
  const path = routePath(from, dest);
  const lines: string[] = [];
  const losses: VoyageReport['losses'] = [];
  let sailed = 0;
  let taxDepart = 0;

  if (from !== dest && s.cargo.wool > 0 && isEngland(from)) {
    taxDepart = fr.mul(WOOL_DEPART_ENGLAND, s.cargo.wool);
    lines.push(`离港：羊毛 ${s.cargo.wool} 袋缴出口税 ${taxDepart.toFixed(2)} 镑，行规如此。`);
    s.cash = fr.sub(s.cash, taxDepart);
    s.totals.taxPaid = fr.add(s.totals.taxPaid, taxDepart);
  } else {
    lines.push(`离港：${portById(from).name}。`);
  }

  const totalDays = routeDays(from, dest);
  const winter = d0.month >= 10 || d0.month <= 2;
  const foodNeed = s.crew * (totalDays + 1);
  const foodCost = fr.mul(TAX_FOOD, foodNeed);
  s.cash = fr.sub(s.cash, foodCost);
  s.food += foodNeed;

  s.atWarRoute = s.warActive && (isEngland(from) || isEngland(dest));

  for (let leg = 0; leg + 1 < path.length; leg++) {
    const a = path[leg], b = path[leg + 1];
    const legDays = routeDays(a, b);
    const strictClosed = seasonStrict(a, b) && !routeOpen(dayToDate(s.day), a, b);
    if (strictClosed) { lines.push(`途经 ${portById(a).name} 外海：封航段，绕行外线。`); continue; }
    for (let d = 0; d < legDays; d++) {
      sailed += 1;
      s.day += 1;
      regenWorld(s);
      s.food = Math.max(0, s.food - s.crew);
      if (s.food <= 0) { s.morale = Math.max(0, s.morale - 10); lines.push(`第 ${sailed} 天：断粮，水手在骂街。`); }
      // 海上事件：五成日子 roll 一次，卡片到港后逐一呈报，玩家的选择落在后续日子上
      const roll = chan(s, 'weather', (r) => r.next());
      if (roll < 0.5) scheduleVoyageCards(s);
      const w = chan(s, 'weather', (r) => r.next());
      const stormP = (winter && !seasonStrict(a, b) ? 0.16 : 0.08) + (s.morale < 40 ? 0.04 : 0);
      if (w < stormP) {
        const hit = GOODS.filter((g) => s.cargo[g.id] > 0);
        if (hit.length > 0) {
          const g = hit[Math.floor(w * 100) % hit.length];
          const qty = Math.max(1, Math.floor(s.cargo[g.id] * 0.2));
          const value = fr.mul(qty, priceOf(s, from, g.id));
          s.cargo[g.id] -= qty;
          s.totals.lossValue = fr.add(s.totals.lossValue, value);
          losses.push({ good: g.id, name: g.name, unit: g.unit, qty, value });
          lines.push(`第 ${sailed} 天：风暴，${g.name} 抛了 ${qty} ${g.unit}。`);
        } else lines.push(`第 ${sailed} 天：风暴，空船熬了过去。`);
      } else if (w > 0.9) lines.push(`第 ${sailed} 天：顺风。`);
      else lines.push(`第 ${sailed} 天：无事。`);
    }
  }

  {
    const wages = fr.mul(WAGES_PER_CREW, s.crew);
    s.cash = fr.sub(s.cash, wages);
    s.totals.wages = fr.add(s.totals.wages, wages);
    lines.push(`抵港：${portById(dest).name}。工资 ${wages.toFixed(2)} 镑。`);
    let cargoValue = 0;
    for (const g of GOODS) cargoValue = fr.add(cargoValue, fr.mul(priceOf(s, dest, g.id), s.cargo[g.id]));
    const taxArrive = fr.mul(cargoValue, importRate(dest));
    if (taxArrive > 0) {
      s.cash = fr.sub(s.cash, taxArrive);
      s.totals.taxPaid = fr.add(s.totals.taxPaid, taxArrive);
      lines.push(`进港税 ${taxArrive.toFixed(2)} 镑。`);
    }
    if (s.partnerFund > 0) {
      const gross = s.totals.sales;
      const share = gross > s.partnerFund ? fr.mul(fr.sub(gross, s.partnerFund), 0.75) : 0;
      if (share > 0) { s.cash = fr.sub(s.cash, share); lines.push(`康孟达清算：投资方分走 ${share.toFixed(2)} 镑。`); }
      else lines.push('康孟达清算：这趟亏了，本金归投资方担。');
      s.partnerFund = 0;
    }
    if (s.cash < -40) {
      for (const g of GOODS) if (s.cargo[g.id] > 0) { sell(s, dest, g.id); }
      lines.push('现金见红，货栈强制清舱按半价折了。');
    }
    lines.push(...losses.map((l) => `海损 ${l.name} ${l.qty} ${l.unit}，估值 ${l.value.toFixed(2)} 镑。`));
  }
  s.port = dest;
  syncCalendar(s);
  return {
    from, to: dest, lines, daysSailed: sailed,
    taxDepart, taxArrive: 0, wages: 0, foodCost, losses,
    cards: s.pendingCards.map((c) => ({ id: c.id, name: c.name, text: c.text, options: c.options.map((o) => ({ label: o.label })) })),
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
    ['海损', report.losses.reduce((n, l) => n + l.value, 0)],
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

export function netWorth(s: GameState): number {
  let v = s.cash - s.debt;
  for (const g of GOODS) v += priceOf(s, s.port, g.id) * s.cargo[g.id];
  return v;
}

export function formatDate(day: number): string {
  const d = dayToDate(day);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

export { EPOCH_MS, MS_PER_DAY };
