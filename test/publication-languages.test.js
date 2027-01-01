// One library per language: separate folders, highlights and answers of the chosen language.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const exp = loadPlugin(process.argv[2]);
const Plugin = exp.default || exp;
const { dataDir, langRoot, BibleData, i18n: { pubLangs } } = exp._test;

const it = { rootFolder: '.lampada/markdown', bibleLang: 'I', symbol: 'nwtsty' };
const en = { ...it, bibleLang: 'E' };
assert.strictEqual(langRoot(it), '.lampada/markdown', 'l’italiano resta dov’era');
assert.strictEqual(langRoot({ rootFolder: '.lampada/markdown' }), '.lampada/markdown', 'senza lingua = italiano');
assert.strictEqual(langRoot(en), '.lampada/E/markdown');
assert.strictEqual(dataDir(it), '.lampada/data');
assert.strictEqual(dataDir(en), '.lampada/E/data');
assert.strictEqual(langRoot(it, 'E'), '.lampada/E/markdown', 'cartella di un’altra lingua');
// English Bible already in the main folder (earlier versions): English stays there, Italian goes into .lampada/I/.
const oldEn = { ...en, baseLang: 'E' };
assert.strictEqual(langRoot(oldEn), '.lampada/markdown', 'la biblioteca inglese di prima resta dov’era');
assert.strictEqual(dataDir(oldEn), '.lampada/data');
assert.strictEqual(langRoot(oldEn, 'I'), '.lampada/I/markdown');

// Starred languages first, in the order they were chosen, none twice
const codes = (s) => pubLangs(s).map(([c]) => c);
assert.deepStrictEqual(codes({ ...it, favLangs: ['G', 'E'] }), ['G', 'E', 'I', 'S', 'F', 'T', 'X']);
assert.deepStrictEqual(codes({ ...it, moreLangs: ['G'] }), ['I', 'E', 'S', 'F', 'T', 'X', 'G'], 'senza preferite: come prima');

// Bible in use: one per language
const bd = new BibleData({ settings: { ...en }, app: {} });
assert.strictEqual(bd.prefix, '.lampada/E/markdown/');
assert.strictEqual(bd.symbol, 'nwt', 'inglese senza scelta: nwt');
bd.setSymbol('nwtsty');
assert.deepStrictEqual(bd.plugin.settings.symbols, { E: 'nwtsty' });
assert.strictEqual(bd.plugin.settings.symbol, 'nwtsty', 'quella italiana non cambia');

// Highlights and answers
const pl = Object.create(Plugin.prototype);
Object.assign(pl, { settings: { ...it }, marks: [], answers: {}, requestSave: () => {} });
pl.addMark(1, 1, 'yellow', [{ v: 1, s: 0, e: 2 }]);
pl.setAnswer(123, 'tt1', 'risposta');
pl.settings.bibleLang = 'E';
pl.rebuildMarkIndex();
assert.strictEqual(pl.marksFor(1, 1).length, 0, 'in inglese non si vedono le evidenziazioni italiane');
const m = pl.addMark(1, 1, 'blue', [{ v: 1, s: 0, e: 1 }]);
assert.strictEqual(m.lang, 'E');
pl.setAnswer(123, 'tt1', 'answer');
assert.deepStrictEqual(Object.keys(pl.answers), ['123|tt1'], 'come in JW Library: una risposta per documento, in tutte le lingue');
assert.strictEqual(pl.answers['123|tt1'].v, 'answer');
pl.settings.bibleLang = 'I';
pl.rebuildMarkIndex();
assert.deepStrictEqual(pl.marksFor(1, 1).map((x) => x.color), ['yellow'], 'tornando all’italiano: solo le sue');
console.log('OK lingue delle pubblicazioni');
