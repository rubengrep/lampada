// Publication symbol as in the cross-references between publications.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { pageAt, pubRef } = loadPlugin(process.argv[2])._test;

assert.strictEqual(pubRef('w', '202301'), 'w23.01');
assert.strictEqual(pubRef('w', '20120301'), 'w12 1/3');
assert.strictEqual(pubRef('w', '20111015'), 'w11 15/10');
assert.strictEqual(pubRef('w', '20120301', 'md'), 'w12 3/1');
assert.strictEqual(pubRef('mwb', '20230100'), 'mwb23.01');
assert.strictEqual(pubRef('lfb', ''), 'lfb');
assert.strictEqual(pubRef('it', 'altro'), 'it');
assert.strictEqual(pubRef('video', 'x'), '');

// page of the paragraph: the last change before it in text order (caption 63 is between 50 and 54)
const pages = [[1, 2], [42, 3], [63, 6], [54, 7]];
const order = [1, 2, 42, 50, 63, 54, 55];
assert.strictEqual(pageAt(pages, 2, order), 2);
assert.strictEqual(pageAt([[1, 8], [5, 9]], 2, [2, 1, 5]), 8); // before the first change: the first page
assert.strictEqual(pageAt(pages, 50, order), 3);
assert.strictEqual(pageAt(pages, 63, order), 6);
assert.strictEqual(pageAt(pages, 55, order), 7);
assert.strictEqual(pageAt(pages, 99, order), null);
assert.strictEqual(pageAt(undefined, 2, order), null);
