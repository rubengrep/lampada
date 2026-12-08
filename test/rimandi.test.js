// Rimandi ad altre pubblicazioni: molti documenti sono estratti, e il paragrafo citato può mancare
// (es. «Coraggio» cap. 20, «Vai più a fondo»).
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const { citedParsIn } = carica(process.argv[2])._test;

// estratto di «Domande dai lettori» (w05 15/1) con un'altra domanda: il ^p3 del link non c'è
const qa = '**Domanda sul leone?** ^p7\n\nRisposta. ^p8\n\nAltro. ^p9\n';
assert.deepStrictEqual(citedParsIn(qa, [3], 'w05 15/1 30 par. 1–31 par. 1'), { pars: [], missing: true });
assert.deepStrictEqual(citedParsIn(qa, [8], ''), { pars: [8], missing: false });

// estratto di «Percorri il paese» (w04 15/10) fino al par. 4; il link non ha il paragrafo, l'etichetta sì
const art = ['**“Percorri il paese”** ^p1', '“Percorri il paese”. ^p2', 'VI PIACCIONO le scampagnate ^p3', '<sup>2</sup> Considerate ^p4', '<sup>3</sup> In qualunque ^p5', '<sup>4</sup> La Parola ^p6'].join('\n\n');
assert.deepStrictEqual(citedParsIn(art, [], 'w04 15/10 15 parr. 7-8'), { pars: [], missing: true });
assert.deepStrictEqual(citedParsIn(art, [], 'parr. 1-2'), { pars: [3, 4], missing: false });
assert.deepStrictEqual(citedParsIn(art, [], 'w04 15/10 15 par. 3'), { pars: [5], missing: false });
// «par. 1–31 par. 1» non è l'intervallo 1-31 (né 1-3)
assert.deepStrictEqual(citedParsIn(art, [], '30 par. 1–31 par. 1'), { pars: [3], missing: false });
// senza numeri stampati (voci di Perspicacia) e senza paragrafi nell'etichetta non si giudica
assert.deepStrictEqual(citedParsIn(qa, [], 'it “Sansone” par. 10'), { pars: [], missing: false });
assert.deepStrictEqual(citedParsIn(art, [], 'pp. 8-13'), { pars: [], missing: false });
