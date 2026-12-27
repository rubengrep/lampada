// data.json between two devices (Syncthing): the other's changes are merged with ours, not overwritten.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { mergeData } = loadPlugin(process.argv[2])._test;

const base = { settings: { bibleLang: 'I', symbol: 'nwtsty', hoverPreview: true }, last: { book: 1, chapter: 1, t: 10 }, ui: { libLast: { doc: 'a' }, citeOpen: { w: true } } };
// Here: changed hoverPreview and citeOpen. On the other: changed symbol and libLast, and read further in the Bible.
const mine = { settings: { ...base.settings, hoverPreview: false }, last: { book: 1, chapter: 2, t: 20 }, ui: { ...base.ui, citeOpen: { w: false } } };
const theirs = { settings: { ...base.settings, symbol: 'nwt' }, last: { book: 43, chapter: 3, t: 30 }, ui: { ...base.ui, libLast: { doc: 'b' } } };
const m = mergeData(base, mine, theirs);
assert.strictEqual(m.settings.hoverPreview, false, 'la nostra modifica resta');
assert.strictEqual(m.settings.symbol, 'nwt', 'quella dell’altro arriva');
assert.deepStrictEqual(m.ui.libLast, { doc: 'b' });
assert.deepStrictEqual(m.ui.citeOpen, { w: false });
assert.strictEqual(m.last.book, 43, 'dove si legge: il più recente');
// Nothing changed here: the other wins everything.
assert.deepStrictEqual(mergeData(base, base, theirs).settings, theirs.settings);
// Entry removed here: stays removed.
assert.ok(!('libLast' in mergeData(base, { ...base, ui: { citeOpen: base.ui.citeOpen } }, base).ui));
console.log('OK data.json tra dispositivi');
