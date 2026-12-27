// SCRABB: which cards the relationship map shows, how they settle, the stops of a saved route.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { nearby, graphStep, routeStops } = loadPlugin(process.argv[2])._test;

// a – b – c – d
const rel = new Map(Object.entries({ a: ['b'], b: ['a', 'c'], c: ['b', 'd'], d: ['c'] }).map(([k, v]) => [k, new Map(v.map((x) => [x, true]))]));
const idx = { rel, get: (p) => ({ path: p }) };
const all = () => true;
assert.deepStrictEqual([...nearby(idx, 'a', 2, all)], [['a', 0], ['b', 1], ['c', 2]]);
assert.deepStrictEqual([...nearby(idx, 'a', 9, (e) => e.path !== 'c').keys()], ['a', 'b'], 'a hidden card stops the visit');
assert.deepStrictEqual([...nearby(idx, 'b', 9, all, 3).keys()], ['b', 'a', 'c'], 'at most max, the nearest ones');

const n = (x, y) => ({ x, y, vx: 0, vy: 0 });
const [c, linked, alone] = [Object.assign(n(0, 0), { fx: 0, fy: 0 }), n(300, 0), n(0, 0)]; // two in the same point
for (let i = 0; i < 300; i++) graphStep([c, linked, alone], [{ a: c, b: linked, strong: true }], c, 1);
const far = (p) => Math.hypot(p.x, p.y);
assert.deepStrictEqual([c.x, c.y], [0, 0], 'the center stays');
assert.ok(far(linked) > 80 && far(linked) < 200, `linked card at a readable distance: ${far(linked)}`);
assert.ok(far(alone) > 40, 'overlapping cards move apart');

const places = { A: { lat: 1 }, B: { lat: 2 }, C: { lat: 3 } };
assert.deepStrictEqual(routeStops({ names: ['X', 'A', 'Y', 'B', 'C'], sea: [true, false, true, false] }, (x) => places[x]),
  { stops: [places.A, places.B, places.C], sea: [true, false], missing: ['X', 'Y'] });
console.log('ok');
