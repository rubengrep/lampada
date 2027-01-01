// Printed edition: the whole-page drawings leave the text, once each and in order; the other images stay.
const assert = require('assert');
const { printPages } = require('./fake-obsidian').loadPlugin(process.argv[2])._test;
const r = printPages('# Title\n\n![[11_I_seg_01.svg]]\n\n![[11_I_seg_01.svg]]\n\n![[11_I_seg_02.svg]]\n\nText\n\n![[11_univ_cnt_1.jpg]]\n\n![[map.svg]]');
assert.deepStrictEqual(r.files, ['11_I_seg_01.svg', '11_I_seg_02.svg']);
assert.ok(!r.body.includes('_seg_') && r.body.includes('11_univ_cnt_1.jpg') && r.body.includes('map.svg') && r.hasText);
assert.strictEqual(printPages('**SONG 1** <span class="lmp-pid"></span>\n# Title\n![[12_E_sub.svg]]').hasText, false);
assert.deepStrictEqual(printPages('Text').files, []);
console.log('print-pages ok');
