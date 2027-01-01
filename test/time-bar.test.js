// Time bar: which card gives the time of a chapter, from the dates and the text only.
const assert = require('assert');
const { focusOf, named, packRows } = require('./fake-obsidian').loadPlugin(process.argv[2])._test;
const c = (name, tipo, corsia, anno, fine = null, ref = null) => ({ name, path: name, tipo, corsia, anno, fine, refs: ref ? [{ ref: { book: ref[0], chapter: ref[1] } }] : [] });
const cards = [c('Isaia', 'persona', 'Profeti', -778, -732), c('Acaz', 'persona', 'Re di Giuda', -762, -746, [12, 16]), c('Ezechia', 'persona', 'Re di Giuda', -746, -716),
  c('Oshea', 'persona', 'Re d’Israele', -758, -740, [12, 17]), c('Caduta di Samaria', 'evento', null, -740, null, [12, 17]), c('Acazia (re di Giuda)', 'persona', 'Re di Giuda', -906, -905),
  c('Caduta di Babilonia', 'evento', null, -539, null, [23, 45]), c('Senza data', 'persona', 'Profeti', null)];
const f = (book, chapter, name, text = '') => (focusOf(cards, { book, chapter, names: [name], text }) || {}).name;
assert.strictEqual(f(23, 45, 'ISAIA'), 'Isaia', 'a prophecy stays in the time of its prophet, not of what it foretells');
assert.strictEqual(f(12, 16, '2 Re'), 'Acaz');
assert.strictEqual(f(12, 17, '2 Re'), 'Caduta di Samaria', 'an event is more precise than a reign');
assert.strictEqual(f(12, 18, '2 Re', 'Ezechìa, figlio di Àcaz. Ezechìa fece ciò che era giusto'), 'Ezechia', 'the one named most, accents aside');
cards.push(c('Babilonia (potenza mondiale)', 'periodo', 'Potenze mondiali', -632, -539, [27, 2]));
assert.strictEqual(f(27, 2, 'DANIELE'), undefined, 'a world power is the background, not the time of the chapter');
cards.push(c('Assuero (Serse I)', 'persona', 'Sovrani delle potenze', -496, -475), c('Ciro il Grande', 'persona', 'Sovrani delle potenze', -539, -530, [23, 45]));
assert.strictEqual(f(17, 1, 'Ester', 'Ai giorni di Assuèro'), 'Assuero (Serse I)', 'a ruler gives the time when nobody else does');
assert.strictEqual(f(23, 45, 'Isaia', 'Ciro'), 'Isaia', 'but never before the others');
assert.strictEqual(f(1, 1, 'Genesi', 'In principio Dio creò'), undefined);
// Namesakes
cards.push(c('Osea', 'persona', 'Profeti', -804, -745), c('Zaccaria', 'persona', 'Profeti', -520, -518), c('Zaccaria (re d’Israele)', 'persona', 'Re d’Israele', -791),
  c('Ieoram (re d’Israele)', 'persona', 'Re d’Israele', -917, -905), c('Ieoram (re di Giuda)', 'persona', 'Re di Giuda', -913, -906));
const by = (name) => cards.find((e) => e.name === name);
const who = (book, chapter, focus, text) => [...named(cards, { book, chapter, text }, by(focus))].sort();
assert.deepStrictEqual(who(12, 17, 'Caduta di Samaria', 'Nel 12º anno di Àcaz, Osèa, figlio di Ela'), ['Acaz', 'Caduta di Samaria', 'Oshea'], 'the king whose verses are here, not the prophet; and the event');
assert.deepStrictEqual(who(28, 1, 'Osea', 'La parola di Geova rivolta a Osèa'), ['Osea'], 'in his own book it is the prophet');
assert.deepStrictEqual(who(12, 18, 'Ezechia', 'Sua madre si chiamava Abi, figlia di Zaccarìa. Ezechìa'), ['Ezechia'], 'neither of the two is of that time');
assert.deepStrictEqual(who(12, 8, 'Acazia (re di Giuda)', 'Ieoràm, figlio di Àcab, e Ieoràm, figlio di Giosafat').length, 2, 'both kings of that time');
cards.push(c('Manasse', 'persona', 'Re di Giuda', -716, -662));
assert.strictEqual(f(7, 6, 'Giudici', 'Gedeone, la famiglia più piccola di Manasse'), undefined, 'the tribe, not the king who came later');
assert.deepStrictEqual(who(12, 9, 'Caduta di Samaria', 'Ieoràm, figlio di Àcab, re d’Israele. Iorèm'), ['Ieoram (re d’Israele)'], 'called as on the card');
assert.deepStrictEqual(who(12, 15, 'Osea', 'Osèa, figlio di Ela'), ['Osea'], 'the card of the band stays lit');
assert.deepStrictEqual(who(12, 15, 'Isaia', 'Osèa, figlio di Ela'), ['Oshea'], 'in the historical books the king, not the prophet');
// Rows: those on screen take the top ones, whatever is stacked further away; no overlap.
assert.deepStrictEqual(packRows([[0, 50], [10, 60], [20, 70], [100, 150], [140, 190]], [90, 200]), [0, 1, 2, 0, 1]);
assert.deepStrictEqual(packRows([[0, 120], [10, 60], [110, 150]], [100, 200]), [0, 1, 1]);
