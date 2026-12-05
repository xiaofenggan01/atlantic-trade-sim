// 游戏客户端 v2：码头视图、海图视图、市场、账房、账本、事件卡、航程回执、存档读档。
// 渲染只读状态，一切改动走 sim 函数；window.__game 是显式接口，供无头测试与 AI 玩家复用。

import { newGame, priceOf, driftOf, quotesFor, buy, sell, sailTo, endDay, cargoUsed, answerCard,
  takeLoan, repayLoan, hireAgent, remit, upgradeShip, buyReprisal, attribution, netWorth,
  formatDate, holdCap, checkLoanSafe, deposit, draw, takePartner, agentBalance, spendable,
  BILL_FEE, PARTNER_SINGLE_MAX, PARTNER_BILATERAL_MAX } from '../sim/game.ts';
import { PORTS, GOODS, routePath, planRoute, portById, routeOpen, isEngland, BILL_PORTS, billDays } from '../sim/world.ts';
import { dayToDate, northSeaSeasonOpen } from '../kernel/clock.ts';
import { putSave, getSave, exportSave, importSave } from '../sim/save.ts';
import { makeGameApi } from './api.ts';
import type { GameState, VoyageReport } from '../sim/game.ts';
import type { PortId } from '../sim/world.ts';

let s: GameState = newGame();
let view: 'port' | 'map' = 'port';
let animating = false;

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const sceneImg = new Image();
sceneImg.src = 'assets/scene-bruges-640.png';

const el = (id: string) => document.getElementById(id) as HTMLElement;

function log(text: string): void {
  const box = el('news');
  for (const child of Array.from(box.children)) child.className = 'old';
  const line = document.createElement('div');
  line.textContent = text;
  box.appendChild(line);
  while (box.children.length > 4) box.removeChild(box.firstChild as ChildNode);
}

// ---------- 渲染 ----------

function drawPort(): void {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sceneImg, 0, 0);
  const tint = PORTS.find((p) => p.id === s.port)?.sceneTint ?? 'rgba(0,0,0,0)';
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 640, 360);
}

