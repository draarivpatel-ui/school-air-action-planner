'use strict';

/* School Air Action Planner bilingual board and grant memo builder. Compiles the
   live modeled plan into a clean copyable plain-text memo and an OWASP-safe CSV
   procurement sheet, in English and Spanish. Every number is read directly from
   the exact plan produced by core.js and the stress-test and equity checks in
   stress-test.js. No claim goes beyond what those modules compute. UMD so the
   same code runs in a browser from file:// and in node --test without a build
   step. This module is purely additive: it never modifies core physics, the
   optimizer, or any pre-existing module. */
(function attachMemoBuilder(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./core.js'), require('./stress-test.js'));
  } else {
    root.SchoolAirMemoBuilder = factory(root.SchoolAirCore, root.SchoolAirStressTest);
  }
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildMemoBuilder(Core, StressTest) {
  /* Resolve a ready plan from either a planCampus result or a raw scenario. */
  function resolvePlan(rawPlan) {
    if (rawPlan && typeof rawPlan === 'object' && 'inputValid' in rawPlan) return rawPlan;
    return Core.planCampus(rawPlan);
  }

  /* Format a money value for memo text using the same Intl path as the app. */
  function memoMoney(lang, value) {
    return new Intl.NumberFormat(lang === 'es' ? 'es-US' : 'en-US', {
      style: 'currency', currency: 'USD', maximumFractionDigits: 0,
    }).format(value);
  }

  function memoNumber(lang, value, digits) {
    return new Intl.NumberFormat(lang === 'es' ? 'es-US' : 'en-US', {
      maximumFractionDigits: digits, minimumFractionDigits: digits,
    }).format(value);
  }

  function memoInteger(lang, value) {
    return new Intl.NumberFormat(lang === 'es' ? 'es-US' : 'en-US', {
      maximumFractionDigits: 0,
    }).format(value);
  }

  /* Build the memo as an array of plain-text lines. The caller supplies a
     translate function t(key, vars) bound to the target language and a
     formatAction(action) callback that renders a funded action in that language,
     so this module stays free of DOM and dictionary knowledge. The optional
     smokeDay argument is a smoke-day.js result; without it the memo text is
     unchanged. Returns null when the plan is invalid so the caller can hide
     the export. */
  function buildMemoLines(rawPlan, lang, t, formatAction, smokeDay) {
    const plan = resolvePlan(rawPlan);
    if (!plan.inputValid || !plan.summary) return null;
    const s = plan.summary;
    const scenario = plan.scenario;
    const isEs = lang === 'es';
    const money = (v) => memoMoney(lang, v);
    const num1 = (v) => memoNumber(lang, v, 1);
    const int = (v) => memoInteger(lang, v);
    const lines = [];

    lines.push(t('memo.title'));
    lines.push('');

    /* Scenario block. */
    lines.push(t('memo.scenarioHeading'));
    const inputPm = Core.sanitizePm25(scenario.outdoorPm25).value;
    const truncatedPm = plan.outdoor.concentration || 0;
    const category = t(`category.${plan.outdoor.key}`);
    const aqi = plan.outdoor.beyondIndex ? '500+' : String(plan.outdoor.aqi);
    lines.push(t('memo.outdoorLine', {
      pm: num1(truncatedPm),
      aqi,
      category,
    }));
    lines.push(t('memo.budgetLine', {
      budget: money(scenario.budget),
      costCase: t(`cost.${scenario.costCase}`),
    }));
    lines.push('');

    /* Modeled results block. */
    lines.push(t('memo.resultsHeading'));
    lines.push(t('memo.fundedLine', {
      rooms: int(s.fundedRooms),
      total: int(s.rows.length),
      spent: money(s.spent),
      remaining: money(s.remaining),
    }));
    if (s.fundedImpact) {
      lines.push(t('memo.impactLine', {
        before: num1(s.fundedImpact.weightedBaselinePm25),
        after: num1(s.fundedImpact.weightedFinalPm25),
        pct: num1(s.fundedImpact.reductionPct),
        hours: num1(s.fundedImpact.studentHours),
      }));
    }
    if (s.totalStudentHours) {
      lines.push(t('verdict.school', {
        before: num1(s.baselineExposure / s.totalStudentHours),
        after: num1(s.finalExposure / s.totalStudentHours),
      }));
    }
    lines.push(t('memo.coverageLine', {
      before: num1(s.baselineCoveragePct),
      after: num1(s.finalCoveragePct),
    }));
    lines.push('');

    /* Ranked purchase plan. */
    lines.push(t('memo.purchasesHeading'));
    const funded = s.rows.filter((row) => row.cost > 0).slice().sort((a, b) => a.rank - b.rank);
    if (!funded.length) {
      lines.push(t('memo.noPurchases'));
    } else {
      for (const row of funded) {
        const displayPm = Core.targetDisplayPm25(row.finalPm25, row.targetMet);
        const digits = Core.targetPm25Digits(displayPm);
        lines.push(t('memo.purchaseLine', {
          rank: int(row.rank),
          room: row.room.name,
          action: formatAction(row.action),
          cost: money(row.cost),
          final: memoNumber(lang, displayPm, digits),
        }));
      }
    }
    lines.push('');

    /* Smoke escalation stress test: EPA 2024 tier savings with the funded
       package held fixed, read directly from stress-test.js. */
    if (StressTest) {
      const stress = StressTest.computeSmokeEscalation(plan);
      if (stress.inputValid && stress.tiers.length) {
        lines.push(t('memo.stressHeading'));
        for (const tier of stress.tiers) {
          const tierCategory = t(`category.${tier.aqiKey}`);
          lines.push(t('memo.stressLine', {
            tier: num1(tier.outdoorPm25),
            category: tierCategory,
            baseline: num1(tier.baselineMeanPm25),
            funded: num1(tier.fundedMeanPm25),
            hoursGood: int(Math.round(tier.fundedHoursAtGood)),
          }));
        }
        lines.push('');
      }

      /* Equity check summary. */
      const equity = StressTest.computeEquityCheck(plan);
      if (equity.inputValid && equity.rooms.length) {
        lines.push(t('memo.equityHeading'));
        if (equity.unfundedCount === 0) {
          lines.push(t('equity.printAllFunded', { total: int(equity.rooms.length) }));
        } else {
          lines.push(t('equity.printLine', {
            unfunded: int(equity.unfundedCount),
            total: int(equity.rooms.length),
          }));
          for (const entry of equity.rooms) {
            if (entry.funded) continue;
            if (entry.reason === 'already_clean') {
              lines.push(t('equity.alreadyClean', { room: entry.room.name }));
            } else if (entry.marginal) {
              lines.push(t('equity.unfunded', {
                room: entry.room.name,
                action: formatAction(entry.marginal.action),
                cost: money(entry.marginal.cost),
                reduction: num1(entry.marginal.reductionPm25),
              }));
            } else {
              lines.push(t('equity.unfundedNone', { room: entry.room.name }));
            }
          }
        }
        lines.push('');
      }
    }

    /* Optional smoke day paragraph, read directly from smoke-day.js. */
    if (smokeDay && smokeDay.inputValid && smokeDay.group) {
      lines.push(t('memo.smokeHeading'));
      if (smokeDay.groupFunded) {
        lines.push(t('memo.smokePeak', {
          pm: num1(smokeDay.scenario.outdoorPm25),
          aqi: String(smokeDay.outdoor.aqi),
          category: t(`category.${smokeDay.outdoor.key}`),
          before: num1(smokeDay.group.peakBefore),
          after: num1(smokeDay.group.peakAfter),
        }));
      } else {
        lines.push(t('memo.noPurchases'));
      }
      lines.push(t('memo.smokeHours', {
        rooms: int(smokeDay.rooms.length),
        before: int(smokeDay.hoursBefore),
        after: int(smokeDay.hoursAfter),
        total: int(smokeDay.totalStudentHours),
      }));
      lines.push('');
    }

    /* Boundaries: explicit demonstration-planning disclosure, zero invented claims. */
    lines.push(t('memo.boundariesHeading'));
    lines.push(`- ${t('honesty.model')}`);
    lines.push(`- ${t('honesty.medical')}`);
    lines.push(`- ${t('honesty.demo')}`);
    lines.push(`- ${t('memo.disclosure')}`);

    return lines;
  }

  /* Join memo lines into a single plain-text block with Unix newlines. */
  function buildMemoText(rawPlan, lang, t, formatAction, smokeDay) {
    const lines = buildMemoLines(rawPlan, lang, t, formatAction, smokeDay);
    if (!lines) return '';
    return `${lines.join('\n')}\n`;
  }

  /* Build an OWASP-safe CSV procurement sheet from the live plan. Every cell
     passes through Core.csvEscapeCell, which neutralizes formula injection
     (=, +, -, @, tab, CR, LF) and quotes commas, quotes and line breaks.
     Headers stay stable machine-readable English exactly like the existing
     plan CSV so spreadsheet tooling does not change between exports. */
  function buildProcurementCsv(rawPlan) {
    const plan = resolvePlan(rawPlan);
    if (!plan.inputValid || !plan.summary) return '';
    const s = plan.summary;
    const scenario = plan.scenario;
    const lines = [];
    lines.push(Core.csvEscapeCell('procurement_sheet'));
    lines.push(Core.csvEscapeCell('section') + ',' + Core.csvEscapeCell('field') + ',' + Core.csvEscapeCell('value'));
    const row = (section, field, value) => {
      lines.push(Core.csvEscapeCell(section) + ',' + Core.csvEscapeCell(field) + ',' + Core.csvEscapeCell(value));
    };
    row('scenario', 'outdoor_pm25_input', Core.decimalString(Core.sanitizePm25(scenario.outdoorPm25).value));
    row('scenario', 'outdoor_aqi', plan.outdoor.beyondIndex ? '500+' : String(plan.outdoor.aqi));
    row('scenario', 'outdoor_category', plan.outdoor.key);
    row('scenario', 'budget', String(scenario.budget));
    row('scenario', 'cost_case', scenario.costCase);
    row('scenario', 'box_filter_kits_allowed', scenario.allowBoxKits ? 'yes' : 'no');
    row('summary', 'rooms_funded', String(s.fundedRooms));
    row('summary', 'rooms_total', String(s.rows.length));
    row('summary', 'planned_first_year_cost', String(s.spent));
    row('summary', 'unspent_remainder', String(s.remaining));
    row('summary', 'student_hours_at_target_before_pct', Core.round2(s.baselineCoveragePct));
    row('summary', 'student_hours_at_target_after_pct', Core.round2(s.finalCoveragePct));
    if (s.fundedImpact) {
      row('summary', 'weighted_mean_pm25_before', Core.round2(s.fundedImpact.weightedBaselinePm25));
      row('summary', 'weighted_mean_pm25_after', Core.round2(s.fundedImpact.weightedFinalPm25));
      row('summary', 'weighted_mean_reduction_pct', Core.round2(s.fundedImpact.reductionPct));
      row('summary', 'funded_student_hours_per_day', Core.round2(s.fundedImpact.studentHours));
    }
    /* Purchase line items, ranked. Room names are user data and pass through
       csvEscapeCell so a hostile name cannot inject a formula. */
    const funded = s.rows.filter((r) => r.cost > 0).slice().sort((a, b) => a.rank - b.rank);
    for (const r of funded) {
      row('purchase', `rank_${r.rank}_room`, r.room.name);
      row('purchase', `rank_${r.rank}_room_type`, r.room.type);
      row('purchase', `rank_${r.rank}_merv13_upgrade`, r.action.merv13 ? 'yes' : 'no');
      row('purchase', `rank_${r.rank}_commercial_hepa_units`, String(r.action.hepaUnits));
      row('purchase', `rank_${r.rank}_box_filter_units`, String(r.action.boxUnits));
      row('purchase', `rank_${r.rank}_first_year_cost`, String(r.cost));
      row('purchase', `rank_${r.rank}_modeled_final_pm25`, Core.round2(Core.targetDisplayPm25(r.finalPm25, r.targetMet)));
      row('purchase', `rank_${r.rank}_target_met`, r.targetMet ? 'yes' : 'no');
    }
    /* Stress-test tier savings with the funded package held fixed. */
    if (StressTest) {
      const stress = StressTest.computeSmokeEscalation(plan);
      if (stress.inputValid) {
        for (const tier of stress.tiers) {
          row('stress_tier', `${tier.key}_outdoor_pm25`, Core.decimalString(tier.outdoorPm25));
          row('stress_tier', `${tier.key}_baseline_weighted_mean_pm25`, Core.round2(tier.baselineMeanPm25));
          row('stress_tier', `${tier.key}_funded_weighted_mean_pm25`, Core.round2(tier.fundedMeanPm25));
          row('stress_tier', `${tier.key}_funded_hours_at_or_below_9`, String(Math.round(tier.fundedHoursAtGood)));
        }
      }
      const equity = StressTest.computeEquityCheck(plan);
      if (equity.inputValid) {
        row('equity', 'sensitive_rooms_total', String(equity.rooms.length));
        row('equity', 'sensitive_rooms_unfunded', String(equity.unfundedCount));
      }
    }
    row('disclosure', 'model_caveat', 'Modeled planning estimates from demonstration inputs only, not quotes, measurements or medical advice.');
    return `${lines.join('\r\n')}\r\n`;
  }

  return {
    buildMemoLines,
    buildMemoText,
    buildProcurementCsv,
  };
}));
