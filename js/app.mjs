/**
 * DOM wiring. All text goes in through textContent or SVG text nodes; no HTML string parsing anywhere.
 */

import { outdoorDecision, pm25ToAqi, sliderToPm25, pm25ToSlider, CATEGORY_KEYS, sanitizePm25, formatPm25PlainDecimal } from './epa-aqi.mjs';
import { planClassroom, sanitizeInputs, ROOM_TYPES, CLEANER_TYPES, TARGET_INDOOR_PM25, LIMITS, meetsTargets } from './box-model.mjs';
import { t, normalizeLang, formatNumber, formatMoney, formatDate, formatStudentCount } from './i18n.mjs';
import { PRESETS, DEMO_PRESET, START_PRESET, presetFor, encodeHash, decodeHash } from './state.mjs';
import { runSelfTest } from './self-check.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const STORE_LANG = 'saap.lang';
const STORE_STATE = 'saap.state';

const $ = (id) => document.getElementById(id);

function storeGet(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function storeSet(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* storage blocked: the hash still carries state */ }
}

const HASH_WRITE_INTERVAL_MS = 500;
const app = {
  lang: 'en',
  inputs: { ...PRESETS[START_PRESET] },
  statusTimer: 0,
  hashTimer: 0,
  pendingHash: null,
  lastHashWriteAt: 0,
  judgeDemoRan: false,
};

function initialState() {
  const fromHash = decodeHash(window.location.hash);
  let lang = fromHash.lang;
  if (!lang) {
    const stored = storeGet(STORE_LANG);
    lang = stored === 'es' || stored === 'en' ? stored : 'en';
  }
  let inputs = fromHash.state;
  if (!fromHash.hasState) {
    const stored = storeGet(STORE_STATE);
    inputs = stored ? decodeHash(stored).state : sanitizeInputs(PRESETS[START_PRESET]);
  }
  app.lang = normalizeLang(lang);
  app.inputs = sanitizeInputs(inputs);
}

