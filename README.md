# School Air Action Planner

- Live demo: https://aariv.xyz/school-air-action-planner/
- Public repo: https://github.com/draarivpatel-ui/school-air-action-planner

## The problem, the solution, and the community impact

**The problem.** Wildfire smoke and cold-and-flu seasons are forcing schools to make clean-air decisions on tight budgets. A nurse, teacher, PTA member or facilities lead faces the same question every smoke season: which rooms get the first dollars, and what should the school buy first? Today that decision is made with guesswork, not data.

**The solution.** This planner turns one outdoor PM2.5 reading, a campus room inventory and a fixed grant budget into a ranked, exact funding plan. It solves a multiple-choice knapsack in whole dollars, so every dollar is accounted for and the plan never exceeds the budget. The output is a one-page proposal a school board can act on, in English or Spanish, with a copyable grant memo and a formula-safe procurement CSV.

**The community impact.** Clean air in classrooms is a health equity issue. Portable classrooms and nurse offices often have the worst air and the least advocacy. This tool makes the tradeoffs visible so a school community can decide where the first dollars do the most good. It is free, offline, no-login, and runs on any device with a browser. A school can go from outdoor air reading to board-ready proposal in under ten minutes.

For contest judges: see [docs/judge-brief.md](docs/judge-brief.md) for a one-page summary and [docs/school-implementation-guide.md](docs/school-implementation-guide.md) for how a school would adopt this.

A no-login, zero-dependency browser prototype that turns one outdoor PM2.5 value, a campus room inventory and a fixed clean-air grant budget into a ranked school-wide funding plan.

It is built for the budget question a nurse, teacher, PTA member, coach or facilities lead faces before smoke season: which rooms should receive the first dollars, and what should the school buy first?

![Desktop view of the wildfire smoke demonstration](docs/evidence/desktop-en-demo.png)

## What it does

