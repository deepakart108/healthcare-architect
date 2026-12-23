// The Healthcare Architect — user interface. All simulation math lives in engine.mjs.
import * as E from './engine.mjs';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VERSION = 'v0.1.0';

let DATA; let CFG; let SOURCES; let state = null;
const ui = { tab: 'bills', filter: 'all', selected: null, capital: 0 };

const TAG_LABEL = { OBSERVED_DATA: 'Observed data', RESEARCH_ESTIMATE: 'Research estimate', CONTESTED_FINDING: 'Contested', GAMEPLAY_ASSUMPTION: 'Game assumption' };
const tagHtml = (t) => `<span class="tag ${esc(t)}" title="${esc(TAG_LABEL[t] || t)}">${esc(TAG_LABEL[t] || t)}</span>`;

const SLIDER_HELP = {
  admin_savings_multiplier: 'How much of the paperwork savings that unified systems promise actually shows up. 1.0 = the dataset’s central estimate.',
  utilization_surge_factor: 'How much more care people use once it is cheaper or newly covered. Higher means bigger cost increases from coverage expansions.',
  rx_innovation_elasticity: 'How strongly lower drug prices reduce future drug development. Contested among economists.',
  gdp_growth_annual_pct: 'Nominal economic growth per year. Faster growth shrinks health spending as a share of GDP.',
  political_polarization: 'How hard partisanship makes complex bills. Multiplies the Congress setting.',
};

// ---------- formatting ----------
function money(b, signed = false) {
  const sign = b < 0 ? '−' : (signed && b > 0 ? '+' : '');
  const a = Math.abs(b);
  const s = a >= 1000 ? `$${(a / 1000).toFixed(2)}T` : `$${a >= 100 ? Math.round(a) : a.toFixed(a < 10 ? 1 : 0)}B`;
  return sign + s;
}
const usd = (x, signed = false) => `${x < 0 ? '−' : (signed && x > 0 ? '+' : '')}$${Math.round(Math.abs(x)).toLocaleString('en-US')}`;
const pct = (x, d = 1, signed = false) => `${x < 0 ? '−' : (signed && x > 0 ? '+' : '')}${Math.abs(x).toFixed(d)}%`;
const num = (x, d = 1, signed = false) => `${x < 0 ? '−' : (signed && x > 0 ? '+' : '')}${Math.abs(x).toFixed(d)}`;

function fmtObjective(o, v) {
  switch (o.metric) {
    case 'coverage_pct': return pct(v, 1);
    case 'nhe_pct_gdp': return pct(v, 2);
    case 'deficit_delta_b': return `${money(v, true)}/yr`;
    case 'burden_pct': return pct(v, 1, true);
    case 'admin_cut_pp': return `${num(v, 2)} pp`;
    case 'hi_year': return String(Math.round(v));
    default: return num(v, 1);
  }
}
function fmtTarget(o) {
  const f = fmtObjective(o, o.full);
  return o.higher_is_better ? `Full points at ${f} or better` : `Full points at ${f} or lower`;
}

// ---------- storage ----------
function save() {
  try { if (state) localStorage.setItem(E.SAVE_KEY, E.serialize(state)); } catch { /* private mode: play without saving */ }
}
function loadSaved() {
  try {
    const raw = localStorage.getItem(E.SAVE_KEY);
    return raw ? E.deserialize(DATA, CFG, raw) : null;
  } catch { return null; }
}
function clearSave() { try { localStorage.removeItem(E.SAVE_KEY); } catch { /* ignore */ } }

// ---------- screens ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
}

function renderIntro() {
  show('screen-intro');
  const saved = loadSaved();
  $('#continue-box').hidden = !(saved && saved.phase !== 'over');
  const box = $('#sliders');
  box.innerHTML = DATA.simulation_config.assumption_sliders_v0_3.map((s) => `
    <div class="slider">
      <label for="sl-${s.id}">${esc(s.label)} <output id="out-${s.id}">${s.default}</output></label>
      <input type="range" id="sl-${s.id}" name="${s.id}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.default}" aria-describedby="help-${s.id}">
      <p class="hint" id="help-${s.id}">${esc(SLIDER_HELP[s.id] || '')} Range ${s.min}–${s.max}, default ${s.default}.</p>
    </div>`).join('');
  box.oninput = (e) => { if (e.target.type === 'range') $(`#out-${e.target.name}`).textContent = e.target.value; };
  const params = new URLSearchParams(location.search);
  if (params.get('seed')) $('#seed').value = params.get('seed').replace(/\D/g, '').slice(0, 9);
}

function newGameFromForm(ev) {
  ev.preventDefault();
  const f = new FormData($('#setup'));
  const sliders = {};
  for (const s of DATA.simulation_config.assumption_sliders_v0_3) sliders[s.id] = Number(f.get(s.id));
  sliders.pass_through_share = Number(f.get('pass_through_share') ?? 0);
  const seedRaw = String(f.get('seed') || '').replace(/\D/g, '');
  const seed = seedRaw ? Number(seedRaw) : Math.floor(Math.random() * 1e9);
  state = E.createGame(DATA, CFG, { seed, difficulty: f.get('difficulty'), sliders });
  Object.assign(ui, { tab: 'bills', filter: 'all', selected: null, capital: 0 });
  const url = new URL(location.href); url.searchParams.set('seed', String(seed)); history.replaceState(null, '', url);
  save();
  renderGame(true);
}

// ---------- game ----------
function current() { return state.history[state.turn - (state.phase === 'decide' ? 1 : 0)] || state.history[state.history.length - 1]; }

function renderGame(focusTop = false) {
  if (state.phase === 'over') { renderEnd(); return; }
  show('screen-game');
  renderStatus();
  renderEvent();
  renderScorecard();
  renderAction();
  renderTabs();
  if (focusTop) $('#statusbar').scrollIntoView({ block: 'start' });
}

