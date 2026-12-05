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

// src/sim/world.ts
var PORTS = [
  { id: "bristol", name: "\u5E03\u91CC\u65AF\u6258\u5C14", faction: "\u82F1\u683C\u5170", x: 150, y: 148, sceneTint: "rgba(52,74,96,0.22)", flavor: "\u5462\u7ED2\u4E0E\u9EC4\u6CB9\uFF0C\u7231\u5C14\u5170\u822A\u7EBF\u7684\u8DF3\u677F\u3002" },
  { id: "london", name: "\u4F26\u6566", faction: "\u82F1\u683C\u5170", x: 216, y: 138, sceneTint: "rgba(46,62,88,0.24)", flavor: "\u7F8A\u6BDB\u96C6\u6563\u5730\uFF0C\u6C49\u8428\u94A2\u9662\u5728\u6B64\uFF0C\u5173\u7A0E\u9636\u68AF\u5728\u6B64\u6536\u3002" },
  { id: "calais", name: "\u52A0\u83B1", faction: "\u82F1\u683C\u5170", x: 252, y: 148, sceneTint: "rgba(90,70,50,0.18)", flavor: "\u7F8A\u6BDB\u5FC5\u987B\u8FC7\u8FD9\u9053\u79E4\uFF0C1363 \u5E74\u8D77\u7684\u884C\u89C4\u3002" },
  { id: "bruges", name: "\u5E03\u9C81\u65E5", faction: "\u52C3\u826E\u7B2C", x: 278, y: 162, sceneTint: "rgba(0,0,0,0)", flavor: "\u6C47\u7968\u4E0E\u9999\u6599\u7684\u67A2\u7EBD\uFF0C\u6C49\u8428\u5546\u7AD9\u4E0E\u4F5B\u5170\u5FB7\u65AF\u5462\u7ED2\u540C\u5728\u4E00\u8857\u3002" },
  { id: "rouen", name: "\u9C81\u6602", faction: "\u6CD5\u5170\u897F", x: 232, y: 196, sceneTint: "rgba(120,80,40,0.16)", flavor: "\u585E\u7EB3\u6CB3\u5185\u6E2F\uFF0C\u7CAE\u4E0E\u67D3\u6599\uFF0C\u5019\u6F6E\u8FDB\u6E2F\u3002" },
  { id: "larochelle", name: "\u62C9\u7F57\u8C22\u5C14", faction: "\u6CD5\u5170\u897F", x: 226, y: 254, sceneTint: "rgba(150,120,60,0.16)", flavor: "\u76D0\u4EF7\u57FA\u51C6\u6E2F\uFF0C\u9152\u4E0E\u76D0\u4E00\u8D77\u88C5\u8239\u3002" },
  { id: "bordeaux", name: "\u6CE2\u5C14\u591A", faction: "\u6CD5\u5170\u897F", x: 244, y: 274, sceneTint: "rgba(140,60,30,0.16)", flavor: "1453 \u5E74\u5F52\u4E86\u6CD5\u738B\uFF0C\u9152\u7167\u5356\uFF0C\u8D26\u672C\u6362\u4E86\u4E3B\u987E\u3002" },
  { id: "bilbao", name: "\u6BD5\u5C14\u5DF4\u9102", faction: "\u5361\u65AF\u8482\u5229\u4E9A", x: 302, y: 266, sceneTint: "rgba(70,60,80,0.18)", flavor: "\u6BD4\u65AF\u5F00\u94C1\u4E0E\u5DF4\u65AF\u514B\u6C34\u624B\u3002" },
  { id: "porto", name: "\u6CE2\u5C14\u56FE", faction: "\u8461\u8404\u7259", x: 330, y: 302, sceneTint: "rgba(40,90,80,0.16)", flavor: "\u9152\u4E0E\u679C\u5E72\uFF0C\u51E0\u5185\u4E9A\u6D88\u606F\u7684\u7801\u5934\u4F20\u95FB\u5730\u3002" },
  { id: "lisbon", name: "\u91CC\u65AF\u672C", faction: "\u8461\u8404\u7259", x: 316, y: 320, sceneTint: "rgba(30,80,110,0.2)", flavor: "\u76D0\u3001\u679C\u5E72\u4E0E\u8FDC\u65B9\u6D88\u606F\uFF0C\u63A2\u7D22\u8239\u4ECE\u8FD9\u513F\u51FA\u6D77\u3002" }
];
function portById(id) {
  const p = PORTS.find((x) => x.id === id);
  if (!p) throw new Error("\u672A\u77E5\u6E2F\u53E3 " + id);
  return p;
}
var GOODS = [
  { id: "wool", name: "\u7F8A\u6BDB", unit: "\u888B", base: 5, producers: ["london", "bristol", "calais"], consumers: ["bruges", "calais"], weight: 1, note: "\u57FA\u51C6\u4EF7\u5DF2\u6838 C6\uFF1B\u51FA\u53E3\u7A0E\u4E09\u5206\u4E4B\u4E00\u9551\u5DF2\u6838" },
  { id: "cloth", name: "\u5462\u7ED2", unit: "\u5339", base: 24, producers: ["bruges", "bristol"], consumers: ["london", "rouen", "lisbon", "porto"], weight: 1, note: "\u57FA\u51C6\u4EF7\u5DF2\u6838 C6" },
  { id: "wine", name: "\u8461\u8404\u9152", unit: "\u6876", base: 8.5, producers: ["bordeaux", "larochelle", "porto"], consumers: ["london", "bruges", "bristol"], weight: 1, note: "\u57FA\u51C6\u4EF7\u5DF2\u6838 C6" },
  { id: "salt", name: "\u76D0", unit: "\u6876", base: 3.2, producers: ["larochelle", "lisbon", "porto"], consumers: ["bruges", "london", "bilbao"], weight: 1, note: "\u62C9\u7F57\u8C22\u5C14\u57FA\u51C6\u5DF2\u6838\uFF0C\u5360\u4F4D\u76D0\u4EF7\u6807\u63A8\u7B97" },
  { id: "iron", name: "\u6BD4\u65AF\u5F00\u94C1", unit: "\u6346", base: 6, producers: ["bilbao"], consumers: ["london", "bruges", "rouen"], weight: 2, note: "\u8F6C\u5F15" },
  { id: "grain", name: "\u7CAE\u98DF", unit: "\u888B", base: 2.5, producers: ["rouen"], consumers: ["bilbao", "porto", "lisbon"], weight: 1, note: "\u57FA\u51C6\u4EF7\u4E0E\u5B63\u8282\u7CFB\u6570\u5DF2\u6838" },
  { id: "woad", name: "\u83D8\u84DD", unit: "\u62C5", base: 9, producers: ["rouen"], consumers: ["bruges", "london"], weight: 1, note: "\u63A8\u7B97\u5360\u4F4D" },
  { id: "wax", name: "\u8702\u8721", unit: "\u62C5", base: 12, producers: ["bristol", "london"], consumers: ["bruges", "lisbon"], weight: 1, note: "\u57FA\u51C6\u4EF7\u5DF2\u6838 C6" },
  { id: "linen", name: "\u4E9A\u9EBB\u5E03", unit: "\u5339", base: 7, producers: ["rouen", "larochelle"], consumers: ["london", "bristol"], weight: 1, note: "\u63A8\u7B97\u5360\u4F4D" },
  { id: "leather", name: "\u76AE\u9769", unit: "\u6346", base: 6, producers: ["bristol", "bilbao"], consumers: ["bruges", "london"], weight: 1, note: "\u63A8\u7B97\u5360\u4F4D" },
  { id: "butter", name: "\u9EC4\u6CB9\u5976\u916A", unit: "\u7BB1", base: 4, producers: ["bristol"], consumers: ["london", "rouen"], weight: 1, note: "\u57FA\u51C6\u4EF7\u5DF2\u6838 C6" },
  { id: "timber", name: "\u6728\u6750", unit: "\u65B9", base: 2, producers: ["rouen", "bilbao"], consumers: ["london", "calais", "lisbon"], weight: 2, note: "\u63A8\u7B97\u5360\u4F4D" },
  { id: "stockfish", name: "\u9CD5\u9C7C\u5E72", unit: "\u6346", base: 7, producers: ["calais"], consumers: ["bilbao", "porto", "lisbon"], weight: 1, note: "\u8F6C\u5F15\uFF0C\u7ECF\u6C49\u8428\u624B\u8FDB\u5165" },
  { id: "herring", name: "\u9CB1\u9C7C", unit: "\u6876", base: 3, producers: ["calais"], consumers: ["bordeaux", "larochelle", "bilbao"], weight: 1, note: "\u5B63\u8282\u6027\u5DF2\u6838\uFF0C\u658B\u671F\u4E4B\u8089" },
  { id: "fruit", name: "\u679C\u5E72", unit: "\u7BB1", base: 10, producers: ["porto", "lisbon"], consumers: ["london", "bruges", "bristol"], weight: 1, note: "\u8F6C\u5F15" }
];
function goodById(id) {
  const g = GOODS.find((x) => x.id === id);
  if (!g) throw new Error("\u672A\u77E5\u8D27\u7269 " + id);
  return g;
}
var HOLD_CAP = [12, 18, 26];
function holdCap(s2) {
  return HOLD_CAP[s2.shipLevel - 1];
}
function cargoUsed(s2) {
  return GOODS.reduce((n, g) => n + s2.cargo[g.id], 0);
}
var EDGES = [
  { a: "bruges", b: "london", days: 2 },
  { a: "bruges", b: "calais", days: 1 },
  { a: "bruges", b: "rouen", days: 2 },
  { a: "calais", b: "london", days: 1 },
  { a: "london", b: "bristol", days: 2 },
  { a: "london", b: "rouen", days: 2 },
  { a: "rouen", b: "larochelle", days: 3 },
  { a: "rouen", b: "bordeaux", days: 3 },
  { a: "larochelle", b: "bordeaux", days: 1 },
  { a: "bordeaux", b: "bilbao", days: 2 },
  { a: "bilbao", b: "porto", days: 3 },
  { a: "porto", b: "lisbon", days: 1 },
  { a: "bristol", b: "larochelle", days: 4 },
  { a: "bristol", b: "bilbao", days: 5 },
  { a: "bordeaux", b: "lisbon", days: 6 }
];
var NORTHERN = ["bruges", "london", "calais", "bristol", "rouen"];
function edgeDays(a, b) {
  const e = EDGES.find((x) => x.a === a && x.b === b || x.a === b && x.b === a);
  return e ? e.days : -1;
}
function routePath(from, to) {
  const dist = /* @__PURE__ */ new Map();
  const prev = /* @__PURE__ */ new Map();
  for (const p of PORTS) dist.set(p.id, Infinity);
  dist.set(from, 0);
  prev.set(from, null);
  const open2 = new Set(PORTS.map((p) => p.id));
  while (open2.size) {
    let cur2 = null;
    let cd = Infinity;
    for (const p of open2) {
      const d = dist.get(p);
      if (d < cd) {
        cd = d;
        cur2 = p;
      }
    }
    if (cur2 === null || cur2 === to) break;
    open2.delete(cur2);
    for (const p of PORTS) {
      if (!open2.has(p.id)) continue;
      const d = edgeDays(cur2, p.id);
      if (d < 0) continue;
      const nd = cd + d;
      if (nd < dist.get(p.id)) {
        dist.set(p.id, nd);
        prev.set(p.id, cur2);
      }
    }
  }
  const path = [];
  let cur = to;
  while (cur) {
    path.unshift(cur);
    cur = prev.get(cur) ?? null;
  }
  if (path[0] !== from) throw new Error("\u65E0\u822A\u8DEF " + from + " \u5230 " + to);
  return path;
}
function seasonStrict(a, b) {
  return NORTHERN.includes(a) && NORTHERN.includes(b);
}
function routeOpen(d, a, b) {
  if (!seasonStrict(a, b)) return true;
  const md = d.month * 100 + d.day;
  return md >= 503 && md <= 914;
}
var WINTER_DETOUR_DAYS = 2;
function planRoute(day, from, to) {
  const path = routePath(from, to);
  const legs = [];
  let offset = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1];
    const direct = edgeDays(a, b);
    const closed = seasonStrict(a, b) && !routeOpen(dayToDate(day + offset), a, b);
    const days = direct + (closed ? WINTER_DETOUR_DAYS : 0);
    legs.push({ a, b, days, closed });
    offset += days;
  }
  return legs;
}
var BILL_PORTS = ["london", "bruges", "bordeaux", "lisbon"];
var BILL_TERMS = {
  "bruges|london": 30,
  "lisbon|london": 90,
  "bordeaux|london": 60,
  "bordeaux|bruges": 35,
  "bruges|lisbon": 41,
  "bordeaux|lisbon": 36
};
function billDays(from, to) {
  const key = [from, to].sort().join("|");
  const days = BILL_TERMS[key];
  if (days === void 0) throw new Error("\u8FD9\u6761\u7EBF\u4E0D\u5F00\u6C47\u7968 " + from + " \u5230 " + to);
  return days;
}
function depthFor(goodId, port) {
  const g = goodById(goodId);
  if (g.producers.includes(port)) return { cap: 4, regen: 1 };
  if (g.consumers.includes(port)) {
    const far = g.consumers.indexOf(port) === 0 ? 30 : 20;
    return { cap: far, regen: Math.max(2, Math.round(far / 6)) };
  }
  return { cap: 10, regen: 2 };
}
function importRate(port) {
  switch (port) {
    case "london":
    case "bristol":
    case "calais":
      return 0.05;
    case "bruges":
      return 0.02;
    case "rouen":
    case "bordeaux":
    case "larochelle":
      return 0.03;
    case "bilbao":
      return 0.02;
    case "porto":
    case "lisbon":
      return 0.02;
  }
}
var WOOL_DEPART_ENGLAND = 1 / 3;
var isEngland = (p) => p === "london" || p === "bristol" || p === "calais";