1. **Allocates a school-wide budget.** Eight demonstration rooms are included: classrooms, portable classrooms, a nurse office, library, cafeteria and gym. Room type, size, ceiling height, students, occupied hours and existing filtration are editable. Up to 12 rooms can be entered.
2. **Compares realistic interventions.** The action menu includes MERV 13 filter upgrades where mechanical filtration exists, one to four commercial portable HEPA units per room, and optional box-fan filter kits. Box-fan kits are off by default because some districts do not allow them.
3. **Optimizes exactly.** For each room the planner evaluates a finite menu of action packages. It then solves the resulting multiple-choice knapsack problem exactly in whole dollars with dynamic programming. The objective is the largest reduction in unweighted student-hours of exposure above the 9.0 µg/m³ Good threshold. It does not rank medical sensitivity, so nurse-office and high-risk occupancy decisions still need local review.
4. **Explains the return on each dollar.** The results show the ranked purchase plan, cost, modeled final PM2.5, exposure benefit and ROI per `$1,000`, plus the best single additions if more funding arrives. The cost card and the printed proposal also state what the plan leaves unspent, for example `$180` of the `$1,500` demonstration budget.
5. **Shows target coverage.** It reports the share of student-hours modeled at or below 9.0 µg/m³ before and after funding, and the estimated cost to reach that target everywhere when it is possible within the modeled equipment limits.
6. **Exports the decision.** One click downloads a CSV with formula-injection escaping. Another opens a one-page US Letter or A4 budget proposal for a PTA, principal, school board or facilities conversation. A plan that funds more than four rooms prints on a compact sheet, so the twelve-room maximum stays on one page in English and Spanish.
7. **Works in English and Spanish.** Interface text, results and the print proposal switch languages together. The CSV keeps stable machine-readable English headers, includes scenario metadata and a UTF-8 BOM for spreadsheet compatibility, and uses formula-injection escaping. Room names are user data and stay as entered.
8. **Leads with a plain-language verdict.** A live Classroom Air Verdict strip directly below the header states the outdoor AQI category, rooms funded, dollars planned and the modeled PM2.5 drop in µg/m³, recomputed on every edit and visible within the first screen on desktop and mobile.
9. **Surfaces five-year lifecycle costs.** A cost card compares commercial HEPA units and box-fan filter kits on upfront plus five-year filter replacement cost per cfm using the engine's exact cost model.
10. **Supports dark mode automatically.** The `prefers-color-scheme: dark` media query swaps to a dark token set with `color-scheme: light dark`. All text contrast stays at or above 4.5:1 and all control borders at or above 3:1 in both light and dark modes (WCAG 1.4.3 and 1.4.11).
11. **Charts the grant budget sensitivity curve.** An interactive SVG line chart runs the exact optimizer across a deterministic sweep of grant budgets from `$0` to the campus cap, plotting student-hours at or below 9.0 µg/m³ against budget. The knee of the curve marks the step with the steepest marginal gain per `$1,000`. Quick-budget milestone buttons (`$500`, `$1,000`, `$1,500`, `$2,500`, `$4,000`, Target) apply any stop live, and every data point is keyboard-focusable with an `aria-live` readout of rooms funded, coverage and marginal ROI. A compact milestone comparison row appears on the printed proposal.
12. **Stress-tests the plan against rising smoke.** A grouped SVG bar chart holds the exact funded equipment package fixed while outdoor PM2.5 escalates through four EPA 2024 tiers (Moderate 35.4, USG 55.4, Unhealthy 125.4, Very Unhealthy 148.6 µg/m³), comparing baseline vs funded student-hour-weighted mean classroom PM2.5 at each tier. Every tier label states the exact EPA 2024 category that `js/core.js` computes for that outdoor value, enforced by a regression test. A companion table reports student-hours kept at or below 9.0 and 35.4 µg/m³, and 44px quick-test buttons jump the outdoor value to any tier live. All physics calls go directly to the steady-state functions in `js/core.js`.
13. **Checks high-sensitivity room equity.** The equity panel lists every nurse office and portable classroom, marks whether the current plan funds it, and for unfunded rooms computes the exact marginal first-year cost and modeled PM2.5 reduction to fund the cheapest effective intervention, all read directly from `js/core.js`. An unfunded sensitive room whose modeled no-intervention baseline is already at or below the 9.0 µg/m³ Good threshold is reported honestly as already clean for threshold compliance instead of being claimed to have no effective addition within equipment limits. It restates that the exact DP knapsack maximizes unweighted student-hours and does not rank medical sensitivity. This is read-only guidance and never alters the optimizer result. A compact stress-test and equity line appears on the printed proposal, which stays strictly one US Letter page at the twelve-room maximum in both English and Spanish.
14. **Builds a bilingual board and grant memo in one click.** The memo builder compiles the live modeled plan into a clean, copyable plain-text memo and an OWASP-safe CSV procurement sheet, in both English and Spanish. The memo includes the scenario (outdoor PM2.5, AQI category, budget, cost case), modeled results (rooms funded, planned cost, unspent remainder, student-hour-weighted mean PM2.5 reduction, coverage change), the ranked purchase plan, the four-tier EPA 2024 smoke escalation stress test with the funded package held fixed, the high-sensitivity room equity check, and explicit demonstration-planning boundaries. Every number is read directly from the exact optimizer in `js/core.js` and the stress-test and equity checks in `js/stress-test.js`. The procurement CSV uses stable machine-readable English headers, passes every cell through the same `Core.csvEscapeCell` formula-injection neutralization as the plan CSV, and includes a UTF-8 BOM for spreadsheet compatibility. The memo preview updates live on every edit and switches language with the interface.
15. **Runs a wildfire smoke day hour by hour.** The smoke day simulator takes the current funded plan through one school day, 8:00 AM to 4:00 PM, at outdoor AQI 150, 224 or 300. It solves the same room mass balance as the plan over time for every room, with and without the funded equipment, and draws both lines over the EPA 2024 category bands with a line at 35.4 µg/m³. A summary shows peak classroom PM2.5, student-hours kept at or below 35.4 µg/m³ and the funded and unfunded rooms. A room picker charts any single room, a table lists all of them, and one checkbox adds the smoke day to the board memo. The checkbox is off by default. Choosing a smoke scenario never changes the plan, the share link or the printed proposal.
16. **Shows the five-year total cost of ownership for the actual plan.** The TCO panel breaks down the exact selected plan year by year: Year 1 carries first-year purchase and installation costs, and Years 2 through 5 carry recurring annual filter and maintenance costs, per room and as a campus total. Every figure is read directly from the cost model in `js/core.js` and follows the selected cost case. A school board can see exactly what the plan costs in year 3, not just a per-cfm comparison.
17. **Compares an equity-weighted sensitivity view.** A read-only panel re-runs the exact optimizer with vulnerability-weighted student-hours for nurse offices and portable classrooms (adjustable weight from 1.0x to 5.0x, default 2.0x). It shows a side-by-side diff of the default unweighted plan versus the equity-weighted plan, listing every room whose funding or action would change. The default optimizer result and all default numbers are never altered; this is a what-if sensitivity view only.
18. **Shows what changes with a larger grant.** The funding explorer compares the two optimal purchase lists, including rooms that lose funding. With an extra `$500` in the demo, three increases totaling `$757` and one cut of `$274` add up to `$483` in net spending. Each changed room shows the old and new equipment and modeled PM2.5. The comparison leaves the original plan intact.

