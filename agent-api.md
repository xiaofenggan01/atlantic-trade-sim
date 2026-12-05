# AI 玩家接口 v0（实现说明）

浏览器内暴露 `window.__game`，与界面共用同一模拟核心与同一规则，人类与 AI 无差异。调用方不传内部状态，实现见 `src/client/api.ts`。

- `state()` 返回完整 GameState 的深拷贝，含 day、cash、port、cargo、prices、morale、food、debt、warActive、pendingCards、agentCash、bills、partner 等。改副本不影响牌局。
- `buy(port, goodId, choice)`、`sell(port, goodId)`、`sailTo(dest)`、`endDay()`：动作四件套。`sailTo` 返回 VoyageReport，航程中产生的卡片落在 `state().pendingCards`。`endDay` 返回当日触发的康孟达到期结算，没有则返回 null。
- `answerCard(cardId, optionIdx)` 应答事件卡，先答先清。
- `takeLoan(amount)`、`repayLoan()`、`hireAgent(port)`、`remit(from, to, amount)`、`upgradeShip()`、`buyReprisal()`、`deposit(amount)`、`draw(amount)`、`takePartner(kind)`：金融动作，`kind` 取 `single` 或 `bilateral`。
- `priceOf(port, goodId)`、`quotesFor(port, goodId)`、`netWorth()`：读取。
- `newGame(seed?)`：同一种子同操作序列必得同终局，跨引擎一致性依赖内核七条补丁。

## 现金、代理存款与汇票

- 手头现金 `cash` 在船上；`agentCash` 是各港代理账上的存款；`bills` 是在途汇票。
- `deposit` 与 `draw` 只在本港有代理时可用，在手头现金与本港代理账之间划转，不收费。
- `remit` 把 from 港代理账上的钱拨到 to 港代理账。两端都须有代理，只走伦敦、布鲁日、波尔多、里斯本四城。扣 2% 汇水，到期日才入账，金额不得超过 from 港余额。
- 买货、还贷与本港付款先动手头现金，不够再从本港代理账取。
- 船上的现金在风暴抛货时落水一成，被私掠时按选项抽两到四成。代理账上的存款与在途汇票不受影响。
- `netWorth()` 等于手头现金加代理存款加在途汇票加舱货估值减债务。

## 康孟达

- `takePartner('single')`：本港坐商出全资，上限为行商当前净身家且不超过 200 镑；盈利坐商分四分之三，亏损坐商独担。
- `takePartner('bilateral')`：行商出至多 100 镑，坐商出两倍；利润对半，亏损按出资比例。
- 一契一航。返航到出资港自动结算，现金不够先在本港卖货，只卖补足缺口所需的件数，仍不够记入债务。180 天到期仍未返航，到港即清算。签契后一直不出港，到期当日在港内清算。

限流与安全闸门：动作即函数调用，暂无服务端；接入远端大模型时按 r2-H1 的 v0 规格包一层 HTTP。观察 token 量级：state 全量 JSON 约三 KB。
