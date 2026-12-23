// Checks the critical deficit alert in a simulated browser (needs jsdom; not a game dependency).
// Usage: node tools/ui_alert_check.mjs /path/to/node_modules/jsdom
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as E from '../docs/js/engine.mjs';

const require = createRequire(import.meta.url);
const { JSDOM } = require(process.argv[2]);
const root = new URL('../docs/', import.meta.url);
const DATA = JSON.parse(readFileSync(new URL('data/sim_data_v0.1.json', root)));
const CFG = JSON.parse(readFileSync(new URL('data/engine_config.json', root)));
const html = readFileSync(new URL('index.html', root), 'utf8').replace(/<script type="module".*?<\/script>/, '');

function savedGame(order, stopAt) {
  const c = JSON.parse(JSON.stringify(CFG));
  const s = E.createGame(DATA, CFG, { seed: 4242 });
  let i = 0;
  while (s.phase !== 'over' && s.turn <= stopAt) {
    if (s.phase === 'decide') {
      if (i < order.length) { const p = DATA.policy_library.find((x) => x.id === order[i]); s.enacted[order[i]] = { turn: s.turn, lag: p.lag_years }; i += 1; }
      E.townHall(DATA, c, s);
    } else { if (s.turn === stopAt) break; E.nextTurn(DATA, c, s); }
  }
  return E.serialize(s);
}

async function run(name, order, stopAt) {
  const dom = new JSDOM(html, { url: 'https://example.test/healthcare-architect/', pretendToBeVisual: true });
  const w = dom.window;
  for (const k of ['window', 'document', 'location', 'history', 'localStorage', 'navigator', 'HTMLElement', 'FormData', 'URL', 'URLSearchParams']) {
    Object.defineProperty(globalThis, k, { value: k === 'window' ? w : w[k], configurable: true, writable: true });
  }
  w.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.scrollTo = () => {};
  globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(u, root), 'utf8')) });
  w.localStorage.setItem(E.SAVE_KEY, savedGame(order, stopAt));
  await import(`../docs/js/app.mjs?alert=${name}`);
  await new Promise((r) => setTimeout(r, 30));
  const resume = [...w.document.querySelectorAll('button')].find((b) => /resume|continue/i.test(b.textContent));
  if (resume) { resume.click(); await new Promise((r) => setTimeout(r, 10)); }
  const alert = w.document.querySelector('#deficit-alert')?.textContent || '';
  const end = w.document.querySelector('#end')?.textContent || '';
  return { name, alertMidGame: alert.includes('CRITICAL DEFICIT ALERT'), alertOnEnd: end.includes('CRITICAL DEFICIT ALERT'), score: w.document.querySelector('#score-total')?.textContent || w.document.querySelector('#end-title')?.textContent };
}

console.log(await run('unfunded-mid', ['pol_14'], 12));
console.log(await run('funded-mid', ['pol_14', 'pol_15'], 12));
console.log(await run('unfunded-end', ['pol_14'], 99));
