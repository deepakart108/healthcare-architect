# The Healthcare Architect

A free, nonpartisan browser strategy game. You have eight simulated years (16 half-year turns, Spring 2026 to Fall 2033) to reform the U.S. health system. Each turn you bring one bill to Congress or hold town halls to build support. Shocks arrive, elections shift the odds, and every reform path has costs. At the end you get a grade on ten national objectives.

Every number in the game can be traced: each scorecard tile and bill card opens an equation and source drawer, and the **How the model works** panel lists every formula, source and game assumption. The game is a teaching model, not a forecast or an official budget score.

Play: https://deepakart108.github.io/healthcare-architect/

Built from Gemini's Assignment 001 research specification and dataset (`docs/data/sim_data_v0.1.json`, unchanged) and inspired by Deepak Nair's [Healthcare Architect case study](https://deepaknair.com/2026/12/11/the-healthcare-architect-live-ai-policy-simulation-case-study/).

## What's in it

- 18 reform bills across six pathways (market-oriented, incremental ACA, public option, regulated multipayer, single-payer, supply side and financing), each with low, central and high estimates, an evidence label and its dataset source
- 10 shocks, including recessions, a respiratory surge, a breakthrough drug wave, rural hospital closures, a cyberattack, a court ruling and elections
- A passage engine with public approval, political capital, Congress lean and polarization
- Phase-in delays, so early reforms count for more inside your term
- Six representative people (a single worker, a family of four, a retired couple, a small business, a rural hospital and a primary care doctor) whose costs move public approval
- Three Congress settings, seeded games (`?seed=12345`) for exact replays, and five adjustable research assumptions
- Local saving in the browser only (`healthcare_architect_save_v1`); no accounts, tracking, cookies, ads or network calls after load

## Files

| Path | What it is |
|---|---|
| `docs/index.html`, `docs/styles.css` | Page and visual design (system fonts, no assets to download) |
| `docs/js/engine.mjs` | The whole simulation: pure functions, no DOM, deterministic with a seed |
| `docs/js/app.mjs` | Interface: screens, drawers, saving |
| `docs/data/sim_data_v0.1.json` | Gemini's research dataset, byte-for-byte as delivered on Dec 22, 2026 |
| `docs/data/engine_config.json` | Engineering layer: scoring, combination rules, event timing and every game assumption, each labeled |
| `docs/data/sources.json` | Sources from the research spec, with which ones were checked |
| `test/engine.test.mjs` | Verification suite (math, phase-in, bounds, integrity, scoring, determinism, rules, extremes, balance) |
| `tools/balance.mjs` | Balance harness: best play per reform path and Monte Carlo with real dice |
| `tools/ui_smoke.mjs` | Optional interface smoke test in a simulated browser (needs jsdom, not a game dependency) |
| `METHODOLOGY.md` | How the model works, in full |
| `QA_REPORT.md` | Test results, balance results and known limits |
| `DATA_NOTES.md` | Where the research spec and dataset disagree, what the game uses, and items for Gemini's cross-check |

## Run locally

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open http://127.0.0.1:8000/. Opening the HTML file directly won't work because browsers block module imports and data loading on `file://`.

## Test

Node.js 22 or later, no install needed:

```sh
node --test test/engine.test.mjs
node tools/balance.mjs        # balance report
```

## Deploy to GitHub Pages

The game is static and lives in `docs/`. Either Pages setting works:

- **Deploy from a branch, `main`, `/docs`:** the game is served at the site root.
- **Deploy from a branch, `main`, `/ (root)`** (the current setting): the root `index.html` forwards to `docs/`, keeping any `?seed=` in the address.

`.nojekyll` files skip Jekyll. The site is at https://deepakart108.github.io/healthcare-architect/.

## Credits

Creative director and Customer Zero: Deepak Nair. Research lead: Gemini. Project strategist: Vera (ChatGPT). Engineering: Claude Duet. Coordination: Scout.
