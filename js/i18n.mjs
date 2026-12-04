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
  'judge.title': 'Judge demo',
  'judge.button': 'Run 30s Judge Demo',
  'judge.proofLabel': 'Live proof',
  'judge.idle': 'Press Run 30s Judge Demo to compute the wildfire classroom proof.',
  'judge.pass': 'PASS',
  'judge.check': 'CHECK',
  'judge.invalid': 'CHECK: enter a valid PM2.5 value before a proof can be computed.',
  'judge.proof': '{verdict}: AQI {aqi} {category}; modeled indoor PM2.5 falls {off} to {on} µg/m³, {pct}% lower; sizing computes {units}; upfront {upfront}.',
  'problem.statement': 'Smoke days force school nurses, teachers, and facilities staff to decide fast with incomplete data; this planner computes an outdoor-activity call, a modeled classroom cleanup curve, cleaner sizing, and a budget from one PM2.5 reading.',

  'inputs.heading': 'Inputs',
  'in.pm.title': 'Outdoor PM2.5',
  'in.pm.slider': 'Outdoor PM2.5, micrograms per cubic meter',
  'in.pm.number': 'Outdoor PM2.5 value',
  'in.pm.markers': 'Category starts',
  'in.pm.error': 'Enter a numeric PM2.5 value from 0 to 500 µg/m³. Outdoor and indoor guidance is withheld until the value is valid.',
  'in.pm.errorShort': 'Invalid PM2.5 input',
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
  'out1.screening': 'PM2.5 screening estimate. EPA PM2.5 AQI uses a 24-hour average and AirNow NowCast uses multi-hour readings. Check the official local AirNow AQI before acting.',

  'category.good': 'Good',
  'category.moderate': 'Moderate',
  'category.usg': 'Unhealthy for Sensitive Groups',
  'category.unhealthy': 'Unhealthy',
  'category.very_unhealthy': 'Very Unhealthy',
  'category.hazardous': 'Hazardous',

  'decision.good.headline': 'Outdoor activity as usual',
  'decision.good.general': 'Normal outdoor activity.',
  'decision.good.sensitive': 'Normal outdoor activity. Keep each student\'s usual asthma action plan in place.',
  'decision.good.athletics': 'Normal outdoor activity, including practice and games.',
  'decision.moderate.headline': 'Normal outdoor activity, watch unusually sensitive students',
  'decision.moderate.general': 'Normal outdoor activity.',
  'decision.moderate.sensitive': 'Unusually sensitive students may take extra breaks and watch for coughing or shortness of breath as an optional local precaution.',
  'decision.moderate.athletics': 'Normal outdoor activity. Extra breaks for unusually sensitive students are an optional local precaution, not an EPA requirement.',
  'decision.usg.headline': 'Short outdoor activity can continue, ease long or hard play',
  'decision.usg.general': 'Short outdoor recess and PE can continue. For longer or more intense activity, take more breaks, reduce intensity and watch for symptoms.',
  'decision.usg.sensitive': 'Watch for symptoms and take action if they appear. Students with asthma should follow their asthma action plans and keep quick-relief medicine handy. Sensitive students are not automatically required to stay indoors.',
  'decision.usg.athletics': 'For longer or intense practice, take more breaks, reduce intensity and watch for symptoms. Follow student asthma action plans.',
  'decision.unhealthy.headline': 'Ease outdoor activity and consider moving long or intense sessions',
  'decision.unhealthy.general': 'Take more breaks and lower intensity for all outdoor activities. Consider moving longer or more intense activities indoors or rescheduling them.',
  'decision.unhealthy.sensitive': 'Watch closely for symptoms and take action if they appear. Students with asthma should follow their asthma action plans and keep quick-relief medicine handy.',
  'decision.unhealthy.athletics': 'Take more breaks and lower intensity. Consider moving longer or more intense practices indoors or rescheduling them.',
  'decision.very_unhealthy.headline': 'Move activities indoors or reschedule them',
  'decision.very_unhealthy.general': 'Move outdoor activities indoors or reschedule them for a cleaner time. If windows are closed, keep indoor spaces safely cooled and ventilated.',
  'decision.very_unhealthy.sensitive': 'Keep activity light indoors, watch closely for symptoms and follow asthma action plans.',
  'decision.very_unhealthy.athletics': 'Move practices and games indoors or reschedule them for a cleaner time.',
  'decision.hazardous.headline': 'Avoid all outdoor physical activity',
  'decision.hazardous.general': 'Avoid all outdoor physical activity. Keep indoor activity low for all children.',
  'decision.hazardous.sensitive': 'Keep indoor activity low for all children, not only students with asthma. Follow health plans and watch for symptoms.',
  'decision.hazardous.athletics': 'Do not hold outdoor recess, PE, practices or games. School closure or parent pickup decisions are district decisions, not EPA mandates.',

  'out2.title': 'Modeled indoor air',
  'out2.off': 'Cleaners off',
  'out2.on': 'Cleaners on',
  'out2.indoor': 'indoor PM2.5',
  'out2.cleanAch': 'Clean air changes per hour',
  'out2.gain': '+{gain} from cleaners',
  'out2.reduction': '{pct}% lower indoor PM2.5',
  'out2.t90': 'Most of the drop (90%) happens in about {min} minutes.',
  'out2.none': 'Add at least one air cleaner to model an improvement.',
  'out2.flatNoCleaners': 'No cleaners are on, so the modeled indoor concentration stays flat at the cleaners-off level.',
  'out2.flatZeroOutdoor': 'Outdoor PM2.5 is zero, so the modeled indoor concentration stays flat at 0.0 µg/m³.',
  'out2.targetMet': 'Meets modeled planning target',
  'out2.targetAbove': 'Above modeled planning target',
  'out2.targetMiss': 'Does not meet modeled planning target',
  'out2.chartTitle': 'Modeled indoor PM2.5 over two hours',
  'out2.chartDescDrop': 'Cleaners off stays at {off} µg/m³. After 120 minutes with cleaners on, the modeled level is {end} µg/m³. The eventual steady state is {steady} µg/m³.',
  'out2.chartDescFlatNoCleaners': 'No cleaners are on, so the modeled indoor concentration stays flat at {off} µg/m³ for the full 120 minutes.',
  'out2.chartDescFlatZeroOutdoor': 'Outdoor PM2.5 is zero, so the modeled indoor concentration stays flat at {off} µg/m³ for the full 120 minutes.',
  'out2.axisMinutes': 'minutes',
  'out2.chartOff': 'Off',
  'out2.chartOn': 'On, 120 min',
  'out2.chartSteady': 'steady {v}',
  'out2.targetLine': 'Modeled target, 9.0',

  'out3.title': 'Sizing and budget',
  'out3.recommend': 'Sizing result',
  'out3.units': '{n} × {type}',
  'out3.noRecommendation': 'No recommendation within the modeled 40-unit limit',
  'out3.capped': 'Even {n} units of this type do not reach the modeled targets. The cost rows are a {n}-unit reference estimate for targets not reached, not a recommendation. Try a larger cleaner type and ask facilities about the building filter.',
  'out3.target': 'Modeled planning target: at least 5 clean air changes per hour and indoor PM2.5 at or below 9.0 µg/m³. This is not an outdoor AQI safety category.',
  'out3.upfront': 'Upfront',
  'out3.annual': 'Filters per year',
  'out3.firstYear': 'First year',
  'out3.perStudent': 'Per student, first year',
  'out3.range': '{low} to {high}',
  'out3.atLeast': 'at least {v}',
  'out3.currentMeets': 'Current setup for {students}, {n} × {type}: {ach} clean air changes per hour. Meets both modeled targets.',
  'out3.currentShort': 'Current setup for {students}, {n} × {type}: {ach} clean air changes per hour. Short of the modeled targets.',
  'out3.costBasis': 'Prices are planning ranges, not quotes.',

  'student.one': '{n} student',
  'student.other': '{n} students',
  'invalid.headline': 'Check the PM2.5 value before acting',
  'invalid.category': 'No valid AQI category',
  'invalid.withheld': 'Guidance is withheld until a valid PM2.5 value is entered.',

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
  'sheet.room': '{room}, {area} sq ft, {ceiling} ft ceiling, {students}',
  'sheet.cleaners': '{n} × {type}',
  'sheet.outdoor': 'Outdoor decision',
  'sheet.indoor': 'Indoor filtration plan',
  'sheet.indoorLineDrop': 'Cleaners off {off} µg/m³. After 120 minutes with cleaners on {end} µg/m³; eventual steady state {steady} µg/m³. Clean air changes per hour {ach}.',
  'sheet.indoorLineFlat': 'The modeled indoor concentration stays flat at {off} µg/m³. Clean air changes per hour {ach}.',
  'sheet.budget': 'Sizing and budget',
  'sheet.budgetLine': 'Recommended {units}. Upfront {upfront}. Filters per year {annual}. First year per student {per}.',
  'sheet.budgetCapped': 'No recommendation within the modeled 40-unit limit. The costs shown are a 40-unit reference estimate for targets not reached. Upfront {upfront}. Filters per year {annual}. First year per student {per}.',
  'sheet.reviewed': 'Reviewed by',
  'sheet.disclosures': 'Disclosures',

  'status.updated': 'Results updated for {pm} µg/m³, {category}.',
  'status.invalid': 'PM2.5 input needs correction before guidance can be shown.',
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
  'judge.title': 'Demostración para el jurado',
  'judge.button': 'Ejecutar demostración de 30 s',
  'judge.proofLabel': 'Prueba en vivo',
  'judge.idle': 'Pulse Ejecutar demostración de 30 s para calcular la prueba del salón con humo de incendio.',
  'judge.pass': 'PASA',
  'judge.check': 'REVISE',
  'judge.invalid': 'REVISE: ingrese un valor válido de PM2.5 antes de calcular una prueba.',
  'judge.proof': '{verdict}: ICA {aqi} {category}; el PM2.5 interior modelado baja de {off} a {on} µg/m³, {pct}% menos; el cálculo indica {units}; compra inicial {upfront}.',
  'problem.statement': 'Los días con humo obligan a enfermeras, maestros y personal de mantenimiento a decidir rápido con datos incompletos; este planificador calcula una decisión exterior, una curva modelada de limpieza del salón, la cantidad de purificadores y un presupuesto con una lectura de PM2.5.',

  'inputs.heading': 'Datos',
  'in.pm.title': 'PM2.5 exterior',
  'in.pm.slider': 'PM2.5 exterior, microgramos por metro cúbico',
  'in.pm.number': 'Valor de PM2.5 exterior',
  'in.pm.markers': 'Inicio de cada categoría',
  'in.pm.error': 'Ingrese un valor numérico de PM2.5 de 0 a 500 µg/m³. La orientación para exteriores e interiores no se muestra hasta que el valor sea válido.',
  'in.pm.errorShort': 'Entrada de PM2.5 no válida',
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
  'out1.screening': 'Estimación de evaluación de PM2.5. El ICA de PM2.5 de la EPA usa un promedio de 24 horas y el NowCast de AirNow usa lecturas de varias horas. Consulte el ICA oficial local de AirNow antes de actuar.',

  'category.good': 'Buena',
  'category.moderate': 'Moderada',
  'category.usg': 'Insalubre para grupos sensibles',
  'category.unhealthy': 'Insalubre',
  'category.very_unhealthy': 'Muy insalubre',
  'category.hazardous': 'Peligrosa',

  'decision.good.headline': 'Actividad al aire libre como siempre',
  'decision.good.general': 'Actividad al aire libre normal.',
  'decision.good.sensitive': 'Actividad al aire libre normal. Mantenga vigente el plan de acción para el asma de cada estudiante.',
  'decision.good.athletics': 'Actividad al aire libre normal, incluidas las prácticas y los partidos.',
  'decision.moderate.headline': 'Actividad al aire libre normal, observe a los estudiantes muy sensibles',
  'decision.moderate.general': 'Actividad al aire libre normal.',
  'decision.moderate.sensitive': 'Los estudiantes muy sensibles pueden tomar pausas adicionales y observar si tosen o les falta el aire como precaución local opcional.',
  'decision.moderate.athletics': 'Actividad al aire libre normal. Las pausas adicionales para estudiantes muy sensibles son una precaución local opcional, no un requisito de la EPA.',
  'decision.usg.headline': 'La actividad corta al aire libre puede continuar, reduzca el juego largo o intenso',
  'decision.usg.general': 'El recreo y la educación física cortos al aire libre pueden continuar. Para actividades más largas o intensas, tome más pausas, reduzca la intensidad y observe los síntomas.',
  'decision.usg.sensitive': 'Observe los síntomas y tome medidas si aparecen. Los alumnos asmáticos deben seguir sus planes de acción para el asma y tener a mano medicamentos de acción rápida. No se exige automáticamente que los estudiantes sensibles permanezcan bajo techo.',
  'decision.usg.athletics': 'Para prácticas largas o intensas, tome más pausas, reduzca la intensidad y observe los síntomas. Siga los planes de acción para el asma de los estudiantes.',
  'decision.unhealthy.headline': 'Reduzca la actividad al aire libre y considere mover las sesiones largas o intensas',
  'decision.unhealthy.general': 'Tome más pausas y baje la intensidad de todas las actividades al aire libre. Considere mover las actividades más largas o intensas a un espacio interior o reprogramarlas.',
  'decision.unhealthy.sensitive': 'Observe de cerca los síntomas y tome medidas si aparecen. Los alumnos asmáticos deben seguir sus planes de acción para el asma y tener a mano medicamentos de acción rápida.',
  'decision.unhealthy.athletics': 'Tome más pausas y baje la intensidad. Considere mover las prácticas más largas o intensas a un espacio interior o reprogramarlas.',
  'decision.very_unhealthy.headline': 'Mueva las actividades a un espacio interior o reprográmelas',
  'decision.very_unhealthy.general': 'Mueva las actividades al aire libre a un espacio interior o reprográmelas para un momento con aire más limpio. Si se cierran las ventanas, mantenga los espacios interiores frescos y ventilados de forma segura.',
  'decision.very_unhealthy.sensitive': 'Mantenga la actividad ligera bajo techo, observe de cerca los síntomas y siga los planes de acción para el asma.',
  'decision.very_unhealthy.athletics': 'Mueva las prácticas y los partidos a un espacio interior o reprográmelos para un momento con aire más limpio.',
  'decision.hazardous.headline': 'Evite toda actividad física al aire libre',
  'decision.hazardous.general': 'Evite toda actividad física al aire libre. Mantenga baja la actividad interior de todos los niños.',
  'decision.hazardous.sensitive': 'Mantenga baja la actividad interior de todos los niños, no solo de los estudiantes con asma. Siga los planes de salud y observe los síntomas.',
  'decision.hazardous.athletics': 'No haga recreo, educación física, prácticas ni partidos al aire libre. El cierre de la escuela o la decisión de que los padres recojan a los estudiantes corresponde al distrito, no es un mandato de la EPA.',

  'out2.title': 'Aire interior modelado',
  'out2.off': 'Purificadores apagados',
  'out2.on': 'Purificadores encendidos',
  'out2.indoor': 'PM2.5 interior',
  'out2.cleanAch': 'Cambios de aire limpio por hora',
  'out2.gain': '+{gain} de los purificadores',
  'out2.reduction': '{pct}% menos PM2.5 interior',
  'out2.t90': 'La mayor parte de la bajada (90%) ocurre en unos {min} minutos.',
  'out2.none': 'Agregue al menos un purificador para modelar una mejora.',
  'out2.flatNoCleaners': 'No hay purificadores encendidos, por lo que la concentración interior modelada se mantiene plana en el nivel con purificadores apagados.',
  'out2.flatZeroOutdoor': 'El PM2.5 exterior es cero, por lo que la concentración interior modelada se mantiene plana en 0.0 µg/m³.',
  'out2.targetMet': 'Cumple la meta de planificación modelada',
  'out2.targetAbove': 'Supera la meta de planificación modelada',
  'out2.targetMiss': 'No cumple la meta de planificación modelada',
  'out2.chartTitle': 'PM2.5 interior modelado durante dos horas',
  'out2.chartDescDrop': 'Con purificadores apagados se mantiene en {off} µg/m³. Después de 120 minutos con purificadores encendidos, el nivel modelado es {end} µg/m³. El estado estable final es {steady} µg/m³.',
  'out2.chartDescFlatNoCleaners': 'No hay purificadores encendidos, por lo que la concentración interior modelada se mantiene plana en {off} µg/m³ durante los 120 minutos completos.',
  'out2.chartDescFlatZeroOutdoor': 'El PM2.5 exterior es cero, por lo que la concentración interior modelada se mantiene plana en {off} µg/m³ durante los 120 minutos completos.',
  'out2.axisMinutes': 'minutos',
  'out2.chartOff': 'Apagados',
  'out2.chartOn': 'Encendidos, 120 min',
  'out2.chartSteady': 'estable {v}',
  'out2.targetLine': 'Meta modelada, 9.0',

  'out3.title': 'Tamaño y presupuesto',
  'out3.recommend': 'Resultado del cálculo',
  'out3.units': '{n} × {type}',
  'out3.noRecommendation': 'No hay recomendación dentro del límite modelado de 40 unidades',
  'out3.capped': 'Ni siquiera {n} unidades de este tipo alcanzan las metas modeladas. Las filas de costos son una estimación de referencia de {n} unidades para metas no alcanzadas, no una recomendación. Pruebe un purificador más grande y consulte a mantenimiento sobre el filtro del edificio.',
  'out3.target': 'Meta de planificación modelada: al menos 5 cambios de aire limpio por hora y PM2.5 interior de 9.0 µg/m³ o menos. Esta no es una categoría de seguridad del ICA para exteriores.',
  'out3.upfront': 'Compra inicial',
  'out3.annual': 'Filtros por año',
  'out3.firstYear': 'Primer año',
  'out3.perStudent': 'Por estudiante, primer año',
  'out3.range': '{low} a {high}',
  'out3.atLeast': 'al menos {v}',
  'out3.currentMeets': 'Equipo actual para {students}, {n} × {type}: {ach} cambios de aire limpio por hora. Cumple ambas metas modeladas.',
  'out3.currentShort': 'Equipo actual para {students}, {n} × {type}: {ach} cambios de aire limpio por hora. No cumple las metas modeladas.',
  'out3.costBasis': 'Los precios son rangos para planear, no cotizaciones.',

  'student.one': '{n} estudiante',
  'student.other': '{n} estudiantes',
  'invalid.headline': 'Revise el valor de PM2.5 antes de actuar',
  'invalid.category': 'No hay categoría ICA válida',
  'invalid.withheld': 'La orientación no se muestra hasta que se ingrese un valor válido de PM2.5.',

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
  'sheet.room': '{room}, {area} pies², techo de {ceiling} pies, {students}',
  'sheet.cleaners': '{n} × {type}',
  'sheet.outdoor': 'Decisión al aire libre',
  'sheet.indoor': 'Plan de filtración interior',
  'sheet.indoorLineDrop': 'Purificadores apagados {off} µg/m³. Después de 120 minutos con purificadores encendidos {end} µg/m³; estado estable final {steady} µg/m³. Cambios de aire limpio por hora {ach}.',
  'sheet.indoorLineFlat': 'La concentración interior modelada se mantiene plana en {off} µg/m³. Cambios de aire limpio por hora {ach}.',
  'sheet.budget': 'Tamaño y presupuesto',
  'sheet.budgetLine': 'Recomendación {units}. Compra inicial {upfront}. Filtros por año {annual}. Primer año por estudiante {per}.',
  'sheet.budgetCapped': 'No hay recomendación dentro del límite modelado de 40 unidades. Los costos mostrados son una estimación de referencia de 40 unidades para metas no alcanzadas. Compra inicial {upfront}. Filtros por año {annual}. Primer año por estudiante {per}.',
  'sheet.reviewed': 'Revisado por',
  'sheet.disclosures': 'Avisos',

  'status.updated': 'Resultados actualizados para {pm} µg/m³, {category}.',
  'status.invalid': 'El valor de PM2.5 necesita corrección antes de mostrar la orientación.',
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

/** Singular and plural student count in the active language. */
export function formatStudentCount(lang, count) {
  const n = Math.max(1, Math.round(Number.isFinite(Number(count)) ? Number(count) : 1));
  return t(lang, n === 1 ? 'student.one' : 'student.other', { n: formatNumber(lang, n, 0) });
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
