// Insight in the SCRABB cards: the right person of the article, first paragraph and topics.
const assert = require('assert');
const { insightFor, focusOfCard } = require('./fake-obsidian').loadPlugin(process.argv[2])._test;
const md = `---
title: "ZACCARIA"
---
# ZACCARIA

(Zaccarìa) \\[Geova si è ricordato\\]. ^p2

**1.** Re d’Israele, figlio di Geroboamo II, regnò sei mesi. ([2Re 15:8](jwlibrary:///finder?bible=12015008)) ^p3

**2.** Profeta di Giuda e scrittore del libro che porta il suo nome. ([Zac 1:1](jwlibrary:///finder?bible=38001001)) ^p4

**Le visioni.** In una notte il profeta ebbe otto visioni molto importanti. ([Zac 4:6](jwlibrary:///finder?bible=38004006)) ^p5
`;
const ref = (book, chapter) => [{ ref: { book, chapter } }];
assert.deepStrictEqual(insightFor(md, { name: 'Zaccaria', refs: ref(38, 4) }), { meaning: '(Zaccarìa) [Geova si è ricordato].', par: 4, topics: [{ title: 'Le visioni', par: 5 }] });
assert.strictEqual(insightFor(md, { name: 'Zaccaria (re d’Israele)', refs: [] }).par, 3);
assert.strictEqual(insightFor(md, { name: 'Altro', refs: [] }).par, 3, 'no clue: the first');
assert.strictEqual(insightFor('# X', { name: 'X' }), null);
const c = (name, tipo, anno, fine = null) => ({ name, tipo, anno, fine });
const links = [c('Ezechia', 'persona', -746, -716), c('Isaia', 'persona', -778, -732), c('Senza', 'evento', null)];
assert.strictEqual(focusOfCard(c('Modello', 'modello', null), links).name, 'Ezechia');
assert.strictEqual(focusOfCard(c('X', 'luogo', null), []), null);
const events = [c('Divisione del Regno', 'evento', -997), c('Caduta di Samaria', 'evento', -740)];
assert.strictEqual(focusOfCard(c('Samaria', 'luogo', null), events).name, 'Caduta di Samaria', 'the event with its name first');
// Namesakes: lane and kind of card
const art = (...l) => `# X\n\n${l.map((x, i) => `**${i + 1}.** ${x} ^p${i + 3}`).join('\n\n')}\n`;
const towns = art('Beniaminita, figlio di Becher, padre di altri.', 'Città levitica nel territorio di Beniamino.');
assert.strictEqual(insightFor(towns, { name: 'Anatot', tipo: 'luogo' }).par, 4, 'the town, not the man');
assert.strictEqual(insightFor(towns, { name: 'Anatot (Giuda)', tipo: 'luogo' }), null, 'none of the two is in Judah');
const kings = art('Figlio primogenito di Giuseppe e nipote di Giacobbe.', 'Re di Giuda, figlio e successore del re Ezechia.');
assert.strictEqual(insightFor(kings, { name: 'Manasse', tipo: 'persona', corsia: 'Re di Giuda' }).par, 4);
const two = art('Primo re del regno, figlio di Nebat. ([1Re 12:20](jwlibrary:///finder?bible=11012020))', 'Re d’Israele; figlio e successore di Ioas.');
assert.strictEqual(insightFor(two, { name: 'Geroboamo', tipo: 'persona', corsia: 'Re d’Israele', refs: ref(11, 12) }).par, 3, 'its verses count more');
