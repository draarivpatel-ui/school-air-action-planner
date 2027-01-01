# School Implementation Guide

## Who this is for

School nurses, facilities leads, PTA members, principals, and district staff who need to allocate a limited clean-air budget across campus rooms before or during a smoke event.

## What you need before starting

1. **One outdoor PM2.5 reading.** Check any weather app, AirNow.gov, or a local air-quality sensor. Enter the current value in µg/m³.
2. **A room inventory.** For each room you want to consider: room type (classroom, portable, nurse office, library, cafeteria, gym, music, office), floor area in square feet, ceiling height, number of students, occupied hours per day, and existing filtration (none, MERV 8 or unknown, MERV 13 already).
3. **A budget figure.** The total first-year grant or allocation available for clean-air improvements, in whole dollars.

## Step-by-step

### Step 1: Open the planner

Go to the live demo URL or open `index.html` directly in any modern browser. No account, no install, no internet required after first load.

### Step 2: Enter your scenario

- Set the outdoor PM2.5 value using the number field or slider.
- Set your grant budget.
- Choose a cost case: Low, Middle, or High estimate. When unsure, use Middle.
- Edit the room inventory to match your campus. Add or remove rooms as needed (up to 12).

### Step 3: Read the verdict

Compare the funded-room average with the average across all entered rooms. Both weight PM2.5 by student-hours. Check whether the purchase list changes when MERV 13 capture falls from 85% to 50%. The printout and CSV use the main 85% plan.

### Step 4: Review the ranked purchase plan

The plan table shows exactly what to buy for each funded room, in priority order, with per-room cost, modeled final PM2.5, and return on investment per `$1,000`.

### Step 5: Check equity and stress

- The equity check lists every nurse office and portable classroom, flags any that are unfunded, and computes the exact cost to fund the cheapest effective intervention for each.
- The stress test shows how the funded plan holds up as outdoor smoke escalates through four EPA 2024 tiers.
- Review any displaced purchases in the funding explorer before requesting more money. A larger grant may shift equipment between rooms.

### Step 6: Export and share

- **Print proposal:** One click produces a one-page US Letter or A4 PDF for a school board or PTA meeting, in English or Spanish.
- **Grant memo:** One click copies a plain-text memo with the full analysis for a grant application.
- **Procurement CSV:** One click downloads a spreadsheet-ready purchase list with formula-injection protection.
- **Share link:** The URL hash encodes the full scenario. Use generic room names. Anyone who receives the link can read them.

## Interpreting results honestly

- All values are **modeled planning estimates**, not measurements. They are useful for comparing options, not for guaranteeing outcomes.
- The tool is a **screening aid**, not medical advice. It does not measure health outcomes.
- Verify HVAC compatibility, electrical load, noise, and placement with qualified staff and district policy before purchasing.
- The optimizer maximizes unweighted student-hours of exposure reduction. It does not rank medical sensitivity. Nurse-office and high-risk occupancy decisions still need local review.

## Next steps after getting a plan

1. Bring the printed proposal to your PTA, principal, or school board.
2. Use the grant memo to apply for clean-air funding.
3. Give the procurement CSV to your purchasing department.
4. Re-run the planner when conditions change (new smoke event, new budget, new room data).

## Cost reference (middle case, first year)

| Item | Planning cost |
| --- | --- |
| MERV 13 upgrade (per room) | `$200` + `$0.08` per sq ft |
| Commercial HEPA unit (450 cfm) | `$440` each, up to 4 per room |
| Box-fan filter kit (260 cfm) | `$160` each, up to 2 per room, if enabled |

Recurring annual filter costs: MERV 13 at `$100` + `$0.04` per sq ft, HEPA at `$90` per unit, box-fan kit at `$70` per kit. All costs are editable planning assumptions in `js/core.js`, not vendor quotes.
