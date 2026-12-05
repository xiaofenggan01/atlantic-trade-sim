// 浏览器冒烟测试：真页面真点击，验界面层三件事——显式接口可用、航程结束弹出途中事件卡、账房能操作新金融动作。
// 背景：缺陷 10 与 11 在客户端，Node 里没有 DOM 验不了；用无头 Chrome 走一遍真实交互。
// 设计意图：零依赖，直接说 Chrome DevTools 协议；开发服务器与 Chrome 都由本文件起停，跑完即清理。
// 约束：找不到 Chrome 时跳过并以 0 退出；端口在 8000 到 9000 之间随机取空闲的。
// 用法：npm run test:client（先打包 dist 再跑）。

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

if (!existsSync(CHROME)) {
  console.log('跳过：未找到 Google Chrome，浏览器冒烟测试未运行。');
  process.exit(0);
}

function freePort() {
  return new Promise((resolve) => {
    const port = 8000 + Math.floor(Math.random() * 1001);
    const srv = createServer();
    srv.once('error', () => resolve(freePort()));
    srv.once('listening', () => srv.close(() => resolve(port)));
    srv.listen(port, '127.0.0.1');
  });
}

function waitLine(proc, stream, re, ms = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('等待超时 ' + re)); }, ms);
    const onData = (buf) => {
      const m = re.exec(String(buf));
      if (m) { clearTimeout(timer); cleanup(); resolve(m); }
    };
    const onExit = (code) => { clearTimeout(timer); cleanup(); reject(new Error('进程提前退出，退出码 ' + code)); };
    const cleanup = () => { proc[stream].off('data', onData); proc.off('exit', onExit); };
    proc[stream].on('data', onData);
    proc.on('exit', onExit);
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.waiters = [];
    this.errors = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        this.errors.push(d.exception?.description ?? d.text);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
      for (const w of [...this.waiters]) {
        if (w.method === msg.method) { this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve(msg.params); }
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method) { return new Promise((resolve) => this.waiters.push({ method, resolve })); }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error('页面内执行出错：' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    }
    return r.result.value;
  }
}

// 页面内的等待工具，拼在每段脚本前面
const HELPERS = `
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms = 8000) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (fn()) return true; await sleep(50); } return false; };
`;

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok });
  console.log((ok ? '✔ ' : '✖ ') + name + (ok ? '' : '　' + detail));
};

const port = await freePort();
const cdpPort = await freePort();
const profile = mkdtempSync(join(tmpdir(), 'ats-chrome-'));
const server = spawn(process.execPath, ['scripts/dev-server.mjs', String(port)], { cwd: root });
let chrome = null;
let ws = null;

try {
  await waitLine(server, 'stdout', /dev server on/);
  chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, 'about:blank',
  ]);
  await waitLine(chrome, 'stderr', /DevTools listening on/);
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
  const cdp = new Cdp(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
  await loaded;

  // 一、显式接口按文档签名可用
  const api = await cdp.eval(`(() => {
    const g = window.__game;
    g.newGame('api-check');
    const r = g.buy('bruges', 'wool', 0);
    return { qty: r.qty, wool: g.state().cargo.wool, price: g.priceOf('london', 'cloth'), quotes: g.quotesFor('bruges', 'wool').length, worth: g.netWorth() };
  })()`);
  check('显式接口按 agent-api.md 的签名买入成交', api.qty > 0 && api.wool === api.qty, JSON.stringify(api));
  check('显式接口的读取函数返回数值', typeof api.price === 'number' && api.quotes === 3 && typeof api.worth === 'number', JSON.stringify(api));

  // 二、航程回执关掉后，途中事件卡接着弹出
  const voyage = await cdp.eval(`(async () => {
    ${HELPERS}
    const g = window.__game;
    let seed = '';
    for (let i = 0; i < 100 && !seed; i++) {
      g.newGame('ui-' + i);
      if (g.sailTo('london').cards.length > 0) seed = 'ui-' + i;
    }
    if (!seed) return { error: '一百个种子里没有一趟抽到事件卡' };
    g.newGame(seed);
    document.getElementById('btn-sail').click();
    if (!(await waitFor(() => document.querySelector('[data-dest="london"]')))) return { error: '出港面板没出来' };
    document.querySelector('[data-dest="london"]').click();
    if (!(await waitFor(() => document.getElementById('m-ok')))) return { error: '航程回执没出来' };
    const pending = g.state().pendingCards.length;
    document.getElementById('m-ok').click();
    await sleep(300);
    const opt = document.querySelector('#modal:not([hidden]) .opt');
    return { seed, pending, cardOpen: !!opt, cardTitle: opt ? document.querySelector('#modal-card h2').textContent : '' };
  })()`);
  check('航程回执关掉后弹出途中事件卡', voyage.pending > 0 && voyage.cardOpen === true, JSON.stringify(voyage));

  // 三、账房里能签康孟达、聘代理、存款、提款
  const office = await cdp.eval(`(async () => {
    ${HELPERS}
    const g = window.__game;
    g.newGame('ui-office');
    const cap = g.takePartner('single');
    document.getElementById('btn-office').click();
    const partnerText = document.getElementById('modal-card').textContent;
    if (!(await waitFor(() => document.querySelector('[data-agent="bruges"]')))) return { error: '账房没列出聘代理' };
    document.querySelector('[data-agent="bruges"]').click();
    if (!(await waitFor(() => document.querySelector('[data-deposit="all"]')))) return { error: '聘代理后没出现存款按钮' };
    document.querySelector('[data-deposit="all"]').click();
    await sleep(100);
    const afterDeposit = { cash: g.state().cash, agent: g.state().agentCash.bruges };
    if (!(await waitFor(() => document.querySelector('[data-draw="half"]')))) return { error: '存款后没出现提款按钮' };
    document.querySelector('[data-draw="half"]').click();
    await sleep(100);
    document.getElementById('m-cancel').click();
    const st = g.state();
    return { cap, partnerText, afterDeposit, cash: st.cash, agent: st.agentCash.bruges, partner: st.partner };
  })()`);
  check('账房能签单边康孟达并显示未结算', office.cap === 120 && String(office.partnerText).includes('未结算'), JSON.stringify(office));
  check('账房存款与提款改的是代理账余额', office.afterDeposit?.cash === 0 && office.afterDeposit?.agent === 90 && office.cash === 45 && office.agent === 45, JSON.stringify(office));

  check('全程没有页面报错', cdp.errors.length === 0, cdp.errors.join(' | '));
} catch (err) {
  check('浏览器冒烟测试跑完', false, String(err && err.message ? err.message : err));
} finally {
  if (ws) ws.close();
  if (chrome) chrome.kill('SIGKILL');
  server.kill('SIGKILL');
  await new Promise((r) => setTimeout(r, 300));
  rmSync(profile, { recursive: true, force: true });
}

const failed = checks.filter((c) => !c.ok).length;
console.log(failed === 0 ? `浏览器冒烟测试全部通过（${checks.length} 项）` : `浏览器冒烟测试 ${failed} 项未过`);
process.exitCode = failed === 0 ? 0 : 1;