![Smoke day simulator at outdoor AQI 224: funded rooms peak at 32.4 instead of 77.1 µg/m³](docs/evidence/smoke-day-en.png)

## Quick start

No build step, install step, account or dependency is required.

Directly opening `index.html` also works in Chromium-based browsers because the app uses classic relative scripts rather than ES modules.

For static HTTP testing:

```sh
python3 -m http.server 8000
# open http://localhost:8000/
```

The same server command is available as `npm start`. Static hosting needs no generation step; `.nojekyll` is included.

## What the page shows first

The page opens on the wildfire smoke demonstration: outdoor PM2.5 148.6 µg/m³ and a `$1,500` middle-case first-year budget. A live Classroom Air Verdict strip sits directly below the header, above every input, and reads in plain language: Very Unhealthy outdoor air at AQI 224, four rooms funded for `$1,498`, and modeled classroom PM2.5 dropping from 77.1 to 32.4 µg/m³ across funded rooms. The verdict recomputes on every budget, scenario or room edit. The plan chooses two MERV 13 upgrades and two commercial HEPA units, leaving `$2` unspent because every remaining useful addition costs more than that. The AQI readout is 224, Very Unhealthy, under the EPA 2024 PM2.5 breakpoints.

Useful comparison cases:

- Moderate smoke, PM2.5 38.2 and `$1,500`: a mixed MERV 13 and portable HEPA allocation.
- Moderate smoke, PM2.5 38.2 and `$6,000`: all eight demonstration rooms reach the modeled target, spending `$5,960` in the middle case.
- Wildfire smoke, PM2.5 148.6 and `$5,000`: all eight rooms receive portable HEPA funding, spending `$4,840` in the middle case.

These are demonstration outputs, not claims about a real campus.

## Model and assumptions

Each room is a well-mixed screening volume at steady state:

```text
indoor PM2.5 = P x outdoor air changes x outdoor PM2.5 / total removal changes
total removal changes = outdoor air changes + deposition + mechanical filtration + portable clean air
```

The smoke day simulator uses the time solution of the same equation:

```text
C(t) = steady state + (starting level - steady state) x exp(-total removal changes x hours)
```

Results for the default `$1,500` plan, which funds four of eight rooms (1,652 student-hours per day):

| Outdoor smoke | Funded-room peak, before to after | Student-hours at or below 35.4 µg/m³, before to after | Room-hours at or below 35.4, before to after |
| --- | --- | --- | --- |
| Moderate smoke, AQI 150 (55.4 µg/m³) | 28.7 to 12.1 µg/m³ | 1,652 to 1,652 | 64 to 64 of 64 |
| Heavy smoke, AQI 224 (148.6 µg/m³) | 77.1 to 32.4 µg/m³ | 0 to 425 | 0 to 18 of 64 |
| Severe plume, AQI 300 (225.4 µg/m³) | 116.9 to 49.1 µg/m³ | 0 to 371 | 0 to 16 of 64 |

At AQI 150 every demonstration room already stays at or below 35.4 µg/m³ without funding, so the plan adds no protected hours there. It lowers the peak and moves 371 student-hours to 9.0 µg/m³ or below. AQI 150 is the top of the EPA category Unhealthy for Sensitive Groups; "moderate smoke" is only the scenario name.

