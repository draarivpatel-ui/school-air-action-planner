'use strict';

/* School Air Action Planner core model. UMD so the same deterministic code runs in
   a browser from file:// and in node --test without a build step. */
(function attachCore(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SchoolAirCore = factory();
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildCore() {
  const PM25_TARGET = 9.0;
  const PENETRATION_FACTOR = 0.8;
  const DEPOSITION_ACH = 0.2;
  const MAX_ROOMS = 12;
  const MAX_BUDGET = 100000;
  const MAX_OUTDOOR_PM25 = 500;
  const VALUE_SCALE = 1000000;

  const AQI_BREAKPOINTS = Object.freeze([
    Object.freeze({ key: 'good', lowPm: 0.0, highPm: 9.0, lowAqi: 0, highAqi: 50 }),
    Object.freeze({ key: 'moderate', lowPm: 9.1, highPm: 35.4, lowAqi: 51, highAqi: 100 }),
    Object.freeze({ key: 'usg', lowPm: 35.5, highPm: 55.4, lowAqi: 101, highAqi: 150 }),
    Object.freeze({ key: 'unhealthy', lowPm: 55.5, highPm: 125.4, lowAqi: 151, highAqi: 200 }),
    Object.freeze({ key: 'very_unhealthy', lowPm: 125.5, highPm: 225.4, lowAqi: 201, highAqi: 300 }),
    Object.freeze({ key: 'hazardous', lowPm: 225.5, highPm: 325.4, lowAqi: 301, highAqi: 500 }),
  ]);

  const ROOM_TYPES = Object.freeze({
    classroom: Object.freeze({ outdoorAch: 0.6, systemAch: 1.1, areaSqFt: 900, ceilingFt: 10, students: 24, occupiedHours: 6.5 }),
    portable: Object.freeze({ outdoorAch: 1.0, systemAch: 0.9, areaSqFt: 768, ceilingFt: 8, students: 28, occupiedHours: 6.5 }),
    nurse: Object.freeze({ outdoorAch: 0.7, systemAch: 1.2, areaSqFt: 260, ceilingFt: 9, students: 6, occupiedHours: 8 }),
    library: Object.freeze({ outdoorAch: 0.5, systemAch: 0.8, areaSqFt: 1800, ceilingFt: 12, students: 55, occupiedHours: 5 }),
    cafeteria: Object.freeze({ outdoorAch: 0.7, systemAch: 0.65, areaSqFt: 2800, ceilingFt: 14, students: 170, occupiedHours: 2 }),
    gym: Object.freeze({ outdoorAch: 0.5, systemAch: 0.45, areaSqFt: 6000, ceilingFt: 22, students: 120, occupiedHours: 2.5 }),
    music: Object.freeze({ outdoorAch: 0.6, systemAch: 0.9, areaSqFt: 1100, ceilingFt: 12, students: 45, occupiedHours: 4 }),
    office: Object.freeze({ outdoorAch: 0.6, systemAch: 0.9, areaSqFt: 500, ceilingFt: 9, students: 8, occupiedHours: 8 }),
  });

  const ROOM_LIMITS = Object.freeze({
    areaSqFt: Object.freeze({ min: 100, max: 20000 }),
    ceilingFt: Object.freeze({ min: 7, max: 40 }),
    students: Object.freeze({ min: 0, max: 500 }),
    occupiedHours: Object.freeze({ min: 0, max: 12 }),
  });

  /* Single-pass PM2.5 / wildfire-smoke filtration planning factors. Every factor is a
     fraction in (0, 1]. These are illustrative screening assumptions, not ASHRAE 52.2
     ratings: ASHRAE 52.2 specifies no E1 (0.3-1 um) or E2 (1-3 um) minimum for MERV 8
     (its only requirement is E3, 3-10 um, at 70 percent or higher), so the 0.20 MERV 8
     factor is a coarse-filter planning assumption rather than a standards-derived
     value. ASHRAE 52.2-2017 requires MERV 13 to capture at least 50 percent of E1
     (0.3-1 um, the wildfire-smoke fine fraction) particles on average (below 75
     percent, or it would rate MERV 14), at least 85 percent of E2 (1-3 um)
     and at least 90 percent of E3 (3-10 um). The 0.85 MERV 13 factor matches
     that filter's E2 floor, so 0.85 is an upper-bound planning value for the
     1-3 um range rather than a fine-particle guarantee. The upgrade factor
     replaces the existing MERV 8 factor when a room is upgraded, so it is also
     0.85 and never exceeds 1. */
  const FILTRATION = Object.freeze({
    none: Object.freeze({ factor: 0 }),
    merv8: Object.freeze({ factor: 0.20, upgradeFactor: 0.85 }),
    merv13: Object.freeze({ factor: 0.85 }),
  });

  const PORTABLE_TYPES = Object.freeze({
    hepa: Object.freeze({ cadrCfm: 450, maxUnits: 4, firstYear: Object.freeze({ low: 320, mid: 440, high: 690 }), annual: Object.freeze({ low: 60, mid: 90, high: 140 }) }),
    box: Object.freeze({ cadrCfm: 260, maxUnits: 2, firstYear: Object.freeze({ low: 120, mid: 160, high: 230 }), annual: Object.freeze({ low: 50, mid: 70, high: 100 }) }),
  });

  const COST_CASES = Object.freeze(['low', 'mid', 'high']);

  function finiteNumber(raw, fallback) {
    if (raw === null || raw === undefined || typeof raw === 'boolean') return fallback;
    if (typeof raw === 'string' && raw.trim() === '') return fallback;
    if (typeof raw !== 'number' && typeof raw !== 'string') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  function clampNumber(raw, min, max, fallback) {
    const n = finiteNumber(raw, fallback);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function clampInteger(raw, min, max, fallback) {
    return Math.round(clampNumber(raw, min, max, fallback));
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function decimalString(n) {
    if (!Number.isFinite(n)) return '';
    if (n !== 0 && Math.abs(n) < 0.000001) return n.toFixed(7).replace(/0+$/, '').replace(/\.$/, '');
    let s = String(n);
    if (/e/i.test(s)) s = n.toFixed(7).replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }

  function sanitizePm25(raw) {
    if (raw === null || raw === undefined) return { valid: false, value: null, reason: 'missing' };
    if (typeof raw === 'boolean' || typeof raw === 'object') return { valid: false, value: null, reason: 'type' };
    let text;
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw)) return { valid: false, value: null, reason: 'finite' };
      text = decimalString(raw);
    } else {
      text = String(raw).trim();
    }
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return { valid: false, value: null, reason: 'format' };
    const value = Number(text);
    if (!Number.isFinite(value)) return { valid: false, value: null, reason: 'finite' };
    if (value < 0 || value > MAX_OUTDOOR_PM25) return { valid: false, value: null, reason: 'range' };
    return { valid: true, value, reason: null };
  }

  function truncateTenth(value) {
    return Math.floor(value * 10 + 1e-9) / 10;
  }

  function pm25ToAqi(raw) {
    const input = sanitizePm25(raw);
    if (!input.valid) {
      return { inputValid: false, aqi: null, key: 'invalid', category: 'invalid', concentration: null, beyondIndex: false };
    }
    const concentration = truncateTenth(input.value);
    for (const bp of AQI_BREAKPOINTS) {
      if (concentration >= bp.lowPm && concentration <= bp.highPm) {
        const spanPm = bp.highPm - bp.lowPm;
        const spanAqi = bp.highAqi - bp.lowAqi;
        const aqi = spanPm === 0 ? bp.highAqi : Math.round(((concentration - bp.lowPm) / spanPm) * spanAqi + bp.lowAqi);
        return { inputValid: true, aqi, key: bp.key, category: bp.key, concentration, beyondIndex: false };
      }
    }
    return { inputValid: true, aqi: 500, key: 'beyond', category: 'beyond', concentration, beyondIndex: concentration > AQI_BREAKPOINTS[AQI_BREAKPOINTS.length - 1].highPm };
  }

  function defaultRooms() {
    return [
      { name: 'Grade 3 classroom', type: 'classroom', areaSqFt: 900, ceilingFt: 10, students: 24, occupiedHours: 6.5, filtration: 'merv8' },
      { name: 'Grade 4 classroom', type: 'classroom', areaSqFt: 920, ceilingFt: 10, students: 25, occupiedHours: 6.5, filtration: 'merv8' },
      { name: 'Portable classroom A', type: 'portable', areaSqFt: 768, ceilingFt: 8, students: 28, occupiedHours: 6.5, filtration: 'merv8' },
      { name: 'Portable classroom B', type: 'portable', areaSqFt: 768, ceilingFt: 8, students: 29, occupiedHours: 6.5, filtration: 'merv8' },
      { name: 'Nurse office', type: 'nurse', areaSqFt: 260, ceilingFt: 9, students: 6, occupiedHours: 8, filtration: 'merv8' },
      { name: 'Library', type: 'library', areaSqFt: 1800, ceilingFt: 12, students: 55, occupiedHours: 5, filtration: 'merv8' },
      { name: 'Cafeteria', type: 'cafeteria', areaSqFt: 2800, ceilingFt: 14, students: 170, occupiedHours: 2, filtration: 'merv8' },
      { name: 'Gym', type: 'gym', areaSqFt: 6000, ceilingFt: 22, students: 120, occupiedHours: 2.5, filtration: 'merv8' },
    ].map((room) => ({ ...room }));
  }

  function defaultScenario() {
    return {
      outdoorPm25: 148.6,
      budget: 1500,
      costCase: 'mid',
      allowBoxKits: false,
      rooms: defaultRooms(),
    };
  }

  function cleanText(value, fallback, maxLength) {
    const text = value === null || value === undefined ? '' : String(value);
    const trimmed = text.replace(/[\u0000-\u001f\u007f\u0085\u00ad\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '').trim();
    return (trimmed || fallback).slice(0, maxLength);
  }

  /* The core stays language-neutral: callers that render UI (the app) inject a
     localized default room name through nameFallback, and the neutral English label
     remains the default for headless callers. */
  function sanitizeRoom(raw, index, nameFallback) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const type = typeof src.type === 'string' && Object.hasOwn(ROOM_TYPES, src.type) ? src.type : 'classroom';
    const preset = ROOM_TYPES[type];
    const filtration = typeof src.filtration === 'string' && Object.hasOwn(FILTRATION, src.filtration) ? src.filtration : 'merv8';
    return {
      ...(src.customName === true && typeof src.name === 'string' && src.name.trim() ? { customName: true } : {}),
      name: cleanText(typeof src.name === 'string' ? src.name : '', nameFallback || `Room ${index + 1}`, 70),
      type,
      areaSqFt: clampInteger(src.areaSqFt, ROOM_LIMITS.areaSqFt.min, ROOM_LIMITS.areaSqFt.max, preset.areaSqFt),
      ceilingFt: round1(clampNumber(src.ceilingFt, ROOM_LIMITS.ceilingFt.min, ROOM_LIMITS.ceilingFt.max, preset.ceilingFt)),
      students: clampInteger(src.students, ROOM_LIMITS.students.min, ROOM_LIMITS.students.max, preset.students),
      occupiedHours: round1(clampNumber(src.occupiedHours, ROOM_LIMITS.occupiedHours.min, ROOM_LIMITS.occupiedHours.max, preset.occupiedHours)),
      filtration,
    };
  }

  /* Validates a raw budget value exactly as the UI input does: a whole-dollar integer
     from 0 to MAX_BUDGET. An absent value (null/undefined) is considered valid because
     the sanitizer falls back to the default. Used to detect share links or stored
     payloads whose budget was garbage before sanitizeScenario silently clamps it. */
  function rawBudgetValid(raw) {
    if (raw === null || raw === undefined) return true;
    if (typeof raw === 'boolean' || typeof raw === 'object') return false;
    const text = String(raw).trim();
    if (!/^\d+$/.test(text)) return false;
    const value = Number(text);
    return Number.isInteger(value) && value >= 0 && value <= MAX_BUDGET;
  }

  function sanitizeScenario(raw, roomNameFallback) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const fallback = defaultScenario();
    const nameAt = typeof roomNameFallback === 'function' ? roomNameFallback : null;
    let rooms = Array.isArray(src.rooms) ? src.rooms.slice(0, MAX_ROOMS).map((room, i) => sanitizeRoom(room, i, nameAt ? nameAt(i) : undefined)) : fallback.rooms;
    if (rooms.length === 0) rooms = fallback.rooms;
    const costCase = COST_CASES.includes(src.costCase) ? src.costCase : 'mid';
    return {
      outdoorPm25: src.outdoorPm25 === undefined ? fallback.outdoorPm25
        : (typeof src.outdoorPm25 === 'object' ? null : src.outdoorPm25),
      budget: clampInteger(src.budget, 0, MAX_BUDGET, fallback.budget),
      costCase,
      allowBoxKits: src.allowBoxKits === true,
      rooms,
    };
  }

  function volumeFt3(room) {
    return room.areaSqFt * room.ceilingFt;
  }

  /* Filtered recirculation clean-air changes: the room-type system air-change rate
     multiplied by the single-pass filter factor. This models only the recirculated
     portion of system airflow that passes through the filter once; it does not model
     outdoor-air intake dilution, which is handled separately as a particle source via
     the room-type outdoorAch in steadyStateIndoor. A room marked filtration 'none'
     returns 0 because it has no filtered recirculation credit, which is consistent
     with its label: the system neither removes particles nor adds outdoor air through
     this term. */
  function mechanicalAch(room, upgraded) {
    if (room.filtration === 'none') return 0;
    const spec = FILTRATION[room.filtration];
    const factor = upgraded && room.filtration === 'merv8' ? spec.upgradeFactor : spec.factor;
    return ROOM_TYPES[room.type].systemAch * factor;
  }

  function portableAch(room, intervention) {
    const volume = volumeFt3(room);
    if (!(volume > 0)) return 0;
    const hepa = (intervention.hepaUnits || 0) * PORTABLE_TYPES.hepa.cadrCfm;
    const box = (intervention.boxUnits || 0) * PORTABLE_TYPES.box.cadrCfm;
    return ((hepa + box) * 60) / volume;
  }

  function steadyStateIndoor(outdoorPm25, outdoorAch, cleanAch) {
    const removal = outdoorAch + DEPOSITION_ACH + Math.max(0, cleanAch);
    if (!(removal > 0)) return outdoorPm25;
    return (PENETRATION_FACTOR * outdoorAch * outdoorPm25) / removal;
  }

  function evaluateRoom(room, outdoorPm25, intervention) {
    const action = intervention || { merv13: false, hepaUnits: 0, boxUnits: 0 };
    const hvac = mechanicalAch(room, action.merv13 === true);
    const portable = portableAch(room, action);
    const cleanAch = hvac + portable;
    const indoorPm25 = steadyStateIndoor(outdoorPm25, ROOM_TYPES[room.type].outdoorAch, cleanAch);
    return {
      volumeFt3: volumeFt3(room),
      hvacAch: hvac,
      portableAch: portable,
      cleanAch,
      totalRemovalAch: ROOM_TYPES[room.type].outdoorAch + DEPOSITION_ACH + cleanAch,
      indoorPm25,
      targetMet: indoorPm25 <= PM25_TARGET + 1e-9,
    };
  }

  function mervCosts(room) {
    const area = room.areaSqFt;
    return {
      firstYear: {
        low: Math.round(140 + area * 0.05),
        mid: Math.round(200 + area * 0.08),
        high: Math.round(320 + area * 0.13),
      },
      annual: {
        low: Math.round(70 + area * 0.025),
        mid: Math.round(100 + area * 0.04),
        high: Math.round(160 + area * 0.07),
      },
    };
  }

  function emptyIntervention() {
    return { merv13: false, hepaUnits: 0, boxUnits: 0 };
  }

  /* Five-year lifecycle cost for one portable unit: the first-year purchase plus four
     more years of replacement filters (years two through five). The per-cfm figure
     divides that five-year total by the unit's clean-air delivery rate so HEPA and
     box-fan kits compare on the same footing. */
  function lifecycleCost5Year(type, costCase) {
    const spec = PORTABLE_TYPES[type];
    if (!spec) return null;
    const firstYear = spec.firstYear[costCase];
    const annual = spec.annual[costCase];
    const fiveYear = firstYear + annual * 4;
    return {
      cadrCfm: spec.cadrCfm,
      firstYear,
      annual,
      fiveYear,
      perCfm: fiveYear / spec.cadrCfm,
    };
  }

  function interventionKey(action) {
    return `${action.merv13 ? 'm' : '-'}h${action.hepaUnits || 0}b${action.boxUnits || 0}`;
  }

  function costForAction(room, action) {
    const firstYear = { low: 0, mid: 0, high: 0 };
    const annual = { low: 0, mid: 0, high: 0 };
    if (action.merv13) {
      const mc = mervCosts(room);
      for (const c of COST_CASES) {
        firstYear[c] += mc.firstYear[c];
        annual[c] += mc.annual[c];
      }
    }
    for (const type of ['hepa', 'box']) {
      const units = type === 'hepa' ? action.hepaUnits : action.boxUnits;
      if (units > 0) {
        for (const c of COST_CASES) {
          firstYear[c] += PORTABLE_TYPES[type].firstYear[c] * units;
          annual[c] += PORTABLE_TYPES[type].annual[c] * units;
        }
      }
    }
    return { firstYear, annual };
  }

  function exposureValues(room, baseline, final) {
    const studentHours = room.students * room.occupiedHours;
    const baselineExcess = Math.max(0, baseline.indoorPm25 - PM25_TARGET);
    const finalExcess = Math.max(0, final.indoorPm25 - PM25_TARGET);
    return {
      studentHours,
      baselineExposure: studentHours * baseline.indoorPm25,
      finalExposure: studentHours * final.indoorPm25,
      rawReduction: studentHours * Math.max(0, baseline.indoorPm25 - final.indoorPm25),
      thresholdReduction: studentHours * Math.max(0, baselineExcess - finalExcess),
    };
  }

  function makeOption(room, outdoorPm25, baseline, action) {
    const final = evaluateRoom(room, outdoorPm25, action);
    const exposure = exposureValues(room, baseline, final);
    const costs = costForAction(room, action);
    return {
      key: interventionKey(action),
      action: { ...action },
      final,
      exposure,
      costs,
      valueScaled: Math.round(exposure.thresholdReduction * VALUE_SCALE),
      rawReductionScaled: Math.round(exposure.rawReduction * VALUE_SCALE),
    };
  }

  function enumerateRoomOptions(room, scenario) {
    const outdoor = scenario.outdoorPm25;
    const baseline = evaluateRoom(room, outdoor, emptyIntervention());
    const options = [makeOption(room, outdoor, baseline, emptyIntervention())];
    const canMerv = room.filtration === 'merv8';
    const add = (merv13, hepaUnits, boxUnits) => {
      if (!merv13 && hepaUnits === 0 && boxUnits === 0) return;
      options.push(makeOption(room, outdoor, baseline, { merv13, hepaUnits, boxUnits }));
    };
    if (canMerv) add(true, 0, 0);
    for (let n = 1; n <= PORTABLE_TYPES.hepa.maxUnits; n += 1) {
      add(false, n, 0);
      if (canMerv) add(true, n, 0);
    }
    if (scenario.allowBoxKits) {
      for (let n = 1; n <= PORTABLE_TYPES.box.maxUnits; n += 1) {
        add(false, 0, n);
        if (canMerv) add(true, 0, n);
      }
    }
    return { room, baseline, options };
  }

  function exactOptimize(roomEvals, budget, costCase) {
    let maximumUsefulSpend = 0;
    for (const roomEval of roomEvals) {
      maximumUsefulSpend += Math.max(...roomEval.options.map((opt) => opt.costs.firstYear[costCase]));
    }
    const capacity = Math.max(0, Math.min(Math.round(budget), maximumUsefulSpend));
    if (capacity === 0) {
      return { selections: roomEvals.map((r) => r.options[0]), bestBudget: 0, bestValueScaled: 0 };
    }
    let dp = new Float64Array(capacity + 1);
    let spend = new Uint32Array(capacity + 1);
    const choiceIndex = [];
    const choiceCost = [];

    for (let i = 0; i < roomEvals.length; i += 1) {
      const options = roomEvals[i].options;
      const costs = new Uint32Array(options.length);
      const values = new Float64Array(options.length);
      for (let oi = 0; oi < options.length; oi += 1) {
        costs[oi] = options[oi].costs.firstYear[costCase];
        values[oi] = options[oi].valueScaled;
      }
      const nextDp = Float64Array.from(dp);
      const nextSpend = Uint32Array.from(spend);
      const chosen = new Uint16Array(capacity + 1);
      const chosenCost = new Uint32Array(capacity + 1);
      for (let oi = 1; oi < options.length; oi += 1) {
        const cost = costs[oi];
        const optionValue = values[oi];
        for (let b = cost; b <= capacity; b += 1) {
          const previous = b - cost;
          const value = dp[previous] + optionValue;
          const totalSpend = spend[previous] + cost;
          if (value > nextDp[b] || (value === nextDp[b] && totalSpend < nextSpend[b])) {
            nextDp[b] = value;
            nextSpend[b] = totalSpend;
            chosen[b] = oi;
            chosenCost[b] = cost;
          }
        }
      }
      dp = nextDp;
      spend = nextSpend;
      choiceIndex.push(chosen);
      choiceCost.push(chosenCost);
    }

    let bestBudget = 0;
    let bestValue = -1;
    let bestSpend = Infinity;
    for (let b = 0; b <= capacity; b += 1) {
      if (dp[b] > bestValue || (dp[b] === bestValue && spend[b] < bestSpend) || (dp[b] === bestValue && spend[b] === bestSpend && b < bestBudget)) {
        bestBudget = b;
        bestValue = dp[b];
        bestSpend = spend[b];
      }
    }

    const selections = new Array(roomEvals.length);
    let remaining = bestBudget;
    for (let i = roomEvals.length - 1; i >= 0; i -= 1) {
      const idx = choiceIndex[i][remaining];
      selections[i] = roomEvals[i].options[idx];
      remaining -= choiceCost[i][remaining];
    }
    return { selections, bestBudget, bestValueScaled: Math.round(bestValue) };
  }

  function targetPm25Digits(value) {
    return Number.isFinite(value) && Math.abs(value - PM25_TARGET) <= 0.05 + 1e-9 ? 2 : 1;
  }

  // A miss inside the two-digit window is always shown rounded up, so no value
  // above the target can display as 9.00 next to an "above target" label.
  function targetDisplayPm25(value, targetMet) {
    if (!targetMet && targetPm25Digits(value) === 2 && value > PM25_TARGET) {
      return Math.ceil(value * 100) / 100;
    }
    return value;
  }

  function roiPer1000(valueScaled, cost) {
    if (!(cost > 0)) return 0;
    return (valueScaled / VALUE_SCALE / cost) * 1000;
  }

  function minCostToTarget(roomEval, costCase) {
    let best = null;
    for (const opt of roomEval.options) {
      if (!opt.final.targetMet) continue;
      const cost = opt.costs.firstYear[costCase];
      if (!best || cost < best.cost || (cost === best.cost && opt.key < best.key)) best = { cost, option: opt };
    }
    return best;
  }

  function marginalCandidates(roomEval, selected, scenario) {
    const room = roomEval.room;
    const out = [];
    const current = selected.action;
    const currentFinal = selected.final;
    const makeMarginal = (label, nextAction, costs) => {
      const final = evaluateRoom(room, scenario.outdoorPm25, nextAction);
      const beforeExposure = exposureValues(room, roomEval.baseline, currentFinal);
      const afterExposure = exposureValues(room, roomEval.baseline, final);
      const gain = afterExposure.thresholdReduction - beforeExposure.thresholdReduction;
      if (gain <= 0) return;
      const cost = costs.firstYear[scenario.costCase];
      out.push({
        label,
        roomName: room.name,
        action: nextAction,
        final,
        cost,
        benefit: gain,
        roiPer1000: (gain / cost) * 1000,
      });
    };
    if (!current.merv13 && room.filtration === 'merv8') {
      makeMarginal('merv13', { ...current, merv13: true }, mervCosts(room));
    }
    const canAddHepa = current.boxUnits === 0 && current.hepaUnits < PORTABLE_TYPES.hepa.maxUnits;
    if (canAddHepa) {
      makeMarginal('hepa', { ...current, hepaUnits: current.hepaUnits + 1 }, {
        firstYear: PORTABLE_TYPES.hepa.firstYear,
        annual: PORTABLE_TYPES.hepa.annual,
      });
    }
    const canAddBox = scenario.allowBoxKits && current.hepaUnits === 0 && current.boxUnits < PORTABLE_TYPES.box.maxUnits;
    if (canAddBox) {
      makeMarginal('box', { ...current, boxUnits: current.boxUnits + 1 }, {
        firstYear: PORTABLE_TYPES.box.firstYear,
        annual: PORTABLE_TYPES.box.annual,
      });
    }
    return out.sort((a, b) => (b.roiPer1000 - a.roiPer1000) || (a.cost - b.cost) || a.roomName.localeCompare(b.roomName));
  }

  function firstStepComparisons(roomEvals, scenario) {
    const kinds = [
      { id: 'merv13', test: (o) => o.action.merv13 && o.action.hepaUnits === 0 && o.action.boxUnits === 0 },
      { id: 'hepa', test: (o) => !o.action.merv13 && o.action.hepaUnits === 1 && o.action.boxUnits === 0 },
      { id: 'box', test: (o) => !o.action.merv13 && o.action.hepaUnits === 0 && o.action.boxUnits === 1 },
    ];
    const out = [];
    for (const kind of kinds) {
      if (kind.id === 'box' && !scenario.allowBoxKits) continue;
      let best = null;
      for (const roomEval of roomEvals) {
        for (const opt of roomEval.options) {
          if (!kind.test(opt) || opt.valueScaled <= 0) continue;
          const cost = opt.costs.firstYear[scenario.costCase];
          const roi = roiPer1000(opt.valueScaled, cost);
          if (!best || roi > best.roiPer1000 || (roi === best.roiPer1000 && cost < best.cost)) {
            best = { kind: kind.id, roomName: roomEval.room.name, option: opt, cost, roiPer1000: roi };
          }
        }
      }
      if (best) out.push(best);
    }
    return out.sort((a, b) => (b.roiPer1000 - a.roiPer1000) || (a.cost - b.cost));
  }

  function summarize(input, roomEvals, optimized) {
    const scenario = sanitizeScenario(input);
    const selections = optimized.selections;
    const rows = selections.map((sel, i) => {
      const room = roomEvals[i].room;
      const baseline = roomEvals[i].baseline;
      const cost = sel.costs.firstYear[scenario.costCase];
      return {
        room,
        baseline,
        selected: sel,
        action: sel.action,
        cost,
        benefit: sel.valueScaled / VALUE_SCALE,
        rawReduction: sel.rawReductionScaled / VALUE_SCALE,
        roiPer1000: roiPer1000(sel.valueScaled, cost),
        finalPm25: sel.final.indoorPm25,
        targetMet: sel.final.targetMet,
        reductionPct: baseline.indoorPm25 > 0 ? ((baseline.indoorPm25 - sel.final.indoorPm25) / baseline.indoorPm25) * 100 : 0,
      };
    });
    const ranked = rows.filter((row) => row.cost > 0).slice().sort((a, b) => (b.roiPer1000 - a.roiPer1000) || (a.cost - b.cost) || a.room.name.localeCompare(b.room.name));
    ranked.forEach((row, i) => { row.rank = i + 1; });
    for (const row of rows) {
      const found = ranked.find((r) => r.room === row.room);
      row.rank = found ? found.rank : null;
    }

    const sum = (fn) => rows.reduce((acc, row, i) => acc + fn(row, roomEvals[i]), 0);
    const totalStudents = rows.reduce((acc, row) => acc + row.room.students, 0);
    const totalStudentHours = rows.reduce((acc, row) => acc + row.room.students * row.room.occupiedHours, 0);
    const baselineExposure = sum((row) => row.selected.exposure.studentHours * row.baseline.indoorPm25);
    const finalExposure = sum((row) => row.selected.exposure.finalExposure);
    const baselineCoverageHours = rows.reduce((acc, row) => acc + (row.baseline.targetMet ? row.room.students * row.room.occupiedHours : 0), 0);
    const finalCoverageHours = rows.reduce((acc, row) => acc + (row.targetMet ? row.room.students * row.room.occupiedHours : 0), 0);
    const spent = rows.reduce((acc, row) => acc + row.cost, 0);
    const spentByCase = Object.fromEntries(COST_CASES.map((c) => [c, rows.reduce((acc, row) => acc + row.selected.costs.firstYear[c], 0)]));
    const annualByCase = Object.fromEntries(COST_CASES.map((c) => [c, rows.reduce((acc, row) => acc + row.selected.costs.annual[c], 0)]));
    const targetRoomEvals = roomEvals.filter((r) => r.room.students * r.room.occupiedHours > 0);
    const targetCosts = targetRoomEvals.map((r) => minCostToTarget(r, scenario.costCase));
    const impossibleRooms = targetRoomEvals.filter((r, i) => targetCosts[i] === null).map((r) => r.room.name);
    const costToTarget = impossibleRooms.length === 0 ? targetCosts.reduce((acc, x) => acc + x.cost, 0) : null;
    const interventionTotals = {
      mervRooms: rows.filter((row) => row.action.merv13).length,
      hepaUnits: rows.reduce((acc, row) => acc + row.action.hepaUnits, 0),
      boxUnits: rows.reduce((acc, row) => acc + row.action.boxUnits, 0),
    };
    const nextCandidates = [];
    roomEvals.forEach((roomEval, i) => {
      nextCandidates.push(...marginalCandidates(roomEval, selections[i], scenario));
    });
    nextCandidates.sort((a, b) => (b.roiPer1000 - a.roiPer1000) || (a.cost - b.cost) || a.roomName.localeCompare(b.roomName));

    const fundedRows = rows.filter((row) => row.cost > 0);
    const fundedStudentHours = fundedRows.reduce((acc, row) => acc + row.room.students * row.room.occupiedHours, 0);
    let fundedImpact = null;
    if (fundedStudentHours > 0) {
      const weightedBaselinePm25 = fundedRows.reduce((acc, row) => acc + row.room.students * row.room.occupiedHours * row.baseline.indoorPm25, 0) / fundedStudentHours;
      const weightedFinalPm25 = fundedRows.reduce((acc, row) => acc + row.room.students * row.room.occupiedHours * row.finalPm25, 0) / fundedStudentHours;
      fundedImpact = {
        studentHours: fundedStudentHours,
        weightedBaselinePm25,
        weightedFinalPm25,
        reductionPct: weightedBaselinePm25 > 0 ? ((weightedBaselinePm25 - weightedFinalPm25) / weightedBaselinePm25) * 100 : 0,
      };
    }

    return {
      rows,
      ranked,
      totalStudents,
      totalStudentHours,
      baselineExposure,
      finalExposure,
      exposureReduction: Math.max(0, baselineExposure - finalExposure),
      exposureReductionPct: baselineExposure > 0 ? ((baselineExposure - finalExposure) / baselineExposure) * 100 : 0,
      thresholdBenefit: optimized.bestValueScaled / VALUE_SCALE,
      baselineCoverageHours,
      finalCoverageHours,
      baselineCoveragePct: totalStudentHours > 0 ? (baselineCoverageHours / totalStudentHours) * 100 : 0,
      finalCoveragePct: totalStudentHours > 0 ? (finalCoverageHours / totalStudentHours) * 100 : 0,
      roomsAtTarget: rows.filter((row) => row.targetMet).length,
      fundedRooms: rows.filter((row) => row.cost > 0).length,
      spent,
      spentByCase,
      annualByCase,
      remaining: Math.max(0, scenario.budget - spent),
      costToTarget,
      unfundedToTarget: costToTarget === null ? null : Math.max(0, costToTarget - scenario.budget),
      impossibleRooms,
      interventionTotals,
      fundedImpact,
      firstStepComparisons: firstStepComparisons(roomEvals, scenario),
      nextCandidates: nextCandidates.slice(0, 5),
    };
  }

  function planCampus(rawInput, roomNameFallback) {
    const scenario = sanitizeScenario(rawInput, roomNameFallback);
    const pm = sanitizePm25(scenario.outdoorPm25);
    const outdoor = pm25ToAqi(scenario.outdoorPm25);
    if (!pm.valid) {
      return { inputValid: false, scenario, outdoor, roomEvals: [], summary: null, optimized: null };
    }
    const roomEvals = scenario.rooms.map((room) => enumerateRoomOptions(room, scenario));
    const optimized = exactOptimize(roomEvals, scenario.budget, scenario.costCase);
    const summary = summarize(scenario, roomEvals, optimized);
    return { inputValid: true, scenario, outdoor, roomEvals, summary, optimized };
  }

  function csvEscapeCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    text = text.replace(/\u0000/g, '');
    // Strict finite numbers (including negatives like -5 or -2.5) are safe spreadsheet
    // values and must stay unprefixed. Escape ASCII and full-width formula
    // prefixes, including after whitespace, as well as initial tabs and line breaks.
    const isStrictFiniteNumber = /^-?\d+(\.\d+)?$/.test(text);
    if (!isStrictFiniteNumber && (/^[\t\r\n]/.test(text) || /^\s*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(text))) text = `'${text}`;
    if (/[",\r\n]/.test(text) || /^\s|\s$/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
    return text;
  }

  function csvRow(values) {
    return values.map(csvEscapeCell).join(',');
  }

  function buildPlanCsv(plan) {
    if (!plan || !plan.inputValid || !plan.summary) return '';
    const lines = [];
    lines.push(csvRow(['rank', 'room', 'room_type', 'students', 'hours_per_day', 'baseline_pm25', 'final_pm25', 'target_met', 'merv13_upgrade', 'commercial_hepa_units', 'box_filter_units', 'first_year_cost_low', 'first_year_cost_mid', 'first_year_cost_high', 'recurring_cost_mid', 'threshold_exposure_reduction_index', 'roi_per_1000_dollars']));
    const byRank = plan.summary.rows.slice().sort((a, b) => (a.rank || 999) - (b.rank || 999) || a.room.name.localeCompare(b.room.name));
    for (const row of byRank) {
      lines.push(csvRow([
        row.rank || '',
        row.room.name,
        row.room.type,
        row.room.students,
        row.room.occupiedHours,
        round2(row.baseline.indoorPm25),
        round2(targetDisplayPm25(row.finalPm25, row.targetMet)),
        row.targetMet ? 'yes' : 'no',
        row.action.merv13 ? 'yes' : 'no',
        row.action.hepaUnits,
        row.action.boxUnits,
        row.selected.costs.firstYear.low,
        row.selected.costs.firstYear.mid,
        row.selected.costs.firstYear.high,
        row.selected.costs.annual.mid,
        round2(row.benefit),
        round2(row.roiPer1000),
      ]));
    }
    lines.push(csvRow([]));
    lines.push(csvRow(['metric', 'value']));
    lines.push(csvRow(['budget', plan.scenario.budget]));
    lines.push(csvRow(['spent_selected_cost_case', plan.summary.spent]));
    lines.push(csvRow(['rooms_funded', plan.summary.fundedRooms]));
    lines.push(csvRow(['rooms_at_target', plan.summary.roomsAtTarget]));
    lines.push(csvRow(['student_hours_at_target_percent', round2(plan.summary.finalCoveragePct)]));
    lines.push(csvRow(['raw_exposure_reduction_index', round2(plan.summary.exposureReduction)]));
    lines.push(csvRow(['threshold_exposure_reduction_index', round2(plan.summary.thresholdBenefit)]));
    lines.push(csvRow(['outdoor_pm25_input', decimalString(sanitizePm25(plan.scenario.outdoorPm25).value)]));
    lines.push(csvRow(['outdoor_pm25_aqi_truncated', round2(plan.outdoor.concentration)]));
    lines.push(csvRow(['cost_case', plan.scenario.costCase]));
    lines.push(csvRow(['box_filter_kits_allowed', plan.scenario.allowBoxKits ? 'yes' : 'no']));
    lines.push(csvRow(['model_caveat', 'Modeled planning estimates only, not quotes, measurements or medical advice.']));
    return `${lines.join('\r\n')}\r\n`;
  }

  function serializeScenario(rawScenario) {
    const scenario = sanitizeScenario(rawScenario);
    return {
      outdoorPm25: scenario.outdoorPm25,
      budget: scenario.budget,
      costCase: scenario.costCase,
      allowBoxKits: scenario.allowBoxKits,
      rooms: scenario.rooms.map((room) => ({ ...room })),
    };
  }

  function encodeScenarioHash(rawScenario, lang) {
    const scenario = serializeScenario(rawScenario);
    const params = new URLSearchParams();
    params.set('v', '2');
    params.set('lang', lang === 'es' ? 'es' : 'en');
    params.set('scenario', JSON.stringify(scenario));
    return params.toString();
  }

  function decodeScenarioHash(hash, roomNameFallback) {
    const raw = typeof hash === 'string' ? hash.replace(/^#/, '').slice(0, 12000) : '';
    let params;
    try {
      params = new URLSearchParams(raw);
    } catch {
      return { lang: null, scenario: null, hasState: false, budgetWarning: false };
    }
    const lang = params.get('lang') === 'es' ? 'es' : (params.get('lang') === 'en' ? 'en' : null);
    const encoded = params.get('scenario');
    if (encoded === null) return { lang, scenario: null, hasState: raw.length > 0, budgetWarning: false };
    /* Localized default room names come from the caller; the link's own language is
       passed to the fallback so a Spanish link never shows English fallback names. */
    const nameAt = typeof roomNameFallback === 'function' ? (index) => roomNameFallback(index, lang) : null;
    try {
      if (encoded.length > 10000) throw new Error('too long');
      const parsed = JSON.parse(encoded);
      // An unrelated JSON value must never replace a working plan with demo data.
      const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
      if (!record(parsed) || !Object.keys(defaultScenario()).some((key) => Object.hasOwn(parsed, key))
        || (Object.hasOwn(parsed, 'rooms') && (!Array.isArray(parsed.rooms) || !parsed.rooms.length || !parsed.rooms.every(record)))
        || (Object.hasOwn(parsed, 'outdoorPm25') && !['string', 'number'].includes(typeof parsed.outdoorPm25))) {
        throw new Error('invalid scenario');
      }
      /* The warning must tell the truth about what the sanitizer does with the raw
         budget. A budget that is not a finite number at all is dropped here so the
         default actually applies (kind 'default'); a numeric budget that is out of
         range or fractional is clamped or rounded by the sanitizer, and the warning
         carries the adjusted amount the user will actually see (kind 'adjusted'). */
      let budgetWarning = false;
      if (parsed && typeof parsed === 'object' && !rawBudgetValid(parsed.budget)) {
        if (Number.isFinite(finiteNumber(parsed.budget, NaN))) {
          budgetWarning = { kind: 'adjusted', value: clampInteger(parsed.budget, 0, MAX_BUDGET, defaultScenario().budget) };
        } else {
          delete parsed.budget;
          budgetWarning = { kind: 'default' };
        }
      }
      return { lang, scenario: sanitizeScenario(parsed, nameAt), hasState: true, budgetWarning };
    } catch {
      return { lang: null, scenario: null, hasState: true, budgetWarning: false };
    }
  }

  return {
    PM25_TARGET,
    PENETRATION_FACTOR,
    DEPOSITION_ACH,
    MAX_ROOMS,
    MAX_BUDGET,
    MAX_OUTDOOR_PM25,
    VALUE_SCALE,
    AQI_BREAKPOINTS,
    ROOM_TYPES,
    ROOM_LIMITS,
    FILTRATION,
    PORTABLE_TYPES,
    COST_CASES,
    sanitizePm25,
    pm25ToAqi,
    truncateTenth,
    decimalString,
    defaultRooms,
    defaultScenario,
    sanitizeRoom,
    sanitizeScenario,
    rawBudgetValid,
    volumeFt3,
    mechanicalAch,
    portableAch,
    steadyStateIndoor,
    evaluateRoom,
    mervCosts,
    lifecycleCost5Year,
    enumerateRoomOptions,
    exactOptimize,
    targetPm25Digits,
    targetDisplayPm25,
    planCampus,
    roiPer1000,
    csvEscapeCell,
    buildPlanCsv,
    serializeScenario,
    encodeScenarioHash,
    decodeScenarioHash,
    round1,
    round2,
  };
}));
