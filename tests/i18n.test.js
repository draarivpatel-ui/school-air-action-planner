'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const I18n = require('../js/i18n.js');

test('English and Spanish expose exactly the same translation keys', () => {
  assert.deepEqual(I18n.keys('es'), I18n.keys('en'));
});

test('every translation key is present in both language dictionaries and resolves to text', () => {
  for (const key of I18n.keys('en')) {
    for (const lang of ['en', 'es']) {
      assert.equal(Object.prototype.hasOwnProperty.call(I18n.STRINGS[lang], key), true, `${lang} ${key}`);
      const value = I18n.t(lang, key);
      assert.equal(typeof value, 'string', `${lang} ${key}`);
      assert.ok(value.length > 0, `${lang} ${key}`);
    }
  }
});

test('translation placeholder sets match across languages', () => {
  const vars = (text) => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
  for (const key of I18n.keys('en')) {
    assert.deepEqual(vars(I18n.STRINGS.es[key]), vars(I18n.STRINGS.en[key]), key);
  }
});

test('template replacement fills every placeholder without touching missing variables', () => {
  assert.equal(I18n.t('en', 'status.updated', { spent: '$10', budget: '$20', rooms: '2' }), 'Allocation updated. $10 of $20 planned across 2 rooms.');
  assert.equal(I18n.t('en', 'status.updated'), 'Allocation updated. {spent} of {budget} planned across {rooms} rooms.');
});

test('template substitution is single-pass so values cannot capture later placeholders', () => {
  const out = I18n.t('en', 'next.rowUnit', { unit: 'commercial HEPA unit', room: 'Gym {cost}', total: '3', cost: '$440', roi: '5' });
  assert.ok(out.includes('Gym {cost}'));
  assert.ok(!out.includes('Gym $440'));
});

test('first portable-unit wording avoids the contradictory one-total phrasing', () => {
  const en = I18n.t('en', 'next.rowFirst', { unit: 'commercial HEPA unit', room: 'Library', total: '1', cost: '$440', roi: '17,044' });
  assert.ok(en.includes('Add a commercial HEPA unit in Library'));
  assert.ok(!en.includes('(1 total)'));
  const es = I18n.t('es', 'next.rowFirst', { unit: 'unidad HEPA comercial', room: 'Library', total: '1', cost: '$440', roi: '17,044' });
  assert.ok(es.includes('Agregue una unidad HEPA comercial'));
});

test('language normalization is strict', () => {
  assert.equal(I18n.normalizeLang('es'), 'es');
  assert.equal(I18n.normalizeLang('en'), 'en');
  for (const bad of ['fr', '', null, undefined, 'ES', 'en-US']) assert.equal(I18n.normalizeLang(bad), 'en');
});

test('validation and safety strings exist in both languages', () => {
  assert.ok(I18n.t('en', 'scenario.pmError').includes('numeric PM2.5'));
  assert.ok(I18n.t('es', 'scenario.pmError').includes('PM2.5'));
  assert.ok(I18n.t('en', 'honesty.demo').includes('not been piloted'));
  assert.ok(I18n.t('es', 'honesty.demo').includes('no ha sido probado'));
});

test('number and money formatters produce finite localized strings', () => {
  for (const lang of ['en', 'es']) {
    assert.ok(I18n.fmtMoney(lang, 1500).includes('1,500'));
    assert.ok(I18n.fmtNumber(lang, 12.34, 1).length > 0);
    assert.ok(I18n.fmtFlexibleNumber(lang, 38.27).includes('38.27'));
    assert.ok(I18n.fmtInteger(lang, 12345).includes('12,345'));
  }
});

test('no translation contains an unresolved conflict marker or HTML tag', () => {
  for (const lang of ['en', 'es']) {
    for (const [key, value] of Object.entries(I18n.STRINGS[lang])) {
      assert.ok(!/<<<<<<<|>>>>>>>|<[a-z][\s\S]*>/i.test(value), `${lang} ${key}`);
    }
  }
});

test('dynamic verdict and metric-detail copy is dictionary driven in both languages', () => {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const app = readFileSync(join(__dirname, '..', 'js', 'app.js'), 'utf8');
  for (const key of ['verdict.line', 'verdict.noFunding', 'verdict.invalid', 'lifecycle.line', 'summary.coverageBefore', 'summary.roomsOf', 'summary.exposureDetail', 'impact.line']) {
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.en, key), key);
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.es, key), key);
    assert.ok(app.includes(`t('${key}'`), key);
  }
  assert.ok(!app.includes('rooms funded, ${integer'), 'verdict sentence must not be hardcoded English');
});

