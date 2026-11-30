// 分通道确定性随机数：xmur3 把种子字符串派生成 uint32，mulberry32 出数。
// 约束：状态是一个 uint32，可存档可恢复；全工程禁止 Math.random。

export interface Rng {
  next(): number; // [0,1) 浮点
  int(): number; // [0,2^32) 整数
  getState(): number;
  setState(s: number): void;
}

export function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

export function mulberry32(seed: number): Rng {
  let s = seed >>> 0;
  const step = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  return {
    next: () => step() / 4294967296,
    int: () => step(),
    getState: () => s,
    setState: (v: number) => { s = v >>> 0; },
  };
}

// 通道随机数：同一局种子下，market、weather、events 各走各的流，互不干扰。
export function makeChannelRng(seed: string, channel: string): Rng {
  return mulberry32(xmur3(seed + '::' + channel)());
}
