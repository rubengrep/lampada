// Lingua dell'interfaccia: t() traduce dal testo italiano, con {valori}; senza traduzione resta l'italiano.
const assert = require('assert');
const { carica } = require('./obsidian-finto.js');
const { _test } = carica();
const { setLang, lang, t, addStrings, contentLang } = _test.lingua;

assert.strictEqual(setLang('auto'), 'it'); // la lingua di Obsidian (finta: it)
assert.strictEqual(t('Lingua'), 'Lingua');
assert.strictEqual(t('{n} documenti', { n: 3 }), '3 documenti');
assert.strictEqual(setLang('fr'), 'en'); // senza traduzioni → inglese
assert.strictEqual(t('Lingua'), 'Language');
addStrings('en', { 'Prova {x}': 'Test {x}' });
assert.strictEqual(t('Prova {x}', { x: 1 }), 'Test 1');
assert.strictEqual(t('Testo senza traduzione'), 'Testo senza traduzione');
assert.strictEqual(lang(), 'en');
assert.strictEqual(contentLang({ bibleLang: 'E' }), 'en');
assert.strictEqual(contentLang({}), 'it');

// Spagnolo; un testo che manca ricade sull'inglese.
assert.strictEqual(setLang('es'), 'es');
assert.strictEqual(t('Lingua'), 'Idioma');
assert.strictEqual(t('Prova {x}', { x: 1 }), 'Test 1');
assert.strictEqual(contentLang({ bibleLang: 'S' }), 'es');
setLang('it');

// Ogni testo tradotto deve avere gli stessi {valori} dell'italiano, e ogni lingua gli stessi testi.
const leggi = (l) => new Function(require('fs').readFileSync(require('path').join(__dirname, `../src/lingue/${l}.js`), 'utf8').replace(/^[\s\S]*?export default/, 'return'))();
const dict = leggi('en');
for (const d of [dict, leggi('es')]) {
  for (const [k, v] of Object.entries(d)) {
    const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    assert.strictEqual(vars(v), vars(k), `valori diversi in: ${k}`);
  }
  assert.deepStrictEqual(Object.keys(dict).filter((k) => !(k in d)), [], 'testi senza traduzione');
}
console.log('ok');
