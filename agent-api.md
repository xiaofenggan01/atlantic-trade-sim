# AI 玩家接口 v0（草案实现说明）

浏览器内暴露 `window.__game`，与界面共用同一模拟核心与同一规则，人类与 AI 无差异。

- `state()` 返回完整 GameState（含 day、cash、port、cargo、prices、morale、food、debt、warActive、pendingCards 等）。
- `buy(port, goodId, choice)`、`sell(port, goodId)`、`sailTo(dest)`、`endDay()`：动作四件套；`sailTo` 返回 VoyageReport，航程中产生的卡片落在 `state().pendingCards`。
- `answerCard(cardId, optionIdx)` 应答事件卡，先答先清。
- `takeLoan(amount)`、`repayLoan()`、`hireAgent(port)`、`remit(from,to,amount)`、`upgradeShip()`、`buyReprisal()`：金融动作。
- `priceOf(port, goodId)`、`quotesFor(port, goodId)`、`netWorth()`：读取。
- `newGame(seed?)`：同一种子同操作序列必得同终局（跨引擎一致性依赖内核七条补丁）。

限流与安全闸门：动作即函数调用，暂无服务端；接入远端大模型时按 r2-H1 的 v0 规格包一层 HTTP。观察 token 量级：state 全量 JSON 约三 KB。
