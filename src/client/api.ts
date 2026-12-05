// 显式接口：AI 玩家与无头测试共用，按 agent-api.md 的签名包一层。
// 背景：首版把带 s 首参的原始函数直接挂上 window.__game，调用方按文档签名调用会拿字符串当状态用。
// 设计意图：动作函数只接业务参数，状态由闭包里的取值函数现取；state() 返回深拷贝，调用方改不到内部状态。
// 约束：每个动作之后调用 onChange 重绘；newGame 会替换状态对象，所以必须每次现取而不是缓存。

import {
  newGame, buy, sell, sailTo, endDay, answerCard, takeLoan, repayLoan, hireAgent, remit, upgradeShip, buyReprisal,
  deposit, draw, takePartner, priceOf, quotesFor, netWorth,
} from '../sim/game.ts';
import type { GameState, VoyageReport, PartnerSettlement } from '../sim/game.ts';
import type { PortId } from '../sim/world.ts';

export interface GameApi {
  state(): GameState;
  newGame(seed?: string): GameState;
  buy(port: PortId, goodId: string, choice: number): { qty: number; spent: number };
  sell(port: PortId, goodId: string): { qty: number; accepted: number; revenue: number };
  sailTo(dest: PortId): VoyageReport;
  endDay(): PartnerSettlement | null;
  answerCard(cardId: string, optionIdx: number): string;
  takeLoan(amount: number): boolean;
  repayLoan(): number;
  hireAgent(port: PortId): boolean;
  remit(from: PortId, to: PortId, amount: number): number;
  upgradeShip(): boolean;
  buyReprisal(): boolean;
  deposit(amount: number): boolean;
  draw(amount: number): boolean;
  takePartner(kind: 'single' | 'bilateral'): number;
  priceOf(port: PortId, goodId: string): number;
  quotesFor(port: PortId, goodId: string): { qty: number; unitPrice: number; total: number }[];
  netWorth(): number;
}

// 取值、换局、重绘三件事都由调用方给，浏览器与 Node 测试共用同一份。
export function makeGameApi(get: () => GameState, set: (s: GameState) => void, onChange: () => void): GameApi {
  const act = <T>(fn: (s: GameState) => T): T => {
    const out = fn(get());
    onChange();
    return out;
  };
  return {
    state: () => structuredClone(get()),
    newGame: (seed) => {
      const s = newGame(seed ?? get().seed);
      set(s);
      onChange();
      return structuredClone(s);
    },
    buy: (port, goodId, choice) => act((s) => buy(s, port, goodId, choice)),
    sell: (port, goodId) => act((s) => sell(s, port, goodId)),
    sailTo: (dest) => act((s) => sailTo(s, dest)),
    endDay: () => act((s) => endDay(s)),
    answerCard: (cardId, optionIdx) => act((s) => answerCard(s, cardId, optionIdx)),
    takeLoan: (amount) => act((s) => takeLoan(s, amount)),
    repayLoan: () => act((s) => repayLoan(s)),
    hireAgent: (port) => act((s) => hireAgent(s, port)),
    remit: (from, to, amount) => act((s) => remit(s, from, to, amount)),
    upgradeShip: () => act((s) => upgradeShip(s)),
    buyReprisal: () => act((s) => buyReprisal(s)),
    deposit: (amount) => act((s) => deposit(s, amount)),
    draw: (amount) => act((s) => draw(s, amount)),
    takePartner: (kind) => act((s) => takePartner(s, kind)),
    priceOf: (port, goodId) => priceOf(get(), port, goodId),
    quotesFor: (port, goodId) => quotesFor(get(), port, goodId),
    netWorth: () => netWorth(get()),
  };
}