test('no audience meta-talk remains in any translation string', () => {
  for (const lang of ['en', 'es']) {
    for (const [key, value] of Object.entries(I18n.STRINGS[lang])) {
      assert.ok(!/^judge\./.test(key), `${lang} ${key} must not be a meta key`);
      assert.ok(!/\bjudge\b/i.test(value), `${lang} ${key} must not mention reviewers`);
      assert.ok(!/live proof/i.test(value), `${lang} ${key} must not say live proof`);
    }
  }
});

test('the verdict leads with plain human language and real units, not invented index units', () => {
  const en = I18n.t('en', 'verdict.line', { category: 'Very Unhealthy', aqi: '224', rooms: '4', spent: '$1,498', before: '77.1', after: '32.4' });
  assert.ok(en.includes('Very Unhealthy'));
  assert.ok(en.includes('AQI 224'));
  assert.ok(en.includes('4 rooms funded for $1,498'));
  assert.ok(en.includes('77.1'));
  assert.ok(en.includes('32.4'));
  assert.ok(en.includes('µg/m³'));
  assert.ok(!en.includes('exposure-index'), 'verdict must not use invented exposure-index units');
  assert.ok(!en.includes('index points'), 'verdict must not use index points');
});

test('the unspent remainder sentence names the remainder and the budget in both languages', () => {
  assert.equal(I18n.t('en', 'summary.remaining', { remaining: '$180', budget: '$1,500' }), '$180 of the $1,500 budget is unspent after this plan.');
  assert.equal(I18n.t('es', 'summary.remaining', { remaining: '$180', budget: '$1,500' }), 'Quedan $180 del presupuesto de $1,500 sin gastar después de este plan.');
  assert.equal(I18n.t('en', 'summary.remainingNone', { budget: '$4,840' }), 'This plan allocates the whole $4,840 budget.');
  assert.equal(I18n.t('es', 'summary.remainingNone', { budget: '$4,840' }), 'Este plan asigna todo el presupuesto de $4,840.');
  assert.equal(I18n.t('en', 'print.unspent', { remaining: '$180' }), '$180 unspent.');
  assert.equal(I18n.t('es', 'print.unspent', { remaining: '$180' }), 'Quedan $180 sin gastar.');
});

test('the room limit is stated up front and explained in the limit notice', () => {
  for (const lang of ['en', 'es']) {
    assert.ok(I18n.t(lang, 'rooms.help').includes('12 rooms') || I18n.t(lang, 'rooms.help').includes('12 salones'), lang);
    assert.ok(I18n.t(lang, 'rooms.limit').includes('12 rooms') || I18n.t(lang, 'rooms.limit').includes('12 salones'), lang);
  }
  assert.equal(I18n.t('en', 'rooms.limit'), 'The inventory holds the maximum of 12 rooms. Remove a room before adding another.');
});

test('default room names and share-link budget warnings localize in both languages', () => {
  assert.equal(I18n.t('en', 'room.defaultName', { index: 9 }), 'Room 9');
  assert.equal(I18n.t('es', 'room.defaultName', { index: 9 }), 'Salón 9');
  assert.equal(I18n.t('en', 'error.budgetShareLinkAdjusted', { amount: '$0' }), 'The share link budget was adjusted to $0. Enter the intended budget.');
  assert.equal(I18n.t('es', 'error.budgetShareLinkAdjusted', { amount: '$0' }), 'El presupuesto del enlace compartido se ajustó a $0. Ingrese el presupuesto previsto.');
  // The default-fallback warning keeps naming the default in both languages.
  assert.ok(I18n.t('en', 'error.budgetShareLink').includes('default $1,500'));
  assert.ok(I18n.t('es', 'error.budgetShareLink').includes('$1,500'));
  // The filtration disclosure states the accurate ASHRAE 52.2-2017 MERV 13 minimums.
  for (const lang of ['en', 'es']) {
    const filtration = I18n.t(lang, 'methods.filtration');
    assert.ok(filtration.includes('52.2-2017'), `${lang} cites the 2017 revision`);
    assert.ok(!/50\s+to\s+65|50\s+al\s+65/.test(filtration), `${lang} must not claim a 50 to 65 percent E1 rating`);
  }
});
