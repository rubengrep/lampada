// Chapter number (or appendix letter) from the first lines of a document.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { findDocLabel } = loadPlugin(process.argv[2])._test;

assert.deepStrictEqual(findDocLabel('**Capitolo 4** ^p1\n\n# Segretario'), { kind: 'Capitolo', num: 4, line: 0 });
assert.deepStrictEqual(findDocLabel('**Appendice A** ^p1\n\n# Lavori'), { kind: 'Appendice', num: 'A', line: 0 });
assert.strictEqual(findDocLabel('**Studio a**\n\ntesto'), null); // letters only for appendices
console.log('OK etichette');
