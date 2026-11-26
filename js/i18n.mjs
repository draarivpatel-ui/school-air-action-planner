/**
 * English and Spanish strings. Both dictionaries must carry exactly the same keys
 * (enforced by tests). Placeholders use {name} and are filled by t().
 */

export const LANGS = Object.freeze(['en', 'es']);
export const DEFAULT_LANG = 'en';

const en = {
  'app.title': 'School Air Action Planner',
  'lang.switch': 'Español',
  'lang.switchLabel': 'Cambiar a español',
  'demo.button': 'Run wildfire classroom demo',
  'presets.label': 'Scenarios',
  'preset.wildfire': 'Wildfire smoke spike',
  'preset.haze': 'Hazy afternoon',
  'preset.clear': 'Normal clear day',
  'preset.custom': 'Custom',
  'print.button': 'Print action sheet',

  'inputs.heading': 'Inputs',
  'in.pm.title': 'Outdoor PM2.5',
  'in.pm.slider': 'Outdoor PM2.5, micrograms per cubic meter',
  'in.pm.number': 'Outdoor PM2.5 value',
  'in.pm.markers': 'Category starts',
  'in.room.title': 'Classroom',
  'in.room.type': 'Room type',
  'room.portable': 'Portable classroom',
  'room.standard': 'Standard classroom',
  'room.gym': 'Gym or cafeteria',
  'in.area': 'Floor area',
  'in.ceiling': 'Ceiling height',
  'in.students': 'Students',
  'in.cleaners.title': 'Air cleaners',
  'in.cleaners.type': 'Cleaner type',
  'in.count': 'Units in the room',
  'in.count.dec': 'Remove one unit',
  'in.count.inc': 'Add one unit',
  'cleaner.cr_box': 'Corsi-Rosenthal box (DIY)',
  'cleaner.mid_hepa': 'Mid-size HEPA',
  'cleaner.commercial_hepa': 'Commercial HEPA',
  'cleaner.cadr': '{cfm} CFM clean air each',

  'unit.pm': 'µg/m³',
  'unit.sqft': 'sq ft',
  'unit.ft': 'ft',
  'unit.perHour': 'per hour',

  'outputs.heading': 'Results',
  'out1.title': 'Outdoor activity decision',
  'out1.aqi': 'AQI',
  'out1.beyond': 'Above the top of the AQI scale',
  'out1.general': 'All students',
  'out1.sensitive': 'Students with asthma or other sensitivities',
  'out1.athletics': 'Athletics and PE',
  'out1.basis': 'Category from the EPA 2024 PM2.5 AQI breakpoints.',

  'category.good': 'Good',
  'category.moderate': 'Moderate',
  'category.usg': 'Unhealthy for Sensitive Groups',
  'category.unhealthy': 'Unhealthy',
  'category.very_unhealthy': 'Very Unhealthy',
  'category.hazardous': 'Hazardous',

  'decision.good.headline': 'Outdoor recess as usual',
  'decision.good.general': 'Normal recess, PE and outdoor play.',
  'decision.good.sensitive': 'No extra limits. Keep quick-relief inhalers on hand as always.',
  'decision.good.athletics': 'Practices and games as planned.',
  'decision.moderate.headline': 'Recess as usual, watch sensitive students',
  'decision.moderate.general': 'Normal recess and PE.',
  'decision.moderate.sensitive': 'Offer a lighter option to unusually sensitive students and watch for coughing or shortness of breath.',
  'decision.moderate.athletics': 'As planned, with extra water and rest breaks.',
  'decision.usg.headline': 'Sensitive students indoors, shorten hard play',
  'decision.usg.general': 'Recess can stay outdoors with more breaks and lower intensity.',
  'decision.usg.sensitive': 'Move to light indoor activity. Follow each student\'s asthma action plan.',
  'decision.usg.athletics': 'Shorten practices and cut long, hard workouts.',
  'decision.unhealthy.headline': 'Move recess and PE indoors',
  'decision.unhealthy.general': 'Hold recess and PE indoors. Keep any outdoor time short and light.',
  'decision.unhealthy.sensitive': 'Stay indoors with light activity only.',
  'decision.unhealthy.athletics': 'Move practice indoors or postpone it.',
  'decision.very_unhealthy.headline': 'All activity indoors',
  'decision.very_unhealthy.general': 'Everyone stays indoors. Keep doors and windows closed and run air cleaners.',
  'decision.very_unhealthy.sensitive': 'Indoors with light activity. Watch closely for symptoms.',
  'decision.very_unhealthy.athletics': 'Postpone outdoor games and practices.',
  'decision.hazardous.headline': 'All activity indoors, check the emergency plan',
  'decision.hazardous.general': 'Everyone stays indoors with doors and windows closed. Check the district emergency plan.',
  'decision.hazardous.sensitive': 'Indoors, light activity only. Contact families of students with health plans.',
  'decision.hazardous.athletics': 'Cancel all outdoor events.',

  'out2.title': 'Modeled indoor air',
  'out2.off': 'Cleaners off',
  'out2.on': 'Cleaners on',
  'out2.indoor': 'indoor PM2.5',
  'out2.cleanAch': 'Clean air changes per hour',
  'out2.gain': '+{gain} from cleaners',
  'out2.reduction': '{pct}% lower indoor PM2.5',
  'out2.t90': 'Most of the drop (90%) happens in about {min} minutes.',
  'out2.none': 'Add at least one air cleaner to model an improvement.',
  'out2.chartTitle': 'Indoor PM2.5 over two hours after cleaners switch on',
  'out2.chartDesc': 'Cleaners off stays at {off} µg/m³. Cleaners on falls to {on} µg/m³.',
  'out2.axisMinutes': 'minutes',
  'out2.chartOff': 'Off',
  'out2.chartOn': 'On',
  'out2.goodLine': 'Good, 9.0',

  'out3.title': 'Sizing and budget',
  'out3.recommend': 'Recommended',
  'out3.units': '{n} × {type}',
  'out3.capped': 'More than {n} units of this type would be needed. Try a larger cleaner type and ask facilities about the building filter.',
  'out3.target': 'Target: at least 5 clean air changes per hour and indoor PM2.5 at or below 9.0 µg/m³.',
  'out3.upfront': 'Upfront',
  'out3.annual': 'Filters per year',
  'out3.firstYear': 'First year',
  'out3.perStudent': 'Per student, first year',
  'out3.range': '{low} to {high}',
  'out3.atLeast': 'at least {v}',
  'out3.currentMeets': 'Your {n} unit setup reaches {ach} clean air changes per hour and meets both targets.',
  'out3.currentShort': 'Your {n} unit setup reaches {ach} clean air changes per hour and falls short of the targets.',
  'out3.costBasis': 'Prices are planning ranges, not quotes.',

  'honesty.heading': 'Read before acting',
  'honesty.model': 'Modeled projection, not a live sensor feed.',
  'honesty.medical': 'Screening aid only; not medical advice.',
  'honesty.verify': 'Verify emergency decisions against district policy and local public-health guidance.',
  'honesty.sample': 'Sample data are fixed demonstration data unless you enter new values.',

  'assume.title': 'Model assumptions',
  'assume.box': 'One well-mixed room at steady state: indoor PM2.5 = 0.8 × outdoor air changes × outdoor PM2.5, divided by all removal (outdoor air, 0.2 per hour settling, building filter, portable cleaners).',
  'assume.rooms': 'Outdoor air changes per hour: portable 1.0, standard 0.6, gym or cafeteria 0.5. Building filter clean air changes: portable 0.5, standard 1.0, gym or cafeteria 0.5.',
  'assume.cleaners': 'Clean air delivery per unit: Corsi-Rosenthal box 380 CFM, mid-size HEPA 250 CFM, commercial HEPA 650 CFM. The model uses fresh-filter ratings; real delivery falls as filters load.',
  'assume.costs': 'Unit prices: box $70 to $130, mid-size HEPA $250 to $450, commercial HEPA $800 to $1,500. Filters per year: $50 to $100, $60 to $140, $150 to $300.',

  'selftest.button': 'Run self-test',
  'selftest.result': '{pass} of {total} checks passed',

  'sheet.title': 'School Air Action Sheet',
  'sheet.date': 'Date',
  'sheet.scenario': 'Scenario',
  'sheet.inputs': 'Inputs',
  'sheet.room': '{room}, {area} sq ft, {ceiling} ft ceiling, {students} students',
  'sheet.cleaners': '{n} × {type}',
  'sheet.outdoor': 'Outdoor decision',
  'sheet.indoor': 'Indoor filtration plan',
  'sheet.indoorLine': 'Cleaners off: {off} µg/m³. Cleaners on: {on} µg/m³ ({pct}% lower). Clean air changes per hour: {ach}.',
  'sheet.budget': 'Sizing and budget',
  'sheet.budgetLine': 'Recommended: {units}. Upfront {upfront}. Filters per year {annual}. First year per student {per}.',
  'sheet.reviewed': 'Reviewed by',
  'sheet.disclosures': 'Disclosures',

  'status.updated': 'Results updated for {pm} µg/m³, {category}.',
};