function leanText() {
  const L = state.lean;
  if (Math.abs(L) < 0.02) return 'Balanced';
  const pts = Math.round(Math.abs(L) * 100);
  return L > 0 ? `Market bills +${pts} pts` : `Public-plan and tax bills +${pts} pts`;
}

function renderStatus() {
  const C = CFG.constants;
  const pips = '●'.repeat(state.capital) + '○'.repeat(Math.max(0, C.capital_max.value - state.capital));
  $('#statusbar').innerHTML = `
    <span class="when">${esc(E.turnLabel(state.turn))}</span>
    <span class="stat">Turn <b>${state.turn}</b> of ${E.TURNS}</span>
    <span class="stat">Approval <b>${Math.round(state.approval)}%</b></span>
    <span class="stat">Political capital <span class="pips" aria-hidden="true">${pips}</span><span class="sr">${state.capital} of ${C.capital_max.value}</span></span>
    <span class="stat">Congress lean <b>${esc(leanText())}</b></span>
    <span class="stat">${esc(CFG.difficulty[state.difficulty].label)} · seed <b>${state.seed}</b></span>`;
}

function eventEffectsText(ev) {
  const d = CFG.events[ev.id];
  if (d.kind === 'election') return ev.lean >= 0 ? `New lean: market-oriented bills +${Math.round(ev.lean * 100)} pts; public option, multipayer, single-payer and tax bills −${Math.round(ev.lean * 100)} pts.` : `New lean: public option, multipayer, single-payer and tax bills +${Math.round(-ev.lean * 100)} pts; market-oriented bills −${Math.round(-ev.lean * 100)} pts.`;
  const bits = [];
  if (d.nhe_shock_b) bits.push(`health spending ${money(d.nhe_shock_b, true)}/yr${d.permanent ? '' : ' for a year'}`);
  if (d.gdp_growth_pp) bits.push(`economic growth ${num(d.gdp_growth_pp, 1, true)} pts for a year`);
  if (d.uninsured_pp) bits.push(`uninsured ${num(d.uninsured_pp, 1, true)} pts, easing over 2 years`);
  if (d.federal_deficit_b) bits.push(`deficit ${money(d.federal_deficit_b, true)}/yr for a year`);
  if (d.quality_delta) bits.push(`quality ${num(d.quality_delta, 0, true)}`);
  if (d.access_delta) bits.push(`access ${num(d.access_delta, 0, true)}`);
  if (d.provider_viability_delta) bits.push(`provider viability ${num(d.provider_viability_delta, 0, true)}`);
  if (d.rx_index_delta) bits.push(`drug affordability ${num(d.rx_index_delta, 0, true)}`);
  if (d.nhe_growth_pp) bits.push(`health cost growth ${num(d.nhe_growth_pp, 1, true)} pts for a year`);
  if (d.household_oop_pct) bits.push(`out-of-pocket costs ${pct(d.household_oop_pct, 0, true)}`);
  if (d.admin_delta_pct_nhe) bits.push(`admin costs +${d.admin_delta_pct_nhe} pp for 2 years`);
  if (d.approval_delta) bits.push(`approval ${num(d.approval_delta, 0, true)}`);
  if (d.congress_modifier_delta) bits.push(`every bill +${Math.round(d.congress_modifier_delta * 100)} pts for a year`);
  if (d.passage_prob_shock) bits.push(`complex bills ${Math.round(d.passage_prob_shock * 100)} pts for a year; unfinished mandates take a year longer`);
  return bits.join('; ') + '.';
}

function renderEvent() {
  const ev = state.phase === 'decide' ? state.pending : null;
  if (!ev) { $('#event-box').innerHTML = ''; return; }
  const d = CFG.events[ev.id];
  const src = DATA.events_library.find((x) => x.id === ev.id);
  $('#event-box').innerHTML = `
    <section class="event" aria-labelledby="ev-title">
      <p class="kicker">Breaking · ${esc(E.turnLabel(state.turn))}</p>
      <h3 id="ev-title">${esc(d.headline)}</h3>
      <p>${esc(d.text)}</p>
      <p class="hint"><b>Effects:</b> ${esc(eventEffectsText(ev))}</p>
      <details class="drawer"><summary>Show source and odds</summary>
        <div class="eq">Event ${esc(ev.id)} from the research dataset (${esc(src.name)}).
Dataset weight ${src.probability}. Each turn from turn 2 there is a ${Math.round(CFG.constants.event_chance_per_turn.value * 100)}% chance of one event, drawn by these weights. Elections happen at the start of turns ${CFG.constants.election_turns.value.join(', ')}.</div>
        <p>${tagHtml('GAMEPLAY_ASSUMPTION')} Sizes come from the dataset; timing and duration are game assumptions.</p>
      </details>
    </section>`;
}

