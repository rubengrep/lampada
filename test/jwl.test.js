// Import and archive of JW Library backups (.jwlibrary).
// With the vault's backup (or JWL_BACKUP=path) it also tests the real reading of the database.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadPlugin } = require('./fake-obsidian');
const { unzipEntries, zipFiles, buildJwlPlan, JwlImporter, jwlNoteBlock, parseJwlBlocks, sameNoteTitle, updateNotes, updateAnswers, neverArrived, findLocation, backupFiles, writeBookmarks, writeTags, langOfMeps, mepsOf } = loadPlugin(process.argv[2])._test;

// Long title: on import it is cut to 160 characters; if the cut ends with a space, on export
// the whole title from the backup must remain (before it was replaced by the cut one).
{
  const long = 'Così Giuseppe fece stabilire suo padre e i suoi fratelli in Egitto e diede loro una proprietà nella parte migliore del paese, nel paese di Ràmses, proprio come il faraone aveva comandato.  12 E Giuseppe continuò';
  const md = jwlNoteBlock({ title: long, content: 'x', tags: [], guid: 'ABCDEF12-3456' });
  const [blk] = parseJwlBlocks(md);
  assert.ok(blk.title.endsWith('proprio come'), blk.title);
  assert.ok(sameNoteTitle(blk.title, long));
  assert.ok(sameNoteTitle('Nota', ''));
  assert.ok(!sameNoteTitle('Altro titolo', long));
}

// Note written in Lampada on a paragraph: the export reads document, paragraph and language from the link line.
{
  const { formatNoteBlock } = loadPlugin(process.argv[2])._test;
  const linkLine = '**Titolo** · [¶7 in JW Library](jwlibrary:///finder?docid=2023401&par=7&wtlocale=E) · [[w_x_2023401#^p7|¶7 nel vault]]';
  const [blk] = parseJwlBlocks(formatNoteBlock({ guid: 'ABCDEF12-3456', title: 'T', content: 'testo', tags: [], linkLine }));
  assert.deepStrictEqual(blk.doc, { doc: '2023401', par: 7, lang: 'E' });
  assert.strictEqual(blk.content, 'testo');
  const [base] = parseJwlBlocks(formatNoteBlock({ guid: 'ABCDEF12-3457', title: 'T', content: '', tags: [], linkLine: '**T** · [Apri in JW Library](jwlibrary:///finder?docid=5)' }));
  assert.deepStrictEqual(base.doc, { doc: '5', par: null, lang: undefined });
}

// Importing again: changes made in the app go in, those made here stay, a text changed on both sides is kept twice.
{
  const note = (content, day, more) => ({ guid: 'ABCDEF12-3456', title: 'T', content, tags: ['a'], modified: `2026-01-0${day}T10:00:00Z`, ...more });
  const map = (n) => new Map(n ? [[n.guid, n]] : []);
  const file = (n) => `---\ntags: []\n---\n> [!quote] v\n\n${jwlNoteBlock(n)}\n\n### Mia\ntesto libero\n`;
  const run = (here, now, old) => {
    const r = updateNotes(file(here), map(now), map(old));
    assert.ok(r.text.startsWith('---\ntags: []\n---\n> [!quote] v\n') && r.text.endsWith('\n\n### Mia\ntesto libero\n'), 'the rest of the file stays');
    assert.strictEqual(updateNotes(r.text, map(now), map(now)).updated, 0, 'the same backup again changes nothing');
    const [b] = parseJwlBlocks(r.text);
    return [b.title, b.content, b.tags, r.updated, r.both];
  };
  const old = note('uno', 1);
  assert.deepStrictEqual(run(old, old, old), ['T', 'uno', ['a'], 0, 0]);
  assert.deepStrictEqual(run(old, note('due', 2, { title: 'T2', tags: ['b'] }), old), ['T2', 'due', ['b'], 1, 0], 'changed in the app');
  assert.deepStrictEqual(run(note('mio', 1), old, old), ['T', 'mio', ['a'], 0, 0], 'changed here');
  assert.deepStrictEqual(run(note('mio', 1), note('due', 2), old), ['T', 'mio\n\n*Testo in JW Library®:*\n\ndue', ['a'], 1, 1], 'changed on both sides');
  assert.deepStrictEqual(run(note('mio', 1), note('due', 2), null).slice(3), [1, 1], 'previous backup unknown: nothing is lost');
  assert.deepStrictEqual(run(note('uno', 1, { title: 'Mio' }), note('due', 2, { title: 'Suo' }), old), ['Mio', 'due\n\n*Titolo in JW Library®:* Suo', ['a'], 1, 1]);
  assert.deepStrictEqual(run(note('due', 2), old, note('due', 2)), ['T', 'due', ['a'], 0, 0], 'an older backup does not bring the old text back');
  assert.strictEqual(updateNotes(file(old), map(note('due\n# titolo\ntre', 2)), map(old)).updated, 0, 'text with headings: not touched');
}

