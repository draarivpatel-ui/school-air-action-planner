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
  for (const key of ['verdict.line', 'verdict.noFunding', 'verdict.invalid', 'lifecycle.line', 'summary.coverageBefore', 'summary.roomsOf', 'summary.exposureDetail', 'impact.line', 'summary.coverageUnreachable', 'summary.coverageUnreachableDetail']) {
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.en, key), key);
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.es, key), key);
    assert.ok(app.includes(`'${key}'`), key);
  }
  assert.ok(!app.includes('rooms funded, ${integer'), 'verdict sentence must not be hardcoded English');
});

test('summary.exposureDetail leads with the removed index, not a percentage', () => {
  for (const lang of ['en', 'es']) {
    const vars = [...I18n.STRINGS[lang]['summary.exposureDetail'].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]);
    assert.deepEqual(vars, ['index'], `${lang} summary.exposureDetail must take only {index}`);
    assert.ok(!I18n.STRINGS[lang]['summary.exposureDetail'].includes('{pct}'), `${lang} must not use {pct}`);
  }
});

test('summary.coverageUnreachable keys carry matching before/after placeholders', () => {
  for (const lang of ['en', 'es']) {
    const detail = I18n.STRINGS[lang]['summary.coverageUnreachableDetail'];
    const vars = [...detail.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(vars, ['after', 'before'], `${lang} coverageUnreachableDetail placeholders`);
    assert.ok(I18n.STRINGS[lang]['summary.coverageUnreachable'].length > 0, `${lang} heading non-empty`);
  }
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
  const en = I18n.t('en', 'verdict.line', { category: 'Very Unhealthy', aqi: '224', rooms: '4', total: '8', spent: '$1,498', before: '77.1', after: '32.4', allBefore: '76.7', allAfter: '54.8' });
  assert.ok(en.includes('Very Unhealthy'));
  assert.ok(en.includes('AQI 224'));
  assert.ok(en.includes('$1,498 funds 4 of 8 rooms'));
  assert.ok(en.includes('76.7 to 54.8'));
  assert.ok(en.includes('weighted by student-hours'));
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

test('all eight default room names localize EN to ES and back without touching core.js', () => {
  const Core = require('../js/core.js');
  const defaults = Core.defaultRooms().map((room) => room.name);
  // The English dictionary values mirror the core default room names exactly.
  assert.deepEqual(I18n.DEFAULT_ROOM_KEYS.map((key) => I18n.t('en', key)), defaults);
  const expectedEs = [
    'Salón de 3.er grado',
    'Salón de 4.to grado',
    'Salón portátil A',
    'Salón portátil B',
    'Enfermería',
    'Biblioteca',
    'Cafetería',
    'Gimnasio',
  ];
  assert.deepEqual(I18n.DEFAULT_ROOM_KEYS.map((key) => I18n.t('es', key)), expectedEs);
  // Switching EN to ES localizes every untouched default name.
  const switched = defaults.map((name) => I18n.t('es', I18n.defaultRoomKeyForName(name)));
  assert.deepEqual(switched, expectedEs);
  // Switching ES back to EN restores the exact original English names.
  const restored = switched.map((name) => I18n.t('en', I18n.defaultRoomKeyForName(name)));
  assert.deepEqual(restored, defaults);
});

test('custom user-typed room names match no default key and are never rewritten', () => {
  for (const name of ['Science wing', 'Room 9', 'Salón 9', 'Portable classroom C', 'Music room', 'library', 'Gym annex', 'Nurse office annex', '']) {
    assert.equal(I18n.defaultRoomKeyForName(name), null, JSON.stringify(name));
  }
  assert.equal(I18n.defaultRoomKeyForName(null), null);
  assert.equal(I18n.defaultRoomKeyForName(undefined), null);
  assert.equal(I18n.defaultRoomKeyForName(42), null);
  // Both language forms of a default resolve to the same key, so a switch in
  // either direction finds it.
  assert.equal(I18n.defaultRoomKeyForName('Library'), 'room.default.library');
  assert.equal(I18n.defaultRoomKeyForName('Biblioteca'), 'room.default.library');
});

test('roi.row carries no vestigial name placeholder in either language', () => {
  for (const lang of ['en', 'es']) {
    assert.ok(!I18n.STRINGS[lang]['roi.row'].includes('{name}'), `${lang} roi.row must not keep {name}`);
    const vars = [...I18n.STRINGS[lang]['roi.row'].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(vars, ['cost', 'roi', 'room'], `${lang} roi.row placeholders`);
  }
  assert.equal(
    I18n.t('en', 'roi.row', { room: 'Gym', roi: '17,044', cost: '$440' }),
    'in Gym returns 17,044 index points per $1,000 at $440.',
  );
  assert.equal(
    I18n.t('es', 'roi.row', { room: 'Gimnasio', roi: '17.044', cost: '$440' }),
    'en Gimnasio devuelve 17.044 puntos de índice por $1,000 a un costo de $440.',
  );
});

test('Spanish titles, actions and automatic inventory names localize without matching custom names', () => {
  assert.equal(I18n.t('es', 'app.title'), 'Plan de aire limpio escolar');
  assert.equal(I18n.t('es', 'actions.label'), 'Acciones');
  for (const lang of ['en', 'es']) {
    for (let index = 1; index <= 12; index += 1) {
      assert.equal(I18n.defaultRoomNumber(I18n.t(lang, 'room.defaultName', { index })), index);
    }
    assert.equal(I18n.t(lang, 'print.aiDisclosure'), 'AI coding tools wrote most of the code and tests.');
  }
  for (const name of ['Room 22', 'Room 9B', 'Salón 3 de ciencias', 'North Room 2']) {
    assert.equal(I18n.defaultRoomNumber(name), null);
  }
});
