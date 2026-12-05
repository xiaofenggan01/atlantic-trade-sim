// 事件卡 v2：数据驱动，条件是非图灵完备的白名单表达式，效果是白名单字段。
// 卡片改编自 r2-F2 卡池草案，按大西洋 1469 到 1477 的世界与已核史实裁剪，史实出处随卡标注。

import { dayToDate } from '../kernel/clock.ts';
import type { GameState } from './game.ts';
import { portById, goodById, PORTS, cargoUsed, holdCap } from './world.ts';

export interface CardOption {
  label: string;
  effect: { cash?: number; morale?: number; food?: number; debt?: number; shock?: { port: string; good: string; amt: number }; loseCargoPct?: number; loseCashPct?: number; reprisal?: boolean; agent?: 'self' };
  log: string;
}

export interface Card {
  id: string;
  pool: 'SEA' | 'PORT' | 'MKT' | 'WAR';
  name: string;
  priority: number; // 大者优先
  cooldown: number; // 天
  once?: boolean;
  cond: string; // 白名单表达式，作用于状态上下文
  text: string;
  options: CardOption[];
}

export interface Ctx { [k: string]: number | string }

// 白名单表达式求值：数字、状态字段、比较与逻辑、括号。无赋值无函数，非图灵完备。
export function evalCond(expr: string, ctx: Ctx): boolean {
  const tokens = expr.match(/&&|\|\||<=|>=|===|!=|<|>|\(|\)|\d+(?:\.\d+)?|[A-Za-z_][A-Za-z_0-9]*/g);
  if (!tokens) return false;
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const val = (): number => {
    const t = next();
    if (t === '(') { const v = or(); next(); return v; }
    if (t === '!') return val() ? 0 : 1;
    if (/^\d/.test(t)) return parseFloat(t);
    const v = ctx[t];
    if (v === undefined) throw new Error('未知字段 ' + t);
    return typeof v === 'number' ? v : 0;
  };
  const cmp = (): number => {
    const a = val();
    const t = peek();
    if (t && ['<', '>', '<=', '>=', '===', '!='].includes(t)) {
      next();
      const b = val();
      if (t === '<') return a < b ? 1 : 0;
      if (t === '>') return a > b ? 1 : 0;
      if (t === '<=') return a <= b ? 1 : 0;
      if (t === '>=') return a >= b ? 1 : 0;
      if (t === '===') return a === b ? 1 : 0;
      return a !== b ? 1 : 0;
    }
    return a;
  };
  const and = (): number => { let v = cmp(); while (peek() === '&&') { next(); v = (v && cmp()) ? 1 : 0; } return v; };
  const or = (): number => { let v = and(); while (peek() === '||') { next(); v = (v || and()) ? 1 : 0; } return v; };
  const r = or();
  if (i !== tokens.length) throw new Error('条件解析未收尾 ' + expr);
  return r === 1;
}

// 出口函数：把状态映射为卡片可见的字段
export function cardCtx(s: GameState): Ctx {
  const d = dayToDate(s.day);
  const other = PORTS.find((p) => p.id !== s.port)!.id;
  return {
    year: d.year, month: d.month, mday: d.day,
    port: s.port as unknown as number,
    cash: s.cash, food: s.food, morale: s.morale, crew: s.crew,
    hold: cargoUsed(s), holdMax: holdCap(s),
    debt: s.debt, shipLevel: s.shipLevel, agents: Object.keys(s.agents).length,
    war: s.warActive ? 1 : 0,
    reprisal: s.reprisal ? 1 : 0,
    seasonOpen: s.seasonOpen ? 1 : 0,
    atWarRoute: s.atWarRoute ? 1 : 0,
    portIsEngland: ['london', 'bristol', 'calais'].includes(s.port as string) ? 1 : 0,
    dummy: other.length,
  };
}

