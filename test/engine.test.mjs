// node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../docs/js/engine.mjs';
import { idealRun, greedy, routes } from '../tools/balance.mjs';

const dir = new URL('../docs/data/', import.meta.url);
const DATA = JSON.parse(readFileSync(new URL('sim_data_v0.1.json', dir)));
const CFG = JSON.parse(readFileSync(new URL('engine_config.json', dir)));
const SOURCES = JSON.parse(readFileSync(new URL('sources.json', dir)));

function randomPlay(seed, { sliders, difficulty = 'divided', bias = null } = {}) {
  const s = E.createGame(DATA, CFG, { seed, sliders, difficulty });
  const pick = E.mulberry32(seed ^ 0x9e3779b9);
  while (s.phase !== 'over') {
    if (s.phase === 'decide') {
      const open = DATA.policy_library.filter((p) => E.canPropose(CFG, s, p.id).ok && (!bias || bias.includes(p.id)));
      if (!open.length || pick() < 0.15) E.townHall(DATA, CFG, s);
      else E.propose(DATA, CFG, s, open[Math.floor(pick() * open.length)].id, Math.floor(pick() * 4));
    } else E.nextTurn(DATA, CFG, s);
  }
  return s;
}

function walkNumbers(obj, path, out) {
  if (obj === null || obj === undefined) { out.push(`${path} is ${obj}`); return; }
  if (typeof obj === 'number') { if (!Number.isFinite(obj)) out.push(`${path} = ${obj}`); return; }
  if (Array.isArray(obj)) { obj.forEach((v, i) => walkNumbers(v, `${path}[${i}]`, out)); return; }
  if (typeof obj === 'object') for (const [k, v] of Object.entries(obj)) walkNumbers(v, `${path}.${k}`, out);
}

test('data files are complete and cross-referenced', () => {
  assert.equal(DATA.policy_library.length, 18);
  assert.equal(DATA.events_library.length, 10);
  assert.equal(DATA.household_stakeholder_personas.length, 6);
  for (const p of DATA.policy_library) {
    assert.ok(CFG.policies[p.id], `config for ${p.id}`);
    assert.ok(CFG.pathways[p.pathway], `pathway ${p.pathway}`);
    assert.ok(['OBSERVED_DATA', 'RESEARCH_ESTIMATE', 'CONTESTED_FINDING', 'GAMEPLAY_ASSUMPTION'].includes(p.tag));
    assert.ok(p.source && p.source.length > 5, `source text for ${p.id}`);
  }
  for (const e of DATA.events_library) assert.ok(CFG.events[e.id], `config for ${e.id}`);
  for (const s of SOURCES.list) assert.match(s.url, /^https:\/\//);
});

test('1. math reconciliation: spending, deficit and burden parts add up', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const s = randomPlay(seed);
    for (const m of s.history) {
      const scale = m.nheBase / CFG.constants.nhe_start_b.value;
      const parts = m.nheBase + m.rows.reduce((a, r) => a + r.nhe_b, 0) + m.events.nhe_b * scale;
      assert.ok(Math.abs(parts - m.nhe) < 1e-6, `NHE parts ${parts} vs ${m.nhe}`);
      const def = m.rows.reduce((a, r) => a + r.deficit_b, 0) + m.events.deficit_b;
      assert.ok(Math.abs(def - m.deficit) < 1e-6);
      assert.ok(Math.abs(m.phi + m.oop + m.newTaxes - m.burden) < 1e-6);
      assert.ok(Math.abs(100 * m.nhe / m.gdp - m.nhePct) < 1e-9 || m.nhePct === 12 || m.nhePct === 25);
    }
  }
  // baseline: turn 0 reproduces CMS 2025
  const s0 = E.createGame(DATA, CFG, { seed: 7 });
  const m0 = s0.history[0];
  assert.ok(Math.abs(m0.nhePct - 18.5) < 0.01, `start share ${m0.nhePct}`);
  assert.equal(m0.coverage.toFixed(1), '92.1');
  assert.equal(m0.deficit, 0);
});

