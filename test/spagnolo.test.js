// Spagnolo: parole vere delle pubblicazioni (w y mwb de enero de 2026, es26, nwtsty, Perspicacia).
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const { citedParsIn, dayTextIn, docParList, findDocLabel, langOfMeps, mepsOf, placeEntries, placeList, mapImages, pubRef, stem, terms, weekStartFromLabel, splitSentences } = carica(process.argv[2])._test;

// Settimane: indice della Torre di Guardia, articolo, Guida
assert.strictEqual(weekStartFromLabel('del 2 al 8 de marzo de 2026', '202601'), '2026-03-02');
assert.strictEqual(weekStartFromLabel('del 30 de marzo de 2026 al 5 de abril de 2026', '202601'), '2026-03-30');
assert.strictEqual(weekStartFromLabel('16-22 DE MARZO DE 2026', '202601'), '2026-03-16');
assert.strictEqual(weekStartFromLabel('26 DE ENERO A 1 DE FEBRERO', '202601'), '2026-01-26');
assert.strictEqual(weekStartFromLabel('5-11 de enero', '202601'), '2026-01-05');
assert.strictEqual(weekStartFromLabel('28 de diciembre de 2026 a 3 de enero de 2027', '202611'), '2026-12-28');
// Le altre lingue restano come prima
assert.strictEqual(weekStartFromLabel('26 gennaio–1° febbraio', '202601'), '2026-01-26');
assert.strictEqual(weekStartFromLabel('DECEMBER 29, 2025–JANUARY 4, 2026', '202511'), '2025-12-29');

assert.deepStrictEqual(findDocLabel('**CAPÍTULO 23** ^p1\n\n# X'), { kind: 'Capitolo', num: 23, line: 0 });
assert.deepStrictEqual(findDocLabel('**Apéndice A** ^p1'), { kind: 'Appendice', num: 'A', line: 0 });
assert.deepStrictEqual(docParList('**1.** ¿Qué? ^p40\n\nRespuesta ^p41\n\nTexto. ^p7'), [40, 7], 'i campi risposta non sono paragrafi');
const par = '**<sup>7</sup>** Uno. ^p10\n\n**<sup>8</sup>** Dos. ^p11';
assert.deepStrictEqual(citedParsIn(par, null, 'w18.03 25 párrs. 7-8').pars, [10, 11]);
assert.deepStrictEqual(citedParsIn(par, null, 'w18.03 25 párr. 8').pars, [11]);
assert.strictEqual(pubRef('w', '20020715', 'dm'), 'w02 15/7');
assert.strictEqual(dayTextIn('## Jueves 1 de enero\n\n_Tema_ ^p2\n\nTexto.', 1, 'enero').theme, 'Tema');
assert.strictEqual(langOfMeps(1), 'S');
assert.strictEqual(mepsOf('S'), 1);

// Cartine
assert.deepStrictEqual(placeList('Lugares del mapa ^p3\n\n- Betsaida ^p4'), [['Betsaida']]);
assert.strictEqual(placeEntries([{ raw: 'Carmelo, Mte.', files: ['a'] }])[0].name, 'Monte Carmelo');
assert.deepStrictEqual(mapImages('![[a.jpg]]\n\n**MAPA:** Jonás ^p16'), [{ img: 'a.jpg', title: 'Jonás' }]);

// Ricerca: stessa radice nelle forme diverse; «fe» si trova
const same = (...w) => assert.strictEqual(new Set(w.map((x) => terms(x, 'es')[0])).size, 1, w.join(' '));
same('perdón', 'perdonar', 'perdonado', 'perdonaron', 'perdones');
same('hijo', 'hijos');
same('voz', 'voces');
same('ángel', 'ángeles');
same('oración', 'oraciones');
same('congregación', 'congregaciones');
same('predicar', 'predicación', 'predicando');
assert.deepStrictEqual(terms('la fe de los hombres', 'es'), ['fe', stem('hombre', 'es')]);
assert.strictEqual(splitSentences('Vino en el año 33 e. c. Después murió. ¿Por qué? “Dios ama”.').length, 3);
console.log('OK spagnolo');
