# Judge Brief: School Air Action Planner

## The problem

Wildfire smoke events are increasing in frequency and severity. When smoke hits, schools must decide quickly which classrooms get limited clean-air funding. Today that decision is made without data, leading to inequitable outcomes: portable classrooms and nurse offices, which often house the most vulnerable students, are frequently last in line.

## The solution

School Air Action Planner is a free, offline, no-login web tool that turns three inputs into a board-ready funding plan:

1. One outdoor PM2.5 reading (from any weather or air-quality app)
2. A campus room inventory (room type, size, students, hours, existing filters)
3. A grant budget in whole dollars

The tool solves an exact optimization problem: given the budget, which combination of filter upgrades and portable air cleaners reduces student exposure the most? The answer is a ranked purchase plan with per-room costs, modeled air-quality improvement, and a one-page printable proposal.

## What makes it innovative

- **Exact, not approximate.** The optimizer solves a multiple-choice knapsack problem in whole dollars using dynamic programming. Every dollar is accounted for. The plan never exceeds the budget.
- **Radically transparent.** Every assumption is documented in the source. Filtration factors cite ASHRAE 52.2-2017 minimums. Costs are editable planning values, not hidden constants.
- **Honest by design.** The tool states clearly what it does not do: it is not medical advice, not a sensor feed, not a substitute for an HVAC professional. AI coding tools wrote most of the code and tests.
- **Bilingual from day one.** Full English and Spanish support with localized room names, interface, print proposal, and grant memo.
- **Multi-year budget clarity.** A five-year total cost of ownership panel shows year-by-year costs for the actual selected plan, so a school board sees the full maintenance commitment, not just year 1.
- **Equity sensitivity analysis.** A read-only what-if view re-runs the optimizer with vulnerability-weighted student-hours for nurse offices and portable classrooms, showing exactly how the allocation would shift under an equity-focused objective without changing the default plan.
- **Interactive funding explorer.** An extra `$500` in the demo shifts `$274` away from one classroom. The explorer shows which rooms gain or lose equipment and how each change affects modeled PM2.5.

## Community impact potential

- A school can go from outdoor air reading to a board-ready proposal in under ten minutes.
- The tool is free, offline-capable, and runs on any device with a browser. No IT infrastructure required.
- The equity check specifically flags unfunded nurse offices and portable classrooms, making invisible inequities visible to decision-makers.
- The printed proposal and grant memo lower the barrier for PTAs and school boards to apply for clean-air funding.

## Feasibility

- Zero dependencies, zero build step, zero cost to host. The entire app is static files on any web host or even a USB stick.
- 401 automated tests verify the physics, optimizer, accessibility, privacy, and bilingual parity.
- Works offline after first load via a service worker. No user data leaves the device.

## Honest limitations

- Modeled projections, not measurements. The tool has not been piloted in a real school.
- Screening aid only. Not medical advice. Emergency decisions need qualified staff.
- PM2.5 only. Ozone, CO2, humidity, noise, and electrical capacity are outside the model.

## Verification

- 401 of 401 Node tests pass (physics, optimizer, CSV safety, i18n parity, accessibility, privacy)
- 258 of 258 headless browser checks pass (desktop, mobile, print, offline, dark mode)
- WCAG 2.1 AA contrast in light and dark modes
- OWASP CSV formula-injection neutralization on all exports
- Strict Content-Security-Policy: no external requests, no analytics, no cookies
