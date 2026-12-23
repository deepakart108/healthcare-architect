// Balance harness: node tools/balance.mjs
// 1) "Ideal execution": every bill passes, events off. Greedy search for the best order of up to K bills per route.
// 2) Monte Carlo: real dice, events on, a simple per-route playbook, many seeds.
import { readFileSync } from 'node:fs';
import * as E from '../docs/js/engine.mjs';

const here = new URL('../docs/data/', import.meta.url);
export const data = JSON.parse(readFileSync(new URL('sim_data_v0.1.json', here)));
export const cfg = JSON.parse(readFileSync(new URL('engine_config.json', here)));

export function idealRun(order, { sliders = {}, difficulty = 'divided' } = {}) {
  const c = JSON.parse(JSON.stringify(cfg));
  c.constants.event_chance_per_turn.value = 0;
  c.constants.election_turns.value = [];
  const s = E.createGame(data, c, { seed: 1, sliders, difficulty });
  let i = 0;
  while (s.phase !== 'over') {
    if (s.phase === 'decide') {
      while (i < order.length && !E.canPropose(c, s, order[i]).ok) i += 1;
      if (i < order.length) {
        const p = data.policy_library.find((x) => x.id === order[i]);
        s.enacted[order[i]] = { turn: s.turn, lag: p.lag_years };
        i += 1;
      }
      E.townHall(data, c, s);
    } else E.nextTurn(data, c, s);
  }
  const m = s.history[E.TURNS];
  return { m, sc: E.score(c, m), s };
}

export function greedy(allowed, K = 10, opts = {}) {
  let order = [];
  let best = idealRun(order, opts).sc.total;
  for (let k = 0; k < K; k += 1) {
    let pick = null; let pickScore = best;
    // candidates: single bills, plus single-payer and its financing as one block, because the
    // fiscal cap scores single-payer alone near zero and a one-bill-at-a-time search would never try the pair
    const cands = allowed.filter((id) => !order.includes(id)).map((id) => [id]);
    if (allowed.includes('pol_14') && allowed.includes('pol_15') && !order.includes('pol_14') && !order.includes('pol_15')) cands.push(['pol_14', 'pol_15']);
    for (const block of cands) {
      // try inserting at each position (earlier = more phase-in)
      for (let pos = 0; pos <= order.length; pos += 1) {
        const o = [...order.slice(0, pos), ...block, ...order.slice(pos)];
        const sc = idealRun(o, opts).sc.total;
        if (sc > pickScore + 1e-6) { pickScore = sc; pick = o; }
      }
    }
    if (!pick) break;
    order = pick; best = pickScore;
  }
  return { order, best };
}

const ALL = data.policy_library.map((p) => p.id);
const neutral = ['pol_09', 'pol_16', 'pol_17', 'pol_18', 'pol_07'];
export const routes = {
  market: ['pol_01', 'pol_02', 'pol_03', 'pol_04', 'pol_05', 'pol_06', 'pol_08', ...neutral],
  public_option: ['pol_06', 'pol_08', 'pol_10', 'pol_11', 'pol_03', ...neutral],
  multipayer: ['pol_12', 'pol_13', 'pol_06', 'pol_15', 'pol_03', ...neutral],
  single_payer: ['pol_14', 'pol_15', 'pol_03', ...neutral],
  anything: ALL,
};

function fmt(sc) {
  return sc.items.map((x) => `${x.id.slice(4)}:${x.points.toFixed(1)}`).join(' ');
}

export function report(K = 10, opts = {}) {
  const out = {};
  const none = idealRun([], opts);
  out.nothing = { total: none.sc.total, detail: fmt(none.sc) };
  for (const [name, allowed] of Object.entries(routes)) {
    const g = greedy(allowed, K, opts);
    const r = idealRun(g.order, opts);
    out[name] = { total: r.sc.total, order: g.order, detail: fmt(r.sc),
      m: { cov: r.m.coverage.toFixed(1), nhe: r.m.nhePct.toFixed(2), def: Math.round(r.m.deficit), q: r.m.quality.toFixed(1), a: r.m.access.toFixed(1), v: r.m.viability.toFixed(1), oop: r.m.oopShare.toFixed(2), rx: r.m.rxIndex.toFixed(1), adm: r.m.adminCut.toFixed(2), hi: r.m.hiYear.toFixed(1) } };
  }
  return out;
}

// ---- Monte Carlo with real dice ----
export function playbookRun(order, seed, { difficulty = 'divided', spend = true } = {}) {
  const s = E.createGame(data, cfg, { seed, difficulty });
  while (s.phase !== 'over') {
    if (s.phase === 'decide') {
      const next = order.find((id) => E.canPropose(cfg, s, id).ok);
      if (!next) { E.townHall(data, cfg, s); continue; }
      const p0 = E.passageBreakdown(data, cfg, s, next, 0).p;
      if (p0 < 0.3 && s.capital < 2) { E.townHall(data, cfg, s); continue; }
      const spendN = spend ? Math.min(s.capital, 3, p0 < 0.9 ? 3 : 0) : 0;
      E.propose(data, cfg, s, next, spendN);
    } else E.nextTurn(data, cfg, s);
  }
  const m = s.history[E.TURNS];
  return { sc: E.score(cfg, m), s, m };
}

export function monteCarlo(order, n = 400, opts = {}) {
  const totals = [];
  for (let i = 1; i <= n; i += 1) totals.push(playbookRun(order, 1000 + i, opts).sc.total);
  totals.sort((a, b) => a - b);
  const mean = totals.reduce((s, x) => s + x, 0) / n;
  const pct = (q) => totals[Math.floor(q * (n - 1))];
  const share = (lo) => totals.filter((x) => x >= lo).length / n;
  return { mean, p10: pct(0.1), p50: pct(0.5), p90: pct(0.9), max: totals[n - 1], shareB: share(80), shareA: share(90) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const K = Number(process.argv[2] || 10);
  const rep = report(K);
  for (const [k, v] of Object.entries(rep)) console.log(k.padEnd(14), v.total.toFixed(1), v.order ? v.order.join(',') : '', '\n   ', v.detail, v.m ? JSON.stringify(v.m) : '');
  console.log('\nMonte Carlo (playbook = ideal order, real dice, events on, divided Congress):');
  for (const [k, v] of Object.entries(rep)) {
    if (!v.order) continue;
    const mc = monteCarlo(v.order, 300);
    console.log(k.padEnd(14), Object.entries(mc).map(([a, b]) => `${a}=${typeof b === 'number' ? b.toFixed(2) : b}`).join(' '));
  }
}
