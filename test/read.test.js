// "Read without downloading": the publication is only in memory, wins over the vault excerpt and closing it restores everything.
const assert = require('assert');
const { LibraryData, fileAt, linkDest, readFile } = require('./fake-obsidian').loadPlugin(process.argv[2])._test;
const P = '.lampada/markdown/';
const disk = {
  [`${P}index/w.json`]: JSON.stringify({ symbol: 'w', title: 'La Torre di Guardia', category: 'torre-di-guardia', docs: {
    1: { file: 'a_1', rel: 'w/2025/202501/a_1.md', title: 'A' },
    2: { file: 'b_2', rel: 'w/2026/202601/b_2.md', title: 'B', extractedFrom: 'x' },
  } }),
  [`${P}w/2026/202601/b_2.md`]: 'estratto',
};
const app = {
  vault: { getAbstractFileByPath: () => null, adapter: { read: async (p) => disk[p], list: async () => ({ files: [], folders: [] }) } },
  metadataCache: { getFirstLinkpathDest: () => null },
};
const bible = { prefix: P, ensureLoaded: async () => {}, indexFiles: async () => [`${P}index/w.json`] };
const bytes = (s) => new TextEncoder().encode(s);

(async () => {
  const lib = new LibraryData({ app, bible, settings: {} });
  await lib.ensureLoaded();
  const extractHtml = lib.byDocId.get('2');
  const open = () => lib.openTemp({
    symbol: 'w', title: 'La Torre di Guardia', category: 'torre-di-guardia',
    docs: { 2: { file: 'b_2', rel: 'w/2026/202601/b_2.md', title: 'B' }, 3: { file: 'c_3', rel: 'w/2026/202601/c_3.md', title: 'C' } },
    others: { it: { title: 'Perspicacia', docs: { 9: { file: 'it_9', rel: 'it/it_9.md', title: 'Voce' } } } },
    files: [['w/2026/202601/b_2.md', bytes('tutto è qui')], ['w/2026/202601/c_3.md', bytes('c')], ['it/it_9.md', bytes('voce')], ['_media/w/f.jpg', bytes('x')]],
  });
  const p = await open();
  assert.strictEqual(lib.pubOf('w', '202601'), p);
  assert.notStrictEqual(lib.pubOf('w', '202501'), p, 'gli altri numeri restano quelli della biblioteca');
  assert.ok(!lib.pubs.includes(p) && lib.bySym.get('w') !== p, 'fuori da elenchi e ricerca');
  assert.strictEqual(await readFile(app, fileAt(app, P + lib.byDocId.get('2').rel)), 'tutto è qui');
  assert.strictEqual(linkDest(app, 'f.jpg').path, `${P}_media/w/f.jpg`);
  assert.strictEqual(lib.byFile.get('it_9').title, 'Voce');
  // The library is reread (e.g. after another download): it stays open
  lib.reset();
  await lib.ensureLoaded();
  assert.strictEqual(lib.byDocId.get('3').pub, p);
  lib.closeTemp();
  assert.ok(lib.byDocId.get('2').extract === extractHtml.extract && !lib.byDocId.get('2').pub.temp);
  assert.ok(!lib.byDocId.has('3') && !lib.byDocId.has('9') && !lib.byFile.has('it_9'));
  assert.strictEqual(linkDest(app, 'f.jpg'), null);
  // Another language: it closes by itself
  await open();
  bible.prefix = '.lampada/E/markdown/';
  lib.reset();
  await lib.ensureLoaded();
  assert.strictEqual(lib.temp, null);
  console.log('OK leggi');
})().catch((e) => (console.error(e), process.exit(1)));