test('2. phase-in follows the 0.85 S-curve', () => {
  for (const lag of [1, 2, 3, 5, 6]) {
    for (let k = 0; k <= 2 * lag + 2; k += 1) {
      const expected = Math.min(1, k / (2 * lag)) ** 0.85;
      assert.ok(Math.abs(E.lagProgress(5 + k, 5, lag) - expected) < 1e-12);
    }
  }
  assert.equal(E.lagProgress(3, 5, 2), 0, 'no effect before passage');
  // a single passed bill shows exactly realized x central in spending
  const r = idealRun(['pol_09']);
  const row = r.m.rows.find((x) => x.id === 'pol_09');
  const p = DATA.policy_library.find((x) => x.id === 'pol_09');
  const scale = r.m.nheBase / CFG.constants.nhe_start_b.value;
  assert.ok(Math.abs(row.nhe_b - p.annual_nhe_delta_b.central * scale * row.r) < 1e-6);
  assert.equal(row.r, 1);
});

test('3. clamping bounds hold in random and extreme games', () => {
  const sliderSets = [{}, Object.fromEntries(DATA.simulation_config.assumption_sliders_v0_3.map((x) => [x.id, x.min])), Object.fromEntries(DATA.simulation_config.assumption_sliders_v0_3.map((x) => [x.id, x.max]))];
  for (const sliders of sliderSets) {
    for (const difficulty of ['cooperative', 'divided', 'gridlocked']) {
      for (let seed = 1; seed <= 30; seed += 1) {
        const s = randomPlay(seed * 13, { sliders, difficulty });
        for (const m of s.history) {
          assert.ok(m.coverage >= 85 && m.coverage <= 100, `coverage ${m.coverage}`);
          assert.ok(m.nhePct >= 12 && m.nhePct <= 25, `share ${m.nhePct}`);
          for (const k of ['quality', 'access', 'viability']) assert.ok(m[k] >= 40 && m[k] <= 140, `${k} ${m[k]}`);
          assert.ok(m.approval >= 10 && m.approval <= 95, `approval ${m.approval}`);
          assert.ok(m.hiYear >= 2030 && m.hiYear <= 2060);
        }
        assert.ok(s.capital >= 0 && s.capital <= CFG.constants.capital_max.value);
      }
    }
  }
});

test('4. runtime integrity: no NaN, Infinity or undefined in 16-turn runs', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const s = randomPlay(seed * 7919);
    assert.equal(s.phase, 'over');
    assert.equal(s.history.length, E.TURNS + 1);
    const bad = [];
    s.history.forEach((m, t) => walkNumbers({ ...m, rows: m.rows.map(({ name, ...r }) => r) }, `t${t}`, bad));
    walkNumbers(E.score(CFG, s.history[E.TURNS]), 'score', bad);
    assert.deepEqual(bad, []);
  }
});

test('5. scoring: weights sum to 100 and perfect metrics score 100', () => {
  const w = CFG.objectives.list.reduce((a, o) => a + o.weight, 0);
  assert.equal(w, 100);
  const perfect = { coverage: 100, nhePct: 15, deficit: -100, quality: 130, access: 130, viability: 130, oopShare: 3, burdenPct: -30, rxIndex: 140, adminCut: 9, hiYear: 2055, ruralMargin: 3 };
  assert.equal(Math.round(E.score(CFG, perfect).total * 1e6) / 1e6, 100);
  const awful = { coverage: 85, nhePct: 25, deficit: 3000, quality: 40, access: 40, viability: 40, oopShare: 20, burdenPct: 40, rxIndex: 60, adminCut: -2, hiYear: 2030, ruralMargin: -9 };
  assert.equal(E.score(CFG, awful).total, 0);
  assert.equal(E.score(CFG, awful).grade, 'F');
});

test('determinism: same seed and choices give the same game; saves round-trip', () => {
  const a = randomPlay(424242);
  const b = randomPlay(424242);
  assert.equal(E.serialize(a), E.serialize(b));
  const mid = E.createGame(DATA, CFG, { seed: 99 });
  E.propose(DATA, CFG, mid, 'pol_09', 1);
  E.nextTurn(DATA, CFG, mid);
  const restored = E.deserialize(DATA, CFG, E.serialize(mid));
  assert.equal(E.serialize(restored), E.serialize(mid));
  assert.ok(Math.abs(restored.history[1].nhe - mid.history[1].nhe) < 1e-9);
});

