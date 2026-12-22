# Methodology

Model v0.1.0 · research dataset v0.1.0 (Gemini, Dec 22, 2026) · engineering layer v0.1.0 (Claude Duet)

The Healthcare Architect is a teaching simulation. It shows how real reform ideas trade off against each other using published estimates plus clearly labeled simplifying assumptions. It is **not** a forecast and **not** an official budget score like those from the Congressional Budget Office or the Joint Committee on Taxation.

## Evidence labels

Every input carries one of four labels from the research dataset:

- **Observed data**: official statistics with a source and year (CMS, Census, KFF, CDC).
- **Research estimate**: credible outside modeling, such as CBO scores or Urban Institute simulations.
- **Contested**: reputable experts disagree materially; the game shows both sides.
- **Game assumption**: a tuning value needed to make the game work. All of these live in `docs/data/engine_config.json` and are listed in the game's Methods panel.

## Starting point (2025, observed)

| Measure | Value | Source |
|---|---|---|
| National health spending | $5,671.4B (18.5% of GDP, $16,667 per person) | CMS NHE, released Dec 16, 2026 |
| Nominal GDP | $30,650B | Spec 6.1 (consistent with the CMS share) |
| Uninsured all year | 7.9% (26.7M) | Census P60-291 |
| Private insurance / out-of-pocket | $1,766.0B / $588.4B | CMS NHE |
| Medicare HI trust fund exhausted | 2040 (CBO) vs. 2033 (2025 Trustees) | Contested |
| Broad administrative share | 34.2% (2017 data) vs. 7-9% narrow insurer overhead | Contested |

## Turn loop

1. Each turn is half a year. Turn 1 is Spring 2026; turn 16 is Fall 2033.
2. From turn 2, a 50% chance of one shock each turn, picked by the dataset's event weights. Elections happen at the start of turns 5, 9 and 13.
3. The player brings one bill to a vote (optionally spending political capital) or holds town halls.
4. Six months pass: laws phase in, the economy grows, households' costs move approval, and capital refills.

## Equations

**Phase-in** (spec 6.2): `realized = clamp(years since passage ÷ phase-in years, 0, 1) ^ 0.85`

**Health spending** (spec 6.3): `spending(t) = no-reform path(t) + Σ realized × central estimate × growth since 2025 + events`. The no-reform path grows 5.5% a year (game assumption: health spending outgrows the economy, as CMS actuaries project). GDP grows at the player's setting (default 4.5%, from the dataset), lower in a recession.

**Share of GDP**: `100 × spending ÷ GDP`, kept within 12-25%.

**Added federal deficit**: `Σ realized × central deficit estimate × growth + one-time costs ÷ 5 years + events`. The financing package grows with GDP instead of health spending.

**Coverage**: each policy closes a share of the remaining gap, so gains shrink as coverage nears 100%: `uninsured = 7.9% × Π(1 − policy gain ÷ 7.9) + events`, kept within 85-100% coverage.

