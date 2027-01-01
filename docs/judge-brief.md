# Which rooms should your PTA fund first for cleaner air?

## The problem

A PTA treasurer has `$1,500` to plan for wildfire smoke. Giving the library a portable cleaner instead of a filter upgrade could leave another classroom without funding. What would justify that trade?

## The solution

In [School Air Action Planner](../index.html), change the budget and read the purchase list. The eight-room example spends `$1,498` on two HEPA cleaners and two MERV 13 upgrades. Modeled PM2.5 falls from 77.1 to 32.4 in the four funded rooms and from 76.7 to 54.8 micrograms per cubic meter school-wide. Both averages weight each room by student-hours. No room reaches 9.0.

## What makes it innovative

The planner shows which purchases depend on a filter assumption. At 50% capture instead of 85%, the library gets a HEPA cleaner, both filter upgrades disappear and the plan costs `$1,320`. Raise the budget to `$2,500` and the purchase list holds steady across both assumptions. The [calculation and source](../README.md#reproduce-one-number) are available for review.

## Community impact potential

Bring a bilingual budget proposal to a meeting and ask who is left out. At `$2,000` the demo funds the nurse office. At `$2,500` it drops that purchase. Doubling the weight on nurse and portable rooms leaves the original `$1,500` plan unchanged. At 3.3 times the weight, the nurse office replaces Grade 4.

## Honest limitations

The prototype has not been piloted in a school. It models PM2.5 in up to 12 rooms. It offers three price estimates and fixed airflow by room type. Staff must verify local costs, equipment compatibility and priorities. This is a screening aid and not medical advice.

## Feasibility

The browser app works offline after caching and needs no account. It solves a multiple-choice knapsack in whole dollars for the exact best reduction in student-hour exposure above 9.0 within its equipment menu.

**Node tests: 407 of 407 pass.** Checks include model arithmetic, bilingual text, CSV escaping and selected WCAG 2.1 AA contrast thresholds.

AI coding tools wrote most of the code and tests.
