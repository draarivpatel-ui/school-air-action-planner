# School Air Action Planner

A no-login browser tool that helps a school nurse, teacher, coach or facilities lead turn one outdoor PM2.5 reading into three answers:

1. **Outdoor activity decision.** The EPA 2024 PM2.5 AQI category, the AQI number, and plain guidance for all students, for students with asthma or other sensitivities, and for athletics and PE.
2. **Modeled indoor air.** What a well-mixed box model projects for one room with the air cleaners off and on, the clean air changes per hour they add, and a two-hour chart of the drop.
3. **Sizing and budget.** The smallest number of the chosen cleaner type that reaches 5 clean air changes per hour and keeps modeled indoor PM2.5 at or below 9.0 µg/m³, with a low to high upfront cost, yearly filter cost and first-year cost per student.

One click prints a single US Letter **School Air Action Sheet** in English or Spanish.

**Live demo:** [https://aariv.xyz/school-air-action-planner/](https://aariv.xyz/school-air-action-planner/)

**Submission guide:** [DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md)

![Desktop view after the wildfire demo](docs/evidence/desktop-en-demo.png)

## Try it

Press **Run wildfire classroom demo**. The page loads a fixed sample: outdoor PM2.5 148.6 µg/m³, a portable classroom with 30 students and two Corsi-Rosenthal boxes. Then change any of the three inputs:

| Input | Range |
| --- | --- |
| Outdoor PM2.5 | 0 to 500 µg/m³; the slider gives each AQI category an equal share of the track, with the EPA 2024 breakpoints marked |
| Classroom | Portable, standard or gym/cafeteria preset; floor area, ceiling height and student count are editable |
| Air cleaners | Corsi-Rosenthal box, mid-size HEPA or commercial HEPA; 0 to 6 units |

Every result recalculates as you type, drag or press arrow keys. The language button switches every label, result and the print sheet between English and Spanish. The chosen language and inputs are kept in the URL hash (so a link reproduces the scenario) and in localStorage.

## Quick start

No build step and no dependencies.

```sh
python3 -m http.server 8000
# open http://localhost:8000/
```

The same server command is available as `npm start`.

ES modules do not load from `file://`, so open it through any static server.

## Honest scope

These four labels sit beside the results and on the printed sheet:

- Modeled projection, not a live sensor feed.
- Screening aid only; not medical advice.
- Verify emergency decisions against district policy and local public-health guidance.
- Sample data are fixed demonstration data unless you enter new values.

What it is not:

- It reads no sensor or API. It takes one PM2.5 value and does not compute the EPA NowCast.
- It models PM2.5 only. Ozone and other pollutants are out of scope.
- The activity wording is a planning summary keyed to each AQI category. It is not an official EPA script.
- It has not been piloted in a school. No outcome or adoption is claimed.

## The model

One well-mixed room at steady state with a constant outdoor level:

```
indoor PM2.5 = P × a × outdoor PM2.5 / (a + k + e_building + e_cleaners)
e_cleaners   = units × CADR (cfm) × 60 / room volume (ft³)
```

| Assumption | Value |
| --- | --- |
| Penetration factor P | 0.8 |
| Indoor settling k | 0.2 per hour |
| Outdoor air changes a | portable 1.0, standard 0.6, gym/cafeteria 0.5 per hour |
| Building filter clean air changes | portable 0.5, standard 1.0, gym/cafeteria 0.5 per hour |
| Clean air delivery per unit | Corsi-Rosenthal box 380 cfm, mid-size HEPA 250 cfm, commercial HEPA 650 cfm (fresh filters) |
| Unit price | box `$70` to `$130`, mid-size HEPA `$250` to `$450`, commercial HEPA `$800` to `$1,500` |
| Filters per year | box `$50` to `$100`, mid-size HEPA `$60` to `$140`, commercial HEPA `$150` to `$300` |

All of these are stated engineering assumptions for planning, not measurements from a real school and not price quotes. The chart starts from the cleaners-off level and follows the exact exponential solution toward the cleaners-on level. When even 40 units of the chosen type cannot reach both targets (a gym in hazardous smoke, for example), the page says so instead of showing a false count.

AQI categories use the EPA 2024 revised PM2.5 breakpoints: Good 0 to 9.0, Moderate 9.1 to 35.4, Unhealthy for Sensitive Groups 35.5 to 55.4, Unhealthy 55.5 to 125.4, Very Unhealthy 125.5 to 225.4, Hazardous 225.5 to 325.4 (AQI 301 to 500). Above 325.4 the page reports "500+" and says the value is above the top of the scale. Concentrations are truncated to 0.1 before lookup.

## Privacy and offline

- One static page and local ES modules. No fonts, CDNs, analytics, cookies, login or server calls.
- A strict Content-Security-Policy meta tag: `default-src 'none'`, scripts and styles only from the same origin, `connect-src 'none'`.
- All text reaches the page through `textContent` or SVG text nodes. No HTML strings are parsed.
- No student, staff, health or location data is collected or stored. localStorage holds only the language and the seven input values.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | The page and the hidden print sheet |
| `styles.css` | Screen, phone and one-page print styles |
| `js/epa-aqi.mjs` | EPA 2024 PM2.5 AQI, input guards, outdoor decision keys, slider scale |
| `js/box-model.mjs` | Mass-balance model, unit sizing, budget |
| `js/i18n.mjs` | English and Spanish strings with matching keys, number and money formats |
| `js/state.mjs` | Presets and URL hash encoding |
| `js/self-check.mjs` | The in-page self-test (footer button) |
| `js/app.mjs` | DOM wiring, SVG chart, print sheet |
| `tests/*.test.mjs` | Node unit tests |
| `tests/browser-audit.mjs` | Headless Chrome audit |

## Verification

```sh
npm test                 # node --test --test-concurrency=1
node tests/browser-audit.mjs
```

**Unit tests: 212 of 212 pass.** They cover both edges of every EPA 2024 category, a sweep of every 0.1 step from 0 to 500, truncation, beyond-index handling, NaN, Infinity, negative, empty and huge inputs, the mass balance against hand-derived values, the exponential decay, the sizing rule (the recommended count meets both targets and one fewer does not), budget math, a deterministic fuzz of the planner, English and Spanish key and placeholder parity, URL hash round trips and hostile hashes, the CSP and offline rules, labels and touch-target CSS, token contrast ratios, the print rules, the honesty labels, the social preview card and a byte scan for dashes and private paths.

**Browser audit: 242 of 242 checks pass** in a throwaway headless Chrome with an empty profile, which is deleted afterward. At 1440 by 900, 820 by 1180 and 390 by 844 it clicks the demo with real pointer events, changes all three controls by click and arrow key, switches to Spanish, reloads, and checks the results, overflow, 44 px touch targets, accessible names, rendered text contrast, console errors, CSP violations and that no request leaves the local origin. It repeats the demo under `prefers-reduced-motion: reduce`, runs the in-page self-test, renders the hazardous beyond-index case on desktop and phone (500+, the capped no-recommendation result and reference-estimate cost wording), and prints the action sheet to PDF in English and Spanish for the demo, the longest worst case, and the Orange and Red asthma-precaution cases, checking that each is exactly one US Letter page and that the last disclosure fits. It also loads language-only and missing-PM shared links, rejects non-decimal PM2.5 literals, verifies that rapid slider input rate limits hash writes while still saving the final state, and checks every SVG text bounding box in English and Spanish demo and worst-case gym charts.

Sample output: [English action sheet](docs/evidence/action-sheet-en.pdf), [Spanish action sheet](docs/evidence/action-sheet-es.pdf).

## License

MIT
