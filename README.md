# Which rooms should your PTA fund first for cleaner air?

[Open School Air Action Planner](https://aariv.xyz/school-air-action-planner/) and try `$1,500`, then `$2,500`. At the smaller budget, changing one filter assumption changes what the library gets. At the larger budget, the list holds steady.

![Wildfire example with the budget, funded rooms, school-wide average and smoke comparison](docs/evidence/desktop-en-demo.png)

## The problem, the solution, and the community impact

**The problem.** A PTA treasurer planning for wildfire smoke has a fixed budget. Money spent on a portable cleaner for the library may leave another room without a filter upgrade.

**The solution.** The eight-room example puts one HEPA cleaner in each portable classroom and upgrades the filters in Grade 4 and the library. It spends `$1,498` and leaves `$2` of the `$1,500` demonstration budget unspent.

**The community impact.** A treasurer can show the board who benefits and who is left out. Modeled PM2.5 falls from 77.1 to 32.4 in the four funded rooms, but only from 76.7 to 54.8 across all eight. Both averages weight rooms by student-hours. None reaches the 9.0 target.

## What it does

Change the budget to recalculate immediately. Edit the inventory, outdoor PM2.5 and cost estimate for a different scenario. Switching examples asks before replacing edited rooms. Download the room CSV, copy a grant memo or print a proposal in English or Spanish.

[Starbridge pitch](docs/starbridge-pitch.md) | [Judge brief](docs/judge-brief.md) | [School implementation guide](docs/school-implementation-guide.md)

### What changes for fine smoke?

The planner solves the same example twice. The lower capture assumption applies to existing MERV 13 filters and upgrades. Each row uses its own best purchase list. All PM2.5 values are modeled student-hour averages in micrograms per cubic meter.

| Budget | MERV 13 capture | Spent | Funded rooms | All eight rooms |
| --- | --- | --- | --- | --- |
| `$1,500` | 85% | `$1,498` | 4 rooms, 77.1 to 32.4 | 76.7 to 54.8 |
| `$1,500` | 50% | `$1,320` | 3 rooms, 78.9 to 23.8 | 76.7 to 55.2 |
| `$2,500` | 85% | `$2,472` | 6 rooms, 77.2 to 31.6 | 76.7 to 40.7 |
| `$2,500` | 50% | `$2,472` | 6 rooms, 77.2 to 33.0 | 76.7 to 41.8 |

At `$1,500`, dropping both upgrades pays for a third HEPA cleaner in the library. Grade 4 loses funding. At the same 50% capture, keeping the original list would leave the four funded rooms at 38.5 and all eight at 57.8. Switching to three HEPA cleaners brings the school-wide average to 55.2. Compare the last column because the funded group changes.

At `$2,500`, both lists put a MERV 13 upgrade in Grade 3 and one HEPA cleaner each in Grade 4, both portable classrooms, the library and cafeteria.

If local policy allows box-fan kits, turn them on. At `$1,500` and 85% capture, the illustrated kits raise the number of funded rooms from four to seven and modeled exposure reduction from 28.5% to 48.5%. The example assumes one fan and four filters. Its 260 cfm and `$160` middle cost are hypothetical inputs. Verify the actual equipment before relying on that comparison.

## Where this tool loses

- A bigger grant can leave a room worse off. The nurse office gets a filter at `$2,000` and loses it at `$2,500`. At `$1,500`, doubling the weight for nurse and portable rooms changes nothing. At 3.3 times the weight, the nurse office replaces Grade 4. The model cannot set medical priorities.
- The planner accepts up to 12 rooms. For a wing, the school-wide figure covers only the entered rooms. Airflow is fixed by room type. The interface offers low, middle and high estimates. Changing prices or airflow requires editing [the model](js/core.js).
- This prototype has not been piloted in a school. It models PM2.5 only. It does not measure particles, predict health outcomes or give medical advice. Ask qualified staff to review local guidance, ventilation, electrical load, noise, placement and quotes.

## Reproduce one number

1. Choose **Wildfire smoke grant**. Use the eight original rooms, outdoor PM2.5 of 148.6, `$1,500`, middle costs, kits off and the main 85% assumption.
2. Select **Download CSV**. For each room multiply `final_pm25` by `students` and `hours_per_day`. Sum the eight products. Divide by the sum of `students * hours_per_day`, which is 1,652.
3. Round once to get **54.8**. The CSV rounds the individual room values to two decimals. To check with full precision, run this in the repository root.

```sh
node -e "const c=require('./js/core.js'), s=c.planCampus(c.defaultScenario()).summary; console.log(s.finalExposure / s.totalStudentHours)"
```

The [EPA filter table](https://www.epa.gov/indoor-air-quality-iaq/what-merv-rating) lists MERV 13 minimum capture of 50% for 0.3 to 1 micron particles and 85% for 1 to 3 microns. The main plan uses 85% as an optimistic assumption. Neither percentage measures performance in a particular school. The smoke check reruns the optimization at 50%. Exports describe the main plan.

## How the model works

Each room is a well-mixed volume. The estimate uses outdoor PM2.5 times 0.8 times outdoor air changes per hour, divided by the sum of outdoor air changes, deposition (0.2 per hour), filtered recirculation and portable clean air changes. The example assumes 450 cfm per HEPA cleaner. Room airflow, equipment delivery and prices are illustrative.

The planner compares eligible equipment combinations using an exact multiple-choice knapsack in whole dollars. It maximizes the reduction in exposure **above** 9.0, weighted by students times occupied hours. The budget chart plots the percentage reduction in **total** exposure. Its ring marks the steepest gain per `$1,000`. The smoke day simulation holds purchases fixed while outdoor conditions change.

## Run and verify

Open `index.html` directly in Chromium or run `npm start` and open `http://localhost:8000/`. No install, build or login is required. The service worker caches the app for offline use after the first successful load on localhost or HTTPS. The browser saves the scenario and language locally. Anyone with the share link can read room names. Use generic labels.

```sh
npm test
npm run check
npm run audit:browser
```

**Node tests: 407 of 407 pass.** The checks cover the optimizer against brute force, room physics, both capture assumptions, export safety, language parity and offline assets.

**Browser audit: 259 of 259 checks pass.** The browser audit uses headless Chromium. Set `CHROME_PATH` if Chrome is outside its default macOS location.

Sample proposals from Chromium include the [English](docs/evidence/action-sheet-en.pdf) and [Spanish](docs/evidence/action-sheet-es.pdf) examples and twelve-room cases in [English](docs/evidence/action-sheet-12room-en.pdf) and [Spanish](docs/evidence/action-sheet-12room-es.pdf).

AI coding tools wrote most of the code and tests.

## License

MIT