const es = {
  'app.title': 'Planificador de Aire Escolar',
  'lang.switch': 'English',
  'lang.switchLabel': 'Switch to English',
  'demo.button': 'Ver demostración de humo de incendio',
  'presets.label': 'Escenarios',
  'preset.wildfire': 'Pico de humo de incendio',
  'preset.haze': 'Tarde con bruma',
  'preset.clear': 'Día despejado normal',
  'preset.custom': 'Personalizado',
  'print.button': 'Imprimir hoja de acción',

  'inputs.heading': 'Datos',
  'in.pm.title': 'PM2.5 exterior',
  'in.pm.slider': 'PM2.5 exterior, microgramos por metro cúbico',
  'in.pm.number': 'Valor de PM2.5 exterior',
  'in.pm.markers': 'Inicio de cada categoría',
  'in.room.title': 'Salón de clases',
  'in.room.type': 'Tipo de salón',
  'room.portable': 'Salón portátil',
  'room.standard': 'Salón estándar',
  'room.gym': 'Gimnasio o cafetería',
  'in.area': 'Área del piso',
  'in.ceiling': 'Altura del techo',
  'in.students': 'Estudiantes',
  'in.cleaners.title': 'Purificadores de aire',
  'in.cleaners.type': 'Tipo de purificador',
  'in.count': 'Unidades en el salón',
  'in.count.dec': 'Quitar una unidad',
  'in.count.inc': 'Agregar una unidad',
  'cleaner.cr_box': 'Caja Corsi-Rosenthal (casera)',
  'cleaner.mid_hepa': 'HEPA mediano',
  'cleaner.commercial_hepa': 'HEPA comercial',
  'cleaner.cadr': '{cfm} CFM de aire limpio cada uno',

  'unit.pm': 'µg/m³',
  'unit.sqft': 'pies²',
  'unit.ft': 'pies',
  'unit.perHour': 'por hora',

  'outputs.heading': 'Resultados',
  'out1.title': 'Decisión de actividad al aire libre',
  'out1.aqi': 'ICA',
  'out1.beyond': 'Por encima del máximo de la escala ICA',
  'out1.general': 'Todos los estudiantes',
  'out1.sensitive': 'Estudiantes con asma u otras sensibilidades',
  'out1.athletics': 'Deportes y educación física',
  'out1.basis': 'Categoría según los puntos de corte de PM2.5 de la EPA de 2024.',

  'category.good': 'Buena',
  'category.moderate': 'Moderada',
  'category.usg': 'Insalubre para grupos sensibles',
  'category.unhealthy': 'Insalubre',
  'category.very_unhealthy': 'Muy insalubre',
  'category.hazardous': 'Peligrosa',

  'decision.good.headline': 'Recreo al aire libre como siempre',
  'decision.good.general': 'Recreo, educación física y juego al aire libre normales.',
  'decision.good.sensitive': 'Sin límites adicionales. Tenga a mano los inhaladores de alivio rápido, como siempre.',
  'decision.good.athletics': 'Prácticas y partidos según lo planeado.',
  'decision.moderate.headline': 'Recreo normal, observe a los estudiantes sensibles',
  'decision.moderate.general': 'Recreo y educación física normales.',
  'decision.moderate.sensitive': 'Ofrezca una opción más ligera a los estudiantes muy sensibles y observe si tosen o les falta el aire.',
  'decision.moderate.athletics': 'Según lo planeado, con más pausas para agua y descanso.',
  'decision.usg.headline': 'Estudiantes sensibles adentro, menos juego intenso',
  'decision.usg.general': 'El recreo puede seguir afuera con más pausas y menor intensidad.',
  'decision.usg.sensitive': 'Pasen a actividad ligera bajo techo. Siga el plan de acción para el asma de cada estudiante.',
  'decision.usg.athletics': 'Acorte las prácticas y elimine los entrenamientos largos e intensos.',
  'decision.unhealthy.headline': 'Recreo y educación física bajo techo',
  'decision.unhealthy.general': 'Haga el recreo y la educación física bajo techo. Si salen, que sea poco tiempo y con actividad ligera.',
  'decision.unhealthy.sensitive': 'Permanecer bajo techo, solo con actividad ligera.',
  'decision.unhealthy.athletics': 'Pase la práctica a un espacio cerrado o pospóngala.',
  'decision.very_unhealthy.headline': 'Toda la actividad bajo techo',
  'decision.very_unhealthy.general': 'Todos permanecen bajo techo. Mantenga puertas y ventanas cerradas y encienda los purificadores.',
  'decision.very_unhealthy.sensitive': 'Bajo techo con actividad ligera. Observe de cerca los síntomas.',
  'decision.very_unhealthy.athletics': 'Posponga los partidos y las prácticas al aire libre.',
  'decision.hazardous.headline': 'Toda la actividad bajo techo, revise el plan de emergencia',
  'decision.hazardous.general': 'Todos permanecen bajo techo con puertas y ventanas cerradas. Revise el plan de emergencia del distrito.',
  'decision.hazardous.sensitive': 'Bajo techo, solo actividad ligera. Comuníquese con las familias de estudiantes con planes de salud.',
  'decision.hazardous.athletics': 'Cancele todos los eventos al aire libre.',

  'out2.title': 'Aire interior modelado',
  'out2.off': 'Purificadores apagados',
  'out2.on': 'Purificadores encendidos',
  'out2.indoor': 'PM2.5 interior',
  'out2.cleanAch': 'Cambios de aire limpio por hora',
  'out2.gain': '+{gain} de los purificadores',
  'out2.reduction': '{pct}% menos PM2.5 interior',
  'out2.t90': 'La mayor parte de la bajada (90%) ocurre en unos {min} minutos.',
  'out2.none': 'Agregue al menos un purificador para modelar una mejora.',
  'out2.chartTitle': 'PM2.5 interior durante dos horas después de encender los purificadores',
  'out2.chartDesc': 'Con purificadores apagados se queda en {off} µg/m³. Encendidos baja a {on} µg/m³.',
  'out2.axisMinutes': 'minutos',
  'out2.chartOff': 'Apagados',
  'out2.chartOn': 'Encendidos',
  'out2.goodLine': 'Buena, 9.0',

  'out3.title': 'Tamaño y presupuesto',
  'out3.recommend': 'Recomendado',
  'out3.units': '{n} × {type}',
  'out3.capped': 'Se necesitarían más de {n} unidades de este tipo. Pruebe un purificador más grande y consulte a mantenimiento sobre el filtro del edificio.',
  'out3.target': 'Meta: al menos 5 cambios de aire limpio por hora y PM2.5 interior de 9.0 µg/m³ o menos.',
  'out3.upfront': 'Compra inicial',
  'out3.annual': 'Filtros por año',
  'out3.firstYear': 'Primer año',
  'out3.perStudent': 'Por estudiante, primer año',
  'out3.range': '{low} a {high}',
  'out3.atLeast': 'al menos {v}',
  'out3.currentMeets': 'Su equipo de {n} unidades logra {ach} cambios de aire limpio por hora y cumple ambas metas.',
  'out3.currentShort': 'Su equipo de {n} unidades logra {ach} cambios de aire limpio por hora y no cumple las metas.',
  'out3.costBasis': 'Los precios son rangos para planear, no cotizaciones.',

  'honesty.heading': 'Lea antes de actuar',
  'honesty.model': 'Proyección modelada, no una lectura de sensor en vivo.',
  'honesty.medical': 'Solo es una herramienta de evaluación; no es consejo médico.',
  'honesty.verify': 'Verifique las decisiones de emergencia con la política del distrito y la orientación local de salud pública.',
  'honesty.sample': 'Los datos de muestra son datos fijos de demostración, a menos que usted ingrese nuevos valores.',

  'assume.title': 'Supuestos del modelo',
  'assume.box': 'Un salón con aire bien mezclado en estado estable: PM2.5 interior = 0.8 × cambios de aire exterior × PM2.5 exterior, dividido entre toda la remoción (aire exterior, 0.2 por hora de asentamiento, filtro del edificio, purificadores portátiles).',
  'assume.rooms': 'Cambios de aire exterior por hora: portátil 1.0, estándar 0.6, gimnasio o cafetería 0.5. Cambios de aire limpio del filtro del edificio: portátil 0.5, estándar 1.0, gimnasio o cafetería 0.5.',
  'assume.cleaners': 'Aire limpio por unidad: caja Corsi-Rosenthal 380 CFM, HEPA mediano 250 CFM, HEPA comercial 650 CFM. El modelo usa valores con filtros nuevos; el rendimiento real baja cuando los filtros se llenan.',
  'assume.costs': 'Precio por unidad: caja $70 a $130, HEPA mediano $250 a $450, HEPA comercial $800 a $1,500. Filtros por año: $50 a $100, $60 a $140, $150 a $300.',

  'selftest.button': 'Ejecutar autoprueba',
  'selftest.result': '{pass} de {total} pruebas aprobadas',

  'sheet.title': 'Hoja de Acción de Aire Escolar',
  'sheet.date': 'Fecha',
  'sheet.scenario': 'Escenario',
  'sheet.inputs': 'Datos',
  'sheet.room': '{room}, {area} pies², techo de {ceiling} pies, {students} estudiantes',
  'sheet.cleaners': '{n} × {type}',
  'sheet.outdoor': 'Decisión al aire libre',
  'sheet.indoor': 'Plan de filtración interior',
  'sheet.indoorLine': 'Purificadores apagados: {off} µg/m³. Encendidos: {on} µg/m³ ({pct}% menos). Cambios de aire limpio por hora: {ach}.',
  'sheet.budget': 'Tamaño y presupuesto',
  'sheet.budgetLine': 'Recomendado: {units}. Compra inicial {upfront}. Filtros por año {annual}. Primer año por estudiante {per}.',
  'sheet.reviewed': 'Revisado por',
  'sheet.disclosures': 'Avisos',

  'status.updated': 'Resultados actualizados para {pm} µg/m³, {category}.',
};

