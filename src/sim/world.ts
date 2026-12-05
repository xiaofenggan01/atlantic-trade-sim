// 世界表 v2：十港、十五货、航路图、消化深度、税率。
// 依据：立项决议十港名单、PRD 第五节十五种货与十港画像、决势力立场表。
// 数值三档标注：已核、转引、推算。未标注的为推算。

import { dayToDate } from '../kernel/clock.ts';
import type { CalDate } from '../kernel/clock.ts';

export type PortId =
  | 'bristol' | 'london' | 'calais' | 'bruges' | 'rouen'
  | 'larochelle' | 'bordeaux' | 'bilbao' | 'porto' | 'lisbon';

export interface PortDef {
  id: PortId;
  name: string;
  faction: '英格兰' | '勃艮第' | '法兰西' | '卡斯蒂利亚' | '葡萄牙';
  x: number; y: number; // 640×360 地图坐标
  sceneTint: string; // 港口场景罩色
  flavor: string;
}

export const PORTS: PortDef[] = [
  { id: 'bristol', name: '布里斯托尔', faction: '英格兰', x: 150, y: 148, sceneTint: 'rgba(52,74,96,0.22)', flavor: '呢绒与黄油，爱尔兰航线的跳板。' },
  { id: 'london', name: '伦敦', faction: '英格兰', x: 216, y: 138, sceneTint: 'rgba(46,62,88,0.24)', flavor: '羊毛集散地，汉萨钢院在此，关税阶梯在此收。' },
  { id: 'calais', name: '加莱', faction: '英格兰', x: 252, y: 148, sceneTint: 'rgba(90,70,50,0.18)', flavor: '羊毛必须过这道秤，1363 年起的行规。' },
  { id: 'bruges', name: '布鲁日', faction: '勃艮第', x: 278, y: 162, sceneTint: 'rgba(0,0,0,0)', flavor: '汇票与香料的枢纽，汉萨商站与佛兰德斯呢绒同在一街。' },
  { id: 'rouen', name: '鲁昂', faction: '法兰西', x: 232, y: 196, sceneTint: 'rgba(120,80,40,0.16)', flavor: '塞纳河内港，粮与染料，候潮进港。' },
  { id: 'larochelle', name: '拉罗谢尔', faction: '法兰西', x: 226, y: 254, sceneTint: 'rgba(150,120,60,0.16)', flavor: '盐价基准港，酒与盐一起装船。' },
  { id: 'bordeaux', name: '波尔多', faction: '法兰西', x: 244, y: 274, sceneTint: 'rgba(140,60,30,0.16)', flavor: '1453 年归了法王，酒照卖，账本换了主顾。' },
  { id: 'bilbao', name: '毕尔巴鄂', faction: '卡斯蒂利亚', x: 302, y: 266, sceneTint: 'rgba(70,60,80,0.18)', flavor: '比斯开铁与巴斯克水手。' },
  { id: 'porto', name: '波尔图', faction: '葡萄牙', x: 330, y: 302, sceneTint: 'rgba(40,90,80,0.16)', flavor: '酒与果干，几内亚消息的码头传闻地。' },
  { id: 'lisbon', name: '里斯本', faction: '葡萄牙', x: 316, y: 320, sceneTint: 'rgba(30,80,110,0.2)', flavor: '盐、果干与远方消息，探索船从这儿出海。' },
];

export function portById(id: PortId): PortDef {
  const p = PORTS.find((x) => x.id === id);
  if (!p) throw new Error('未知港口 ' + id);
  return p;
}

export interface GoodDef {
  id: string;
  name: string;
  unit: string;
  base: number; // 基准价，镑
  producers: PortId[]; // 产地，压价
  consumers: PortId[]; // 主销地，抬价
  weight: number; // 舱位件数
  note: string; // 出处档
}