export const CARDS: Card[] = [
  // ---------- 海上池 ----------
  { id: 'S01', pool: 'SEA', name: '开航等风', priority: 80, cooldown: 30,
    cond: 'seasonOpen === 1',
    text: '出了河口风就停了，帆像块抹布。船长说逆风天硬走柯克船只能漂。',
    options: [
      { label: '滞港等风', effect: {}, log: '等了一天风，水手们赌了三把骰子。' },
      { label: '摇橹硬走', effect: { morale: -6 }, log: '摇了半天橹，人人一胳膊酸，好在船动了。' },
    ] },
  { id: 'S03', pool: 'SEA', name: '风暴压舱', priority: 95, cooldown: 25,
    cond: 'atWarRoute === 0',
    text: '云压得比桅杆还低，浪头从前桅上打过来。船长吼着要抛货。',
    options: [
      { label: '抛货保船', effect: { loseCargoPct: 0.2, morale: -5 }, log: '抛了货，船轻了，人和账都重了。' },
      { label: '硬顶', effect: { loseCargoPct: 0.35, morale: -10 }, log: '硬顶过去了，舱里泡了半舱水。' },
    ] },
  { id: 'S04', pool: 'SEA', name: '浅滩测深', priority: 60, cooldown: 20,
    cond: 'seasonOpen === 1',
    text: '测深锤报出来的数一锤比一锤浅，水底是沙。',
    options: [
      { label: '绕外线', effect: {}, log: '多绕了半天的外线，沙嘴甩在了身后。' },
      { label: '抄近道', effect: { loseCargoPct: 0.08, morale: -3 }, log: '近道是抄了，龙骨也蹭了。' },
    ] },
  { id: 'S06', pool: 'SEA', name: '共同海损', priority: 90, cooldown: 40,
    cond: 'hold >= 6',
    text: '船漏得比舀得快。船长按奥列隆的老规矩，请货主们到甲板上摊牌：抛谁的货，大家按货值摊账。',
    options: [
      { label: '按老规矩摊账', effect: { loseCargoPct: 0.12 }, log: '按货值摊了账，没人红脸，账簿上多了一页海损记销。' },
      { label: '独担全损', effect: { loseCargoPct: 0.12, cash: -8 }, log: '你独担了这笔，货主们记住了你。' },
    ] },
  { id: 'S09', pool: 'SEA', name: '船底漏水', priority: 85, cooldown: 30,
    cond: 'shipLevel === 1',
    text: '船蛆这两年没消停过，老柯克的船底又在渗水。',
    options: [
      { label: '每日两班舀水', effect: { morale: -4 }, log: '两班人轮着舀，一路舀到了港。' },
      { label: '靠岸补漏', effect: { cash: -12 }, log: '拖上滩涂，捻缝匠敲了两天。' },
    ] },
  { id: 'S13', pool: 'SEA', name: '伙食告急', priority: 70, cooldown: 30,
    cond: 'food <= 6',
    text: '桶里的饼干屑比钱柜里的便士还少，水手盯着你。',
    options: [
      { label: '杀了船上的活畜', effect: { morale: -2, food: 6 }, log: '宰了那头羊，全船吃了一顿热的。' },
      { label: '减半配给', effect: { morale: -9 }, log: '减了配给，没人说话，但都记着。' },
    ] },
  { id: 'S15', pool: 'SEA', name: '水手哗闹', priority: 88, cooldown: 45,
    cond: 'morale <= 40',
    text: '锚缆边聚了一圈人，领头的把刀拍在木桶上，问工资什么时候结。',
    options: [
      { label: '当场结清欠饷', effect: { cash: -10, morale: 12 }, log: '翻出钱袋当场结了饷，人散了。' },
      { label: '许诺到港再结', effect: { morale: 4 }, log: '许了愿，人心未必稳，但先走完了这段。' },
    ] },
  { id: 'W01', pool: 'WAR', name: '海峡私掠船', priority: 96, cooldown: 25,
    cond: 'war === 1 && atWarRoute === 1',
    text: '一条挂了私掠证的船横在船头前，对方船长喊话说这是英汉战争的年月，货要么留下，要么人留下。',
    options: [
      { label: '交出两成货与钱柜', effect: { loseCargoPct: 0.2, loseCashPct: 0.2 }, log: '割了两成货和钱柜，船放行了，账簿上记作战争捐。' },
      { label: '出示报复状', effect: { morale: 5 }, log: '报复状一亮，对方让开了水路。行会没白收那笔钱。' },
      { label: '硬闯，货与钱柜各丢四成', effect: { loseCargoPct: 0.4, loseCashPct: 0.4, morale: -12 }, log: '硬闯，货被截了小半，钱柜也见了底，两个人挂了彩。' },
    ] },
  { id: 'W02', pool: 'WAR', name: '海上遇到落单的汉萨商船', priority: 92, cooldown: 35,
    cond: 'war === 1 && reprisal === 1',
    text: '瞭望手报：一条落单的汉萨商船，吃水深，帆面旧。你手里有报复状，按规矩可以拿它。',
    options: [
      { label: '拿下它', effect: { cash: 45 }, log: '按报复状规矩拿下了船货，入了账。这钱来路是行会盖章的。' },
      { label: '放行', effect: { morale: 3 }, log: '放行了。船尾有人朝你挥了挥帽子。' },
    ] },
  { id: 'S18', pool: 'SEA', name: '海豚引路', priority: 40, cooldown: 60,
    cond: 'morale >= 60',
    text: '一群海豚贴着船头游了很久，老水手说这是好兆头。',
    options: [
      { label: '分酒庆贺', effect: { cash: -3, morale: 8 }, log: '开了一桶酒，全船都信这趟稳了。' },
      { label: '记进航海志', effect: {}, log: '航海志里添了一笔，孩子们会爱听的。' },
    ] },
  // ---------- 港口池 ----------
  { id: 'P10', pool: 'PORT', name: '客栈里的大单', priority: 82, cooldown: 40,
    cond: 'cash >= 40',
    text: '客栈掌柜递来一单公证过的大生意：货主预付定金，只是行会要抽一道公证钱。',
    options: [
      { label: '接公证大单', effect: { cash: 25 }, log: '付了公证钱，接了单，契据收进账簿夹。' },
      { label: '不接', effect: {}, log: '推了。掌柜耸耸肩，转头问别人。' },
    ] },
  { id: 'P12', pool: 'PORT', name: '上船前的采买单', priority: 66, cooldown: 25,
    cond: 'food <= 10',
    text: '管伙食的把单子递上来：饼干、咸肉、洋葱，还有一笼活鸡。',
    options: [
      { label: '足量采买', effect: { cash: -14, food: 12, morale: 5 }, log: '单子照单全收，连活鸡都提上了船。' },
      { label: '只买一半', effect: { cash: -7, food: 6 }, log: '省了一半，水手看了一眼单子没说话。' },
    ] },
  { id: 'P13', pool: 'PORT', name: '出港检修单', priority: 84, cooldown: 30,
    cond: 'shipLevel === 1',
    text: '捻缝匠绕着船底走了一圈，敲了三处，说这几处的苔藓和蛀眼不补，海上见。',
    options: [
      { label: '全修', effect: { cash: -18 }, log: '全修了，捻缝匠拍着船帮说这船能再跑十年。' },
      { label: '补漏', effect: { cash: -8, morale: -2 }, log: '补了最要紧的两处，捻缝匠摇了摇头。' },
    ] },
  { id: 'P14', pool: 'PORT', name: '老丈人的口袋', priority: 98, cooldown: 0, once: true,
    cond: 'cash <= 12',
    text: '老丈人把一个旧皮袋放在桌上，说这是陪嫁里最后一点体己，拿去翻本，别让人知道。',
    options: [
      { label: '收下', effect: { cash: 60 }, log: '收了。这笔钱记在私账，不入账簿。' },
      { label: '不收', effect: { morale: 10 }, log: '推回去了。老人拍了拍你的肩。' },
    ] },
  { id: 'P20', pool: 'PORT', name: '行会抽检', priority: 78, cooldown: 45,
    cond: 'hold >= 4',
    text: '行会的秤吏带着两个伙计上了码头，说要抽验新到的货。',
    options: [
      { label: '照章抽验', effect: { cash: -5 }, log: '抽了三件，付了验讫钱，货上贴了行会封条。' },
      { label: '请酒通融', effect: { cash: -8, morale: 2 }, log: '酒过三巡，秤吏盖了章，什么也没抽。' },
    ] },
  { id: 'P21', pool: 'PORT', name: '集市日', priority: 55, cooldown: 20,
    cond: 'seasonOpen === 1',
    text: '正逢集市，码头街上人挤人，货栈门口的秤排到了街角。',
    options: [
      { label: '趁人多出货', effect: { shock: { port: 'self', good: 'all', amt: 0.08 } }, log: '趁势出了些货，价钱比平日好看。' },
      { label: '避开人潮', effect: {}, log: '避开了人潮，也避开了好价。' },
    ] },
  { id: 'P22', pool: 'PORT', name: '教堂的施舍单', priority: 50, cooldown: 60,
    cond: 'cash >= 60',
    text: '堂区执事送来施舍单：本港遭了火，教会为无告人家募钱，名录会刻在堂前石上。',
    options: [
      { label: '捐十镑', effect: { cash: -10, morale: 8 }, log: '捐了。执事说石匠会补一行你的名字。' },
      { label: '婉拒', effect: {}, log: '合掌送走了执事。' },
    ] },
  { id: 'P23', pool: 'PORT', name: '代理人的邀约', priority: 72, cooldown: 0,
    cond: 'cash >= 150 && agents < 3',
    text: '一位账房先生求见，自称熟谙本港行情与钱庄门路，愿做你的常住代理，只求一份安家钱。',
    options: [
      { label: '聘下代理', effect: { cash: -150, agent: 'self' }, log: '聘下了。他递来本港的行情抄本，钱庄的门也开了。' },
      { label: '婉拒', effect: {}, log: '婉拒了。账房先生鞠了一躬，去了别的商行。' },
    ] },
  // ---------- 行情池 ----------
  { id: 'M01', pool: 'MKT', name: '1469　几内亚特许', priority: 60, cooldown: 0, once: true,
    cond: 'year === 1469 && month >= 6',
    text: '码头传闻：葡萄牙王室把几内亚海岸的贸易特许包给了里斯本的商人团，果干与金砂的价要动了。',
    options: [
      { label: '记下这条消息', effect: { shock: { port: 'lisbon', good: 'fruit', amt: 0.15 } }, log: '记下了。里斯本的果干价先动了。' },
    ] },
  { id: 'M02', pool: 'MKT', name: '1470　王权中断', priority: 88, cooldown: 0, once: true,
    cond: 'year === 1470 && month >= 9',
    text: '伦敦来的信说国王换了人，海峡上私掠船见船就问旗号。呢绒没人敢接，羊毛压在仓里。',
    options: [
      { label: '读信', effect: { shock: { port: 'london', good: 'cloth', amt: -0.18 } }, log: '海峡乱了半年，伦敦的呢绒价塌了一截。' },
    ] },
  { id: 'M03', pool: 'MKT', name: '1472　停战的传闻', priority: 70, cooldown: 0, once: true,
    cond: 'year === 1472 && month >= 6 && war === 1',
    text: '酒馆里有人赌咒说汉萨的使团已在路上，仗打不完了。商人们开始提前囤羊毛。',
    options: [
      { label: '囤一批羊毛', effect: { shock: { port: 'london', good: 'wool', amt: 0.12 } }, log: '羊毛价被囤上去了一截，你搭了半程。' },
      { label: '不信传闻', effect: {}, log: '不信传闻的人后来多花了钱。' },
    ] },
  { id: 'M04', pool: 'MKT', name: '1474　乌得勒支条约', priority: 99, cooldown: 0, once: true,
    cond: 'year === 1474 && month >= 6',
    text: '条约签了。汉萨的特权连本带利全回来了，伦敦钢院的产权白纸黑字。海峡上的私掠船一夜之间成了商船。',
    options: [
      { label: '庆祝和平', effect: { morale: 10, shock: { port: 'london', good: 'cloth', amt: 0.1 } }, log: '钟声响了一夜。物价松了口气，账簿翻开了新页。' },
    ] },
  { id: 'M05', pool: 'MKT', name: '1474　卡斯蒂利亚的王位', priority: 80, cooldown: 0, once: true,
    cond: 'year === 1474 && month >= 12',
    text: '毕尔巴鄂的港务官换了人，新王后的印信还没到，铁的税单先乱了。商人都在观望。',
    options: [
      { label: '观望', effect: { shock: { port: 'bilbao', good: 'iron', amt: -0.12 } }, log: '观望是对的，铁价先跌后稳。' },
      { label: '趁乱收铁', effect: { shock: { port: 'bilbao', good: 'iron', amt: 0.18 } }, log: '你收了一批铁，赌新王后整理税制要半年。' },
    ] },
  { id: 'M06', pool: 'MKT', name: '1477　勃艮第解体', priority: 99, cooldown: 0, once: true,
    cond: 'year === 1477 && month >= 1',
    text: '南锡的消息传到布鲁日：大胆查理战死了，公国要散架。呢绒行会的老人坐在门槛上没说话。',
    options: [
      { label: '读报', effect: { shock: { port: 'bruges', good: 'cloth', amt: 0.3 } }, log: '呢绒价一夜冲天，之后是漫长的萧条。时代翻页了。' },
    ] },
];

// 市集日之类把 shock 打到自己港与全货，特殊处理
export function applyShock(s: GameState, shock: { port: string; good: string; amt: number }): void {
  const targets = shock.port === 'self' ? [s.port] : [shock.port as import('./world.ts').PortId];
  for (const p of targets) {
    for (const g of PORTS.length ? Object.keys(s.prices[p]) : []) {
      if (shock.good !== 'all' && g !== shock.good) continue;
      const st = s.prices[p][g];
      st.pressure = Math.max(-0.6, Math.min(0.6, st.pressure + shock.amt));
    }
  }
  void goodById;
}
