// 确定性自测：同种子两遍跑出同一哈希，换种子哈希必不同。
// 哈希用 FNV-1a，只喂整数；所有影响状态的浮点运算都过 fr 与 F 包装。

import { makeChannelRng } from './rng.ts';
import { fr, F } from './fp.ts';

const STEPS = 30000;

function run(seed: string): { hash: number; price: number; events: number } {
  const market = makeChannelRng(seed, 'market');
  const weather = makeChannelRng(seed, 'weather');
  const events = makeChannelRng(seed, 'events');
  let price = 100;
  let noise = 0;
  let eventCount = 0;
  let h = 0x811c9dc5 | 0;
  const feed = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619) | 0; };

  for (let day = 1; day <= STEPS; day++) {
    price = fr.mul(price, fr.add(1, fr.mul(market.next() - 0.5, 0.02)));
    if (price < 50) price = fr.mul(price, 1.25);
    if (price > 400) price = fr.mul(price, 0.9);
    if (F.sqrt(price) < 9) price = fr.mul(price, 1.1);
    noise = fr.add(fr.mul(noise, 0.9), fr.mul(weather.next(), 0.1));
    if (events.next() < 0.002) {
      eventCount++;
      price = fr.mul(price, fr.add(1, fr.mul(Math.abs(F.log(fr.add(price, 1))), 0.05)));
    }
    if (day % 64 === 0) {
      feed(Math.round(fr.mul(price, 100)) | 0);
      feed(Math.round(fr.mul(noise, 1000)) | 0);
      feed(eventCount);
      feed(Math.round(fr.mul(F.sin(fr.div(day, 58)), 1000)) | 0);
    }
  }
  feed(Math.round(fr.mul(price, 100)) | 0);
  return { hash: h >>> 0, price, events: eventCount };
}

const a = run('1469-bruges');
const b = run('1469-bruges');
const c = run('1469-lisbon');
const same = a.hash === b.hash && a.price === b.price && a.events === b.events;
const differ = c.hash !== a.hash;
console.log('同种子两遍：', a.hash.toString(16), b.hash.toString(16), same ? '一致' : '分叉');
console.log('末价', a.price, '事件数', a.events);
console.log('换种子：', c.hash.toString(16), differ ? '不同，正常' : '相同，异常');
if (same && differ) {
  console.log('自测通过');
} else {
  console.log('自测不通过');
  process.exitCode = 1;
}