function eqFor(o, m) {
  const C = CFG.constants;
  const sc = (m.nheBase / C.nhe_start_b.value).toFixed(3);
  switch (o.metric) {
    case 'coverage_pct': {
      const parts = m.rows.filter((r) => Math.abs(r.coverage_pp) > 1e-6).map((r) => `${r.id}: ${num(r.coverage_pp, 2, true)} pp`).join(', ') || 'none yet';
      return `Uninsured = 7.9% × Π(1 − policy gain ÷ 7.9) + event effects
= ${m.uninsured.toFixed(2)}%  →  coverage ${m.coverage.toFixed(2)}%
Policy gains now (after phase-in): ${parts}
Event effect: ${num(m.events.uninsured_pp, 2, true)} pp. Bounds 85–100%.`;
    }
    case 'nhe_pct_gdp':
      return `Health spending share = 100 × spending ÷ GDP
Spending = no-reform path ${money(m.nheBase)} + policies ${money(m.rows.reduce((s, r) => s + r.nhe_b, 0), true)} + events ${money(m.events.nhe_b * Number(sc), true)} = ${money(m.nhe)}
GDP = ${money(m.gdp)} (growth ${state.sliders.gdp_growth_annual_pct}%/yr, recessions lower it)
No-reform spending grows ${C.baseline_nhe_growth_pct_yr.value}%/yr (game assumption). Result ${m.nhePct.toFixed(2)}%.`;
    case 'deficit_delta_b': {
      const parts = m.rows.map((r) => `${r.id} ${money(r.deficit_b, true)}`).join(', ') || 'none yet';
      return `Added federal deficit = Σ policy effects (after phase-in, grown with spending) + transition costs spread over ${C.transition_amortization_years.value} years + events
Policies: ${parts}
Events: ${money(m.events.deficit_b, true)}. Total ${money(m.deficit, true)}/yr.
This is new federal borrowing caused by your laws and shocks. Money already flowing through Medicare, Medicaid and other programs stays in the no-reform baseline, so a gap between a new program's cost and its dedicated taxes is not automatically new deficit.`;
    }
    case 'quality': return `Quality = 100 + Σ policy quality effects ${num(m.rows.reduce((s, r) => s + r.quality, 0), 1, true)} + events ${num(m.events.quality, 1, true)} − drug-innovation penalty ${m.innovationPenalty.toFixed(1)}
Innovation index ${m.innovation.toFixed(1)}: each 1% drug price cut lowers it ${C.innovation_per_rx_pct.value} × your R&D sensitivity setting; each point below 100 costs ${C.quality_per_innovation_point.value} quality. Bounds 40–140.`;
    case 'access': return `Access = 100 + Σ policy access effects ${num(m.rows.reduce((s, r) => s + r.access, 0), 1, true)} + events ${num(m.events.access, 1, true)}
A demand-surge setting above 1.0 subtracts ${C.access_loss_per_coverage_pp_surge.value} per pp of coverage gained. Bounds 40–140.
A $0 bill is not care delivered. Among insured adults who needed prior authorization in the past two years, 48% said care was delayed and 43% said it was denied (KFF poll, July 2025). The game never counts delayed or denied care as savings: prior-auth automation saves money through less paperwork, per the dataset.`;
    case 'viability': return `Provider viability = 100 + Σ policy effects ${num(m.rows.reduce((s, r) => s + r.viability, 0), 1, true)} + events ${num(m.events.viability, 1, true)}
Rural hospital margin = −2.4% + 0.25 × coverage gain + 0.35 × (viability − 100) + events = ${pct(m.ruralMargin, 1)}. Below 0% costs 2 points.`;
    case 'burden_pct': return `Household and employer health costs = premiums + out-of-pocket + new dedicated health taxes, compared with no reform in the same year
Premiums ${money(m.phi)} + out-of-pocket ${money(m.oop)} + new taxes ${money(m.newTaxes)} = ${money(m.burden)}
No-reform level ${money(m.burdenBase)} → ${pct(m.burdenPct, 1, true)}
Premiums move with ${Math.round(C.private_premium_share_of_savings.value * 100)}% of national spending changes (private insurance's share of spending); single-payer replaces them.
Out-of-pocket share of spending: ${m.oopShare.toFixed(2)}% (spec target ≈ 5.3%).`;
    case 'rx_index': return `Drug affordability = 100 − Σ policy drug-price changes ${num(m.rows.reduce((s, r) => s + r.rx_pct, 0), 1, true)}% + events ${num(m.events.rx, 1, true)} = ${m.rxIndex.toFixed(1)}`;
    case 'admin_cut_pp': return `Admin cut = Σ policy admin changes × your admin-savings setting (${state.sliders.admin_savings_multiplier}) − event setbacks = ${m.adminCut.toFixed(2)} pp of health spending
Broad admin share (contested measure): ${m.adminShareBroad.toFixed(1)}% (from 34.2%).`;
    case 'hi_year': return `Trust fund year = 2040 (CBO) + Σ policy effects ${num(m.rows.reduce((s, r) => s + r.hi_years, 0), 1, true)} + events ${num(m.events.hi_years, 1, true)} = ${m.hiYear.toFixed(1)}
Policy effects on the trust fund are game assumptions. The 2025 Medicare Trustees projected 2033 instead of 2040.`;
    default: return '';
  }
}

function objTag(o) {
  return { coverage_pct: 'OBSERVED_DATA', nhe_pct_gdp: 'OBSERVED_DATA', deficit_delta_b: 'RESEARCH_ESTIMATE', burden_pct: 'GAMEPLAY_ASSUMPTION', hi_year: 'CONTESTED_FINDING', admin_cut_pp: 'CONTESTED_FINDING' }[o.metric] || 'GAMEPLAY_ASSUMPTION';
}

function deficitAlertHtml(m, sc) {
  const f = CFG.objectives.fiscal_cap;
  if (!f || !(m.deficit > f.threshold_b)) return '';
  const capText = sc.capped ? `Your score is capped at ${sc.cap.toFixed(0)} (it would be ${sc.raw.toFixed(0)} otherwise).` : `Scores are capped at ${sc.cap.toFixed(0)} while this lasts.`;
  return `<div class="alert"><b>CRITICAL DEFICIT ALERT</b><p>New federal borrowing is ${esc(money(m.deficit))} a year, above the ${esc(money(f.threshold_b))} limit. ${esc(capText)} A plan this unfunded would be very hard to sustain. Pass financing, or cut costs, to lift the cap.</p></div>`;
}

function renderDeficitAlert(m, sc) {
  $('#deficit-alert').innerHTML = deficitAlertHtml(m, sc);
}