// Answers: the same rule.
{
  const run = (here, now, old) => {
    const own = { 'd|tt1': { doc: 'd', tag: 'tt1', v: here, t: 1 } };
    const map = (v) => new Map(v === undefined ? [] : [['d|tt1', v]]);
    const n = updateAnswers(own, map(now), map(old), 9);
    return [own['d|tt1'].v, n, own['d|tt1'].t];
  };
  assert.deepStrictEqual(run('uno', 'due', 'uno'), ['due', 1, 9], 'changed in the app');
  assert.deepStrictEqual(run('mio', 'uno', 'uno'), ['mio', 0, 1], 'changed here');
  assert.deepStrictEqual(run('mio', 'due', 'uno'), ['mio\n\ndue', 1, 9], 'changed on both sides');
  assert.deepStrictEqual(run('mio\n\ndue', 'due', 'uno'), ['mio\n\ndue', 0, 1], 'the same backup again changes nothing');
  assert.deepStrictEqual(run('mio', undefined, 'uno'), ['mio', 0, 1], 'missing in the backup: stays');
  assert.deepStrictEqual(run('', 'uno', 'uno'), ['', 0, 1], 'deleted here');
}

// Exported but never restored in the app: the highlights stay; restored and then deleted there: they go.
{
  const m = (id, sent, src = 'jwl') => ({ id, src, ...(sent ? { sent } : {}) });
  const run = (list, ids, base) => neverArrived(list, new Set(ids), base).map((x) => x.id);
  const ours = { device: 'Obsidian', tracked: true };
  const list = [m('app'), m('a', 1), m('b', 1), m('c', 2)];
  assert.deepStrictEqual(run(list, ['app'], ours), ['a', 'b', 'c'], 'never restored');
  assert.deepStrictEqual(run(list, ['app', 'a'], ours), ['c'], 'first export restored (b deleted there), second one not');
  assert.deepStrictEqual(run(list, ['app', 'a', 'c'], ours), [], 'both restored');
  assert.deepStrictEqual(run(list, [], { device: 'iPad' }), [], 'the base comes from the app: missing = deleted there');
  assert.deepStrictEqual(run([m('x'), m('y')], ['y'], { device: 'Obsidian' }), ['x'], 'export of an earlier version: nothing is lost');
}