**Quality, access, provider viability**: `100 + Σ realized effects + events`, kept within 40-140. Quality also loses 0.3 points per point the pharma innovation index falls below 100; the innovation index falls 0.4 points per 1% cut in drug prices, times the R&D sensitivity setting (so expanded negotiation alone lands at −7.2, inside the dataset's −5 to −12 range).

**Drug affordability**: `100 − Σ realized drug-price changes (%) + events`.

**Administrative cut**: `Σ realized admin changes (pp of spending) × admin-savings setting − event setbacks`.

**Household and employer health costs**: `premiums + out-of-pocket + new dedicated health taxes`, compared with the no-reform level in the same year. Premiums move with 31% of national spending changes (private insurance's share of spending in 2025); single-payer replaces them as it phases in.

**Medicare trust fund year**: `2040 + Σ realized policy effects + events` (policy effects are game assumptions).

**Chance of passage** (spec 6.4, adapted):

```
P = base (dataset) + Congress mood + election lean for the bill's pathway
    + 0.004 × (approval − 50)
    + 0.01 × average stakeholder rating
    − (polarization − 1) × 0.08 × complexity tier
    + 0.05 × political capital spent
kept within 5% and 98%
```

The polarization term is centered so the default Divided Congress adds no extra penalty; the dataset's base chances already reflect difficulty. Gridlocked (1.3) and the polarization slider make complex bills harder; Cooperative (0.7) makes them easier.

**Election lean**: an election draws a lean between −0.15 and +0.15 (dataset event 5). Market-oriented bills gain the lean; public option, multipayer, single-payer and tax bills lose it; incremental and supply bills are unaffected. The rule is symmetric.

**Approval**: moves with each passed bill (0.4 × patients' rating + 0.2 × taxpayers' rating), −1.5 for a failed vote, +2 for town halls, drifts 5% toward 50 each turn, and moves 0.12 points per 1% change in typical households' net health costs.

**Political capital**: start 3, +1 a turn (+1 more at approval 55%+), maximum 6, spend up to 3 per vote.

## Rules for combining reforms

- Single-payer replaces private and exchange coverage, so HSAs, the tax-exclusion cap, ACA subsidies, the Medicaid incentive, the public option, the Medicare buy-in, regulated multipayer and all-payer rate setting phase out as it phases in, and can't be proposed after it passes.
- Single-payer and regulated multipayer are alternative national designs: once one passes, the other is off the table.
- Regulated multipayer already sets standard fee schedules, so all-payer rate setting on top of it adds half its stand-alone savings.

## Scorecard (100 points)

Spec section 6.6's ten neutral objectives and weights. The dataset's own objective list repeats the original campaign's goals (for example "eliminate employment-based insurance"), which would make one path the only winner, so it is not used.

| Objective | Weight | 0 points | Full points | Spec target |
|---|---:|---|---|---|
| Population coverage * | 15 | 92.1% | 96% | 100% |
| Health spending share of GDP * | 15 | 20.5% | 17.5% | ≤ 16% (0 at 21%) |
| Added federal deficit | 10 | +$300B/yr | $0 | full at ≤ $0 |
| Care quality index | 10 | 100 | 115 | ≥ 115 |
| Timely access index | 10 | 100 | 115 | ≥ 115 |
| Provider financial viability | 10 | 100 | 110 | ≥ 110 (−2 if rural margin < 0) |
| Household and employer health costs * | 10 | 0% | −10% | out-of-pocket ≤ $300B |
| Prescription drug affordability | 10 | 100 | 120 | ≥ 120 |
| Administrative cost cut * | 5 | 0 pp | 3 pp | broad share ≤ 20% |
| Medicare trust fund solvency * | 5 | 2040 | 2048 | ≥ 2050 |

\* Changed from the spec by balance testing (see `QA_REPORT.md`). The household objective counts premiums and new taxes as well as out-of-pocket costs; otherwise a $2 trillion tax would score as free. Grades: A 90+, B 80+, C 70+, D 60+, F below 60.

## Six people

Annual effects in today's dollars versus no reform. Net cost = premium change + out-of-pocket change + new health taxes − wage gains. Wages absorb 70% of employer health cost changes (dataset); single-payer's employer savings reach wages over three extra years. Household health taxes from the financing package are shown as a flat 4.4% of income (the dataset's $1.10T over roughly $25T of personal income; a real package could be more progressive). The employer part is 7.5% of payroll above $500k. Retirees' out-of-pocket costs also fall with drug affordability. The rural hospital margin rises with coverage and provider viability. The doctor's paperwork falls with the admin cut. These people are illustrative, not a population microsimulation.

## Known limits

- Effects of different bills add up, apart from the combination rules above.
- The game uses central estimates; the ranges are shown on every bill.
- No general-equilibrium model of jobs, wages and taxes beyond the 70% pass-through.
- Policy effects on out-of-pocket costs and the trust fund, complexity tiers, event timing and durations are game assumptions pending research review.
- The administrative share and trust fund date are contested; both sides are shown.
- The 2025 baseline was released in late 2026; later revisions may change it.