export const STRINGS = Object.freeze({ en: Object.freeze(en), es: Object.freeze(es) });

export function normalizeLang(lang) {
  return LANGS.includes(lang) ? lang : DEFAULT_LANG;
}

/** Translate a key. Missing keys return the key itself so a gap is visible, never blank. */
export function t(lang, key, vars) {
  const dict = STRINGS[normalizeLang(lang)];
  let s = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  if (vars && typeof vars === 'object') {
    s = s.replace(/\{(\w+)\}/g, (m, name) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m));
  }
  return s;
}

/** Placeholder names used in a string, sorted, for parity tests. */
export function placeholders(str) {
  return [...String(str).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

const LOCALES = Object.freeze({ en: 'en-US', es: 'es-US' });

export function formatNumber(lang, value, digits = 1) {
  const v = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(LOCALES[normalizeLang(lang)], {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(v);
}

export function formatMoney(lang, value) {
  const v = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(LOCALES[normalizeLang(lang)], {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: v >= 100 ? 0 : 2,
    minimumFractionDigits: v >= 100 ? 0 : 2,
  }).format(v);
}

export function formatDate(lang, date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date(0);
  return new Intl.DateTimeFormat(LOCALES[normalizeLang(lang)], { year: 'numeric', month: 'long', day: 'numeric' }).format(d);
}