test('rules: single-payer replaces overlapping bills; multipayer and single-payer exclude each other', () => {
  const s = E.createGame(DATA, CFG, { seed: 5 });
  s.enacted.pol_14 = { turn: 1, lag: 5 };
  assert.equal(E.canPropose(CFG, s, 'pol_10').ok, false);
  assert.equal(E.canPropose(CFG, s, 'pol_12').ok, false);
  assert.equal(E.canPropose(CFG, s, 'pol_09').ok, true);
  const r = idealRun(['pol_06', 'pol_14']);
  const row6 = r.m.rows.find((x) => x.id === 'pol_06');
  assert.equal(row6.m, 0, 'subsidies fully replaced once single-payer is phased in');
});

test('extreme: unfinanced single-payer blows up the deficit; financing fixes it', () => {
  const unfunded = idealRun(['pol_14']);
  const funded = idealRun(['pol_14', 'pol_15']);
  assert.ok(unfunded.m.deficit > 2000, `unfunded ${unfunded.m.deficit}`);
  assert.ok(funded.m.deficit < 300, `funded ${funded.m.deficit}`);
  const obj3 = (x) => x.sc.items.find((o) => o.id === 'obj_03').points;
  assert.equal(obj3(unfunded), 0);
  assert.ok(funded.m.burdenPct > unfunded.m.burdenPct, 'taxes count in household and employer costs');
});

test('extreme: every bill passed in the first turns stays in bounds and finite', () => {
  const order = DATA.policy_library.map((p) => p.id);
  const r = idealRun(order);
  const bad = []; walkNumbers({ ...r.m, rows: [] }, 'm', bad);
  assert.deepEqual(bad, []);
  assert.ok(r.sc.total >= 0 && r.sc.total <= 100);
});

test('balance: no reform path is the only way to a good grade', () => {
  assert.ok(idealRun([]).sc.total < 20, 'doing nothing fails');
  const results = {};
  for (const [name, allowed] of Object.entries(routes)) {
    if (name === 'anything') continue;
    results[name] = greedy(allowed, 10).best;
  }
  for (const [name, best] of Object.entries(results)) assert.ok(best >= 78, `${name} best ${best.toFixed(1)}`);
});

test('Gemini cross-check: 0% wage pass-through by default, $30k household exemption, 100-point max', () => {
  const r0 = idealRun(['pol_14', 'pol_15']);
  const fam0 = r0.m.personas.find((x) => x.id === 'p_family_four');
  assert.equal(fam0.parts.wage, 0, 'no wage credit at the 0% default');
  const r70 = idealRun(['pol_14', 'pol_15'], { sliders: { pass_through_share: 0.7 } });
  const fam70 = r70.m.personas.find((x) => x.id === 'p_family_four');
  assert.ok(fam70.parts.wage > 10000, `wage credit at 70%: ${fam70.parts.wage}`);
  const expectedTax = (87460 - 30000) * CFG.constants.household_tax_rate_pol15.value;
  assert.ok(Math.abs(fam0.parts.tax - expectedTax) < 1e-6, `tax ${fam0.parts.tax} vs ${expectedTax}`);
  assert.equal(CFG.objectives.list.reduce((a, o) => a + o.weight, 0), 100);
});

test('fiscal cap (Gemini QA P0-1): unfunded plans cannot score well; funded routes are untouched', () => {
  const f = CFG.objectives.fiscal_cap;
  assert.equal(E.fiscalCap(CFG, f.threshold_b), null);
  assert.equal(E.fiscalCap(CFG, 0), null);
  assert.ok(Math.abs(E.fiscalCap(CFG, 600) - 57.5) < 1e-9);
  assert.equal(E.fiscalCap(CFG, 10000), 0);
  // single-payer with no financing law, plus every helpful neutral bill
  const unfunded = idealRun(['pol_14', 'pol_03', 'pol_09', 'pol_16', 'pol_17', 'pol_18', 'pol_07']);
  assert.ok(unfunded.m.deficit > 2000, `deficit ${unfunded.m.deficit}`);
  assert.ok(unfunded.sc.capped && unfunded.sc.total <= 60, `capped score ${unfunded.sc.total}`);
  assert.ok(unfunded.sc.raw > 80, 'the uncapped score shows why the cap is needed');
  // best play on every route stays under the threshold, so the cap never bites
  for (const [name, allowed] of Object.entries(routes)) {
    const g = greedy(allowed, 10);
    const r = idealRun(g.order);
    assert.ok(!r.sc.capped, `${name} best play is capped`);
  }
});