function renderScorecard() {
  const m = current();
  const sc = E.score(CFG, m);
  $('#score-total').textContent = `Score now ${sc.total.toFixed(0)} of 100 (${sc.grade}). Judged at the end of Fall 2033.`;
  renderDeficitAlert(m, sc);
  $('#scorecard').innerHTML = sc.items.map((o) => {
    const cls = o.frac >= 0.8 ? 'good' : o.frac >= 0.4 ? 'mid' : 'low';
    return `<article class="tile">
      <h3>${esc(o.name)}</h3>
      <div class="val">${esc(fmtObjective(o, o.value))}</div>
      <div class="tgt">${esc(fmtTarget(o))}</div>
      <div class="bar ${cls}" role="img" aria-label="${o.points.toFixed(1)} of ${o.weight} points"><i style="width:${(100 * o.points / o.weight).toFixed(0)}%"></i></div>
      <div class="pts">${o.points.toFixed(1)} / ${o.weight} pts</div>
      <details class="drawer"><summary>Show equation and source</summary>
        <div class="eq">${esc(eqFor(o, m))}</div>
        <p class="hint">${tagHtml(objTag(o))} Scoring: 0 points at ${esc(fmtObjective(o, o.zero))}, full at ${esc(fmtObjective(o, o.full))}, straight line between. Spec target: ${esc(o.spec_target)}.${o.calibrated ? ' Threshold set by balance testing.' : ''} ${esc(o.note || '')}</p>
      </details>
    </article>`;
  }).join('');
}

function billById(id) { return DATA.policy_library.find((p) => p.id === id); }

function renderAction() {
  const z = $('#action-zone');
  if (state.phase === 'result') { renderResult(); return; }
  if (ui.selected) { renderDecide(ui.selected); return; }
  z.innerHTML = `<section class="decide" aria-labelledby="act-title">
    <h2 id="act-title">Your move this session</h2>
    <p>Pick one bill from the list below to bring to a vote, or spend the session building support.</p>
    <div class="actions">
      <button type="button" class="btn" id="btn-townhall">Hold town halls instead (+${CFG.constants.townhall_capital.value} capital, +${CFG.constants.townhall_approval.value} approval)</button>
    </div>
  </section>`;
  $('#btn-townhall').onclick = () => { E.townHall(DATA, CFG, state); save(); renderGame(); focusResult(); };
}

function renderDecide(id) {
  const p = billById(id);
  const ext = CFG.policies[id];
  const maxSpend = Math.min(CFG.constants.capital_spend_max.value, state.capital);
  ui.capital = Math.min(ui.capital, maxSpend);
  const br = E.passageBreakdown(DATA, CFG, state, id, ui.capital);
  const btns = Array.from({ length: maxSpend + 1 }, (_, k) => `<button type="button" class="btn small" data-cap="${k}" aria-pressed="${k === ui.capital}">${k}</button>`).join('');
  $('#action-zone').innerHTML = `<section class="decide" aria-labelledby="dec-title">
    <p class="kicker pathway">${esc(CFG.pathways[p.pathway].label)}</p>
    <h2 id="dec-title" tabindex="-1">Vote on ${esc(p.name)}</h2>
    <p>${esc(ext.summary)}</p>
    <p><b>Spend political capital?</b> Each point adds ${Math.round(CFG.constants.capital_pp_per_point.value * 100)} pts to the chance. You have ${state.capital}.</p>
    <div class="capital" role="group" aria-label="Political capital to spend">${btns}</div>
    <p>Chance of passing: <span class="chance">${Math.round(br.p * 100)}%</span></p>
    <details class="drawer"><summary>Show how the chance is calculated</summary>
      <div class="tablewrap"><table><tbody>${br.terms.map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${x.value >= 0 ? '+' : '−'}${Math.abs(x.value * 100).toFixed(1)} pts</td></tr>`).join('')}
      <tr><th>Total (kept between 5% and 98%)</th><th class="num">${Math.round(br.p * 100)}%</th></tr></tbody></table></div>
    </details>
    <div class="actions">
      <button type="button" class="btn primary" id="btn-vote">Call the vote</button>
      <button type="button" class="btn" id="btn-cancel">Choose another bill</button>
    </div>
  </section>`;
  for (const b of document.querySelectorAll('[data-cap]')) b.onclick = () => { ui.capital = Number(b.dataset.cap); renderDecide(id); $(`[data-cap="${ui.capital}"]`).focus(); };
  $('#btn-vote').onclick = () => {
    E.propose(DATA, CFG, state, id, ui.capital);
    ui.selected = null; ui.capital = 0; save(); renderGame(); focusResult();
  };
  $('#btn-cancel').onclick = () => { ui.selected = null; renderAction(); document.querySelector(`[data-bill="${id}"]`)?.focus(); };
}

function focusResult() {
  const h = $('#res-title');
  if (h) { h.scrollIntoView({ block: 'center' }); h.focus({ preventScroll: true }); }
}

function scoreDelta() {
  const t = state.turn;
  const before = E.score(CFG, state.history[t - 1]).total;
  const after = E.score(CFG, state.history[t]).total;
  return after - before;
}

function renderResult() {
  const r = state.lastResult;
  const last = state.turn >= E.TURNS;
  const nextLabel = last ? 'See your final report' : `Continue to ${E.turnLabel(state.turn + 1)}`;
  const d = scoreDelta();
  let body;
  if (r.type === 'townhall') {
    body = `<h3 id="res-title" tabindex="-1">You spent the session on the road</h3><p>Town halls and coalition meetings: +${CFG.constants.townhall_capital.value} political capital and +${CFG.constants.townhall_approval.value} approval.</p>`;
  } else {
    const p = billById(r.id);
    body = `<h3 id="res-title" tabindex="-1">${r.passed ? 'Passed' : 'Failed'}: ${esc(p.name)}</h3>
      <p>Chance was ${Math.round(r.p * 100)}%; the roll was ${Math.round(r.roll * 100)} (passes below ${Math.round(r.p * 100)}).${r.capitalSpent ? ` You spent ${r.capitalSpent} capital.` : ''}</p>
      <p>${r.passed ? `It phases in over about ${state.enacted[r.id].lag} years, so most of its effect comes later.` : 'Approval dipped. You can try again in a later session.'}</p>`;
  }
  $('#action-zone').innerHTML = `<section class="result ${r.type === 'vote' ? (r.passed ? 'pass' : 'fail') : ''}" aria-live="polite">
    ${body}
    <p class="hint">Score this half-year: ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} points.</p>
    <div class="actions"><button type="button" class="btn primary" id="btn-next">${esc(nextLabel)}</button></div>
  </section>`;
  $('#btn-next').onclick = () => { E.nextTurn(DATA, CFG, state); save(); renderGame(true); };
}

function effectRows(p) {
  const ext = CFG.policies[p.id];
  const cls = (v, goodIfNeg) => (Math.abs(v) < 1e-9 ? 'flat' : ((v < 0) === goodIfNeg ? 'up' : 'down'));
  const rows = [
    ['Health spending', `${money(p.annual_nhe_delta_b.central, true)}/yr`, cls(p.annual_nhe_delta_b.central, true)],
    ['Federal deficit', `${money(p.federal_deficit_delta_b_yr.central, true)}/yr`, cls(p.federal_deficit_delta_b_yr.central, true)],
    ['Coverage', `${num(p.coverage_delta_pp, 1, true)} pp`, cls(p.coverage_delta_pp, false)],
    ['Drug prices', pct(p.rx_price_delta_pct, 0, true), cls(p.rx_price_delta_pct, true)],
    ['Quality', num(p.quality_delta, 0, true), cls(p.quality_delta, false)],
    ['Access', num(p.access_delta, 0, true), cls(p.access_delta, false)],
    ['Providers', num(p.provider_viability_delta, 0, true), cls(p.provider_viability_delta, false)],
    ['Out-of-pocket', pct(ext.oop_pct, 0, true), cls(ext.oop_pct, true)],
  ];
  return `<dl class="effects">${rows.map(([k, v, c]) => `<div><dt>${k}</dt><dd class="${c}">${v}</dd></div>`).join('')}</dl>`;
}

function stakeholderText(p) {
  return Object.entries(p.stakeholders).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ');
}

function billCard(p) {
  const ext = CFG.policies[p.id];
  const law = state.enacted[p.id];
  const chk = E.canPropose(CFG, state, p.id);
  const can = chk.ok && state.phase === 'decide';
  const chance = chk.ok ? Math.round(E.passageBreakdown(DATA, CFG, state, p.id, 0).p * 100) : null;
  let statusLine = '';
  if (law) {
    const r = E.lagProgress(state.phase === 'decide' ? state.turn - 1 : state.turn, law.turn, law.lag, CFG.constants.lag_exponent.value);
    statusLine = `<p class="hint">Law since ${esc(E.turnLabel(law.turn))}. Phased in ${Math.round(r * 100)}%.</p><div class="prog" role="img" aria-label="${Math.round(r * 100)}% phased in"><i style="width:${Math.round(r * 100)}%"></i></div>`;
  } else if (!chk.ok) statusLine = `<p class="hint">${esc(chk.why)}</p>`;
  const tries = state.attempts[p.id] ? ` · ${state.attempts[p.id]} failed vote${state.attempts[p.id] > 1 ? 's' : ''}` : '';
  return `<article class="card ${law ? 'law' : ''} ${!chk.ok && !law ? 'blocked' : ''}">
    <div class="meta"><span class="pathway">${esc(CFG.pathways[p.pathway].short)}</span>${tagHtml(p.tag)}<span>Phase-in ${p.lag_years} yr</span><span>Tier ${ext.tier}</span></div>
    <h3>${esc(p.name)}</h3>
    <p>${esc(ext.summary)}</p>
    <p class="hint"><b>For:</b> ${esc(ext.pro)} <b>Against:</b> ${esc(ext.con)}</p>
    <p class="hint">Central estimate once fully phased in:</p>
    ${effectRows(p)}
    <details class="drawer"><summary>Show ranges, source and stakeholders</summary>
      <div class="eq">Health spending: low ${money(p.annual_nhe_delta_b.low, true)}, central ${money(p.annual_nhe_delta_b.central, true)}, high ${money(p.annual_nhe_delta_b.high, true)} per year
