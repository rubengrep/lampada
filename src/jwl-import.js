import { Modal, Setting, normalizePath } from 'obsidian';
// sql.js 1.10.3 (MIT licence): copied from cdnjs into vendor/, esbuild includes it as text and base64.
import SQLJS_CODE from '../vendor/sql-wasm.txt';
import SQLJS_WASM from '../vendor/sql-wasm.wasm';
import { buildJwlPlan, formatIssue, jwlNoteBlock, safeFileName, unzipEntries, langOfMeps } from './jwl-formats.js';
import { formatNoteBlock, jwLibraryUrl, parseNoteFile, sleep, verseCode } from './text.js';
import { t, tLabel } from './i18n.js';
import { baseLang } from './constants.js';

/** The note as it is read back from the vault; null if its text has headings or lines that split the block (it cannot be read back whole). */
function wholeNote(n) {
  const { blocks, rest } = parseNoteFile(jwlNoteBlock({ ...n, tags: [], modified: '2000-01-01' }));
  return blocks.length === 1 && !rest.trim() ? blocks[0] : null;
}

/**
 * Brings into the text of a vault file the changes made in JW Library® to notes already imported. `now` and `old` are the
 * notes (guid → note of buildJwlPlan) of the new backup and of the previous one, the last state both sides shared: what
 * changed only here stays, what changed only in the app is taken, a text changed on both sides is kept twice.
 * ponytail: a backup exported here but never restored counts as shared; its text stays in the exported file.
 */
function updateNotes(text, now, old) {
  const res = { text, updated: 0, both: 0 };
  const { lines, blocks } = parseNoteFile(text);
  for (const b of blocks.reverse()) {
    const n = now.get(b.guid);
    const app = n && wholeNote(n);
    if (!app) continue;
    const o = old.get(b.guid);
    if (o && Date.parse(n.modified) < Date.parse(o.modified)) continue; // a backup older than the previous one
    const was = (o && wholeNote(o)) || {};
    const pick = (k) => (b[k] === app[k] || b[k] === was[k] ? app[k] : app[k] === was[k] ? b[k] : null);
    let title = pick('title');
    let content = pick('content');
    let both = false;
    if (content === null) {
      both = !b.content.includes(app.content);
      content = both ? `${b.content}\n\n*Testo in JW Library®:*\n\n${app.content}` : b.content;
    }
    if (title === null) {
      title = b.title;
      if (!content.includes(app.title)) {
        both = true;
        content = `${content}\n\n*Titolo in JW Library®:* ${app.title}`.trim();
      }
    }
    const had = o ? o.tags : [];
    const tags = [...new Set([...b.tags.filter((x) => n.tags.includes(x) || !had.includes(x)), ...n.tags.filter((x) => !had.includes(x))])];
    if (title === b.title && content === b.content && tags.join(' ') === b.tags.join(' ')) continue;
    const date = n.modified ? `*JW Library · ${String(n.modified).slice(0, 10)}*` : b.date;
    lines.splice(b.start, b.end - b.start, ...formatNoteBlock({ ...b, title, content, tags, date }).split('\n'), '');
    res.updated++;
    if (both) res.both++;
  }
  if (res.updated) res.text = lines.join('\n');
  return res;
}

/**
 * Answers written here (own: key → { v, t… }) that were then changed in JW Library®: same rule as the notes. `now` and `old` are the
 * answers of the new backup and of the previous one. Without this the older text written here would go back into the app at the next
 * export. An answer missing in the backup stays. Changes own; returns how many were updated.
 */
function updateAnswers(own, now, old, t = Date.now()) {
  let n = 0;
  const is = (x, y) => (x || '').trim() === (y || '').trim();
  for (const [key, a] of Object.entries(own)) {
    const app = now.get(key);
    if (app === undefined || is(app, a.v) || is(app, old.get(key))) continue;
    const mine = !is(a.v, old.get(key)); // changed on both sides: both texts stay
    if (mine && a.v.includes(app.trim())) continue;
    own[key] = { ...a, v: mine ? `${a.v.trim()}\n\n${app.trim()}` : app, t };
    n++;
  }
  return n;
}

/**
 * Highlights exported from here that never reached JW Library® (the exported backup was not restored): missing from the new
 * backup does not mean deleted in the app, they stay. `sent` = when they were exported; if one of a batch is in the backup, that
 * batch and the earlier ones had arrived, and what is missing of them was really deleted. Exports made before `sent` existed
 * (base.tracked missing) cannot be told apart: everything stays.
 */
