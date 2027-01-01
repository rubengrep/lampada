import { Modal, Setting, normalizePath } from 'obsidian';
import { JWL_COLORS, jwlTag, langOfMeps, mepsOf, unzipEntries } from './jwl-formats.js';
import { baseLang, pubLang } from './constants.js';
import { JwlImportModal, JwlImporter, wholeNote } from './jwl-import.js';
import { JWL_MARKER_RE, jwTokenCount, parseCode } from './text.js';
import { t } from './i18n.js';
import { bookmarkKey } from './ui.js';
import { dbRows, findLocation } from './jwl-db.js';

/* ------------------------------------------------------------------ */
/* Export of a JW Library® backup (.jwlibrary)                         */
/* ------------------------------------------------------------------ */

const JWL_COLOR_INDEX = Object.fromEntries(Object.entries(JWL_COLORS).map(([i, c]) => [c, +i]));

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Creates a zip archive (deflate) without external libraries. */
async function zipFiles(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const stream = new Blob([f.data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const data = new Uint8Array(await new Response(stream).arrayBuffer());
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 8, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 8, true);
    cd.setUint16(12, dosTime, true);
    cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of all) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

async function sha256Hex(u8) {
  const h = await crypto.subtle.digest('SHA-256', u8);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Local date in the format of JW Library® manifests: 2026-10-17T17:16:41+0200 */
function jwlStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sign}${p(Math.floor(Math.abs(off) / 60))}${p(Math.abs(off) % 60)}`;
}

/**
 * JW Library® note blocks written in the vault notes:
 * "### Title" + "<!-- jwl:GUID -->" + text (up to the next block or heading).
 */
function parseJwlBlocks(text) {
  const out = [];
  const parts = text.split(/\n(?=### )/);
  for (const part of parts) {
    const lines = part.split('\n');
    const head = /^### (.*)$/.exec(lines[0] || '');
    const marker = JWL_MARKER_RE.exec((lines[1] || '').trim());
    if (!head || !marker) continue;
    let body = lines.slice(2);
    let doc = null;
    if (body.length && /^\*\*.*jwlibrary:\/\/\/finder\?docid=/.test(body[0])) {
      // note on a publication: document, paragraph and (if it is not the base one) language
      const m = /docid=(\d+)(?:&par=(\d+))?(?:&wtlocale=([A-Z]+))?/.exec(body[0]);
      doc = { doc: m[1], par: m[2] ? +m[2] : null, lang: m[3] || undefined };
      body = body.slice(1);
    }
    const stop = body.findIndex((l) => /^(#{1,2} |---\s*$)/.test(l));
    if (stop >= 0) body = body.slice(0, stop);
    let content = body.join('\n').replace(/\r\n/g, '\n').trim();
    // Final line added on import: tags and date.
    const meta = /(?:^|\n)(#[^\s#]+(?: +#[^\s#]+)*)?(?: · )?(?:\*JW Library · \d{4}-\d{2}-\d{2}\*)?$/.exec(content);
    const tags = ((meta && meta[1]) || '').split(/\s+/).filter(Boolean).map((x) => x.slice(1));
    content = content.replace(/\n*(?:#[^\s#]+(?: #[^\s#]+)*)?(?: · )?(?:\*JW Library · \d{4}-\d{2}-\d{2}\*)?$/, '').trim();
    out.push({ guid: marker[1], mark: marker[2] || '', title: head[1].trim(), content, doc, tags });
  }
  return out;
}

/**
 * Is the title in the note (### …, cut at 160 characters on import, then read without trailing spaces) that of the
 * backup? If so the backup keeps the whole title: without the trim, a cut ending with a space shortened it.
 */
function sameNoteTitle(blockTitle, dbTitle) {
  const old = (dbTitle || '').replace(/\s+/g, ' ').trim();
  return blockTitle === old.slice(0, 160).trim() || (blockTitle === 'Nota' && !old);
}

/** The files of the new archive: those of the starting one (the other files too, without them the restore fails) with the new manifest and database. */
function backupFiles(entries, dbName, manifest, bytes) {
  const own = ['manifest.json', dbName];
  return [
    { name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
    { name: dbName, data: bytes },
    ...Object.entries(entries).filter(([name]) => !own.includes(name) && !name.endsWith('/')).map(([name, data]) => ({ name, data })),
  ];
}

/**
 * Tags of a note: those missing in the backup are added (names = label with spaces and emoji). None is removed: the note
 * in the vault does not know the tags added in JW Library® after its import. Returns how many were added.
 */
function writeTags(db, noteId, tags, nameOf) {
  if (!tags.length) return 0;
  const have = new Set(dbRows(db, 'SELECT t.Name AS name FROM TagMap m JOIN Tag t ON t.TagId = m.TagId WHERE m.NoteId = ? AND t.Type = 1', [noteId]).map((r) => jwlTag(r.name)));
  let n = 0;
  for (const tag of new Set(tags.map(jwlTag))) {
    if (!tag || have.has(tag)) continue;
    const find = () => dbRows(db, 'SELECT TagId AS id, Name AS name FROM Tag WHERE Type = 1').find((r) => jwlTag(r.name) === tag);
    let row = find();
    if (!row) {
      db.run('INSERT INTO Tag (Type, Name) VALUES (1, ?)', [nameOf(tag)]);
      row = dbRows(db, 'SELECT last_insert_rowid() AS id')[0];
    }
    db.run('INSERT INTO TagMap (NoteId, TagId, Position) SELECT ?, ?, COALESCE(MAX(Position), -1) + 1 FROM TagMap WHERE TagId = ?', [noteId, row.id, row.id]);
    n++;
  }
  return n;
}

/** JW Library® has ten bookmarks per publication (the Bible is one, an issue is one). */
const BOOKMARK_SLOTS = 10;

/**
 * Bookmarks: removes from the backup those in `gone` (keys of bookmarkKey) and adds the missing ones of `list` in the free
 * slots. place(b) → { loc, title, snippet } (Location of the chapter or document), null = not known here.
 * Returns { added, deleted, full (no free slot) }.
 */
async function writeBookmarks(db, list, gone, place) {
  const res = { added: 0, deleted: 0, full: 0 };
  const have = new Set();
  for (const r of dbRows(db, `SELECT b.BookmarkId AS id, l.BookNumber AS book, l.ChapterNumber AS chapter, l.DocumentId AS doc, b.BlockType AS t, b.BlockIdentifier AS v
      FROM Bookmark b JOIN Location l ON l.LocationId = b.LocationId`)) {
    // Same reading as the import: a bookmark on the whole chapter is on verse 1.
    const key = bookmarkKey(r.book ? { book: r.book, chapter: r.chapter, verse: (r.t === 2 && r.v) || 1 } : { doc: r.doc, par: r.t === 1 ? r.v : 0 });
    if (gone.has(key)) {
      db.run('DELETE FROM Bookmark WHERE BookmarkId = ?', [r.id]);
      res.deleted++;
    } else have.add(key);
  }
  for (const b of [...list].sort((x, y) => (y.created || 0) - (x.created || 0))) {
    if (have.has(bookmarkKey(b))) continue;
    const p = await place(b);
    if (!p) continue;
    const l = dbRows(db, 'SELECT KeySymbol AS k, MepsLanguage AS m, IssueTagNumber AS i FROM Location WHERE LocationId = ?', [p.loc])[0];
    let pub = findLocation(db, { Type: 1, KeySymbol: l.k, MepsLanguage: l.m, IssueTagNumber: l.i });
    if (!pub) {
      db.run('INSERT INTO Location (KeySymbol, MepsLanguage, IssueTagNumber, Type) VALUES (?, ?, ?, 1)', [l.k, l.m, l.i]);
      pub = dbRows(db, 'SELECT last_insert_rowid() AS id')[0].id;
    }
    const used = new Set(dbRows(db, 'SELECT Slot AS s FROM Bookmark WHERE PublicationLocationId = ?', [pub]).map((r) => r.s));
    const slot = [...Array(BOOKMARK_SLOTS).keys()].find((s) => !used.has(s));
    if (slot === undefined) {
      res.full++;
      continue;
    }
    const block = b.doc ? b.par || null : b.verse;
    db.run('INSERT INTO Bookmark (LocationId, PublicationLocationId, Slot, Title, Snippet, BlockType, BlockIdentifier) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      p.loc, pub, slot, p.title, p.snippet || null, block ? (b.doc ? 1 : 2) : 0, block,
    ]);
    res.added++;
  }
  return res;
}

class JwlExporter {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.bible = plugin.bible;
    this.importer = new JwlImporter(plugin);
  }

  async run(progress) {
    const a = this.app.vault.adapter;
    const base = this.plugin.jwlBase;
    if (!base || !(await a.exists(this.plugin.jwlBasePath))) {
      throw new Error(t('First import a JW Library® backup: the export starts from it, so nothing is lost in the new backup.'));
    }
    await this.bible.ensureLoaded();
    progress(t('Reading the starting backup…'));
    const entries = await unzipEntries(await a.readBinary(this.plugin.jwlBasePath));
    const dbName = Object.keys(entries).find((n) => n.endsWith('.db'));
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    const SQL = await this.importer.loadSqlJs(progress);
    const db = new SQL.Database(entries[dbName]);
    const res = { added: 0, updated: 0, deleted: 0, notesUpdated: 0, notesAdded: 0, notesSkipped: 0, tags: 0 };
    const fresh = new Set(); // highlights the backup did not have: neverArrived() needs to know them
    let bytes;
    let more;
    try {
      const one = (sql, params) => {
        const st = db.prepare(sql);
        st.bind(params || []);
        const row = st.step() ? st.getAsObject() : null;
        st.free();
        return row;
      };
      const exec = (sql, params) => db.run(sql, params || []);
      const lastId = () => one('SELECT last_insert_rowid() AS id').id;

      const loc = one(`SELECT KeySymbol AS k, MepsLanguage AS m FROM Location WHERE BookNumber IS NOT NULL AND ChapterNumber IS NOT NULL
          GROUP BY KeySymbol, MepsLanguage ORDER BY COUNT(*) DESC LIMIT 1`) || { k: this.bible.symbol, m: 4 };
      // Bible of each language in the backup: the most used one in that language, otherwise Lampada's Bible in that language.
      const bibleLocs = new Map();
      const bibleLoc = (meps) => {
        if (meps === loc.m) return loc;
        if (!bibleLocs.has(meps)) {
          const r = one(`SELECT KeySymbol AS k FROM Location WHERE BookNumber IS NOT NULL AND MepsLanguage = ? GROUP BY KeySymbol ORDER BY COUNT(*) DESC LIMIT 1`, [meps]);
          const s = this.plugin.settings;
          const l = langOfMeps(meps, baseLang(s));
          bibleLocs.set(meps, { k: r ? r.k : (l ? (s.symbols || {})[l] : s.symbol) || 'nwt', m: meps });
        }
        return bibleLocs.get(meps);
      };
      const locationId = (b, c, meps = loc.m) => {
        const bl = bibleLoc(meps);
        const found = findLocation(db, { Type: 0, BookNumber: b, ChapterNumber: c, KeySymbol: bl.k, MepsLanguage: bl.m });
        if (found) return found;
        const book = meps === loc.m ? this.bible.byNum.get(b) : null;
        exec('INSERT INTO Location (BookNumber, ChapterNumber, KeySymbol, MepsLanguage, Type, Title, IssueTagNumber) VALUES (?, ?, ?, ?, 0, ?, 0)', [
          b,
          c,
          bl.k,
          bl.m,
          book ? `${book.title} ${c}` : null,
        ]);
        return lastId();
      };
      const lastToken = async (b, c, v) => {
        const data = await this.bible.getChapter(b, c);
        return Math.max(0, jwTokenCount(this.bible.verseText(data, v)) - 1);
      };

      progress(t('Highlights…'));
      for (const g of this.plugin.deletedJwl) {
        const r = one('SELECT UserMarkId AS id FROM UserMark WHERE UserMarkGuid = ?', [g]);
        if (!r) continue;
        exec('UPDATE Note SET UserMarkId = NULL WHERE UserMarkId = ?', [r.id]);
        exec('DELETE FROM BlockRange WHERE UserMarkId = ?', [r.id]);
        exec('DELETE FROM UserMark WHERE UserMarkId = ?', [r.id]);
        res.deleted++;
      }
      const lib = this.plugin.library;
      await lib.ensureLoaded().catch(() => null);
      // Document of a publication: Location with DocumentId, symbol and issue (e.g. 20150801, 20170100; books: 0)
      const docLocationId = (m) => {
        const d = lib.byDocId.get(String(m.doc));
        const k = (m.loc && m.loc.k) || (d && d.pub.symbol) || null; // null = publication no longer in the library
        let i = m.loc ? m.loc.i : 0;
        if (!m.loc && d && d.issue && /^\d{6,8}$/.test(d.issue)) i = +d.issue.padEnd(8, '0');
        const lang = m.loc && m.loc.lang != null ? m.loc.lang : mepsOf(m.lang, baseLang(this.plugin.settings));
        const found =
          findLocation(db, { Type: 0, DocumentId: +m.doc, KeySymbol: k, IssueTagNumber: i, MepsLanguage: lang }) ||
          findLocation(db, { Type: 0, DocumentId: +m.doc, MepsLanguage: lang });
        if (found) return found;
        exec('INSERT INTO Location (DocumentId, IssueTagNumber, KeySymbol, MepsLanguage, Type, Title) VALUES (?, ?, ?, ?, 0, ?)', [+m.doc, i, k, lang, d ? d.title : null]);
        return lastId();
      };
      for (const m of this.plugin.marks) {
        const existing = one('SELECT UserMarkId AS id FROM UserMark WHERE UserMarkGuid = ?', [m.id]);
        if (existing && !m.mod) continue;
        const ranges = [];
        for (const r of m.ranges) {
          if (m.doc && r.e < 0) continue; // in documents the ranges are always explicit
          // ponytail: "up to the end of the verse" is counted on the open Bible; for another language that piece is skipped.
          if (r.e < 0 && (m.lang || undefined) !== this.plugin.langField().lang) continue;
          ranges.push({ v: r.v, s: r.s, e: r.e < 0 ? await lastToken(m.b, m.c, r.v) : r.e });
        }
        if (!ranges.length) continue;
        let id;
        if (existing) {
          id = existing.id;
          exec('UPDATE UserMark SET ColorIndex = ? WHERE UserMarkId = ?', [JWL_COLOR_INDEX[m.color], id]);
          exec('DELETE FROM BlockRange WHERE UserMarkId = ?', [id]);
          res.updated++;
        } else {
          exec('INSERT INTO UserMark (ColorIndex, LocationId, StyleIndex, UserMarkGuid, Version) VALUES (?, ?, 0, ?, 1)', [
            JWL_COLOR_INDEX[m.color],
            m.doc ? docLocationId(m) : locationId(m.b, m.c, mepsOf(m.lang, baseLang(this.plugin.settings))),
            m.id,
          ]);
          id = lastId();
          fresh.add(m);
          res.added++;
        }
        for (const r of ranges) {
          exec('INSERT INTO BlockRange (BlockType, Identifier, StartToken, EndToken, UserMarkId) VALUES (?, ?, ?, ?, ?)', [m.doc ? 1 : 2, r.v, r.s, r.e, id]);
        }
      }

      // Answers written in Obsidian in the publications' fields ("La tua risposta")
      res.answers = 0;
      // In JW Library® answers have no language (Location with empty MepsLanguage): they apply to the document in every language.
      const answerLocationId = (doc) => {
        const r =
          one('SELECT f.LocationId AS id FROM InputField f JOIN Location l ON l.LocationId = f.LocationId WHERE l.DocumentId = ? LIMIT 1', [+doc]) ||
          one('SELECT LocationId AS id FROM Location WHERE DocumentId = ? AND MepsLanguage IS NULL AND Type = 0', [+doc]);
        if (r) return r.id;
        const d = lib.byDocId.get(String(doc));
        if (!d) return null;
        const i = d.issue && /^\d{6,8}$/.test(d.issue) ? +d.issue.padEnd(8, '0') : 0;
        exec('INSERT INTO Location (DocumentId, IssueTagNumber, KeySymbol, MepsLanguage, Type, Title) VALUES (?, ?, ?, NULL, 0, ?)', [+doc, i, d.pub.symbol, d.title]);
        return lastId();
      };
      for (const ans of Object.values(this.plugin.answers || {})) {
        const locId = answerLocationId(ans.doc);
        if (!locId) continue;
        if ((ans.v || '').trim()) exec('INSERT OR REPLACE INTO InputField (LocationId, TextTag, Value) VALUES (?, ?, ?)', [locId, ans.tag, ans.v]);
        else exec('DELETE FROM InputField WHERE LocationId = ? AND TextTag = ?', [locId, ans.tag]);
        res.answers++;
      }

      // Removed here after the starting backup: those removed before may have been put back in JW Library®.
      const since = Date.parse(base.importedAt) || 0;
      const gone = new Set(Object.entries(this.plugin.bmTomb || {}).filter(([, at]) => at > since).map(([k]) => k));
      for (const b of this.plugin.bookmarks) gone.delete(bookmarkKey(b));
      res.bookmarks = await writeBookmarks(db, this.plugin.bookmarks, gone, async (b) => {
        if (b.doc) {
          const d = lib.byDocId.get(String(b.doc));
          if (!d) return null;
          const snippet = b.par ? await lib.paragraphText(d, b.par, true).catch(() => '') : '';
          return { loc: docLocationId({ doc: b.doc, lang: this.plugin.langField().lang }), title: d.title, snippet };
        }
        const book = this.bible.byNum.get(b.book);
        if (!book) return null;
        const data = await this.bible.getChapter(b.book, b.chapter).catch(() => null);
        return { loc: locationId(b.book, b.chapter), title: `${book.title} ${b.chapter}:${b.verse}`, snippet: data ? this.bible.verseText(data, b.verse) : '' };
      });

      progress(t('Notes…'));
      await this.plugin.loadTagNames();
      const tagNote = (id, blk) => (res.tags += writeTags(db, id, blk.tags, (x) => this.plugin.tagLabel(x)));
      const folder = normalizePath(this.plugin.settings.notesFolder);
      for (const f of this.app.vault.getMarkdownFiles().filter((x) => x.path.startsWith(`${folder}/`))) {
        const text = await this.app.vault.cachedRead(f);
        if (!text.includes('<!-- jwl:')) continue;
        const fm = this.app.metadataCache.getFileCache(f)?.frontmatter || {};
        for (const blk of parseJwlBlocks(text)) {
          const row = one('SELECT NoteId AS id, Title AS title, Content AS content FROM Note WHERE Guid = ?', [blk.guid]);
          if (row) {
            tagNote(row.id, blk);
            const sameTitle = sameNoteTitle(blk.title, row.title);
            const sameContent = blk.content === (row.content || '').replace(/\r\n/g, '\n').trim();
            if (sameTitle && sameContent) continue;
            // Text with headings: from the vault only its first part is read, the one of the backup stays.
            if (!wholeNote({ guid: blk.guid, title: row.title, content: row.content })) continue;
            exec("UPDATE Note SET Title = ?, Content = ?, LastModified = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE NoteId = ?", [
              sameTitle ? row.title : blk.title,
              blk.content,
              row.id,
            ]);
            res.notesUpdated++;
          } else if (fm.codice && /^\d{8}$/.test(String(fm.codice))) {
            const r = parseCode(fm.codice);
            const um = blk.mark ? one('SELECT UserMarkId AS id FROM UserMark WHERE UserMarkGuid = ?', [blk.mark]) : null;
            exec('INSERT INTO Note (Guid, UserMarkId, LocationId, Title, Content, BlockType, BlockIdentifier) VALUES (?, ?, ?, ?, ?, 2, ?)', [
              blk.guid,
              um ? um.id : null,
              locationId(r.book, r.chapter),
              blk.title,
              blk.content,
              r.verse,
            ]);
            tagNote(lastId(), blk);
            res.notesAdded++;
          } else if (blk.doc) {
            // note written in Lampada on a paragraph (BlockType 1) or on the document (0)
            const um = blk.mark ? one('SELECT UserMarkId AS id FROM UserMark WHERE UserMarkGuid = ?', [blk.mark]) : null;
            exec('INSERT INTO Note (Guid, UserMarkId, LocationId, Title, Content, BlockType, BlockIdentifier) VALUES (?, ?, ?, ?, ?, ?, ?)', [
              blk.guid,
              um ? um.id : null,
              docLocationId(blk.doc),
              blk.title,
              blk.content,
              blk.doc.par ? 1 : 0,
              blk.doc.par,
            ]);
            tagNote(lastId(), blk);
            res.notesAdded++;
          } else res.notesSkipped++;
        }
      }
      more = await this.plugin.ask('backupOut', db, (l) => mepsOf(l, pubLang(this.plugin.settings)));
      bytes = db.export();
    } finally {
      db.close();
    }

    progress(t('Creating the file…'));
    const stamp = jwlStamp();
    const name = `UserdataBackup_${stamp.slice(0, 10)}_Obsidian.jwlibrary`;
    manifest.name = name;
    manifest.creationDate = stamp;
    manifest.userDataBackup = { ...manifest.userDataBackup, databaseName: dbName, deviceName: 'Obsidian', lastModifiedDate: stamp, hash: await sha256Hex(bytes) };
    const zip = await zipFiles(backupFiles(entries, dbName, manifest, bytes));
    const outFolder = `${this.importer.baseFolder}/Esportati`;
    await this.importer.ensureFolder(outFolder);
    const outPath = `${outFolder}/${name}`;
    await a.writeBinary(outPath, zip.buffer);

    // The exported backup becomes the new base: it is what will be restored into JW Library®.
    await a.writeBinary(this.plugin.jwlBasePath, zip.buffer);
    this.plugin.jwlBase = { ...base, name, device: 'Obsidian', date: stamp, importedAt: new Date().toISOString(), tracked: base.device !== 'Obsidian' || !!base.tracked };
    for (const m of this.plugin.marks) {
      m.src = 'jwl';
      m.mod = false;
      m.t = Date.now();
      if (fresh.has(m)) m.sent = m.t;
    }
    this.plugin.deletedJwl = [];
    await this.plugin.saveAll();
    await more?.done();
    return { ...res, more: more?.text, path: outPath };
  }
}

class JwlExportModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
  }

  onOpen() {
    const { contentEl } = this;
    const base = this.plugin.jwlBase;
    this.titleEl.setText(t('Export JW Library® backup'));
    if (!base) {
      contentEl.createEl('p', { text: t('First import a JW Library® backup: the export starts from it and adds the changes made in Obsidian.') });
      new Setting(contentEl).addButton((b) =>
        b
          .setButtonText(t('Import a backup…'))
          .setCta()
          .onClick(() => {
            this.close();
            new JwlImportModal(this.plugin).open();
          })
      );
      return;
    }
    const pending = this.plugin.marks.filter((m) => m.mod).length + this.plugin.deletedJwl.length;
    contentEl.createEl('p', {
      text: t('Creates a new .jwlibrary file from “{name}”{device}, adding the changes made in Obsidian: highlights ({n} to export), bookmarks, and notes with their tags.', { name: base.name, device: base.device ? ` (${base.device})` : '', n: pending }),
    });
    const warn = contentEl.createDiv('lmp-export-warning');
    warn.createEl('strong', { text: t('Warning: ') });
    warn.appendText(
      t('restoring a backup in JW Library® replaces all the data on the device. Anything you did in JW Library® after the starting backup would be lost: before exporting, import a recent backup.')
    );
    this.statusEl = contentEl.createDiv('lmp-import-status');
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(t('Create backup'))
        .setCta()
        .onClick(async () => {
          b.setDisabled(true);
          try {
            const res = await new JwlExporter(this.plugin).run((msg) => this.statusEl.setText(msg));
            this.statusEl.empty();
            this.statusEl.createEl('p', { text: t('Backup created:') });
            const ul = this.statusEl.createEl('ul');
            ul.createEl('li', { text: t('Highlights: {added} new, {updated} changed, {deleted} deleted', { added: res.added, updated: res.updated, deleted: res.deleted }) });
            ul.createEl('li', { text: t('Notes: {added} new, {updated} changed', { added: res.notesAdded, updated: res.notesUpdated }) });
            const bm = res.bookmarks;
            if (bm.added || bm.deleted) ul.createEl('li', { text: t('Bookmarks: {added} new, {deleted} deleted', { added: bm.added, deleted: bm.deleted }) });
            if (bm.full) ul.createEl('li', { text: t('Bookmarks left out: {n}. JW Library® has room for ten in each publication: remove some to make room.', { n: bm.full }) });
            if (res.tags) ul.createEl('li', { text: t('Tags added to the notes: {n}', { n: res.tags }) });
            if (res.more) ul.createEl('li', { text: res.more });
            if (res.answers) ul.createEl('li', { text: t('Answers in publications: {n}', { n: res.answers }) });
            ul.createEl('li', { text: res.path });
            const p = this.statusEl.createEl('p', { cls: 'setting-item-description' });
            p.setText(t('Open it with JW Library® (on the phone from the Files app, on the Mac with AirDrop or from the folder) and choose “Restore”.'));
            if (this.app.showInFolder) this.app.showInFolder(res.path);
          } catch (e) {
            console.error('[lampada] esportazione non riuscita', e);
            this.statusEl.setText(t('Error: {msg}', { msg: e.message }));
            b.setDisabled(false);
          }
        })
    );
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { JWL_COLOR_INDEX, CRC_TABLE, crc32, zipFiles, sha256Hex, jwlStamp, parseJwlBlocks, sameNoteTitle, findLocation, backupFiles, writeBookmarks, writeTags, JwlExporter, JwlExportModal };