Deficit: low ${money(p.federal_deficit_delta_b_yr.low, true)}, central ${money(p.federal_deficit_delta_b_yr.central, true)}, high ${money(p.federal_deficit_delta_b_yr.high, true)} per year
Admin: ${num(p.admin_delta_pct_nhe, 1, true)} pp of spending · one-time cost ${money(p.one_time_cost_b)} (spread over 5 years)
Base chance of passing: ${Math.round(p.base_passage_prob * 100)}%
Stakeholder ratings (−10 to +10): ${stakeholderText(p)}
Phase-in: effect × (years since passage ÷ ${p.lag_years})^0.85, capped at 1
The game uses the central estimate. Out-of-pocket change and trust-fund effect are game assumptions (${pct(ext.oop_pct, 0, true)}, ${num(ext.hi_years, 1, true)} yrs).</div>
      <p class="hint">Source (research dataset): ${esc(p.source)} ${tagHtml(p.tag)}</p>
    </details>
    ${statusLine}
    ${can ? `<p>Chance now: <span class="chance">${chance}%</span>${tries}</p><button type="button" class="btn" data-bill="${p.id}">Bring to a vote</button>` : ''}
  </article>`;
}

function renderBills() {
  const filters = [['all', 'All'], ...Object.entries(CFG.pathways).map(([k, v]) => [k, v.label]), ['laws', 'Laws passed']];
  $('#filters').innerHTML = filters.map(([k, v]) => `<button type="button" class="chip" data-filter="${k}" aria-pressed="${ui.filter === k}">${esc(v)}</button>`).join('');
  for (const b of document.querySelectorAll('[data-filter]')) b.onclick = () => { ui.filter = b.dataset.filter; renderBills(); $(`[data-filter="${ui.filter}"]`).focus(); };
  const list = DATA.policy_library.filter((p) => (ui.filter === 'all' ? true : ui.filter === 'laws' ? state.enacted[p.id] : p.pathway === ui.filter));
  list.sort((a, b) => (E.canPropose(CFG, state, b.id).ok - E.canPropose(CFG, state, a.id).ok));
  $('#bills').innerHTML = list.map(billCard).join('') || '<p class="hint">Nothing here yet.</p>';
  for (const b of document.querySelectorAll('[data-bill]')) b.onclick = () => { ui.selected = b.dataset.bill; ui.capital = 0; renderAction(); const h = $('#dec-title'); h.scrollIntoView({ block: 'start' }); h.focus({ preventScroll: true }); };
}

function personaCard(x) {
  if (x.household) {
    const cls = x.net > 1 ? 'down' : x.net < -1 ? 'up' : 'flat';
    return `<article class="card"><h3>${esc(x.name)}</h3>
      <p>Net yearly health costs: <b class="${cls}">${usd(x.net, true)}</b> (${pct(x.netPct, 0, true)} of today's ${usd(x.baseline)})</p>
      <dl class="effects">
        <div><dt>Premiums</dt><dd>${usd(x.parts.premium, true)}</dd></div>
        <div><dt>Out-of-pocket</dt><dd>${usd(x.parts.oop, true)}</dd></div>
        <div><dt>New health taxes</dt><dd>${usd(x.parts.tax, true)}</dd></div>
        <div><dt>Wage change</dt><dd>${usd(x.parts.wage, true)}</dd></div>
      </dl></article>`;
  }
  if (x.id === 'p_small_biz') {
    const cls = x.net > 1 ? 'down' : x.net < -1 ? 'up' : 'flat';
    return `<article class="card"><h3>${esc(x.name)}</h3><p>Employer health costs: <b class="${cls}">${usd(x.net, true)}</b> a year (${usd(x.perFte, true)} per worker; today ${usd(x.baseline)})</p>
      <dl class="effects"><div><dt>Premiums</dt><dd>${usd(x.parts.premium, true)}</dd></div><div><dt>Payroll health tax</dt><dd>${usd(x.parts.tax, true)}</dd></div></dl></article>`;
  }
  if (x.id === 'p_rural_hospital') {
    return `<article class="card"><h3>${esc(x.name)}</h3><p>Operating margin: <b class="${x.value >= 0 ? 'up' : 'down'}">${pct(x.value, 1)}</b> (today ${pct(x.baseline, 1)})</p><p class="hint">Rises with coverage gains and provider viability; falls with closures.</p></article>`;
  }
  return `<article class="card"><h3>${esc(x.name)}</h3><p>Paperwork: <b>${x.value.toFixed(1)} hours a week</b> (today ${x.baseline})</p><p>Practice income: <b>${usd(x.income)}</b> (today $265,000)</p></article>`;
}

function renderPeople() {
  const m = current();
  $('#people').innerHTML = m.personas.map(personaCard).join('') + `<details class="drawer"><summary>Show how these are calculated</summary><div class="eq">Net cost change = premiums + out-of-pocket + new health taxes − wage gains
Premiums follow private insurance's share (31%) of national spending changes; single-payer replaces them.
New health taxes (if the financing package passes): ${(CFG.constants.household_tax_rate_pol15.value * 100).toFixed(1)}% of household income above $${CFG.constants.household_tax_exempt_income.value.toLocaleString('en-US')}; ${(CFG.constants.employer_tax_rate_pol15.value * 100).toFixed(1)}% of payroll above $500k for employers.
Wages: this game returns ${Math.round((state.sliders.pass_through_share ?? 0) * 100)}% of employer health savings to workers (set at the start; the research dataset estimates 70% over about 3 years). At 0% the people's numbers are direct cash flow only.
Retirees' drug costs fall with the drug affordability index. Physician paperwork falls with the admin cut.
People's net costs feed public approval every half-year. ${'Persona details are in the research dataset; all formulas here are game assumptions.'}</div></details>`;
}

