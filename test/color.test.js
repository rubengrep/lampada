// Changing the colour of a highlight keeps the same id (the linked note stays linked) and marks the change.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const exp = loadPlugin(process.argv[2]);
const pl = Object.create((exp.default || exp).prototype);
const m = { id: 'a', b: 1, c: 1, color: 'yellow', ranges: [{ v: 1, s: 0, e: 3 }], src: 'jwl', t: 1 };
let saves = 0;
Object.assign(pl, { marks: [m], requestSave: () => saves++ });
pl.recolorMark(m, 'yellow');
assert.strictEqual(saves, 0, 'stesso colore: niente da salvare');
pl.recolorMark(m, 'green');
assert.deepStrictEqual([m.id, m.color, m.mod, saves, pl.marks.length], ['a', 'green', true, 1, 1]);
assert.ok(m.t > 1, 'vince sugli altri dispositivi');
