// Sigla della pubblicazione come nei rimandi tra le pubblicazioni.
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const { pubRef } = carica(process.argv[2])._test;

assert.strictEqual(pubRef('w', '202301'), 'w23.01');
assert.strictEqual(pubRef('w', '20120301'), 'w12 1/3');
assert.strictEqual(pubRef('w', '20111015'), 'w11 15/10');
assert.strictEqual(pubRef('w', '20120301', true), 'w12 3/1');
assert.strictEqual(pubRef('mwb', '20230100'), 'mwb23.01');
assert.strictEqual(pubRef('lfb', ''), 'lfb');
assert.strictEqual(pubRef('it', 'altro'), 'it');
assert.strictEqual(pubRef('video', 'x'), '');
