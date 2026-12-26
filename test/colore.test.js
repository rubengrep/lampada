// Cambiare colore a un'evidenziazione tiene lo stesso id (la nota collegata resta collegata) e segna la modifica.
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const exp = carica(process.argv[2]);
const pl = Object.create((exp.default || exp).prototype);
const m = { id: 'a', b: 1, c: 1, color: 'yellow', ranges: [{ v: 1, s: 0, e: 3 }], src: 'jwl', t: 1 };
let saves = 0;
Object.assign(pl, { marks: [m], requestSave: () => saves++ });
pl.recolorMark(m, 'yellow');
assert.strictEqual(saves, 0, 'stesso colore: niente da salvare');
pl.recolorMark(m, 'green');
assert.deepStrictEqual([m.id, m.color, m.mod, saves, pl.marks.length], ['a', 'green', true, 1, 1]);
assert.ok(m.t > 1, 'vince sugli altri dispositivi');
