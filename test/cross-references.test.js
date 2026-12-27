// Cross-references to other publications: many documents are excerpts, and the cited paragraph may be missing
// (e.g. «Coraggio» ch. 20, «Vai più a fondo»).
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { citedParsIn } = loadPlugin(process.argv[2])._test;

// excerpt of «Domande dai lettori» (w05 15/1) with another question: the link's ^p3 is not there
const qa = '**Domanda sul leone?** ^p7\n\nRisposta. ^p8\n\nAltro. ^p9\n';
assert.deepStrictEqual(citedParsIn(qa, [3], 'w05 15/1 30 par. 1–31 par. 1'), { pars: [], missing: true });
assert.deepStrictEqual(citedParsIn(qa, [8], ''), { pars: [8], missing: false });

// excerpt of «Percorri il paese» (w04 15/10) up to par. 4; the link has no paragraph, the label does
const art = ['**“Percorri il paese”** ^p1', '“Percorri il paese”. ^p2', 'VI PIACCIONO le scampagnate ^p3', '<sup>2</sup> Considerate ^p4', '<sup>3</sup> In qualunque ^p5', '<sup>4</sup> La Parola ^p6'].join('\n\n');
assert.deepStrictEqual(citedParsIn(art, [], 'w04 15/10 15 parr. 7-8'), { pars: [], missing: true });
assert.deepStrictEqual(citedParsIn(art, [], 'parr. 1-2'), { pars: [3, 4], missing: false });
assert.deepStrictEqual(citedParsIn(art, [], 'w04 15/10 15 par. 3'), { pars: [5], missing: false });
// «par. 1–31 par. 1» is not the range 1-31 (nor 1-3)
assert.deepStrictEqual(citedParsIn(art, [], '30 par. 1–31 par. 1'), { pars: [3], missing: false });
// without printed numbers (Insight entries) and without paragraphs in the label, no judgement is made
assert.deepStrictEqual(citedParsIn(qa, [], 'it “Sansone” par. 10'), { pars: [], missing: false });
assert.deepStrictEqual(citedParsIn(art, [], 'pp. 8-13'), { pars: [], missing: false });