// src/sim/events.ts
function evalCond(expr, ctx2) {
  const tokens = expr.match(/&&|\|\||<=|>=|===|!=|<|>|\(|\)|\d+(?:\.\d+)?|[A-Za-z_][A-Za-z_0-9]*/g);
  if (!tokens) return false;
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const val = () => {
    const t = next();
    if (t === "(") {
      const v2 = or();
      next();
      return v2;
    }
    if (t === "!") return val() ? 0 : 1;
    if (/^\d/.test(t)) return parseFloat(t);
    const v = ctx2[t];
    if (v === void 0) throw new Error("\u672A\u77E5\u5B57\u6BB5 " + t);
    return typeof v === "number" ? v : 0;
  };
  const cmp = () => {
    const a = val();
    const t = peek();
    if (t && ["<", ">", "<=", ">=", "===", "!="].includes(t)) {
      next();
      const b = val();
      if (t === "<") return a < b ? 1 : 0;
      if (t === ">") return a > b ? 1 : 0;
      if (t === "<=") return a <= b ? 1 : 0;
      if (t === ">=") return a >= b ? 1 : 0;
      if (t === "===") return a === b ? 1 : 0;
      return a !== b ? 1 : 0;
    }
    return a;
  };
  const and = () => {
    let v = cmp();
    while (peek() === "&&") {
      next();
      v = v && cmp() ? 1 : 0;
    }
    return v;
  };
  const or = () => {
    let v = and();
    while (peek() === "||") {
      next();
      v = v || and() ? 1 : 0;
    }
    return v;
  };
  const r = or();
  if (i !== tokens.length) throw new Error("\u6761\u4EF6\u89E3\u6790\u672A\u6536\u5C3E " + expr);
  return r === 1;
}
function cardCtx(s2) {
  const d = dayToDate(s2.day);
  const other = PORTS.find((p) => p.id !== s2.port).id;
  return {
    year: d.year,
    month: d.month,
    mday: d.day,
    port: s2.port,
    cash: s2.cash,
    food: s2.food,
    morale: s2.morale,
    crew: s2.crew,
    hold: cargoUsed(s2),
    holdMax: holdCap(s2),
    debt: s2.debt,
    shipLevel: s2.shipLevel,
    agents: Object.keys(s2.agents).length,
    war: s2.warActive ? 1 : 0,
    reprisal: s2.reprisal ? 1 : 0,
    seasonOpen: s2.seasonOpen ? 1 : 0,
    atWarRoute: s2.atWarRoute ? 1 : 0,
    portIsEngland: ["london", "bristol", "calais"].includes(s2.port) ? 1 : 0,
    dummy: other.length
  };
}
var CARDS = [
  // ---------- 海上池 ----------
  {
    id: "S01",
    pool: "SEA",
    name: "\u5F00\u822A\u7B49\u98CE",
    priority: 80,
    cooldown: 30,
    cond: "seasonOpen === 1",
    text: "\u51FA\u4E86\u6CB3\u53E3\u98CE\u5C31\u505C\u4E86\uFF0C\u5E06\u50CF\u5757\u62B9\u5E03\u3002\u8239\u957F\u8BF4\u9006\u98CE\u5929\u786C\u8D70\u67EF\u514B\u8239\u53EA\u80FD\u6F02\u3002",
    options: [
      { label: "\u6EDE\u6E2F\u7B49\u98CE", effect: {}, log: "\u7B49\u4E86\u4E00\u5929\u98CE\uFF0C\u6C34\u624B\u4EEC\u8D4C\u4E86\u4E09\u628A\u9AB0\u5B50\u3002" },
      { label: "\u6447\u6A79\u786C\u8D70", effect: { morale: -6 }, log: "\u6447\u4E86\u534A\u5929\u6A79\uFF0C\u4EBA\u4EBA\u4E00\u80F3\u818A\u9178\uFF0C\u597D\u5728\u8239\u52A8\u4E86\u3002" }
    ]
  },
  {
    id: "S03",
    pool: "SEA",
    name: "\u98CE\u66B4\u538B\u8231",
    priority: 95,
    cooldown: 25,
    cond: "atWarRoute === 0",
    text: "\u4E91\u538B\u5F97\u6BD4\u6845\u6746\u8FD8\u4F4E\uFF0C\u6D6A\u5934\u4ECE\u524D\u6845\u4E0A\u6253\u8FC7\u6765\u3002\u8239\u957F\u543C\u7740\u8981\u629B\u8D27\u3002",
    options: [
      { label: "\u629B\u8D27\u4FDD\u8239", effect: { loseCargoPct: 0.2, morale: -5 }, log: "\u629B\u4E86\u8D27\uFF0C\u8239\u8F7B\u4E86\uFF0C\u4EBA\u548C\u8D26\u90FD\u91CD\u4E86\u3002" },
      { label: "\u786C\u9876", effect: { loseCargoPct: 0.35, morale: -10 }, log: "\u786C\u9876\u8FC7\u53BB\u4E86\uFF0C\u8231\u91CC\u6CE1\u4E86\u534A\u8231\u6C34\u3002" }
    ]
  },
  {
    id: "S04",
    pool: "SEA",
    name: "\u6D45\u6EE9\u6D4B\u6DF1",
    priority: 60,
    cooldown: 20,
    cond: "seasonOpen === 1",
    text: "\u6D4B\u6DF1\u9524\u62A5\u51FA\u6765\u7684\u6570\u4E00\u9524\u6BD4\u4E00\u9524\u6D45\uFF0C\u6C34\u5E95\u662F\u6C99\u3002",
    options: [
      { label: "\u7ED5\u5916\u7EBF", effect: {}, log: "\u591A\u7ED5\u4E86\u534A\u5929\u7684\u5916\u7EBF\uFF0C\u6C99\u5634\u7529\u5728\u4E86\u8EAB\u540E\u3002" },
      { label: "\u6284\u8FD1\u9053", effect: { loseCargoPct: 0.08, morale: -3 }, log: "\u8FD1\u9053\u662F\u6284\u4E86\uFF0C\u9F99\u9AA8\u4E5F\u8E6D\u4E86\u3002" }
    ]
  },
  {
    id: "S06",
    pool: "SEA",
    name: "\u5171\u540C\u6D77\u635F",
    priority: 90,
    cooldown: 40,
    cond: "hold >= 6",
    text: "\u8239\u6F0F\u5F97\u6BD4\u8200\u5F97\u5FEB\u3002\u8239\u957F\u6309\u5965\u5217\u9686\u7684\u8001\u89C4\u77E9\uFF0C\u8BF7\u8D27\u4E3B\u4EEC\u5230\u7532\u677F\u4E0A\u644A\u724C\uFF1A\u629B\u8C01\u7684\u8D27\uFF0C\u5927\u5BB6\u6309\u8D27\u503C\u644A\u8D26\u3002",
    options: [
      { label: "\u6309\u8001\u89C4\u77E9\u644A\u8D26", effect: { loseCargoPct: 0.12 }, log: "\u6309\u8D27\u503C\u644A\u4E86\u8D26\uFF0C\u6CA1\u4EBA\u7EA2\u8138\uFF0C\u8D26\u7C3F\u4E0A\u591A\u4E86\u4E00\u9875\u6D77\u635F\u8BB0\u9500\u3002" },
      { label: "\u72EC\u62C5\u5168\u635F", effect: { loseCargoPct: 0.12, cash: -8 }, log: "\u4F60\u72EC\u62C5\u4E86\u8FD9\u7B14\uFF0C\u8D27\u4E3B\u4EEC\u8BB0\u4F4F\u4E86\u4F60\u3002" }
    ]
  },
  {
    id: "S09",
    pool: "SEA",
    name: "\u8239\u5E95\u6F0F\u6C34",
    priority: 85,
    cooldown: 30,
    cond: "shipLevel === 1",
    text: "\u8239\u86C6\u8FD9\u4E24\u5E74\u6CA1\u6D88\u505C\u8FC7\uFF0C\u8001\u67EF\u514B\u7684\u8239\u5E95\u53C8\u5728\u6E17\u6C34\u3002",
    options: [
      { label: "\u6BCF\u65E5\u4E24\u73ED\u8200\u6C34", effect: { morale: -4 }, log: "\u4E24\u73ED\u4EBA\u8F6E\u7740\u8200\uFF0C\u4E00\u8DEF\u8200\u5230\u4E86\u6E2F\u3002" },
      { label: "\u9760\u5CB8\u8865\u6F0F", effect: { cash: -12 }, log: "\u62D6\u4E0A\u6EE9\u6D82\uFF0C\u637B\u7F1D\u5320\u6572\u4E86\u4E24\u5929\u3002" }
    ]
  },
  {
    id: "S13",
    pool: "SEA",
    name: "\u4F19\u98DF\u544A\u6025",
    priority: 70,
    cooldown: 30,
    cond: "food <= 6",
    text: "\u6876\u91CC\u7684\u997C\u5E72\u5C51\u6BD4\u94B1\u67DC\u91CC\u7684\u4FBF\u58EB\u8FD8\u5C11\uFF0C\u6C34\u624B\u76EF\u7740\u4F60\u3002",
    options: [
      { label: "\u6740\u4E86\u8239\u4E0A\u7684\u6D3B\u755C", effect: { morale: -2, food: 6 }, log: "\u5BB0\u4E86\u90A3\u5934\u7F8A\uFF0C\u5168\u8239\u5403\u4E86\u4E00\u987F\u70ED\u7684\u3002" },
      { label: "\u51CF\u534A\u914D\u7ED9", effect: { morale: -9 }, log: "\u51CF\u4E86\u914D\u7ED9\uFF0C\u6CA1\u4EBA\u8BF4\u8BDD\uFF0C\u4F46\u90FD\u8BB0\u7740\u3002" }
    ]
  },
  {
    id: "S15",
    pool: "SEA",
    name: "\u6C34\u624B\u54D7\u95F9",
    priority: 88,
    cooldown: 45,
    cond: "morale <= 40",
    text: "\u951A\u7F06\u8FB9\u805A\u4E86\u4E00\u5708\u4EBA\uFF0C\u9886\u5934\u7684\u628A\u5200\u62CD\u5728\u6728\u6876\u4E0A\uFF0C\u95EE\u5DE5\u8D44\u4EC0\u4E48\u65F6\u5019\u7ED3\u3002",
    options: [
      { label: "\u5F53\u573A\u7ED3\u6E05\u6B20\u9977", effect: { cash: -10, morale: 12 }, log: "\u7FFB\u51FA\u94B1\u888B\u5F53\u573A\u7ED3\u4E86\u9977\uFF0C\u4EBA\u6563\u4E86\u3002" },
      { label: "\u8BB8\u8BFA\u5230\u6E2F\u518D\u7ED3", effect: { morale: 4 }, log: "\u8BB8\u4E86\u613F\uFF0C\u4EBA\u5FC3\u672A\u5FC5\u7A33\uFF0C\u4F46\u5148\u8D70\u5B8C\u4E86\u8FD9\u6BB5\u3002" }
    ]
  },
  {
    id: "W01",
    pool: "WAR",
    name: "\u6D77\u5CE1\u79C1\u63A0\u8239",
    priority: 96,
    cooldown: 25,
    cond: "war === 1 && atWarRoute === 1",
    text: "\u4E00\u6761\u6302\u4E86\u79C1\u63A0\u8BC1\u7684\u8239\u6A2A\u5728\u8239\u5934\u524D\uFF0C\u5BF9\u65B9\u8239\u957F\u558A\u8BDD\u8BF4\u8FD9\u662F\u82F1\u6C49\u6218\u4E89\u7684\u5E74\u6708\uFF0C\u8D27\u8981\u4E48\u7559\u4E0B\uFF0C\u8981\u4E48\u4EBA\u7559\u4E0B\u3002",
    options: [
      { label: "\u4EA4\u51FA\u4E24\u6210\u8D27\u4E0E\u94B1\u67DC", effect: { loseCargoPct: 0.2, loseCashPct: 0.2 }, log: "\u5272\u4E86\u4E24\u6210\u8D27\u548C\u94B1\u67DC\uFF0C\u8239\u653E\u884C\u4E86\uFF0C\u8D26\u7C3F\u4E0A\u8BB0\u4F5C\u6218\u4E89\u6350\u3002" },
      { label: "\u51FA\u793A\u62A5\u590D\u72B6", effect: { morale: 5 }, log: "\u62A5\u590D\u72B6\u4E00\u4EAE\uFF0C\u5BF9\u65B9\u8BA9\u5F00\u4E86\u6C34\u8DEF\u3002\u884C\u4F1A\u6CA1\u767D\u6536\u90A3\u7B14\u94B1\u3002" },
      { label: "\u786C\u95EF\uFF0C\u8D27\u4E0E\u94B1\u67DC\u5404\u4E22\u56DB\u6210", effect: { loseCargoPct: 0.4, loseCashPct: 0.4, morale: -12 }, log: "\u786C\u95EF\uFF0C\u8D27\u88AB\u622A\u4E86\u5C0F\u534A\uFF0C\u94B1\u67DC\u4E5F\u89C1\u4E86\u5E95\uFF0C\u4E24\u4E2A\u4EBA\u6302\u4E86\u5F69\u3002" }
    ]
  },
  {
    id: "W02",
    pool: "WAR",
    name: "\u6D77\u4E0A\u9047\u5230\u843D\u5355\u7684\u6C49\u8428\u5546\u8239",
    priority: 92,
    cooldown: 35,
    cond: "war === 1 && reprisal === 1",
    text: "\u77AD\u671B\u624B\u62A5\uFF1A\u4E00\u6761\u843D\u5355\u7684\u6C49\u8428\u5546\u8239\uFF0C\u5403\u6C34\u6DF1\uFF0C\u5E06\u9762\u65E7\u3002\u4F60\u624B\u91CC\u6709\u62A5\u590D\u72B6\uFF0C\u6309\u89C4\u77E9\u53EF\u4EE5\u62FF\u5B83\u3002",
    options: [
      { label: "\u62FF\u4E0B\u5B83", effect: { cash: 45 }, log: "\u6309\u62A5\u590D\u72B6\u89C4\u77E9\u62FF\u4E0B\u4E86\u8239\u8D27\uFF0C\u5165\u4E86\u8D26\u3002\u8FD9\u94B1\u6765\u8DEF\u662F\u884C\u4F1A\u76D6\u7AE0\u7684\u3002" },
      { label: "\u653E\u884C", effect: { morale: 3 }, log: "\u653E\u884C\u4E86\u3002\u8239\u5C3E\u6709\u4EBA\u671D\u4F60\u6325\u4E86\u6325\u5E3D\u5B50\u3002" }
    ]
  },
  {
    id: "S18",
    pool: "SEA",
    name: "\u6D77\u8C5A\u5F15\u8DEF",
    priority: 40,
    cooldown: 60,
    cond: "morale >= 60",
    text: "\u4E00\u7FA4\u6D77\u8C5A\u8D34\u7740\u8239\u5934\u6E38\u4E86\u5F88\u4E45\uFF0C\u8001\u6C34\u624B\u8BF4\u8FD9\u662F\u597D\u5146\u5934\u3002",
    options: [
      { label: "\u5206\u9152\u5E86\u8D3A", effect: { cash: -3, morale: 8 }, log: "\u5F00\u4E86\u4E00\u6876\u9152\uFF0C\u5168\u8239\u90FD\u4FE1\u8FD9\u8D9F\u7A33\u4E86\u3002" },
      { label: "\u8BB0\u8FDB\u822A\u6D77\u5FD7", effect: {}, log: "\u822A\u6D77\u5FD7\u91CC\u6DFB\u4E86\u4E00\u7B14\uFF0C\u5B69\u5B50\u4EEC\u4F1A\u7231\u542C\u7684\u3002" }
    ]
  },
  // ---------- 港口池 ----------
  {
    id: "P10",
    pool: "PORT",
    name: "\u5BA2\u6808\u91CC\u7684\u5927\u5355",
    priority: 82,
    cooldown: 40,
    cond: "cash >= 40",
    text: "\u5BA2\u6808\u638C\u67DC\u9012\u6765\u4E00\u5355\u516C\u8BC1\u8FC7\u7684\u5927\u751F\u610F\uFF1A\u8D27\u4E3B\u9884\u4ED8\u5B9A\u91D1\uFF0C\u53EA\u662F\u884C\u4F1A\u8981\u62BD\u4E00\u9053\u516C\u8BC1\u94B1\u3002",
    options: [
      { label: "\u63A5\u516C\u8BC1\u5927\u5355", effect: { cash: 25 }, log: "\u4ED8\u4E86\u516C\u8BC1\u94B1\uFF0C\u63A5\u4E86\u5355\uFF0C\u5951\u636E\u6536\u8FDB\u8D26\u7C3F\u5939\u3002" },
      { label: "\u4E0D\u63A5", effect: {}, log: "\u63A8\u4E86\u3002\u638C\u67DC\u8038\u8038\u80A9\uFF0C\u8F6C\u5934\u95EE\u522B\u4EBA\u3002" }
    ]
  },
  {
    id: "P12",
    pool: "PORT",
    name: "\u4E0A\u8239\u524D\u7684\u91C7\u4E70\u5355",
    priority: 66,
    cooldown: 25,
    cond: "food <= 10",
    text: "\u7BA1\u4F19\u98DF\u7684\u628A\u5355\u5B50\u9012\u4E0A\u6765\uFF1A\u997C\u5E72\u3001\u54B8\u8089\u3001\u6D0B\u8471\uFF0C\u8FD8\u6709\u4E00\u7B3C\u6D3B\u9E21\u3002",
    options: [
      { label: "\u8DB3\u91CF\u91C7\u4E70", effect: { cash: -14, food: 12, morale: 5 }, log: "\u5355\u5B50\u7167\u5355\u5168\u6536\uFF0C\u8FDE\u6D3B\u9E21\u90FD\u63D0\u4E0A\u4E86\u8239\u3002" },
      { label: "\u53EA\u4E70\u4E00\u534A", effect: { cash: -7, food: 6 }, log: "\u7701\u4E86\u4E00\u534A\uFF0C\u6C34\u624B\u770B\u4E86\u4E00\u773C\u5355\u5B50\u6CA1\u8BF4\u8BDD\u3002" }
    ]
  },
  {
    id: "P13",
    pool: "PORT",
    name: "\u51FA\u6E2F\u68C0\u4FEE\u5355",
    priority: 84,
    cooldown: 30,
    cond: "shipLevel === 1",
    text: "\u637B\u7F1D\u5320\u7ED5\u7740\u8239\u5E95\u8D70\u4E86\u4E00\u5708\uFF0C\u6572\u4E86\u4E09\u5904\uFF0C\u8BF4\u8FD9\u51E0\u5904\u7684\u82D4\u85D3\u548C\u86C0\u773C\u4E0D\u8865\uFF0C\u6D77\u4E0A\u89C1\u3002",
    options: [
      { label: "\u5168\u4FEE", effect: { cash: -18 }, log: "\u5168\u4FEE\u4E86\uFF0C\u637B\u7F1D\u5320\u62CD\u7740\u8239\u5E2E\u8BF4\u8FD9\u8239\u80FD\u518D\u8DD1\u5341\u5E74\u3002" },
      { label: "\u8865\u6F0F", effect: { cash: -8, morale: -2 }, log: "\u8865\u4E86\u6700\u8981\u7D27\u7684\u4E24\u5904\uFF0C\u637B\u7F1D\u5320\u6447\u4E86\u6447\u5934\u3002" }
    ]
  },
  {
    id: "P14",
    pool: "PORT",
    name: "\u8001\u4E08\u4EBA\u7684\u53E3\u888B",
    priority: 98,
    cooldown: 0,
    once: true,
    cond: "cash <= 12",
    text: "\u8001\u4E08\u4EBA\u628A\u4E00\u4E2A\u65E7\u76AE\u888B\u653E\u5728\u684C\u4E0A\uFF0C\u8BF4\u8FD9\u662F\u966A\u5AC1\u91CC\u6700\u540E\u4E00\u70B9\u4F53\u5DF1\uFF0C\u62FF\u53BB\u7FFB\u672C\uFF0C\u522B\u8BA9\u4EBA\u77E5\u9053\u3002",
    options: [
      { label: "\u6536\u4E0B", effect: { cash: 60 }, log: "\u6536\u4E86\u3002\u8FD9\u7B14\u94B1\u8BB0\u5728\u79C1\u8D26\uFF0C\u4E0D\u5165\u8D26\u7C3F\u3002" },
      { label: "\u4E0D\u6536", effect: { morale: 10 }, log: "\u63A8\u56DE\u53BB\u4E86\u3002\u8001\u4EBA\u62CD\u4E86\u62CD\u4F60\u7684\u80A9\u3002" }
    ]
  },
  {
    id: "P20",
    pool: "PORT",
    name: "\u884C\u4F1A\u62BD\u68C0",
    priority: 78,
    cooldown: 45,
    cond: "hold >= 4",
    text: "\u884C\u4F1A\u7684\u79E4\u540F\u5E26\u7740\u4E24\u4E2A\u4F19\u8BA1\u4E0A\u4E86\u7801\u5934\uFF0C\u8BF4\u8981\u62BD\u9A8C\u65B0\u5230\u7684\u8D27\u3002",
    options: [
      { label: "\u7167\u7AE0\u62BD\u9A8C", effect: { cash: -5 }, log: "\u62BD\u4E86\u4E09\u4EF6\uFF0C\u4ED8\u4E86\u9A8C\u8BAB\u94B1\uFF0C\u8D27\u4E0A\u8D34\u4E86\u884C\u4F1A\u5C01\u6761\u3002" },
      { label: "\u8BF7\u9152\u901A\u878D", effect: { cash: -8, morale: 2 }, log: "\u9152\u8FC7\u4E09\u5DE1\uFF0C\u79E4\u540F\u76D6\u4E86\u7AE0\uFF0C\u4EC0\u4E48\u4E5F\u6CA1\u62BD\u3002" }
    ]
  },
  {
    id: "P21",
    pool: "PORT",
    name: "\u96C6\u5E02\u65E5",
    priority: 55,
    cooldown: 20,
    cond: "seasonOpen === 1",
    text: "\u6B63\u9022\u96C6\u5E02\uFF0C\u7801\u5934\u8857\u4E0A\u4EBA\u6324\u4EBA\uFF0C\u8D27\u6808\u95E8\u53E3\u7684\u79E4\u6392\u5230\u4E86\u8857\u89D2\u3002",
    options: [
      { label: "\u8D81\u4EBA\u591A\u51FA\u8D27", effect: { shock: { port: "self", good: "all", amt: 0.08 } }, log: "\u8D81\u52BF\u51FA\u4E86\u4E9B\u8D27\uFF0C\u4EF7\u94B1\u6BD4\u5E73\u65E5\u597D\u770B\u3002" },
      { label: "\u907F\u5F00\u4EBA\u6F6E", effect: {}, log: "\u907F\u5F00\u4E86\u4EBA\u6F6E\uFF0C\u4E5F\u907F\u5F00\u4E86\u597D\u4EF7\u3002" }
    ]
  },
  {
    id: "P22",
    pool: "PORT",
    name: "\u6559\u5802\u7684\u65BD\u820D\u5355",
    priority: 50,
    cooldown: 60,
    cond: "cash >= 60",
    text: "\u5802\u533A\u6267\u4E8B\u9001\u6765\u65BD\u820D\u5355\uFF1A\u672C\u6E2F\u906D\u4E86\u706B\uFF0C\u6559\u4F1A\u4E3A\u65E0\u544A\u4EBA\u5BB6\u52DF\u94B1\uFF0C\u540D\u5F55\u4F1A\u523B\u5728\u5802\u524D\u77F3\u4E0A\u3002",
    options: [
      { label: "\u6350\u5341\u9551", effect: { cash: -10, morale: 8 }, log: "\u6350\u4E86\u3002\u6267\u4E8B\u8BF4\u77F3\u5320\u4F1A\u8865\u4E00\u884C\u4F60\u7684\u540D\u5B57\u3002" },
      { label: "\u5A49\u62D2", effect: {}, log: "\u5408\u638C\u9001\u8D70\u4E86\u6267\u4E8B\u3002" }
    ]
  },
  {
    id: "P23",
    pool: "PORT",
    name: "\u4EE3\u7406\u4EBA\u7684\u9080\u7EA6",
    priority: 72,
    cooldown: 0,
    cond: "cash >= 150 && agents < 3",
    text: "\u4E00\u4F4D\u8D26\u623F\u5148\u751F\u6C42\u89C1\uFF0C\u81EA\u79F0\u719F\u8C19\u672C\u6E2F\u884C\u60C5\u4E0E\u94B1\u5E84\u95E8\u8DEF\uFF0C\u613F\u505A\u4F60\u7684\u5E38\u4F4F\u4EE3\u7406\uFF0C\u53EA\u6C42\u4E00\u4EFD\u5B89\u5BB6\u94B1\u3002",
    options: [
      { label: "\u8058\u4E0B\u4EE3\u7406", effect: { cash: -150, agent: "self" }, log: "\u8058\u4E0B\u4E86\u3002\u4ED6\u9012\u6765\u672C\u6E2F\u7684\u884C\u60C5\u6284\u672C\uFF0C\u94B1\u5E84\u7684\u95E8\u4E5F\u5F00\u4E86\u3002" },
      { label: "\u5A49\u62D2", effect: {}, log: "\u5A49\u62D2\u4E86\u3002\u8D26\u623F\u5148\u751F\u97A0\u4E86\u4E00\u8EAC\uFF0C\u53BB\u4E86\u522B\u7684\u5546\u884C\u3002" }
    ]
  },
  // ---------- 行情池 ----------
  {
    id: "M01",
    pool: "MKT",
    name: "1469\u3000\u51E0\u5185\u4E9A\u7279\u8BB8",
    priority: 60,
    cooldown: 0,
    once: true,
    cond: "year === 1469 && month >= 6",
    text: "\u7801\u5934\u4F20\u95FB\uFF1A\u8461\u8404\u7259\u738B\u5BA4\u628A\u51E0\u5185\u4E9A\u6D77\u5CB8\u7684\u8D38\u6613\u7279\u8BB8\u5305\u7ED9\u4E86\u91CC\u65AF\u672C\u7684\u5546\u4EBA\u56E2\uFF0C\u679C\u5E72\u4E0E\u91D1\u7802\u7684\u4EF7\u8981\u52A8\u4E86\u3002",
    options: [
      { label: "\u8BB0\u4E0B\u8FD9\u6761\u6D88\u606F", effect: { shock: { port: "lisbon", good: "fruit", amt: 0.15 } }, log: "\u8BB0\u4E0B\u4E86\u3002\u91CC\u65AF\u672C\u7684\u679C\u5E72\u4EF7\u5148\u52A8\u4E86\u3002" }
    ]
  },
  {
    id: "M02",
    pool: "MKT",
    name: "1470\u3000\u738B\u6743\u4E2D\u65AD",
    priority: 88,
    cooldown: 0,
    once: true,
    cond: "year === 1470 && month >= 9",
    text: "\u4F26\u6566\u6765\u7684\u4FE1\u8BF4\u56FD\u738B\u6362\u4E86\u4EBA\uFF0C\u6D77\u5CE1\u4E0A\u79C1\u63A0\u8239\u89C1\u8239\u5C31\u95EE\u65D7\u53F7\u3002\u5462\u7ED2\u6CA1\u4EBA\u6562\u63A5\uFF0C\u7F8A\u6BDB\u538B\u5728\u4ED3\u91CC\u3002",
    options: [
      { label: "\u8BFB\u4FE1", effect: { shock: { port: "london", good: "cloth", amt: -0.18 } }, log: "\u6D77\u5CE1\u4E71\u4E86\u534A\u5E74\uFF0C\u4F26\u6566\u7684\u5462\u7ED2\u4EF7\u584C\u4E86\u4E00\u622A\u3002" }
    ]
  },
  {
    id: "M03",
    pool: "MKT",
    name: "1472\u3000\u505C\u6218\u7684\u4F20\u95FB",
    priority: 70,
    cooldown: 0,
    once: true,
    cond: "year === 1472 && month >= 6 && war === 1",
    text: "\u9152\u9986\u91CC\u6709\u4EBA\u8D4C\u5492\u8BF4\u6C49\u8428\u7684\u4F7F\u56E2\u5DF2\u5728\u8DEF\u4E0A\uFF0C\u4ED7\u6253\u4E0D\u5B8C\u4E86\u3002\u5546\u4EBA\u4EEC\u5F00\u59CB\u63D0\u524D\u56E4\u7F8A\u6BDB\u3002",
    options: [
      { label: "\u56E4\u4E00\u6279\u7F8A\u6BDB", effect: { shock: { port: "london", good: "wool", amt: 0.12 } }, log: "\u7F8A\u6BDB\u4EF7\u88AB\u56E4\u4E0A\u53BB\u4E86\u4E00\u622A\uFF0C\u4F60\u642D\u4E86\u534A\u7A0B\u3002" },
      { label: "\u4E0D\u4FE1\u4F20\u95FB", effect: {}, log: "\u4E0D\u4FE1\u4F20\u95FB\u7684\u4EBA\u540E\u6765\u591A\u82B1\u4E86\u94B1\u3002" }
    ]
  },
  {
    id: "M04",
    pool: "MKT",
    name: "1474\u3000\u4E4C\u5F97\u52D2\u652F\u6761\u7EA6",
    priority: 99,
    cooldown: 0,
    once: true,
    cond: "year === 1474 && month >= 6",
    text: "\u6761\u7EA6\u7B7E\u4E86\u3002\u6C49\u8428\u7684\u7279\u6743\u8FDE\u672C\u5E26\u5229\u5168\u56DE\u6765\u4E86\uFF0C\u4F26\u6566\u94A2\u9662\u7684\u4EA7\u6743\u767D\u7EB8\u9ED1\u5B57\u3002\u6D77\u5CE1\u4E0A\u7684\u79C1\u63A0\u8239\u4E00\u591C\u4E4B\u95F4\u6210\u4E86\u5546\u8239\u3002",
    options: [
      { label: "\u5E86\u795D\u548C\u5E73", effect: { morale: 10, shock: { port: "london", good: "cloth", amt: 0.1 } }, log: "\u949F\u58F0\u54CD\u4E86\u4E00\u591C\u3002\u7269\u4EF7\u677E\u4E86\u53E3\u6C14\uFF0C\u8D26\u7C3F\u7FFB\u5F00\u4E86\u65B0\u9875\u3002" }
    ]
  },
  {
    id: "M05",
    pool: "MKT",
    name: "1474\u3000\u5361\u65AF\u8482\u5229\u4E9A\u7684\u738B\u4F4D",
    priority: 80,
    cooldown: 0,
    once: true,
    cond: "year === 1474 && month >= 12",
    text: "\u6BD5\u5C14\u5DF4\u9102\u7684\u6E2F\u52A1\u5B98\u6362\u4E86\u4EBA\uFF0C\u65B0\u738B\u540E\u7684\u5370\u4FE1\u8FD8\u6CA1\u5230\uFF0C\u94C1\u7684\u7A0E\u5355\u5148\u4E71\u4E86\u3002\u5546\u4EBA\u90FD\u5728\u89C2\u671B\u3002",
    options: [
      { label: "\u89C2\u671B", effect: { shock: { port: "bilbao", good: "iron", amt: -0.12 } }, log: "\u89C2\u671B\u662F\u5BF9\u7684\uFF0C\u94C1\u4EF7\u5148\u8DCC\u540E\u7A33\u3002" },
      { label: "\u8D81\u4E71\u6536\u94C1", effect: { shock: { port: "bilbao", good: "iron", amt: 0.18 } }, log: "\u4F60\u6536\u4E86\u4E00\u6279\u94C1\uFF0C\u8D4C\u65B0\u738B\u540E\u6574\u7406\u7A0E\u5236\u8981\u534A\u5E74\u3002" }
    ]
  },
  {
    id: "M06",
    pool: "MKT",
    name: "1477\u3000\u52C3\u826E\u7B2C\u89E3\u4F53",
    priority: 99,
    cooldown: 0,
    once: true,
    cond: "year === 1477 && month >= 1",
    text: "\u5357\u9521\u7684\u6D88\u606F\u4F20\u5230\u5E03\u9C81\u65E5\uFF1A\u5927\u80C6\u67E5\u7406\u6218\u6B7B\u4E86\uFF0C\u516C\u56FD\u8981\u6563\u67B6\u3002\u5462\u7ED2\u884C\u4F1A\u7684\u8001\u4EBA\u5750\u5728\u95E8\u69DB\u4E0A\u6CA1\u8BF4\u8BDD\u3002",
    options: [
      { label: "\u8BFB\u62A5", effect: { shock: { port: "bruges", good: "cloth", amt: 0.3 } }, log: "\u5462\u7ED2\u4EF7\u4E00\u591C\u51B2\u5929\uFF0C\u4E4B\u540E\u662F\u6F2B\u957F\u7684\u8427\u6761\u3002\u65F6\u4EE3\u7FFB\u9875\u4E86\u3002" }
    ]
  }
];
function applyShock(s2, shock) {
  const targets = shock.port === "self" ? [s2.port] : [shock.port];
  for (const p of targets) {
    for (const g of PORTS.length ? Object.keys(s2.prices[p]) : []) {
      if (shock.good !== "all" && g !== shock.good) continue;
      const st = s2.prices[p][g];
      st.pressure = Math.max(-0.6, Math.min(0.6, st.pressure + shock.amt));
    }
  }
  void goodById;
}

