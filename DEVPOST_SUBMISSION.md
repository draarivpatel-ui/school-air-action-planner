# School Air Action Planner Devpost submission

## Elevator pitch

School Air Action Planner turns one outdoor PM2.5 reading into a clear school outdoor-activity decision, a modeled classroom air-cleaning plan, and a first-year budget. It is a static, offline, bilingual planning aid that shows its assumptions instead of pretending to be a live sensor network.

## Links

- Live demo: [https://aariv.xyz/school-air-action-planner/](https://aariv.xyz/school-air-action-planner/)
- Repository: [https://github.com/draarivpatel-ui/school-air-action-planner](https://github.com/draarivpatel-ui/school-air-action-planner)

## 60-second judge demo script

1. **0 to 10 seconds, start state:** Open the live demo. The page starts on **Normal clear day** with three input cards: **Outdoor PM2.5**, **Classroom**, and **Air cleaners**. Point out the three result cards and the **Read before acting** honesty panel.
2. **10 to 25 seconds, wildfire scenario:** Click **Run wildfire classroom demo**. The fixed sample enters outdoor PM2.5 148.6 µg/m³, a portable classroom with 30 students, and two Corsi-Rosenthal boxes. The **Outdoor activity decision** card shows AQI 224, **Very Unhealthy**, and the headline **Move activities indoors or reschedule them**.
3. **25 to 35 seconds, indoor model and budget:** In **Modeled indoor air**, the demo projection drops from 69.9 to 13.0 µg/m³ with the two existing boxes, while the two-hour chart shows the decay curve. In **Sizing and budget**, the sizing result begins with the four-unit Corsi-Rosenthal recommendation and the upfront range is $280 to $520.
4. **35 to 45 seconds, edit the plan:** Press the plus stepper labeled **Add one unit**. The unit count becomes 3, modeled indoor PM2.5 drops below 13.0 µg/m³, and the scenario switches to **Custom** because the inputs no longer match the preset.
5. **45 to 52 seconds, bilingual use:** Click **Español**. Labels, guidance, results, number formats, and the print sheet language switch to Spanish; click the language button again to return to English.
6. **52 to 60 seconds, proof and handoff:** Point to **Print action sheet**, which renders a one-page US Letter action sheet. Finish in the footer with **Run self-test**; the output reports that every check passed.

## Inspiration

Smoke days force school staff to make fast decisions with incomplete information. Existing AQI numbers do not answer the practical follow-up questions: should students go outside, what might portable cleaners do in this room, how many units are plausibly needed, and what budget range should a coordinator bring to a principal or district team?

## What it does

The planner accepts one outdoor PM2.5 value, room type and dimensions, student count, cleaner type, and cleaner count. It maps the outdoor value to the EPA 2024 PM2.5 AQI breakpoints and presents activity guidance for all students, students with asthma or other sensitivities, and athletics or PE. A well-mixed box model projects indoor PM2.5 with cleaners off and on, clean air changes per hour, a two-hour decay chart, and time to most of the drop. A sizing routine recommends the smallest cleaner count that meets the stated planning targets, then estimates upfront, annual filter, first-year, and per-student cost ranges.

The interface works in English and Spanish, recalculates immediately, stores the scenario in the URL hash and localStorage, and prints a one-page School Air Action Sheet. It is static and offline: no login, analytics, fonts, CDN, API, sensor feed, or server call.

## How we built it

The implementation is plain HTML, CSS, and JavaScript ES modules. `js/epa-aqi.mjs` handles the 2024 AQI breakpoints and input validation, `js/box-model.mjs` contains the mass-balance and budget model, `js/i18n.mjs` carries English and Spanish strings, `js/state.mjs` manages presets and shareable hashes, and `js/app.mjs` wires the DOM, SVG chart, and print sheet. The strict content security policy uses `default-src 'none'` and `connect-src 'none'`. All dynamic text is written with `textContent` or SVG text nodes rather than parsed HTML.

## Challenges

The largest challenge was honest scope. PM2.5 AQI is based on averaging time and official NowCast practice, while this tool accepts one screening value. The interface therefore repeats that it is a modeled projection, not a live sensor feed, and screening aid only, not medical advice. Other challenges were making the AQI slider usable across uneven breakpoint ranges, keeping invalid input from masquerading as a safe result, sizing print output to exactly one US Letter page, and preserving full English and Spanish parity.

## Accomplishments

- The complete planner is one static page with no package dependencies or build step.
- Documented verification covers 210 unit tests and a 242-check headless browser audit.
- The browser audit exercises real pointer and keyboard input at desktop, small desktop, and phone sizes.
- English and Spanish share exactly the same translation keys and placeholders.
- The print flow produces a one-page action sheet with inputs, outdoor decision, indoor plan, budget, assumptions, and disclosures.
- Hostile hash and numeric-input handling withholds results rather than inventing a false safe category.

## What we learned

A useful school-air tool has to communicate uncertainty in the interface, not bury it in documentation. We learned that category boundaries, input truncation, and invalid values matter as much as the central model because small numeric mistakes can change the decision shown to a school. We also learned that offline operation and bilingual print output are product features, not afterthoughts, for staff working in real school environments.

## What's next

Next steps are pilot feedback from school nurses and facilities staff, district-specific policy templates, optional import of officially exported AQI data without changing the offline default, more building-model sensitivity controls, and accessibility review with additional assistive technologies.

## AI assistance disclosure

AI-assisted coding and documentation support was used as an implementation aid. The author remains responsible for the design, validation, and submission text. The finished planner is static and does not call an external AI service at runtime.

## Local verification

Canonical unit test command:

```sh
npm test
```

Browser audit command:

```sh
node tests/browser-audit.mjs
```

No `npm install` step is required because the project has no package dependencies. Node.js 20 or newer is the documented runtime requirement.