export const GOODS: GoodDef[] = [
  { id: 'wool', name: '羊毛', unit: '袋', base: 5.0, producers: ['london', 'bristol', 'calais'], consumers: ['bruges', 'calais'], weight: 1, note: '基准价已核 C6；出口税三分之一镑已核' },
  { id: 'cloth', name: '呢绒', unit: '匹', base: 24.0, producers: ['bruges', 'bristol'], consumers: ['london', 'rouen', 'lisbon', 'porto'], weight: 1, note: '基准价已核 C6' },
  { id: 'wine', name: '葡萄酒', unit: '桶', base: 8.5, producers: ['bordeaux', 'larochelle', 'porto'], consumers: ['london', 'bruges', 'bristol'], weight: 1, note: '基准价已核 C6' },
  { id: 'salt', name: '盐', unit: '桶', base: 3.2, producers: ['larochelle', 'lisbon', 'porto'], consumers: ['bruges', 'london', 'bilbao'], weight: 1, note: '拉罗谢尔基准已核，占位盐价标推算' },
  { id: 'iron', name: '比斯开铁', unit: '捆', base: 6.0, producers: ['bilbao'], consumers: ['london', 'bruges', 'rouen'], weight: 2, note: '转引' },
  { id: 'grain', name: '粮食', unit: '袋', base: 2.5, producers: ['rouen'], consumers: ['bilbao', 'porto', 'lisbon'], weight: 1, note: '基准价与季节系数已核' },
  { id: 'woad', name: '菘蓝', unit: '担', base: 9.0, producers: ['rouen'], consumers: ['bruges', 'london'], weight: 1, note: '推算占位' },
  { id: 'wax', name: '蜂蜡', unit: '担', base: 12.0, producers: ['bristol', 'london'], consumers: ['bruges', 'lisbon'], weight: 1, note: '基准价已核 C6' },
  { id: 'linen', name: '亚麻布', unit: '匹', base: 7.0, producers: ['rouen', 'larochelle'], consumers: ['london', 'bristol'], weight: 1, note: '推算占位' },
  { id: 'leather', name: '皮革', unit: '捆', base: 6.0, producers: ['bristol', 'bilbao'], consumers: ['bruges', 'london'], weight: 1, note: '推算占位' },
  { id: 'butter', name: '黄油奶酪', unit: '箱', base: 4.0, producers: ['bristol'], consumers: ['london', 'rouen'], weight: 1, note: '基准价已核 C6' },
  { id: 'timber', name: '木材', unit: '方', base: 2.0, producers: ['rouen', 'bilbao'], consumers: ['london', 'calais', 'lisbon'], weight: 2, note: '推算占位' },
  { id: 'stockfish', name: '鳕鱼干', unit: '捆', base: 7.0, producers: ['calais'], consumers: ['bilbao', 'porto', 'lisbon'], weight: 1, note: '转引，经汉萨手进入' },
  { id: 'herring', name: '鲱鱼', unit: '桶', base: 3.0, producers: ['calais'], consumers: ['bordeaux', 'larochelle', 'bilbao'], weight: 1, note: '季节性已核，斋期之肉' },
  { id: 'fruit', name: '果干', unit: '箱', base: 10.0, producers: ['porto', 'lisbon'], consumers: ['london', 'bruges', 'bristol'], weight: 1, note: '转引' },
];

export function goodById(id: string): GoodDef {
  const g = GOODS.find((x) => x.id === id);
  if (!g) throw new Error('未知货物 ' + id);
  return g;
}

// 舱位：三级船况对应的舱位件数，升级费用在模拟核心里。
// 背景：舱位件数被模拟核心与事件条件两处读取，放世界表避免两边互相 import。
// 设计意图：只认结构形状不认 GameState，事件条件层不依赖模拟核心的模块。
// 约束：shipLevel 取 1 到 3；cargo 里缺货物的键按 0 计。
export const HOLD_CAP = [12, 18, 26];
export function holdCap(s: { shipLevel: number }): number { return HOLD_CAP[s.shipLevel - 1]; }
export function cargoUsed(s: { cargo: Record<string, number> }): number {
  return GOODS.reduce((n, g) => n + s.cargo[g.id], 0);
}

// 航路图：显式邻接，days 为批量推进天数，class 决定航行季口径
export interface Edge { a: PortId; b: PortId; days: number }
export const EDGES: Edge[] = [
  { a: 'bruges', b: 'london', days: 2 },
  { a: 'bruges', b: 'calais', days: 1 },
  { a: 'bruges', b: 'rouen', days: 2 },
  { a: 'calais', b: 'london', days: 1 },
  { a: 'london', b: 'bristol', days: 2 },
  { a: 'london', b: 'rouen', days: 2 },
  { a: 'rouen', b: 'larochelle', days: 3 },
  { a: 'rouen', b: 'bordeaux', days: 3 },
  { a: 'larochelle', b: 'bordeaux', days: 1 },
  { a: 'bordeaux', b: 'bilbao', days: 2 },
  { a: 'bilbao', b: 'porto', days: 3 },
  { a: 'porto', b: 'lisbon', days: 1 },
  { a: 'bristol', b: 'larochelle', days: 4 },
  { a: 'bristol', b: 'bilbao', days: 5 },
  { a: 'bordeaux', b: 'lisbon', days: 6 },
];

const NORTHERN: PortId[] = ['bruges', 'london', 'calais', 'bristol', 'rouen'];

function edgeDays(a: PortId, b: PortId): number {
  const e = EDGES.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  return e ? e.days : -1;
}

