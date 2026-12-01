// src/kernel/fp.ts
var fr = {
  add: (a, b) => Math.fround(a + b),
  sub: (a, b) => Math.fround(a - b),
  mul: (a, b) => Math.fround(a * b),
  div: (a, b) => Math.fround(a / b)
};
function guarded(fn, ok) {
  return (x) => ok(x) ? Math.fround(fn(x)) : NaN;
}
function wrapped(fn) {
  return (...xs) => Math.fround(fn(...xs));
}
var closed01 = (x) => x >= -1 && x <= 1;
var positive = (x) => x > 0;
var aboveMinusOne = (x) => x > -1;
var atLeastOne = (x) => x >= 1;
var open01 = (x) => x > -1 && x < 1;
var F = {
  sqrt: wrapped(Math.sqrt),
  abs: Math.abs,
  pow: wrapped(Math.pow),
  exp: wrapped(Math.exp),
  sin: wrapped(Math.sin),
  cos: wrapped(Math.cos),
  atan2: wrapped(Math.atan2),
  log10: wrapped(Math.log10),
  log: guarded(Math.log, positive),
  log2: guarded(Math.log2, positive),
  log1p: guarded(Math.log1p, aboveMinusOne),
  asin: guarded(Math.asin, closed01),
  acos: guarded(Math.acos, closed01),
  acosh: guarded(Math.acosh, atLeastOne),
  atanh: guarded(Math.atanh, open01)
};