Smoke day assumptions: outdoor smoke stays constant all day; each room starts at its steady state for 9.0 µg/m³ outdoor air with its equipment already running; an hour counts only when the room stays at or below the threshold for the whole hour; student-hours are spread evenly over the day and capped at eight hours. Early hours can count while smoke is still building indoors, so the totals can be higher than in the steady-state stress test. EPA categories are defined for 24-hour averages and serve as reference bands here.

| Assumption | Value |
| --- | --- |
| PM2.5 target | 9.0 µg/m³ |
| Penetration factor P | 0.8 |
| Indoor deposition | 0.2 air changes per hour |
| Commercial HEPA unit | 450 cfm, up to 4 per room |
| Box-fan filter kit | 260 cfm, up to 2 per room, only when enabled |
| MERV 8 or unknown filter | 0.20 single-pass PM2.5 efficiency (illustrative coarse-filter planning assumption; ASHRAE 52.2 sets no E1 or E2 minimum for MERV 8) |
| MERV 13 filter | 0.85 single-pass PM2.5 efficiency (matches its ASHRAE 52.2-2017 E2 1-3 µm floor of at least 85%; E1 0.3-1 µm requires at least 50% and E3 3-10 µm at least 90%, so 0.85 is an upper-bound planning value for the 1-3 µm range) |
| MERV 13 upgrade | Available only for rooms marked MERV 8 or unknown; replaces the 0.20 factor with 0.85 |
| Outdoor air changes | 0.5 to 1.0 per hour by room type |
| Existing mechanical clean air | 0.45 to 1.2 system air changes times the filter factor, modeling filtered recirculation only (outdoor-air intake is a separate source term); never above the system rate |

Every filtration factor is a fraction in (0, 1]. No factor exceeds 1.0, so filtration can never remove more particles than enter the system in a single pass. The factors are illustrative planning assumptions, not ASHRAE 52.2 ratings: ASHRAE 52.2 specifies no E1 (0.3-1 µm) or E2 (1-3 µm) minimum for MERV 8 (its only requirement is E3, 3-10 µm, at 70% or higher), so the 0.20 MERV 8 factor is a coarse-filter assumption. ASHRAE 52.2-2017 requires MERV 13 to capture at least 50% of E1 (0.3-1 µm, the wildfire-smoke fine fraction) particles on average (below 75%, or it would rate MERV 14), at least 85% of E2 (1-3 µm) and at least 90% of E3 (3-10 µm). The 0.85 MERV 13 factor matches that filter's E2 floor, so 0.85 is an upper-bound planning value for the 1-3 µm range rather than a fine-particle guarantee.

Planning costs scale with floor area for MERV upgrades. In the middle case the formula is `$200` plus `$0.08` per square foot for the first year and `$100` plus `$0.04` per square foot annually. Commercial HEPA units use low, middle and high first-year planning costs of `$320`, `$440` and `$690`, with middle recurring filter cost `$90` per year. Box-fan kits use `$120`, `$160` and `$230` first-year planning costs, with middle recurring cost `$70` per year. These are editable assumptions in `js/core.js`, not quotes.

The results include a five-year lifecycle cost comparison per cfm. In the middle case a commercial HEPA unit costs `$440` upfront plus `$90` per year in filters, about `$800` over five years or `$1.78` per cfm. A box-fan filter kit costs `$160` upfront plus `$70` per year, about `$440` over five years or `$1.69` per cfm. The comparison follows the selected cost case.

AQI categories use the EPA 2024 revised PM2.5 breakpoints. Concentrations are truncated to 0.1 µg/m³ before lookup. Above 325.4 µg/m³ the app reports `500+` rather than inventing a larger index.

## Honest scope

These boundaries appear in the app and on the printed proposal:

- Modeled projection, not a live sensor feed or a measurement.
- Screening aid only. It is not medical advice and does not measure health outcomes.
- Verify emergency decisions, HVAC changes, electrical load, noise, procurement and placement with district policy, qualified staff and local public-health guidance.
- Demonstration rooms and costs are planning inputs. The prototype has not been piloted in a school.

