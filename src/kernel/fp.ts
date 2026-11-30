// 定点化浮点包装。经营数值每步过 Math.fround；超越函数一律走本文件的安全包装。
// 依据第二轮确定性实验的七条补丁：NaN 载荷跨引擎不同且穿透 fround，
// asin、acos、log、log2、log1p、acosh、atanh 七个函数需要定义域检查，域外直接返回字面 NaN。

export const fr = {
  add: (a: number, b: number): number => Math.fround(a + b),
  sub: (a: number, b: number): number => Math.fround(a - b),
  mul: (a: number, b: number): number => Math.fround(a * b),
  div: (a: number, b: number): number => Math.fround(a / b),
};

function guarded(fn: (x: number) => number, ok: (x: number) => boolean) {
  return (x: number): number => (ok(x) ? Math.fround(fn(x)) : NaN);
}

function wrapped(fn: (...xs: number[]) => number) {
  return (...xs: number[]): number => Math.fround(fn(...xs));
}

const closed01 = (x: number) => x >= -1 && x <= 1;
const positive = (x: number) => x > 0;
const aboveMinusOne = (x: number) => x > -1;
const atLeastOne = (x: number) => x >= 1;
const open01 = (x: number) => x > -1 && x < 1;

export const F = {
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
  atanh: guarded(Math.atanh, open01),
};
