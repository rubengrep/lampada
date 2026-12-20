// Numero del capitolo (o lettera dell'appendice) dalle prime righe di un documento.
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const { findDocLabel } = carica(process.argv[2])._test;

assert.deepStrictEqual(findDocLabel('**Capitolo 4** ^p1\n\n# Segretario'), { kind: 'Capitolo', num: 4, line: 0 });
assert.deepStrictEqual(findDocLabel('**Appendice A** ^p1\n\n# Lavori'), { kind: 'Appendice', num: 'A', line: 0 });
assert.strictEqual(findDocLabel('**Studio a**\n\ntesto'), null); // lettere solo per le appendici
console.log('OK etichette');