// src/kernel/rng.ts
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = h << 13 | h >>> 19;
  }
  return () => {
    h = Math.imul(h ^ h >>> 16, 2246822507);
    h = Math.imul(h ^ h >>> 13, 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
function mulberry32(seed) {
  let s2 = seed >>> 0;
  const step = () => {
    s2 = s2 + 1831565813 | 0;
    let t = Math.imul(s2 ^ s2 >>> 15, 1 | s2);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return (t ^ t >>> 14) >>> 0;
  };
  return {
    next: () => step() / 4294967296,
    int: () => step(),
    getState: () => s2,
    setState: (v) => {
      s2 = v >>> 0;
    }
  };
}
function makeChannelRng(seed, channel) {
  return mulberry32(xmur3(seed + "::" + channel)());
}

// src/kernel/clock.ts
var EPOCH_MS = Date.UTC(1469, 2, 22);
var MS_PER_DAY = 864e5;
function dayToDate(day) {
  const d = new Date(EPOCH_MS + day * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}
function northSeaSeasonOpen(month, day) {
  const md = month * 100 + day;
  return md >= 503 && md <= 914;
}

// src/sim/goods.ts
var PORTS = [
  { id: "bruges", name: "\u5E03\u9C81\u65E5" },
  { id: "london", name: "\u4F26\u6566" }
];
var GOODS = [
  // 羊毛：英格兰基准 5 镑级，跨港 1.4 倍，设计参考值；离开伦敦的出口税每袋 6 先令 8 便士，即三分之一镑，已核古关税口径
  { id: "wool", name: "\u7F8A\u6BDB", unit: "\u888B", base: 5, prem: { bruges: 1.4, london: 1 } },
  // 呢绒：布鲁日产，伦敦溢价 1.3，推算
  { id: "cloth", name: "\u5462\u7ED2", unit: "\u5339", base: 24, prem: { bruges: 1, london: 1.3 } },
  // 葡萄酒：经布鲁日转口，伦敦溢价 1.2，推算
  { id: "wine", name: "\u8461\u8404\u9152", unit: "\u6876", base: 8.5, prem: { bruges: 1, london: 1.2 } },
  // 盐：拉罗谢尔盐经布鲁日分销，伦敦溢价 1.2，推算
  { id: "salt", name: "\u76D0", unit: "\u6876", base: 3.2, prem: { bruges: 1, london: 1.2 } }
];
function goodById(id) {
  const g = GOODS.find((x) => x.id === id);
  if (!g) throw new Error("\u672A\u77E5\u8D27\u7269 " + id);
  return g;
}
var DEPTH = {
  wool: { bruges: { cap: 40, regen: 8 }, london: { cap: 3, regen: 1 } },
  cloth: { bruges: { cap: 3, regen: 1 }, london: { cap: 20, regen: 4 } },
  wine: { bruges: { cap: 4, regen: 1 }, london: { cap: 24, regen: 5 } },
  salt: { bruges: { cap: 4, regen: 1 }, london: { cap: 30, regen: 6 } }
};
var TAX = {
  woolDepartLondonPerUnit: 1 / 3,
  importLondon: 0.05,
  importBruges: 0.02,
  wagesPerCrew: 1.5,
  foodPerCrewPerDay: 0.1,
  restExpense: 0.2
};
var CAPACITY = 12;

// src/sim/game.ts
var START_CASH = 120;
function newGame(seed = "1469-trade-1") {
  const market = makeChannelRng(seed, "market");
  const prices = {};
  for (const p of PORTS) {
    prices[p.id] = {};
    for (const g of GOODS) {
      prices[p.id][g.id] = {
        pressure: 0,
        demand: DEPTH[g.id][p.id].cap,
        phase: market.next() * 6.283
      };
    }
  }
  const cargo = {};
  for (const g of GOODS) cargo[g.id] = 0;
  const s2 = {
    // 开局 1469-05-03，即已核的北海西线开航日，玩家上手就能出港；纪元日 3 月 22 日仍是季初锚
    seed,
    day: 42,
    cash: START_CASH,
    port: "bruges",
    crew: 4,
    morale: 80,
    food: 8,
    cargo,
    prices,
    rng: { market: market.getState(), weather: makeChannelRng(seed, "weather").getState() },
    totals: { bought: 0, taxPaid: 0, wages: 0, lossValue: 0 }
  };
  return s2;
}
function chan(s2, name, run) {
  const r = makeChannelRng(s2.seed, name);
  r.setState(s2.rng[name]);
  run(r);
  s2.rng[name] = r.getState();
}
function priceOf(s2, port, goodId) {
  const g = goodById(goodId);
  const p = s2.prices[port][goodId];
  const drift = fr.mul(F.sin(fr.div(fr.add(s2.day, p.phase), 34)), 0.12);
  const factor = fr.add(1, fr.add(drift, p.pressure));
  return fr.mul(g.base, fr.mul(g.prem[port], Math.max(0.5, factor)));
}
function driftOf(s2, port, goodId) {
  const p = s2.prices[port][goodId];
  return fr.mul(F.sin(fr.div(fr.add(s2.day, p.phase), 34)), 0.12);
}
function cargoUsed(s2) {
  return GOODS.reduce((n, g) => n + s2.cargo[g.id], 0);
}
function clampPressure(v) {
  return Math.max(-0.35, Math.min(0.35, v));
}
function quotesFor(s2, port, goodId) {
  const base = priceOf(s2, port, goodId);
  const space = CAPACITY - cargoUsed(s2);
  const affordable = Math.floor(fr.div(s2.cash, base));
  const want = Math.min(12, space, affordable);
  const mk = (qty, disc) => {
    const up = fr.mul(base, fr.mul(Math.max(0.5, fr.add(1, Math.min(0.35, fr.mul(0.02, qty)))), disc));
    return { qty, unitPrice: up, total: fr.mul(up, qty) };
  };
  const half = Math.ceil(want / 2);
  const quarter = Math.ceil(want / 4);
  return [mk(want, 0.85), mk(half, 0.92), mk(quarter, 1)];
}
function buy(s2, port, goodId, choice) {
  const quotes = quotesFor(s2, port, goodId);
  const q = quotes[Math.max(0, Math.min(2, choice))];
  if (!q || q.qty <= 0) return { qty: 0, spent: 0 };
  const total = q.total;
  if (total > s2.cash) return { qty: 0, spent: 0 };
  s2.cash = fr.sub(s2.cash, total);
  s2.cargo[goodId] += q.qty;
  s2.totals.bought = fr.add(s2.totals.bought, total);
  const p = s2.prices[port][goodId];
  p.pressure = clampPressure(p.pressure + 0.05 * q.qty);
  return { qty: q.qty, spent: total };
}
function sell(s2, port, goodId) {
  const qty = s2.cargo[goodId];
  if (qty <= 0) return { qty: 0, accepted: 0, revenue: 0 };
  const base = priceOf(s2, port, goodId);
  const eff = fr.mul(base, Math.max(0.5, fr.add(1, -fr.mul(0.015, qty))));
  const d = s2.prices[port][goodId];
  const accepted = Math.min(qty, Math.floor(d.demand));
  const rejected = qty - accepted;
  let revenue = fr.mul(eff, accepted);
  if (rejected > 0) revenue = fr.add(revenue, fr.mul(fr.mul(eff, 0.7), rejected));
  s2.cash = fr.add(s2.cash, revenue);
  s2.cargo[goodId] = 0;
  d.demand = Math.max(0, d.demand - accepted);
  d.pressure = clampPressure(d.pressure - 0.04 * qty);
  return { qty, accepted, revenue };
}
function regenDemand(s2) {
  for (const p of PORTS) {
    for (const g of GOODS) {
      const st = s2.prices[p.id][g.id];
      st.demand = Math.min(DEPTH[g.id][p.id].cap, st.demand + DEPTH[g.id][p.id].regen);
      st.pressure = clampPressure(st.pressure * 0.65);
      if (Math.abs(st.pressure) < 0.01) st.pressure = 0;
    }
  }
}
function endDay(s2) {
  s2.day += 1;
  regenDemand(s2);
  s2.morale = Math.min(80, s2.morale + 2);
  s2.cash = fr.sub(s2.cash, TAX.restExpense);
}
function sailTo(s2, dest) {
  const from = s2.port;
  if (from === dest) throw new Error("\u76EE\u7684\u5730\u4E0E\u5F53\u524D\u6E2F\u76F8\u540C");
  const d0 = dayToDate(s2.day);
  if (!northSeaSeasonOpen(d0.month, d0.day)) {
    return {
      from,
      to: dest,
      lines: ["\u5C01\u822A\u671F\u3002\u5317\u6D77\u897F\u7EBF\u8981\u5230 5 \u6708 3 \u65E5\u624D\u5F00\u822A\uFF0C\u6E2F\u53E3\u4E0D\u653E\u8FDB\u6D77\u7684\u8239\u3002"],
      daysSailed: 0,
      taxDepart: 0,
      taxArrive: 0,
      wages: 0,
      foodCost: 0,
      losses: []
    };
  }
  const lines = [];
  const losses = [];
  let days = 3;
  let taxDepart = 0;
  let moraleHit = 0;
  if (from === "london" && s2.cargo.wool > 0) {
    taxDepart = fr.mul(TAX.woolDepartLondonPerUnit, s2.cargo.wool);
    lines.push(`\u79BB\u6E2F\uFF1A\u7F8A\u6BDB ${s2.cargo.wool} \u888B\u7F34\u51FA\u53E3\u7A0E ${taxDepart.toFixed(2)} \u9551\u3002\u6309\u884C\u89C4\u7F8A\u6BDB\u672C\u8BE5\u8FD0\u53BB\u52A0\u83B1\u3002`);
    s2.cash = fr.sub(s2.cash, taxDepart);
    s2.totals.taxPaid = fr.add(s2.totals.taxPaid, taxDepart);
  } else {
    lines.push(`\u79BB\u6E2F\uFF1A${from === "bruges" ? "\u5E03\u9C81\u65E5" : "\u4F26\u6566"}\uFF0C\u5929\u6C14\u770B\u5929\u3002`);
  }
  let foodNeed = s2.crew * (days + 1);
  const foodCost = fr.mul(TAX.foodPerCrewPerDay * (days + 1), s2.crew);
  s2.cash = fr.sub(s2.cash, foodCost);
  s2.food += foodNeed;
  let day = 0;
  while (day < days) {
    day += 1;
    s2.day += 1;
    regenDemand(s2);
    s2.food = Math.max(0, s2.food - s2.crew);
    if (s2.food <= 0) {
      s2.morale = Math.max(0, s2.morale - 10);
      moraleHit++;
      lines.push(`\u7B2C ${day} \u5929\uFF1A\u53E3\u7CAE\u89C1\u4E86\u5E95\uFF0C\u6C34\u624B\u5F00\u59CB\u9A82\u8857\u3002`);
    }
    chan(s2, "weather", (r) => {
      const roll = r.next();
      if (roll < 0.06) {
        days += 1;
        s2.morale = Math.max(0, s2.morale - 3);
        lines.push(`\u7B2C ${day} \u5929\uFF1A\u98CE\u505C\u4E86\uFF0C\u7B49\u98CE\u3002`);
      } else if (roll < 0.1) {
        s2.morale = Math.max(0, s2.morale - 8);
        const hit = GOODS.filter((g) => s2.cargo[g.id] > 0);
        if (hit.length > 0) {
          const g = hit[Math.floor(r.next() * hit.length)];
          const qty = Math.max(1, Math.floor(s2.cargo[g.id] * (0.15 + r.next() * 0.15)));
          const value = fr.mul(qty, priceOf(s2, from, g.id));
          s2.cargo[g.id] -= qty;
          s2.totals.lossValue = fr.add(s2.totals.lossValue, value);
          losses.push({ good: g.id, name: g.name, unit: g.unit, qty, value });
          lines.push(`\u7B2C ${day} \u5929\uFF1A\u98CE\u66B4\uFF0C${g.name} \u629B\u4E86 ${qty} ${g.unit}\u3002`);
        } else {
          lines.push(`\u7B2C ${day} \u5929\uFF1A\u98CE\u66B4\uFF0C\u7A7A\u8239\u71AC\u4E86\u8FC7\u53BB\u3002`);
        }
      } else if (roll < 0.14) {
        lines.push(`\u7B2C ${day} \u5929\uFF1A\u987A\u98CE\uFF0C\u7532\u677F\u4E0A\u5531\u6B4C\u3002`);
      } else {
        lines.push(`\u7B2C ${day} \u5929\uFF1A\u5E73\u5E73\u65E0\u4E8B\u3002`);
      }
    });
  }
  const wages = fr.mul(TAX.wagesPerCrew, s2.crew);
  s2.cash = fr.sub(s2.cash, wages);
  s2.totals.wages = fr.add(s2.totals.wages, wages);
  lines.push(`\u62B5\u6E2F\uFF1A${dest === "bruges" ? "\u5E03\u9C81\u65E5" : "\u4F26\u6566"}\u3002\u5DE5\u8D44 ${wages.toFixed(2)} \u9551\u3002`);
  let cargoValue = 0;
  for (const g of GOODS) cargoValue = fr.add(cargoValue, fr.mul(priceOf(s2, dest, g.id), s2.cargo[g.id]));
  const rate = dest === "london" ? TAX.importLondon : TAX.importBruges;
  const taxArrive = fr.mul(cargoValue, rate);
  if (taxArrive > 0) {
    s2.cash = fr.sub(s2.cash, taxArrive);
    s2.totals.taxPaid = fr.add(s2.totals.taxPaid, taxArrive);
    lines.push(`\u8FDB\u6E2F\u7A0E\uFF1A\u8D27\u503C ${cargoValue.toFixed(2)} \u9551\u7684 ${rate === TAX.importLondon ? "5%\uFF0C\u78C5\u7A0E\u53E3\u5F84" : "2%"}\uFF0C\u7F34 ${taxArrive.toFixed(2)} \u9551\u3002`);
  }
  if (moraleHit > 0) lines.push(`\u8FD9\u4E00\u8D9F\u65AD\u7CAE ${moraleHit} \u5929\u3002`);
  s2.port = dest;
  return { from, to: dest, lines, daysSailed: day, taxDepart, taxArrive, wages, foodCost, losses };
}
function attribution(s2, report) {
  const costs = [
    ["\u6D77\u635F", report.losses.reduce((n, l) => n + l.value, 0)],
    ["\u5173\u7A0E", report.taxDepart + report.taxArrive],
    ["\u5DE5\u8D44\u53E3\u7CAE", report.wages + report.foodCost]
  ];
  costs.sort((a, b) => b[1] - a[1]);
  const biggest = costs[0];
  if (biggest[0] === "\u6D77\u635F" && biggest[1] > 0) {
    return `\u8FD9\u8D9F\u6700\u5927\u7684\u7A9F\u7ABF\u662F\u6D77\u635F ${biggest[1].toFixed(2)} \u9551\u3002\u4FE1\u53F7\u5728\u51FA\u6E2F\u524D\u7684\u5929\u8272\uFF0C\u6EE1\u8231\u91CD\u8F7D\u9047\u98CE\u66B4\u629B\u8D27\u6700\u591A\u3002\u4E0B\u6B21\u8F7B\u8F7D\u6216\u7B49\u98CE\u8FC7\u518D\u8D70\u3002`;
  }
  if (biggest[0] === "\u5173\u7A0E" && biggest[1] > 0) {
    return `\u8FD9\u8D9F\u6700\u5927\u7684\u5F00\u9500\u662F\u5173\u7A0E ${biggest[1].toFixed(2)} \u9551\u3002\u7F8A\u6BDB\u51FA\u4F26\u6566\u6BCF\u888B\u4E09\u5206\u4E4B\u4E00\u9551\u662F\u884C\u89C4\uFF0C\u4FE1\u53F7\u5728\u88C5\u8239\u524D\u5C31\u8BE5\u7B97\u8FDB\u6210\u672C\u3002\u4E0B\u6B21\u628A\u7F8A\u6BDB\u7684\u4EF7\u538B\u5230\u7A0E\u540E\u8FD8\u6709\u8D5A\u3002`;
  }
  return `\u8FD9\u8D9F\u5F00\u9500\u5E73\u5E73\uFF0C\u5DE5\u8D44\u53E3\u7CAE ${biggest[1].toFixed(2)} \u9551\u3002\u94B1\u600E\u4E48\u6CA1\u7684\u8981\u770B\u5356\u4EF7\uFF1A\u7559\u610F\u884C\u60C5\u7684\u666F\u6C14\u523B\u5EA6\uFF0C\u6EDE\u9500\u65F6\u538B\u8231\u7B49\u4E00\u5929\u518D\u5356\u3002`;
}

// src/client/trade.ts
var s = newGame();
var lastAttribution = "";
var scene = document.getElementById("scene");
var ctx = scene.getContext("2d");
var img = new Image();
img.src = "assets/scene-bruges-640.png";
function portName(id) {
  return PORTS.find((p) => p.id === id)?.name ?? id;
}
function log(text) {
  const el = document.getElementById("log");
  for (const child of Array.from(el.children)) child.className = "old";
  const line = document.createElement("div");
  line.textContent = text;
  el.appendChild(line);
  while (el.children.length > 3) el.removeChild(el.firstChild);
}
function render() {
  const d = dayToDate(s.day);
  document.getElementById("date").textContent = `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  document.getElementById("port").textContent = portName(s.port);
  document.getElementById("cash").textContent = s.cash.toFixed(2) + " \u9551";
  document.getElementById("hold").textContent = cargoUsed(s) + "/" + CAPACITY;
  document.getElementById("food").textContent = String(s.food);
  document.getElementById("morale").textContent = String(s.morale);
  const open = northSeaSeasonOpen(d.month, d.day);
  const seasonEl = document.getElementById("season");
  seasonEl.textContent = open ? "\u822A\u884C\u5B63" : "\u5C01\u822A";
  seasonEl.className = "num " + (open ? "season-open" : "season-closed");
  document.getElementById("portLabel").textContent = portName(s.port);
  document.getElementById("btn-sail").textContent = "\u51FA\u6E2F\u53BB" + portName(s.port === "bruges" ? "london" : "bruges");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  if (s.port === "london") {
    ctx.fillStyle = "rgba(46,62,88,0.28)";
    ctx.fillRect(0, 0, 640, 360);
  }
  const rows = document.getElementById("market-rows");
  rows.innerHTML = "";
  for (const g of GOODS) {
    const price = priceOf(s, s.port, g.id);
    const drift = driftOf(s, s.port, g.id);
    const demand = s.prices[s.port][g.id].demand;
    const tr = document.createElement("tr");
    const trend = drift > 0.04 ? '<span class="trend-hot">\u70ED\u9500</span>' : drift < -0.04 ? '<span class="trend-cold">\u6EDE\u9500</span>' : "\u5E73\u7A33";
    tr.innerHTML = `<td>${g.name}</td><td class="n">${price.toFixed(2)} \u9551/${g.unit}</td><td>${trend}</td><td class="n">${Math.floor(demand)} ${g.unit}</td><td class="n">${s.cargo[g.id]}</td><td><button class="small" data-buy="${g.id}">\u4E70\u5165</button> <button class="small" data-sell="${g.id}">\u5356\u51FA</button></td>`;
    rows.appendChild(tr);
  }
  document.getElementById("market-cap").textContent = `${portName(s.port)}\u672C\u6E2F\u884C\u60C5 \xB7 \u4E70\u5165\u7ED9\u4E09\u5F20\u62A5\u4EF7\u5355\uFF0C\u5356\u51FA\u6309\u9700\u6C42\u6570\u91CF\u6536\uFF0C\u8D85\u51FA\u7684\u6309\u4E03\u6298`;
}
function openQuotes(goodId) {
  const quotes = quotesFor(s, s.port, goodId);
  const list = document.getElementById("quote-list");
  list.innerHTML = "";
  const g = GOODS.find((x) => x.id === goodId);
  quotes.forEach((q, i) => {
    const row = document.createElement("div");
    row.className = "quote";
    row.innerHTML = `<span>\u6279 ${["\u7532", "\u4E59", "\u4E19"][i]}\uFF1A${q.qty} ${g.unit}</span><span>\u5355\u4EF7 ${q.unitPrice.toFixed(2)} \u9551 \xB7 \u5171 ${q.total.toFixed(2)} \u9551</span><button data-choice="${i}">\u8981\u8FD9\u6279</button>`;
    list.appendChild(row);
  });
  const modal = document.getElementById("quote-modal");
  modal.hidden = false;
  list.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = buy(s, s.port, goodId, Number(btn.dataset.choice));
      modal.hidden = true;
      if (r.qty > 0) log(`\u8FDB\u4E86 ${r.qty} ${g.unit}${g.name}\uFF0C\u82B1 ${r.spent.toFixed(2)} \u9551\u3002`);
      else log("\u8FD9\u6279\u8981\u4E0D\u8D77\uFF0C\u94B1\u4E0D\u591F\u6216\u8231\u4E0D\u591F\u3002");
      render();
    });
  });
}
function showVoyage(report) {
  const body = document.getElementById("voyage-lines");
  body.innerHTML = report.lines.map((l) => `<div class="line">${l}</div>`).join("");
  lastAttribution = report.daysSailed === 0 ? "" : attribution(s, report);
  const attrEl = document.getElementById("voyage-attribution");
  attrEl.textContent = lastAttribution;
  attrEl.hidden = report.daysSailed === 0;
  document.getElementById("voyage-modal").hidden = false;
}
img.onload = render;
render();
document.getElementById("market-rows")?.addEventListener("click", (ev) => {
  const t = ev.target;
  const buyId = t.dataset.buy, sellId = t.dataset.sell;
  if (buyId) {
    openQuotes(buyId);
    return;
  }
  if (sellId) {
    const g = GOODS.find((x) => x.id === sellId);
    const r = sell(s, s.port, sellId);
    if (r.qty > 0) {
      const kept = r.qty - r.accepted;
      log(`\u5356\u51FA ${g.name} ${r.qty} ${g.unit}\uFF0C\u5F97 ${r.revenue.toFixed(2)} \u9551` + (kept > 0 ? `\uFF1B\u8D85\u9700\u7684 ${kept} ${g.unit}\u53EA\u6309\u4E03\u6298\u6536\u3002` : "\u3002"));
    } else log("\u8231\u91CC\u6CA1\u6709\u8FD9\u79CD\u8D27\u3002");
    render();
  }
});
document.getElementById("btn-sail")?.addEventListener("click", () => {
  const dest = s.port === "bruges" ? "london" : "bruges";
  const report = sailTo(s, dest);
  showVoyage(report);
  render();
});
document.getElementById("btn-rest")?.addEventListener("click", () => {
  endDay(s);
  log("\u6B47\u4E00\u65E5\uFF0C\u6E2F\u53E3\u9700\u6C42\u8865\u4E86\u4E9B\u3002");
  render();
});
document.getElementById("btn-ledger")?.addEventListener("click", () => {
  let cargoValue = 0;
  for (const g of GOODS) cargoValue += priceOf(s, s.port, g.id) * s.cargo[g.id];
  document.getElementById("ledger-body").innerHTML = `<div class="line">\u51C0\u8EAB\u5BB6 = \u73B0\u91D1 ${s.cash.toFixed(2)} + \u8231\u8D27\u4F30\u503C ${cargoValue.toFixed(2)} = <b>${(s.cash + cargoValue).toFixed(2)} \u9551</b></div><div class="line">\u7D2F\u8BA1\u8FDB\u8D27 ${s.totals.bought.toFixed(2)} \xB7 \u5173\u7A0E ${s.totals.taxPaid.toFixed(2)} \xB7 \u5DE5\u8D44 ${s.totals.wages.toFixed(2)} \xB7 \u6D77\u635F ${s.totals.lossValue.toFixed(2)}</div>` + (lastAttribution ? `<div class="attribution">${lastAttribution}</div>` : "");
  document.getElementById("ledger-modal").hidden = false;
});
document.getElementById("quote-cancel")?.addEventListener("click", () => {
  document.getElementById("quote-modal").hidden = true;
});
document.getElementById("voyage-ok")?.addEventListener("click", () => {
  document.getElementById("voyage-modal").hidden = true;
});
document.getElementById("ledger-ok")?.addEventListener("click", () => {
  document.getElementById("ledger-modal").hidden = true;
});
document.getElementById("btn-reset")?.addEventListener("click", () => {
  s = newGame(s.seed);
  lastAttribution = "";
  log("\u65B0\u7684\u4E00\u5C40\uFF0C\u540C\u4E00\u9897\u79CD\u5B50\uFF0C\u884C\u60C5\u91CD\u6392\u3002");
  render();
});
window.__trade = {
  state: () => s,
  newGame: (seed) => {
    s = newGame(seed ?? s.seed);
    render();
    return s;
  },
  buy,
  sell,
  sailTo,
  endDay,
  priceOf,
  quotesFor
};
