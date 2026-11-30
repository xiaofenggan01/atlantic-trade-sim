// 内核时钟：固定步长，一个 tick 一天。纪元 1469 年 3 月 22 日，即已核航行季的圣彼得宝座日开航。
// 日期换算只走 UTC，整型输入跨引擎结果一致；禁用本地时间与 Date.now。

export const EPOCH_MS = Date.UTC(1469, 2, 22);
export const MS_PER_DAY = 86400000;

export interface CalDate { year: number; month: number; day: number; weekday: number }

export function dayToDate(day: number): CalDate {
  const d = new Date(EPOCH_MS + day * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

// 北海西线航行季 5 月 3 日到 9 月 14 日，已核出处 Kreem 2011 p.122。
export function northSeaSeasonOpen(month: number, day: number): boolean {
  const md = month * 100 + day;
  return md >= 503 && md <= 914;
}

// 波罗的海航行季 2 月 22 日到 11 月 11 日，已核同一出处；本作海域不含波罗的海，留作海域 DLC 参考。
export function balticSeasonOpen(month: number, day: number): boolean {
  const md = month * 100 + day;
  return md >= 222 && md <= 1111;
}

// 海峡与比斯开冬季可航但风险加档，幅度为设计假设，见 PRD 4.2。
export function channelRiskSeason(month: number): boolean {
  return month >= 10 || month <= 2;
}
