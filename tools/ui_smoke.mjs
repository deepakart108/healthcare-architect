// Optional UI smoke test in a simulated DOM (needs jsdom; not a game dependency).
// Usage: NODE_PATH=/path/to/node_modules node tools/ui_smoke.mjs /path/to/node_modules/jsdom
// Plays full games through the real interface code and fails on errors, NaN or "undefined" in the page.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const jsdomPath = process.argv[2];
const require = createRequire(import.meta.url);
const { JSDOM } = require(jsdomPath);
const root = new URL('../docs/', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8').replace(/<script type="module".*?<\/script>/, '');

async function play(seed, strategy, name = "") {
  const dom = new JSDOM(html, { url: `https://example.test/healthcare-architect/?seed=${seed}`, pretendToBeVisual: true });
  const w = dom.window;
  const errors = [];
  for (const k of ['window', 'document', 'location', 'history', 'localStorage', 'navigator', 'HTMLElement', 'FormData', 'URL', 'URLSearchParams']) {
    Object.defineProperty(globalThis, k, { value: k === 'window' ? w : w[k], configurable: true, writable: true });
  }
  globalThis.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  w.HTMLDialogElement.prototype.close = function close() { this.open = false; };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.scrollTo = () => {};
  globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(u, root), 'utf8')) });
  w.addEventListener('error', (e) => errors.push(e.message));
  const mod = await import(`../docs/js/app.mjs?run=${seed}-${name}`);
  void mod;
  await new Promise((r) => setTimeout(r, 30));
  const $ = (s) => w.document.querySelector(s);
  const check = (where) => {
    const text = w.document.body.textContent;
    if (/\bNaN\b|undefined|\[object Object\]|Infinity/.test(text)) errors.push(`${where}: bad text "${text.match(/.{0,40}(NaN|undefined|\[object Object\]|Infinity).{0,40}/s)?.[0]}"`);
  };
  check('intro');
  $('#methods').showModal(); $('[data-open="methods"]').click(); check('methods');
  if (!$('#methods-body').textContent.includes('Core equations')) errors.push('methods dialog empty');
  $('#setup').dispatchEvent(new w.Event('submit', { cancelable: true }));
  let guard = 0; let votes = 0;
  while (!$('#screen-end').hidden === false && guard < 200) {
    guard += 1;
    check(`turn loop ${guard}`);
    for (const tab of ['people', 'ledger', 'bills']) { $(`[data-tab="${tab}"]`).click(); check(`tab ${tab}`); }
    // open every equation drawer once
    for (const d of w.document.querySelectorAll('details')) d.open = true;
    check('drawers');
    const next = $('#btn-next');
    if (next) { next.click(); continue; }
    const bills = [...w.document.querySelectorAll('[data-bill]')];
    const pick = strategy(bills.map((b) => b.dataset.bill), guard);
    if (pick && bills.length) {
      w.document.querySelector(`[data-bill="${pick}"]`).click();
      const caps = w.document.querySelectorAll('[data-cap]');
      caps[caps.length - 1].click();
      check('decide');
      $('#btn-vote').click(); votes += 1;
    } else {
      $('#btn-townhall').click();
    }
  }
  if ($('#screen-end').hidden) errors.push('never reached end screen');
  check('end');
  const grade = $('.grade')?.textContent;
  if (!/^[ABCDF]$/.test(grade || '')) errors.push(`grade "${grade}"`);
  const saved = w.localStorage.getItem('healthcare_architect_save_v1');
  if (!saved) errors.push('no save written');
  $('#btn-replay').click(); check('replay');
  if ($('#screen-game').hidden) errors.push('replay did not start a game');
  $('[data-tab="ledger"]').click(); $('#btn-abandon').click(); $('#btn-abandon').click();
  if ($('#screen-intro').hidden) errors.push('start over did not return to intro');
  return { seed, grade, title: $('#end-title')?.textContent, votes, errors, overflowCandidates: [...w.document.querySelectorAll('table')].length };
}

const strategies = {
  firstOpen: (ids) => ids[0],
  singlePayer: (ids) => ['pol_14', 'pol_15', 'pol_07', 'pol_09', 'pol_17', 'pol_18'].find((x) => ids.includes(x)) || null,
  market: (ids) => ['pol_03', 'pol_01', 'pol_09', 'pol_04', 'pol_06', 'pol_08', 'pol_18', 'pol_17', 'pol_07'].find((x) => ids.includes(x)) || null,
  townhalls: () => null,
};
let failed = 0;
for (const [name, fn] of Object.entries(strategies)) {
  for (const seed of [12345, 777]) {
    const r = await play(seed, fn, name);
    console.log(name.padEnd(12), JSON.stringify({ ...r, errors: r.errors.slice(0, 5) }));
    if (r.errors.length) failed += 1;
  }
}
process.exit(failed ? 1 : 0);