// src/sim/game.ts
var UPGRADE_COST = [0, 300, 900];
var AGENT_COST = 150;
var LOAN_MAX = 80;
var LOAN_FACTOR = 1.3;
var WAGES_PER_CREW = 1.5;
var FOOD_PER_DAY = 0.1 * 4;
var BILL_FEE = 0.02;
var STORM_CASH_LOSS = 0.1;
var PARTNER_SINGLE_MAX = 200;
var PARTNER_BILATERAL_MAX = 100;
var PARTNER_TERM_DAYS = 180;
var START_CASH = 120;
function premOf(goodId, port) {
  const g = goodById(goodId);
  if (g.producers.includes(port)) return 0.9;
  const ci = g.consumers.indexOf(port);
  if (ci >= 0) return ci === 0 ? 1.3 : 1.18;
  return 1;
}
function newGame(seed = "1469-atlantic-1") {
  const market = makeChannelRng(seed, "market");
  const prices = {};
  for (const p of PORTS) {
    prices[p.id] = {};
    for (const g of GOODS) {
      prices[p.id][g.id] = { pressure: 0, demand: depthFor(g.id, p.id).cap, phase: market.next() * 6.283 };
    }
  }
  const cargo = {};
  for (const g of GOODS) cargo[g.id] = 0;
  return {
    seed,
    day: 42,
    cash: START_CASH,
    port: "bruges",
    crew: 4,
    morale: 80,
    food: 10,
    shipLevel: 1,
    cargo,
    prices,
    rng: { market: market.getState(), weather: makeChannelRng(seed, "weather").getState(), events: makeChannelRng(seed, "events").getState() },
    debt: 0,
    loan: null,
    agents: {},
    reprisal: false,
    agentCash: {},
    bills: [],
    partner: null,
    warActive: true,
    atWarRoute: false,
    seasonOpen: true,
    cooldowns: {},
    fired: {},
    pendingCards: [],
    totals: { bought: 0, taxPaid: 0, wages: 0, lossValue: 0, interest: 0, sales: 0 },
    bankruptStage: 0,
    gameOver: ""
  };
}
function agentBalance(s2, port) {
  return s2.agentCash?.[port] ?? 0;
}
function spendable(s2) {
  return fr.add(s2.cash, agentBalance(s2, s2.port));
}
function pay(s2, amount) {
  s2.cash = fr.sub(s2.cash, amount);
  const bal = agentBalance(s2, s2.port);
  if (s2.cash < 0 && bal > 0) {
    const take = Math.min(bal, -s2.cash);
    s2.cash = fr.add(s2.cash, take);
    s2.agentCash[s2.port] = fr.sub(bal, take);
  }
}
function settleBills(s2, onDue) {
  if (!s2.bills || s2.bills.length === 0) return;
  const left = [];
  for (const b of s2.bills) {
    if (s2.day >= b.dueDay) {
      if (!s2.agentCash) s2.agentCash = {};
      s2.agentCash[b.to] = fr.add(agentBalance(s2, b.to), b.amount);
      if (onDue) onDue(b);
    } else left.push(b);
  }
  s2.bills = left;
}
function chan(s2, name, run) {
  const r = makeChannelRng(s2.seed, name);
  r.setState(s2.rng[name]);
  const out = run(r);
  s2.rng[name] = r.getState();
  return out;
}
function warOf(s2) {
  const y = dayToDate(s2.day).year;
  return y >= 1469 && y < 1474;
}
function syncCalendar(s2) {
  const war = warOf(s2);
  if (s2.warActive && !war) {
    s2.reprisal = false;
  }
  s2.warActive = war;
  const d = dayToDate(s2.day);
  s2.seasonOpen = routeOpen(d, s2.port, s2.port === "bruges" ? "london" : "bruges");
  s2.atWarRoute = war && isEngland(s2.port);
}
function priceOf(s2, port, goodId) {
  const g = goodById(goodId);
  const p = s2.prices[port][goodId];
  const drift = fr.mul(F.sin(fr.add(fr.div(s2.day, 34), p.phase)), 0.12);
  return fr.mul(g.base, fr.mul(premOf(goodId, port), Math.max(0.5, fr.add(1, fr.add(drift, p.pressure)))));
}
function driftOf(s2, port, goodId) {
  const p = s2.prices[port][goodId];
  const drift = fr.mul(F.sin(fr.add(fr.div(s2.day, 34), p.phase)), 0.12);
  return fr.add(drift, p.pressure);
}
function regenWorld(s2) {
  for (const p of PORTS) {
    for (const g of GOODS) {
      const st = s2.prices[p.id][g.id];
      const dep = depthFor(g.id, p.id);
      st.demand = Math.min(dep.cap, st.demand + dep.regen);
      st.pressure = Math.abs(st.pressure * 0.65) < 0.01 ? 0 : st.pressure * 0.65;
    }
  }
}
function quotesFor(s2, port, goodId) {
  const base = priceOf(s2, port, goodId);
  const space = holdCap(s2) - cargoUsed(s2);
  const affordable = Math.floor(fr.div(spendable(s2), base));
  const want = Math.min(holdCap(s2) - cargoUsed(s2), space, affordable);
  const mk = (qty, disc) => {
    const up = fr.mul(base, fr.mul(Math.max(0.5, fr.add(1, Math.min(0.35, fr.mul(0.02, qty)))), disc));
    return { qty, unitPrice: up, total: fr.mul(up, qty) };
  };
  return [mk(want, 0.85), mk(Math.ceil(want / 2), 0.92), mk(Math.ceil(want / 4), 1)];
}
function buy(s2, port, goodId, choice) {
  const q = quotesFor(s2, port, goodId)[Math.max(0, Math.min(2, choice))];
  if (!q || q.qty <= 0 || q.total > spendable(s2)) return { qty: 0, spent: 0 };
  pay(s2, q.total);
  s2.cargo[goodId] += q.qty;
  s2.totals.bought = fr.add(s2.totals.bought, q.total);
  const st = s2.prices[port][goodId];
  st.pressure = Math.max(-0.35, Math.min(0.2, st.pressure + 0.05 * q.qty));
  return { qty: q.qty, spent: q.total };
}
function sell(s2, port, goodId, want) {
  const qty = Math.min(s2.cargo[goodId], want ?? s2.cargo[goodId]);
  if (qty <= 0) return { qty: 0, accepted: 0, revenue: 0 };
  const base = priceOf(s2, port, goodId);
  const eff = fr.mul(base, Math.max(0.5, fr.add(1, -fr.mul(0.015, qty))));
  const d = s2.prices[port][goodId];
  const accepted = Math.min(qty, Math.floor(d.demand));
  const rejected = qty - accepted;
  let revenue = fr.mul(eff, accepted);
  if (rejected > 0) revenue = fr.add(revenue, fr.mul(fr.mul(eff, 0.7), rejected));
  s2.cash = fr.add(s2.cash, revenue);
  s2.totals.sales = fr.add(s2.totals.sales, revenue);
  s2.cargo[goodId] -= qty;
  d.demand = Math.max(0, d.demand - accepted);
  d.pressure = Math.max(-0.35, Math.min(0.35, d.pressure - 0.04 * qty));
  return { qty, accepted, revenue };
}
function endDay(s2) {
  s2.day += 1;
  settleBills(s2);
  syncCalendar(s2);
  regenWorld(s2);
  s2.morale = Math.min(80, s2.morale + 2);
  pay(s2, 0.2);
  checkLoan(s2);
  const settled = s2.partner && s2.day >= s2.partner.dueDay ? settlePartner(s2, []) : null;
  scheduleEvents(s2);
  return settled;
}
function checkLoan(s2) {
  if (s2.loan && s2.day > s2.loan.dueDay) {
    const owed = fr.mul(s2.loan.principal, LOAN_FACTOR);
    s2.debt = fr.add(s2.debt, fr.mul(owed, 1.5));
    s2.morale = Math.max(0, s2.morale - 10);
    s2.loan = null;
  }
  if (s2.debt >= 220 && s2.bankruptStage < 2) {
    s2.bankruptStage = 2;
    s2.gameOver = "debtfall";
  } else if (s2.debt >= 150 && s2.bankruptStage < 1) {
    s2.bankruptStage = 1;
  }
}
function takeLoan(s2, amount) {
  if (s2.loan) return false;
  const cap = LOAN_MAX + Object.keys(s2.agents).length * 40;
  const amt = Math.min(amount, cap);
  if (amt <= 0) return false;
  s2.cash = fr.add(s2.cash, amt);
  s2.loan = { principal: amt, dueDay: s2.day + 90 };
  return true;
}
function repayLoan(s2) {
  if (!s2.loan) return 0;
  const owed = fr.mul(s2.loan.principal, LOAN_FACTOR);
  const amount = Math.min(spendable(s2), owed);
  if (amount <= 0) return 0;
  const principalPart = fr.div(amount, LOAN_FACTOR);
  const rest = fr.sub(owed, amount);
  pay(s2, amount);
  s2.totals.interest = fr.add(s2.totals.interest, fr.sub(amount, principalPart));
  s2.loan = rest > 5e-3 ? { principal: fr.div(rest, LOAN_FACTOR), dueDay: s2.loan.dueDay } : null;
  return amount;
}
function hireAgent(s2, port) {
  if (s2.agents[port] || spendable(s2) < AGENT_COST) return false;
  pay(s2, AGENT_COST);
  s2.agents[port] = true;
  return true;
}
function deposit(s2, amount) {
  if (!s2.agents[s2.port] || amount <= 0 || amount > s2.cash) return false;
  if (!s2.agentCash) s2.agentCash = {};
  s2.cash = fr.sub(s2.cash, amount);
  s2.agentCash[s2.port] = fr.add(agentBalance(s2, s2.port), amount);
  return true;
}
function draw(s2, amount) {
  const bal = agentBalance(s2, s2.port);
  if (!s2.agents[s2.port] || amount <= 0 || amount > bal) return false;
  s2.agentCash[s2.port] = fr.sub(bal, amount);
  s2.cash = fr.add(s2.cash, amount);
  return true;
}
function remit(s2, from, to, amount) {
  if (!s2.agents[from] || !s2.agents[to]) return 0;
  if (from === to || !BILL_PORTS.includes(from) || !BILL_PORTS.includes(to)) return 0;
  if (amount <= 0 || amount > agentBalance(s2, from)) return 0;
  const net = fr.sub(amount, fr.mul(amount, BILL_FEE));
  s2.agentCash[from] = fr.sub(agentBalance(s2, from), amount);
  if (!s2.bills) s2.bills = [];
  s2.bills.push({ from, to, amount: net, dueDay: s2.day + billDays(from, to) });
  return net;
}
function takePartner(s2, kind) {
  if (s2.partner) return 0;
  let capital;
  if (kind === "single") {
    capital = Math.min(Math.floor(netWorth(s2)), PARTNER_SINGLE_MAX);
    if (capital < 20) return 0;
    s2.cash = fr.add(s2.cash, capital);
  } else {
    const mine = Math.min(Math.floor(s2.cash), PARTNER_BILATERAL_MAX);
    if (mine < 20) return 0;
    capital = mine * 2;
    s2.cash = fr.add(s2.cash, capital);
  }
  s2.partner = { kind, home: s2.port, capital, startWorth: netWorth(s2), dueDay: s2.day + PARTNER_TERM_DAYS };
  return capital;
}
function settlePartner(s2, lines) {
  const p = s2.partner;
  if (!p || s2.port !== p.home && s2.day < p.dueDay) return null;
  const profitNow = () => fr.sub(netWorth(s2), p.startWorth);
  const dueOf = (profit2) => {
    const share = profit2 > 0 ? p.kind === "single" ? 0.75 : 0.5 : p.kind === "single" ? 1 : 2 / 3;
    return Math.max(0, fr.add(p.capital, fr.mul(share, profit2)));
  };
  let profit = profitNow();
  let amount = dueOf(profit);
  const byPrice = [...GOODS].sort((a, b) => fr.sub(priceOf(s2, s2.port, b.id), priceOf(s2, s2.port, a.id)));
  for (let guard = 0; spendable(s2) < amount && guard < 60; guard++) {
    const g = byPrice.find((x) => s2.cargo[x.id] > 0);
    if (!g) break;
    const need = Math.max(1, Math.ceil(fr.div(fr.sub(amount, spendable(s2)), priceOf(s2, s2.port, g.id))));
    const r = sell(s2, s2.port, g.id, Math.min(s2.cargo[g.id], need));
    lines.push(`\u7ED3\u7B97\u5356\u8D27\uFF1A${g.name} ${r.qty} ${g.unit}\uFF0C\u5F97 ${r.revenue.toFixed(2)} \u9551\u3002`);
    profit = profitNow();
    amount = dueOf(profit);
  }
  const paid = Math.min(amount, Math.max(0, spendable(s2)));
  pay(s2, paid);
  const short = fr.sub(amount, paid);
  if (short > 0) s2.debt = fr.add(s2.debt, short);
  s2.partner = null;
  lines.push(`\u5EB7\u5B5F\u8FBE\u7ED3\u7B97\uFF1A\u822A\u6B21${profit >= 0 ? "\u76C8\u5229" : "\u4E8F\u635F"} ${Math.abs(profit).toFixed(2)} \u9551\uFF0C\u4ED8\u5750\u5546 ${paid.toFixed(2)} \u9551` + (short > 0 ? `\uFF0C\u6B20 ${short.toFixed(2)} \u9551\u8BB0\u5165\u884C\u4F1A\u6B20\u6B3E\u3002` : "\u3002"));
  return { capital: p.capital, profit, paid, short };
}
function upgradeShip(s2) {
  if (s2.shipLevel >= 3) return false;
  const cost = UPGRADE_COST[s2.shipLevel];
  if (spendable(s2) < cost) return false;
  if (s2.port !== "bruges" && s2.port !== "london" && s2.port !== "bristol") return false;
  pay(s2, cost);
  s2.shipLevel = s2.shipLevel + 1;
  return true;
}
function buyReprisal(s2) {
  if (!s2.warActive || s2.reprisal || spendable(s2) < 25) return false;
  if (!isEngland(s2.port)) return false;
  pay(s2, 25);
  s2.reprisal = true;
  return true;
}
function scheduleEvents(s2) {
  for (const id of Object.keys(s2.cooldowns)) {
    if (s2.cooldowns[id] <= 0) delete s2.cooldowns[id];
    else s2.cooldowns[id] -= 1;
  }
  const ctx2 = cardCtx(s2);
  let drawn = 0;
  const roll = chan(s2, "events", (r) => r.next());
  if (roll > 0.55) return;
  const pool = [...CARDS].sort((a, b) => b.priority - a.priority);
  for (const card of pool) {
    if (drawn >= 2) break;
    if (s2.fired[card.id] && card.once) continue;
    if ((s2.cooldowns[card.id] ?? 0) > 0) continue;
    if (card.options.some((o) => o.effect.agent === "self") && s2.agents[s2.port]) continue;
    let ok = false;
    try {
      ok = evalCond(card.cond, ctx2);
    } catch {
      ok = false;
    }
    if (!ok) continue;
    s2.pendingCards.push({ id: card.id, name: card.name, text: card.text, options: card.options });
    s2.cooldowns[card.id] = card.cooldown;
    if (card.once) s2.fired[card.id] = true;
    drawn++;
  }
}
function answerCard(s2, cardId, optionIdx) {
  const card = CARDS.find((c) => c.id === cardId);
  const idx = s2.pendingCards.findIndex((c) => c.id === cardId);
  if (!card || idx < 0) return "";
  const opt = card.options[Math.max(0, Math.min(card.options.length - 1, optionIdx))];
  const e = opt.effect;
  const hireSelf = e.agent === "self" && !s2.agents[s2.port];
  if (e.cash && (e.agent !== "self" || hireSelf)) {
    if (e.cash > 0) s2.cash = fr.add(s2.cash, e.cash);
    else pay(s2, -e.cash);
  }
  if (e.loseCashPct && s2.cash > 0) {
    const lost = fr.mul(s2.cash, e.loseCashPct);
    s2.cash = fr.sub(s2.cash, lost);
    s2.totals.lossValue = fr.add(s2.totals.lossValue, lost);
  }
  if (e.morale) s2.morale = Math.max(0, Math.min(100, s2.morale + e.morale));
  if (e.food) s2.food += e.food;
  if (e.debt) s2.debt = fr.add(s2.debt, e.debt);
  if (e.reprisal) s2.reprisal = true;
  if (e.loseCargoPct) {
    for (const g of GOODS) {
      if (s2.cargo[g.id] > 0) {
        const lost = Math.max(1, Math.floor(s2.cargo[g.id] * e.loseCargoPct));
        const value = fr.mul(lost, priceOf(s2, s2.port, g.id));
        s2.cargo[g.id] -= lost;
        s2.totals.lossValue = fr.add(s2.totals.lossValue, value);
      }
    }
  }
  if (e.shock) applyShock(s2, e.shock);
  if (hireSelf) s2.agents[s2.port] = true;
  s2.pendingCards.splice(idx, 1);
  return e.agent === "self" && !hireSelf ? "\u672C\u6E2F\u5DF2\u6709\u4EE3\u7406\uFF0C\u8D26\u623F\u5148\u751F\u53E6\u8C0B\u9AD8\u5C31\u3002" : opt.log;
}
function sailTo(s2, dest) {
  const from = s2.port;
  if (from === dest) throw new Error("\u76EE\u7684\u5730\u4E0E\u5F53\u524D\u6E2F\u76F8\u540C");
  const d0 = dayToDate(s2.day);
  if (!routeOpen(d0, from, dest)) {
    syncCalendar(s2);
    return {
      from,
      to: dest,
      lines: ["\u5C01\u822A\u671F\u3002\u8FD9\u6761\u822A\u7EBF\u8981\u7B49 5 \u6708 3 \u65E5\u5F00\u822A\u3002"],
      daysSailed: 0,
      taxDepart: 0,
      taxArrive: 0,
      wages: 0,
      foodCost: 0,
      cashLost: 0,
      losses: [],
      cards: [],
      blocked: true
    };
  }
  const plan = planRoute(s2.day, from, dest);
  const lines = [];
  const losses = [];
  let sailed = 0;
  let taxDepart = 0;
  let taxArrive = 0;
  let wages = 0;
  let cashLost = 0;
  let settled = null;
  if (from !== dest && s2.cargo.wool > 0 && isEngland(from)) {
    taxDepart = fr.mul(WOOL_DEPART_ENGLAND, s2.cargo.wool);
    lines.push(`\u79BB\u6E2F\uFF1A\u7F8A\u6BDB ${s2.cargo.wool} \u888B\u7F34\u51FA\u53E3\u7A0E ${taxDepart.toFixed(2)} \u9551\uFF0C\u884C\u89C4\u5982\u6B64\u3002`);
    pay(s2, taxDepart);
    s2.totals.taxPaid = fr.add(s2.totals.taxPaid, taxDepart);
  } else {
    lines.push(`\u79BB\u6E2F\uFF1A${portById(from).name}\u3002`);
  }
  const totalDays = plan.reduce((n, l) => n + l.days, 0);
  const winter = d0.month >= 10 || d0.month <= 2;
  const foodNeed = s2.crew * (totalDays + 1);
  const foodCost = fr.mul(TAX_FOOD, foodNeed);
  pay(s2, foodCost);
  s2.food += foodNeed;
  s2.atWarRoute = s2.warActive && (isEngland(from) || isEngland(dest));
  for (const leg of plan) {
    if (leg.closed) lines.push(`\u9014\u7ECF ${portById(leg.a).name} \u5916\u6D77\uFF1A\u5C01\u822A\u6BB5\uFF0C\u7ED5\u884C\u5916\u7EBF\uFF0C\u591A\u8D70 ${WINTER_DETOUR_DAYS} \u5929\u3002`);
    for (let d = 0; d < leg.days; d++) {
      sailed += 1;
      s2.day += 1;
      settleBills(s2, (b) => lines.push(`\u7B2C ${sailed} \u5929\uFF1A\u6C47\u7968\u5230\u671F\uFF0C${portById(b.to).name}\u4EE3\u7406\u5165\u8D26 ${b.amount.toFixed(2)} \u9551\u3002`));
      regenWorld(s2);
      s2.food = Math.max(0, s2.food - s2.crew);
      if (s2.food <= 0) {
        s2.morale = Math.max(0, s2.morale - 10);
        lines.push(`\u7B2C ${sailed} \u5929\uFF1A\u65AD\u7CAE\uFF0C\u6C34\u624B\u5728\u9A82\u8857\u3002`);
      }
      const roll = chan(s2, "weather", (r) => r.next());
      if (roll < 0.5) scheduleVoyageCards(s2);
      const w = chan(s2, "weather", (r) => r.next());
      const stormP = (winter && (!seasonStrict(leg.a, leg.b) || leg.closed) ? 0.16 : 0.08) + (s2.morale < 40 ? 0.04 : 0);
      if (w < stormP) {
        const hit = GOODS.filter((g) => s2.cargo[g.id] > 0);
        if (hit.length > 0) {
          const g = hit[Math.floor(w * 100) % hit.length];
          const qty = Math.max(1, Math.floor(s2.cargo[g.id] * 0.2));
          const value = fr.mul(qty, priceOf(s2, from, g.id));
          s2.cargo[g.id] -= qty;
          s2.totals.lossValue = fr.add(s2.totals.lossValue, value);
          losses.push({ good: g.id, name: g.name, unit: g.unit, qty, value });
          const lost = s2.cash > 0 ? fr.mul(s2.cash, STORM_CASH_LOSS) : 0;
          if (lost > 0) {
            s2.cash = fr.sub(s2.cash, lost);
            cashLost = fr.add(cashLost, lost);
            s2.totals.lossValue = fr.add(s2.totals.lossValue, lost);
          }
          lines.push(`\u7B2C ${sailed} \u5929\uFF1A\u98CE\u66B4\uFF0C${g.name} \u629B\u4E86 ${qty} ${g.unit}` + (lost > 0 ? `\uFF0C\u94B1\u67DC\u91CC\u5C11\u4E86 ${lost.toFixed(2)} \u9551\u3002` : "\u3002"));
        } else lines.push(`\u7B2C ${sailed} \u5929\uFF1A\u98CE\u66B4\uFF0C\u7A7A\u8239\u71AC\u4E86\u8FC7\u53BB\u3002`);
      } else if (w > 0.9) lines.push(`\u7B2C ${sailed} \u5929\uFF1A\u987A\u98CE\u3002`);
      else lines.push(`\u7B2C ${sailed} \u5929\uFF1A\u65E0\u4E8B\u3002`);
    }
  }
  s2.port = dest;
  {
    wages = fr.mul(WAGES_PER_CREW, s2.crew);
    pay(s2, wages);
    s2.totals.wages = fr.add(s2.totals.wages, wages);
    lines.push(`\u62B5\u6E2F\uFF1A${portById(dest).name}\u3002\u5DE5\u8D44 ${wages.toFixed(2)} \u9551\u3002`);
    let cargoValue = 0;
    for (const g of GOODS) cargoValue = fr.add(cargoValue, fr.mul(priceOf(s2, dest, g.id), s2.cargo[g.id]));
    taxArrive = fr.mul(cargoValue, importRate(dest));
    if (taxArrive > 0) {
      pay(s2, taxArrive);
      s2.totals.taxPaid = fr.add(s2.totals.taxPaid, taxArrive);
      lines.push(`\u8FDB\u6E2F\u7A0E ${taxArrive.toFixed(2)} \u9551\u3002`);
    }
    if (s2.cash < -40) {
      for (const g of GOODS) if (s2.cargo[g.id] > 0) {
        sell(s2, dest, g.id);
      }
      lines.push("\u73B0\u91D1\u89C1\u7EA2\uFF0C\u8D27\u6808\u5F3A\u5236\u6E05\u8231\u6309\u534A\u4EF7\u6298\u4E86\u3002");
    }
    settled = settlePartner(s2, lines);
    lines.push(...losses.map((l) => `\u6D77\u635F ${l.name} ${l.qty} ${l.unit}\uFF0C\u4F30\u503C ${l.value.toFixed(2)} \u9551\u3002`));
  }
  syncCalendar(s2);
  return {
    from,
    to: dest,
    lines,
    daysSailed: sailed,
    taxDepart,
    taxArrive,
    wages,
    foodCost,
    cashLost,
    losses,
    cards: s2.pendingCards.map((c) => ({ id: c.id, name: c.name, text: c.text, options: c.options.map((o) => ({ label: o.label })) })),
    partner: settled ?? void 0,
    blocked: false
  };
}
var TAX_FOOD = 0.1;
function scheduleVoyageCards(s2) {
  scheduleEvents(s2);
}
function attribution(s2, report) {
  if (report.daysSailed === 0) return "";
  const costs = [
    ["\u6D77\u635F", report.losses.reduce((n, l) => n + l.value, 0) + report.cashLost],
    ["\u5173\u7A0E", report.taxDepart + report.taxArrive],
    ["\u5DE5\u8D44\u53E3\u7CAE", report.wages + report.foodCost]
  ];
  costs.sort((a, b) => b[1] - a[1]);
  const biggest = costs[0];
  if (biggest[0] === "\u6D77\u635F" && biggest[1] > 0) {
    return `\u8FD9\u8D9F\u6700\u5927\u7684\u7A9F\u7ABF\u662F\u6D77\u635F ${biggest[1].toFixed(2)} \u9551\u3002\u4FE1\u53F7\u5728\u51FA\u6E2F\u524D\u7684\u5929\u8272\u4E0E\u88C5\u8F7D\u3002\u4E0B\u6B21\u8F7B\u8F7D\uFF0C\u6216\u7B49\u98CE\u8FC7\u518D\u8D70\u3002`;
  }
  if (biggest[0] === "\u5173\u7A0E" && biggest[1] > 0) {
    return `\u8FD9\u8D9F\u6700\u5927\u7684\u5F00\u9500\u662F\u5173\u7A0E ${biggest[1].toFixed(2)} \u9551\u3002\u7F8A\u6BDB\u51FA\u82F1\u683C\u5170\u6BCF\u888B\u4E09\u5206\u4E4B\u4E00\u9551\u662F\u884C\u89C4\uFF0C\u88C5\u8239\u524D\u5C31\u8BE5\u7B97\u8FDB\u6210\u672C\u3002`;
  }
  return `\u8FD9\u8D9F\u5F00\u9500\u5E73\u5E73\u3002\u7559\u610F\u884C\u60C5\u7684\u666F\u6C14\u523B\u5EA6\uFF0C\u6EDE\u9500\u65F6\u538B\u8231\u7B49\u4E00\u5929\u518D\u5356\u3002`;
}
function netWorth(s2) {
  let v = fr.sub(s2.cash, s2.debt);
  for (const g of GOODS) v = fr.add(v, fr.mul(priceOf(s2, s2.port, g.id), s2.cargo[g.id]));
  for (const p of PORTS) v = fr.add(v, agentBalance(s2, p.id));
  for (const b of s2.bills ?? []) v = fr.add(v, b.amount);
  return v;
}
function formatDate(day) {
  const d = dayToDate(day);
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

// src/sim/save.ts
var DB = "atlantic-trade";
var STORE = "saves";
var memory = {};
var dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}
async function putSave(slot, state) {
  const json = JSON.stringify(state);
  const db = await open();
  if (!db) {
    memory[slot] = json;
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(json, slot);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => {
        memory[slot] = json;
        resolve(false);
      };
    } catch {
      memory[slot] = json;
      resolve(false);
    }
  });
}
async function getSave(slot) {
  const db = await open();
  if (!db) return memory[slot] ? JSON.parse(memory[slot]) : null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(slot);
      req.onsuccess = () => resolve(req.result ? JSON.parse(String(req.result)) : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

// src/client/api.ts
function makeGameApi(get, set, onChange) {
  const act = (fn) => {
    const out = fn(get());
    onChange();
    return out;
  };
  return {
    state: () => structuredClone(get()),
    newGame: (seed) => {
      const s2 = newGame(seed ?? get().seed);
      set(s2);
      onChange();
      return structuredClone(s2);
    },
    buy: (port, goodId, choice) => act((s2) => buy(s2, port, goodId, choice)),
    sell: (port, goodId) => act((s2) => sell(s2, port, goodId)),
    sailTo: (dest) => act((s2) => sailTo(s2, dest)),
    endDay: () => act((s2) => endDay(s2)),
    answerCard: (cardId, optionIdx) => act((s2) => answerCard(s2, cardId, optionIdx)),
    takeLoan: (amount) => act((s2) => takeLoan(s2, amount)),
    repayLoan: () => act((s2) => repayLoan(s2)),
    hireAgent: (port) => act((s2) => hireAgent(s2, port)),
    remit: (from, to, amount) => act((s2) => remit(s2, from, to, amount)),
    upgradeShip: () => act((s2) => upgradeShip(s2)),
    buyReprisal: () => act((s2) => buyReprisal(s2)),
    deposit: (amount) => act((s2) => deposit(s2, amount)),
    draw: (amount) => act((s2) => draw(s2, amount)),
    takePartner: (kind) => act((s2) => takePartner(s2, kind)),
    priceOf: (port, goodId) => priceOf(get(), port, goodId),
    quotesFor: (port, goodId) => quotesFor(get(), port, goodId),
    netWorth: () => netWorth(get())
  };
}

// src/client/game.ts
var s = newGame();
var view = "port";
var animating = false;
var canvas = document.getElementById("scene");
var ctx = canvas.getContext("2d");
var sceneImg = new Image();
sceneImg.src = "assets/scene-bruges-640.png";
var el = (id) => document.getElementById(id);
function log(text) {
  const box = el("news");
  for (const child of Array.from(box.children)) child.className = "old";
  const line = document.createElement("div");
  line.textContent = text;
  box.appendChild(line);
  while (box.children.length > 4) box.removeChild(box.firstChild);
}
function drawPort() {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sceneImg, 0, 0);
  const tint = PORTS.find((p) => p.id === s.port)?.sceneTint ?? "rgba(0,0,0,0)";
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 640, 360);
}
function drawMap(shipT) {
  ctx.fillStyle = "#f6e9d0";
  ctx.fillRect(0, 0, 640, 360);
  ctx.fillStyle = "rgba(4,93,150,0.14)";
  for (let y = 12; y < 360; y += 14) for (let x = 12; x < 640; x += 14) ctx.fillRect(x, y, 1, 1);
  const blob = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = "#e8d5b0";
    ctx.fill();
    ctx.strokeStyle = "#4b2717";
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  blob([[252, 150], [256, 168], [238, 190], [224, 200], [238, 244], [226, 262], [262, 268], [300, 258], [318, 292], [310, 322], [360, 330], [400, 336], [640, 336], [640, 60], [400, 60], [330, 80], [286, 100], [268, 120]]);
  blob([[140, 90], [200, 78], [248, 110], [252, 150], [225, 172], [180, 168], [148, 138]]);
  for (const p of PORTS) {
    ctx.fillStyle = p.id === s.port ? "#a4441f" : "#4b2717";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
    if (s.agents[p.id]) {
      ctx.strokeStyle = "#1a6b2e";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const ship = shipT ?? PORTS.find((p) => p.id === s.port);
  if (ship) {
    const x = "x" in ship ? ship.x : 0, y = "y" in ship ? ship.y : 0;
    ctx.fillStyle = "#170d0a";
    ctx.fillRect(x - 5, y - 3, 10, 5);
    ctx.fillRect(x - 1, y - 8, 2, 6);
  }
}
function render() {
  const d = dayToDate(s.day);
  el("date").textContent = formatDate(s.day);
  el("port").textContent = portById(s.port).name;
  el("cash").textContent = s.cash.toFixed(2) + " \u9551";
  el("debt").textContent = s.debt.toFixed(2);
  el("hold").textContent = cargoUsed(s) + "/" + holdCap(s);
  el("food").textContent = String(s.food);
  el("morale").textContent = String(s.morale);
  el("war-badge").textContent = s.warActive ? "\u82F1\u6C49\u6218\u4E89\u4E2D" : "\u548C\u5E73";
  el("war-badge").className = s.warActive ? "badge-war" : "";
  const open2 = northSeaSeasonOpen(d.month, d.day);
  el("season-badge").textContent = open2 ? "\u5317\u6D77\u897F\u7EBF\uFF1A\u822A\u884C\u5B63" : "\u5317\u6D77\u897F\u7EBF\uFF1A\u5C01\u822A";
  el("season-badge").className = "num " + (open2 ? "badge-season" : "badge-closed");
  el("portName").textContent = portById(s.port).name;
  el("portFlavor").textContent = PORTS.find((p) => p.id === s.port)?.flavor ?? "";
  if (view === "port") drawPort();
  else drawMap();
  const rows = el("market-rows");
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
  el("market-cap").textContent = `${portById(s.port).name}\u672C\u6E2F\u884C\u60C5 \xB7 \u4E70\u5165\u7ED9\u4E09\u5F20\u62A5\u4EF7\u5355\uFF0C\u5356\u51FA\u6309\u9700\u6C42\u6570\u91CF\u6536\uFF0C\u8D85\u51FA\u6309\u4E03\u6298`;
}
function showModal(html, wire) {
  el("modal-card").innerHTML = html;
  el("modal").hidden = false;
  if (wire) wire(el("modal-card"));
}
function closeModal() {
  el("modal").hidden = true;
}
function openQuotes(goodId) {
  const g = GOODS.find((x) => x.id === goodId);
  const quotes = quotesFor(s, s.port, goodId);
  const list = quotes.map((q, i) => `<div class="quote"><span>\u6279 ${["\u7532", "\u4E59", "\u4E19"][i]}\uFF1A${q.qty} ${g.unit}</span><span>\u5355\u4EF7 ${q.unitPrice.toFixed(2)} \u9551 \xB7 \u5171 ${q.total.toFixed(2)} \u9551</span><button data-choice="${i}">\u8981\u8FD9\u6279</button></div>`).join("");
  showModal(
    `<h2>\u62A5\u4EF7\u5355\u4E09\u9009\u4E00 \xB7 ${g.name}</h2>${list}<div class="foot"><button id="m-cancel">\u4E0D\u4E70\u4E86</button></div>`,
    (card) => {
      card.querySelectorAll("[data-choice]").forEach((btn) => btn.addEventListener("click", () => {
        const r = buy(s, s.port, goodId, Number(btn.dataset.choice));
        closeModal();
        if (r.qty > 0) log(`\u8FDB\u4E86 ${r.qty} ${g.unit}${g.name}\uFF0C\u82B1 ${r.spent.toFixed(2)} \u9551\u3002`);
        else log("\u8FD9\u6279\u8981\u4E0D\u8D77\u3002");
        render();
      }));
      card.querySelector("#m-cancel")?.addEventListener("click", closeModal);
    }
  );
}
function showVoyage(report) {
  const attr = report.daysSailed === 0 ? "" : attribution(s, report);
  showModal(
    `<h2>\u822A\u7A0B\u56DE\u6267</h2>` + report.lines.map((l) => `<div class="line">${l}</div>`).join("") + (report.cards.length ? `<div class="line">\u9014\u4E2D\u6709 ${report.cards.length} \u4EF6\u4E8B\u7B49\u7740\u4F60\u62FF\u4E3B\u610F\u3002</div>` : "") + (attr ? `<div class="attribution">${attr}</div>` : "") + `<div class="foot"><button id="m-ok">\u77E5\u9053\u4E86</button></div>`,
    (card) => card.querySelector("#m-ok")?.addEventListener("click", () => {
      closeModal();
      render();
      drainCards();
    })
  );
}
function openSail() {
  const rows = PORTS.filter((p) => p.id !== s.port).map((p) => {
    const legs = planRoute(s.day, s.port, p.id);
    const days = legs.reduce((n, l) => n + l.days, 0);
    const detour = legs.some((l) => l.closed);
    const open2 = routeOpen(dayToDate(s.day), s.port, p.id);
    return `<div class="dest"><span>${p.name} \xB7 \u7EA6 ${days} \u5929${open2 ? detour ? " \xB7 \u7ED5\u884C\u5916\u7EBF" : "" : " \xB7 \u5C01\u822A"}</span><button data-dest="${p.id}" ${open2 ? "" : "disabled"}>\u53BB${p.name}</button></div>`;
  }).join("");
  showModal(
    `<h2>\u53BB\u54EA\u513F</h2>${rows}<div class="foot"><button id="m-cancel">\u4E0D\u8D70\u4E86</button></div>`,
    (card) => {
      card.querySelectorAll("[data-dest]").forEach((btn) => btn.addEventListener("click", () => {
        const dest = btn.dataset.dest;
        closeModal();
        doSail(dest);
      }));
      card.querySelector("#m-cancel")?.addEventListener("click", closeModal);
    }
  );
}
function doSail(dest) {
  const report = sailTo(s, dest);
  if (report.daysSailed === 0) {
    showVoyage(report);
    render();
    return;
  }
  const path = routePath(report.from, dest);
  view = "map";
  animating = true;
  const pts = path.map((id) => PORTS.find((p) => p.id === id));
  const t0 = performance.now();
  const DUR = Math.min(2600, 600 + path.length * 500);
  const step = (now) => {
    const t = Math.max(0, Math.min(1, (now - t0) / DUR));
    const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
    const ft = t * (pts.length - 1) - seg;
    const x = pts[seg].x + (pts[seg + 1].x - pts[seg].x) * ft;
    const y = pts[seg].y + (pts[seg + 1].y - pts[seg].y) * ft;
    drawMap({ x, y });
    if (t < 1 && animating) requestAnimationFrame(step);
    else {
      animating = false;
      putSave("auto", s);
      showVoyage(report);
      render();
    }
  };
  requestAnimationFrame(step);
  log(`\u626C\u5E06\u53BB${portById(dest).name}\u3002`);
}
function openCards() {
  if (s.pendingCards.length === 0) return;
  const card = s.pendingCards[0];
  const def = CARDS_BY_ID[card.id];
  showModal(
    `<h2>${card.name}</h2><div class="eventtext">${card.text}</div>` + card.options.map((o, i) => `<button class="opt" data-opt="${i}">${o.label}</button>`).join(""),
    (elc) => elc.querySelectorAll("[data-opt]").forEach((btn) => btn.addEventListener("click", () => {
      const result = answerCard(s, card.id, Number(btn.dataset.opt));
      log(result);
      closeModal();
      render();
      openCards();
    }))
  );
  void def;
}
function openOffice() {
  const loanCap = 80 + Object.keys(s.agents).length * 40;
  const here = agentBalance(s, s.port);
  const agentRows = PORTS.filter((p) => !s.agents[p.id]).map((p) => `<div class="quote"><span>${p.name}\u7684\u8D26\u623F\u5148\u751F</span><button data-agent="${p.id}">150 \u9551\u8058\u4E0B</button></div>`).join("");
  const localRows = s.agents[s.port] ? `<h2>\u672C\u6E2F\u4EE3\u7406\u8D26 \xB7 ${portById(s.port).name}</h2>
      <div class="line">\u4EE3\u7406\u8D26\u4E0A ${here.toFixed(2)} \u9551\uFF0C\u4E70\u8D27\u4E0E\u4ED8\u6B3E\u65F6\u81EA\u52A8\u52A8\u7528\uFF1B\u5B58\u5728\u8FD9\u91CC\u7684\u94B1\u5728\u98CE\u66B4\u4E0E\u79C1\u63A0\u91CC\u4E0D\u53D7\u635F\u3002</div>
      <div class="quote"><span>\u624B\u5934 ${s.cash.toFixed(2)} \u9551</span><span>
        <button data-deposit="all" ${s.cash > 0 ? "" : "disabled"}>\u5168\u5B58</button>
        <button data-deposit="half" ${s.cash > 0 ? "" : "disabled"}>\u5B58\u4E00\u534A</button>
        <button data-draw="all" ${here > 0 ? "" : "disabled"}>\u5168\u63D0</button>
        <button data-draw="half" ${here > 0 ? "" : "disabled"}>\u63D0\u4E00\u534A</button></span></div>` : "";
  const remitRows = BILL_PORTS.filter((p) => s.agents[p] && agentBalance(s, p) > 0).flatMap((from) => BILL_PORTS.filter((to) => to !== from && s.agents[to]).map((to) => {
    const bal = agentBalance(s, from);
    return `<div class="quote"><span>${portById(from).name}\u6C47\u5F80${portById(to).name}\uFF1A${bal.toFixed(2)} \u9551\u5230\u8D26 ${(bal * (1 - BILL_FEE)).toFixed(2)} \u9551\uFF0C${billDays(from, to)} \u5929\u540E</span><span>
        <button data-remit="${to}" data-from="${from}" data-part="all">\u5168\u6C47</button>
        <button data-remit="${to}" data-from="${from}" data-part="half">\u6C47\u4E00\u534A</button></span></div>`;
  })).join("");
  const billRows = (s.bills ?? []).length ? `<div class="line">\u5728\u9014\u6C47\u7968\uFF1A${s.bills.map((b) => `${portById(b.from).name}\u5230${portById(b.to).name} ${b.amount.toFixed(2)} \u9551\uFF0C${formatDate(b.dueDay)} \u5230\u671F`).join("\uFF1B")}\u3002</div>` : "";
  const singleCap = Math.min(Math.floor(netWorth(s)), PARTNER_SINGLE_MAX);
  const mineCap = Math.min(Math.floor(s.cash), PARTNER_BILATERAL_MAX);
  const partnerRows = s.partner ? `<div class="line">\u4E0E${portById(s.partner.home).name}\u5750\u5546\u7684${s.partner.kind === "single" ? "\u5355\u8FB9" : "\u53CC\u8FB9"}\u5EB7\u5B5F\u8FBE\u672A\u7ED3\u7B97\uFF1A\u5750\u5546\u51FA\u8D44 ${s.partner.capital.toFixed(2)} \u9551\uFF0C\u8FD4\u822A${portById(s.partner.home).name}\u5373\u7ED3\u7B97\uFF1B${formatDate(s.partner.dueDay)} \u4ECD\u672A\u8FD4\u822A\uFF0C\u5230\u6E2F\u5373\u6E05\u7B97\u3002</div>` : `<h2>\u5EB7\u5B5F\u8FBE \xB7 \u672C\u6E2F\u5750\u5546</h2>
      <div class="quote"><span>\u5355\u8FB9\uFF1A\u5750\u5546\u51FA\u5168\u8D44\uFF0C\u5206\u5229\u6DA6\u56DB\u5206\u4E4B\u4E09\uFF0C\u4E8F\u635F\u5750\u5546\u72EC\u62C5</span><button data-partner="single" ${singleCap >= 20 ? "" : "disabled"}>\u8981 ${singleCap} \u9551</button></div>
      <div class="quote"><span>\u53CC\u8FB9\uFF1A\u4F60\u51FA\u4E09\u5206\u4E4B\u4E00\u3001\u5750\u5546\u51FA\u4E09\u5206\u4E4B\u4E8C\uFF0C\u5229\u6DA6\u5BF9\u534A\uFF0C\u4E8F\u635F\u6309\u51FA\u8D44\u6BD4\u4F8B</span><button data-partner="bilateral" ${mineCap >= 20 ? "" : "disabled"}>\u4F60\u51FA ${mineCap} \u9551</button></div>`;
  const shipRow = s.shipLevel < 3 && ["bruges", "london", "bristol"].includes(s.port) ? `<div class="quote"><span>\u6362\u5927\u8239\uFF08\u8231\u4F4D ${holdCap(s)} \u81F3 ${[12, 18, 26][s.shipLevel]}\uFF09</span><button id="m-upgrade">${[0, 300, 900][s.shipLevel]} \u9551</button></div>` : "";
  const reprisalRow = s.warActive && isEngland(s.port) && !s.reprisal ? `<div class="quote"><span>\u62A5\u590D\u72B6\uFF1A\u6218\u4E89\u5E74\u6708\u53EF\u5408\u6CD5\u6263\u62BC\u5BF9\u65B9\u8239\u8D27</span><button id="m-reprisal">25 \u9551</button></div>` : "";
  showModal(
    `<h2>\u8D26\u623F</h2>
    <div class="line">\u624B\u5934\u73B0\u91D1 ${s.cash.toFixed(2)} \u9551 \xB7 \u672C\u6E2F\u53EF\u52A8\u7528 ${spendable(s).toFixed(2)} \u9551 \xB7 \u503A\u52A1 ${s.debt.toFixed(2)} \u9551</div>
    ${s.loan ? `<div class="line">\u6D77\u8D37 ${s.loan.principal.toFixed(2)} \u9551\u5728\u8EAB\uFF0C${formatDate(s.loan.dueDay)} \u524D\u987B\u8FD8 ${(s.loan.principal * 1.3).toFixed(2)} \u9551\u3002</div>
      <div class="quote"><span>\u8FD8\u8D37</span><button id="m-repay">\u8FD8 ${Math.min(spendable(s), s.loan.principal * 1.3).toFixed(2)} \u9551</button></div>` : `<div class="quote"><span>\u6D77\u8D37\u81F3\u591A ${loanCap} \u9551\uFF0C90 \u5929\u540E\u8FD8\u672C 130%\uFF0C\u6C89\u8239\u4E0D\u8FD8\u3002</span>
        <button id="m-loan">\u501F ${loanCap}</button></div>`}
    ${shipRow}${reprisalRow}
    ${localRows}
    ${remitRows ? `<h2>\u6C47\u7968 \xB7 \u6C47\u6C34 ${Math.round(BILL_FEE * 100)}%</h2>${remitRows}` : ""}${billRows}
    ${partnerRows}
    ${agentRows ? `<h2>\u8058\u4EE3\u7406 \xB7 150 \u9551\u4E00\u4F4D</h2>${agentRows}` : ""}
    <div class="foot"><button id="m-cancel">\u79BB\u5F00</button></div>`,
    (elc) => {
      const again = (msg) => {
        log(msg);
        render();
        openOffice();
      };
      const dataset = (btn) => btn.dataset;
      elc.querySelector("#m-cancel")?.addEventListener("click", closeModal);
      elc.querySelector("#m-loan")?.addEventListener("click", () => {
        again(takeLoan(s, loanCap) ? `\u501F\u4E86 ${loanCap} \u9551\u6D77\u8D37\u3002` : "\u73B0\u5728\u501F\u4E0D\u4E86\u3002");
      });
      elc.querySelector("#m-repay")?.addEventListener("click", () => {
        const paid = repayLoan(s);
        again(paid > 0 ? `\u8FD8\u4E86 ${paid.toFixed(2)} \u9551\u6D77\u8D37\u3002` : "\u6CA1\u6709\u53EF\u8FD8\u7684\u94B1\u3002");
      });
      elc.querySelector("#m-upgrade")?.addEventListener("click", () => {
        again(upgradeShip(s) ? "\u6362\u4E86\u5927\u8239\u3002" : "\u6362\u4E0D\u4E86\u3002");
      });
      elc.querySelector("#m-reprisal")?.addEventListener("click", () => {
        again(buyReprisal(s) ? "\u62A5\u590D\u72B6\u5230\u624B\u3002" : "\u4E70\u4E0D\u4E86\u3002");
      });
      elc.querySelectorAll("[data-agent]").forEach((btn) => btn.addEventListener("click", () => {
        const p = dataset(btn).agent;
        again(hireAgent(s, p) ? `\u8058\u4E0B\u4E86${portById(p).name}\u7684\u8D26\u623F\u5148\u751F\u3002` : "\u8058\u4E0D\u4E86\u3002");
      }));
      elc.querySelectorAll("[data-deposit]").forEach((btn) => btn.addEventListener("click", () => {
        const amt = dataset(btn).deposit === "all" ? s.cash : s.cash / 2;
        again(deposit(s, amt) ? `\u5B58\u4E86 ${amt.toFixed(2)} \u9551\u8FDB\u672C\u6E2F\u4EE3\u7406\u8D26\u3002` : "\u5B58\u4E0D\u4E86\u3002");
      }));
      elc.querySelectorAll("[data-draw]").forEach((btn) => btn.addEventListener("click", () => {
        const amt = dataset(btn).draw === "all" ? here : here / 2;
        again(draw(s, amt) ? `\u4ECE\u672C\u6E2F\u4EE3\u7406\u8D26\u63D0\u4E86 ${amt.toFixed(2)} \u9551\u3002` : "\u63D0\u4E0D\u4E86\u3002");
      }));
      elc.querySelectorAll("[data-remit]").forEach((btn) => btn.addEventListener("click", () => {
        const d = dataset(btn);
        const from = d.from, to = d.remit;
        const bal = agentBalance(s, from);
        const amt = d.part === "all" ? bal : bal / 2;
        const net = remit(s, from, to, amt);
        again(net > 0 ? `\u6C47\u7968\u5F00\u51FA\uFF1A${amt.toFixed(2)} \u9551\u4ECE${portById(from).name}\u62E8\u5F80${portById(to).name}\uFF0C\u5230\u8D26 ${net.toFixed(2)} \u9551\u3002` : "\u8FD9\u5F20\u6C47\u7968\u5F00\u4E0D\u4E86\u3002");
      }));
      elc.querySelectorAll("[data-partner]").forEach((btn) => btn.addEventListener("click", () => {
        const kind = dataset(btn).partner;
        const cap = takePartner(s, kind);
        again(cap > 0 ? `\u4E0E\u672C\u6E2F\u5750\u5546\u7B7E\u4E86${kind === "single" ? "\u5355\u8FB9" : "\u53CC\u8FB9"}\u5EB7\u5B5F\u8FBE\uFF0C\u5750\u5546\u51FA\u8D44 ${cap.toFixed(2)} \u9551\u3002` : "\u5750\u5546\u4E0D\u80AF\u7B7E\u3002");
      }));
    }
  );
}
function openLedger() {
  let cargoValue = 0;
  for (const g of GOODS) cargoValue += priceOf(s, s.port, g.id) * s.cargo[g.id];
  const deposits = PORTS.map((p) => agentBalance(s, p.id));
  const depTotal = deposits.reduce((n, x) => n + x, 0);
  const depText = PORTS.filter((p) => agentBalance(s, p.id) > 0).map((p) => `${p.name} ${agentBalance(s, p.id).toFixed(2)}`).join("\u3001");
  const billTotal = (s.bills ?? []).reduce((n, b) => n + b.amount, 0);
  showModal(
    `<h2>\u8D26\u672C</h2>
    <div class="line">\u51C0\u8EAB\u5BB6 = \u624B\u5934\u73B0\u91D1 ${s.cash.toFixed(2)} + \u4EE3\u7406\u5B58\u6B3E ${depTotal.toFixed(2)} + \u5728\u9014\u6C47\u7968 ${billTotal.toFixed(2)} + \u8231\u8D27 ${cargoValue.toFixed(2)} \u2212 \u503A ${s.debt.toFixed(2)} = <b>${netWorth(s).toFixed(2)} \u9551</b></div>
    <div class="line">\u4EE3\u7406\u5B58\u6B3E\uFF1A${depText || "\u5C1A\u65E0"}</div>
    <div class="line">\u7D2F\u8BA1\uFF1A\u8FDB\u8D27 ${s.totals.bought.toFixed(2)} \xB7 \u5356\u8D27 ${s.totals.sales.toFixed(2)} \xB7 \u5173\u7A0E ${s.totals.taxPaid.toFixed(2)} \xB7 \u5DE5\u8D44 ${s.totals.wages.toFixed(2)} \xB7 \u6D77\u635F\u4E0E\u88AB\u52AB ${s.totals.lossValue.toFixed(2)} \xB7 \u6D77\u8D37\u5229\u606F ${s.totals.interest.toFixed(2)}</div>
    <div class="line">\u4EE3\u7406\uFF1A${Object.keys(s.agents).map((p) => portById(p).name).join("\u3001") || "\u5C1A\u65E0"}</div>
    ${s.partner ? `<div class="line">\u5EB7\u5B5F\u8FBE\uFF1A\u4E0E${portById(s.partner.home).name}\u5750\u5546\u7684${s.partner.kind === "single" ? "\u5355\u8FB9" : "\u53CC\u8FB9"}\u5951\u7EA6\u672A\u7ED3\u7B97\uFF0C\u5750\u5546\u51FA\u8D44 ${s.partner.capital.toFixed(2)} \u9551\u3002</div>` : ""}
    <div class="foot"><button id="m-ok">\u5408\u4E0A</button></div>`,
    (elc) => elc.querySelector("#m-ok")?.addEventListener("click", closeModal)
  );
}
sceneImg.onload = render;
render();
el("market-rows").addEventListener("click", (ev) => {
  const t = ev.target;
  if (t.dataset.buy) openQuotes(t.dataset.buy);
  else if (t.dataset.sell) {
    const g = GOODS.find((x) => x.id === t.dataset.sell);
    const r = sell(s, s.port, t.dataset.sell);
    if (r.qty > 0) log(`\u5356\u51FA ${g.name} ${r.qty} ${g.unit}\uFF0C\u5F97 ${r.revenue.toFixed(2)} \u9551\u3002`);
    else log("\u8231\u91CC\u6CA1\u6709\u8FD9\u79CD\u8D27\u3002");
    render();
  }
});
el("btn-sail").addEventListener("click", () => {
  if (!animating) openSail();
});
el("btn-rest").addEventListener("click", () => {
  const settled = endDay(s);
  log(settled ? `\u6B47\u4E86\u4E00\u65E5\u3002${portById(s.port).name}\u5750\u5546\u7684\u5EB7\u5B5F\u8FBE\u5230\u671F\u7ED3\u7B97\uFF1A\u822A\u6B21${settled.profit >= 0 ? "\u76C8\u5229" : "\u4E8F\u635F"} ${Math.abs(settled.profit).toFixed(2)} \u9551\uFF0C\u4ED8\u5750\u5546 ${settled.paid.toFixed(2)} \u9551\u3002` : "\u6B47\u4E86\u4E00\u65E5\uFF0C\u5404\u6E2F\u9700\u6C42\u8865\u4E86\u4E9B\u3002");
  drainCards();
  render();
});
el("btn-office").addEventListener("click", openOffice);
el("btn-ledger").addEventListener("click", openLedger);
el("btn-save").addEventListener("click", () => {
  putSave("manual", s);
  log("\u5B58\u6863\u843D\u888B\u3002");
});
el("btn-load").addEventListener("click", async () => {
  const loaded = await getSave("manual") ?? await getSave("auto");
  if (loaded) {
    s = loaded;
    log("\u8BFB\u6863\u5B8C\u6BD5\u3002");
    render();
  } else log("\u6CA1\u6709\u5B58\u6863\u53EF\u8BFB\u3002");
});
el("btn-reset").addEventListener("click", () => {
  s = newGame();
  log("\u65B0\u7684\u4E00\u5C40\u30021469 \u5E74 5 \u6708 3 \u65E5\uFF0C\u5E03\u9C81\u65E5\u3002");
  render();
});
el("btn-view-port").addEventListener("click", () => {
  view = "port";
  render();
});
el("btn-view-map").addEventListener("click", () => {
  view = "map";
  render();
});
function drainCards() {
  if (s.pendingCards.length > 0) openCards();
}
window.__game = makeGameApi(() => s, (n) => {
  s = n;
}, render);
var CARDS_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));
