// Point of a place marked by the student on the navigable map (field `coordinate` of the card).
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { scrabbCoord } = loadPlugin(process.argv[2])._test;

assert.deepStrictEqual(scrabbCoord('31.7683, 35.2137'), { lat: 31.7683, lon: 35.2137 });
assert.deepStrictEqual(scrabbCoord([31.5, -35]), { lat: 31.5, lon: -35 }, 'scritto come elenco');
assert.strictEqual(scrabbCoord('95, 10'), null, 'latitudine impossibile');
assert.strictEqual(scrabbCoord('Gerusalemme'), null);
assert.strictEqual(scrabbCoord(undefined), null);
