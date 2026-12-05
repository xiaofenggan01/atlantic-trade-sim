// 显式接口契约测试：按 agent-api.md 的签名调用，不带内部状态参数。
// 背景：首版把带 s 首参的原始函数直接挂上 window.__game，调用方按文档签名调用会拿字符串当状态用。
// 设计意图：只钉文档承诺的签名与「state() 给副本」，业务规则在 test_regression.ts 里测。
// 约束：makeGameApi 不碰 DOM，浏览器与 Node 共用同一份实现。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, netWorth } from '../src/sim/game.ts';
import { makeGameApi } from '../src/client/api.ts';
import type { GameState } from '../src/sim/game.ts';

test('缺陷 11a：显式接口按 agent-api.md 的签名工作，state() 给副本', () => {
  let s: GameState = newGame('reg-api');
  let redraws = 0;
  const api = makeGameApi(() => s, (n) => { s = n; }, () => { redraws++; });

  const st = api.state();
  st.cash = 9999;
  assert.equal(s.cash, 120, 'state() 不该让调用方改到内部状态');

  const r = api.buy('bruges', 'wool', 0);
  assert.ok(r.qty > 0 && r.spent > 0, '按文档签名买入应成交');
  assert.equal(api.state().cargo.wool, r.qty);
  assert.equal(typeof api.priceOf('london', 'cloth'), 'number');
  assert.equal(api.quotesFor('bruges', 'wool').length, 3);
  assert.equal(api.netWorth(), netWorth(s));

  const day = s.day;
  api.endDay();
  assert.equal(s.day, day + 1);

  assert.equal(api.takeLoan(80), true);
  assert.equal(api.repayLoan(), 104);

  const rep = api.sailTo('london');
  assert.equal(rep.to, 'london');
  assert.equal(s.port, 'london');
  assert.equal(api.sell('london', 'wool').qty, r.qty);

  assert.equal(api.newGame('reg-api-2').seed, 'reg-api-2');
  assert.equal(s.seed, 'reg-api-2', 'newGame 应替换内部状态');
  assert.ok(redraws > 0, '动作后应触发重绘');
});
