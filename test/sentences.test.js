// Sentence-by-sentence interlinear: splitting into sentences and pairing between two languages (Gale and Church).
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { splitSentences, alignSentences } = loadPlugin(process.argv[2])._test;
const splitTexts = (t) => splitSentences(t).map((x) => x.s);

assert.deepStrictEqual(splitTexts('Gesù pianse. Poi disse: “Lazzaro, vieni fuori!” E lui uscì.'), ['Gesù pianse.', 'Poi disse: “Lazzaro, vieni fuori!”', 'E lui uscì.']);
// abbreviations and initials do not end the sentence
assert.deepStrictEqual(splitTexts('Nel 33 E.V. Gesù morì. J. F. Rutherford scrisse molto, ecc. Fine.'), ['Nel 33 E.V. Gesù morì.', 'J. F. Rutherford scrisse molto, ecc. Fine.']);
// the reference after the period goes with the sentence before
assert.deepStrictEqual(splitTexts('They are spirits. (Ge 16:7; Re 22:8) Angels are powerful.'), ['They are spirits. (Ge 16:7; Re 22:8)', 'Angels are powerful.']);
const t = 'Uno. (Gv 3:16) Due.';
for (const x of splitSentences(t)) assert.strictEqual(t.slice(x.start, x.end).trim(), x.s, 'posizioni giuste');

// 1↔1 when the lengths match, 2↔1 when one language splits in two
const len = (a) => a.map((x) => x.length);
const it = ['Termine utilizzato per indicare boccette di profumo realizzate con una pietra di Alabastron, in Egitto.', 'Tali contenitori avevano un collo stretto che si poteva sigillare.'];
const en = ['A small perfume jar originally made of a stone found near Alabastron, Egypt.', 'Such containers were usually made with a narrow neck that could be sealed.'];
assert.deepStrictEqual(alignSentences(len(it), len(en)), [[0, 1, 0, 1], [1, 2, 1, 2]]);
assert.deepStrictEqual(alignSentences(len(['Frase corta.', 'Altra frase che dice qualcosa di più lungo.']), len(['Short sentence and another sentence that says something longer.'])), [[0, 2, 0, 1]]);
// too different: null, so the whole paragraph is shown
assert.strictEqual(alignSentences([20, 400, 30, 500, 25], [40]), null);
