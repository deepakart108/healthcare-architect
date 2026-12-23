// The Healthcare Architect — simulation engine (pure, no DOM).
// Every number the game shows comes from this file, sim_data_v0.1.json (Gemini's research dataset)
// and engine_config.json (documented gameplay assumptions). Nothing here calls the network.

export const TURNS = 16;
export const START_YEAR = 2026;

// ---------- deterministic random numbers ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rand(state) {
  // stateful generator stored as a plain number so games can be saved and replayed
  state.rng = (state.rng + 0x6D2B79F5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

export function turnLabel(turn) {
  // turn 1 = first half of 2026
  const year = START_YEAR + Math.floor((turn - 1) / 2);
  return `${(turn - 1) % 2 === 0 ? 'Spring' : 'Fall'} ${year}`;
}

// ---------- setup ----------
export function defaultSliders(data) {
  const s = {};
  for (const sl of data.simulation_config.assumption_sliders_v0_3) s[sl.id] = sl.default;
  return s;
}

export function createGame(data, cfg, opts = {}) {
  const seed = (opts.seed ?? Math.floor(Math.random() * 1e9)) >>> 0;
  const difficulty = opts.difficulty && cfg.difficulty[opts.difficulty] ? opts.difficulty : 'divided';
  const sliders = { ...defaultSliders(data), pass_through_share: cfg.constants.pass_through_default.value, ...(opts.sliders || {}) };
  const C = cfg.constants;
  const state = {
    version: 1,
    seed,
    rng: seed,
    difficulty,
    sliders,
    turn: 1,
    phase: 'event', // event -> decide -> result -> (next turn) ... -> over
    approval: C.approval_start.value,
    capital: C.capital_start.value,
    lean: 0, // election lean, see engine_config.election_lean
    enacted: {}, // id -> { turn, lag }
    attempts: {}, // id -> number of failed votes
    events: [], // { id, turn }
    log: [],
    history: [], // metrics snapshot per completed turn
    pending: null, // current turn's event for the UI
    lastResult: null,
    gdpPath: [C.gdp_start_b.value],
    nhePath: [C.nhe_start_b.value],
    approvalPath: [C.approval_start.value],
  };
  state.history.push(snapshot(data, cfg, state, 0));
  startTurn(data, cfg, state);
  return state;
}

// ---------- lag curve ----------
export function lagProgress(turnNow, turnEnacted, lagYears, exponent = 0.85) {
  if (turnEnacted == null) return 0;
  const p = clamp((turnNow - turnEnacted) / (lagYears * 2), 0, 1);
  return p ** exponent;
}

function realized(cfg, state, id, t) {
  const e = state.enacted[id];
  if (!e) return 0;
  return lagProgress(t, e.turn, e.lag, cfg.constants.lag_exponent.value);
}

// effective multiplier after single-payer supersession
export function effectiveMultiplier(cfg, state, id, t) {
  const r = realized(cfg, state, id, t);
  if (r === 0) return 0;
  if (cfg.supersession.pol_14_supersedes.includes(id) && state.enacted.pol_14) {
    return r * (1 - realized(cfg, state, 'pol_14', t));
  }
  return r;
}

// ---------- events ----------
function eventStrength(ev, def, t) {
  const k = t - ev.turn; // 0 in the turn it happens
  if (k < 0) return 0;
  if (def.permanent) return 1;
  const d = def.duration ?? 1;
  if (k < d) return 1;
  if (def.index_decay) return (1 - def.index_decay) ** (k - d + 1);
  return 0;
}

function eventTotals(cfg, state, t) {
  const tot = { nhe_b: 0, deficit_b: 0, uninsured_pp: 0, quality: 0, access: 0, viability: 0, rx: 0, innovation: 0, admin_pp: 0, rural_pp: 0, oop_pct: 0, hi_years: 0, congress: 0, passage_big: 0, lines: [] };
  for (const ev of state.events) {
    const def = cfg.events[ev.id];
    if (!def || ev.turn > t) continue;
    const s = eventStrength(ev, def, t);
    const k = t - ev.turn;
    const add = (key, v) => { tot[key] += v; };
    switch (def.kind) {
      case 'recession':
        if (k < def.duration) add('deficit_b', def.federal_deficit_b);
        add('uninsured_pp', def.uninsured_pp * clamp(1 - k / def.uninsured_decay_turns, 0, 1));
        if (k < def.duration) add('hi_years', -1);
        break;
      case 'pandemic':
        if (k < def.duration) add('nhe_b', def.nhe_shock_b);
        add('access', def.access_delta * s); add('viability', def.provider_viability_delta * s); add('quality', def.quality_delta * s);
        break;
      case 'drug_wave':
        add('nhe_b', def.nhe_shock_b); add('rx', def.rx_index_delta); add('quality', def.quality_delta); add('innovation', def.innovation_delta);
        break;
      case 'rural_closures':
        add('access', def.access_delta * s); add('viability', def.provider_viability_delta * s); add('rural_pp', def.rural_margin_pp * s);
        break;
      case 'inflation':
        add('oop_pct', def.household_oop_pct); // level effect; growth effect handled in nhePath
        break;
      case 'cyberattack':
        if (k < def.duration) add('admin_pp', -def.admin_delta_pct_nhe); // negative cut = worse
        if (k < 2) add('deficit_b', def.one_time_cost_b);
        add('viability', def.provider_viability_delta * s);
        break;
      case 'bipartisan':
        if (k < def.duration) add('congress', def.congress_modifier_delta);
        break;
      case 'court':
        if (k < def.duration) add('passage_big', def.passage_prob_shock);
        break;
      case 'generics':
        add('nhe_b', def.nhe_shock_b); add('rx', def.rx_index_delta);
        break;
      default: break;
    }
  }
  return tot;
}

function growthAdjustments(cfg, state, t) {
  // additions to annual growth rates applied in turn t
  let gdp = 0; let nhe = 0;
  for (const ev of state.events) {
    const def = cfg.events[ev.id];
    const k = t - ev.turn;
    if (k < 0 || !def) continue;
    if (def.kind === 'recession' && k < def.duration) gdp += def.gdp_growth_pp;
    if (def.kind === 'inflation' && k < def.duration) nhe += def.nhe_growth_pp;
  }
  return { gdp, nhe };
}

function drawEvent(data, cfg, state) {
  const C = cfg.constants;
  const t = state.turn;
  if (C.election_turns.value.includes(t)) {
    const lean = round(rand(state) * 0.3 - 0.15, 3);
    state.lean = lean;
    return { id: 'evt_05', turn: t, lean };
  }
  if (t < 2) return null;
  if (rand(state) >= C.event_chance_per_turn.value) return null;
  const last = state.events[state.events.length - 1];
  const pool = data.events_library.filter((e) => e.id !== 'evt_05'
    && !(last && last.id === e.id && last.turn === t - 1)
    && state.events.filter((x) => x.id === e.id).length < 2);
  const total = pool.reduce((s, e) => s + e.probability, 0);
  let x = rand(state) * total;
  for (const e of pool) {
    x -= e.probability;
    if (x <= 0) return { id: e.id, turn: t };
  }
  return { id: pool[pool.length - 1].id, turn: t };
}

function applyEventOnArrival(cfg, state, ev) {
  const def = cfg.events[ev.id];
  if (def.approval_delta) state.approval = clamp(state.approval + def.approval_delta, 10, 95);
  if (def.kind === 'court') {
    for (const id of def.affects) {
      const e = state.enacted[id];
      if (e && lagProgress(ev.turn, e.turn, e.lag) < 1) e.lag += def.lag_add_years;
    }
  }
}

export function startTurn(data, cfg, state) {
  if (state.turn > TURNS) { state.phase = 'over'; return; }
  const ev = drawEvent(data, cfg, state);
  state.pending = ev;
  if (ev) {
    state.events.push(ev);
    applyEventOnArrival(cfg, state, ev);
    state.log.push({ turn: state.turn, type: 'event', id: ev.id, lean: ev.lean });
  }
  state.phase = 'decide';
  state.lastResult = null;
}

// ---------- passage ----------
export function canPropose(cfg, state, id) {
  if (state.enacted[id]) return { ok: false, why: 'Already law.' };
  if (state.enacted.pol_14 && cfg.supersession.pol_14_supersedes.includes(id)) return { ok: false, why: 'Replaced by the single-payer program.' };
  for (const pair of cfg.supersession.mutually_exclusive) {
    if (pair.includes(id)) {
      const other = pair.find((x) => x !== id);
      if (state.enacted[other]) return { ok: false, why: 'A different national coverage system is already law.' };
    }
  }
  return { ok: true };
}

export function passageBreakdown(data, cfg, state, id, capitalSpent = 0) {
  const p = data.policy_library.find((x) => x.id === id);
  const ext = cfg.policies[id];
  const C = cfg.constants;
  const diff = cfg.difficulty[state.difficulty];
  const pol = state.sliders.political_polarization * diff.polarization;
  const ev = eventTotals(cfg, state, state.turn);
  const ratings = Object.values(p.stakeholders);
  const stakeMean = ratings.reduce((s, v) => s + v, 0) / ratings.length;
  let leanTerm = 0;
  if (cfg.election_lean.plus.includes(p.pathway)) leanTerm = state.lean;
  if (cfg.election_lean.minus.includes(p.pathway)) leanTerm = -state.lean;
  const terms = [
    { label: 'Base chance (research dataset)', value: p.base_passage_prob },
    { label: 'Congress mood', value: diff.congress_mod + ev.congress },
    { label: 'Election lean for this pathway', value: leanTerm },
    { label: `Public approval (${round(state.approval)}%)`, value: C.approval_coef_passage.value * (state.approval - 50) },
    { label: 'Stakeholder mood', value: C.stakeholder_coef_passage.value * stakeMean },
    { label: `Polarization (tier ${ext.tier} bill)`, value: -(pol - 1) * C.polarization_coef.value * ext.tier },
    { label: 'Court ruling', value: ext.tier >= 3 ? ev.passage_big : 0 },
    { label: `Political capital spent (${capitalSpent})`, value: capitalSpent * C.capital_pp_per_point.value },
  ].filter((x) => Math.abs(x.value) > 1e-9 || x.label.startsWith('Base'));
  const raw = terms.reduce((s, x) => s + x.value, 0);
  return { terms, raw, p: clamp(raw, 0.05, 0.98) };
}

// ---------- actions ----------
export function propose(data, cfg, state, id, capitalSpent = 0) {
  if (state.phase !== 'decide') throw new Error('Not time to decide');
  const chk = canPropose(cfg, state, id);
  if (!chk.ok) throw new Error(chk.why);
  const C = cfg.constants;
  capitalSpent = clamp(Math.floor(capitalSpent), 0, Math.min(C.capital_spend_max.value, state.capital));
  const br = passageBreakdown(data, cfg, state, id, capitalSpent);
  const roll = rand(state);
  const passed = roll < br.p;
  state.capital -= capitalSpent;
  const p = data.policy_library.find((x) => x.id === id);
  if (passed) {
    state.enacted[id] = { turn: state.turn, lag: p.lag_years };
    const s = p.stakeholders;
    state.approval = clamp(state.approval + 0.4 * s.patients + 0.2 * s.taxpayers, 10, 95);
    // court ruling still active slows new mandates too
    const court = state.events.find((e) => e.id === 'evt_09' && state.turn - e.turn < cfg.events.evt_09.duration);
    if (court && cfg.events.evt_09.affects.includes(id)) state.enacted[id].lag += cfg.events.evt_09.lag_add_years;
  } else {
    state.attempts[id] = (state.attempts[id] || 0) + 1;
    state.approval = clamp(state.approval + C.failed_vote_approval.value, 10, 95);
  }
  state.lastResult = { type: 'vote', id, passed, p: br.p, roll: round(roll, 3), capitalSpent, breakdown: br };
  state.log.push({ turn: state.turn, type: 'vote', id, passed, p: round(br.p, 3), roll: round(roll, 3), capitalSpent });
  endTurn(data, cfg, state);
  return state.lastResult;
}

export function townHall(data, cfg, state) {
  if (state.phase !== 'decide') throw new Error('Not time to decide');
  const C = cfg.constants;
  state.capital = Math.min(C.capital_max.value, state.capital + C.townhall_capital.value);
  state.approval = clamp(state.approval + C.townhall_approval.value, 10, 95);
  state.lastResult = { type: 'townhall' };
  state.log.push({ turn: state.turn, type: 'townhall' });
  endTurn(data, cfg, state);
  return state.lastResult;
}

function endTurn(data, cfg, state) {
  const C = cfg.constants;
  const t = state.turn;
  // advance the economy one half-year
  const g = growthAdjustments(cfg, state, t);
  const gdpRate = (state.sliders.gdp_growth_annual_pct + g.gdp) / 100;
  const nheRate = (C.baseline_nhe_growth_pct_yr.value + g.nhe) / 100;
  state.gdpPath[t] = state.gdpPath[t - 1] * (1 + gdpRate / 2);
  state.nhePath[t] = state.nhePath[t - 1] * (1 + nheRate / 2);
  const snap = snapshot(data, cfg, state, t);
  // approval: mean reversion plus how typical households feel their net costs
  const hh = snap.personas.filter((x) => x.household);
  const avgPct = hh.reduce((s, x) => s + x.netPct, 0) / hh.length; // + means costs rose
  state.approval = clamp(state.approval + (50 - state.approval) * C.approval_mean_reversion.value - avgPct * C.approval_per_household_pct.value, 10, 95);
  state.approvalPath[t] = round(state.approval);
  snap.approval = state.approvalPath[t];
  state.history[t] = snap;
  // political capital
  state.capital = Math.min(C.capital_max.value, state.capital + C.capital_per_turn.value + (state.approval >= C.capital_bonus_approval_threshold.value ? 1 : 0));
  state.phase = 'result';
}

export function nextTurn(data, cfg, state) {
  if (state.phase !== 'result') return;
  state.turn += 1;
  if (state.turn > TURNS) { state.phase = 'over'; state.pending = null; return; }
  startTurn(data, cfg, state);
}

// ---------- metrics ----------
function policyRows(data, cfg, state, t) {
  const C = cfg.constants;
  const sl = state.sliders;
  const scaleNhe = state.nhePath[t] / C.nhe_start_b.value;
  const scaleGdp = state.gdpPath[t] / C.gdp_start_b.value;
  const rows = [];
  for (const p of data.policy_library) {
    const e = state.enacted[p.id];
    if (!e) continue;
    const ext = cfg.policies[p.id];
    const r = realized(cfg, state, p.id, t);
    const m = effectiveMultiplier(cfg, state, p.id, t);
    const adminAdj = (sl.admin_savings_multiplier - 1) * (p.admin_delta_pct_nhe / 100) * C.nhe_start_b.value;
    const surgeAdj = (sl.utilization_surge_factor - 1) * C.utilization_b_per_coverage_pp.value * Math.max(0, p.coverage_delta_pp);
    const nheYear = p.annual_nhe_delta_b.central + adminAdj + surgeAdj;
    const defScale = p.pathway === 'financing' ? scaleGdp : scaleNhe;
    const defYear = p.federal_deficit_delta_b_yr.central + ext.fed_share * (adminAdj + surgeAdj);
    const yearsSince = (t - e.turn) / 2;
    const amort = yearsSince < C.transition_amortization_years.value && t > e.turn ? p.one_time_cost_b / C.transition_amortization_years.value : 0;
    // partial overlaps (engine_config.supersession.overlaps)
    let ov = 1;
    for (const o of cfg.supersession.overlaps || []) {
      if (o.reduces === p.id && state.enacted[o.when]) ov *= 1 - (1 - o.factor) * realized(cfg, state, o.when, t);
    }
    const ovf = (field) => ((cfg.supersession.overlaps || []).some((o) => o.reduces === p.id && o.fields.includes(field)) ? ov : 1);
    rows.push({
      id: p.id, name: p.name, r, m, overlap: ov,
      nhe_b: nheYear * scaleNhe * m * ovf('nhe_b'),
      deficit_b: defYear * defScale * m * ovf('deficit_b') + amort,
      transition_b: amort,
      coverage_pp: p.coverage_delta_pp * m,
      quality: p.quality_delta * m,
      access: (p.access_delta - (sl.utilization_surge_factor - 1) * C.access_loss_per_coverage_pp_surge.value * Math.max(0, p.coverage_delta_pp)) * m,
      viability: p.provider_viability_delta * m,
      rx_pct: p.rx_price_delta_pct * m,
      admin_pp: p.admin_delta_pct_nhe * sl.admin_savings_multiplier * m * ovf('admin_pp'),
      oop_pct: ext.oop_pct * m * ovf('oop_pct'),
      hi_years: ext.hi_years * m,
    });
  }
  return rows;
}

export function snapshot(data, cfg, state, t) {
  const C = cfg.constants;
  const sl = state.sliders;
  const rows = policyRows(data, cfg, state, t);
  const ev = eventTotals(cfg, state, t);
  const sum = (k) => rows.reduce((s, x) => s + x[k], 0);
  const gdp = state.gdpPath[t];
  const nheBase = state.nhePath[t];
  const scaleNhe = nheBase / C.nhe_start_b.value;
  const evNhe = ev.nhe_b * scaleNhe;
  const nhe = nheBase + sum('nhe_b') + evNhe;
  const nhePct = clamp((100 * nhe) / gdp, 12, 25);

  // coverage: each policy closes a share of the remaining gap
  const u0 = C.uninsured_start_pct.value;
  let gapFactor = 1;
  for (const r of rows) gapFactor *= Math.max(0, 1 - r.coverage_pp / u0);
  const uninsured = Math.max(0, u0 * gapFactor + ev.uninsured_pp);
  const coverage = clamp(100 - uninsured, 85, 100);

  const innovation = 100 + sum('rx_pct') * C.innovation_per_rx_pct.value * sl.rx_innovation_elasticity + ev.innovation;
  const innovationPenalty = Math.max(0, 100 - innovation) * C.quality_per_innovation_point.value;
  const quality = clamp(100 + sum('quality') + ev.quality - innovationPenalty, 40, 140);
  const access = clamp(100 + sum('access') + ev.access, 40, 140);
  const viability = clamp(100 + sum('viability') + ev.viability, 40, 140);
  const rxIndex = clamp(100 - sum('rx_pct') + ev.rx, 40, 160);
  const adminCut = -sum('admin_pp') + ev.admin_pp; // positive = admin share cut
  let oopFactor = 1;
  for (const r of rows) oopFactor *= 1 + r.oop_pct / 100;
  oopFactor *= 1 + ev.oop_pct / 100;
  const oop = C.oop_start_b.value * scaleNhe * oopFactor;
  const oopShare = (100 * oop) / nhe;
  const deficit = sum('deficit_b') + ev.deficit_b;
  const hiYear = clamp(C.hi_trust_fund_year_start.value + sum('hi_years') + ev.hi_years, 2030, 2060);
  const ruralMargin = -2.4 + 0.25 * (coverage - (100 - u0)) + 0.35 * (viability - 100) + ev.rural_pp;

  // private burden: premiums + out-of-pocket + new dedicated health taxes (vs. no-reform baseline, same year)
  const r14 = effectiveMultiplier(cfg, state, 'pol_14', t);
  const privRowsNhe = rows.filter((x) => x.id !== 'pol_14' && x.id !== 'pol_15').reduce((s2, x) => s2 + x.nhe_b, 0) + evNhe;
  const phiBase = C.phi_start_b.value * scaleNhe;
  const premiumFactor = 1 + (privRowsNhe * C.private_premium_share_of_savings.value) / phiBase;
  const phi = phiBase * premiumFactor * (1 - r14);
  const row15 = rows.find((x) => x.id === 'pol_15');
  const newTaxes = row15 ? -(row15.deficit_b - row15.transition_b) : 0;
  const burdenBase = phiBase + C.oop_start_b.value * scaleNhe;
  const burden = phi + oop + newTaxes;
  const burdenPct = 100 * (burden / burdenBase - 1);

  const m = {
    phi, newTaxes, burden, burdenBase, burdenPct, premiumFactor,
    t, gdp, nhe, nheBase, nhePct, coverage, uninsured, quality, access, viability, rxIndex,
    adminCut, adminShareBroad: C.admin_broad_start_pct.value - adminCut, oop, oopShare, deficit, hiYear,
    innovation, innovationPenalty, ruralMargin, rows, events: ev,
  };
  m.personas = personas(data, cfg, state, t, m);
  m.approval = state.approvalPath && state.approvalPath[t] != null ? state.approvalPath[t] : round(state.approval);
  return m;
}

// ---------- personas ----------
export function personas(data, cfg, state, t, m) {
  const C = cfg.constants;
  const P = Object.fromEntries(data.household_stakeholder_personas.map((p) => [p.id, p]));
  const r14 = effectiveMultiplier(cfg, state, 'pol_14', t);
  const r15 = effectiveMultiplier(cfg, state, 'pol_15', t);
  const e14 = state.enacted.pol_14;
  const pt14 = e14 ? lagProgress(t, e14.turn, e14.lag + C.pass_through_extra_lag_years.value, C.lag_exponent.value) : 0;
  // private premium change from national spending changes (single-payer and taxes handled separately)
  const privNhe = m.rows.filter((x) => x.id !== 'pol_14' && x.id !== 'pol_15').reduce((s, x) => s + x.nhe_b, 0) + m.events.nhe_b * (m.nheBase / C.nhe_start_b.value);
  const premiumFactor = 1 + (privNhe * C.private_premium_share_of_savings.value) / (C.phi_start_b.value * (m.nheBase / C.nhe_start_b.value));
  const oopFactor = m.oop / (C.oop_start_b.value * (m.nheBase / C.nhe_start_b.value));
  const hhTax = C.household_tax_rate_pol15.value;
  const exempt = C.household_tax_exempt_income.value;
  const passThrough = state.sliders.pass_through_share ?? C.pass_through_default.value;
  const taxOn = (income) => Math.max(0, income - exempt) * hhTax * r15;
  const out = [];

  const worker = (p, label) => {
    const prem = p.baseline_premium_usd * premiumFactor * (1 - r14);
    const oop = p.baseline_oop_usd * oopFactor;
    const tax = taxOn(p.income_usd);
    const employerBefore = p.employer_contrib_hidden_usd;
    // wages absorb 70% of employer cost changes; the single-payer part arrives on a longer lag
    const ordinary = employerBefore * (premiumFactor - 1) * (1 - r14);
    const fromSinglePayer = -employerBefore * premiumFactor * Math.min(pt14, r14);
    const wage = -passThrough * (ordinary + fromSinglePayer);
    const base = p.baseline_premium_usd + p.baseline_oop_usd;
    const net = (prem - p.baseline_premium_usd) + (oop - p.baseline_oop_usd) + tax - wage;
    return { id: p.id, name: label || p.name, household: true, metric: 'Net yearly health cost change', baseline: base,
      parts: { premium: prem - p.baseline_premium_usd, oop: oop - p.baseline_oop_usd, tax, wage },
      net, netPct: (100 * net) / base, text: '' };
  };
  out.push(worker(P.p_single_worker));
  out.push(worker(P.p_family_four));
  {
    const p = P.p_retired_couple;
    const prem = p.baseline_premium_usd * (1 + (premiumFactor - 1) * 0.5) * (1 - r14);
    const rxAdj = 1 - 0.3 * (m.rxIndex - 100) / 100;
    const oop = p.baseline_oop_usd * oopFactor * rxAdj;
    const tax = taxOn(p.income_usd);
    const base = p.baseline_premium_usd + p.baseline_oop_usd;
    const net = (prem - p.baseline_premium_usd) + (oop - p.baseline_oop_usd) + tax;
    out.push({ id: p.id, name: p.name, household: true, metric: 'Net yearly health cost change', baseline: base,
      parts: { premium: prem - p.baseline_premium_usd, oop: oop - p.baseline_oop_usd, tax, wage: 0 }, net, netPct: (100 * net) / base });
  }
  {
    const p = P.p_small_biz;
    const health = p.baseline_health_spend_usd * premiumFactor * (1 - r14);
    const tax = Math.max(0, p.payroll_usd - C.employer_tax_exempt_payroll.value) * C.employer_tax_rate_pol15.value * r15;
    const net = health - p.baseline_health_spend_usd + tax;
    out.push({ id: p.id, name: p.name, household: false, metric: 'Yearly employer health cost change', baseline: p.baseline_health_spend_usd,
      parts: { premium: health - p.baseline_health_spend_usd, tax }, net, netPct: (100 * net) / p.baseline_health_spend_usd, perFte: net / 18 });
  }
  {
    const p = P.p_rural_hospital;
    out.push({ id: p.id, name: p.name, household: false, metric: 'Operating margin', baseline: p.baseline_margin_pct, value: m.ruralMargin, net: m.ruralMargin - p.baseline_margin_pct });
  }
  {
    const p = P.p_physician;
    const hours = clamp(p.admin_hours_per_week * (1 - m.adminCut / 12), 4, 24);
    const income = p.income_usd * (1 + (m.viability - 100) / 200);
    out.push({ id: p.id, name: p.name, household: false, metric: 'Admin hours a week and income', baseline: p.admin_hours_per_week, value: hours, income, net: hours - p.admin_hours_per_week });
  }
  return out;
}

// ---------- scoring ----------
export function scoreObjective(o, value) {
  const span = o.full - o.zero;
  const frac = clamp((value - o.zero) / span, 0, 1);
  return { frac, points: frac * o.weight };
}

export function metricValue(m, key) {
  switch (key) {
    case 'coverage_pct': return m.coverage;
    case 'nhe_pct_gdp': return m.nhePct;
    case 'deficit_delta_b': return m.deficit;
    case 'quality': return m.quality;
    case 'access': return m.access;
    case 'viability': return m.viability;
    case 'oop_share_pct': return m.oopShare;
    case 'burden_pct': return m.burdenPct;
    case 'rx_index': return m.rxIndex;
    case 'admin_cut_pp': return m.adminCut;
    case 'hi_year': return m.hiYear;
    default: throw new Error(`unknown metric ${key}`);
  }
}

export function score(cfg, m) {
  const items = cfg.objectives.list.map((o) => {
    const value = metricValue(m, o.metric);
    const s = scoreObjective(o, value);
    let points = s.points;
    let note = '';
    if (o.id === 'obj_06' && m.ruralMargin < 0) { points = Math.max(0, points - 2); note = 'Rural hospital margin below 0%: minus 2 points.'; }
    return { ...o, value, frac: s.frac, points, note };
  });
  const raw = items.reduce((s, x) => s + x.points, 0);
  const cap = fiscalCap(cfg, m.deficit);
  const total = cap === null ? raw : Math.min(raw, cap);
  const grade = cfg.objectives.grades.find((g) => total >= g.min - 1e-9).grade;
  return { items, total, grade, raw, cap: cap === null ? 100 : cap, capped: cap !== null && raw > cap };
}

// Fiscal solvency cap (Gemini QA P0-1): above the threshold of new borrowing, the total score is capped.
// Returns null when the deficit is at or under the threshold.
export function fiscalCap(cfg, deficitB) {
  const f = cfg.objectives.fiscal_cap;
  if (!f || !(deficitB > f.threshold_b)) return null;
  return Math.max(0, f.cap_at_threshold - ((deficitB - f.threshold_b) / 100) * f.points_per_100b);
}

// ---------- strategy label for the end screen ----------
export function strategyProfile(data, cfg, state) {
  const counts = {};
  for (const id of Object.keys(state.enacted)) {
    const p = data.policy_library.find((x) => x.id === id);
    counts[p.pathway] = (counts[p.pathway] || 0) + 1;
  }
  let label = 'The Caretaker';
  let blurb = 'You changed little. The system drifted on its own course.';
  const n = Object.keys(state.enacted).length;
  if (state.enacted.pol_14) { label = 'The Beveridge Builder'; blurb = 'You built one public plan for everyone.'; }
  else if (state.enacted.pol_12) { label = 'The Bismarck Builder'; blurb = 'You built universal coverage through regulated private and nonprofit plans.'; }
  else if (state.enacted.pol_10 || state.enacted.pol_11) { label = 'The Competition Architect'; blurb = 'You used a public plan to compete with private insurers.'; }
  else if ((counts.market_oriented || 0) >= 3) { label = 'The Market Engineer'; blurb = 'You leaned on prices, competition and tax incentives.'; }
  else if ((counts.incremental || 0) + (counts.supply_side || 0) >= 3) { label = 'The Incrementalist'; blurb = 'You strengthened the system you inherited, step by step.'; }
  else if (n > 0) { label = 'The Pragmatist'; blurb = 'You mixed ideas from several pathways.'; }
  return { label, blurb, counts };
}

// projection: same game with every enacted policy fully phased in (no new events)
export function fullPhaseInProjection(data, cfg, state) {
  const clone = JSON.parse(JSON.stringify(state));
  const t = TURNS;
  for (const id of Object.keys(clone.enacted)) clone.enacted[id].turn = -100;
  clone.events = clone.events.filter((e) => cfg.events[e.id].permanent);
  return snapshot(data, cfg, clone, t);
}

export function finalReport(data, cfg, state) {
  const m = state.history[Math.min(state.turn, TURNS)] || state.history[state.history.length - 1];
  return { metrics: m, score: score(cfg, m), profile: strategyProfile(data, cfg, state), projection: fullPhaseInProjection(data, cfg, state) };
}

// ---------- save / load ----------
export const SAVE_KEY = 'healthcare_architect_save_v1';
export function serialize(state) {
  const { history, ...rest } = state; // history is recomputed on load
  return JSON.stringify(rest);
}
export function deserialize(data, cfg, json) {
  const s = JSON.parse(json);
  if (s.version !== 1) throw new Error('Unknown save version');
  s.history = [];
  const upTo = s.phase === 'result' || s.phase === 'over' ? Math.min(s.turn, TURNS) : s.turn - 1;
  for (let t = 0; t <= upTo; t += 1) s.history[t] = snapshot(data, cfg, s, t);
  return s;
}
