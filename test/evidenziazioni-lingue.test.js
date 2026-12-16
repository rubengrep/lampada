// Copia delle evidenziazioni in un'altra lingua: le parole evidenziate in italiano cadono sulle parole giuste in inglese.
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const { mapRange, findWords, sentences } = carica(process.argv[2])._test;
const words = (s) => (s.match(/[\p{L}\p{N}]+(?:[:.\-–’'][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu) || []);

const it = words('“Chi sei?”, chiese Boaz. Rut, forse con voce tremula, rispose: “Sono Rut la tua schiava, e devi stendere il lembo della tua veste sulla tua schiava, perché sei un ricompratore” (Rut 3:9). Alcuni commentatori moderni hanno cercato di insinuare che le azioni di Rut avessero una connotazione sessuale, ma ignorano due semplici fatti.');
const en = words('“Who are you?” he asked. Ruth replied, perhaps with a tremor in her voice: “I am Ruth your slave girl, and you must spread out your skirt over your slave girl, for you are a repurchaser.” (Ruth 3:9) Some modern interpreters have sought to imply that there were some sexual undertones in Ruth’s actions and words, but they ignore two simple facts.');
const text = (w, r) => w.slice(r.s, r.e < 0 ? undefined : r.e + 1).join(' ');
const range = (w, from, to) => ({ s: w.indexOf(from), e: w.indexOf(to, w.indexOf(from)) });

assert.ok(sentences(it).length >= 3, 'frasi');
assert.deepStrictEqual(mapRange(it, en, { s: 0, e: -1 }), { s: 0, e: -1 }, 'tutto il paragrafo');
assert.deepStrictEqual(mapRange(it, en, { s: 0, e: it.length - 1 }), { s: 0, e: en.length - 1 }, 'dalla prima all’ultima parola');
// Una frase intera: l'ultima («Alcuni commentatori … fatti.») → «Some modern … facts.»
const last = mapRange(it, en, range(it, 'Alcuni', '.'));
assert.strictEqual(text(en, last), text(en, range(en, 'Some', '.')), 'frase intera');
// Un pezzo tra due punti fermi (le virgolette): «Sono Rut … ricompratore» → vicino a «I am Ruth … repurchaser»
const q = mapRange(it, en, range(it, 'Sono', 'ricompratore'));
const want = range(en, 'I', 'repurchaser');
assert.ok(Math.abs(q.s - want.s) <= 1 && Math.abs(q.e - want.e) <= 2, `citazione: ${text(en, q)}`);
// Con l'AI: le parole restituite si cercano nel testo, senza badare a maiuscole; la più vicina a quella stimata.
const both = en.map((w, i) => (w === 'your' && en[i + 1] === 'slave' ? i : -1)).filter((i) => i >= 0); // «your slave girl» c'è due volte
assert.deepStrictEqual(findWords(en, words('Your Slave girl'), both[1] - 1), { s: both[1], e: both[1] + 2 }, 'la più vicina');
assert.deepStrictEqual(findWords(en, words('your slave girl'), 0), { s: both[0], e: both[0] + 2 });
assert.strictEqual(findWords(en, words('non esiste'), 0), null);
