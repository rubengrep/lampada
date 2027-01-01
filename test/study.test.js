// Ideas for the comment: quick prompts, source cap, model response → ideas with the sources.
const assert = require('assert');
const { loadPlugin, obsidian } = require('./fake-obsidian');
const { BibleView, LibraryView, SourceList, askAboutSources, splitCited, guideOrder, guidePars, guideVerse, leadText, parseGuide, parsePresets, suggestComments, parseOutline } = loadPlugin(process.argv[2])._test;

// Book outline: points of the list with the first Bible link; bare numbers are the chapters (Sommario).
const schema = parseOutline(['---', 'title: x', '---', '# SOMMARIO', '-   [3](jwlibrary:///finder?bible=43003001-43003036) ^p11', '',
  '    -   Gesù e **Nicodemo** ([1-21](jwlibrary:///finder?bible=43003001-43003021)) ^p11', '        -   Nascere di nuovo ([3-8](jwlibrary:///finder?bible=43003003-43003008)) ^p12',
  '-   Fuori dal libro ([1:1](jwlibrary:///finder?bible=40001001))', '-   Senza link'].join('\n'), 43);
assert.deepStrictEqual(schema.map((o) => [o.depth, o.label, o.chapter, o.verse, o.endChapter, o.endVerse]), [
  [0, '3', 3, 1, 3, 36], [1, 'Gesù e Nicodemo (1-21)', 3, 1, 3, 21], [2, 'Nascere di nuovo (3-8)', 3, 3, 3, 8]]);

// Long-press definition: first real line of the article, without title, links and paragraph codes.
assert.strictEqual(leadText('---\ntitle: x\n---\n\n# SPIRITO SANTO\n\nVedi [[it_spirito_1|SPIRITO]]. ^p2\n'), 'Vedi SPIRITO.');
const lead = leadText(`# Spirito\n\nIl sostantivo **ebraico** [rùach](jwlibrary:///x) e quello greco pnèuma hanno vari significati. ${'parola '.repeat(60)}^p3\n`);
assert.ok(lead.startsWith('Il sostantivo ebraico rùach e quello greco') && lead.endsWith('…') && lead.length <= 241, lead);

assert.strictEqual(parsePresets('').length, 5);
assert.deepStrictEqual(parsePresets('Breve: corto\nSenza due punti'), [{ name: 'Breve', prompt: 'corto' }, { name: 'Senza due punti', prompt: 'Senza due punti' }]);

const src = new SourceList(25);
assert.strictEqual(src.add('¶1', 'uno due tre', { par: 1 }), 'F1');
assert.strictEqual(src.add('¶2', 'testo troppo lungo per il tetto', { par: 2 }), null);
assert.strictEqual(src.add('Gv 3:16', 'Dio ha amato', { verse: {} }), 'F2');
assert.strictEqual(src.skipped, 1);
assert.strictEqual(src.add('¶1', 'uno due tre', { par: 1 }), 'F1'); // same source: same id

