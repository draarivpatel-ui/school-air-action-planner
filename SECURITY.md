# Security policy

## Reporting a vulnerability

Use the private GitHub Security Advisory form at [Report a vulnerability](https://github.com/draarivpatel-ui/school-air-action-planner/security/advisories/new). Do not open a public issue, pull request or discussion with exploit details.

Never include a live secret, token, cookie, private key, victim hostname or proprietary payload in a report. Use synthetic values and redacted transcripts.

## Supported versions

| Version | Status |
| --- | --- |
| latest `main` | Supported |

Security fixes are applied to the latest state of the default branch.

## Scope

This policy covers the static School Air Action Planner browser application, including PM2.5 category conversion, the multi-room indoor screening model and budget optimizer, URL hash state, local storage, English and Spanish rendering, SVG chart generation, CSV export, print-sheet generation, content-security-policy boundaries and test tooling.

In scope:

- A cross-site scripting or HTML injection path through input values, shared links, translated strings, chart output or print output.
- A shared-link decoder or serialization flaw that bypasses validation, corrupts another scenario or executes attacker-controlled code.
- A content-security-policy or offline-boundary flaw that sends scenario data off the device or loads attacker-controlled executable content.
- A print-sheet, CSV or export escaping flaw that makes generated output execute active content or spreadsheet formulas when opened.
- A local storage or state-restoration flaw that crosses origin boundaries or corrupts another user's saved state.

Out of scope:

- Browser vulnerabilities, operating system compromise or physical access to the machine.
- Damage caused by modified copies of the static application that do not come from this repository.
- The documented engineering assumptions and screening limits of the air model, unless a report shows a specific validation or output integrity failure.
- Medical, public-health or school-district policy decisions.

## Coordinated disclosure

- Acknowledgment: within 3 business days.
- Initial triage: within 14 calendar days.
- Fix or mitigation target: within 90 calendar days for confirmed reports.
- Coordinated public disclosure: up to 90 days by default, adjusted by mutual agreement when exploitation or user risk requires a different date.