What it does not do:

- It does not read a sensor, API, camera, GPS or account.
- It does not compute the EPA NowCast. It uses one user-entered PM2.5 value.
- It models PM2.5 only. Ozone, carbon dioxide, wildfire smoke chemistry, humidity, noise, electrical capacity and ventilation system compatibility are outside the model.
- It does not claim adoption, outcome data, school pilots, partnerships or measurements.
- It is not a substitute for a licensed HVAC, public-health or emergency-planning professional.

## AI assistance disclosure

AI coding tools wrote most of the code and tests. This is an explicitly AI-assisted contest prototype. The project makes no fabricated claim of human testers, school deployment, measured outcomes, users, partners or pilot data.

## Privacy and offline behavior

- No fonts, CDNs, analytics, cookies, login, server calls or external runtime URLs.
- The social preview tags name the first-party page address and `docs/og-preview.png` by absolute URL because link crawlers need one. The page itself never requests them, and the checkers allow exactly those three tags and no other address.
- A strict Content-Security-Policy meta tag uses `default-src 'none'`, same-origin classic scripts and styles, `connect-src 'none'` and `worker-src 'self'`.
- All dynamic text is written with `textContent` or SVG text nodes. There is no `innerHTML`, HTML parser injection, `eval` or remote executable content.
- localStorage holds only the language and scenario values. The URL hash reproduces the last valid scenario locally. Anyone with that link can read its room names. Use generic labels and keep personal information out of them.
- `sw.js` precaches the static assets with `cache: 'reload'` requests and handles only same-origin GET requests. Page navigations fall back to the precached shell offline (using `ignoreSearch`); other same-origin requests are served from the precache when present and otherwise fetched from the network without being written to the cache, so arbitrary responses are never cached at runtime. Cache cleanup is scoped to this app's cache prefix.
- The audit uses a fresh isolated browser context for each page lane and removes its throwaway profile afterward.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | The application page and hidden print proposal |
| `styles.css` | Responsive screen, reduced-motion and US Letter print styles |
| `js/core.js` | AQI conversion, room physics, costs, exact optimizer, CSV and state serialization |
| `js/budget-curve.js` | Budget sensitivity sweep, knee detection and marginal ROI helpers |
| `js/stress-test.js` | Smoke escalation stress-test and high-sensitivity room equity check |
| `js/smoke-day.js` | Hour-by-hour smoke day simulation for the current plan |
| `js/memo-builder.js` | Bilingual board and grant memo text and OWASP-safe procurement CSV builder |
| `js/tco-panel.js` | Five-year plan total cost of ownership, year-by-year breakdown |
| `js/equity-sensitivity.js` | Equity-weighted sensitivity view with side-by-side plan comparison |
| `js/funding-explorer.js` | Interactive marginal funding explorer with plan diff |
| `js/i18n.js` | English and Spanish dictionaries with placeholder parity |
| `js/app.js` | DOM rendering, editable inventory, SVG chart, CSV download and print sheet |
| `sw.js` | Offline precache, network-first refresh and same-origin fetch handling |
| `tests/core.test.js` | Model, optimizer, state and scenario tests |
| `tests/budget-curve.test.js` | Budget sweep monotonicity, solver match, knee detection and i18n tests |
| `tests/stress-test.test.js` | Smoke escalation physics, monotonicity, equity check and i18n parity tests |
| `tests/memo-builder.test.js` | Bilingual memo content, EPA tier agreement, OWASP CSV neutralization, determinism and zero-diff core.js tests |
| `tests/smoke-day.test.js` | Smoke day equation check, monotonicity, student-hour recount, plan match, memo and contrast tests |
| `tests/csv.test.js` | CSV escaping and determinism tests |
| `tests/i18n.test.js` | Translation completeness tests |
| `tests/social-preview.test.js` | Social preview tag, image and generator tests |
| `tests/static.test.js` | CSP, offline, accessibility, privacy and formatting tests |
| `tests/browser-audit.js` | Headless Chromium desktop, mobile, file, print and offline audit |
| `scripts/check.js` | Dependency-free project consistency checker |
| `scripts/og-preview.js` | Renders the social preview image from the live default plan with headless Chrome (`node scripts/og-preview.js`) |
| `scripts/run-tests.js` | Test runner wrapper that verifies the README test count against the live run |
| `docs/og-preview.png` | 1200 by 630 social preview image named by the Open Graph and Twitter tags |
| `docs/judge-brief.md` | One-page non-technical summary for contest judges |
| `docs/school-implementation-guide.md` | Practical adoption guide for school officials |
| `docs/evidence/` | Regenerated desktop, mobile and printable-proposal evidence |
| `tests/judge-plan.test.js` | Executive summary, judge brief, implementation guide and protected-invariant tests |
| `tests/tco-panel.test.js` | Five-year TCO computation, fail-closed input handling, i18n parity and Film #5 invariant pins |
| `tests/equity-sensitivity.test.js` | Equity weight sanitization, sensitivity computation, scenario immutability, i18n parity and Film #5 invariant pins |
| `tests/funding-explorer.test.js` | Marginal funding diff, reallocation accounting, budget cap enforcement, i18n parity and Film #5 invariant pins |

