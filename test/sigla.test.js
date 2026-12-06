// Sigla della pubblicazione come nei rimandi tra le pubblicazioni.
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const { pageAt, pubRef } = carica(process.argv[2])._test;

assert.strictEqual(pubRef('w', '202301'), 'w23.01');
assert.strictEqual(pubRef('w', '20120301'), 'w12 1/3');
assert.strictEqual(pubRef('w', '20111015'), 'w11 15/10');
assert.strictEqual(pubRef('w', '20120301', true), 'w12 3/1');
assert.strictEqual(pubRef('mwb', '20230100'), 'mwb23.01');
assert.strictEqual(pubRef('lfb', ''), 'lfb');
assert.strictEqual(pubRef('it', 'altro'), 'it');
assert.strictEqual(pubRef('video', 'x'), '');

// pagina del paragrafo: l'ultimo cambio prima di lui nell'ordine del testo (la didascalia 63 sta tra 50 e 54)
const pages = [[1, 2], [42, 3], [63, 6], [54, 7]];
const order = [1, 2, 42, 50, 63, 54, 55];
assert.strictEqual(pageAt(pages, 2, order), 2);
assert.strictEqual(pageAt([[1, 8], [5, 9]], 2, [2, 1, 5]), 8); // prima del primo cambio: la prima pagina
assert.strictEqual(pageAt(pages, 50, order), 3);
assert.strictEqual(pageAt(pages, 63, order), 6);
assert.strictEqual(pageAt(pages, 55, order), 7);
assert.strictEqual(pageAt(pages, 99, order), null);
assert.strictEqual(pageAt(undefined, 2, order), null);