(async () => {
  // zip → unzip returns the same files
  const files = [{ name: 'a.txt', data: new TextEncoder().encode('ciao '.repeat(200)) }, { name: 'b.bin', data: new Uint8Array([0, 1, 2, 255]) }];
  const zip = await zipFiles(files);
  const back = await unzipEntries(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength));
  assert.deepStrictEqual(Object.keys(back).sort(), ['a.txt', 'b.bin']);
  assert.strictEqual(new TextDecoder().decode(back['a.txt']), 'ciao '.repeat(200));
  assert.deepStrictEqual([...back['b.bin']], [0, 1, 2, 255]);

  // sql.js included in main.js: loads without network
  const SQL = await new JwlImporter({}).loadSqlJs();
  assert.deepStrictEqual(new SQL.Database().exec('select 1+1')[0].values, [[2]]);

  // Language-neutral backup: each highlight carries its own (Location.MepsLanguage: 4 = I, 0 = E).
  assert.deepStrictEqual([langOfMeps(4), langOfMeps(null), langOfMeps(0), langOfMeps(7), langOfMeps(9999)], [undefined, undefined, 'E', 'J', 'meps9999']);
  assert.deepStrictEqual([mepsOf(undefined), mepsOf('E'), mepsOf('J'), mepsOf('meps7')], [4, 0, 7, 7]);
  // Main folder in English (English Bible downloaded with earlier versions): there no `lang`, Italian has 'I'.
  assert.deepStrictEqual([langOfMeps(0, 'E'), langOfMeps(4, 'E'), langOfMeps(null, 'E')], [undefined, 'I', undefined]);
  assert.deepStrictEqual([mepsOf(undefined, 'E'), mepsOf('I', 'E')], [0, 4]);
  {
    const d = new SQL.Database();
    d.run(`CREATE TABLE Location (LocationId INTEGER PRIMARY KEY, BookNumber, ChapterNumber, DocumentId, IssueTagNumber, KeySymbol, MepsLanguage, Type, Title);
      CREATE TABLE UserMark (UserMarkId INTEGER PRIMARY KEY, ColorIndex, LocationId, UserMarkGuid);
      CREATE TABLE BlockRange (BlockType, Identifier, StartToken, EndToken, UserMarkId);
      CREATE TABLE Tag (TagId, Name); CREATE TABLE TagMap (TagId, NoteId);
      CREATE TABLE Bookmark (LocationId, BlockType, BlockIdentifier);
      CREATE TABLE Note (NoteId, Guid, Title, Content, LastModified, BlockType, BlockIdentifier, LocationId, UserMarkId);
      INSERT INTO Location VALUES (1, 43, 3, NULL, 0, 'nwtsty', 4, 0, NULL), (2, 43, 3, NULL, 0, 'nwt', 0, 0, NULL),
        (3, NULL, NULL, 1102021, 0, 'lff', 4, 0, NULL), (4, NULL, NULL, 1102021, 0, 'lff', 0, 0, NULL);
      INSERT INTO UserMark VALUES (1, 1, 1, 'bi'), (2, 2, 2, 'be'), (3, 1, 3, 'di'), (4, 3, 4, 'de');
      INSERT INTO BlockRange VALUES (2, 16, 0, 3, 1), (2, 16, 0, 2, 2), (1, 5, 0, 4, 3), (1, 5, 1, 6, 4);`);
    const bytes = d.export();
    // Italian library open without that document: only the document's Italian highlight is skipped.
    const p = buildJwlPlan(SQL, bytes, { validCode: () => true, hasDoc: () => false, lang: undefined });
    assert.deepStrictEqual(p.marks.map((m) => [m.id, m.lang]), [['bi', undefined], ['be', 'E']]);
    assert.deepStrictEqual(p.docMarks.map((m) => [m.id, m.lang, m.loc.lang]), [['de', 'E', 0]]);
    const p2 = buildJwlPlan(SQL, bytes, { validCode: () => true, hasDoc: () => true });
    assert.deepStrictEqual(p2.docMarks.map((m) => m.id), ['di', 'de']);
  }
  // Export: new bookmarks in the free slots, removed ones deleted, the eleventh left out; missing tags added, none removed.
  {
    const d = new SQL.Database();
    d.run(`CREATE TABLE Location (LocationId INTEGER PRIMARY KEY, BookNumber, ChapterNumber, DocumentId, IssueTagNumber NOT NULL DEFAULT 0, KeySymbol, MepsLanguage, Type NOT NULL, Title);
      CREATE TABLE Bookmark (BookmarkId INTEGER PRIMARY KEY, LocationId, PublicationLocationId, Slot, Title NOT NULL, Snippet, BlockType, BlockIdentifier, UNIQUE (PublicationLocationId, Slot),
        CHECK((BlockType = 0 AND BlockIdentifier IS NULL) OR (BlockType BETWEEN 1 AND 2 AND BlockIdentifier IS NOT NULL)));
      CREATE TABLE Tag (TagId INTEGER PRIMARY KEY, Type, Name, UNIQUE (Type, Name));
      CREATE TABLE TagMap (TagMapId INTEGER PRIMARY KEY, NoteId, TagId, Position, UNIQUE (TagId, Position), UNIQUE (TagId, NoteId));
      INSERT INTO Location VALUES (1, NULL, NULL, NULL, 0, 'nwtsty', 4, 1, NULL), (2, 21, 1, NULL, 0, 'nwtsty', 4, 0, NULL), (3, NULL, NULL, 77, 20260100, 'w', 4, 0, NULL);
      INSERT INTO Bookmark VALUES (1, 2, 1, 0, 'Ecclesiaste 1', NULL, 0, NULL), (2, 2, 1, 2, 'Ecclesiaste 1:5', NULL, 2, 5);
      INSERT INTO Tag VALUES (1, 0, 'Favorite'), (2, 1, 'Discorso pubblico');
      INSERT INTO TagMap VALUES (1, 10, 2, 4);`);
    const place = async (b) => (b.doc === 'x' ? null : { loc: b.doc ? 3 : 2, title: 'T' });
    const verse = (v) => ({ book: 21, chapter: 1, verse: v, created: v });
    const list = [verse(1), ...[...Array(10).keys()].map((i) => verse(10 + i)), { doc: '77', par: 7 }, { doc: '77' }, { doc: 'x' }];
    assert.deepStrictEqual(await writeBookmarks(d, list, new Set(['21:1:5']), place), { added: 11, deleted: 1, full: 1 });
    const slots = (pub) => d.exec(`SELECT Slot, BlockType, BlockIdentifier FROM Bookmark WHERE PublicationLocationId ${pub} ORDER BY Slot`)[0].values;
    assert.deepStrictEqual(slots('= 1').map((r) => r[0]), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepStrictEqual(slots('= 1')[1], [1, 2, 19], 'the most recent first');
    assert.deepStrictEqual(slots('<> 1'), [[0, 1, 7], [1, 0, null]]);
    assert.deepStrictEqual(await writeBookmarks(d, list, new Set(), place), { added: 0, deleted: 0, full: 1 }, 'a second export adds nothing');

    const names = { 'Fede-e-opere': 'Fede e opere' };
    assert.strictEqual(writeTags(d, 11, ['Discorso-pubblico', 'Fede-e-opere', 'Fede-e-opere'], (x) => names[x]), 2);
    assert.strictEqual(writeTags(d, 11, ['Fede-e-opere'], (x) => names[x]), 0, 'already there; the other tag stays');
    assert.deepStrictEqual(d.exec('SELECT m.NoteId, t.Name, m.Position FROM TagMap m JOIN Tag t ON t.TagId = m.TagId ORDER BY 1, 2')[0].values,
      [[10, 'Discorso pubblico', 4], [11, 'Discorso pubblico', 5], [11, 'Fede e opere', 0]]);
    const [blk] = parseJwlBlocks(jwlNoteBlock({ title: 'T', content: 'testo #dentro', tags: ['a', 'b-c'], modified: '2026-01-02', guid: 'ABCDEF12-3456' }));
    assert.deepStrictEqual([blk.tags, blk.content], [['a', 'b-c'], 'testo #dentro']);
  }
  // JW Library® 26.12: one row per location, whatever the case of the symbol, and NULL counts as a value (its IX_Location_Key index).
  {
    const d = new SQL.Database();
    d.run(`CREATE TABLE Location (LocationId INTEGER PRIMARY KEY, BookNumber, ChapterNumber, DocumentId, IssueTagNumber NOT NULL DEFAULT 0, KeySymbol, MepsLanguage, Type NOT NULL, Title);
      CREATE UNIQUE INDEX IX_Location_Key ON Location (COALESCE(KeySymbol, '') COLLATE NOCASE, COALESCE(MepsLanguage, ''), COALESCE(DocumentId, ''), COALESCE(BookNumber, ''), COALESCE(ChapterNumber, ''), IssueTagNumber, Type);
      CREATE TABLE Bookmark (BookmarkId INTEGER PRIMARY KEY, LocationId, PublicationLocationId, Slot, Title, Snippet, BlockType, BlockIdentifier);
      INSERT INTO Location VALUES (1, NULL, NULL, NULL, 0, 'S-34', 4, 1, NULL), (2, NULL, NULL, 77, 0, 's-34', 4, 0, NULL), (3, NULL, NULL, 78, 0, 'x', NULL, 0, NULL), (4, NULL, NULL, NULL, 0, 'x', NULL, 1, NULL);`);
    assert.strictEqual(findLocation(d, { Type: 0, DocumentId: 77, KeySymbol: 'S-34', IssueTagNumber: 0, MepsLanguage: 4 }), 2);
    assert.strictEqual(findLocation(d, { Type: 0, DocumentId: 78, MepsLanguage: null }), 3);
    assert.strictEqual(findLocation(d, { Type: 0, DocumentId: 79 }), null);
    const place = async (b) => ({ loc: b.doc === '77' ? 2 : 3, title: 'T' });
    assert.strictEqual((await writeBookmarks(d, [{ doc: '77' }, { doc: '78' }], new Set(), place)).added, 2);
    assert.deepStrictEqual(d.exec('SELECT PublicationLocationId FROM Bookmark ORDER BY 1')[0].values, [[1], [4]]);
  }
  // The other files stay in the exported archive; manifest and database are the new ones, once each.
  {
    const u8 = new Uint8Array([1]);
    const out = backupFiles({ 'manifest.json': u8, 'userData.db': u8, 'default_thumbnail.png': u8, 'foto.jpg': u8, 'dir/': u8 }, 'userData.db', { version: 2 }, new Uint8Array([2]));
    assert.deepStrictEqual(out.map((f) => f.name), ['manifest.json', 'userData.db', 'default_thumbnail.png', 'foto.jpg']);
    assert.deepStrictEqual([JSON.parse(new TextDecoder().decode(out[0].data)).version, out[1].data[0]], [2, 2]);
  }
  const vault = path.join(__dirname, '..', '..', '..', '..');
  const backup = process.env.JWL_BACKUP || [path.join(vault, 'Note Bibbia'), path.join(vault, 'JWSTUDY', 'Note Bibbia')]
    .map((d) => path.join(d, 'JW Library', 'backup-base.jwlibrary')).find((f) => fs.existsSync(f));
  if (!backup) return console.log('OK zip e sql.js (lettura del backup saltata: file non trovato)');
  const buf = fs.readFileSync(backup);
  const entries = await unzipEntries(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const db = Object.keys(entries).find((n) => n.endsWith('.db'));
  assert(db, 'database nel backup');
  const plan = buildJwlPlan(SQL, entries[db], { validCode: () => true, hasDoc: () => true });
  assert(plan.marks.length > 0, 'evidenziazioni lette dal backup');
  for (const m of plan.marks.slice(0, 50)) assert(m.id && m.ranges && m.ranges.length, 'evidenziazione con id e intervalli');
  console.log(`OK zip e backup: ${plan.marks.length} evidenziazioni, ${plan.docMarks.length} nelle pubblicazioni, ${plan.bookmarks.length} segnalibri`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