## Verification

```sh
npm test
npm run check
node tests/browser-audit.js
```

**Node tests: 401 of 401 pass.** They cover EPA category edges, truncation, hostile input validation, hand-derived room physics, MERV filtration factors staying at or below 1.0 with accurate ASHRAE 52.2 disclosure wording, mechanical clean air as filtered recirculation never exceeding the system rate, MERV availability, optional box-fan packages, five-year lifecycle cost per cfm, brute-force agreement across deterministic optimizer fuzz cases, zero and clean-air edge cases, demonstration portfolios, determinism, invalid-input withholding, hostile room names, invisible and bidirectional character stripping, state hash round trips, share-link budget warnings that distinguish the `$1,500` default fallback from clamped or rounded adjustments with the actual adjusted amount in both languages, raw budget validation, localized default room names in both languages, all eight demonstration room names localizing from English to Spanish and back with custom user-typed names preserved, the roi.row string carrying no vestigial name placeholder in either language, cost cases, CSV formula-injection escaping for ASCII and full-width prefixes with strict finite number preservation (including negatives), CRLF output, just-missed target rounding, the unspent remainder, the twelve-room limit, print column proportions and header wrapping, the compact sheet rule with at least 9pt table text, share-link hash handling, the skip link target, social preview tags and image, translation parity including the filtration disclosure and share-link budget warning strings, zero audience meta-talk in any string, plain-language verdict copy without invented index units, CSP rules, external URL bans with one narrow first-party social preview allowance, classic `file://` script loading, service-worker navigation-only offline fallback with no runtime caching of arbitrary GETs, cache version currency, HTML safety, labels, touch-target CSS, light and dark contrast tokens including WCAG 1.4.11 control borders, chart bar segments and the hazard badge edge clearing 3 to 1 against its own background and the card surface in both themes, Remove button text contrast in both themes, filter select width against truncation, verdict strip position above all inputs, print rules, honesty labels, dash scanning and private-path scanning, budget curve sweep monotonicity, exact solver match at every sweep stop, knee detection, marginal ROI computation, zero-room and zero-budget edge cases, curve localization key parity in both languages, smoke escalation physics matching `js/core.js` to floating-point precision across all four EPA tiers, exact EPA 2024 category agreement between every smoke tier label and `Core.pm25ToAqi` for that tier's outdoor value, indoor PM2.5 monotonicity with rising outdoor smoke, funded never exceeding baseline in any room and tier, high-sensitivity room equity detection with exact marginal cost verified against core.js, the already-clean equity edge case at outdoor PM2.5 5 reporting threshold compliance instead of equipment limits, cheapest-effective-intervention selection, stress-test and equity localization key parity in both languages, bilingual memo text content in English and Spanish with all placeholders resolved, memo EPA tier category labels matching `Core.pm25ToAqi` exactly at every stress tier in both languages, student-hour-weighted mean disclosure present in both memo languages, demonstration-planning disclosure lines present in both memo languages, memo purchase lines matching the exact optimizer ranking, localized default room names flowing into the Spanish memo and procurement CSV and round-tripping back to English with custom names preserved, memo and procurement CSV determinism across identical plans, zero-budget and no-sensitive-room memo edge cases, procurement CSV headers and CRLF endings, scenario metadata rows, summary metric rows, purchase line items, stress-tier rows matching core.js physics, equity summary rows, OWASP formula-injection neutralization for hostile room names in the procurement CSV, CSV quoting for commas and double quotes, memo-builder i18n key parity with matching placeholders across English and Spanish, zero em dash or en dash in any memo string, zero innerHTML, eval, Math.random, external URL or network API in memo-builder source, byte-identical zero diff in pre-existing js/core.js verified against git HEAD, memo-builder runtime non-interference with core.js exports, the smoke day time solution against independent numerical integration, its agreement with the verdict numbers, monotonicity with clean-air delivery and outdoor AQI, a student-hour recount, a room-by-room match with the exact plan, and an unchanged default memo.