function currentHash() {
  return window.location.hash.replace(/^#/, '');
}

function writeHash(hash) {
  app.lastHashWriteAt = performance.now();
  try { window.history.replaceState(null, '', `#${hash}`); } catch { /* sandboxed frame */ }
}

function persistHash(hash) {
  if (currentHash() === hash) {
    app.pendingHash = null;
    window.clearTimeout(app.hashTimer);
    app.hashTimer = 0;
    return;
  }
  const elapsed = performance.now() - app.lastHashWriteAt;
  if (!app.lastHashWriteAt || elapsed >= HASH_WRITE_INTERVAL_MS) {
    writeHash(hash);
    return;
  }
  app.pendingHash = hash;
  if (app.hashTimer) return;
  app.hashTimer = window.setTimeout(() => {
    app.hashTimer = 0;
    const next = app.pendingHash;
    app.pendingHash = null;
    if (next && currentHash() !== next) writeHash(next);
  }, HASH_WRITE_INTERVAL_MS - elapsed);
}

function pm25IsValid() {
  return sanitizePm25(app.inputs.outdoorPm25).valid;
}

/* ---------- language ---------- */

function renderSelfTestSummary() {
  const out = $('selftest-out');
  if (!out.dataset.total) return;
  out.textContent = t(app.lang, 'selftest.result', { pass: out.dataset.pass, total: out.dataset.total });
}

function applyLang() {
  const L = app.lang;
  document.documentElement.lang = L;
  document.title = t(L, 'app.title');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(L, el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(L, el.dataset.i18nAria));
  for (const el of document.querySelectorAll('.cadr')) el.textContent = t(L, 'cleaner.cadr', { cfm: el.dataset.cadr });
  $('lang-toggle').setAttribute('lang', L === 'en' ? 'es' : 'en');
  renderSelfTestSummary();
}

/* ---------- controls ---------- */

function setRadio(name, value) {
  for (const r of document.querySelectorAll(`input[name="${name}"]`)) r.checked = r.value === value;
}

function syncControls(skipId) {
  const s = app.inputs;
  if (skipId !== 'pm-number') {
    const plainPm = formatPm25PlainDecimal(s.outdoorPm25);
    $('pm-number').value = plainPm === null ? String(s.outdoorPm25) : plainPm;
  }
  if (skipId !== 'pm-slider') $('pm-slider').value = String(Math.round(pm25ToSlider(s.outdoorPm25)));
  if (skipId !== 'area') $('area').value = String(s.areaSqFt);
  if (skipId !== 'ceiling') $('ceiling').value = String(s.ceilingFt);
  if (skipId !== 'students') $('students').value = String(s.students);
  if (skipId !== 'count') $('count').value = String(s.cleanerCount);
  setRadio('room', s.roomType);
  setRadio('cleaner', s.cleanerType);
  setRadio('preset', presetFor(s));
  $('count-dec').disabled = s.cleanerCount <= LIMITS.cleanerCount.min;
  $('count-inc').disabled = s.cleanerCount >= LIMITS.cleanerCount.max;
}

function update(patch, skipId) {
  app.inputs = sanitizeInputs({ ...app.inputs, ...patch });
  syncControls(skipId);
  render();
}

function parseField(el) {
  const raw = el.value.trim();
  if (raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function bindNumber(id, field) {
  const el = $(id);
  el.addEventListener('input', () => {
    if (field === 'outdoorPm25') {
      update({ [field]: el.value }, id);
      return;
    }
    const n = parseField(el);
    if (n !== null) update({ [field]: n }, id);
  });
  el.addEventListener('change', () => {
    if (field === 'outdoorPm25') {
      update({ [field]: el.value });
      return;
    }
    const n = parseField(el);
    update(n === null ? {} : { [field]: n });
  });
}

function bindControls() {
  bindNumber('pm-number', 'outdoorPm25');
  bindNumber('area', 'areaSqFt');
  bindNumber('ceiling', 'ceilingFt');
  bindNumber('students', 'students');
  bindNumber('count', 'cleanerCount');

  $('pm-slider').addEventListener('input', (e) => update({ outdoorPm25: sliderToPm25(e.target.value) }, 'pm-slider'));

  for (const r of document.querySelectorAll('input[name="room"]')) {
    r.addEventListener('change', () => {
      const room = ROOM_TYPES[r.value];
      if (!room) return;
      update({ roomType: room.id, areaSqFt: room.areaSqFt, ceilingFt: room.ceilingFt, students: room.students });
    });
  }
  for (const r of document.querySelectorAll('input[name="cleaner"]')) {
    r.addEventListener('change', () => { if (CLEANER_TYPES[r.value]) update({ cleanerType: r.value }); });
  }
  for (const r of document.querySelectorAll('input[name="preset"]')) {
    r.addEventListener('change', () => {
      if (PRESETS[r.value]) update({ ...PRESETS[r.value] });
      else $('pm-number').focus();
    });
  }
  $('count-dec').addEventListener('click', () => update({ cleanerCount: app.inputs.cleanerCount - 1 }));
  $('count-inc').addEventListener('click', () => update({ cleanerCount: app.inputs.cleanerCount + 1 }));

  $('demo-btn').addEventListener('click', runDemo);
  $('judge-demo-btn').addEventListener('click', runJudgeDemo);
  $('print-btn').addEventListener('click', () => { renderSheet(planClassroom(app.inputs)); window.print(); });
  $('lang-toggle').addEventListener('click', () => {
    app.lang = app.lang === 'en' ? 'es' : 'en';
    applyLang();
    render();
  });
  $('selftest-btn').addEventListener('click', () => {
    const r = runSelfTest();
    const out = $('selftest-out');
    out.dataset.pass = String(r.pass);
    out.dataset.total = String(r.total);
    renderSelfTestSummary();
  });
  window.addEventListener('hashchange', () => {
    const d = decodeHash(window.location.hash);
    if (d.lang && d.lang !== app.lang) { app.lang = d.lang; applyLang(); }
    if (d.hasState) app.inputs = d.state;
    syncControls();
    render();
  });
}

function focusOutdoorResult() {
  const heading = $('out1-title');
  heading.focus({ preventScroll: true });
  const rect = heading.getBoundingClientRect();
  if (rect.top < 0 || rect.top > window.innerHeight * 0.5) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    heading.closest('article').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }
}

function runDemo() {
  update({ ...PRESETS[DEMO_PRESET] });
  focusOutdoorResult();
}

function runJudgeDemo() {
  app.judgeDemoRan = true;
  update({ ...PRESETS[DEMO_PRESET] });
  focusOutdoorResult();
}

/* ---------- rendering ---------- */

function setCat(el, key) {
  for (const k of CATEGORY_KEYS) el.classList.remove(`cat-${k}`);
  if (key) el.classList.add(`cat-${key}`);
}

function catName(lang, aqi) {
  return aqi.inputValid ? t(lang, `category.${aqi.key}`) : t(lang, 'invalid.category');
}

function setHidden(id, hidden) {
  $(id).hidden = hidden;
}

function renderPmValidation(L, valid) {
  const err = $('pm-error');
  err.hidden = valid;
  err.textContent = valid ? '' : t(L, 'in.pm.error');
  for (const id of ['pm-number', 'pm-slider']) {
    const el = $(id);
    el.setAttribute('aria-invalid', valid ? 'false' : 'true');
    if (valid) el.removeAttribute('aria-describedby');
    else el.setAttribute('aria-describedby', 'pm-error');
  }
}

function renderOutdoor(L, dec, valid) {
  const block = $('aqi-block');
  setCat(block, valid ? dec.key : null);
  setCat($('pm-cat'), valid ? dec.key : null);
  block.classList.toggle('cat-invalid', !valid);
  $('pm-cat').classList.toggle('invalid', !valid);
  const bars = $('aqi-meter').children;

  if (!valid) {
    $('pm-cat').textContent = t(L, 'in.pm.errorShort');
    $('aqi-value').textContent = '?';
    $('aqi-cat').textContent = t(L, 'invalid.category');
    $('aqi-pm').textContent = t(L, 'in.pm.error');
    for (const bar of bars) bar.classList.remove('on');
    $('aqi-meter').dataset.level = '-1';
    $('decision-headline').textContent = t(L, 'invalid.headline');
    $('g-general').textContent = '';
    $('g-sensitive').textContent = '';
    $('g-athletics').textContent = '';
    setHidden('guidance-list', true);
    $('pm-slider').setAttribute('aria-valuetext', t(L, 'in.pm.errorShort'));
    return;
  }

  $('pm-cat').textContent = catName(L, dec);
  $('aqi-value').textContent = dec.beyondIndex ? '500+' : String(dec.aqi);
  $('aqi-cat').textContent = catName(L, dec);
  $('aqi-pm').textContent = dec.beyondIndex
    ? `${formatNumber(L, dec.pm25)} ${t(L, 'unit.pm')}. ${t(L, 'out1.beyond')}`
    : `PM2.5 ${formatNumber(L, dec.pm25)} ${t(L, 'unit.pm')}`;
  for (let i = 0; i < bars.length; i += 1) bars[i].classList.toggle('on', i <= dec.level);
  $('aqi-meter').dataset.level = String(dec.level);
  $('decision-headline').textContent = t(L, dec.headlineKey);
  $('g-general').textContent = t(L, dec.generalKey);
  $('g-sensitive').textContent = t(L, dec.sensitiveKey);
  $('g-athletics').textContent = t(L, dec.athleticsKey);
  setHidden('guidance-list', false);
  $('pm-slider').setAttribute('aria-valuetext', `${formatNumber(L, dec.pm25)} ${t(L, 'unit.pm')}, ${catName(L, dec)}`);
}

function targetLabelKey(roomState) {
  if (roomState.indoorPm25 > TARGET_INDOOR_PM25) return 'out2.targetAbove';
  return meetsTargets(roomState) ? 'out2.targetMet' : 'out2.targetMiss';
}

function chartDescription(plan, L) {
  const off = formatNumber(L, plan.baseline.indoorPm25);
  if (plan.flatReason === 'no_cleaners') return t(L, 'out2.chartDescFlatNoCleaners', { off });
  if (plan.flatReason === 'zero_outdoor') return t(L, 'out2.chartDescFlatZeroOutdoor', { off });
  return t(L, 'out2.chartDescDrop', {
    off,
    end: formatNumber(L, plan.endpointPm25),
    steady: formatNumber(L, plan.withCleaners.indoorPm25),
  });
}

function renderIndoor(L, plan) {
  setHidden('indoor-invalid', true);
  $('indoor-invalid').textContent = '';
  for (const id of ['indoor-compare', 'in-delta', 'ach-line', 'chart-fig', 'in-t90']) setHidden(id, false);

  const off = plan.baseline;
  const on = plan.withCleaners;
  $('in-off').textContent = formatNumber(L, off.indoorPm25);
  $('in-on').textContent = formatNumber(L, on.indoorPm25);
  $('in-off-cat').textContent = t(L, targetLabelKey(off));
  $('in-on-cat').textContent = t(L, targetLabelKey(on));
  if (plan.flatReason === 'no_cleaners') $('in-delta').textContent = t(L, 'out2.flatNoCleaners');
  else if (plan.flatReason === 'zero_outdoor') $('in-delta').textContent = t(L, 'out2.flatZeroOutdoor');
  else $('in-delta').textContent = t(L, 'out2.reduction', { pct: formatNumber(L, plan.reductionPct, 0) });
  $('ach-base').textContent = formatNumber(L, off.cleanAch);
  $('ach-on').textContent = formatNumber(L, on.cleanAch);
  $('ach-gain').textContent = `(${t(L, 'out2.gain', { gain: formatNumber(L, plan.eachGain) })})`;
  $('in-t90').textContent = plan.minutesTo90 !== null ? t(L, 'out2.t90', { min: formatNumber(L, plan.minutesTo90, 0) }) : '';
  const chart = $('chart');
  chart.replaceChildren(buildChart(plan, L));
  $('chart-cap').textContent = `${t(L, 'out2.chartTitle')}. ${chartDescription(plan, L)}`;
}

function renderBudget(L, plan) {
  setHidden('budget-invalid', true);
  $('budget-invalid').textContent = '';
  for (const id of ['rec-block', 'target-line', 'cost-table', 'current-setup', 'cost-basis']) setHidden(id, false);

  const rec = plan.recommended;
  const typeName = t(L, `cleaner.${app.inputs.cleanerType}`);
  $('rec-value').textContent = rec.capped
    ? t(L, 'out3.noRecommendation')
    : t(L, 'out3.units', { n: rec.count, type: typeName });
  const capped = $('rec-capped');
  capped.hidden = !rec.capped;
  capped.textContent = rec.capped ? t(L, 'out3.capped', { n: rec.count }) : '';
  const b = plan.budget;
  const range = (lo, hi) => t(L, 'out3.range', { low: formatMoney(L, lo), high: formatMoney(L, hi) });
  $('c-upfront').textContent = range(b.upfrontLow, b.upfrontHigh);
  $('c-annual').textContent = range(b.annualLow, b.annualHigh);
  $('c-first').textContent = range(b.firstYearLow, b.firstYearHigh);
  $('c-per').textContent = range(b.perStudentLow, b.perStudentHigh);
  $('current-setup').textContent = t(L, plan.meetsTargetsNow ? 'out3.currentMeets' : 'out3.currentShort', {
    students: formatStudentCount(L, app.inputs.students),
    n: app.inputs.cleanerCount,
    type: typeName,
    ach: formatNumber(L, plan.withCleaners.cleanAch),
  });
}

function renderInvalidOutputs(L) {
  for (const id of ['indoor-invalid', 'budget-invalid']) {
    $(id).textContent = t(L, 'invalid.withheld');
    setHidden(id, false);
  }
  for (const id of ['indoor-compare', 'in-delta', 'ach-line', 'chart-fig', 'in-t90', 'rec-block', 'target-line', 'cost-table', 'current-setup', 'cost-basis']) {
    setHidden(id, true);
  }
  $('chart').replaceChildren();
  $('chart-cap').textContent = t(L, 'invalid.withheld');
}

function renderJudgeProof(plan, dec, valid) {
  const L = app.lang;
  const card = $('judge-proof');
  const out = $('judge-proof-text');
  if (!valid) {
    card.dataset.verdict = 'check';
    out.textContent = t(L, 'judge.invalid');
    return;
  }
  const pass = !plan.recommended.capped && plan.recommended.count !== null && plan.reductionPct >= 50;
  card.dataset.verdict = pass ? 'pass' : 'check';
  const typeName = t(L, `cleaner.${app.inputs.cleanerType}`);
  const units = plan.recommended.capped
    ? t(L, 'out3.noRecommendation')
    : t(L, 'out3.units', { n: plan.recommended.count, type: typeName });
  const upfront = t(L, 'out3.range', {
    low: formatMoney(L, plan.budget.upfrontLow),
    high: formatMoney(L, plan.budget.upfrontHigh),
  });
  out.textContent = t(L, 'judge.proof', {
    verdict: t(L, pass ? 'judge.pass' : 'judge.check'),
    aqi: dec.beyondIndex ? '500+' : String(dec.aqi),
    category: catName(L, dec),
    off: formatNumber(L, plan.baseline.indoorPm25),
    on: formatNumber(L, plan.withCleaners.indoorPm25),
    pct: formatNumber(L, plan.reductionPct, 0),
    units,
    upfront,
  });
}

function render() {
  const L = app.lang;
  const valid = pm25IsValid();
  const plan = planClassroom(app.inputs);
  const dec = outdoorDecision(app.inputs.outdoorPm25);

  renderPmValidation(L, valid);
  renderOutdoor(L, dec, valid);
  if (valid) {
    renderIndoor(L, plan);
    renderBudget(L, plan);
  } else {
    renderInvalidOutputs(L);
  }

  renderSheet(plan);
  if (app.judgeDemoRan) renderJudgeProof(plan, dec, valid);

  // Persist and announce
  const hash = encodeHash(app.inputs, app.lang);
  persistHash(hash);
  storeSet(STORE_LANG, app.lang);
  storeSet(STORE_STATE, hash);
  window.clearTimeout(app.statusTimer);
  app.statusTimer = window.setTimeout(() => {
    $('status').textContent = valid
      ? t(L, 'status.updated', { pm: formatNumber(L, dec.pm25), category: catName(L, dec) })
      : t(L, 'status.invalid');
  }, 700);
  document.body.dataset.ready = 'true';
}

/* ---------- chart ---------- */

function svgEl(name, attrs, text) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function niceMax(v) {
  const target = Math.max(v, TARGET_INDOOR_PM25 * 1.2) * 1.12;
  const steps = [10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500];
  return steps.find((s) => s >= target) || Math.ceil(target / 100) * 100;
}

function buildChart(plan, L) {
  const W = 520; const H = 250;
  const m = { l: 40, r: 170, t: 14, b: 48 };
  const pw = W - m.l - m.r; const ph = H - m.t - m.b;
  const yMax = niceMax(plan.baseline.indoorPm25);
  const x = (min) => m.l + (min / 120) * pw;
  const y = (v) => m.t + ph - (Math.min(v, yMax) / yMax) * ph;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': 'chart-t chart-d', focusable: 'false' });
  svg.appendChild(svgEl('title', { id: 'chart-t' }, t(L, 'out2.chartTitle')));
  svg.appendChild(svgEl('desc', { id: 'chart-d' }, chartDescription(plan, L)));

  for (let i = 0; i <= 4; i += 1) {
    const v = (yMax / 4) * i;
    svg.appendChild(svgEl('line', { class: i === 0 ? 'ln-axis' : 'ln-grid', x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v) }));
    svg.appendChild(svgEl('text', { class: 'tx-axis', x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, formatNumber(L, v, 0)));
  }
  for (const min of [0, 30, 60, 90, 120]) {
    svg.appendChild(svgEl('text', { class: 'tx-axis', x: x(min), y: H - m.b + 18, 'text-anchor': 'middle' }, String(min)));
  }
  svg.appendChild(svgEl('text', { class: 'tx-axis', x: m.l + pw, y: H - 8, 'text-anchor': 'end' }, t(L, 'out2.axisMinutes')));

  const gy = y(TARGET_INDOOR_PM25);
  svg.appendChild(svgEl('line', { class: 'ln-good', x1: m.l, x2: m.l + pw, y1: gy, y2: gy }));

  const pts = plan.curve.map((p) => `${x(p.minute).toFixed(1)},${y(p.pm25).toFixed(1)}`);
  const offY = y(plan.baseline.indoorPm25);
  const endY = y(plan.endpointPm25);
  const hasCleaners = plan.inputs.cleanerCount > 0;
  if (hasCleaners) {
    svg.appendChild(svgEl('polygon', { class: 'area-on', points: `${x(0)},${offY} ${pts.join(' ')} ${x(120)},${offY}` }));
  }
  svg.appendChild(svgEl('line', { class: 'ln-off', x1: x(0), x2: x(120), y1: offY, y2: offY }));
  if (hasCleaners) svg.appendChild(svgEl('polyline', { class: 'ln-on', points: pts.join(' ') }));

  // Direct labels at the right edge, laid out top to bottom so they never overlap.
  const steady = plan.withCleaners.indoorPm25;
  const showSteady = hasCleaners && Math.abs(plan.endpointPm25 - steady) >= 0.05;
  const blocks = [{ kind: 'off', want: offY, h: 34 }];
  if (hasCleaners) blocks.push({ kind: 'on', want: endY, h: showSteady ? 50 : 34 });
  if (gy >= m.t && gy <= m.t + ph) blocks.push({ kind: 'good', want: gy, h: 18 });
  blocks.sort((p, q) => p.want - q.want);
  let floor = 0;
  for (const bk of blocks) { bk.top = Math.max(bk.want - bk.h / 2, floor + 2); floor = bk.top + bk.h; }
  const overflow = floor - (m.t + ph - 2);
  if (overflow > 0) for (const bk of blocks) bk.top -= overflow;
  const lx = W - 12;
  for (const bk of blocks) {
    if (bk.kind === 'good') {
      svg.appendChild(svgEl('text', { class: 'tx-good', x: lx, y: bk.top + 14, 'text-anchor': 'end' }, t(L, 'out2.targetLine')));
      continue;
    }
    const v = bk.kind === 'off' ? plan.baseline.indoorPm25 : plan.endpointPm25;
    svg.appendChild(svgEl('text', { class: 'tx-lbl', x: lx, y: bk.top + 14, 'text-anchor': 'end' }, t(L, bk.kind === 'off' ? 'out2.chartOff' : 'out2.chartOn')));
    svg.appendChild(svgEl('text', { class: 'tx-axis', x: lx, y: bk.top + 31, 'text-anchor': 'end' }, `${formatNumber(L, v)} ${t(L, 'unit.pm')}`));
    if (bk.kind === 'on' && showSteady) {
      svg.appendChild(svgEl('text', { class: 'tx-axis', x: lx, y: bk.top + 46, 'text-anchor': 'end' }, t(L, 'out2.chartSteady', { v: `${formatNumber(L, steady)} ${t(L, 'unit.pm')}` })));
    }
  }
  return svg;
}

/* ---------- print sheet ---------- */

function setText(id, text) { $(id).textContent = text; }

function renderSheet(plan) {
  const L = app.lang;
  const s = app.inputs;
  const valid = plan.inputValid;
  const dec = outdoorDecision(s.outdoorPm25);
  const typeName = t(L, `cleaner.${s.cleanerType}`);
  const rec = plan.recommended;
  setText('s-title', t(L, 'sheet.title'));
  setText('s-date-l', t(L, 'sheet.date'));
  setText('s-date', formatDate(L, new Date()));
  setText('s-scen-l', t(L, 'sheet.scenario'));
  setText('s-scen', t(L, `preset.${presetFor(s)}`));
  setText('s-inputs-l', t(L, 'sheet.inputs'));
  const pmText = valid ? `${formatNumber(L, dec.pm25)} ${t(L, 'unit.pm')} (${t(L, 'out1.aqi')} ${dec.beyondIndex ? '500+' : dec.aqi})` : `${String(s.outdoorPm25)} ${t(L, 'unit.pm')}`;
  setText('s-inputs-pm', `${t(L, 'in.pm.title')}: ${pmText}`);
  setText('s-inputs-room', `${t(L, 'in.room.title')}: ${t(L, 'sheet.room', {
    room: t(L, `room.${s.roomType}`),
    area: formatNumber(L, s.areaSqFt, 0),
    ceiling: formatNumber(L, s.ceilingFt, 1),
    students: formatStudentCount(L, s.students),
  })}`);
  setText('s-inputs-cleaners', `${t(L, 'in.cleaners.title')}: ${t(L, 'sheet.cleaners', { n: s.cleanerCount, type: typeName })}`);
  setText('s-outdoor-l', t(L, 'sheet.outdoor'));
  setText('s-screening', t(L, 'out1.screening'));
  setText('s-g1-l', t(L, 'out1.general'));
  setText('s-g2-l', t(L, 'out1.sensitive'));
  setText('s-g3-l', t(L, 'out1.athletics'));

  const err = $('s-error');
  err.hidden = valid;
  err.textContent = valid ? '' : t(L, 'in.pm.error');

  if (!valid) {
    setText('s-cat', t(L, 'invalid.category'));
    setText('s-headline', t(L, 'invalid.headline'));
    setText('s-g1', '');
    setText('s-g2', '');
    setText('s-g3', '');
    setText('s-indoor-l', t(L, 'sheet.indoor'));
    setText('s-indoor', t(L, 'invalid.withheld'));
    $('s-chart').replaceChildren();
    setText('s-budget-l', t(L, 'sheet.budget'));
    setText('s-budget', t(L, 'invalid.withheld'));
    setText('s-target', '');
  } else {
    setText('s-cat', catName(L, dec));
    setText('s-headline', t(L, dec.headlineKey));
    setText('s-g1', t(L, dec.generalKey));
    setText('s-g2', t(L, dec.sensitiveKey));
    setText('s-g3', t(L, dec.athleticsKey));
    setText('s-indoor-l', t(L, 'sheet.indoor'));
    setText('s-indoor', plan.hasDrop ? t(L, 'sheet.indoorLineDrop', {
      off: formatNumber(L, plan.baseline.indoorPm25),
      end: formatNumber(L, plan.endpointPm25),
      steady: formatNumber(L, plan.withCleaners.indoorPm25),
      ach: formatNumber(L, plan.withCleaners.cleanAch),
    }) : t(L, 'sheet.indoorLineFlat', {
      off: formatNumber(L, plan.baseline.indoorPm25),
      ach: formatNumber(L, plan.withCleaners.cleanAch),
    }));
    const chart = buildChart(plan, L);
    for (const el of chart.querySelectorAll('[id]')) el.id = `s-${el.id}`;
    chart.setAttribute('aria-labelledby', 's-chart-t s-chart-d');
    $('s-chart').replaceChildren(chart);
    setText('s-budget-l', t(L, 'sheet.budget'));
    const b = plan.budget;
    const rng = (lo, hi) => t(L, 'out3.range', { low: formatMoney(L, lo), high: formatMoney(L, hi) });
    const costVars = {
      upfront: rng(b.upfrontLow, b.upfrontHigh),
      annual: rng(b.annualLow, b.annualHigh),
      per: rng(b.perStudentLow, b.perStudentHigh),
    };
    setText('s-budget', rec.capped ? t(L, 'sheet.budgetCapped', costVars) : t(L, 'sheet.budgetLine', {
      units: t(L, 'out3.units', { n: rec.count, type: typeName }),
      ...costVars,
    }));
    setText('s-target', `${t(L, 'out3.target')} ${t(L, 'out3.costBasis')}`);
  }
  setText('s-disc-l', t(L, 'sheet.disclosures'));
  const ul = $('s-disc');
  ul.replaceChildren(...['honesty.model', 'honesty.medical', 'honesty.verify', 'honesty.sample'].map((k) => {
    const li = document.createElement('li');
    li.textContent = t(L, k);
    return li;
  }));
  setText('s-reviewed-l', t(L, 'sheet.reviewed'));
}

/* ---------- start ---------- */

initialState();
applyLang();
bindControls();
syncControls();
render();
// Expose the self-test result for automated audits without any network.
window.__saap = { runSelfTest, planClassroom, pm25ToAqi };
