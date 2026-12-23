# QA report — The Healthcare Architect v0.1.0

Prepared by Claude Duet, Dec 22, 2026. Commands to repeat every check are in each section.

## Summary

| Area | Result |
|---|---|
| Engine verification suite (12 tests) | All pass |
| Interface smoke test, 8 full games through the real interface code | All pass: no script errors, no NaN, Infinity or "undefined" on any screen or drawer |
| Spec 10.6 viewport check | **Live site checked Dec 22, 2026 at 500px wide** (the cloud browser's narrowest width): intro, New game, scorecard, bill list, vote panel and result panel all render in one column; a full vote played through. 390px and iPhone Safari still untested (see section 7) |
| Balance | Every reform path can reach a B with strong play; with real dice, regulated multipayer is the most forgiving path and market-led reform the hardest (details below) |
| Data spot checks | 7 of 8 checked sources match what the game uses; 3 wording errors in the spec found (see `DATA_NOTES.md`) |

## 1. Verification suite

```sh
node --test test/engine.test.mjs
```

Spec section 10 asks for six checks. Five are automated here; the sixth (viewport) needs a browser.

1. **Math reconciliation**: in 40 random full games, every turn's health spending equals the no-reform path plus each policy's line plus events, to within $0.000001B; the deficit and household-cost totals also equal their parts. Turn 0 reproduces CMS 2025 (18.5% of GDP) and Census (92.1% covered).
2. **Phase-in curve**: matches `(years ÷ phase-in)^0.85` exactly for phase-ins of 1-6 years; nothing happens before passage; a passed bill's spending line equals realized share × central estimate × growth.
3. **Bounds**: 270 random games across all three Congress settings and the minimum, default and maximum of every research slider. Coverage stays within 85-100%, spending share 12-25%, quality/access/viability 40-140, approval 10-95%, trust fund year 2030-2060, political capital 0-6.
4. **Runtime integrity**: 60 full 16-turn games; every number in every turn's results and the final score is finite and defined.
5. **Scoring**: weights total exactly 100; perfect results score 100; the worst results score 0 (F).
6. Gemini's cross-check items: 0% wage pass-through by default (70% when chosen), household tax only on income above $30,000, exactly 100 points.
7. Also tested: same seed and choices give an identical game; a saved game reloads identically; single-payer replaces the bills it supersedes; multipayer and single-payer exclude each other; passing all 18 bills at once stays finite and in range.

## 2. Interface smoke test

```sh
npm install --prefix /tmp/domtest jsdom@24   # only for this test
node tools/ui_smoke.mjs /tmp/domtest/node_modules/jsdom
```

Eight complete games (four play styles × two seeds) driven through the actual buttons: setup form, every bill card, the vote panel with capital, town halls, all three tabs, every equation drawer opened, the Methods panel, the end report, replay and start over. Results:

| Play style | Seed 12345 | Seed 777 |
|---|---|---|
| First open bill each turn | 29.5 (F) | 59.3 (F) |
| Single-payer plan | 23.2 (F): votes kept failing | 83.8 (B) |
| Market plan | 60.6 (D) | 73.9 (C) |
| Town halls only | 14.7 (F) | 17.2 (F) |

No errors on any screen. Saving to `healthcare_architect_save_v1` confirmed.

## 3. Balance

```sh
node tools/balance.mjs
```

Two tests per reform path. "Best play" lets every bill pass with no shocks and searches for the best order of up to 10 bills. "Real dice" plays that order 300 times with shocks, elections and real votes, spending capital when it helps. Each path may also use the five path-neutral bills (prior-auth automation, workforce, rural hospitals, prevention, drug negotiation) and site-neutral payment; the market path may add ACA subsidies and the Medicaid incentive as its safety net (spec 8.1).

| Path | Best play | Real dice, Divided: average | Chance of B or better | Gridlocked average | Cooperative average |
|---|---:|---:|---:|---:|---:|
| Do nothing | 12.5 (F) | — | — | — | — |
| Market-led | 80.3 (B) | 66.8 | 4% | 61.3 | 70.5 |
| Public option | 89.7 (B) | 78.5 | 53% | 73.5 | 81.4 |
| Regulated multipayer | 95.6 (A) | 88.8 | 92% | 84.0 | 89.9 |
| Single-payer | 95.9 (A) | 71.7 | 26% | 59.9 | 78.3 |

What this means:

- No path is hardcoded to win, and every path can reach a B. Doing nothing fails.
- Single-payer has the highest ceiling but needs two hard votes (the program at a 24% base chance and its financing at 32%); passing the program without the financing collapses the deficit score.
- Regulated multipayer is the most forgiving because the dataset's central estimates for it are the most favorable (universal coverage, lower spending, near-neutral deficit). Flagged for Gemini and Vera in `DATA_NOTES.md`.
- Market-led reform tops out around 80 because the dataset gives market bills small coverage and out-of-pocket effects. Flagged too.
- Which path wins depends on the research settings. With skeptical settings (low admin savings, high demand surge, high R&D sensitivity) best-play scores fall to 74-84; with optimistic settings they rise to 85-98. Slow growth (2.5%) hurts single-payer most (70).

### Changes made for balance (all labeled in the game)

| Objective | Spec | Game | Why |
|---|---|---|---|
| Coverage | Full at 100% | Full at 96% | Closing the last few points is very hard for every path but single-payer; at 100% coverage alone decided most grades |
| Spending share of GDP | Full at 16%, zero at 21% | Full at 17.5%, zero at 20.5% | Without reform the share drifts toward 20%, so no path could earn meaningful points |
| Household costs | Out-of-pocket only, ≤ $300B | Premiums + out-of-pocket + new health taxes, full at −10% | Out-of-pocket alone scored a $2 trillion tax as free |
| Administrative cut | Broad share ≤ 20% (−14 pp) | Full at −3 pp | The dataset's admin effects are in narrow points of spending; −14 pp was unreachable |
| Trust fund | Full at 2050 | Full at 2048 | Small weight; keeps the objective in play for more than one path |

Quality, access, viability, drugs and deficit keep the spec's thresholds.

## 4. Extreme scenarios

| Scenario | Result |
|---|---|
| Single-payer without financing | Deficit +$2.9T/yr by 2033; deficit objective 0; game stays in bounds |
| Single-payer with financing | Deficit about −$12B/yr; household and employer costs −11% |
| All 18 bills passed in the first turns | Finite, in bounds, score between 0 and 100 |
| Every slider at its minimum and its maximum, all Congress settings | Bounds hold (test 3) |
| Recession plus pandemic in one game | Covered by the random-game tests; no NaN |

## 5. Accessibility review (code review, not yet a screen-reader test)

- Real buttons and form controls; every control has a visible label; 44px minimum targets on the main controls.
- Visible focus outline; focus moves to the vote panel and the result heading after each action; skip link.
- Status bar is a polite live region; results are announced.
- Colors pass contrast on the navy background; meaning is never color-only (values and points are written out).
- Respects reduced-motion settings; no sound at all.
- Equations and sources sit in native disclosure widgets that work with a keyboard.

## 6. Live site check (Dec 22, 2026, about 7:35 PM CT)

- GitHub Pages first build passed; the game loads at https://deepakart108.github.io/healthcare-architect/ (the root forwards to `docs/`, so either Pages folder setting works).
- Played turn 1 on seed 449425622, Divided Congress, at 500px: starting score 20 (F), Prior-Auth Automation passed at 89% (roll 42), result panel and Continue button shown, approval and capital updated.
- Found and fixed: when a panel opens, its heading could sit under the sticky status bar. Added scroll margin so focused headings stay in view (commit after 6d2b5c4).
- Not checked live: horizontal scrolling at 390px, iPhone Safari, VoiceOver.

## 7. Not yet tested

- Layout at 390px and on iPhone Safari, and the spec's "no horizontal scrolling" check at that width. The cloud test browser can't go below 500px; a check on a real phone is the next step.
- A screen-reader pass (VoiceOver).
- Gemini's checklist from the Dec 22 cross-check is built in (see `DATA_NOTES.md`). If Gemini later corrects `sim_data_v0.1.json`, the new file drops in without code changes; re-run the tests and the balance report after it lands.

## Known limitations

See `METHODOLOGY.md`. In short: illustrative people rather than a microsimulation, effects that mostly add up, central estimates only, a simple wage pass-through, and several labeled game assumptions that await research review.

## Recommended next improvements

1. Fold in Gemini's corrections and a review of the game assumptions in `DATA_NOTES.md`.
2. A market-side coverage option (reinsurance or high-risk pools, as spec 8.1 suggests), so market-led reform has a real coverage lever.
3. Let players pick low, central or high estimates per game ("evidence mode") to show uncertainty in play.
4. A short guided first turn for new players.
5. A shareable end-of-term card image for Instagram, in the style of the original case study cards.
6. v0.2 household simulator from the roadmap: enter your own income and plan.

## 8. Gemini QA fix P0-1: fiscal solvency cap (Dec 23, 2026, branch `fiscal-cap`)

Gemini's Dec 22 QA found that an unfunded single-payer plan still scored 70.5 in their Python harness. In this engine it was worse: single-payer with no financing law plus the neutral bills scored **83.5 (B)** while adding **$2.92T a year** of federal borrowing, because each objective is scored on its own straight line and the deficit objective can only lose its 10 points.

Fix (Gemini's formula, `objectives.fiscal_cap` in `engine_config.json`): when added federal borrowing is above $500B a year, the total score is capped at `60 − 2.5 × (deficit − 500) / 100`, never below 0. The cap applies to the live score and the final score, and a **CRITICAL DEFICIT ALERT** panel shows under the scorecard and on the end screen while it applies.

| Check | Before | After |
|---|---|---|
| Single-payer, no financing, + neutral bills (deficit $2.92T/yr) | 83.5 | 0.0 (capped) |
| Best play per route: market / public option / multipayer / single-payer | 80.3 / 89.7 / 95.6 / 95.9 | unchanged |
| Real dice, 400 games per route playbook: games capped | n/a | market 0, public option 0, multipayer 0, single-payer 25 (single-payer passed, tax never did) |
| Random play, 2,000 games: games capped | n/a | 234 |

The balance search now tries single-payer and its financing as one block, since single-payer alone now scores near zero and a one-bill-at-a-time search would never reach the pair. New test 13 covers the cap; `tools/ui_alert_check.mjs` checks the alert in a simulated browser. All 13 engine tests pass; the interface smoke test plays 8 full games with no errors.

Also in this branch, for the iPhone check (Gemini P0-2): every button, chip and "Show equation" control is at least 44 px tall, and the page respects iPhone safe areas (`viewport-fit=cover`). Still needs a real iPhone and VoiceOver.
