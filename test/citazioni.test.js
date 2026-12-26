// Testo citato con le evidenziazioni: parole giuste (anche con corsivi, link, numero della domanda), spazi solo dentro.
const assert = require('assert');
const { markedParts, docParagraphText } = require('./obsidian-finto').carica(process.argv[2])._test;
const m = (color, v, s, e) => ({ color, ranges: [{ v, s, e }] });
const show = (p) => p.map((x) => (x.c ? `[${x.c}:${x.s}]` : x.s)).join('');
assert.strictEqual(show(markedParts('Dio ha tanto amato il mondo.', [m('green', 16, 1, 3), m('pink', 17, 0, 2)], 16)), 'Dio [green:ha tanto amato] il mondo.');
assert.strictEqual(show(markedParts('Dio ha tanto amato', [m('green', 1, 0, -1), m('pink', 1, 1, 1)], 1)), '[green:Dio ][pink:ha][green: tanto amato]');
assert.strictEqual(show(markedParts('Testo', [], 1)), 'Testo');
const md = '**4.** Che cosa vuol dire _amare_ Geova? ([Giov. 3:16](jwlibrary:///finder?bible=43003016))[^1] ^p41\n\n<sup>5</sup> Uno snake_case e *due* ^p11';
assert.strictEqual(docParagraphText(md, 41, true), '4. Che cosa vuol dire amare Geova? (Giov. 3:16)');
assert.strictEqual(docParagraphText(md, 41), 'Che cosa vuol dire amare Geova? (Giov. 3:16)');
assert.strictEqual(docParagraphText(md, 11), 'Uno snake_case e due');
const { docParList } = require('./obsidian-finto').carica(process.argv[2])._test;
assert.deepStrictEqual(docParList(`# Titolo\n\n${md}\n\nLa tua risposta ^p42\n\nFine ^p9`), [41, 11, 9], 'ordine del testo, senza i campi risposta');