function renderLedger() {
  const laws = Object.entries(state.enacted).sort((a, b) => a[1].turn - b[1].turn);
  const lawsHtml = laws.length ? `<ul class="log">${laws.map(([id, e]) => `<li><b>${esc(billById(id).name)}</b> — passed ${esc(E.turnLabel(e.turn))}</li>`).join('')}</ul>` : '<p class="hint">No laws yet.</p>';
  const items = state.log.slice().reverse().map((x) => {
    if (x.type === 'event') return `<li>${esc(E.turnLabel(x.turn))}: ${esc(CFG.events[x.id].headline)}</li>`;
    if (x.type === 'townhall') return `<li>${esc(E.turnLabel(x.turn))}: town halls</li>`;
    return `<li>${esc(E.turnLabel(x.turn))}: vote on ${esc(billById(x.id).name)} — ${x.passed ? 'passed' : 'failed'} (${Math.round(x.p * 100)}% chance)</li>`;
  }).join('');
  $('#ledger').innerHTML = `<h3>Laws</h3>${lawsHtml}<h3>Log</h3><ul class="log">${items || '<li>Nothing yet.</li>'}</ul>
    <div class="actions"><button type="button" class="btn small" id="btn-abandon">Start over</button></div>`;
  $('#btn-abandon').onclick = (e) => {
    const b = e.currentTarget;
    if (b.dataset.armed) { clearSave(); state = null; renderIntro(); window.scrollTo(0, 0); return; }
    b.dataset.armed = '1'; b.textContent = 'Tap again to end this game and start over';
  };
}

function renderTabs() {
  for (const b of document.querySelectorAll('.tab')) {
    b.setAttribute('aria-pressed', String(b.dataset.tab === ui.tab));
    b.onclick = () => { ui.tab = b.dataset.tab; renderTabs(); };
  }
  for (const id of ['bills', 'people', 'ledger']) $(`#tab-${id}`).hidden = ui.tab !== id;
  if (ui.tab === 'bills') renderBills();
  if (ui.tab === 'people') renderPeople();
  if (ui.tab === 'ledger') renderLedger();
}

