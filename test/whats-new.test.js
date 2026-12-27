// What's new after an update (whats-new.js): sections of CHANGELOG.md between two versions.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian.js');
const { newsBetween, cmpVersion, olderNews, showTogether } = loadPlugin(process.argv[2])._test;

const md = '# Novità\n\n## 0.10.0 — 2026-11-23\n\n- dieci\n\n## 0.9.1 — 2026-11-21\n\n- nove uno\n\n## 0.9.0 — 2026-11-21\n\n- nove\n';
assert.ok(cmpVersion('0.10.0', '0.9.1') > 0, '0.10 viene dopo 0.9 (numeri, non testo)');
assert.strictEqual(cmpVersion('1.2', '1.2.0'), 0);
const v = (s) => [...s.matchAll(/^## (\S+)/gm)].map((m) => m[1]);
assert.deepStrictEqual(v(newsBetween(md, '0.9.0', '0.10.0')), ['0.10.0', '0.9.1'], 'da quella vista (esclusa) a quella installata');
assert.deepStrictEqual(v(newsBetween(md, null, '0.10.0')), ['0.10.0'], 'senza versione vista: solo quella installata');
assert.deepStrictEqual(v(newsBetween(md)), ['0.10.0', '0.9.1', '0.9.0'], 'tutte');
assert.strictEqual(newsBetween(md, '0.10.0', '0.10.0'), '', 'già vista: niente');
assert.ok(!newsBetween(md).includes('# Novità\n'), 'senza il titolo del file');
// «See earlier updates»: the versions before those shown
assert.deepStrictEqual(v(olderNews(md, newsBetween(md, null, '0.10.0'))), ['0.9.1', '0.9.0']);
assert.strictEqual(olderNews(md, newsBetween(md, null, '0.9.0')), '', 'la più vecchia: niente prima');
assert.strictEqual(olderNews('', newsBetween(md)), '');

// Two plugins updated together: a single window, even if the second arrives when it is already open; once closed, another is made.
(async () => {
  const app = {};
  const made = [];
  const make = (p) => (made.push({ parts: [p], opened: 0, addPart(x) { this.parts.push(x); }, open() { this.opened++; } }), made[made.length - 1]);
  const wait = () => new Promise((r) => setTimeout(r, 5));
  showTogether(app, 'a', 0, make);
  showTogether(app, 'b', 0, make);
  await wait();
  showTogether(app, 'c', 0, make);
  assert.deepStrictEqual(made.map((m) => [m.parts, m.opened]), [[['a', 'b', 'c'], 1]]);
  made[0].onDone();
  showTogether(app, 'd', 0, make);
  await wait();
  assert.deepStrictEqual(made.map((m) => m.opened), [1, 1]);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