function neverArrived(marks, ids, base) {
  if (!base || base.device !== 'Obsidian') return [];
  if (!base.tracked) return marks.filter((m) => m.src === 'jwl' && !ids.has(m.id));
  const arrived = marks.reduce((t, m) => (m.sent && ids.has(m.id) ? Math.max(t, m.sent) : t), 0);
  return marks.filter((m) => m.sent > arrived && !ids.has(m.id));
}

class JwlImporter {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.bible = plugin.bible;
  }

  /** sql.js (SQLite in WebAssembly), included in main.js: no download. */
  async loadSqlJs() {
    if (this.SQL) return this.SQL;
    const module = { exports: {} };
    // "process" hidden: sql.js must behave as in a browser also on desktop.
    new Function('module', 'exports', 'process', SQLJS_CODE)(module, module.exports, undefined);
    const initSqlJs = module.exports.default || module.exports;
    this.SQL = await initSqlJs({ wasmBinary: Uint8Array.from(atob(SQLJS_WASM), (c) => c.charCodeAt(0)) });
    return this.SQL;
  }

  /** Titles of the documents exported into the vault (to name the notes on publications). */
  async loadDocTitles() {
    const titles = new Map();
    const a = this.app.vault.adapter;
    const dir = this.bible.indexDir;
    if (!dir) return titles;
    for (const f of await this.bible.indexFiles()) {
      if (!f.endsWith('.json') || f.split('/').pop().startsWith('_')) continue;
      try {
        const idx = JSON.parse(await a.read(f));
        for (const [id, d] of Object.entries(idx.docs || {})) titles.set(String(id), { title: d.title, file: d.file, pub: idx.title });
      } catch (e) {
        /* unreadable index */
      }
    }
    return titles;
  }

  async ensureFolder(path) {
    const parts = normalizePath(path).split('/');
    let cur = '';
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(cur)) await this.app.vault.createFolder(cur);
    }
  }

  /** Appends to the file only the blocks with a JW Library® identifier not yet present. */
  async appendBlocks(path, header, blocks) {
    const fresh = (text) => blocks.filter((b) => !text.includes(`<!-- jwl:${b.guid}`));
    let file = this.bible.getFile(path);
    if (!file) {
      const todo = blocks;
      if (!todo.length) return 0;
      await this.ensureFolder(path.split('/').slice(0, -1).join('/'));
      await this.app.vault.create(path, `${header}\n\n${todo.map((b) => b.md).join('\n\n')}\n`);
      return todo.length;
    }
    let text = await this.app.vault.read(file);
    // Notes imported before the linked highlight was remembered: the link is added.
    let upgraded = false;
    for (const b of blocks) {
      if (!b.mark) continue;
      const old = `<!-- jwl:${b.guid} -->`;
      if (text.includes(old)) {
        text = text.replace(old, `<!-- jwl:${b.guid} | mark:${b.mark} -->`);
        upgraded = true;
      }
    }
    const todo = fresh(text);
    if (!todo.length) {
      if (upgraded) await this.app.vault.modify(file, text);
      return 0;
    }
    await this.app.vault.modify(file, `${text.replace(/\s*$/, '')}\n\n${todo.map((b) => b.md).join('\n\n')}\n`);
    return todo.length;
  }

  /** Changes made in the app to notes already in the vault (updateNotes on each file). */
  async updateVaultNotes(SQL, plan, res) {
    const byGuid = (p) => new Map([...p.bibleNotes, ...p.pubNotes].map((n) => [n.guid, n]));
    const a = this.app.vault.adapter;
    let old = new Map();
    let oldAnswers = new Map();
    if (await a.exists(this.plugin.jwlBasePath)) {
      const entries = await unzipEntries(await a.readBinary(this.plugin.jwlBasePath));
      const db = entries[Object.keys(entries).find((n) => n.endsWith('.db'))];
      const was = buildJwlPlan(SQL, db, { validCode: () => false, hasDoc: () => false });
      old = byGuid(was);
      oldAnswers = was.answers;
    }
    res.answers = updateAnswers(this.plugin.answers || {}, plan.answers, oldAnswers);
    const now = byGuid(plan);
    const folder = `${normalizePath(this.plugin.settings.notesFolder)}/`;
    for (const f of this.app.vault.getMarkdownFiles().filter((x) => x.path.startsWith(folder))) {
      const text = await this.app.vault.cachedRead(f);
      if (!text.includes('<!-- jwl:') || !updateNotes(text, now, old).updated) continue;
      await this.app.vault.process(f, (cur) => {
        const r = updateNotes(cur, now, old);
        res.updated += r.updated;
        res.both += r.both;
        return r.text;
      });
    }
  }

  get baseFolder() {
    return normalizePath(`${this.plugin.settings.notesFolder}/JW Library`);
  }

  async run(buffer, opts, progress, fileName) {
    await this.bible.ensureLoaded();
    progress(t('Opening the backup…'));
    const entries = await unzipEntries(buffer);
    const dbName = Object.keys(entries).find((n) => n.endsWith('.db'));
    if (!dbName) throw new Error(t('The backup doesn’t contain the notes database (userData.db).'));
    let manifest = {};
    try {
      manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    } catch (e) {
      /* missing manifest */
    }
    const SQL = await this.loadSqlJs(progress);
    progress(t('Reading notes and highlights…'));
    await this.plugin.library.ensureLoaded().catch(() => null);
    const lib = this.plugin.library;
    const plan = buildJwlPlan(SQL, entries[dbName], {
      validCode: (b, c, v) => this.bible.validCodes.has(verseCode(b, c, v)),
      hasDoc: (d) => lib.byDocId.has(String(d)),
      lang: this.plugin.langField().lang, // open language (undefined = base language): hasDoc applies only to that one
      base: baseLang(this.plugin.settings),
    });
    const res = { highlights: 0, bookmarks: 0, bibleNotes: 0, bibleFiles: 0, pubNotes: 0, pubFiles: 0, skipped: 0, updated: 0, both: 0 };

    // Also with the notes turned off: the export would put the old text back in the app. Before the new base is written:
    // if something fails, importing again finds the previous one still there.
    await this.updateVaultNotes(SQL, plan, res);
    // The backup stays as the base for export: it also contains everything Obsidian doesn't show.
    await this.ensureFolder(this.baseFolder);
    const basePath = this.plugin.jwlBasePath;
    await this.app.vault.adapter.writeBinary(basePath, buffer);
    const previous = this.plugin.jwlBase;
    this.plugin.jwlBase = {
      path: basePath,
      name: fileName || manifest.name || 'backup.jwlibrary',
      device: manifest.userDataBackup ? manifest.userDataBackup.deviceName : '',
      date: manifest.creationDate || '',
      importedAt: new Date().toISOString(),
    };
    this.plugin.tagNames = null;
    if (this.plugin.has('backupIn')) {
      const db = new SQL.Database(entries[dbName]);
      try {
        res.more = await this.plugin.ask('backupIn', db, (meps) => langOfMeps(meps, ''));
      } finally {
        db.close();
      }
    }

    if (opts.highlights) {
      // The backup's highlights replace those imported before; those created here and not yet exported remain.
      const incoming = [...plan.marks, ...plan.docMarks];
      const ids = new Set(incoming.map((m) => m.id));
      const now = Date.now();
      for (const m of neverArrived(this.plugin.marks, plan.markIds, previous)) {
        Object.assign(m, { src: 'local', mod: true, t: now });
        delete m.sent;
      }
      const local = this.plugin.marks.filter((m) => m.src === 'local' && !ids.has(m.id));
      const localSet = new Set(local);
      // Highlights of the old backup that are no longer there must be remembered as deleted (also on the other devices).
      for (const m of this.plugin.marks) if (!localSet.has(m) && !ids.has(m.id)) this.plugin.markTomb[m.id] = now;
      for (const m of incoming) m.t = now;
      this.plugin.marks = [...incoming, ...local];
      this.plugin.deletedJwl = [];
      this.plugin.rebuildMarkIndex();
      res.highlights = plan.marks.length;
      res.docHighlights = plan.docMarks.length;
      res.localMarks = local.length;
    }
    if (opts.bookmarks) {
      for (const bm of plan.bookmarks) {
        if (this.plugin.findBookmark(bm)) continue;
        this.plugin.bookmarks.push({ ...bm, created: Date.now(), t: Date.now() });
        res.bookmarks++;
      }
    }
    await this.plugin.saveAll();

    if (opts.bibleNotes) {
      const byPath = new Map();
      for (const n of plan.bibleNotes) {
        const book = this.bible.byNum.get(n.b);
        if (!book) continue;
        const path = n.verse
          ? this.plugin.verseNoteFile(book, n.ch, n.verse)?.path || this.plugin.notePath(book, n.ch, n.verse)
          : normalizePath(`${this.plugin.settings.notesFolder}/${book.title} ${n.ch}.md`);
        if (!byPath.has(path)) byPath.set(path, { book, chapter: n.ch, verse: n.verse, notes: [] });
        byPath.get(path).notes.push(n);
      }
      let i = 0;
      for (const [path, g] of byPath) {
        if (++i % 25 === 0) {
          progress(t('Bible notes: {i}/{n}…', { i, n: byPath.size }));
          await sleep(0);
        }
        const label = g.verse ? `${g.book.title} ${g.chapter}:${g.verse}` : `${g.book.title} ${g.chapter}`;
        const ref = { book: g.book.num, chapter: g.chapter, verse: g.verse || undefined };
        const tags = [...new Set(['nota-bibbia', ...g.notes.flatMap((n) => n.tags)])];
        let quote = '';
        if (g.verse) {
          const data = await this.bible.getChapter(g.book.num, g.chapter).catch(() => null);
          const text = data ? this.bible.verseText(data, g.verse) : '';
          quote = `> [!quote] [${label}](${jwLibraryUrl(ref)})\n> ${text}`;
        } else quote = `> [!quote] [${label}](${jwLibraryUrl({ ...ref, verse: 0 })})`;
        const header = [
          '---',
          `riferimento: "${label}"`,
          g.verse ? `codice: "${verseCode(g.book.num, g.chapter, g.verse)}"` : null,
          `tags: [${tags.map((t) => JSON.stringify(t)).join(', ')}]`,
          '---',
          quote,
        ]
          .filter((l) => l !== null)
          .join('\n');
        const blocks = g.notes.map((n) => ({ guid: n.guid, md: jwlNoteBlock(n) }));
        const added = await this.appendBlocks(path, header, blocks);
        res.bibleNotes += added;
        res.skipped += blocks.length - added;
        if (added) res.bibleFiles++;
      }
    }

    if (opts.pubNotes) {
      const titles = await this.loadDocTitles();
      const folder = normalizePath(`${this.plugin.settings.notesFolder}/JW Library`);
      const byFile = new Map();
      // JW Library® can write the same symbol in capitals or not: "s-34" goes in the file "S-34.md" already there (on many disks it is the same file).
      const paths = new Map(this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(`${folder}/`)).map((f) => [f.path.toLowerCase(), f.path]));
      for (const n of plan.pubNotes) {
        const issue = formatIssue(n.issue);
        const name = safeFileName(`${n.sym || 'pubblicazione'}${issue ? ` ${issue}` : ''}`);
        const wanted = `${folder}/${name}.md`;
        const path = paths.get(wanted.toLowerCase()) || wanted;
        paths.set(wanted.toLowerCase(), path);
        if (!byFile.has(path)) byFile.set(path, { sym: n.sym, issue, notes: [] });
        byFile.get(path).notes.push(n);
      }
      let i = 0;
      for (const [path, g] of byFile) {
        if (++i % 10 === 0) {
          progress(t('Publication notes: {i}/{n}…', { i, n: byFile.size }));
          await sleep(0);
        }
        const pubTitle = g.notes.map((n) => titles.get(String(n.doc))?.pub).find(Boolean);
        const header = [
          '---',
          `pubblicazione: "${g.sym}"`,
          g.issue ? `numero: "${g.issue}"` : null,
          `tags: ["jw-library"]`,
          '---',
          `# ${pubTitle || g.sym}${g.issue ? ` (${g.issue})` : ''}`,
        ]
          .filter((l) => l !== null)
          .join('\n');
        const blocks = g.notes.map((n) => {
          const doc = titles.get(String(n.doc));
          const docLabel = doc ? doc.title : n.locTitle || `Documento ${n.doc}`;
          const links = [];
          if (n.doc) links.push(`[${n.par ? `¶${n.par}` : 'Apri'} in JW Library](jwlibrary:///finder?docid=${n.doc}${n.par ? `&par=${n.par}` : ''})`);
          if (doc && doc.file) links.push(`[[${doc.file}${n.par ? `#^p${n.par}` : ''}|${n.par ? `¶${n.par}` : 'apri'} nel vault]]`);
          return { guid: n.guid, mark: n.mark, md: jwlNoteBlock(n, [`**${docLabel}** · ${links.join(' · ')}`]) };
        });
        const added = await this.appendBlocks(path, header, blocks);
        res.pubNotes += added;
        res.skipped += blocks.length - added;
        if (added) res.pubFiles++;
      }
    }
    return res;
  }
}

class JwlImportModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.opts = { bibleNotes: true, highlights: true, bookmarks: true, pubNotes: true };
  }

  onOpen() {
    const { contentEl } = this;
    this.titleEl.setText(t('Import JW Library® backup'));
    contentEl.createEl('p', {
      text: t('Choose a .jwlibrary file (in JW Library®: Settings → Backup and Restore → Create a Backup). You can import newer backups again: notes already imported take the changes made in the app.'),
      cls: 'setting-item-description',
    });
    const opt = (key, name, desc) =>
      new Setting(contentEl)
        .setName(tLabel(name))
        .setDesc(desc)
        .addToggle((t) => t.setValue(this.opts[key]).onChange((v) => (this.opts[key] = v)));
    opt('bibleNotes', 'Note sulla Bibbia', t('In the personal verse notes ({folder}).', { folder: this.plugin.settings.notesFolder }));
    opt('highlights', 'Evidenziazioni sulla Bibbia', t('Word by word, as in JW Library®. They replace the ones imported before; those created in Obsidian and not yet exported stay.'));
    opt('bookmarks', 'Segnalibri sulla Bibbia', t('In the reader’s bookmarks.'));
    opt('pubNotes', 'Note sulle pubblicazioni', t('One file per publication in {folder}.', { folder: `${this.plugin.settings.notesFolder}/JW Library` }));

    this.statusEl = contentEl.createDiv('lmp-import-status');
    const input = contentEl.createEl('input', { type: 'file', attr: { style: 'display:none' } });
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(t('Choose the backup…'))
        .setCta()
        .onClick(() => input.click())
    );
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      contentEl.querySelectorAll('button, input').forEach((el) => (el.disabled = true));
      try {
        const res = await new JwlImporter(this.plugin).run(await file.arrayBuffer(), this.opts, (msg) => this.statusEl.setText(msg), file.name);
        this.statusEl.empty();
        this.statusEl.createEl('p', { text: t('Import from “{file}” complete:', { file: file.name }) });
        const ul = this.statusEl.createEl('ul');
        ul.createEl('li', { text: t('{n} Bible notes ({files} files)', { n: res.bibleNotes, files: res.bibleFiles }) });
        ul.createEl('li', { text: res.localMarks ? t('{n} Bible highlights (+{local} created in Obsidian, kept)', { n: res.highlights, local: res.localMarks }) : t('{n} Bible highlights', { n: res.highlights }) });
        if (res.docHighlights) ul.createEl('li', { text: t('{n} highlights on publications in the vault', { n: res.docHighlights }) });
        ul.createEl('li', { text: t('{n} bookmarks', { n: res.bookmarks }) });
        ul.createEl('li', { text: t('{n} publication notes ({files} files)', { n: res.pubNotes, files: res.pubFiles }) });
        if (res.updated) ul.createEl('li', { text: t('{n} notes updated with the changes made in JW Library®', { n: res.updated }) });
        if (res.more) ul.createEl('li', { text: res.more });
        if (res.answers) ul.createEl('li', { text: t('{n} answers updated with the changes made in JW Library®', { n: res.answers }) });
        if (res.both) ul.createEl('li', { text: t('{n} notes changed both here and in JW Library®: both texts kept', { n: res.both }) });
        if (res.skipped) ul.createEl('li', { text: t('{n} notes already there, skipped', { n: res.skipped }) });
        for (const v of this.plugin.views()) if (v.state.mode === 'reader') v.decorateVerses();
        this.plugin.noteIndex.build();
      } catch (e) {
        console.error('[lampada] importazione non riuscita', e);
        this.statusEl.setText(t('Error: {msg}', { msg: e.message }));
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { updateNotes, updateAnswers, neverArrived, wholeNote, JwlImporter, JwlImportModal };