// 最短航路：Dijkstra，返回途经港序列
export function routePath(from: PortId, to: PortId): PortId[] {
  const dist = new Map<PortId, number>();
  const prev = new Map<PortId, PortId | null>();
  for (const p of PORTS) dist.set(p.id, Infinity);
  dist.set(from, 0);
  prev.set(from, null);
  const open = new Set<PortId>(PORTS.map((p) => p.id));
  while (open.size) {
    let cur: PortId | null = null;
    let cd = Infinity;
    for (const p of open) { const d = dist.get(p)!; if (d < cd) { cd = d; cur = p; } }
    if (cur === null || cur === to) break;
    open.delete(cur);
    for (const p of PORTS) {
      if (!open.has(p.id)) continue;
      const d = edgeDays(cur, p.id);
      if (d < 0) continue;
      const nd = cd + d;
      if (nd < dist.get(p.id)!) { dist.set(p.id, nd); prev.set(p.id, cur); }
    }
  }
  const path: PortId[] = [];
  let cur: PortId | null = to;
  while (cur) { path.unshift(cur); cur = prev.get(cur) ?? null; }
  if (path[0] !== from) throw new Error('无航路 ' + from + ' 到 ' + to);
  return path;
}

export function routeDays(from: PortId, to: PortId): number {
  const path = routePath(from, to);
  let total = 0;
  for (let i = 0; i + 1 < path.length; i++) total += edgeDays(path[i], path[i + 1]);
  return total;
}

// 航行季：仅北方港之间的航线执行北海西线 5 月 3 日到 9 月 14 日，已核 Kreem 2011 p.122；
// 涉及南方港的航线全年可航，冬季风暴概率加倍，为设计假设。
export function seasonStrict(a: PortId, b: PortId): boolean {
  return NORTHERN.includes(a) && NORTHERN.includes(b);
}

export function routeOpen(d: CalDate, a: PortId, b: PortId): boolean {
  if (!seasonStrict(a, b)) return true;
  const md = d.month * 100 + d.day;
  return md >= 503 && md <= 914;
}

// 封航期绕行外线的额外天数：北方段冬季改走外海避开封港与近岸浮冰，幅度推算。
export const WINTER_DETOUR_DAYS = 2;

export interface LegPlan { a: PortId; b: PortId; days: number; closed: boolean }

// 航路计划：按出发日逐段判定封航，封航的北方段改走外线并多花 WINTER_DETOUR_DAYS 天。
// 背景：出港要按实际天数备口粮，界面要显示真实天数；只看晴好季直线天数会少算绕行。
// 设计意图：封航判定取「船到这一段那天」而非出发日，航程跨开航日或封航日时不多绕也不漏绕。
// 约束：各段 days 之和即实际航行天数；routeDays 仍是晴好季直线天数，口径不变。
export function planRoute(day: number, from: PortId, to: PortId): LegPlan[] {
  const path = routePath(from, to);
  const legs: LegPlan[] = [];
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

// 汇票：首版只做伦敦、布鲁日、波尔多、里斯本四城之间的代理转账（PRD 4.4）。
// 到期天数：伦敦线出票后 30 天与 90 天并存已核（h04 C10-3，未载对手城）；布鲁日—巴塞罗那见票后 30 天、
// 邮程 11 到 48 天已核但不在本海域。本海域其余各线按航路天数内插邮程、见票后 30 天，全部标推算。
export const BILL_PORTS: PortId[] = ['london', 'bruges', 'bordeaux', 'lisbon'];
const BILL_TERMS: Record<string, number> = {
  'bruges|london': 30,
  'lisbon|london': 90,
  'bordeaux|london': 60,
  'bordeaux|bruges': 35,
  'bruges|lisbon': 41,
  'bordeaux|lisbon': 36,
};

// 汇票到期天数：四城之外的航线不开票，调用方须先确认两港都在 BILL_PORTS。
export function billDays(from: PortId, to: PortId): number {
  const key = [from, to].sort().join('|');
  const days = BILL_TERMS[key];
  if (days === undefined) throw new Error('这条线不开汇票 ' + from + ' 到 ' + to);
  return days;
}

// 消化深度：产地压价与本地几乎不消化，主销地大盘，中转港中等
export function depthFor(goodId: string, port: PortId): { cap: number; regen: number } {
  const g = goodById(goodId);
  if (g.producers.includes(port)) return { cap: 4, regen: 1 };
  if (g.consumers.includes(port)) {
    const far = g.consumers.indexOf(port) === 0 ? 30 : 20;
    return { cap: far, regen: Math.max(2, Math.round(far / 6)) };
  }
  return { cap: 10, regen: 2 };
}

// 进口税：英格兰 5% 磅税口径转引，其余推算；羊毛离开英格兰每袋三分之一镑已核
export function importRate(port: PortId): number {
  switch (port) {
    case 'london': case 'bristol': case 'calais': return 0.05;
    case 'bruges': return 0.02;
    case 'rouen': case 'bordeaux': case 'larochelle': return 0.03;
    case 'bilbao': return 0.02;
    case 'porto': case 'lisbon': return 0.02;
  }
}

export const WOOL_DEPART_ENGLAND = 1 / 3; // 已核：6 先令 8 便士
export const isEngland = (p: PortId) => p === 'london' || p === 'bristol' || p === 'calais';