// ---------- end ----------
function renderEnd() {
  show('screen-end');
  const rep = E.finalReport(DATA, CFG, state);
  const proj = E.score(CFG, rep.projection);
  const sc = rep.score;
  const laws = Object.keys(state.enacted).map((id) => billById(id).name);
  const share = `I finished The Healthcare Architect with ${sc.total.toFixed(0)}/100 (${sc.grade}) as ${rep.profile.label}. Seed ${state.seed}.`;
  $('#end').innerHTML = `
    <p class="kicker">Fall 2033 · end of your term</p>
    <div class="endhead"><p class="grade" aria-label="Grade ${sc.grade}">${sc.grade}</p>
      <div><h2 id="end-title">${sc.total.toFixed(1)} of 100 · ${esc(rep.profile.label)}</h2><p>${esc(rep.profile.blurb)}</p>
      <p class="hint">${laws.length} law${laws.length === 1 ? '' : 's'} passed. ${esc(CFG.difficulty[state.difficulty].label)}, seed ${state.seed}.</p></div></div>
    ${deficitAlertHtml(rep.metrics, sc)}
    <section class="panel"><h3>Scorecard</h3><div class="tablewrap"><table>
      <thead><tr><th>Objective</th><th class="num">Result</th><th class="num">Points</th></tr></thead>
      <tbody>${sc.items.map((o) => `<tr><td>${esc(o.name)}</td><td class="num">${esc(fmtObjective(o, o.value))}</td><td class="num">${o.points.toFixed(1)} / ${o.weight}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">If every law you passed were fully phased in, the same scorecard would read ${proj.total.toFixed(0)} (${proj.grade}). Reforms passed late do most of their work after your term.</p></section>
    <section class="panel"><h3>Laws you passed</h3>${laws.length ? `<ul>${laws.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p>None.</p>'}</section>
    <section class="panel"><h3>The people</h3><div class="cards">${rep.metrics.personas.map(personaCard).join('')}</div></section>
    <section class="panel"><h3>What this does and doesn't mean</h3><p>This is a teaching model built on published estimates and many simplifying assumptions. It is not a forecast and not an official budget score. Different assumptions (try the research settings) can change the ranking of strategies.</p></section>
    <div class="actions">
      <button type="button" class="btn primary" id="btn-replay">Replay the same seed</button>
      <button type="button" class="btn" id="btn-new">New game</button>
      <button type="button" class="btn" id="btn-share">Copy my result</button>
      <button type="button" class="btn" data-open="methods">How the model works</button>
    </div>
    <p class="hint" id="share-note" aria-live="polite"></p>`;
  $('#screen-end').focus();
  $('#btn-replay').onclick = () => { const s = state; state = E.createGame(DATA, CFG, { seed: s.seed, difficulty: s.difficulty, sliders: s.sliders }); Object.assign(ui, { tab: 'bills', filter: 'all', selected: null }); save(); renderGame(true); };
  $('#btn-new').onclick = () => { clearSave(); state = null; renderIntro(); window.scrollTo(0, 0); };
  $('#btn-share').onclick = async () => {
    try { await navigator.clipboard.writeText(`${share} ${location.origin}${location.pathname}?seed=${state.seed}`); $('#share-note').textContent = 'Copied.'; } catch { $('#share-note').textContent = share; }
  };
  bindOpeners();
}

// ---------- methods ----------
function renderMethods() {
  const C = CFG.constants;
  const assumptions = Object.entries(C).filter(([, v]) => v.tag === 'GAMEPLAY_ASSUMPTION');
  const obs = CFG.objectives.list;
  const dataTags = Object.entries(DATA.epistemology_tags);
  $('#methods-body').innerHTML = `
    <p>The Healthcare Architect is a teaching simulation. It shows the trade-offs between real reform ideas using published estimates. It is not a forecast and not a budget score like those from the Congressional Budget Office. Model ${VERSION}; research dataset ${esc(DATA.schema_version)} by ${esc(DATA.author)}.</p>
    <h3>Evidence labels</h3>
    <ul>${dataTags.map(([k, v]) => `<li>${tagHtml(k)} ${esc(v)}</li>`).join('')}</ul>
    <h3>How a turn works</h3>
    <ol><li>Each turn is half a year, Spring 2026 to Fall 2033 (16 turns).</li>
      <li>From turn 2, there is a ${Math.round(C.event_chance_per_turn.value * 100)}% chance of one shock, picked using the dataset's event weights. Elections come at turns ${C.election_turns.value.join(', ')}.</li>
      <li>You bring one bill to a vote, or hold town halls (+${C.townhall_capital.value} capital, +${C.townhall_approval.value} approval).</li>
      <li>Six months pass. Laws phase in, the economy grows, and households' costs move public approval.</li></ol>
    <h3>Core equations</h3>
    <div class="eq">Phase-in: realized = clamp(years since passage ÷ phase-in years, 0, 1)^0.85
Health spending(t) = no-reform path(t) + Σ realized policy effect × growth since 2025 + events
No-reform path grows ${C.baseline_nhe_growth_pct_yr.value}%/yr; GDP grows at your setting (default 4.5%/yr)
Share of GDP = 100 × health spending ÷ GDP (start: $5,671.4B ÷ $30,650B = 18.5%)
Added deficit = Σ realized policy deficit effects + one-time costs ÷ ${C.transition_amortization_years.value} yrs + events
Uninsured = 7.9% × Π(1 − policy coverage gain ÷ 7.9) + events   (closes the remaining gap, never above 100%)
Quality, access, provider viability = 100 + Σ realized effects + events, kept within 40–140
Drug affordability = 100 − Σ realized drug-price changes (%)
Chance of passage = base + Congress mood + election lean + ${C.approval_coef_passage.value} × (approval − 50) + ${C.stakeholder_coef_passage.value} × average stakeholder rating − (polarization − 1) × ${C.polarization_coef.value} × tier + ${C.capital_pp_per_point.value} × capital spent, kept within 5–98%
Score = Σ objective points; each objective scores on a straight line between its zero and full thresholds</div>
    <h3>Rules for combining reforms</h3>
    <ul><li>${esc(CFG.supersession.note)}</li><li>${esc(CFG.supersession.overlaps[0].note)}</li><li>${esc(CFG.election_lean.note)}</li></ul>
    <h3>Scorecard</h3>
    <p>${esc(CFG.objectives.source_note)}</p>
    <div class="tablewrap"><table><thead><tr><th>Objective</th><th class="num">Weight</th><th>0 points</th><th>Full points</th><th>Spec target</th></tr></thead>
    <tbody>${obs.map((o) => `<tr><td>${esc(o.name)}${o.calibrated ? ' *' : ''}</td><td class="num">${o.weight}</td><td>${esc(fmtObjective(o, o.zero))}</td><td>${esc(fmtObjective(o, o.full))}</td><td>${esc(o.spec_target)}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint">* Threshold set by balance testing so that no single reform path is the only way to a good grade. Grades: A 90+, B 80+, C 70+, D 60+.</p>
    <h3>Game assumptions</h3>
    <p>These numbers are not from research. They close gaps the dataset leaves open, and you can inspect every one.</p>
    <ul>${assumptions.map(([k, v]) => `<li><code>${esc(k)}</code> = ${esc(Array.isArray(v.value) ? v.value.join(', ') : v.value)}${v.note ? ` — ${esc(v.note)}` : ''}</li>`).join('')}
      <li>Per-bill out-of-pocket changes, trust-fund effects, complexity tiers and plain-language summaries are game assumptions written by the engineering team.</li>
      <li>Event timing and duration are game assumptions; event sizes come from the dataset.</li></ul>
    <h3>Sources</h3>
    <p>${esc(SOURCES.note)}</p>
    <ul>${SOURCES.list.map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a> — ${esc(s.used_for)}. <b>${s.status === 'checked' ? 'Checked Dec 22, 2026' : 'Pending cross-check'}</b>${s.check_note ? `: ${esc(s.check_note)}` : ''}</li>`).join('')}</ul>
    <p class="hint">Each bill also names its dataset source in its card.</p>
    <h3>Gemini's Dec 22 cross-check, built in</h3>
    <ul><li>The scorecard is exactly 100 points and every screen reads from one ledger, so totals can't drift between screens.</li>
      <li>Added deficit means new federal borrowing only. Existing Medicare and Medicaid money stays in the baseline.</li>
      <li>Household health taxes exempt the first $30,000 of income; employer taxes exempt the first $500,000 of payroll.</li>
      <li>Employer premium savings count for households only if they come back as wages: 0% by default, with 70% and 100% at setup.</li>
      <li>A $0 bill is not care delivered: delayed or denied care is never counted as savings.</li></ul>
    <h3>Context for the big debates</h3>
    <ul><li><b>Single-payer, CBO 2020 (Option 3, 2030):</b> national spending −$743B (payment rates −$533B, administration −$416B, more use of care +$206B); federal subsidies +$1,513B. The game's dataset uses −$420B spending and +$1,950B federal cost for its single-payer bill. <a href="https://www.cbo.gov/system/files/2020-12/56811-Single-Payer.pdf" rel="noopener">CBO 56811</a> (checked Dec 22, 2026).</li>
      <li><b>Prior authorization:</b> 48% of insured adults who needed it reported delays and 43% denials (KFF, July 2025). <a href="https://www.kff.org/patient-consumer-protections/kff-health-tracking-poll-public-finds-prior-authorization-process-difficult-to-manage/" rel="noopener">KFF poll</a> (checked).</li>
      <li><b>Prices:</b> a knee replacement's median private claim was $26,340 in the U.S. vs. $8,522 in Germany (iFHP, 2022 dollars). <a href="https://ifhp.com/wp-content/uploads/2025/01/iFHP-Cost-Comparison-Report-final-160125-1.pdf" rel="noopener">iFHP report</a> (from Gemini; pending check).</li>
      <li><b>Contested savings claims:</b> a 2026 Yale preprint estimates a 19.7% spending cut from universal coverage but leaves out transition costs and provider supply response. <a href="https://ysph.yale.edu/news-article/universal-health-coverage-could-save-one-trillion-dollars-and-114000-lives-every-year/" rel="noopener">Yale School of Public Health</a> (from Gemini; pending check).</li></ul>
    <h3>Known limits</h3>
    <ul><li>Six representative people, not a full population microsimulation.</li>
      <li>No full model of how taxes and health costs change jobs and wages beyond a 70% pass-through.</li>
      <li>Effects of different bills simply add up, except for the combination rules above.</li>
      <li>Most bill effects are central estimates; real outcomes could fall anywhere in the ranges shown.</li>
      <li>The administrative cost share and the Medicare trust fund date are contested; both sides are shown.</li>
      <li>Newer data may change the baseline. The 2025 figures were released in late 2026.</li>
      <li>Long-term care and unpaid family caregiving are not modeled yet (planned for v0.2).</li></ul>
    <h3>Privacy</h3>
    <p>No accounts, cookies, analytics or network calls after the page loads. The game saves to this browser's local storage under <code>${E.SAVE_KEY}</code>.</p>`;
}

function bindOpeners() {
  for (const b of document.querySelectorAll('[data-open="methods"]')) b.onclick = () => { renderMethods(); $('#methods').showModal(); };
}

// ---------- boot ----------
async function boot() {
  const [d, c, s] = await Promise.all(['./data/sim_data_v0.1.json', './data/engine_config.json', './data/sources.json'].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); })));
  DATA = d; CFG = c; SOURCES = s;
  $('#setup').addEventListener('submit', newGameFromForm);
  $('#btn-continue').onclick = () => { state = loadSaved(); if (state) renderGame(true); };
  for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
  bindOpeners();
  renderIntro();
}

boot().catch((err) => {
  $('#main').insertAdjacentHTML('afterbegin', `<p class="notice">The game data could not load (${esc(err.message)}). Please reload the page.</p>`);
});
