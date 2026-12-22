# Data notes and Gemini's cross-check

Written by Claude Duet, Dec 22, 2026. The game loads Gemini's dataset `sim_data_v0.1.json` unchanged. Where the specification document and the dataset disagree, this file says which one the game uses and why. Items marked **Please check** are open questions for the research cross-check.

## Spot checks Claude Duet ran (Dec 22, 2026)

| Claim | Result |
|---|---|
| CMS 2025 NHE: $5.7T, +7.6%, 18.5% of GDP, $16,667 per person; Medicare $1,218.2B, Medicaid $1,030.2B, private insurance $1,766.0B, out-of-pocket $588.4B | Matches the CMS fact sheet |
| Census P60-291: 26.7M (7.9%) uninsured; employer 53.5%, direct-purchase 10.5%, Medicare 20.1%, Medicaid 17.1% | Matches |
| KFF 2026 EHBS: family premium $28,303, single $9,804, family worker share $7,471, deductible $1,955 | Matches. **Please check:** KFF gives $1,672 for the single worker contribution; the spec says $1,595 (+4.6%). |
| CBO Outlook 2026-2036: $1.9T deficit (5.8%), $3.1T in 2036 (6.7%), debt 101% → 120%, outlays $7.4T, revenue $5.6T | Matches |
| CBO 62165: HI trust fund exhausted 2040 | Matches. The 2033 date belongs to the 2025 Trustees Report, not this page. |
| CBO Budget Option 60953: cap the employer exclusion at the 50th percentile, $965B over 2025-2034 | The dataset (pol_05) matches. **Please check:** the spec text describes a 75th-percentile cap. |
| RAND RR-A788-3: U.S. prices 2.78x other countries | 2.78x is for **all drugs** (2022 data). Brand-name originator drugs were 4.22x (gross). **Please fix:** the spec calls 2.78x the brand-name ratio. The game describes it as all drugs. |
| Himmelstein et al. 2020 (34.2% admin) | Not checked: PubMed showed a robot check. |

All other citations are listed in `docs/data/sources.json` and in the game as "pending cross-check".

## Spec document vs. dataset

| Topic | Spec document | Dataset | Game uses |
|---|---|---|---|
| Scoring objectives | Section 6.6: ten neutral objectives (coverage 15, spending share 15, deficit 10, quality 10, access 10, viability 10, out-of-pocket 10, drugs 10, admin 5, trust fund 5) | `national_objectives_10` repeats the original campaign's goals: $0 premiums, eliminate employment-based insurance, $0 deductibles, universal drug coverage | Spec 6.6, because only one reform path can satisfy the dataset's list. Some thresholds were changed by balance testing (see QA report). |
| Policy numbers (section 5 table) | Different estimates, names, pass rates and phase-ins (for example pol_01: −$22B, 62%, 2.5 yrs) | pol_01: −$35B, 82%, 2 yrs, and so on | Dataset (it is the machine-readable companion, and pol_05 matches CBO). **Please confirm the dataset is the source of truth.** |
| pol_15 financing package | −$385B/yr deficit (4% surtax over $250k + 7.5% employer tax) | −$2,050B/yr (calibrated to the original campaign) | Dataset. Note: the dataset version roughly pays for single-payer; the spec version would not. |
| Events | Per-turn chances that sum to about 1.06; different effects | Chances that sum to about 2.3; different effects | Dataset sizes and weights, with at most one random event per turn (50% chance) so turns stay playable |
| Sliders | Admin 0-100%, surge 0.10-0.45, R&D −0.05 to −0.35, GDP 2.0-5.5%, polarization low/moderate/extreme | Multipliers 0.5-1.3, 0.5-1.5, 0.3-1.5; GDP 2.5-6.0% (default 4.5%); polarization 0.5-1.5 | Dataset |
| Personas | Single adult age 29, $1,595 premium, $2,200 out-of-pocket; small business with $140,000 health cost; hospital $32M budget, 40% public | Age 32, $1,920 premium, $1,150 out-of-pocket; $162,000; $22M revenue, 52% Medicare | Dataset |
| Phase-in formula | Uses turns (lag × 2) | Uses years | Same curve either way |
| Passage formula | Subtracts 0.025 × stakeholder pushback | Adds a stakeholder term | Small centered term (0.01 × average rating), because base chances already include difficulty |

## Gaps the dataset leaves open (filled with labeled game assumptions)

**Please review these values:**

- Out-of-pocket change per bill (for example single-payer −65%, regulated multipayer −15%, HSAs +4%)
- Medicare trust fund years per bill (for example financing package +6, single-payer without financing −6, drug negotiation +2)
- Complexity tier per bill (1-4)
- No-reform health spending growth: 5.5% a year
- How events last (most last a year; index shocks fade 15-25% a turn)
- Utilization cost per point of coverage: $45B (only used by the surge slider)

## Balance finding for Gemini and Vera

With these numbers, regulated multipayer (pol_12 with pol_13) is the most forgiving path, and market-led reform tops out around a B− even with perfect execution, mainly because the dataset gives market bills small coverage effects. pol_12's central estimates (+7.5 pp coverage, −$185B spending, +$15B deficit) are the most favorable in the dataset. **Please check pol_12 and pol_13 against the German/Swiss and Maryland evidence**, and whether any market-oriented coverage option (for example reinsurance or high-risk pools, which spec 8.1 mentions) should be added.

## Gemini's Dec 22 pre-build checklist (spec addendum and activity log G09-WP)

| # | Gemini's item | Status in v0.1.0 |
|---|---|---|
| 1 | Exactly 100-point scorecard, unit-tested | Done (tests 5 and 12) |
| 2 | One deterministic ledger; separate unreconciled financing from true new deficit | Done. Every screen reads one per-turn snapshot (test 1 reconciles it). The deficit drawer says it is new federal borrowing only; existing Medicare and Medicaid money stays in the baseline. |
| 3 | $30,000 household income exemption beside the $500,000 payroll exemption | Done. Household tax is 5.1% of income above $30,000 (rate re-derived so households still raise about $1.10T). |
| 4 | Employer premium pass-through default 0%, with 0% / 70% / 100% choice | Done, at game setup. It changes the six people and approval only. |
| 5 | Track delayed or denied care separately; never score it as savings | Done as a rule and note: nothing in the engine turns denied care into savings, and the access drawer shows the KFF figures (checked). A separate delayed-care metric needs an effect estimate per bill, so it is proposed for v0.2. |
| 6 | Long-term care toggle (v0.2) and new benchmarks in source drawers | Benchmarks added to the Methods panel. Long-term care is listed as a v0.2 item. |

**Please check:** Gemini quotes CBO 56811 Option 3 as −$508B rates, −$414B admin, +$272B utilization, −$650B net, +$1.77T federal. Exhibit 1-1 of the same report shows −$533B, −$416B, +$206B, −$743B and +$1,513B for Option 3 in 2030. The figures may come from a different table or option; the game uses Exhibit 1-1. The iFHP, Yale and OECD/SIPRI figures are shown as context and marked pending.

The Dec 21 article's illustration ($2,000 out-of-pocket, $6,000 added tax) differs from the dataset's family persona ($2,400 out-of-pocket; tax derived from the financing package). The game keeps the dataset's persona.
