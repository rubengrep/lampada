// "Nelle mie note": le note di JW Library® non ci vanno (hanno la loro sezione), il testo scritto a mano sì.
const assert = require('assert');
const { NoteIndex } = require('./obsidian-finto').carica(process.argv[2])._test;
(async () => {
  const text = '---\ntags: [x]\n---\n> [!quote] [Giovanni 3:16](x)\nScritta da me: Giov. 3:16\n\n### Titolo\n<!-- jwl:12345678-aaaa -->\n\nDa JW Library: Giov. 3:16\n\n---\n\nAncora mia, Giov. 3:16';
  const ix = Object.create(NoteIndex.prototype);
  Object.assign(ix, { byFile: new Map(), byCode: new Map(), emptyFiles: new Map(), excluded: () => false, app: { vault: { cachedRead: async () => text } }, bible: { scanLine: (l) => (/3:16/.test(l) ? [{ kind: 'plain', ref: { book: 43, chapter: 3, verse: 16 }, verses: [16] }] : []) } });
  await ix.indexFile({ path: 'a.md', stat: { mtime: 1 } }, true);
  assert.strictEqual(ix.lookup(43, 3, 16).length, 4, "l'AI le legge tutte");
  assert.deepStrictEqual(ix.cites(43, 3, 16).map((e) => e.line), [4, 13]);
  assert.ok(ix.hasCites(43, 3, 16));
})().catch((e) => (console.error(e), process.exit(1)));
