'use strict';

(function schoolAirApp() {
  const Core = window.SchoolAirCore;
  const BudgetCurve = window.SchoolAirBudgetCurve;
  const StressTest = window.SchoolAirStressTest;
  const SmokeDay = window.SchoolAirSmokeDay;
  const MemoBuilder = window.SchoolAirMemoBuilder;
  const TcoPanel = window.SchoolAirTcoPanel;
  const EquitySensitivity = window.SchoolAirEquitySensitivity;
  const FundingExplorer = window.SchoolAirFundingExplorer;
  const I18n = window.SchoolAirI18n;
  const STORAGE_KEY = 'school-air-action-planner-v2';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // A plan that funds more than four rooms prints on the compact sheet, which keeps the
  // twelve-room limit on one page in either language with long room names.
  const COMPACT_PLAN_ROWS = 4;

  let lang = 'en';
  let scenario = Core.defaultScenario();
  let currentPlan = null;
  let curveData = null;
  let curveFocusIndex = -1;
  let stressData = null;
  let equityData = null;
  let smokeDayData = null;
  let smokeDayKey = 'heavy';
  let tcoData = null;
  let equitySensData = null;
  let equitySensWeight = 2.0;
  let fundingData = null;
  // The scenario.rooms object shown in the smoke day chart, or null for the average.
  let smokeDayRoom = null;
  let smokeDayInMemo = false;
  let roomRowsKey = '';
  let hashTimer = 0;
  let statusTimer = 0;
  let renderTimer = 0;
  let queuedRenderOptions = null;
  // False, or the share-link budget warning object from decodeScenarioHash:
  // { kind: 'default' } or { kind: 'adjusted', value }.
  let shareLinkBudgetWarning = false;

  const $ = (id) => document.getElementById(id);

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function presetScenario(id) {
    const base = Core.defaultScenario();
    if (id === 'moderate') {
      base.outdoorPm25 = 38.2;
      base.budget = 1500;
    } else if (id === 'district') {
      base.outdoorPm25 = 75;
      base.budget = 5000;
      base.costCase = 'mid';
    }
    localizeScenarioRoomNames(base);
    return base;
  }

  /* Re-render untouched default room names in the active language. A name that
     matches a default in either language is dictionary-localized, so switching
     EN to ES and back restores the exact original names across the room table,
     charts, ROI, equity notes, memo, print sheet and CSV exports. Custom
     names carry a flag through storage and share links, even if they match a default. */
  function localizeScenarioRoomNames(target) {
    for (const room of target.rooms) {
      if (room.customName) continue;
      const key = I18n.defaultRoomKeyForName(room.name);
      if (key) room.name = I18n.t(lang, key);
      else {
        const number = I18n.defaultRoomNumber(room.name);
        if (number !== null) room.name = defaultRoomName(number);
      }
    }
  }

  function localizeDefaultRoomNames() {
    localizeScenarioRoomNames(scenario);
  }

  function comparableScenario(raw) {
    const clean = Core.sanitizeScenario(raw);
    for (const room of clean.rooms) delete room.customName;
    const pm = Core.sanitizePm25(clean.outdoorPm25);
    if (pm.valid) clean.outdoorPm25 = pm.value;
    return clean;
  }

  function sameScenario(a, b) {
    return JSON.stringify(comparableScenario(a)) === JSON.stringify(comparableScenario(b));
  }

  function activePreset() {
    if (!validBudget(scenario.budget) || !Core.sanitizePm25(scenario.outdoorPm25).valid) return 'custom';
    for (const id of ['wildfire', 'moderate', 'district']) {
      if (sameScenario(scenario, presetScenario(id))) return id;
    }
    return 'custom';
  }

  function t(key, vars) {
    return I18n.t(lang, key, vars);
  }

  function money(value) {
    return I18n.fmtMoney(lang, value);
  }

  function integer(value) {
    return I18n.fmtInteger(lang, value);
  }

  function number1(value) {
    return I18n.fmtNumber(lang, value, 1);
  }

  function number2(value) {
    return I18n.fmtNumber(lang, value, 2);
  }

  function flexibleNumber(value) {
    return I18n.fmtFlexibleNumber(lang, value);
  }

  /* Default names for newly added or unnamed rooms come from the dictionary so Spanish
     mode never shows hardcoded English. Share links pass their own language through so
     a link never renders fallback room names in the wrong language. */
  function defaultRoomName(number, sharedLang) {
    return I18n.t(sharedLang || lang, 'room.defaultName', { index: number });
  }

  function shareRoomNameFallback(index, sharedLang) {
    return defaultRoomName(index + 1, sharedLang);
  }

  function applyStaticI18n() {
    document.documentElement.lang = lang;
    document.title = t('app.title');
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', t('meta.description'));
    for (const el of document.querySelectorAll('[data-i18n]')) {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    }
    for (const el of document.querySelectorAll('[data-i18n-aria]')) {
      const key = el.getAttribute('data-i18n-aria');
      if (key) el.setAttribute('aria-label', t(key));
    }
  }

  function validBudget(raw) {
    const text = String(raw === undefined ? '' : raw).trim();
    if (!/^\d+$/.test(text)) return false;
    const value = Number(text);
    return Number.isInteger(value) && value >= 0 && value <= Core.MAX_BUDGET;
  }

  function announceStatus(text) {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      const live = $('status-live');
      if (live && live.textContent !== text) live.textContent = text;
    }, 550);
  }

  function roomNumberInvalid(el) {
    const raw = el.value.trim();
    const value = Number(raw);
    const min = Number(el.min);
    const max = Number(el.max);
    return raw === '' || !Number.isFinite(value) || value < min || value > max;
  }

  function updateRoomValidation() {
    let anyInvalid = false;
    for (const el of document.querySelectorAll('#rooms-body input[type="number"]')) {
      const invalid = roomNumberInvalid(el);
      el.setAttribute('aria-invalid', invalid ? 'true' : 'false');
      if (invalid) {
        el.setAttribute('aria-describedby', 'rooms-error');
        anyInvalid = true;
      } else {
        el.removeAttribute('aria-describedby');
      }
    }
    const error = $('rooms-error');
    if (error) error.hidden = !anyInvalid;
  }

  function updateRoomLimit() {
    $('rooms-limit').hidden = scenario.rooms.length < Core.MAX_ROOMS;
  }

  function announceRoomLimit() {
    const note = $('rooms-limit');
    note.hidden = false;
    note.focus();
  }

  function syncPresetControls() {
    const preset = activePreset();
    for (const input of document.querySelectorAll('input[name="preset"]')) input.checked = input.value === preset;
  }

  function syncControls() {
    $('pm-number').value = scenario.outdoorPm25 === null || scenario.outdoorPm25 === undefined ? '' : String(scenario.outdoorPm25);
    const pm = Core.sanitizePm25(scenario.outdoorPm25);
    $('pm-slider').value = pm.valid ? String(pm.value) : '0';
    $('budget-input').value = scenario.budget === null || scenario.budget === undefined ? '' : String(scenario.budget);
    for (const input of document.querySelectorAll('input[name="costcase"]')) input.checked = input.value === scenario.costCase;
    $('box-toggle').checked = scenario.allowBoxKits === true;
    syncPresetControls();
  }

  function cancelScheduledRender() {
    clearTimeout(renderTimer);
    renderTimer = 0;
    queuedRenderOptions = null;
  }

  function renderNow(options) {
    cancelScheduledRender();
    renderAll(options);
  }

  function scheduleRenderAll(options) {
    queuedRenderOptions = options || {};
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      const queued = queuedRenderOptions;
      renderTimer = 0;
      queuedRenderOptions = null;
      renderAll(queued);
    }, 150);
  }

  function flushScheduledRender() {
    if (!renderTimer) return;
    const queued = queuedRenderOptions;
    cancelScheduledRender();
    renderAll(queued);
  }

  function fillSelect(select, options, selected) {
    select.textContent = '';
    for (const optionInfo of options) {
      const option = document.createElement('option');
      option.value = optionInfo.value;
      option.textContent = optionInfo.label;
      select.appendChild(option);
    }
    select.value = selected;
  }

  function makeInput(className, type, value, attrs) {
    const input = document.createElement('input');
    input.className = className;
    input.type = type;
    input.value = String(value);
    input.dataset.roomField = attrs.field;
    input.dataset.roomIndex = String(attrs.index);
    input.setAttribute('aria-label', t(attrs.labelKey, { index: attrs.index + 1 }));
    if (type === 'number') {
      input.inputMode = 'decimal';
      input.min = String(attrs.min);
      input.max = String(attrs.max);
      input.step = String(attrs.step);
    }
    return input;
  }

  function renderRoomRows() {
    const key = `${lang}|${scenario.rooms.length}`;
    if (key === roomRowsKey) return;
    roomRowsKey = key;
    const body = $('rooms-body');
    body.textContent = '';
    scenario.rooms.forEach((room, index) => {
      const tr = document.createElement('tr');
      tr.dataset.roomIndex = String(index);

      const nameTd = document.createElement('td');
      const name = makeInput('room-name room-input', 'text', room.name, { field: 'name', index, labelKey: 'aria.roomName' });
      name.maxLength = 70;
      nameTd.appendChild(name);
      tr.appendChild(nameTd);

      const typeTd = document.createElement('td');
      const type = document.createElement('select');
      type.className = 'room-input';
      type.dataset.roomField = 'type';
      type.dataset.roomIndex = String(index);
      type.setAttribute('aria-label', t('aria.roomType', { index: index + 1 }));
      fillSelect(type, Object.keys(Core.ROOM_TYPES).map((id) => ({ value: id, label: t(`type.${id}`) })), room.type);
      typeTd.appendChild(type);
      tr.appendChild(typeTd);

      const filtTd = document.createElement('td');
      const filt = document.createElement('select');
      filt.className = 'room-input';
      filt.dataset.roomField = 'filtration';
      filt.dataset.roomIndex = String(index);
      filt.setAttribute('aria-label', t('aria.roomFiltration', { index: index + 1 }));
      fillSelect(filt, Object.keys(Core.FILTRATION).map((id) => ({ value: id, label: t(`filt.${id}`) })), room.filtration);
      filtTd.appendChild(filt);
      tr.appendChild(filtTd);

      const numeric = [
        ['areaSqFt', room.areaSqFt, 'aria.roomArea', 100, 20000, 1],
        ['ceilingFt', room.ceilingFt, 'aria.roomCeiling', 7, 40, 0.1],
        ['students', room.students, 'aria.roomStudents', 0, 500, 1],
        ['occupiedHours', room.occupiedHours, 'aria.roomHours', 0, 12, 0.1],
      ];
      for (const [field, value, labelKey, min, max, step] of numeric) {
        const td = document.createElement('td');
        td.appendChild(makeInput('room-input', 'number', value, { field, index, labelKey, min, max, step }));
        tr.appendChild(td);
      }

      const removeTd = document.createElement('td');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove-room';
      remove.dataset.removeIndex = String(index);
      remove.disabled = scenario.rooms.length <= 1;
      remove.textContent = t('table.remove');
      remove.setAttribute('aria-label', t('aria.removeRoom', { room: room.name }));
      removeTd.appendChild(remove);
      tr.appendChild(removeTd);

      body.appendChild(tr);
    });
  }

  function setRoomField(index, field, value) {
    if (!scenario.rooms[index]) return;
    scenario.rooms[index][field] = value;
  }

  function formatAction(action) {
    const parts = [];
    if (action.merv13) parts.push(t('action.merv'));
    if (action.hepaUnits > 0) parts.push(t(action.hepaUnits === 1 ? 'action.hepa' : 'action.hepaPlural', { count: integer(action.hepaUnits) }));
    if (action.boxUnits > 0) parts.push(t(action.boxUnits === 1 ? 'action.box' : 'action.boxPlural', { count: integer(action.boxUnits) }));
    return parts.length ? parts.join(t('action.join')) : t('action.none');
  }

  function categoryLevel(key) {
    return ['good', 'moderate', 'usg', 'unhealthy', 'very_unhealthy', 'hazardous', 'beyond'].indexOf(key) + 1;
  }

  function renderAqi(plan) {
    const block = $('aqi-block');
    const value = $('aqi-value');
    const cat = $('aqi-cat');
    const pmText = $('aqi-pm');
    const guidance = $('guidance-text');
    const meter = [...$('aqi-meter').children];
    block.className = `aqi-block cat-${plan.outdoor.key || 'invalid'}`;
    if (!plan.inputValid || !plan.outdoor.inputValid) {
      value.textContent = '?';
      cat.textContent = t('aqi.invalid');
      pmText.textContent = '';
      guidance.textContent = '';
      meter.forEach((el) => el.classList.remove('on'));
      $('pm-cat').textContent = t('aqi.invalid');
      $('pm-cat').className = 'pm-cat cat-invalid';
      $('pm-slider').setAttribute('aria-valuetext', t('aqi.invalid'));
      return;
    }
    const category = t(`category.${plan.outdoor.key}`);
    const inputPm = Core.sanitizePm25(plan.scenario.outdoorPm25).value;
    const truncatedPm = plan.outdoor.concentration;
    const differs = Math.abs(inputPm - truncatedPm) > 1e-9;
    const pmDetail = differs ? t('aqi.pmDetail', { input: flexibleNumber(inputPm), aqiPm: number1(truncatedPm) }) : `${number1(truncatedPm)} ${t('unit.pm')}`;
    value.textContent = plan.outdoor.beyondIndex ? '500+' : String(plan.outdoor.aqi);
    cat.textContent = category;
    pmText.textContent = pmDetail;
    guidance.textContent = t(`guide.${plan.outdoor.key}`);
    const level = categoryLevel(plan.outdoor.key);
    meter.forEach((el, i) => el.classList.toggle('on', i < level));
    $('pm-cat').textContent = category;
    $('pm-cat').className = `pm-cat cat-${plan.outdoor.key}`;
    $('pm-slider').setAttribute('aria-valuetext', `${pmDetail}, ${category}`);
  }

  function svgEl(name, attrs) {
    const el = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs || {})) el.setAttribute(key, String(value));
    return el;
  }

  function segmentCosts(row) {
    const costCase = currentPlan.scenario.costCase;
    const parts = { merv: 0, hepa: 0, box: 0 };
    if (row.action.merv13) parts.merv = Core.mervCosts(row.room).firstYear[costCase];
    parts.hepa = row.action.hepaUnits * Core.PORTABLE_TYPES.hepa.firstYear[costCase];
    parts.box = row.action.boxUnits * Core.PORTABLE_TYPES.box.firstYear[costCase];
    return parts;
  }

  function chartTextFit(text, maxChars) {
    if (text.length <= maxChars) return text;
    return `${text.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
  }

  function chartWrap(text, maxChars, maxLines) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [''];
    for (const word of words) {
      const current = lines[lines.length - 1];
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxChars) {
        lines[lines.length - 1] = candidate;
      } else if (!current) {
        lines[lines.length - 1] = chartTextFit(word, maxChars);
      } else {
        lines.push(word);
      }
    }
    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = chartTextFit(`${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxChars);
    return kept;
  }

  function renderAllocationChart(summary) {
    const host = $('allocation-chart');
    host.textContent = '';
    const rows = summary.rows.slice();
    const maxCost = Math.max(1, ...rows.map((row) => row.cost));
    const narrow = (host.clientWidth || 760) < 560;
    const width = narrow ? 390 : 860;
    const labelWidth = narrow ? 96 : 178;
    const barWidth = narrow ? 110 : 380;
    const textX = labelWidth + barWidth + 10;
    const textWidth = Math.max(80, width - textX - 6);
    const maxActionChars = Math.max(14, Math.floor(textWidth / (narrow ? 5.8 : 6.2)));
    const maxRoomChars = Math.max(10, Math.floor(labelWidth / (narrow ? 6.2 : 6.8)));
    const rowHeight = narrow ? 46 : 40;
    const top = 14;
    const height = top + rows.length * rowHeight + 22;
    const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-labelledby': 'alloc-title alloc-desc' });
    const title = svgEl('title', { id: 'alloc-title' });
    title.textContent = t('allocation.chartTitle');
    const desc = svgEl('desc', { id: 'alloc-desc' });
    desc.textContent = t('allocation.chartDesc');
    svg.appendChild(title);
    svg.appendChild(desc);

    rows.forEach((row, index) => {
      const y = top + index * rowHeight;
      const name = svgEl('text', { x: 0, y: y + (narrow ? 23 : 21), class: 'bar-room' });
      name.textContent = chartTextFit(row.room.name, maxRoomChars);
      svg.appendChild(name);
      const barY = y + (narrow ? 8 : 7);
      const base = svgEl('rect', { x: labelWidth, y: barY, width: barWidth, height: 18, rx: 4, class: 'bar-zero' });
      svg.appendChild(base);
      const parts = segmentCosts(row);
      let x = labelWidth;
      for (const kind of ['merv', 'hepa', 'box']) {
        const w = maxCost > 0 ? (parts[kind] / maxCost) * barWidth : 0;
        if (w > 0.2) {
          svg.appendChild(svgEl('rect', { x, y: barY, width: w, height: 18, rx: 4, class: `bar-${kind}` }));
          x += w;
        }
      }
      if (row.cost > 0) {
        const costText = svgEl('text', { x: textX, y: y + (narrow ? 14 : 13), class: 'bar-value bar-cost' });
        costText.textContent = money(row.cost);
        svg.appendChild(costText);
        const actionLines = chartWrap(formatAction(row.action), maxActionChars, 2);
        actionLines.forEach((line, lineIndex) => {
          const actionText = svgEl('text', { x: textX, y: y + (narrow ? 28 : 27) + lineIndex * (narrow ? 13 : 12), class: 'bar-value bar-action' });
          actionText.textContent = line;
          svg.appendChild(actionText);
        });
      } else {
        const label = svgEl('text', { x: textX, y: y + (narrow ? 23 : 22), class: 'bar-value bar-action' });
        label.textContent = t('action.none');
        svg.appendChild(label);
      }
    });
    const axis = svgEl('line', { x1: labelWidth, x2: labelWidth + barWidth, y1: height - 8, y2: height - 8, class: 'chart-axis' });
    svg.appendChild(axis);
    host.appendChild(svg);
    $('allocation-empty').hidden = summary.spent > 0;
  }

  function clearAndAppendTextRow(tbody, colspan, text) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = colspan;
    td.textContent = text;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  function renderPlanTable(summary) {
    const body = $('plan-body');
    body.textContent = '';
    const funded = summary.rows.filter((row) => row.cost > 0).sort((a, b) => a.rank - b.rank);
    if (!funded.length) {
      clearAndAppendTextRow(body, 7, t('purchase.none'));
      return;
    }
    for (const row of funded) {
      const tr = document.createElement('tr');
      const cells = [
        String(row.rank),
        row.room.name,
        formatAction(row.action),
        money(row.cost),
        targetFinalText(row),
        integer(Math.round(row.benefit)),
        integer(Math.round(row.roiPer1000)),
      ];
      cells.forEach((text, i) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (i === 4) td.className = row.targetMet ? 'target-met' : 'target-missed';
        tr.appendChild(td);
      });
      body.appendChild(tr);
    }
  }

  function renderRoi(summary) {
    const list = $('roi-list');
    list.textContent = '';
    for (const item of summary.firstStepComparisons) {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = t(`roi.${item.kind}`);
      li.appendChild(strong);
      li.appendChild(document.createTextNode(` ${t('roi.row', {
        room: item.roomName,
        roi: integer(Math.round(item.roiPer1000)),
        cost: money(item.cost),
      }).trim()}`));
      list.appendChild(li);
    }
    if (!summary.firstStepComparisons.length) {
      const li = document.createElement('li');
      li.textContent = t('roi.none');
      list.appendChild(li);
    }
  }

  /* Budget sensitivity curve. Runs the exact optimizer across a deterministic
     sweep of grant budgets and charts student-hours at target against budget. */
  function renderBudgetCurve(plan) {
    const host = $('curve-chart');
    const empty = $('curve-empty');
    host.textContent = '';
    if (!plan.inputValid || !plan.summary || !BudgetCurve) {
      curveData = null;
      empty.hidden = false;
      renderCurveMilestones(null);
      return;
    }
    empty.hidden = true;
    curveData = BudgetCurve.computeBudgetCurve(plan.scenario);
    if (!curveData.points.length) {
      empty.hidden = false;
      renderCurveMilestones(null);
      return;
    }
    renderCurveMilestones(curveData);
    drawCurveChart(curveData, plan.scenario.budget);
  }

  function drawCurveChart(data, activeBudget) {
    const host = $('curve-chart');
    host.textContent = '';
    const points = data.points;
    const narrow = (host.clientWidth || 760) < 560;
    const width = narrow ? 390 : 860;
    const height = narrow ? 260 : 320;
    const padL = narrow ? 44 : 56;
    const padR = narrow ? 12 : 20;
    const padT = 24;
    const padB = narrow ? 44 : 50;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxBudget = Math.max(1, points[points.length - 1].budget);
    const maxReduction = 100;

    const xFor = (b) => padL + (b / maxBudget) * plotW;
    const yFor = (pct) => padT + plotH - (Math.min(maxReduction, Math.max(0, pct)) / maxReduction) * plotH;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-labelledby': 'curve-title curve-desc',
      class: 'curve-svg',
    });
    const title = svgEl('title', { id: 'curve-title' });
    title.textContent = t('curve.chartTitle');
    const desc = svgEl('desc', { id: 'curve-desc' });
    desc.textContent = t('curve.chartDesc');
    svg.appendChild(title);
    svg.appendChild(desc);

    /* Axes */
    svg.appendChild(svgEl('line', { x1: padL, y1: padT, x2: padL, y2: padT + plotH, class: 'curve-axis' }));
    svg.appendChild(svgEl('line', { x1: padL, y1: padT + plotH, x2: padL + plotW, y2: padT + plotH, class: 'curve-axis' }));

    /* Y-axis ticks at 0, 25, 50, 75, 100 */
    for (const pct of [0, 25, 50, 75, 100]) {
      const y = yFor(pct);
      svg.appendChild(svgEl('line', { x1: padL - 4, y1: y, x2: padL, y2: y, class: 'curve-tick' }));
      const label = svgEl('text', { x: padL - 8, y: y + 4, class: 'curve-tick-label', 'text-anchor': 'end' });
      label.textContent = `${pct}%`;
      svg.appendChild(label);
    }

    /* X-axis ticks at each sweep budget */
    for (const pt of points) {
      const x = xFor(pt.budget);
      svg.appendChild(svgEl('line', { x1: x, y1: padT + plotH, x2: x, y2: padT + plotH + 4, class: 'curve-tick' }));
      if (pt.budget === 0 || pt.budget % 1000 === 0 || pt.budget === maxBudget) {
        const label = svgEl('text', { x, y: padT + plotH + 16, class: 'curve-tick-label', 'text-anchor': 'middle' });
        label.textContent = money(pt.budget);
        svg.appendChild(label);
      }
    }

    /* Axis titles */
    const xTitle = svgEl('text', { x: padL + plotW / 2, y: height - 6, class: 'curve-axis-title', 'text-anchor': 'middle' });
    xTitle.textContent = t('curve.xAxis');
    svg.appendChild(xTitle);
    const yTitle = svgEl('text', { x: 14, y: padT + plotH / 2, class: 'curve-axis-title', 'text-anchor': 'middle', transform: `rotate(-90 14 ${padT + plotH / 2})` });
    yTitle.textContent = t('curve.yAxis');
    svg.appendChild(yTitle);

    /* School-wide exposure reduction */
    let pathD = '';
    points.forEach((pt, i) => {
      const x = xFor(pt.budget);
      const y = yFor(pt.exposureReductionPct);
      pathD += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
    });
    svg.appendChild(svgEl('path', { d: pathD.trim(), class: 'curve-line', fill: 'none' }));

    /* Data point circles, focusable for keyboard inspection */
    points.forEach((pt, i) => {
      const x = xFor(pt.budget);
      const y = yFor(pt.exposureReductionPct);
      const circle = svgEl('circle', {
        cx: x,
        cy: y,
        r: narrow ? 5 : 6,
        class: 'curve-dot',
        tabindex: '0',
        role: 'button',
        'data-curve-index': String(i),
        'aria-label': curvePointAria(pt, i, points),
      });
      svg.appendChild(circle);
    });

    /* Knee marker */
    if (data.kneeIndex > 0 && data.kneeIndex < points.length) {
      const kp = points[data.kneeIndex];
      const kx = xFor(kp.budget);
      const ky = yFor(kp.exposureReductionPct);
      svg.appendChild(svgEl('circle', { cx: kx, cy: ky, r: narrow ? 9 : 11, class: 'curve-knee-ring' }));
      const kLabel = svgEl('text', { x: kx, y: ky - (narrow ? 14 : 17), class: 'curve-knee-label', 'text-anchor': 'middle' });
      kLabel.textContent = t('curve.kneeLabel');
      svg.appendChild(kLabel);
    }

    /* Active budget marker */
    const activeX = xFor(Math.min(activeBudget, maxBudget));
    svg.appendChild(svgEl('line', { x1: activeX, y1: padT, x2: activeX, y2: padT + plotH, class: 'curve-active-line' }));
    const aLabel = svgEl('text', { x: activeX, y: padT - 6, class: 'curve-active-label', 'text-anchor': 'middle' });
    aLabel.textContent = t('curve.activeLabel');
    svg.appendChild(aLabel);

    host.appendChild(svg);
  }

  function curvePointAria(pt, index, points) {
    const roi = BudgetCurve.marginalRoiPer1000(points, index);
    const base = {
      budget: money(pt.budget),
      rooms: integer(pt.fundedRooms),
      reduction: number1(pt.exposureReductionPct),
    };
    if (index === 0) return t('curve.readoutFirst', base);
    return t('curve.readout', { ...base, roi: number1(roi) });
  }

  function renderCurveMilestones(data) {
    const row = $('curve-milestone-row');
    row.textContent = '';
    curveFocusIndex = -1;
    if (!data || !data.points.length) return;
    const activeBudget = scenario.budget;
    const costToTarget = currentPlan && currentPlan.summary ? currentPlan.summary.costToTarget : null;

    /* Fixed milestone buttons from the sweep, plus a Target button when the
       cost-to-target is achievable and differs from every fixed stop. */
    const stops = BudgetCurve.DEFAULT_MILESTONES.filter((b) => b > 0 && b <= BudgetCurve.SWEEP_CAP);
    for (const b of stops) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'curve-milestone-btn';
      btn.textContent = money(b);
      btn.setAttribute('aria-label', t('curve.milestoneLabel', { amount: money(b) }));
      btn.dataset.budgetValue = String(b);
      if (b === activeBudget) btn.setAttribute('aria-pressed', 'true');
      else btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => applyMilestoneBudget(b));
      row.appendChild(btn);
    }
    if (Number.isFinite(costToTarget) && costToTarget > 0 && costToTarget <= BudgetCurve.SWEEP_CAP && !stops.includes(costToTarget)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'curve-milestone-btn curve-target-btn';
      btn.textContent = t('curve.targetButton');
      btn.setAttribute('aria-label', t('curve.targetLabel', { amount: money(costToTarget) }));
      btn.dataset.budgetValue = String(costToTarget);
      if (costToTarget === activeBudget) btn.setAttribute('aria-pressed', 'true');
      else btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => applyMilestoneBudget(costToTarget));
      row.appendChild(btn);
    }
  }

  function applyMilestoneBudget(budget) {
    shareLinkBudgetWarning = false;
    scenario.budget = budget;
    renderNow({ syncControls: true });
    const input = $('budget-input');
    if (input) input.value = String(budget);
    announceCurveReadout();
  }

  function announceCurveReadout() {
    if (!curveData || !curveData.points.length) return;
    const activeBudget = scenario.budget;
    let idx = curveData.points.findIndex((p) => p.budget === activeBudget);
    if (idx < 0) {
      /* Find the closest point at or below the active budget. */
      for (let i = curveData.points.length - 1; i >= 0; i -= 1) {
        if (curveData.points[i].budget <= activeBudget) { idx = i; break; }
      }
    }
    if (idx < 0) idx = 0;
    curveFocusIndex = idx;
    const pt = curveData.points[idx];
    $('curve-readout').textContent = curvePointAria(pt, idx, curveData.points);
  }

  /* Smoke escalation stress-test. Holds the exact funded equipment fixed and
     re-evaluates indoor PM2.5 at four EPA 2024 outdoor tiers using core.js physics. */
  function renderStressTest(plan) {
    const host = $('stress-chart');
    const empty = $('stress-empty');
    const body = $('stress-body');
    const quickRow = $('stress-quick-row');
    host.textContent = '';
    body.textContent = '';
    quickRow.textContent = '';
    if (!plan.inputValid || !plan.summary || !StressTest) {
      stressData = null;
      equityData = null;
      empty.hidden = false;
      renderEquityCheck(plan);
      return;
    }
    empty.hidden = true;
    stressData = StressTest.computeSmokeEscalation(plan);
    equityData = StressTest.computeEquityCheck(plan);
    if (!stressData.tiers.length) {
      empty.hidden = false;
      renderEquityCheck(plan);
      return;
    }
    drawStressChart(stressData);
    renderStressTable(stressData);
    renderStressQuickButtons(stressData);
    renderEquityCheck(plan);
  }

  function stressTierLabel(key) {
    const map = {
      moderate: 'stress.tierModerate',
      usg: 'stress.tierUsg',
      unhealthy: 'stress.tierUnhealthy',
      very_unhealthy: 'stress.tierVeryUnhealthy',
    };
    return t(map[key] || 'stress.tierModerate');
  }

  function drawStressChart(data) {
    const host = $('stress-chart');
    host.textContent = '';
    const tiers = data.tiers;
    const narrow = (host.clientWidth || 760) < 560;
    const width = narrow ? 390 : 860;
    const height = narrow ? 280 : 320;
    const padL = narrow ? 44 : 56;
    const padR = narrow ? 12 : 20;
    const padT = 30;
    const padB = narrow ? 56 : 60;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxPm = Math.max(1, ...tiers.map((tier) => Math.max(tier.baselineMeanPm25, tier.fundedMeanPm25)));
    const groupW = plotW / tiers.length;
    const barW = Math.min(48, (groupW - 16) / 2);

    const yFor = (v) => padT + plotH - (Math.min(maxPm, Math.max(0, v)) / maxPm) * plotH;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-labelledby': 'stress-title stress-desc',
      class: 'stress-svg',
    });
    const title = svgEl('title', { id: 'stress-title' });
    title.textContent = t('stress.chartTitle');
    const desc = svgEl('desc', { id: 'stress-desc' });
    desc.textContent = t('stress.chartDesc');
    svg.appendChild(title);
    svg.appendChild(desc);

    /* Axes */
    svg.appendChild(svgEl('line', { x1: padL, y1: padT, x2: padL, y2: padT + plotH, class: 'curve-axis' }));
    svg.appendChild(svgEl('line', { x1: padL, y1: padT + plotH, x2: padL + plotW, y2: padT + plotH, class: 'curve-axis' }));

    /* Y-axis ticks */
    const yTicks = 4;
    for (let i = 0; i <= yTicks; i += 1) {
      const v = (maxPm / yTicks) * i;
      const y = yFor(v);
      svg.appendChild(svgEl('line', { x1: padL - 4, y1: y, x2: padL, y2: y, class: 'curve-tick' }));
      const label = svgEl('text', { x: padL - 8, y: y + 4, class: 'curve-tick-label', 'text-anchor': 'end' });
      label.textContent = number1(v);
      svg.appendChild(label);
    }

    /* Grouped bars per tier */
    tiers.forEach((tier, i) => {
      const cx = padL + groupW * i + groupW / 2;
      const baseX = cx - barW - 2;
      const fundX = cx + 2;
      const baseY = yFor(tier.baselineMeanPm25);
      const fundY = yFor(tier.fundedMeanPm25);
      svg.appendChild(svgEl('rect', {
        x: baseX, y: baseY, width: barW, height: padT + plotH - baseY, rx: 3, class: 'stress-bar-baseline',
      }));
      svg.appendChild(svgEl('rect', {
        x: fundX, y: fundY, width: barW, height: padT + plotH - fundY, rx: 3, class: 'stress-bar-funded',
      }));
      const baseVal = svgEl('text', { x: baseX + barW / 2, y: baseY - 4, class: 'stress-bar-value', 'text-anchor': 'middle' });
      baseVal.textContent = number1(tier.baselineMeanPm25);
      svg.appendChild(baseVal);
      const fundVal = svgEl('text', { x: fundX + barW / 2, y: fundY - 4, class: 'stress-bar-value stress-bar-value-funded', 'text-anchor': 'middle' });
      fundVal.textContent = number1(tier.fundedMeanPm25);
      svg.appendChild(fundVal);
      const tierLabel = svgEl('text', { x: cx, y: padT + plotH + 16, class: 'curve-tick-label', 'text-anchor': 'middle' });
      tierLabel.textContent = stressTierLabel(tier.key);
      svg.appendChild(tierLabel);
    });

    /* Legend */
    const legendY = height - 8;
    const legendBase = svgEl('rect', { x: padL, y: legendY - 10, width: 12, height: 12, rx: 2, class: 'stress-bar-baseline' });
    svg.appendChild(legendBase);
    const legendBaseText = svgEl('text', { x: padL + 16, y: legendY, class: 'curve-tick-label' });
    legendBaseText.textContent = t('stress.baselineLabel');
    svg.appendChild(legendBaseText);
    const legendFund = svgEl('rect', { x: padL + (narrow ? 100 : 140), y: legendY - 10, width: 12, height: 12, rx: 2, class: 'stress-bar-funded' });
    svg.appendChild(legendFund);
    const legendFundText = svgEl('text', { x: padL + (narrow ? 116 : 156), y: legendY, class: 'curve-tick-label' });
    legendFundText.textContent = t('stress.fundedLabel');
    svg.appendChild(legendFundText);

    host.appendChild(svg);
  }

  function renderStressTable(data) {
    const body = $('stress-body');
    body.textContent = '';
    for (const tier of data.tiers) {
      const tr = document.createElement('tr');
      const cells = [
        stressTierLabel(tier.key),
        integer(Math.round(tier.baselineHoursAtGood)),
        integer(Math.round(tier.fundedHoursAtGood)),
        integer(Math.round(tier.baselineHoursAtModerate)),
        integer(Math.round(tier.fundedHoursAtModerate)),
      ];
      cells.forEach((text) => {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      });
      body.appendChild(tr);
    }
  }

  function renderStressQuickButtons(data) {
    const row = $('stress-quick-row');
    row.textContent = '';
    for (const tier of data.tiers) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stress-quick-btn';
      btn.textContent = stressTierLabel(tier.key);
      btn.setAttribute('aria-label', t('stress.quickLabel', { tier: stressTierLabel(tier.key) }));
      btn.dataset.outdoorPm25 = String(tier.outdoorPm25);
      const active = Math.abs(Number(scenario.outdoorPm25) - tier.outdoorPm25) < 1e-9;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.addEventListener('click', () => applyStressTier(tier.outdoorPm25));
      row.appendChild(btn);
    }
  }

  function applyStressTier(outdoorPm25) {
    shareLinkBudgetWarning = false;
    scenario.outdoorPm25 = outdoorPm25;
    renderNow({ syncControls: true });
    const input = $('pm-number');
    if (input) input.value = String(outdoorPm25);
  }

  /* High-sensitivity room equity check. Lists nurse and portable rooms with funded
     status and the exact marginal cost to fund the cheapest effective intervention. */
  function renderEquityCheck(plan) {
    const list = $('equity-list');
    const empty = $('equity-empty');
    list.textContent = '';
    if (!plan.inputValid || !plan.summary || !equityData || !equityData.inputValid) {
      empty.hidden = false;
      return;
    }
    if (!equityData.rooms.length) {
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    for (const entry of equityData.rooms) {
      const li = document.createElement('li');
      if (entry.funded) {
        li.textContent = t('equity.covered', {
          room: entry.room.name,
          cost: money(entry.currentCost),
        });
      } else if (entry.reason === 'already_clean') {
        li.textContent = t('equity.alreadyClean', { room: entry.room.name });
      } else if (entry.marginal) {
        li.textContent = t('equity.unfunded', {
          room: entry.room.name,
          action: formatAction(entry.marginal.action),
          cost: money(entry.marginal.cost),
          reduction: number1(entry.marginal.reductionPm25),
        });
      } else {
        li.textContent = t('equity.unfundedNone', { room: entry.room.name });
      }
      list.appendChild(li);
    }
  }

  /* Multi-year plan TCO panel. Reads the exact selected plan's first-year and
     recurring annual costs from core.js and presents them year by year. Purely
     additive: it never modifies the plan or the scenario. */
  function renderTcoPanel(plan) {
    const campusLine = $('tco-campus-line');
    const content = $('tco-content');
    const list = $('tco-list');
    const empty = $('tco-empty');
    if (!campusLine || !content || !list || !empty) return;
    list.textContent = '';
    campusLine.textContent = '';
    if (!plan.inputValid || !plan.summary || !TcoPanel) {
      tcoData = null;
      content.hidden = true;
      empty.hidden = false;
      return;
    }
    tcoData = TcoPanel.computePlanTco(plan);
    if (!tcoData || !tcoData.rooms.length) {
      content.hidden = true;
      empty.hidden = false;
      empty.textContent = t('tco.noFunded');
      return;
    }
    empty.hidden = true;
    content.hidden = false;
    campusLine.textContent = t('tco.campusLine', {
      first: money(tcoData.firstYearTotal),
      annual: money(tcoData.recurringAnnual),
      years: integer(tcoData.years),
      total: money(tcoData.totalTco),
    });
    for (const room of tcoData.rooms) {
      const li = document.createElement('li');
      li.textContent = t('tco.roomLine', {
        room: room.room.name,
        action: formatAction(room.action),
        first: money(room.firstYear),
        annual: money(room.annual),
        total: money(room.total),
        years: integer(tcoData.years),
      });
      list.appendChild(li);
    }
  }

  /* Equity-weighted sensitivity view. Re-runs the optimizer with weighted
   * student-hours for sensitive rooms and shows a side-by-side diff. Read-only:
   * the default plan and scenario are never modified. */
  function renderEquitySensitivity(plan) {
    const content = $('equity-sens-content');
    const empty = $('equity-sens-empty');
    const defaultSummary = $('equity-sens-default-summary');
    const weightedHeading = $('equity-sens-weighted-heading');
    const weightedSummary = $('equity-sens-weighted-summary');
    const changesHeading = $('equity-sens-changes-heading');
    const list = $('equity-sens-list');
    const noChanges = $('equity-sens-no-changes');
    const weightInput = $('equity-sens-weight');
    if (!content || !empty || !defaultSummary || !weightedHeading || !weightedSummary
      || !changesHeading || !list || !noChanges || !weightInput) return;
    list.textContent = '';
    if (weightInput.value !== String(equitySensWeight)) weightInput.value = String(equitySensWeight);
    if (!plan.inputValid || !plan.summary || !EquitySensitivity) {
      equitySensData = null;
      content.hidden = true;
      empty.hidden = false;
      return;
    }
    equitySensData = EquitySensitivity.computeEquitySensitivity(plan.scenario, equitySensWeight);
    if (!equitySensData || !equitySensData.weightedPlan) {
      content.hidden = true;
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    content.hidden = false;
    const dp = equitySensData.defaultPlan;
    const wp = equitySensData.weightedPlan;
    defaultSummary.textContent = t('equitySens.defaultSummary', {
      rooms: integer(dp.fundedRooms),
      spent: money(dp.spent),
      remaining: money(dp.remaining),
    });
    weightedHeading.textContent = t('equitySens.weightedHeading', { weight: number1(equitySensData.weight) });
    weightedSummary.textContent = t('equitySens.defaultSummary', {
      rooms: integer(wp.fundedRooms),
      spent: money(wp.spent),
      remaining: money(wp.remaining),
    });
    if (equitySensData.changedCount === 0) {
      changesHeading.textContent = '';
      noChanges.hidden = false;
    } else {
      noChanges.hidden = true;
      changesHeading.textContent = t('equitySens.changesHeading', { count: integer(equitySensData.changedCount) });
      for (const change of equitySensData.changes) {
        const li = document.createElement('li');
        li.textContent = t('equitySens.changeLine', {
          room: change.roomName,
          defaultAction: formatAction(change.defaultAction),
          defaultCost: money(change.defaultCost),
          weightedAction: formatAction(change.weightedAction),
          weightedCost: money(change.weightedCost),
        });
        list.appendChild(li);
      }
    }
  }

  /* Interactive marginal funding explorer. Runs the optimizer at (current budget +
   * extra) and shows both additions and displaced purchases. Read-only. */
  function renderFundingExplorer(plan) {
    const content = $('funding-content');
    const empty = $('funding-empty');
    const error = $('funding-error');
    const summary = $('funding-summary');
    const list = $('funding-list');
    const noChanges = $('funding-no-changes');
    const input = $('funding-extra');
    if (!content || !empty || !error || !summary || !list || !noChanges || !input) return;
    list.textContent = '';
    summary.textContent = '';
    if (!plan.inputValid || !plan.summary || !FundingExplorer) {
      fundingData = null;
      content.hidden = true;
      empty.hidden = false;
      error.hidden = true;
      return;
    }
    empty.hidden = true;
    const raw = input.value.trim();
    const inputValid = validBudget(raw);
    error.hidden = inputValid;
    input.setAttribute('aria-invalid', String(!inputValid));
    if (inputValid) input.removeAttribute('aria-describedby');
    else input.setAttribute('aria-describedby', error.id);
    if (!inputValid) {
      content.hidden = true;
      fundingData = null;
      return;
    }
    fundingData = FundingExplorer.computeMarginalFunding(plan, raw);
    if (!fundingData) {
      content.hidden = true;
      empty.hidden = false;
      return;
    }
    content.hidden = false;
    if (fundingData.changedCount === 0) {
      summary.textContent = '';
      noChanges.hidden = false;
      noChanges.textContent = t('funding.noChanges', { amount: money(fundingData.extraBudget) });
    } else {
      noChanges.hidden = true;
      summary.textContent = t(fundingData.changes.length === 1 ? 'funding.summaryOne' : 'funding.summary', {
        amount: money(fundingData.extraBudget),
        count: integer(fundingData.changes.length),
        spent: money(fundingData.additionalSpent),
        total: money(fundingData.expandedBudget),
      });
      for (const change of [...fundingData.changes, ...fundingData.offsets]) {
        const li = document.createElement('li');
        li.textContent = t('funding.changeLine', {
          room: change.roomName,
          action: `${formatAction(change.previousAction)} → ${formatAction(change.newAction)}`,
          cost: (change.additionalCost > 0 ? '+' : '') + money(change.additionalCost),
          pm: `${number1(change.previousFinalPm25)} → ${number1(change.newFinalPm25)}`,
        });
        list.appendChild(li);
      }
    }
  }

  /* Wildfire smoke day simulator. The scenario buttons, room picker and memo toggle are
     local view state: they never change the outdoor input, the plan, the share link or
     the print sheet. */
  function smokeDayRoomIndex() {
    return smokeDayRoom ? scenario.rooms.indexOf(smokeDayRoom) : -1;
  }

  function smokeDayView(data) {
    const row = data.rooms[smokeDayRoomIndex()];
    if (row) {
      return {
        label: row.room.name,
        before: row.before.readings,
        after: row.after.readings,
        at: (side, hours) => SmokeDay.pm25At(row[side].course, hours),
      };
    }
    return {
      label: t(data.groupFunded ? 'smokeDay.groupFunded' : 'smokeDay.groupAll'),
      before: data.group.before,
      after: data.group.after,
      at: (side, hours) => SmokeDay.groupPm25At(data.group.rows, side, hours),
    };
  }

  function smokeDayHourLabel(index) {
    const hour = SmokeDay.START_HOUR + index;
    return t(hour < 12 ? 'smokeDay.am' : 'smokeDay.pm', { hour: integer(hour > 12 ? hour - 12 : hour) });
  }

  function renderSmokeDay(plan) {
    smokeDayData = SmokeDay.computeSmokeDay(plan, smokeDayKey);
    /* The card is hidden in the page source. A returning visitor can get this page with
       older cached scripts for one load; those scripts have no text for the card and
       never reveal it. */
    $('smoke-day-card').hidden = false;
    const ready = smokeDayData.inputValid && smokeDayData.group !== null;
    $('smoke-day-content').hidden = !ready;
    $('smoke-day-empty').hidden = ready;
    if (!ready) return;
    const data = smokeDayData;
    const list = new Intl.ListFormat(lang === 'es' ? 'es-US' : 'en-US', { style: 'long', type: 'conjunction' });
    const names = (funded) => list.format(data.rooms.filter((r) => r.funded === funded).map((r) => r.room.name));
    const hoursBefore = Math.round(data.hoursBefore);
    const hoursAfter = Math.round(data.hoursAfter);

    for (const input of document.querySelectorAll('input[name="smokeday"]')) input.checked = input.value === smokeDayKey;
    $('smoke-day-memo').checked = smokeDayInMemo;
    $('smoke-day-outdoor').textContent = t('smokeDay.outdoor', {
      pm: number1(data.scenario.outdoorPm25),
      category: t(`category.${data.outdoor.key}`),
    });
    $('smoke-day-peak').textContent = t('smokeDay.peakValue', { before: number1(data.group.peakBefore), after: number1(data.group.peakAfter) });
    $('smoke-day-peak-detail').textContent = data.groupFunded
      ? t('smokeDay.peakDetail', { pct: number1(data.group.peakReductionPct) })
      : t('smokeDay.peakNone');
    $('smoke-day-hours').textContent = t('smokeDay.hoursValue', { gain: integer(hoursAfter - hoursBefore) });
    $('smoke-day-hours-detail').textContent = t(data.roomHoursAfter === data.roomHoursBefore ? 'smokeDay.hoursSame' : 'smokeDay.hoursDetail', {
      before: integer(hoursBefore),
      after: integer(hoursAfter),
      total: integer(Math.round(data.totalStudentHours)),
      roomBefore: integer(data.roomHoursBefore),
      roomAfter: integer(data.roomHoursAfter),
      roomTotal: integer(data.totalRoomHours),
    });
    $('smoke-day-hours-good').textContent = t('smokeDay.hoursGood', {
      before: integer(Math.round(data.goodHoursBefore)),
      after: integer(Math.round(data.goodHoursAfter)),
    });
    $('smoke-day-rooms').textContent = t('smokeDay.roomsValue', { funded: integer(data.fundedCount), total: integer(data.rooms.length) });
    $('smoke-day-rooms-funded').textContent = data.fundedCount > 0 ? t('smokeDay.roomsFunded', { rooms: names(true) }) : '';
    $('smoke-day-rooms-unfunded').textContent = data.fundedCount < data.rooms.length ? t('smokeDay.roomsUnfunded', { rooms: names(false) }) : '';

    fillSelect($('smoke-day-room'), [
      { value: 'group', label: t(data.groupFunded ? 'smokeDay.groupFunded' : 'smokeDay.groupAll') },
      ...data.rooms.map((r, i) => ({ value: String(i), label: r.room.name })),
    ], smokeDayRoomIndex() >= 0 ? String(smokeDayRoomIndex()) : 'group');

    const body = $('smoke-day-body');
    body.textContent = '';
    for (const r of data.rooms) {
      const tr = document.createElement('tr');
      const cells = [
        r.room.name,
        r.funded ? `${formatAction(r.action)}, ${money(r.cost)}` : t('smokeDay.notFunded'),
        number1(r.before.peakPm25),
        number1(r.after.peakPm25),
        t('smokeDay.hoursOf', { hours: integer(r.before.hoursAtModerate) }),
        t('smokeDay.hoursOf', { hours: integer(r.after.hoursAtModerate) }),
      ];
      for (const text of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      }
      body.appendChild(tr);
    }
    drawSmokeDayChart(data);
  }

  function drawSmokeDayChart(data) {
    const host = $('smoke-day-chart');
    const view = smokeDayView(data);
    const width = Math.max(280, Math.round(host.clientWidth || 760));
    host.textContent = '';
    const narrow = width < 560;
    const height = narrow ? 320 : 360;
    const padL = 48;
    const padR = 14;
    const padT = 26;
    const padB = 58;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    /* The axis always reaches past 55.4 so the Unhealthy band stays visible. */
    const maxPm = Math.max(65, Math.max(...view.before, ...view.after) * 1.12);
    const xFor = (h) => padL + (h / SmokeDay.DAY_HOURS) * plotW;
    const yFor = (v) => padT + plotH - (v / maxPm) * plotH;
    const addText = (parent, attrs, text) => {
      const el = svgEl('text', attrs);
      el.textContent = text;
      parent.appendChild(el);
    };

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-labelledby': 'smoke-day-chart-title smoke-day-chart-desc',
      class: 'smoke-day-svg',
    });
    const title = svgEl('title', { id: 'smoke-day-chart-title' });
    title.textContent = t('smokeDay.chartTitle');
    svg.appendChild(title);
    const desc = svgEl('desc', { id: 'smoke-day-chart-desc' });
    desc.textContent = t('smokeDay.chartDesc', {
      room: view.label,
      before: view.before.map(number1).join(', '),
      after: view.after.map(number1).join(', '),
    });
    svg.appendChild(desc);

    /* EPA 2024 bands from the core breakpoints. Each name takes the slot in its band that
       sits furthest from both lines over the stretch the text covers. */
    const labelHour = narrow ? 2.4 : 3;
    const nearLines = ['before', 'after'].flatMap((side) => [labelHour, SmokeDay.DAY_HOURS].map((h) => yFor(view.at(side, h))));
    const bandLabelYs = [];
    let bandLow = 0;
    for (const bp of Core.AQI_BREAKPOINTS) {
      if (bandLow >= maxPm) break;
      const top = yFor(Math.min(maxPm, bp.highPm));
      const bottom = yFor(bandLow);
      svg.appendChild(svgEl('rect', { x: padL, y: top, width: plotW, height: bottom - top, class: `smoke-day-band smoke-day-band-${bp.key}` }));
      if (bottom - top >= 16) {
        const slots = [top + 13, (top + bottom) / 2 + 4, bottom - 5];
        const clearance = (y) => Math.min(...nearLines.map((line) => Math.abs(line - (y - 4))));
        const y = slots.reduce((best, slot) => (clearance(slot) > clearance(best) ? slot : best));
        bandLabelYs.push(y);
        addText(svg, { x: xFor(labelHour), y, class: 'smoke-day-band-label' }, t(`category.${bp.key}`));
      }
      if (bp.highPm < maxPm) addText(svg, { x: padL - 6, y: top + 4, class: 'curve-tick-label', 'text-anchor': 'end' }, number1(bp.highPm));
      bandLow = bp.highPm;
    }
    const limitY = yFor(SmokeDay.THRESHOLD_MODERATE);
    svg.appendChild(svgEl('line', { x1: padL, y1: limitY, x2: padL + plotW, y2: limitY, class: 'smoke-day-limit' }));

    svg.appendChild(svgEl('line', { x1: padL, y1: padT, x2: padL, y2: padT + plotH, class: 'curve-axis' }));
    svg.appendChild(svgEl('line', { x1: padL, y1: padT + plotH, x2: padL + plotW, y2: padT + plotH, class: 'curve-axis' }));
    addText(svg, { x: padL - 6, y: padT + plotH + 4, class: 'curve-tick-label', 'text-anchor': 'end' }, '0');
    addText(svg, { x: 4, y: 14, class: 'curve-axis-title' }, t('smokeDay.yAxis'));
    for (let h = 0; h <= SmokeDay.DAY_HOURS; h += narrow ? 2 : 1) {
      const anchor = h === SmokeDay.DAY_HOURS ? 'end' : 'middle';
      svg.appendChild(svgEl('line', { x1: xFor(h), y1: padT + plotH, x2: xFor(h), y2: padT + plotH + 4, class: 'curve-tick' }));
      addText(svg, { x: anchor === 'end' ? width - 2 : xFor(h), y: padT + plotH + 18, class: 'curve-tick-label', 'text-anchor': anchor }, smokeDayHourLabel(h));
    }

    /* Lines follow the exact time solution, sampled every three minutes. */
    for (const side of ['before', 'after']) {
      const points = [];
      for (let i = 0; i <= SmokeDay.DAY_HOURS * 20; i += 1) {
        points.push(`${xFor(i / 20).toFixed(1)},${yFor(view.at(side, i / 20)).toFixed(1)}`);
      }
      svg.appendChild(svgEl('polyline', { points: points.join(' '), fill: 'none', class: `smoke-day-line smoke-day-line-${side}` }));
      view[side].forEach((value, h) => {
        svg.appendChild(svgEl('circle', { cx: xFor(h), cy: yFor(value), r: 3.5, class: `smoke-day-dot smoke-day-dot-${side}` }));
      });
    }
    const endBefore = view.before[SmokeDay.DAY_HOURS];
    const endAfter = view.after[SmokeDay.DAY_HOURS];
    const endX = padL + plotW - 6;
    addText(svg, { x: endX, y: yFor(endBefore) - 9, class: 'smoke-day-end', 'text-anchor': 'end' }, number1(endBefore));
    if (Math.abs(endBefore - endAfter) >= 0.05) {
      /* The funded value sits below its line unless a band name or the axis is there. */
      const below = yFor(endAfter) + 19;
      const above = yFor(endAfter) - 9;
      const belowClear = below < padT + plotH - 2 && bandLabelYs.every((y) => Math.abs(y - below) >= 15);
      const aboveClear = above - yFor(endBefore) >= 8;
      addText(svg, { x: endX, y: belowClear || !aboveClear ? below : above, class: 'smoke-day-end', 'text-anchor': 'end' }, number1(endAfter));
    }

    let legendX = narrow ? 4 : padL;
    for (const side of ['before', 'after']) {
      svg.appendChild(svgEl('line', { x1: legendX, y1: height - 13, x2: legendX + 24, y2: height - 13, class: `smoke-day-line smoke-day-line-${side}` }));
      addText(svg, { x: legendX + 30, y: height - 9, class: 'smoke-day-legend' }, t(`smokeDay.${side}`));
      legendX += narrow ? Math.floor(width / 2) : 190;
    }
    host.appendChild(svg);
  }

  function announceSmokeDay() {
    if (!smokeDayData || !smokeDayData.inputValid || !smokeDayData.group) return;
    announceStatus(t('smokeDay.announce', {
      scenario: t(`smokeDay.${smokeDayKey}`),
      before: number1(smokeDayData.group.peakBefore),
      after: number1(smokeDayData.group.peakAfter),
      hours: integer(Math.round(smokeDayData.hoursAfter)),
    }));
  }

  /* Board and grant memo builder. Compiles the live plan into a copyable
     plain-text memo and an OWASP-safe CSV procurement sheet in the active
     language, reading every number from core.js and stress-test.js. */
  function renderMemoBuilder(plan) {
    const preview = $('memo-preview');
    const empty = $('memo-empty');
    const copyBtn = $('memo-copy-btn');
    const csvBtn = $('memo-csv-btn');
    if (!preview || !empty || !copyBtn || !csvBtn) return;
    if (!plan.inputValid || !plan.summary || !MemoBuilder) {
      preview.value = '';
      preview.hidden = true;
      empty.hidden = false;
      copyBtn.disabled = true;
      csvBtn.disabled = true;
      return;
    }
    const text = MemoBuilder.buildMemoText(plan, lang, t, formatAction, smokeDayInMemo ? smokeDayData : null);
    if (!text) {
      preview.value = '';
      preview.hidden = true;
      empty.hidden = false;
      copyBtn.disabled = true;
      csvBtn.disabled = true;
      return;
    }
    preview.value = text;
    preview.hidden = false;
    empty.hidden = true;
    copyBtn.disabled = false;
    csvBtn.disabled = false;
  }

  function copyMemoToClipboard() {
    flushScheduledRender();
    const preview = $('memo-preview');
    const status = $('memo-status');
    if (!preview || !preview.value) return;
    const done = (ok) => {
      if (status) status.textContent = t(ok ? 'memo.copied' : 'memo.copyFailed');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(preview.value).then(() => done(true), () => {
        preview.select();
        done(false);
      });
    } else {
      preview.select();
      done(false);
    }
  }

  function downloadProcurementCsv() {
    flushScheduledRender();
    if (!currentPlan || !currentPlan.inputValid || !validBudget(scenario.budget) || !MemoBuilder) return;
    const csv = MemoBuilder.buildProcurementCsv(currentPlan);
    if (!csv) return;
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'school-air-procurement-sheet.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function renderNext(summary) {
    const list = $('next-list');
    list.textContent = '';
    for (const item of summary.nextCandidates) {
      const li = document.createElement('li');
      if (item.label === 'merv13') {
        li.textContent = t('next.rowMerv', {
          room: item.roomName,
          cost: money(item.cost),
          roi: integer(Math.round(item.roiPer1000)),
        });
      } else {
        const total = item.label === 'hepa' ? item.action.hepaUnits : item.action.boxUnits;
        const vars = {
          unit: t(`unit.${item.label}`),
          room: item.roomName,
          total: integer(total),
          cost: money(item.cost),
          roi: integer(Math.round(item.roiPer1000)),
        };
        li.textContent = t(total === 1 ? 'next.rowFirst' : 'next.rowUnit', vars);
      }
      list.appendChild(li);
    }
    $('next-empty').hidden = summary.nextCandidates.length > 0;
  }

  function renderTarget(plan) {
    const summary = plan.summary;
    const copy = $('target-copy');
    if (summary.totalStudentHours === 0) {
      copy.textContent = t('target.none');
    } else if (summary.costToTarget === null) {
      copy.textContent = t('target.impossible', { rooms: summary.impossibleRooms.join(', ') });
    } else {
      copy.textContent = t('target.possible', { cost: money(summary.costToTarget), gap: money(summary.unfundedToTarget) });
    }
  }

  function costRangeCopy(summary, budget, keyBase) {
    const over = Math.max(0, summary.spentByCase.high - budget);
    return t(over > 0 ? `${keyBase}Over` : keyBase, {
      low: money(summary.spentByCase.low),
      high: money(summary.spentByCase.high),
      annual: money(summary.annualByCase.mid),
      over: money(over),
    });
  }

  function remainderCopy(summary, budget) {
    if (!(budget > 0)) return '';
    return t(summary.remaining > 0 ? 'summary.remaining' : 'summary.remainingNone', {
      remaining: money(summary.remaining),
      budget: money(budget),
    });
  }

  function printRemainder(summary) {
    return summary.remaining > 0 ? t('print.unspent', { remaining: money(summary.remaining) }) : '';
  }

  function impactCopy(impact) {
    if (!impact) return '';
    return t('impact.line', {
      before: number1(impact.weightedBaselinePm25),
      after: number1(impact.weightedFinalPm25),
      pct: number1(impact.reductionPct),
      hours: number1(impact.studentHours),
    });
  }

  function renderImpact(summary) {
    const copy = impactCopy(summary.fundedImpact);
    $('impact-strip').hidden = !copy;
    $('impact-copy').textContent = copy;
  }

  function targetFinalValue(row) {
    const displayPm = Core.targetDisplayPm25(row.finalPm25, row.targetMet);
    const digits = Core.targetPm25Digits(displayPm);
    return `${I18n.fmtNumber(lang, displayPm, digits)} ${t('unit.pm')}`;
  }

  function targetFinalText(row) {
    return `${targetFinalValue(row)}, ${t(row.targetMet ? 'targetMet' : 'targetMissed')}`;
  }

  function renderSummary(plan) {
    const s = plan.summary;
    $('m-cost').textContent = money(s.spent);
    $('m-cost-detail').textContent = costRangeCopy(s, plan.scenario.budget, 'summary.costRange');
    $('m-remaining').textContent = remainderCopy(s, plan.scenario.budget);

    // Lead the exposure card with the percentage a principal understands, not the
    // raw index. The index stays as the detail line for reviewers who want it.
    $('m-benefit').textContent = `${number1(s.exposureReductionPct)}%`;
    $('m-benefit-detail').textContent = t('summary.exposureDetail', { index: integer(Math.round(s.thresholdBenefit)) });

    // When the 9.0 target is out of reach at this smoke level (0% before and after),
    // showing "0.0%" reads as failure. Swap the card to the funded-room PM2.5
    // reduction, which is the honest story: the air in funded rooms got cleaner.
    const coverageCard = $('m-coverage').closest('.metric');
    const coverageHeading = coverageCard ? coverageCard.querySelector('h3') : null;
    const targetUnreachable = s.finalCoveragePct < 0.05 && s.baselineCoveragePct < 0.05 && s.fundedImpact && s.fundedImpact.reductionPct > 0;
    if (targetUnreachable) {
      if (coverageHeading) {
        coverageHeading.setAttribute('data-i18n', 'summary.coverageUnreachable');
        coverageHeading.textContent = t('summary.coverageUnreachable');
      }
      $('m-coverage').textContent = `${number1(s.fundedImpact.reductionPct)}%`;
      $('m-coverage-detail').textContent = t('summary.coverageUnreachableDetail', {
        before: number1(s.fundedImpact.weightedBaselinePm25),
        after: number1(s.fundedImpact.weightedFinalPm25),
      });
    } else {
      if (coverageHeading) {
        coverageHeading.setAttribute('data-i18n', 'summary.coverage');
        coverageHeading.textContent = t('summary.coverage');
      }
      $('m-coverage').textContent = `${number1(s.finalCoveragePct)}%`;
      $('m-coverage-detail').textContent = t('summary.coverageBefore', { pct: number1(s.baselineCoveragePct) });
    }

    $('m-rooms').textContent = integer(s.fundedRooms);
    $('m-rooms-detail').textContent = t('summary.roomsOf', { funded: integer(s.fundedRooms), total: integer(s.rows.length) });
    const statusText = t('status.updated', {
      spent: money(s.spent),
      budget: money(plan.scenario.budget),
      rooms: integer(s.fundedRooms),
    });
    $('status').textContent = statusText;
    announceStatus(statusText);
  }

  function renderVerdict(plan) {
    const line = $('verdict-line');
    $('purchases').textContent = '';
    $('smoke-check').hidden = true;
    $('kit-comparison').hidden = true;
    $('s-school').textContent = '';
    if (!plan.inputValid || !plan.outdoor.inputValid) {
      line.textContent = t('verdict.invalid');
      return;
    }
    const s = plan.summary;
    if (!s.totalStudentHours) {
      line.textContent = t('verdict.empty');
      return;
    }
    line.textContent = t(s.fundedImpact ? 'verdict.line' : 'verdict.noFunding', {
      category: t(`category.${plan.outdoor.key}`),
      aqi: plan.outdoor.beyondIndex ? '500+' : String(plan.outdoor.aqi),
      rooms: integer(s.fundedRooms),
      total: integer(s.rows.length),
      spent: money(s.spent),
      before: s.fundedImpact && number1(s.fundedImpact.weightedBaselinePm25),
      after: s.fundedImpact && number1(s.fundedImpact.weightedFinalPm25),
      allBefore: number1(s.baselineExposure / s.totalStudentHours),
      allAfter: number1(s.finalExposure / s.totalStudentHours),
    });

    const purchaseLabel = (action) => action.merv13 && !action.hepaUnits && !action.boxUnits
      ? 'MERV 13' : formatAction(action);
    const purchases = new Map();
    for (const row of s.ranked) {
      const action = purchaseLabel(row.action);
      if (!purchases.has(action)) purchases.set(action, []);
      purchases.get(action).push(row.room.name);
    }
    const list = new Intl.ListFormat(lang);
    $('purchases').textContent = Array.from(purchases, ([action, rooms]) =>
      t(rooms.length > 1 ? 'verdict.each' : 'verdict.purchase', { action, rooms: list.format(rooms) })).join(' ');

    const smoke = Core.planForSmoke(plan.scenario).summary;
    const changes = [];
    smoke.rows.forEach((row, index) => {
      const original = s.rows[index];
      if (row.selected.key === original.selected.key) return;
      const key = !row.cost ? 'verdict.lost' : !original.cost ? 'verdict.added' : 'verdict.change';
      changes.push(t(key, {
        room: row.room.name,
        from: purchaseLabel(original.action),
        to: purchaseLabel(row.action),
      }));
    });
    $('smoke-result').textContent = t(changes.length ? 'verdict.changed' : 'verdict.stable');
    $('smoke-detail').textContent = [t('verdict.check', {
      spent: money(smoke.spent),
      after: number1(smoke.finalExposure / smoke.totalStudentHours),
    }), ...changes].join(' ');
    $('smoke-check').hidden = false;
    $('s-school').textContent = t('verdict.school', {
      before: number1(s.baselineExposure / s.totalStudentHours),
      after: number1(s.finalExposure / s.totalStudentHours),
    }) + ' ' + t(changes.length ? 'verdict.printChange' : 'verdict.printStable');

    if (!plan.scenario.allowBoxKits) {
      const kits = Core.planCampus({ ...plan.scenario, allowBoxKits: true }).summary;
      if (kits.interventionTotals.boxUnits) {
        $('kit-comparison').textContent = t('scenario.kitComparison', {
          rooms: integer(kits.fundedRooms), total: integer(s.rows.length),
          before: number1(s.exposureReductionPct), after: number1(kits.exposureReductionPct),
        });
        $('kit-comparison').hidden = false;
      }
    }
  }

  function money2(value) {
    return new Intl.NumberFormat(lang === 'es' ? 'es-US' : 'en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  }

  function renderLifecycle(plan) {
    const copy = $('lifecycle-copy');
    const costCase = plan.scenario.costCase;
    const hepa = Core.lifecycleCost5Year('hepa', costCase);
    const box = Core.lifecycleCost5Year('box', costCase);
    copy.textContent = t('lifecycle.line', {
      hepaUpfront: money(hepa.firstYear),
      hepaAnnual: money(hepa.annual),
      hepaTotal: money(hepa.fiveYear),
      hepaPerCfm: money2(hepa.perCfm),
      boxUpfront: money(box.firstYear),
      boxAnnual: money(box.annual),
      boxTotal: money(box.fiveYear),
      boxPerCfm: money2(box.perCfm),
      costCase: t(`cost.${costCase}`),
    });
  }

  function renderPrint(plan) {
    const s = plan.summary;
    const date = new Date().toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    $('s-date').textContent = t('print.date', { date });
    const inputPm = Core.sanitizePm25(plan.scenario.outdoorPm25).value;
    const truncatedPm = plan.outdoor.concentration || 0;
    const outdoorVars = {
      pm: number1(truncatedPm),
      input: flexibleNumber(inputPm),
      aqiPm: number1(truncatedPm),
      aqi: plan.outdoor.beyondIndex ? '500+' : plan.outdoor.aqi,
      category: t(`category.${plan.outdoor.key}`),
    };
    $('s-outdoor').textContent = t(Math.abs(inputPm - truncatedPm) > 1e-9 ? 'print.outdoorDetail' : 'print.outdoorSame', outdoorVars);
    $('s-budget').textContent = [
      t('print.budgetLine', {
        spent: money(s.spent),
        budget: money(plan.scenario.budget),
        costCase: t(`cost.${plan.scenario.costCase}`),
        rooms: integer(s.fundedRooms),
      }),
      printRemainder(s),
    ].filter(Boolean).join(' ');
    const coverageStuck = Math.abs(s.finalCoveragePct - s.baselineCoveragePct) < 0.0001 && s.finalCoveragePct < 100;
    const coverageKey = s.totalStudentHours === 0 ? 'print.coverageLineNone' : (coverageStuck ? 'print.coverageLineStuck' : 'print.coverageLine');
    $('s-coverage').textContent = t(coverageKey, {
      before: number1(s.baselineCoveragePct),
      after: number1(s.finalCoveragePct),
    });
    $('s-exposure').textContent = t('print.exposureLine', {
      pct: number1(s.exposureReductionPct),
      benefit: integer(Math.round(s.thresholdBenefit)),
    });
    $('s-impact').textContent = impactCopy(s.fundedImpact);
    const body = $('s-plan-body');
    body.textContent = '';
    const funded = s.rows.filter((row) => row.cost > 0).sort((a, b) => a.rank - b.rank);
    if (funded.length > COMPACT_PLAN_ROWS) $('sheet').setAttribute('data-plan', 'compact');
    else $('sheet').removeAttribute('data-plan');
    if (!funded.length) {
      clearAndAppendTextRow(body, 5, t('print.none'));
    } else {
      for (const row of funded) {
        const tr = document.createElement('tr');
        const detail = `${row.room.name} (${t('print.roomLine', { students: integer(row.room.students), hours: number1(row.room.occupiedHours) })})`;
        const cells = [String(row.rank), detail, formatAction(row.action), money(row.cost)];
        for (const text of cells) {
          const td = document.createElement('td');
          td.textContent = text;
          tr.appendChild(td);
        }
        const finalTd = document.createElement('td');
        finalTd.append(targetFinalValue(row) + ',', document.createElement('br'), t(row.targetMet ? 'targetMet' : 'targetMissed'));
        tr.appendChild(finalTd);
        body.appendChild(tr);
      }
    }
    $('s-cost-range').textContent = costRangeCopy(s, plan.scenario.budget, 'print.costsLine');
    renderPrintCurveRows(plan);
    renderPrintStress(plan);
  }

  /* Compact print line summarizing the smoke escalation stress-test and the
     high-sensitivity equity check on the one-page proposal. */
  function renderPrintStress(plan) {
    const section = $('s-stress-section');
    const stressLine = $('s-stress-line');
    const equityLine = $('s-equity-line');
    if (!section || !stressLine || !equityLine) return;
    stressLine.textContent = '';
    equityLine.textContent = '';
    if (!plan.inputValid || !plan.summary || !StressTest) {
      section.hidden = true;
      return;
    }
    const stress = StressTest.computeSmokeEscalation(plan);
    const equity = StressTest.computeEquityCheck(plan);
    if (!stress.tiers.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    const top = stress.tiers[stress.tiers.length - 1];
    stressLine.textContent = t('stress.printLine', {
      funded: number1(top.fundedMeanPm25),
      baseline: number1(top.baselineMeanPm25),
      hoursGood: integer(Math.round(top.fundedHoursAtGood)),
    });
    if (!equity.inputValid || !equity.rooms.length) {
      equityLine.textContent = t('equity.printNone');
    } else if (equity.unfundedCount === 0) {
      equityLine.textContent = t('equity.printAllFunded', { total: integer(equity.rooms.length) });
    } else {
      equityLine.textContent = t('equity.printLine', {
        unfunded: integer(equity.unfundedCount),
        total: integer(equity.rooms.length),
      });
    }
  }

  /* Compact print row comparing a few key budget milestones so a reviewer sees
     the sensitivity curve summary on the one-page proposal. */
  function renderPrintCurveRows(plan) {
    const host = $('s-curve-rows');
    const section = $('s-curve-section');
    if (!host || !section) return;
    host.textContent = '';
    if (!plan.inputValid || !plan.summary || !BudgetCurve) {
      section.hidden = true;
      return;
    }
    const data = curveData;
    if (!data || !data.points.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    /* Pick up to two representative stops so the compact twelve-room sheet
       still fits on one page: the active budget and the cap. */
    const picks = new Set();
    picks.add(plan.scenario.budget);
    picks.add(data.points[data.points.length - 1].budget);
    const chosen = data.points.filter((p) => picks.has(p.budget)).slice(0, 2);
    for (const pt of chosen) {
      const p = document.createElement('p');
      p.className = 'sheet-curve-row';
      p.textContent = t('curve.printRow', {
        budget: money(pt.budget),
        rooms: integer(pt.fundedRooms),
        reduction: number1(pt.exposureReductionPct),
      });
      host.appendChild(p);
    }
  }

  function persist() {
    const payload = { lang, scenario: Core.serializeScenario(currentPlan.scenario) };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* local storage can be unavailable in strict privacy modes */
    }
    clearTimeout(hashTimer);
    hashTimer = setTimeout(() => {
      try {
        const encoded = Core.encodeScenarioHash(payload.scenario, payload.lang);
        if (location.hash.slice(1) !== encoded) history.replaceState(null, '', `#${encoded}`);
      } catch {
        /* a file URL or privacy mode can reject hash rewriting */
      }
    }, 180);
  }

  function renderValidation(plan, budgetOk) {
    const pmValid = plan.inputValid;
    $('pm-error').hidden = pmValid;
    $('pm-number').setAttribute('aria-invalid', pmValid ? 'false' : 'true');
    $('pm-slider').setAttribute('aria-invalid', pmValid ? 'false' : 'true');
    if (pmValid) {
      $('pm-number').removeAttribute('aria-describedby');
      $('pm-slider').removeAttribute('aria-describedby');
    } else {
      $('pm-number').setAttribute('aria-describedby', 'pm-error');
      $('pm-slider').setAttribute('aria-describedby', 'pm-error');
    }
    const budgetWarning = budgetOk ? shareLinkBudgetWarning : false;
    $('budget-error').hidden = budgetOk && !budgetWarning;
    if (budgetWarning) {
      $('budget-error').textContent = budgetWarning.kind === 'adjusted'
        ? t('error.budgetShareLinkAdjusted', { amount: money(budgetWarning.value) })
        : t('error.budgetShareLink');
    } else {
      $('budget-error').textContent = t('error.budget');
    }
    $('budget-input').setAttribute('aria-invalid', budgetOk && !budgetWarning ? 'false' : 'true');
    if (budgetOk && !budgetWarning) $('budget-input').removeAttribute('aria-describedby');
    else $('budget-input').setAttribute('aria-describedby', 'budget-error');
  }

  function renderAll(options) {
    const opts = options || {};
    applyStaticI18n();
    renderRoomRows();
    if (opts.syncControls !== false) syncControls();
    else syncPresetControls();
    const budgetOk = validBudget(scenario.budget);
    currentPlan = Core.planCampus(scenario, shareRoomNameFallback);
    renderValidation(currentPlan, budgetOk);
    renderAqi(currentPlan);
    const valid = currentPlan.inputValid && budgetOk;
    $('results-invalid').hidden = valid;
    $('results-content').hidden = !valid;
    $('print-btn').disabled = !valid;
    $('csv-btn').disabled = !valid;
    if (valid) $('sheet').removeAttribute('data-invalid');
    else $('sheet').setAttribute('data-invalid', 'true');
    updateRoomValidation();
    updateRoomLimit();
    if (!valid) {
      // Never present or share a sanitized fallback as an approved grant amount.
      clearTimeout(hashTimer);
      currentPlan = { inputValid: false, summary: null };
      const statusText = t('status.invalid');
      $('status').textContent = statusText;
      announceStatus(statusText);
      renderVerdict(currentPlan);
      renderBudgetCurve(currentPlan);
      renderStressTest(currentPlan);
      smokeDayData = null;
      renderMemoBuilder(currentPlan);
      renderTcoPanel(currentPlan);
      renderEquitySensitivity(currentPlan);
      renderFundingExplorer(currentPlan);
      return;
    }
    renderVerdict(currentPlan);
    renderSummary(currentPlan);
    renderImpact(currentPlan.summary);
    renderLifecycle(currentPlan);
    renderAllocationChart(currentPlan.summary);
    renderRoi(currentPlan.summary);
    renderBudgetCurve(currentPlan);
    renderStressTest(currentPlan);
    renderSmokeDay(currentPlan);
    renderMemoBuilder(currentPlan);
    renderPlanTable(currentPlan.summary);
    renderNext(currentPlan.summary);
    renderTarget(currentPlan);
    renderTcoPanel(currentPlan);
    renderEquitySensitivity(currentPlan);
    renderFundingExplorer(currentPlan);
    renderPrint(currentPlan);
    persist();
  }

  function canReplaceRooms(next) {
    const rooms = JSON.stringify(Core.sanitizeScenario(scenario).rooms);
    return rooms === JSON.stringify(Core.sanitizeScenario(presetScenario('wildfire')).rooms)
      || rooms === JSON.stringify(Core.sanitizeScenario(next).rooms)
      || window.confirm(t('preset.replace'));
  }

  function applyPreset(id) {
    const next = presetScenario(id);
    if (!canReplaceRooms(next)) {
      syncPresetControls();
      return;
    }
    $('link-error').hidden = true;
    shareLinkBudgetWarning = false;
    scenario = next;
    roomRowsKey = '';
    renderNow({ syncControls: true });
  }

  function downloadCsv() {
    flushScheduledRender();
    if (!currentPlan || !currentPlan.inputValid || !validBudget(scenario.budget)) return;
    const csv = Core.buildPlanCsv(currentPlan);
    if (!csv) return;
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'school-air-budget-plan.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function bindEvents() {
    document.querySelector('.skip').addEventListener('click', (event) => {
      event.preventDefault();
      const target = $('results');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    $('print-btn').addEventListener('click', () => {
      flushScheduledRender();
      if (!$('print-btn').disabled) window.print();
    });
    $('csv-btn').addEventListener('click', downloadCsv);
    $('memo-copy-btn').addEventListener('click', copyMemoToClipboard);
    $('memo-csv-btn').addEventListener('click', downloadProcurementCsv);
    for (const input of document.querySelectorAll('input[name="smokeday"]')) {
      input.addEventListener('change', (event) => {
        flushScheduledRender();
        smokeDayKey = event.target.value;
        renderSmokeDay(currentPlan);
        renderMemoBuilder(currentPlan);
        announceSmokeDay();
      });
    }
    $('smoke-day-room').addEventListener('change', (event) => {
      smokeDayRoom = scenario.rooms[Number(event.target.value)] || null;
      drawSmokeDayChart(smokeDayData);
    });
    $('smoke-day-memo').addEventListener('change', (event) => {
      smokeDayInMemo = event.target.checked;
      flushScheduledRender();
      renderMemoBuilder(currentPlan);
      $('memo-status').textContent = t(smokeDayInMemo ? 'smokeDay.memoAdded' : 'smokeDay.memoRemoved');
    });
    $('equity-sens-weight').addEventListener('input', (event) => {
      const raw = Number(event.target.value);
      equitySensWeight = Number.isFinite(raw) ? Math.min(5, Math.max(1, raw)) : 2.0;
      if (currentPlan) renderEquitySensitivity(currentPlan);
    });
    $('funding-extra').addEventListener('input', () => {
      if (currentPlan) renderFundingExplorer(currentPlan);
    });
    $('funding-apply-btn').addEventListener('click', () => {
      flushScheduledRender();
      if (currentPlan) renderFundingExplorer(currentPlan);
    });
    $('lang-toggle').addEventListener('click', () => {
      lang = lang === 'en' ? 'es' : 'en';
      localizeDefaultRoomNames();
      roomRowsKey = '';
      renderNow({ syncControls: false });
    });

    $('pm-number').addEventListener('input', (event) => {
      scenario.outdoorPm25 = event.target.value;
      const pm = Core.sanitizePm25(event.target.value);
      if (pm.valid) $('pm-slider').value = String(pm.value);
      syncPresetControls();
      scheduleRenderAll({ syncControls: false });
    });
    $('pm-slider').addEventListener('input', (event) => {
      scenario.outdoorPm25 = event.target.value;
      $('pm-number').value = event.target.value;
      syncPresetControls();
      scheduleRenderAll({ syncControls: false });
    });
    $('budget-input').addEventListener('input', (event) => {
      shareLinkBudgetWarning = false;
      scenario.budget = event.target.value;
      syncPresetControls();
      scheduleRenderAll({ syncControls: false });
    });
    for (const input of document.querySelectorAll('input[name="costcase"]')) {
      input.addEventListener('change', (event) => {
        scenario.costCase = event.target.value;
        renderNow({ syncControls: false });
      });
    }
    $('box-toggle').addEventListener('change', (event) => {
      scenario.allowBoxKits = event.target.checked;
      renderNow({ syncControls: false });
    });
    for (const input of document.querySelectorAll('input[name="preset"]')) {
      input.addEventListener('change', (event) => {
        // Custom is a label for inputs that match no preset, so selecting it while a
        // preset is still loaded restores the radio that describes the loaded scenario.
        if (event.target.value !== 'custom') applyPreset(event.target.value);
        else syncPresetControls();
      });
    }
    $('add-room-btn').addEventListener('click', () => {
      if (scenario.rooms.length >= Core.MAX_ROOMS) {
        announceRoomLimit();
        return;
      }
      const preset = Core.ROOM_TYPES.classroom;
      scenario.rooms.push({
        name: defaultRoomName(scenario.rooms.length + 1),
        type: 'classroom',
        areaSqFt: preset.areaSqFt,
        ceilingFt: preset.ceilingFt,
        students: preset.students,
        occupiedHours: preset.occupiedHours,
        filtration: 'merv8',
      });
      roomRowsKey = '';
      renderNow({ syncControls: false });
    });
    $('rooms-body').addEventListener('input', (event) => {
      const el = event.target;
      if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) return;
      const index = Number(el.dataset.roomIndex);
      const field = el.dataset.roomField;
      if (!Number.isInteger(index) || !field) return;
      setRoomField(index, field, el.value);
      if (field === 'name') {
        scenario.rooms[index].customName = Boolean(el.value.trim());
        const row = el.closest('tr');
        const remove = row ? row.querySelector('[data-remove-index]') : null;
        if (remove) remove.setAttribute('aria-label', t('aria.removeRoom', { room: el.value.trim() || defaultRoomName(index + 1) }));
      }
      syncPresetControls();
      scheduleRenderAll({ syncControls: false });
    });
    $('rooms-body').addEventListener('change', (event) => {
      const el = event.target;
      if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) return;
      const index = Number(el.dataset.roomIndex);
      const field = el.dataset.roomField;
      if (!Number.isInteger(index) || !field || !scenario.rooms[index]) return;
      if (el instanceof HTMLSelectElement) {
        setRoomField(index, field, el.value);
        renderNow({ syncControls: false });
        return;
      }
      if (el.type !== 'number') return;
      const clean = Core.sanitizeRoom(scenario.rooms[index], index, defaultRoomName(index + 1));
      if (Object.prototype.hasOwnProperty.call(clean, field)) {
        scenario.rooms[index][field] = clean[field];
        el.value = String(clean[field]);
      }
      renderNow({ syncControls: false });
    });
    $('rooms-body').addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('[data-remove-index]') : null;
      if (!button) return;
      const index = Number(button.getAttribute('data-remove-index'));
      if (!Number.isInteger(index) || scenario.rooms.length <= 1) return;
      scenario.rooms.splice(index, 1);
      roomRowsKey = '';
      renderNow({ syncControls: false });
      const removeButtons = [...document.querySelectorAll('[data-remove-index]')];
      const nextFocus = removeButtons[Math.min(index, removeButtons.length - 1)];
      if (nextFocus && !nextFocus.disabled) nextFocus.focus();
      else $('add-room-btn').focus();
    });
    /* Curve chart dot inspection: click or keyboard focus on a dot announces the
       exact rooms funded, coverage and marginal ROI for that budget step. */
    $('curve-chart').addEventListener('click', (event) => {
      const dot = event.target instanceof Element ? event.target.closest('[data-curve-index]') : null;
      if (!dot || !curveData) return;
      const idx = Number(dot.getAttribute('data-curve-index'));
      if (!Number.isInteger(idx) || idx < 0 || idx >= curveData.points.length) return;
      curveFocusIndex = idx;
      $('curve-readout').textContent = curvePointAria(curveData.points[idx], idx, curveData.points);
    });
    $('curve-chart').addEventListener('keydown', (event) => {
      const dot = event.target instanceof Element ? event.target.closest('[data-curve-index]') : null;
      if (!dot || !curveData) return;
      const idx = Number(dot.getAttribute('data-curve-index'));
      if (!Number.isInteger(idx)) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        curveFocusIndex = idx;
        $('curve-readout').textContent = curvePointAria(curveData.points[idx], idx, curveData.points);
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        const next = Math.min(curveData.points.length - 1, idx + 1);
        const nextDot = $('curve-chart').querySelector(`[data-curve-index="${next}"]`);
        if (nextDot) nextDot.focus();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        const prev = Math.max(0, idx - 1);
        const prevDot = $('curve-chart').querySelector(`[data-curve-index="${prev}"]`);
        if (prevDot) prevDot.focus();
      }
    });
    $('curve-chart').addEventListener('focusin', (event) => {
      const dot = event.target instanceof Element ? event.target.closest('[data-curve-index]') : null;
      if (!dot || !curveData) return;
      const idx = Number(dot.getAttribute('data-curve-index'));
      if (!Number.isInteger(idx) || idx < 0 || idx >= curveData.points.length) return;
      curveFocusIndex = idx;
      $('curve-readout').textContent = curvePointAria(curveData.points[idx], idx, curveData.points);
    });

    let resizeTimer = 0;
    window.addEventListener('beforeprint', flushScheduledRender);
    window.addEventListener('pagehide', flushScheduledRender);
    window.addEventListener('hashchange', () => {
      // A share link pasted into a tab that already shows the app changes only the
      // fragment, so it is read back here instead of waiting for a reload.
      const decoded = Core.decodeScenarioHash(location.hash, shareRoomNameFallback);
      $('link-error').hidden = !decoded.tooManyRooms;
      if (decoded.tooManyRooms || (decoded.scenario && !canReplaceRooms(decoded.scenario))) {
        renderNow({ syncControls: false });
        return;
      }
      if (!decoded.scenario && !decoded.lang) return;
      if (decoded.lang) lang = decoded.lang;
      shareLinkBudgetWarning = decoded.budgetWarning || false;
      if (decoded.scenario) scenario = decoded.scenario;
      localizeDefaultRoomNames();
      roomRowsKey = '';
      renderNow({ syncControls: true });
    });
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (currentPlan && currentPlan.inputValid && currentPlan.summary) {
          renderAllocationChart(currentPlan.summary);
          if (curveData && curveData.points.length) drawCurveChart(curveData, scenario.budget);
          if (stressData && stressData.tiers.length) drawStressChart(stressData);
          if (smokeDayData && smokeDayData.group) drawSmokeDayChart(smokeDayData);
        }
      }, 120);
    });
  }

  function loadInitialState() {
    const decoded = Core.decodeScenarioHash(location.hash, shareRoomNameFallback);
    $('link-error').hidden = !decoded.tooManyRooms;
    if (decoded.lang) lang = decoded.lang;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!decoded.lang && parsed && parsed.lang) lang = I18n.normalizeLang(parsed.lang);
        if (parsed && parsed.scenario) scenario = Core.sanitizeScenario(parsed.scenario, shareRoomNameFallback);
      }
    } catch {
      scenario = Core.defaultScenario();
    }
    if (decoded.scenario) localizeDefaultRoomNames();
    if (decoded.scenario && canReplaceRooms(decoded.scenario)) {
      scenario = decoded.scenario;
      shareLinkBudgetWarning = decoded.budgetWarning || false;
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('sw.js').catch(() => {
      /* offline caching is an enhancement, never a blocker */
    });
  }

  function init() {
    if (!Core || !I18n || !BudgetCurve || !StressTest || !SmokeDay || !MemoBuilder || !TcoPanel || !EquitySensitivity || !FundingExplorer) return;
    loadInitialState();
    localizeDefaultRoomNames();
    bindEvents();
    renderAll({ syncControls: true });
    registerServiceWorker();
    document.body.dataset.ready = 'true';
  }

  init();
}());
