import { Notice, normalizePath } from 'obsidian';
import { CITE_PERIODICALS, issueLabel } from './library-data.js';
import { BOOK_ABBR, EXTRA_ALIASES, INDEX_MIRROR, baseLang, langRoot, pubLang } from './constants.js';
import { JW_LANGS, compare, t } from './i18n.js';
import { BOOK_INFO, sheet } from './content-languages.js';
import { fileAt, fileMeta, linkDest, readFile, scanHidden } from './file.js';
import { JWLIB_LINK_RE, codesFromJwUrl, extractBlock, jwLibraryUrl, hebrewNumber, nameKey, norm, parseChapterMarkdown, parseCode, parseOutline, parseVerseList, plainText, refFromCodes, stripFrontmatter, verseCode } from './text.js';

/* ------------------------------------------------------------------ */
/* Bible data                                                          */
/* ------------------------------------------------------------------ */

/** Like nameKey(), with the accents. */
const exactKey = (s) => String(s).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** Lowercase without accents, one character for each character (Korean too, that norm() takes apart). */
const same = (s) => norm(String(s).replace(/[\u0591-\u05c7]/g, ' ')).normalize('NFC');

class BibleData {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.books = [];
    this.byNum = new Map();
    this.bySlug = new Map();
    this.names = new Map();
    this.chapterCache = new Map();
    this.docCache = new Map();
    this.searchIndex = null;
    this.loadPromise = null;
    this.pubFolders = [];
    this.bookInfo = new Map();
    this.outlines = new Map();
    this.verseDataCache = new Map();
  }

  /** Folder of the publications in the chosen language (constants.js, langRoot). */
  get root() {
    return normalizePath(langRoot(this.plugin.settings));
  }

  /** Bible in use in the chosen language: settings.symbol for the base language (constants.js baseLang), settings.symbols[language] for the others. */
  get symbol() {
    const s = this.plugin.settings;
    const l = pubLang(s);
    return l === baseLang(s) ? s.symbol : (s.symbols && s.symbols[l]) || 'nwt';
  }

  setSymbol(sym) {
    const s = this.plugin.settings;
    const l = pubLang(s);
    if (l === baseLang(s)) s.symbol = sym;
    else s.symbols = { ...(s.symbols || {}), [l]: sym };
  }

  get prefix() {
    const r = this.root;
    return r && r !== '/' ? `${r}/` : '';
  }

  get bibleFolder() {
    return `${this.prefix}${this.folder || this.symbol}`;
  }

  isPublicationFile(path) {
    return this.pubFolders.some((f) => path.startsWith(f));
  }

  /** rescan=false: does not list the files of the hidden folder again (already listed, e.g. going back to a language). */
  reset(rescan = true) {
    this.rescan = rescan;
    this.loadPromise = null;
    this.docPubs = null;
    this.bookInfo.clear();
    this.outlines.clear();
    this.verseDataCache.clear();
    this.chapterCache.clear();
    this.docCache.clear();
    this.searchIndex = null;
  }

  ensureLoaded() {
    if (!this.loadPromise) {
      this.loadPromise = this.load().catch((e) => {
        this.loadPromise = null;
        throw e;
      });
    }
    return this.loadPromise;
  }

  /** Looks for the folder with the indexes (index, or Indici with the old name): first in the configured folder, then in the vault. */
  async findIndexDir() {
    const a = this.app.vault.adapter;
    const candidates = (prefix) => [INDEX_MIRROR, 'Indici'].map((d) => ({ prefix, dir: `${prefix}${d}` }));
    const prefixes = [this.prefix];
    // The other languages have only their own folder: searching the vault would find the Italian Bible.
    if (pubLang(this.plugin.settings) === baseLang(this.plugin.settings)) {
      try {
        const top = await a.list('');
        for (const f of top.folders) if (!f.split('/').pop().startsWith('.')) prefixes.push(`${f}/`);
      } catch (e) {
        /* list not available */
      }
      prefixes.push('');
    }
    // The configured Bible, otherwise the study one or the one from the EPUB.
    const syms = [...new Set([this.symbol, 'nwtsty', 'nwt'].filter(Boolean))];
    for (const prefix of prefixes) {
      for (const c of candidates(prefix)) for (const sym of syms) if (await a.exists(`${c.dir}/${sym}.json`)) return { ...c, sym };
    }
    return null;
  }

  async load() {
    const found = await this.findIndexDir();
    // noBible: the views show the panel to download it (bible-epub.js).
    if (!found) throw Object.assign(new Error(t('Bible not found: download or import it.')), { noBible: true });
    if (found.sym !== this.symbol) {
      this.setSymbol(found.sym);
      await this.plugin.saveAll(false);
    }
    if (found.prefix !== this.prefix && pubLang(this.plugin.settings) === baseLang(this.plugin.settings)) {
      this.plugin.settings.rootFolder = found.prefix.replace(/\/$/, '');
      await this.plugin.saveAll(false);
      new Notice(t('Lampada: found the Bible in “{folder}”', { folder: this.plugin.settings.rootFolder || '/' }));
    }
    // Publications in a hidden folder (.lampada/…): Obsidian doesn't see them, so they are listed.
    await scanHidden(this.app, found.prefix, this.rescan !== false);
    this.rescan = true;
    const path = `${found.dir}/${this.symbol}.json`;
    this.indexDir = found.dir;
    const idx = JSON.parse(await this.app.vault.adapter.read(path));
    if (!idx.books) throw new Error(t('{path} contains no Bible books.', { path }));
    this.folder = idx.folder || this.symbol;

    // Publication folders (Bibles, Glossario, Torre di Guardia, …): they are not personal notes.
    const pubs = new Set([this.folder, '_media', INDEX_MIRROR]);
    try {
      // The secondary indexes weigh ~15 MB: they are read only if changed, otherwise the stored folder is enough (per device).
      const lsKey = `lampada:pub-folders:${this.app.vault.getName()}${this.root === '.lampada/markdown' ? '' : `:${this.root}`}`;
      let known = {};
      try {
        known = JSON.parse(window.localStorage.getItem(lsKey) || '{}');
      } catch (e) {
        /* local storage not available: the indexes are read again */
      }
      const next = {};
      const others = [];
      const files = (await this.indexFiles()).filter((f) => f.split('/').pop() !== `${this.symbol}.json`);
      await Promise.all(
        files.map(async (f) => {
          const name = f.split('/').pop();
          const st = await this.app.vault.adapter.stat(f);
          const sig = st ? `${st.mtime}:${st.size}` : '';
          // [signature, folder, title if it is a complete Bible (with the books)]
          let entry = known[name] && known[name][0] === sig && known[name].length === 3 ? known[name] : null;
          if (!entry) {
            const idx = JSON.parse(await this.app.vault.adapter.read(f));
            entry = [sig, idx.folder || name.replace(/\.json$/, ''), Object.keys(idx.books || {}).length ? idx.title || name.replace(/\.json$/, '') : null];
          }
          next[name] = entry;
          pubs.add(entry[1]);
          if (entry[2] && /^[^.]+\.json$/.test(name)) others.push({ symbol: name.replace(/\.json$/, ''), title: entry[2] });
        })
      );
      this.others = others;
      try {
        window.localStorage.setItem(lsKey, JSON.stringify(next));
      } catch (e) {
        /* local storage not available */
      }
    } catch (e) {
      /* secondary indexes unreadable */
    }
    this.pubFolders = [...pubs].map((n) => `${this.prefix}${n}/`);
    this.useIndex(idx);
  }

  /** Books, names and verses from the index of the Bible. */
  useIndex(idx) {
    this.title = idx.title || this.symbol;
    // Complete Bibles in the vault (for the selector): the one in use and the others with the books
    this.bibles = [{ symbol: this.symbol, title: this.title }, ...(this.others || [])].sort((a, b) => compare(a.title, b.title));
    // Bible in another language (from the EPUB): EPUB abbreviations and the aliases of its language, not the Italian ones.
    this.italian = !idx.lang || idx.lang === 'I';
    this.words = sheet(JW_LANGS[idx.lang || 'I']);
    this.aliases = this.italian ? EXTRA_ALIASES : this.words.aliases || {};
    this.books = Object.entries(idx.books)
      .map(([num, b]) => ({
        num: +num,
        slug: b.slug || b.file,
        title: b.title,
        chapters: Array.isArray(b.chapters) ? b.chapters : Array.from({ length: +b.chapters || 0 }, (_, i) => i + 1),
        abbr: (!this.italian && b.abbr ? b.abbr.replace(/\.$/, '') : BOOK_ABBR[+num - 1]) || b.title,
        chapterName: b.chapterName || '',
        dir: b.rel ? b.rel.split('/').slice(0, -1).join('/') : `${this.folder}/${b.slug || b.file}`,
        versesFile: b.versesFile || null,
        readingsFile: b.readingsFile || null, // pronunciation of the characters (Japanese)
      }))
      .sort((a, b) => a.num - b.num);
    this.byNum = new Map(this.books.map((b) => [b.num, b]));
    this.bySlug = new Map(this.books.map((b) => [b.slug, b]));

    this.names = new Map();
    this.exact = new Map(); // names told apart only by an accent, as in Portuguese: Jó (Job), Jo (John)
    const addName = (k, num) => {
      const own = exactKey(k);
      k = nameKey(k);
      if (!k) return;
      if (!this.names.has(k)) this.names.set(k, num);
      else if (this.names.get(k) !== num && !this.exact.has(own)) this.exact.set(own, num);
    };
    for (const b of this.books) {
      addName(b.title, b.num);
      // «1. Mose (Genesis)»: each of the two names on its own.
      for (const x of b.title.split(/[()（）]/)) if (x !== b.title) addName(x, b.num);
      addName(b.slug, b.num);
      if (b.chapterName) addName(b.chapterName, b.num); // «Псалом 23»
      addName(b.abbr, b.num);
    }
    for (const [k, num] of Object.entries(this.aliases)) addName(k, num);

    this.validCodes = new Set(Object.keys(idx.verses || {}));
    this.chapterMax = new Map();
    for (const code of this.validCodes) {
      const r = parseCode(code);
      const k = r.book * 1000 + r.chapter;
      if ((this.chapterMax.get(k) || 0) < r.verse) this.chapterMax.set(k, r.verse);
    }
    this.buildPlainRegex();
  }

  chapterPath(book, ch) {
    return `${this.prefix}${book.dir}/${book.slug}_${ch}.md`;
  }

  bookPath(book) {
    return `${this.prefix}${book.dir}/${book.slug}.md`;
  }

  getFile(path) {
    return fileAt(this.app, path);
  }

  async getBookInfo(book) {
    if (this.bookInfo.has(book.num)) return this.bookInfo.get(book.num);
    const info = {};
    const file = this.getFile(this.bookPath(book));
    if (file) {
      for (const line of stripFrontmatter(await readFile(this.app, file)).split('\n')) {
        const m = /^([^:#\-\[][^:]*):\s*\*\*(.+)\*\*\s*$/.exec(line);
        if (m && BOOK_INFO[m[1].trim()]) info[BOOK_INFO[m[1].trim()]] = m[2].replace(/\u00a0/g, ' ').trim();
      }
    }
    this.bookInfo.set(book.num, info);
    return info;
  }

  /** Outline of the book: among the documents linked from the book note, the longest list of passages (Sommario, Panoramica). */
  async getOutline(book) {
    if (this.outlines.has(book.num)) return this.outlines.get(book.num);
    let items = [];
    const file = this.getFile(this.bookPath(book));
    if (file) {
      for (const m of stripFrontmatter(await readFile(this.app, file)).matchAll(/^- \[\[([^\]|]+)\|[^\]]+\]\]/gm)) {
        const doc = this.resolveLink(m[1], file.path);
        const found = doc ? parseOutline(await this.readDoc(doc), book.num) : [];
        if (found.length > items.length) items = found; // the introduction has a few points with passages, the outline many more
      }
      if (items.length < 8) items = [];
    }
    this.outlines.set(book.num, items);
    return items;
  }

  /** Pronunciation of a chapter: [characters, reading, …] in the order of the text. */
  async chapterReadings(book, ch) {
    this.readings ??= new Map();
    const path = `${this.prefix}${book.readingsFile}`;
    if (!this.readings.has(path)) this.readings.clear(), this.readings.set(path, await this.plugin.readJson(path));
    return this.readings.get(path)?.[ch] || [];
  }

  async getChapter(bookNum, ch) {
    const key = `${bookNum}:${ch}`;
    const cached = this.chapterCache.get(key);
    if (cached) return cached;
    const book = this.byNum.get(bookNum);
    if (!book) throw new Error(t('Book {n} not found', { n: bookNum }));
    const file = this.getFile(this.chapterPath(book, ch));
    if (!file) throw new Error(t('Chapter file not found: {path}', { path: this.chapterPath(book, ch) }));
    const parsed = parseChapterMarkdown(await readFile(this.app, file));
    parsed.book = book;
    parsed.chapter = ch;
    parsed.file = file;
    if (this.chapterCache.size > 120) this.chapterCache.delete(this.chapterCache.keys().next().value);
    this.chapterCache.set(key, parsed);
    return parsed;
  }

  /**
   * The same chapter in the Bible of another language (side-by-side languages): same verse numbers, so
   * the alignment is exact. Read from disk (the folders of the other languages are not listed). parseChapterMarkdown or null.
   */
  async chapterInLang(code, bookNum, ch) {
    const s = this.plugin.settings;
    const root = normalizePath(langRoot(s, code));
    const pre = root && root !== '/' ? `${root}/` : '';
    const a = this.app.vault.adapter;
    const syms = [...new Set([code === baseLang(s) ? s.symbol : s.symbols && s.symbols[code], 'nwtsty', 'nwt'].filter(Boolean))];
    for (const sym of syms)
      for (const dir of [INDEX_MIRROR, 'Indici']) {
        const idx = await a.read(`${pre}${dir}/${sym}.json`).then(JSON.parse, () => null);
        const b = idx && idx.books && idx.books[bookNum];
        if (!b) continue;
        const slug = b.slug || b.file;
        const folder = b.rel ? b.rel.split('/').slice(0, -1).join('/') : `${idx.folder || sym}/${slug}`;
        const text = await a.read(`${pre}${folder}/${slug}_${ch}.md`).catch(() => null);
        if (text) return parseChapterMarkdown(text);
      }
    return null;
  }

  verseText(data, v) {
    const lines = data.verseLines.get(v);
    return lines ? lines.join(' ').replace(/\s+/g, ' ').trim() : '';
  }

  /** Index files of the publications (.json, without those starting with "_"). */
  async indexFiles() {
    if (!this.indexDir) return [];
    const files = await this.app.vault.adapter.list(this.indexDir).then((l) => l.files, () => []);
    return files.filter((f) => f.endsWith('.json') && !f.split('/').pop().startsWith('_') && !f.includes('.sync-conflict-')); // not the Syncthing conflict copies
  }

  /** Document file name → publication name, from the indexes of all the publications. */
  async docPublications() {
    if (this.docPubs) return this.docPubs;
    const map = new Map();
    const cats = new Map();
    const dates = new Map();
    const a = this.app.vault.adapter;
    try {
      for (const f of await this.indexFiles()) {
        const name = f.split('/').pop();
        if (!name.endsWith('.json') || name.startsWith('_')) continue;
        const idx = JSON.parse(await a.read(f));
        const title = idx.title || name.replace(/\.json$/, '');
        const sym = idx.symbol || name.replace(/\.json$/, '');
        // Category for "Citato in": the library one, with videos and yearbooks separate.
        const cat = sym === 'video' ? 'video' : /^yb\d*$/.test(sym) ? 'annuari' : idx.category || 'altre';
        for (const d of Object.values(idx.docs || {})) {
          if (!d.file) continue;
          cats.set(d.file, cat);
          // Periodicals: issue date from the file name (w20100301_…, wp201601_…, g19850622_…, mwb201601_…)
          const pd = CITE_PERIODICALS.has(cat) && /^[a-z]+(\d{4})(\d{2})(\d{2})?_/i.exec(d.file);
          if (pd) {
            const when = issueLabel(`${pd[1]}${pd[2]}${pd[3] || ''}`);
            dates.set(d.file, { key: `${pd[1]}${pd[2]}${pd[3] || '00'}`, label: sym === 'wp' ? t('{date} · public edition', { date: when }) : when });
          }
          let label = title;
          // The Watchtower: a single index for all the issues, the issue is in the file name.
          const w = idx.symbol === 'w' && /^w(\d{4})(\d{2})(\d{2})?_/.exec(d.file);
          if (w) label = `${t('The Watchtower')} · ${issueLabel(`${w[1]}${w[2]}${w[3] || ''}`)}`;
          map.set(d.file, label);
        }
      }
    } catch (e) {
      console.warn('[lampada] titoli delle pubblicazioni non disponibili', e);
    }
    this.docPubs = map;
    this.docCats = cats;
    this.docDates = dates;
    return map;
  }

  /** New format: a <libro>.versi.json file with the study sections of all the verses. */
  async getBookVerses(book) {
    if (!book.versesFile) return null;
    if (this.verseDataCache.has(book.num)) return this.verseDataCache.get(book.num);
    const raw = JSON.parse(await this.app.vault.adapter.read(`${this.prefix}${book.versesFile}`));
    const data = raw.verses || {};
    if (this.verseDataCache.size > 6) this.verseDataCache.delete(this.verseDataCache.keys().next().value);
    this.verseDataCache.set(book.num, data);
    return data;
  }

  /** Does the verse have "Approfondimenti"? Only with the book data already in memory (getBookVerses). */
  hasStudyCached(book, ch, v) {
    const data = this.verseDataCache.get(book.num);
    if (!data) return false;
    const e = data[`${ch}:${v}`];
    return !!e && (e.sections || []).some((s) => s.title === 'Approfondimenti');
  }

  /** Does the verse have the given section (e.g. "Riferimenti")? Only with the data already in memory. */
  verseHasSection(book, ch, v, title) {
    const data = this.verseDataCache.get(book.num);
    const e = data && data[`${ch}:${v}`];
    return !!e && (e.sections || []).some((x) => x.title === title && x.md && x.md.trim());
  }

  async getVerseDetails(book, ch, v) {
    const data = await this.getBookVerses(book);
    if (!data) return null;
    const e = data[`${ch}:${v}`];
    return {
      sections: e ? (e.sections || []).filter((s) => s.md && s.md.trim()).map((s) => ({ title: s.title, body: s.md.trim() })) : [],
      file: this.getFile(this.chapterPath(book, ch)),
    };
  }

  async readDoc(file) {
    const cached = this.docCache.get(file.path);
    if (cached && cached.mtime === file.stat.mtime) return cached.text;
    const text = await readFile(this.app, file);
    if (this.docCache.size > 40) this.docCache.delete(this.docCache.keys().next().value);
    this.docCache.set(file.path, { mtime: file.stat.mtime, text });
    return text;
  }

  resolveLink(linktext, sourcePath) {
    const path = linktext.split('#')[0].split('|')[0].trim();
    return linkDest(this.app, path, sourcePath || '');
  }

  async getBlock(linktext, id, sourcePath) {
    const file = this.resolveLink(linktext, sourcePath);
    if (!file) return null;
    const md = extractBlock(await this.readDoc(file), id);
    return md == null ? null : { file, md };
  }

  /** Converts a vault file into a Bible reference (book/chapter/verse) if it belongs to one. */
  refFromFile(file) {
    if (!file || file.extension !== 'md') return null;
    if (!file.path.startsWith(this.bibleFolder + '/')) return null;
    const fm = fileMeta(this.app, file)?.frontmatter;
    if (fm && fm.book_num && fm.book_code === this.symbol) {
      if (fm.type === 'verse') return { book: +fm.book_num, chapter: +fm.chapter, verse: +fm.verse };
      if (fm.type === 'chapter') return { book: +fm.book_num, chapter: +fm.chapter };
      if (fm.type === 'book') return { book: +fm.book_num };
    }
    const m = /^(.+?)_(\d+)(?:_(\d+))?$/.exec(file.basename);
    if (m && this.bySlug.has(m[1])) {
      const ref = { book: this.bySlug.get(m[1]).num, chapter: +m[2] };
      if (m[3]) ref.verse = +m[3];
      return ref;
    }
    if (this.bySlug.has(file.basename)) return { book: this.bySlug.get(file.basename).num };
    return null;
  }

  async refPreview(linktext, label, sourcePath) {
    const file = this.resolveLink(linktext, sourcePath);
    const ref = this.refFromFile(file) || this.refFromLinkpath(linktext);
    if (!ref || !ref.chapter) return null;
    return this.previewRef(ref, label);
  }

  async previewRef(ref, label) {
    const data = await this.getChapter(ref.book, ref.chapter);
    let verses = parseVerseList(label);
    if (!verses) verses = ref.verse ? [ref.verse] : [];
    if (ref.verse && !verses.includes(ref.verse)) verses = [ref.verse];
    const text = verses
      .map((v) => {
        const t = this.verseText(data, v);
        return verses.length > 1 && t ? `${v} ${t}` : t;
      })
      .filter(Boolean)
      .join(' ');
    return { ref: { ...ref, verseEnd: verses.length > 1 ? verses[verses.length - 1] : undefined }, text, data, verses };
  }

  findBook(key) {
    if (!key) return null;
    if (this.names.has(key)) return this.byNum.get(this.names.get(key));
    for (const b of this.books) {
      if (nameKey(b.title).startsWith(key) || nameKey(b.abbr).startsWith(key)) return b;
    }
    return null;
  }

  booksMatching(key) {
    if (!key) return this.books.slice();
    return this.books.filter(
      (b) => nameKey(b.title).startsWith(key) || nameKey(b.abbr).startsWith(key) || nameKey(b.title).includes(key)
    );
  }

  /** "gv 3:16", "1 Giovanni 1", "Sl 23:1-4", "Gda 5" */
  parseReference(q) {
    const s = norm(plainText(q)).replace(/\s+/g, ' ').trim();
    let m = /^(\d?)\.?\s*(\p{L}[\p{L}\p{M} .]*?)\s*(?:(\d+)(?:\s*[:,.]\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?)?\s*$/u.exec(s);
    const own = m && this.exact.get(exactKey(plainText(q).trim().replace(/(?<=\p{L}\.?)\s*\d[\d\s:,.–—-]*$/u, '')));
    let book = own ? this.byNum.get(own) : m && this.findBook(nameKey(m[1] + m[2]));
    if (!book) {
      // Names with something else inside ("Ang Awit ni Solomon (…)", a number in the middle): only if written whole.
      m = /^(.*?[^\d\s:,])\s*(?:(\d+)(?:\s*[:,.]\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?)?\s*$/.exec(s);
      if (!m) return null;
      m.splice(1, 0, '');
      const key = nameKey(m[2]);
      book = this.names.has(key) && this.byNum.get(this.names.get(key));
    }
    if (!book) {
      // A whole chapter with Hebrew letters: "תהלים כ״ג" (the name of a book comes first: "שמואל ב׳").
      const h = /^(.+\s)(\S+)$/.exec(plainText(q).trim());
      const n = h && hebrewNumber(h[2]);
      return n ? this.parseReference(h[1] + n) : null;
    }
    const ref = { book: book.num };
    if (m[3]) ref.chapter = +m[3];
    if (m[4]) ref.verse = +m[4];
    if (m[5]) ref.verseEnd = +m[5];
    if (book.chapters.length === 1 && ref.chapter && !ref.verse) {
      ref.verse = ref.chapter;
      ref.chapter = book.chapters[0];
    }
    if (ref.chapter && !book.chapters.includes(ref.chapter)) return { book: book.num, invalid: true };
    return ref;
  }

  /**
   * Reference of a publication with a short abbreviation the Bible's EPUB doesn't have ("Mt 15:7", "1Кр 10:13"): the only book that
   * starts with that letter, has the others in that order and has that verse. null if there is more than one.
   */
  guessReference(name, chapter, verse) {
    const [, n, letters] = /^(\d?)(.*)$/u.exec(nameKey(name));
    if (letters.length < 2 || letters.length > 3) return null;
    const hits = this.books.filter((b) => {
      const [, bn, title] = /^(\d?)(.*)$/u.exec(nameKey(b.title));
      if (bn !== n || title[0] !== letters[0] || !this.validCodes.has(verseCode(b.num, chapter, verse))) return false;
      let at = -1;
      return [...letters].every((c) => (at = title.indexOf(c, at + 1)) >= 0);
    });
    return hits.length === 1 ? { book: hits[0].num, chapter, verse } : null;
  }

  bookName(book, withChapter) {
    if (!this.plugin.settings.expandBookName) return book.abbr;
    // As in JW Library: "Salmo 23", but the book is "Salmi".
    return withChapter && book.num === 19 ? book.chapterName || this.words.psalm || book.title : book.title;
  }

  refLabel(ref, versesText) {
    const book = this.byNum.get(ref.book);
    if (!book) return '';
    if (!ref.chapter) return book.title;
    let s = `${this.bookName(book, true)} ${ref.chapter}`;
    if (versesText) s += `:${versesText}`;
    else if (ref.verse) s += `:${ref.verse}${ref.verseEnd && ref.verseEnd !== ref.verse ? '-' + ref.verseEnd : ''}`;
    return s;
  }

  /** JW Library link to the verse (opens in Lampada or in the app, also from the phone). */
  formatLink(ref, versesText) {
    return `[${this.refLabel(ref, versesText)}](${jwLibraryUrl(ref)})`;
  }

  refFromLinkpath(linkpath) {
    const base = linkpath.split('#')[0].split('/').pop().replace(/\.md$/, '');
    const m = /^(.+?)_(\d+)(?:_(\d+))?$/.exec(base);
    if (!m || !this.bySlug.has(m[1])) return null;
    const ref = { book: this.bySlug.get(m[1]).num, chapter: +m[2] };
    if (m[3]) ref.verse = +m[3];
    return ref;
  }

  versesOf(ref) {
    if (!ref.verse) return [];
    let end = ref.verse;
    if (ref.verseEnd) end = ref.verseEnd;
    else if (ref.endChapter) end = this.chapterMax.get(ref.book * 1000 + ref.chapter) || ref.verse;
    const out = [];
    for (let v = ref.verse; v <= end && out.length < 60; v++) out.push(v);
    return out;
  }

  buildPlainRegex() {
    // Scripts without spaces: the name can come right after another word.
    const NO_SPACES = /^[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;
    const variants = new Map();
    const add = (v, book) => {
      v = same(v).replace(/[-\s]+/g, ' ').trim();
      const key = nameKey(v);
      if (!v || variants.has(key)) return;
      // Short abbreviations (Gv, Mt, Es…) must be written with a capital, to avoid false positives.
      variants.set(key, { v, book, short: v.replace(/^\d\s?/, '').length <= 3 });
    };
    for (const b of this.books) {
      add(b.title, b.num);
      add(b.abbr, b.num);
      if (b.chapterName) add(b.chapterName, b.num);
    }
    for (const [k, n] of Object.entries(this.aliases || {})) add(k, n);
    this.plainVariants = variants;
    const pat = [...variants.values()]
      .map((x) => x.v)
      .sort((a, b) => b.length - a.length)
      .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^(\d)(\\\.)? ?/, '$1$2\\s?').replace(/ /g, '\\s+')).map((v) => (NO_SPACES.test(v) ? v : `(?<![\\p{L}\\p{N}])${v}`))
      .join('|');
    this.plainRe = new RegExp(
      `(${pat})\\.?\\s?(\\d{1,3})\\s?:\\s?(\\d{1,3})((?:\\s?[-–]\\s?\\d{1,3}(?![\\d:]))?(?:\\s?,\\s?\\d{1,3}(?![\\d:])(?:\\s?[-–]\\s?\\d{1,3}(?![\\d:]))?)*)(?![\\d])`,
      'gu'
    );
  }

  /**
   * Finds the Bible references in a line: JW Library links, wikilinks to the verse files
   * and (if enabled) references written in plain text like "Gv 3:16".
   */
  scanLine(line, withPlain = this.plugin.settings.detectPlainRefs) {
    const hits = [];
    const masked = line.split('');
    const mask = (start, len) => {
      for (let i = start; i < start + len; i++) masked[i] = ' ';
    };
    let m;
    JWLIB_LINK_RE.lastIndex = 0;
    while ((m = JWLIB_LINK_RE.exec(line))) {
      const codes = codesFromJwUrl(m[2]);
      if (codes) {
        const ref = refFromCodes(codes[0], codes[1]);
        if (this.byNum.has(ref.book)) hits.push({ kind: 'jw', start: m.index, end: m.index + m[0].length, ref, verses: this.versesOf(ref), url: m[2] });
      }
      mask(m.index, m[0].length);
    }
    const wikiRe = /!?\[\[([^\]|#]+)(#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
    while ((m = wikiRe.exec(line))) {
      const ref = this.refFromLinkpath(m[1]);
      if (ref && ref.chapter) hits.push({ kind: 'wiki', start: m.index, end: m.index + m[0].length, ref, verses: this.versesOf(ref) });
      mask(m.index, m[0].length);
    }
    const mdLinkRe = /\[[^\]]*\]\([^)]*\)|`[^`]*`|https?:\/\/\S+/g;
    while ((m = mdLinkRe.exec(line))) mask(m.index, m[0].length);

    if (withPlain && this.plainRe) {
      const orig = masked.join('');
      const n = same(orig);
      if (n.length === orig.length) {
        this.plainRe.lastIndex = 0;
        while ((m = this.plainRe.exec(n))) {
          const info = this.plainVariants.get(nameKey(m[1]));
          if (!info) continue;
          const own = this.exact.get(exactKey(orig.slice(m.index, m.index + m[1].length)));
          const book = own || info.book;
          if (info.short) {
            const letters = orig.slice(m.index, m.index + m[1].length).replace(/^\d\s*/, '');
            if (!letters || letters[0] !== letters[0].toUpperCase()) continue;
          }
          const chapter = +m[2];
          const versesText = (m[3] + m[4]).replace(/\s+/g, ' ').replace(/\s?([-–,])\s?/g, (s, p) => (p === ',' ? ', ' : '-')).trim();
          const verses = (parseVerseList(':' + m[3] + m[4]) || []).filter((v) => this.validCodes.has(verseCode(book, chapter, v)));
          if (!verses.length) continue;
          const ref = { book, chapter, verse: verses[0] };
          if (verses[verses.length - 1] > verses[0]) ref.verseEnd = verses[verses.length - 1];
          hits.push({ kind: 'plain', start: m.index, end: m.index + m[0].length, ref, verses, versesText, text: line.slice(m.index, m.index + m[0].length) });
        }
      }
    }
    return hits.sort((a, b) => a.start - b.start);
  }

  adjacentChapter(bookNum, ch, delta) {
    const book = this.byNum.get(bookNum);
    if (!book) return null;
    const i = book.chapters.indexOf(ch) + delta;
    if (i >= 0 && i < book.chapters.length) return { book: bookNum, chapter: book.chapters[i] };
    const other = this.byNum.get(bookNum + delta);
    if (!other || !other.chapters.length) return null;
    return { book: other.num, chapter: delta > 0 ? other.chapters[0] : other.chapters[other.chapters.length - 1] };
  }

  async getSearchIndex(onProgress) {
    if (this.searchIndex) return this.searchIndex;
    const entries = [];
    const total = this.books.reduce((n, b) => n + b.chapters.length, 0);
    let done = 0;
    for (const book of this.books) {
      for (const ch of book.chapters) {
        const file = this.getFile(this.chapterPath(book, ch));
        if (file) {
          const data = parseChapterMarkdown(await readFile(this.app, file));
          for (const [v, lines] of data.verseLines) {
            const text = lines.join(' ').replace(/\s+/g, ' ').trim();
            entries.push({ book: book.num, chapter: ch, verse: v, text, n: norm(text) });
          }
        }
        done++;
        if (onProgress && done % 40 === 0) onProgress(done, total);
      }
    }
    this.searchIndex = entries;
    return entries;
  }
}

export { BibleData };