**Browser audit: 258 of 258 checks pass** in throwaway headless Chromium profiles at 1280 by 800 and 390 by 844 in both light and dark color schemes. It verifies the demo allocation, EPA 224 Very Unhealthy result, the live Classroom Air Verdict within the first 800px desktop and 844px mobile, plain-language verdict copy without invented index units, the five-year lifecycle cost card, zero horizontal overflow, 44 px effective touch targets including the skip link, accessible names, SVG label bounds, inventory input visibility, the visible filter column next to room type, real button clicks, skip-link focus movement, PM number and slider synchronization, preset deselection, the Custom preset staying in step with the loaded scenario, reset and typed-value handling, budget recomputation, the unspent remainder on screen and in print in both languages, ranked purchases, ROI, first-unit and added-unit funding wording, room-input validation and writeback, add/remove-room behavior, the twelve-room limit notice and the feedback for a refused add, same-row keyboard focus retention, invalid-input export blocking, moderate-smoke target coverage, target-boundary display precision, distinct raw and threshold CSV metric names, real CSV Blob bytes including the UTF-8 BOM and scenario metadata, a share link pasted into an open tab, one-page English and Spanish print PDFs on both US Letter and A4, one-page twelve-room print cases in English and Spanish with 70 character room names and box-fan kits enabled, a one-page twelve-room Spanish sheet with localized default room names, an unbreakable room-name case, a check that no print cell text spills out of its column and that these sheets keep at least six percent of the printable height free, dark mode rendering with zero overflow, zero console and page errors, zero foreign requests, phone layout in English and Spanish with zero overflow in both, direct `file://` loading, service-worker registration, the `school-air-action-planner-v2026-12-30-v13` precache name and offline recomputation from the cache, the smoke escalation stress chart with accessible SVG title and description, the four-tier stress table, 44px stress quick-test buttons that jump outdoor PM2.5 live, the equity check listing nurse and portable rooms, translated Spanish stress-test and equity headings, all eight default room names localizing to Spanish across the inventory table, plan table, allocation chart, equity notes and memo on language switch and restoring to English on the switch back, a custom user-typed room name surviving both switches, the stress-test and equity lines on the print sheet, the bilingual memo preview rendering in English and Spanish with the memo title, EPA category, purchase plan and boundaries sections, memo copy and procurement CSV buttons enabled and readonly textarea state, the procurement CSV download producing an OWASP-safe CSV with the procurement_sheet marker and disclosure row under the expected file name, the memo copy button announcing through its polite live region, three polite live regions (status line, curve readout, memo status), the mobile memo preview rendering with enabled buttons, and the smoke day simulator in all three scenarios, both languages and desktop, phone and dark phone views: numbers matched to the model, no clipped or overlapping chart text, zero overflow, the plan and share link left unchanged, the memo toggle, and a one-page proposal with the toggle on.

Sample output: [English budget proposal](docs/evidence/action-sheet-en.pdf), [Spanish budget proposal](docs/evidence/action-sheet-es.pdf), [twelve-room budget proposal](docs/evidence/action-sheet-12room-en.pdf), [twelve-room Spanish budget proposal with long room names and box-fan kits](docs/evidence/action-sheet-12room-es.pdf), [mobile results](docs/evidence/mobile-en-results.png).

## License

MIT
