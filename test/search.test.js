// Ask the library: words and stems, index in chunks, scoring, and the AI round with the tools.
const assert = require('assert');
const { loadPlugin, obsidian } = require('./fake-obsidian');
const { IndexBuilder, IndexReader, notePars, paragraphsOf, stem, terms, askLibrary, sourceLabel } = loadPlugin(process.argv[2])._test;

// Same stem for different forms; accents, stop words and short numbers removed.
assert.strictEqual(stem('perdonare'), stem('perdono'));
assert.strictEqual(stem('perdonati'), stem('perdono'));
assert.strictEqual(stem('amico'), stem('amiche'));
assert.deepStrictEqual(terms('La carità di Geova è grande, 12 volte nel 1914'), ['carit', 'geov', 'grand', 'volt', '1914']);

// English: English stop words and endings; Italian stays as it was.
assert.strictEqual(stem('forgiving', 'en'), stem('forgiveness', 'en'));
assert.strictEqual(stem('families', 'en'), stem('family', 'en'));
assert.deepStrictEqual(terms('The love of Jehovah is great, and his mercy endures', 'en'), ['lov', 'jehovah', 'great', 'merc', 'endur']);

const noteMd = `# Titolo\n\n**1.** Perché perdonare? ^p1\n\nLa tua risposta ^p2\n\n**<sup>1</sup>** Geova ci [perdona](jwlibrary:///x) e anche noi perdoniamo gli altri di cuore. ^p3\n\nSenza codice\n\n![[img.jpg]]\n\nUn'altra riga su ansia e preoccupazioni della vita ^p5`;
assert.deepStrictEqual(paragraphsOf(noteMd).map((p) => p.pid), [1, 2, 3, 5]);

// Your notes (extra folders): blocks between blank lines, pid = starting line, without frontmatter.
const mia = `---\ntags: [x]\n\nfoo: 1\n---\n# Discorso\n\nPrimo punto sul perdono\ndi Geova verso di noi\n\n\nSecondo punto: ansia e preghiera sincera`;
assert.deepStrictEqual(notePars(mia).map((p) => p.pid), [5, 7, 11]);
assert.strictEqual(notePars(mia)[1].md, 'Primo punto sul perdono\ndi Geova verso di noi');

const b = new IndexBuilder();
assert.strictEqual(b.addDoc('a', noteMd), 2); // "Perché perdonare?" and "La tua risposta" are too short
b.addDoc('b', 'Il perdono di Geova è completo, perdono vero e sincero ^p7\n\nAnsia ansia ansia: come vincere ansia ^p8');
b.addDoc('vuoto', 'niente ^p1');
assert.strictEqual(b.addDoc('Studio/discorso.md', mia, { plain: true }), 2); // the title is too short
const out = b.finish({ built: 1 });
assert.deepStrictEqual(out.meta.docs, ['a', 'b', 'Studio/discorso.md']);
const reader = new IndexReader(out.meta, out.pars, async (k) => out.shards.get(k) || null);
(async () => {
  const r = await reader.search('perdonare');
  // "perdona" and "perdoniamo" have the same stem: twice in a shorter paragraph wins.
  assert.deepStrictEqual(r.map((x) => `${x.doc}#${x.pid}`).filter((k) => !k.startsWith('Studio')), ['a#3', 'b#7']);
  assert.ok(r.some((x) => x.doc === 'Studio/discorso.md' && x.pid === 7));
  assert.deepStrictEqual((await reader.search('ansia', { docFilter: (d) => !d.includes('/') })).map((x) => `${x.doc}#${x.pid}`), ['b#8', 'a#5']);
  assert.deepStrictEqual((await reader.search('preoccup*')).map((x) => `${x.doc}#${x.pid}`), ['a#5']);
  assert.deepStrictEqual((await reader.search('ansia', { docFilter: (d) => d === 'a' })).map((x) => x.pid), [5]);
  assert.deepStrictEqual(await reader.search('zzzz'), []);

  // The index remembers the language: an English index searches with English stems (without lang = Italian, earlier indexes).
  assert.strictEqual(out.meta.lang, 'it');
  const be = new IndexBuilder('en');
  be.addDoc('e', 'Jehovah is willing to forgive us when we repent ^p1\n\nWorries and anxiety can weigh us down ^p2');
  const oe = be.finish();
  assert.strictEqual(oe.meta.lang, 'en');
  const re = new IndexReader(oe.meta, oe.pars, async (k) => oe.shards.get(k) || null);
  assert.deepStrictEqual((await re.search('forgiveness')).map((x) => x.pid), [1]);
  assert.deepStrictEqual((await re.search('the worry')).map((x) => x.pid), [2]);

  // The AI asks for a search, receives the sources [F1]…, then answers citing them.
  const bodies = [];
  const replies = [
    { tool_calls: [{ id: 't1', type: 'function', function: { name: 'cerca', arguments: '{"parole":"perdono"}' } }], content: null },
    { content: 'Geova perdona davvero [F1].' },
  ];
  obsidian.requestUrl = async (o) => {
    bodies.push(JSON.parse(o.body));
    return { status: 200, json: { choices: [{ message: replies.shift() }] } };
  };
  const plugin = {
    settings: { openrouterKey: 'k' },
    librarySearch: {
      search: async (list, words) => {
        assert.strictEqual(words, 'perdono');
        return [list.add('«Perdono» ¶7', '(Torre di Guardia) Il perdono di Geova è completo', { cite: 'b', par: 7 })];
      },
    },
  };
  const chat = {};
  const steps = [];
  const r2 = await askLibrary(plugin, chat, 'Geova perdona?', (s) => steps.push(s));
  assert.strictEqual(r2.testo, 'Geova perdona davvero [F1].');
  assert.deepStrictEqual(steps, ['Cerco: perdono']);
  assert.strictEqual(bodies[0].tools.length, 2);
  const tool = bodies[1].messages.find((m) => m.role === 'tool');
  assert.strictEqual(tool.tool_call_id, 't1');
  assert.ok(tool.content.startsWith('[F1] «Perdono» ¶7 (Torre di Guardia) Il perdono'), tool.content);
  // The conversation continues: same messages and same sources.
  assert.strictEqual(chat.ctx.messages.length, 4);
  assert.strictEqual(chat.ctx.sources.items.length, 1);
  // A one-word title goes with its publication, the others stay short; personal notes have no paragraph.
  const label = (title, d = {}) => sourceLabel({ d, title, pub: 'Scritture 2026', pid: 7 });
  assert.strictEqual(label('Aprile'), 'Scritture 2026, «Aprile» ¶7');
  assert.strictEqual(label('La necessità di perdonare'), '«La necessità di perdonare» ¶7');
  assert.strictEqual(label('Appunti', null), '«Appunti»');
  console.log('ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