function drawMap(shipT?: { x: number; y: number }): void {
  ctx.fillStyle = '#f6e9d0';
  ctx.fillRect(0, 0, 640, 360);
  // 海域网点
  ctx.fillStyle = 'rgba(4,93,150,0.14)';
  for (let y = 12; y < 360; y += 14) for (let x = 12; x < 640; x += 14) ctx.fillRect(x, y, 1, 1);
  // 陆块：欧陆、英格兰、伊比利亚，手绘粗稿
  const blob = (pts: number[][]) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = '#e8d5b0';
    ctx.fill();
    ctx.strokeStyle = '#4b2717';
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  blob([[252, 150], [256, 168], [238, 190], [224, 200], [238, 244], [226, 262], [262, 268], [300, 258], [318, 292], [310, 322], [360, 330], [400, 336], [640, 336], [640, 60], [400, 60], [330, 80], [286, 100], [268, 120]]);
  blob([[140, 90], [200, 78], [248, 110], [252, 150], [225, 172], [180, 168], [148, 138]]);
  // 港口
  for (const p of PORTS) {
    ctx.fillStyle = p.id === s.port ? '#a4441f' : '#4b2717';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
    if (s.agents[p.id]) {
      ctx.strokeStyle = '#1a6b2e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  // 船位
  const ship = shipT ?? PORTS.find((p) => p.id === s.port);
  if (ship) {
    const x = 'x' in ship ? ship.x : 0, y = 'y' in ship ? ship.y : 0;
    ctx.fillStyle = '#170d0a';
    ctx.fillRect((x as number) - 5, (y as number) - 3, 10, 5);
    ctx.fillRect((x as number) - 1, (y as number) - 8, 2, 6);
  }
}

function render(): void {
  const d = dayToDate(s.day);
  el('date').textContent = formatDate(s.day);
  el('port').textContent = portById(s.port).name;
  el('cash').textContent = s.cash.toFixed(2) + ' 镑';
  el('debt').textContent = s.debt.toFixed(2);
  el('hold').textContent = cargoUsed(s) + '/' + holdCap(s);
  el('food').textContent = String(s.food);
  el('morale').textContent = String(s.morale);
  el('war-badge').textContent = s.warActive ? '英汉战争中' : '和平';
  el('war-badge').className = s.warActive ? 'badge-war' : '';
  const open = northSeaSeasonOpen(d.month, d.day);
  el('season-badge').textContent = open ? '北海西线：航行季' : '北海西线：封航';
  el('season-badge').className = 'num ' + (open ? 'badge-season' : 'badge-closed');
  el('portName').textContent = portById(s.port).name;
  el('portFlavor').textContent = PORTS.find((p) => p.id === s.port)?.flavor ?? '';

  if (view === 'port') drawPort(); else drawMap();

  const rows = el('market-rows');
  rows.innerHTML = '';
  for (const g of GOODS) {
    const price = priceOf(s, s.port, g.id);
    const drift = driftOf(s, s.port, g.id);
    const demand = s.prices[s.port][g.id].demand;
    const tr = document.createElement('tr');
    const trend = drift > 0.04 ? '<span class="trend-hot">热销</span>'
      : drift < -0.04 ? '<span class="trend-cold">滞销</span>' : '平稳';
    tr.innerHTML =
      `<td>${g.name}</td><td class="n">${price.toFixed(2)} 镑/${g.unit}</td><td>${trend}</td>` +
      `<td class="n">${Math.floor(demand)} ${g.unit}</td><td class="n">${s.cargo[g.id]}</td>` +
      `<td><button class="small" data-buy="${g.id}">买入</button> <button class="small" data-sell="${g.id}">卖出</button></td>`;
    rows.appendChild(tr);
  }
  el('market-cap').textContent = `${portById(s.port).name}本港行情 · 买入给三张报价单，卖出按需求数量收，超出按七折`;
}

// ---------- 弹窗 ----------

function showModal(html: string, wire?: (card: HTMLElement) => void): void {
  el('modal-card').innerHTML = html;
  (el('modal') as HTMLElement).hidden = false;
  if (wire) wire(el('modal-card'));
}
function closeModal(): void { (el('modal') as HTMLElement).hidden = true; }

function openQuotes(goodId: string): void {
  const g = GOODS.find((x) => x.id === goodId)!;
  const quotes = quotesFor(s, s.port, goodId);
  const list = quotes.map((q, i) =>
    `<div class="quote"><span>批 ${['甲', '乙', '丙'][i]}：${q.qty} ${g.unit}</span>` +
    `<span>单价 ${q.unitPrice.toFixed(2)} 镑 · 共 ${q.total.toFixed(2)} 镑</span>` +
    `<button data-choice="${i}">要这批</button></div>`).join('');
  showModal(`<h2>报价单三选一 · ${g.name}</h2>${list}<div class="foot"><button id="m-cancel">不买了</button></div>`,
    (card) => {
      card.querySelectorAll('[data-choice]').forEach((btn) => btn.addEventListener('click', () => {
        const r = buy(s, s.port, goodId, Number((btn as HTMLElement).dataset.choice));
        closeModal();
        if (r.qty > 0) log(`进了 ${r.qty} ${g.unit}${g.name}，花 ${r.spent.toFixed(2)} 镑。`);
        else log('这批要不起。');
        render();
      }));
      card.querySelector('#m-cancel')?.addEventListener('click', closeModal);
    });
}

function showVoyage(report: VoyageReport): void {
  const attr = report.daysSailed === 0 ? '' : attribution(s, report);
  showModal(`<h2>航程回执</h2>` +
    report.lines.map((l) => `<div class="line">${l}</div>`).join('') +
    (report.cards.length ? `<div class="line">途中有 ${report.cards.length} 件事等着你拿主意。</div>` : '') +
    (attr ? `<div class="attribution">${attr}</div>` : '') +
    `<div class="foot"><button id="m-ok">知道了</button></div>`,
    (card) => card.querySelector('#m-ok')?.addEventListener('click', () => { closeModal(); render(); drainCards(); }));
}

function openSail(): void {
  const rows = PORTS.filter((p) => p.id !== s.port).map((p) => {
    const legs = planRoute(s.day, s.port, p.id);
    const days = legs.reduce((n, l) => n + l.days, 0);
    const detour = legs.some((l) => l.closed);
    const open = routeOpen(dayToDate(s.day), s.port, p.id);
    return `<div class="dest"><span>${p.name} · 约 ${days} 天${open ? (detour ? ' · 绕行外线' : '') : ' · 封航'}</span>` +
      `<button data-dest="${p.id}" ${open ? '' : 'disabled'}>去${p.name}</button></div>`;
  }).join('');
  showModal(`<h2>去哪儿</h2>${rows}<div class="foot"><button id="m-cancel">不走了</button></div>`,
    (card) => {
      card.querySelectorAll('[data-dest]').forEach((btn) => btn.addEventListener('click', () => {
        const dest = (btn as HTMLElement).dataset.dest as PortId;
        closeModal();
        doSail(dest);
      }));
      card.querySelector('#m-cancel')?.addEventListener('click', closeModal);
    });
}

function doSail(dest: PortId): void {
  const report = sailTo(s, dest);
  if (report.daysSailed === 0) { showVoyage(report); render(); return; }
  // 海图动画：船沿航路走一遍再交回执
  const path = routePath(report.from, dest);
  view = 'map';
  animating = true;
  const pts = path.map((id) => PORTS.find((p) => p.id === id)!);
  const t0 = performance.now();
  const DUR = Math.min(2600, 600 + path.length * 500);
  const step = (now: number) => {
    // rAF 给的时间戳可能早于点击时取的 t0，夹到 0 到 1 之间，否则首帧会算出负的段号并抛错，出港按钮从此卡死
    const t = Math.max(0, Math.min(1, (now - t0) / DUR));
    const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
    const ft = t * (pts.length - 1) - seg;
    const x = pts[seg].x + (pts[seg + 1].x - pts[seg].x) * ft;
    const y = pts[seg].y + (pts[seg + 1].y - pts[seg].y) * ft;
    drawMap({ x, y });
    if (t < 1 && animating) requestAnimationFrame(step);
    else { animating = false; putSave('auto', s); showVoyage(report); render(); }
  };
  requestAnimationFrame(step);
  log(`扬帆去${portById(dest).name}。`);
}

function openCards(): void {
  if (s.pendingCards.length === 0) return;
  const card = s.pendingCards[0];
  const def = CARDS_BY_ID[card.id];
  showModal(`<h2>${card.name}</h2><div class="eventtext">${card.text}</div>` +
    card.options.map((o, i) => `<button class="opt" data-opt="${i}">${o.label}</button>`).join(''),
    (elc) => elc.querySelectorAll('[data-opt]').forEach((btn) => btn.addEventListener('click', () => {
      const result = answerCard(s, card.id, Number((btn as HTMLElement).dataset.opt));
      log(result);
      closeModal();
      render();
      openCards();
    })));
  void def;
}

function openOffice(): void {
  const loanCap = 80 + Object.keys(s.agents).length * 40;
  const here = agentBalance(s, s.port);
  const agentRows = PORTS.filter((p) => !s.agents[p.id]).map((p) =>
    `<div class="quote"><span>${p.name}的账房先生</span><button data-agent="${p.id}">150 镑聘下</button></div>`).join('');
  // 本港代理账：存在这里的钱在风暴与私掠里不受损，买货与付款时自动动用
  const localRows = s.agents[s.port]
    ? `<h2>本港代理账 · ${portById(s.port).name}</h2>
      <div class="line">代理账上 ${here.toFixed(2)} 镑，买货与付款时自动动用；存在这里的钱在风暴与私掠里不受损。</div>
      <div class="quote"><span>手头 ${s.cash.toFixed(2)} 镑</span><span>
        <button data-deposit="all" ${s.cash > 0 ? '' : 'disabled'}>全存</button>
        <button data-deposit="half" ${s.cash > 0 ? '' : 'disabled'}>存一半</button>
        <button data-draw="all" ${here > 0 ? '' : 'disabled'}>全提</button>
        <button data-draw="half" ${here > 0 ? '' : 'disabled'}>提一半</button></span></div>`
    : '';
  // 汇票：只走四城，两端都要有代理；从有余额的代理港拨到另一个有代理的汇票城
  const remitRows = BILL_PORTS.filter((p) => s.agents[p] && agentBalance(s, p) > 0).flatMap((from) =>
    BILL_PORTS.filter((to) => to !== from && s.agents[to]).map((to) => {
      const bal = agentBalance(s, from);
      return `<div class="quote"><span>${portById(from).name}汇往${portById(to).name}：${bal.toFixed(2)} 镑到账 ${(bal * (1 - BILL_FEE)).toFixed(2)} 镑，${billDays(from, to)} 天后</span><span>
        <button data-remit="${to}" data-from="${from}" data-part="all">全汇</button>
        <button data-remit="${to}" data-from="${from}" data-part="half">汇一半</button></span></div>`;
    })).join('');
  const billRows = (s.bills ?? []).length
    ? `<div class="line">在途汇票：${s.bills.map((b) => `${portById(b.from).name}到${portById(b.to).name} ${b.amount.toFixed(2)} 镑，${formatDate(b.dueDay)} 到期`).join('；')}。</div>` : '';
  // 康孟达：一契一航，返航到出资港结算
  const singleCap = Math.min(Math.floor(netWorth(s)), PARTNER_SINGLE_MAX);
  const mineCap = Math.min(Math.floor(s.cash), PARTNER_BILATERAL_MAX);
  const partnerRows = s.partner
    ? `<div class="line">与${portById(s.partner.home).name}坐商的${s.partner.kind === 'single' ? '单边' : '双边'}康孟达未结算：坐商出资 ${s.partner.capital.toFixed(2)} 镑，返航${portById(s.partner.home).name}即结算；${formatDate(s.partner.dueDay)} 仍未返航，到港即清算。</div>`
    : `<h2>康孟达 · 本港坐商</h2>
      <div class="quote"><span>单边：坐商出全资，分利润四分之三，亏损坐商独担</span><button data-partner="single" ${singleCap >= 20 ? '' : 'disabled'}>要 ${singleCap} 镑</button></div>
      <div class="quote"><span>双边：你出三分之一、坐商出三分之二，利润对半，亏损按出资比例</span><button data-partner="bilateral" ${mineCap >= 20 ? '' : 'disabled'}>你出 ${mineCap} 镑</button></div>`;
  const shipRow = s.shipLevel < 3 && ['bruges', 'london', 'bristol'].includes(s.port)
    ? `<div class="quote"><span>换大船（舱位 ${holdCap(s)} 至 ${[12, 18, 26][s.shipLevel]}）</span>` +
      `<button id="m-upgrade">${[0, 300, 900][s.shipLevel]} 镑</button></div>` : '';
  const reprisalRow = s.warActive && isEngland(s.port) && !s.reprisal
    ? `<div class="quote"><span>报复状：战争年月可合法扣押对方船货</span><button id="m-reprisal">25 镑</button></div>` : '';
  showModal(`<h2>账房</h2>
    <div class="line">手头现金 ${s.cash.toFixed(2)} 镑 · 本港可动用 ${spendable(s).toFixed(2)} 镑 · 债务 ${s.debt.toFixed(2)} 镑</div>
    ${s.loan ? `<div class="line">海贷 ${s.loan.principal.toFixed(2)} 镑在身，${formatDate(s.loan.dueDay)} 前须还 ${(s.loan.principal * 1.3).toFixed(2)} 镑。</div>
      <div class="quote"><span>还贷</span><button id="m-repay">还 ${Math.min(spendable(s), s.loan.principal * 1.3).toFixed(2)} 镑</button></div>`
      : `<div class="quote"><span>海贷至多 ${loanCap} 镑，90 天后还本 130%，沉船不还。</span>
        <button id="m-loan">借 ${loanCap}</button></div>`}
    ${shipRow}${reprisalRow}
    ${localRows}
    ${remitRows ? `<h2>汇票 · 汇水 ${Math.round(BILL_FEE * 100)}%</h2>${remitRows}` : ''}${billRows}
    ${partnerRows}
    ${agentRows ? `<h2>聘代理 · 150 镑一位</h2>${agentRows}` : ''}
    <div class="foot"><button id="m-cancel">离开</button></div>`,
    (elc) => {
      // 每个动作做完就地刷新账房，数字当场更新，不必重开
      const again = (msg: string): void => { log(msg); render(); openOffice(); };
      const dataset = (btn: Element): DOMStringMap => (btn as HTMLElement).dataset;
      elc.querySelector('#m-cancel')?.addEventListener('click', closeModal);
      elc.querySelector('#m-loan')?.addEventListener('click', () => { again(takeLoan(s, loanCap) ? `借了 ${loanCap} 镑海贷。` : '现在借不了。'); });
      elc.querySelector('#m-repay')?.addEventListener('click', () => { const paid = repayLoan(s); again(paid > 0 ? `还了 ${paid.toFixed(2)} 镑海贷。` : '没有可还的钱。'); });
      elc.querySelector('#m-upgrade')?.addEventListener('click', () => { again(upgradeShip(s) ? '换了大船。' : '换不了。'); });
      elc.querySelector('#m-reprisal')?.addEventListener('click', () => { again(buyReprisal(s) ? '报复状到手。' : '买不了。'); });
      elc.querySelectorAll('[data-agent]').forEach((btn) => btn.addEventListener('click', () => {
        const p = dataset(btn).agent as PortId;
        again(hireAgent(s, p) ? `聘下了${portById(p).name}的账房先生。` : '聘不了。');
      }));
      elc.querySelectorAll('[data-deposit]').forEach((btn) => btn.addEventListener('click', () => {
        const amt = dataset(btn).deposit === 'all' ? s.cash : s.cash / 2;
        again(deposit(s, amt) ? `存了 ${amt.toFixed(2)} 镑进本港代理账。` : '存不了。');
      }));
      elc.querySelectorAll('[data-draw]').forEach((btn) => btn.addEventListener('click', () => {
        const amt = dataset(btn).draw === 'all' ? here : here / 2;
        again(draw(s, amt) ? `从本港代理账提了 ${amt.toFixed(2)} 镑。` : '提不了。');
      }));
      elc.querySelectorAll('[data-remit]').forEach((btn) => btn.addEventListener('click', () => {
        const d = dataset(btn);
        const from = d.from as PortId, to = d.remit as PortId;
        const bal = agentBalance(s, from);
        const amt = d.part === 'all' ? bal : bal / 2;
        const net = remit(s, from, to, amt);
        again(net > 0 ? `汇票开出：${amt.toFixed(2)} 镑从${portById(from).name}拨往${portById(to).name}，到账 ${net.toFixed(2)} 镑。` : '这张汇票开不了。');
      }));
      elc.querySelectorAll('[data-partner]').forEach((btn) => btn.addEventListener('click', () => {
        const kind = dataset(btn).partner as 'single' | 'bilateral';
        const cap = takePartner(s, kind);
        again(cap > 0 ? `与本港坐商签了${kind === 'single' ? '单边' : '双边'}康孟达，坐商出资 ${cap.toFixed(2)} 镑。` : '坐商不肯签。');
      }));
    });
}

function openLedger(): void {
  let cargoValue = 0;
  for (const g of GOODS) cargoValue += priceOf(s, s.port, g.id) * s.cargo[g.id];
  const deposits = PORTS.map((p) => agentBalance(s, p.id));
  const depTotal = deposits.reduce((n, x) => n + x, 0);
  const depText = PORTS.filter((p) => agentBalance(s, p.id) > 0).map((p) => `${p.name} ${agentBalance(s, p.id).toFixed(2)}`).join('、');
  const billTotal = (s.bills ?? []).reduce((n, b) => n + b.amount, 0);
  showModal(`<h2>账本</h2>
    <div class="line">净身家 = 手头现金 ${s.cash.toFixed(2)} + 代理存款 ${depTotal.toFixed(2)} + 在途汇票 ${billTotal.toFixed(2)} + 舱货 ${cargoValue.toFixed(2)} − 债 ${s.debt.toFixed(2)} = <b>${netWorth(s).toFixed(2)} 镑</b></div>
    <div class="line">代理存款：${depText || '尚无'}</div>
    <div class="line">累计：进货 ${s.totals.bought.toFixed(2)} · 卖货 ${s.totals.sales.toFixed(2)} · 关税 ${s.totals.taxPaid.toFixed(2)} · 工资 ${s.totals.wages.toFixed(2)} · 海损与被劫 ${s.totals.lossValue.toFixed(2)} · 海贷利息 ${s.totals.interest.toFixed(2)}</div>
    <div class="line">代理：${Object.keys(s.agents).map((p) => portById(p as PortId).name).join('、') || '尚无'}</div>
    ${s.partner ? `<div class="line">康孟达：与${portById(s.partner.home).name}坐商的${s.partner.kind === 'single' ? '单边' : '双边'}契约未结算，坐商出资 ${s.partner.capital.toFixed(2)} 镑。</div>` : ''}
    <div class="foot"><button id="m-ok">合上</button></div>`,
    (elc) => elc.querySelector('#m-ok')?.addEventListener('click', closeModal));
}

// ---------- 接线 ----------

sceneImg.onload = render;
render();

el('market-rows').addEventListener('click', (ev) => {
  const t = ev.target as HTMLElement;
  if (t.dataset.buy) openQuotes(t.dataset.buy);
  else if (t.dataset.sell) {
    const g = GOODS.find((x) => x.id === t.dataset.sell)!;
    const r = sell(s, s.port, t.dataset.sell);
    if (r.qty > 0) log(`卖出 ${g.name} ${r.qty} ${g.unit}，得 ${r.revenue.toFixed(2)} 镑。`);
    else log('舱里没有这种货。');
    render();
  }
});
el('btn-sail').addEventListener('click', () => { if (!animating) openSail(); });
el('btn-rest').addEventListener('click', () => {
  const settled = endDay(s);
  log(settled
    ? `歇了一日。${portById(s.port).name}坐商的康孟达到期结算：航次${settled.profit >= 0 ? '盈利' : '亏损'} ${Math.abs(settled.profit).toFixed(2)} 镑，付坐商 ${settled.paid.toFixed(2)} 镑。`
    : '歇了一日，各港需求补了些。');
  drainCards();
  render();
});
el('btn-office').addEventListener('click', openOffice);
el('btn-ledger').addEventListener('click', openLedger);
el('btn-save').addEventListener('click', () => { putSave('manual', s); log('存档落袋。'); });
el('btn-load').addEventListener('click', async () => {
  const loaded = await getSave('manual') ?? await getSave('auto');
  if (loaded) { s = loaded; log('读档完毕。'); render(); } else log('没有存档可读。');
});
el('btn-reset').addEventListener('click', () => { s = newGame(); log('新的一局。1469 年 5 月 3 日，布鲁日。'); render(); });
el('btn-view-port').addEventListener('click', () => { view = 'port'; render(); });
el('btn-view-map').addEventListener('click', () => { view = 'map'; render(); });

function drainCards(): void {
  if (s.pendingCards.length > 0) openCards();
}

// 事件卡由日推产生；这里兜底把当天结算漏出的卡接到界面上
const origRender = render;

// 无头测试与 AI 玩家共用的显式接口，签名见 agent-api.md
(window as unknown as Record<string, unknown>).__game = makeGameApi(() => s, (n) => { s = n; }, render);

import { CARDS } from '../sim/events.ts';
const CARDS_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));
void origRender;
void checkLoanSafe;