let body;
obsidian.requestUrl = async (o) => {
  body = JSON.parse(o.body);
  return { status: 200, json: { choices: [{ message: { content: 'Ecco:\n{"commenti":[{"testo":" Primo ","fonti":["F2","[F1]","F99"]},{"testo":"Secondo"}]}' } }] } };
};
(async () => {
  const list = await suggestComments(
    { settings: { openrouterKey: 'k', aiModel: '' } },
    { title: 'Art', question: '1. Domanda?', paragraphIds: ['F1'], sources: src, notes: [] },
    { name: 'Breve', prompt: 'un commento breve' }
  );
  assert.strictEqual(body.model, 'anthropic/claude-sonnet-5.5');
  assert.ok(body.messages[1].content.includes('[F2] (Gv 3:16) Dio ha amato'));
  assert.ok(body.messages[1].content.includes('RICHIESTA: un commento breve'));
  assert.strictEqual(list[0].testo, 'Primo');
  assert.deepStrictEqual(list[0].fonti.map((f) => f.id), ['F2', 'F1']);
  assert.deepStrictEqual(list[1].fonti, []);
  await suggestComments(
    { settings: { openrouterKey: 'k' } },
    { title: 'Art', question: '', paragraphIds: ['F1'], sources: src, focus: 'Dio ha amato' },
    { name: 'Breve', prompt: 'x' }
  );
  assert.ok(body.messages[1].content.includes('nessuna domanda stampata'));
  assert.ok(body.messages[1].content.includes('TESTO SELEZIONATO (i commenti partono da qui): «Dio ha amato»'));
  // Prompt caching: the article (the first `shared` sources) goes first, with cache_control, the same for every question.
  const art = new SourceList();
  art.add('¶1', 'Primo paragrafo', { par: 1 });
  art.add('¶2', 'Secondo paragrafo', { par: 2 });
  art.add('Gv 3:16', 'Dio ha amato', { verse: {} });
  const bodies = [];
  for (const q of ['1. Prima domanda?', '2. Seconda domanda?']) {
    await suggestComments({ settings: { openrouterKey: 'k' } }, { title: 'Art', question: q, paragraphIds: ['F1'], sources: art, shared: 2 }, { name: 'Breve', prompt: 'x' });
    bodies.push(body);
  }
  const [c1, c2] = bodies.map((b) => b.messages[1].content);
  assert.ok(Array.isArray(c1) && c1.length === 2);
  assert.deepStrictEqual(c1[0].cache_control, { type: 'ephemeral', ttl: '1h' });
  assert.ok(c1[0].text.startsWith('ARTICOLO: Art') && c1[0].text.includes('[F2] (¶2) Secondo paragrafo') && !c1[0].text.includes('Gv 3:16'));
  assert.ok(c1[1].text.includes('DOMANDA DA COMMENTARE: 1. Prima domanda?') && c1[1].text.includes('[F3] (Gv 3:16) Dio ha amato'));
  assert.ok(!c1[1].text.includes('ARTICOLO:') && !c1[1].cache_control);
  assert.strictEqual(c1[0].text, c2[0].text); // same cached part for two different questions
  assert.ok(bodies[0].session_id && bodies[0].session_id === bodies[1].session_id);
  // Free questions: same cached part and same system prompt as the ideas; sources inside the text.
  obsidian.requestUrl = async (o) => {
    body = JSON.parse(o.body);
    return { status: 200, json: { choices: [{ message: { content: '{"risposta":"Perché ama [F1] e salva [F3, F2].","fonti":["F1"]}' } }] } };
  };
  const ans = await askAboutSources({ settings: { openrouterKey: 'k' } }, { title: 'Art', question: '1. Prima domanda?', paragraphIds: ['F1'], sources: art, shared: 2 }, 'Perché?', [{ q: 'Chi?', a: 'Dio.' }]);
  assert.strictEqual(body.messages[0].content, bodies[0].messages[0].content);
  assert.strictEqual(body.messages[1].content[0].text, c1[0].text);
  assert.ok(body.messages[1].content[1].text.includes('DOMANDA: Perché?') && body.messages[1].content[1].text.includes('D: Chi?\nR: Dio.'));
  assert.strictEqual(ans.testo, 'Perché ama [F1] e salva [F3, F2].');
  assert.deepStrictEqual(splitCited(ans.testo, { sources: art }).map((p) => p.t || p.src.id), ['Perché ama ', 'F1', ' e salva ', 'F3', 'F2', '.']);
  obsidian.requestUrl = async (o) => {
    body = JSON.parse(o.body);
    return { status: 200, json: { choices: [{ message: { content: 'Ecco:\n{"commenti":[{"testo":" Primo ","fonti":["F2","[F1]","F99"]},{"testo":"Secondo"}]}' } }] } };
  };
  await assert.rejects(suggestComments({ settings: {} }, { title: '', question: '', paragraphIds: [], sources: src, notes: [] }, { prompt: 'x' }), /Manca la chiave/);

  // Ideas on the Bible: the whole chapter as context, the chosen verses as "paragraphs of the question".
  const lines = new Map([[1, ['In principio']], [2, ['la terra']], [3, ['Sia la luce']]]);
  const bible = {
    byNum: new Map(),
    versesOf: (r) => [r.verse],
    refLabel: (r, vt) => `Gen ${r.chapter}${vt ? ':' + vt : r.verse ? ':' + r.verse : ''}`,
    getChapter: async () => ({ verseLines: lines }),
    verseText: (d, v) => d.verseLines.get(v).join(' '),
    docPublications: async () => new Map(),
  };
  const cites = { 3: [{ path: 'Note/Luce.md', line: 4, snippet: 'Gen 1:3 e la luce' }] };
  const view = { bible, plugin: { bible, noteIndex: { lookup: (b, c, v) => cites[v] || [] } } };
  const d = { book: { num: 1 }, chapter: 1, verseLines: lines };
  const sel = await BibleView.prototype.bibleAiCtx.call(view, d, [3], 'Gen 1:3', ' Sia  la luce ');
  assert.deepStrictEqual(sel.sources.items.map((x) => x.label), ['Gen 1:1', 'Gen 1:2', 'Gen 1:3', 'Mia nota «Luce» (cita Gen 1:3)']);
  assert.deepStrictEqual(sel.paragraphIds, ['F3']);
  assert.strictEqual(sel.question, 'Che cosa impariamo da Gen 1:3?');
  assert.strictEqual(sel.focus, 'Sia la luce');
  const cap = await BibleView.prototype.bibleAiCtx.call(view, d, null, 'Gen 1', '');
  assert.deepStrictEqual(cap.paragraphIds, ['F1', 'F2', 'F3']);
  // Spiritual gems: the chapters of the reading (Gen 1, with verses 1-3) are the cached part.
  const gem = await LibraryView.prototype.readingAiCtx.call(view, ['GENESI 1', '01001000'], 'Quali gemme spirituali avete trovato nella lettura?');
  assert.deepStrictEqual(gem.sources.items.slice(0, gem.shared).map((x) => x.label), ['Gen 1:1', 'Gen 1:2', 'Gen 1:3']);
  assert.ok(gem.sources.items.some((x) => x.label.startsWith('Mia nota «Luce»')));
  assert.deepStrictEqual(gem.paragraphIds, ['F1', 'F2', 'F3']);
  assert.ok(/^Quali gemme spirituali.*versetto preciso/.test(gem.question));
  console.log('OK spunti');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Research Guide: topics (also sub-topics), «Vedi:» cross-references, references with ¶ and quotation, videos.
{
  const g = parseGuide(['---', 'title: "Preghiera"', '---', '', '# Preghiera', '', 'Vedi: ^p2', '', '[[rsg_lodare_1|Lodare Geova]] ^p4', '',
    '**Aiuto dagli altri**', '', '**Anziani** ^p8', '', '[[w1995_geova_1995884#^p21|Geova dà allo stanco potenza]] ^p11', '', '_w95 1/12 pp. 18-19_ ^p12', '',
    '**Dare aiuto**', '', '[Preghiamo](https://www.jw.org/finder?lank=x) ^p20', '', '_jwb-099-9.v_ ^p21', '', '[[w2022_la_2022486|La preghiera]] ^p22'].join('\n'));
  assert.deepStrictEqual(g.groups.map((x) => [x.title, x.items.length]), [['Vedi', 1], ['Aiuto dagli altri · Anziani', 1], ['Dare aiuto', 2]]);
  assert.deepStrictEqual(g.groups[1].items[0], { title: 'Geova dà allo stanco potenza', file: 'w1995_geova_1995884', par: 21, cite: 'w95 1/12 pp. 18-19' });
  assert.deepStrictEqual(g.groups[2].items.map((x) => [x.url || x.file, x.par || 0, x.cite || '']), [['https://www.jw.org/finder?lank=x', 0, 'jwb-099-9.v'], ['w2022_la_2022486', 0, '']]);
}

// Paragraphs of a Research Guide reference: from the numbers of the citation, otherwise from the link.
{
  const doc = ['**Titolo** ^p1', '', 'Primo. ^p2', '', '<sup>2</sup> Due. ^p3', '', '**<sup>3</sup>** Tre. ^p4', '', '<sup>4</sup> Quattro. ^p6'].join('\n');
  assert.deepStrictEqual(guidePars(doc, 'w97 15/11 pp. 22-24 parr. 2-3', 0), [3, 4]);
  assert.deepStrictEqual(guidePars(doc, 'w97 p. 8 parr. 2, 4', 0), [3, 6]);
  assert.deepStrictEqual(guidePars(doc, 'w93 15/5 pp. 15-17', 21), [21]);
  assert.deepStrictEqual(guidePars(doc, 'w93 par. 9', 0), []);
}

// Research Guide of a verse: only its references; with many, the widest first and one type after the other.
const page = ['---', 'title: x', '---', '[3:14](jwlibrary:///finder?bible=01003014) ^p1', '[[a|A]] ^p2', '_w20 1/1 p. 3_ ^p3', '[3:15-17](jwlibrary:///finder?bible=01003015-01003017) ^p4',
  '[[it_seme_1#^p7|Seme]] ^p5', '_it-2 “Seme” parr. 6-33_ ^p6', '[Fuori](https://x.y/z) ^p7', '[3:18](jwlibrary:///finder?bible=01003018) ^p8', '[[b|B]] ^p9'].join('\n');
assert.deepStrictEqual(guideVerse(page, '01003016').map((x) => [x.title, x.par, x.cite]), [['Seme', 7, 'it-2 “Seme” parr. 6-33'], ['Fuori', undefined, undefined]]);
assert.deepStrictEqual(guideVerse(page, '01003019'), []);
const g8 = [['i1', 'it par. 5', 3], ['i2', 'it parr. 6-33', 3], ['w1', 'w07 p. 3', 3], ['w2', 'w20 pp. 14-19', 0], ['w3', 'w22 pp. 2-6', 0], ['l1', 'cl cap. 19', 0], ['l2', 'kr parr. 6-8', 3], ['l3', 're p. 2', 1]].map(([file, cite, par]) => ({ file, cite, par }));
const cat = (x) => ({ i: 'perspicacia', w: 'torre-di-guardia', l: 'libri' })[x.file[0]];
const ord = guideOrder(g8, cat, (x) => (x.file[0] === 'w' ? x.cite.slice(1, 3) : ''));
assert.deepStrictEqual(ord.map((x) => x.file), ['i2', 'w3', 'l1', 'w2', 'i1', 'w1', 'l3', 'l2']);
assert.deepStrictEqual(ord.filter((x) => x.broad).map((x) => x.file), ['i2', 'w3', 'l1', 'w2']);
assert.deepStrictEqual(guideOrder(g8.slice(0, 3), cat, () => '').map((x) => x.file), ['i1', 'i2', 'w1'], 'few: the order of the Guide');
// Insight has no paragraph numbers: they are counted from the one in the link.
const long = (n) => `${'parola '.repeat(12)}^p${n}`;
const it = ['# SEME', 'Breve ^p1', long(3), long(4), '## Titolo ^p5', long(6), long(7)].join('\n');
assert.deepStrictEqual(guidePars(it, 'it-2 “Seme” parr. 2-3', 4), [4, 6]);
assert.deepStrictEqual(guidePars(it, 'it-1 “Aschenaz” n. 1 parr. 1-2', 0), [3, 4]);
