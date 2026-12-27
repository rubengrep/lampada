// Publications in any language: what is recognised without a card (numbers, scripts) and the cards of French, Portuguese, German.
// Real words from the publications of January 2026.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { BibleData, citedParsIn, findDocLabel, langOfMeps, mapImages, mepsOf, monthStart, noRuby, parseNameIndex, norm, plainText, studyWeeks, placesInText, highlightParts, wordKey, terms, weekFromNumbers, weekStartFromLabel } = loadPlugin(process.argv[2])._test;

// Weeks: from the words where there is a card, from the numbers alone elsewhere
for (const l of ['5-11 JANVIER', '5-11 DE JANEIRO', '5.-11. JANUAR']) assert.strictEqual(weekStartFromLabel(l, '202601'), '2026-01-05', l);
assert.strictEqual(weekStartFromLabel('2-8 DE MARÇO', '202603'), '2026-03-02');
assert.strictEqual(weekStartFromLabel('2.-8. MÄRZ', '202603'), '2026-03-02');
assert.strictEqual(weekStartFromLabel('23 FÉVRIER–1er MARS', '202601'), '2026-02-23');
for (const l of ['3월 2-8일', '2—8 марта 2026 года', '2026年3月2日-8日', '٢-٨ مارس']) assert.strictEqual(weekFromNumbers(l, monthStart('202603')), '2026-03-02', l);
assert.strictEqual(weekFromNumbers('1. テーマ', monthStart('202603')), null);
const toc = '### 2026年3月2日-8日\n\n[[a|A]]\n\n### 2026年3月9日-15日\n\n[[b|B]]';
assert.deepStrictEqual(studyWeeks(toc, '202601'), [['2026-03-02', 'a'], ['2026-03-09', 'b']]);

// Digits and marks of other scripts
assert.strictEqual(plainText('٣:١٦'), '3:16');
assert.strictEqual(noRuby('<ruby>神<rt>かみ</rt></ruby>'), '<ruby>神</ruby>');

// Names of the English Bible with pronunciation marks: search, word study, places
assert.strictEqual(norm('Sa·marʹi·a'), 'samaria');
for (const l of ['en', 'fr']) assert.deepStrictEqual(terms('Sa·marʹi·a', l), terms('Samaria', l), l);
const hit = (w, s) => highlightParts(wordKey(w), s).filter((x) => x.hit).map((x) => x.s);
assert.deepStrictEqual([hit('Samaria', 'into Sa·marʹi·a, and'), hit('Sa·marʹi·a', 'Samaria'), hit('Maria', 'Sa·marʹi·a'), hit('Troas', 'from Troʹas.')], [['Sa·marʹi·a'], ['Samaria'], [], ['Troʹas']]);
assert.deepStrictEqual(placesInText([[11, 'from Troʹas to Samʹo·thrace']], [{ name: 'Troas', aliases: [], maps: [] }, { name: 'Samothrace', aliases: [], maps: [] }]).seq.map((p) => p.name), ['Troas', 'Samothrace']);

// References: number before, after or missing; names told apart only by an accent
const bible = (lang, books) => {
  const b = new BibleData({ settings: {}, app: {} });
  const verses = {};
  for (const n of Object.keys(books)) for (const [c, v] of [[1, 5], [3, 16], [4, 8]]) verses[String(n).padStart(2, '0') + String(c).padStart(3, '0') + String(v).padStart(3, '0')] = 1;
  b.useIndex({ lang, title: 'x', books: Object.fromEntries(Object.entries(books).map(([n, [title, abbr]]) => [n, { title, abbr, file: `b${n}`, chapters: 5 }])), verses });
  return (s) => { const r = b.parseReference(s); return r && [r.book, r.chapter, r.verse]; };
};
let ref = bible('T', { 18: ['Jó', 'Jó'], 43: ['João', 'Jo'] });
assert.deepStrictEqual([ref('Jó 3:16'), ref('Jo 3:16'), ref('João 3:16')], [[18, 3, 16], [43, 3, 16], [43, 3, 16]]);
ref = bible('X', { 1: ['1. Mose (Genesis)', '1. Mo.'], 11: ['1. Könige', '1. Kö.'], 46: ['1. Korinther', '1. Ko.'] });
assert.deepStrictEqual([ref('1. Mose 1:5'), ref('1Mo 1:5'), ref('1. Kö. 4:8'), ref('1. Ko. 4:8')], [[1, 1, 5], [1, 1, 5], [11, 4, 8], [46, 4, 8]]);
ref = bible('U', { 43: ['Иоанна', 'Ин'], 62: ['1 Иоанна', '1Ин'] });
assert.deepStrictEqual([ref('Иоанна 3:16'), ref('1 Иоанна 4:8')], [[43, 3, 16], [62, 4, 8]]);

// Hebrew: chapters written with letters, as in its publications; vowel points don't count in a search
const he = { 10: ['שמואל ב׳\u200f', 'שמ״ב'], 19: ['תהלים', 'תהל׳\u200f'], 43: ['יוחנן', 'יוח׳\u200f'], 62: ['יוחנן א׳\u200f', 'יוח״א'] };
ref = bible('Q', he);
assert.deepStrictEqual([ref('יוחנן ג׳:16'), ref('יוח״א ד׳:\u200f8'), ref('שמואל ב׳ ג׳:16'), ref('תהלים 3:16')], [[43, 3, 16], [62, 4, 8], [10, 3, 16], [19, 3, 16]]);
assert.deepStrictEqual([ref('תהלים ג׳'), ref('שמואל ב׳'), ref('שלום')], [[19, 3, undefined], [10, undefined, undefined], null]);
assert.strictEqual(plainText('(תהל׳ קי״ט:33–35; אס׳ ז׳:1–ט׳:32; דב׳ ט״ו:2)'), '(תהל׳ 119:33–35; אס׳ 7:1–9:32; דב׳ 15:2)');
assert.strictEqual(norm('אַהֲבָה'), 'אהבה');

// The cards
assert.deepStrictEqual(findDocLabel('**KAPITEL 23** ^p1'), { kind: 'Capitolo', num: 23, line: 0 });
assert.deepStrictEqual(findDocLabel('**LEÇON 01** ^p1'), { kind: 'Lezione', num: 1, line: 0 });
const par = '**<sup>7</sup>** Eins. ^p10\n\n**<sup>8</sup>** Zwei. ^p11';
for (const l of ['w18.03 25 Abs. 7-8', 'w18.03 25 § 7-8', 'w18.03 25 §§ 7-8']) assert.deepStrictEqual(citedParsIn(par, null, l).pars, [10, 11], l);
assert.deepStrictEqual(mapImages('![[a.jpg]]\n\n**KARTE:** Jona ^p16'), [{ img: 'a.jpg', title: 'Jona' }]);
assert.deepStrictEqual(parseNameIndex('Acmeta (Voir Ecbatane)')[0].names, ['Ecbatane', 'Acmeta']);

// Codes of the backup
assert.deepStrictEqual([langOfMeps(7), mepsOf('J'), langOfMeps(9999)], ['J', 7, 'meps9999']);

// Search: scripts without spaces, same stem
assert.ok(terms('神の王国', 'ja').some((w) => terms('王国', 'ja').includes(w)));
assert.strictEqual(terms('réunions', 'fr')[0], terms('réunion', 'fr')[0]);
assert.strictEqual(terms('Versammlungen', 'de')[0], terms('Versammlung', 'de')[0]);
