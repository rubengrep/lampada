
// Interface language: t() translates from the English text, with {values}; without a translation the English stays.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadPlugin } = require('./fake-obsidian.js');
const { _test } = loadPlugin();
const { setLang, lang, t, tLabel, addStrings, contentLang } = _test.i18n;

assert.strictEqual(setLang('auto'), 'it'); // Obsidian's language (fake: it)
assert.strictEqual(t('Language'), 'Lingua');
assert.strictEqual(t('{n} documents', { n: 3 }), '3 documenti');
addStrings('it', { 'Test {x}': 'Prova {x}' });
assert.strictEqual(t('Test {x}', { x: 1 }), 'Prova 1');
assert.strictEqual(tLabel('Prova {x}', { x: 1 }), 'Prova 1');
assert.strictEqual(setLang('fr-CA'), 'fr');
assert.strictEqual(setLang('ja'), 'en'); // no translations: English
assert.strictEqual(t('Language'), 'Language');
assert.strictEqual(t('Normal##plural'), 'Normal');
assert.strictEqual(t(undefined), undefined);
assert.strictEqual(lang(), 'en');
assert.strictEqual(contentLang({ bibleLang: 'E' }), 'en');
assert.strictEqual(contentLang({}), 'it');

// Words kept in Italian in the data are recognised in every language.
assert.strictEqual(tLabel('Approfondimenti'), 'Study notes');
assert.strictEqual(tLabel('Testo sconosciuto'), 'Testo sconosciuto');
assert.strictEqual(setLang('es'), 'es');
assert.strictEqual(tLabel('Approfondimenti'), 'Notas de estudio');
assert.strictEqual(t('Language'), 'Idioma');
assert.strictEqual(t('Test {x}', { x: 1 }), 'Test 1');
assert.strictEqual(contentLang({ bibleLang: 'S' }), 'es');
setLang('it');

// Every text in the code has its translation, every language has the same texts, with the same {values}.
const src = path.join(__dirname, '../src');
const read = (l) => new Function(fs.readFileSync(path.join(src, `lang/${l}.js`), 'utf8').replace(/^[\s\S]*?export default/, 'return'))();
const it = read('it');
const es = read('es');
const others = ['es', 'fr', 'pt', 'de'].map(read);
for (const d of others) assert.deepStrictEqual(Object.keys(d).sort(), Object.keys(it).sort());
const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
for (const d of [it, ...others]) for (const [k, v] of Object.entries(d)) assert.strictEqual(vars(v), vars(k), `different values in: ${k}`);
assert.strictEqual(new Set(Object.values(it)).size, Object.keys(it).length, 'two texts with the same Italian: tLabel() needs one');
for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.js') && x !== 'i18n.js' && !x.includes('.sync-conflict-'))) {
  for (const m of fs.readFileSync(path.join(src, f), 'utf8').matchAll(/\bt\(('(?:[^'\\\n]|\\.)*')/g)) {
    const k = new Function(`return ${m[1]}`)();
    assert.ok(k in it, `${f}: no translation for "${k}"`);
  }
}
// {risposta} is written by users in their own prompts (study.js looks for it): never translated.
assert.ok([it, ...others].flatMap((d) => Object.entries(d)).filter(([k]) => k.includes('in the prompt, the item')).every(([k, v]) => k.includes('{risposta}') && v.includes('{risposta}')));
console.log('ok');
