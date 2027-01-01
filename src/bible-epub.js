import { FuzzySuggestModal, Modal, normalizePath, requestUrl, setIcon } from 'obsidian';
import { jwDownload } from './jw-download.js';
import { compare, langNameHere, langName, LANGUAGES, pubLangs, t } from './i18n.js';
import { baseLang, langRoot, pubLang } from './constants.js';
import { writeBinary } from './file.js';
import { unzipEntries } from './jwl-formats.js';
import { hebrewNumber, nameKey, plainText, verseCode } from './text.js';

/* ------------------------------------------------------------------ */
/* Bible from the site's EPUB: download and conversion into the open format */
/* ------------------------------------------------------------------ */

// Symbol of the Bible with the EPUB (the study one does not have it).
const EPUB_SYMBOL = 'nwt';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));
// Like the exported file names: «1º» → «1o», apostrophes and «/» removed.
const slugify = (s) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'/]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const jwLink = (a, b) => `jwlibrary:///finder?bible=${a}${b && b !== a ? `-${b}` : ''}`;
/** Without the reading aids over Japanese and Chinese characters (<ruby>漢<rt>かん</rt></ruby>): they would end up in the text. */
const noRuby = (html) => html.replace(/<r[pt]\b[^>]*>[\s\S]*?<\/r[pt]>/g, '');
/** What noRuby takes away, in the order of the text: [characters, reading, characters, reading…]. */
function readingsOf(html) {
  const out = [];
  const text = (s) => decode(s.replace(/<[^>]*>/g, ''));
  for (const [, x] of html.matchAll(/<ruby\b[^>]*>([\s\S]*?)<\/ruby>/g)) {
    for (const [, base, rt] of x.replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/g, '').matchAll(/([\s\S]*?)<rt\b[^>]*>([\s\S]*?)<\/rt>/g)) if (text(base) && text(rt)) out.push(text(base), text(rt));
  }
  return out;
}
const q = (s) => JSON.stringify(String(s));

/**
 * EPUB inline text → Markdown. st: { book, ch, cur, pending, fns, posCode, file }.
 * Verse numbers → **[n](jwlibrary…)**, notes → [^n], links to verses → [text](jwlibrary…), the rest text.
 */
function inlineMd(html, st) {
  html = noRuby(html);
  html = html
    // The chapter can be a letter (Hebrew ג = 3), the verse have the digits of its script.
    .replace(/<span class="w_ch"><strong>[^<]*<\/strong>\s*<\/span>/g, () => `<vn n="${st.ch}"/> `)
    .replace(/<strong><sup>(\p{Nd}+)<\/sup><\/strong>/gu, (m, n) => `<vn n="${plainText(n)}"/>`)
    .replace(/<a epub:type="noteref" href="#footnote(\d+)">[^<]*<\/a>/g, '<fn n="$1"/>');
  let out = '';
  let link = null;
  const marker = (label) => {
    out += `**[${label}](${jwLink(verseCode(st.book, st.ch, st.pending))})**`;
    st.pending = 0;
  };
  for (const [tok] of html.matchAll(/<[^>]*>|[^<]+/g)) {
    if (tok[0] !== '<') {
      const t = decode(tok).replace(/\s*\n\s*/g, ' ').replace(/([[\]*_])/g, '\\$1');
      if (st.pending && t.trim()) marker(st.pending);
      if (link) link.text += t;
      else out += t;
      continue;
    }
    let m;
    if ((m = /^<span id="chapter(\d+)_verse(\d+)"/.exec(tok))) st.cur = st.pending = +m[2];
    else if ((m = /^<vn n="(\d+)"/.exec(tok))) st.pending ? marker(m[1]) : null;
    else if ((m = /^<fn n="(\d+)"/.exec(tok))) {
      out += `[^${m[1]}]`;
      st.fns.set(m[1], st.cur);
    } else if (/^<\/?em\b/.test(tok)) (link ? (link.text += '_') : (out += '_'));
    else if (/^<\/?strong\b/.test(tok)) out += '**';
    else if (/^<br\b/.test(tok)) out += ' ';
    else if ((m = /^<a [^>]*href="([^"]*)"/.exec(tok))) link = { href: m[1], text: '' };
    else if (tok === '</a>' && link) {
      // Link to a verse (file#posN): start from the file, end from the text ("vv. 15 e 16" → 15-16).
      // "Esd 4:8 a 6:18": end in another chapter.
      const code = st.posCode.get(link.href.includes('#') ? link.href : `${link.href}#`);
      const pairs = [...link.text.matchAll(/(\d+):(\d+)/g)];
      const nums = (link.text.split(':').pop().match(/\d+/g) || []).map(Number);
      if (code) {
        const last = pairs.length > 1 ? verseCode(+code.slice(0, 2), +pairs[pairs.length - 1][1], +pairs[pairs.length - 1][2]) : '';
        const end = last > code ? last : nums.length > 1 && nums[nums.length - 1] > +code.slice(5) ? code.slice(0, 5) + String(nums[nums.length - 1]).padStart(3, '0') : '';
        // Spaces outside the link: " [e 24](…)", as in the exported Bible.
        const [, pre, txt, post] = /^(\s*)([\s\S]*?)(\s*)$/.exec(link.text);
        out += `${pre}[${txt}](${jwLink(code, end)})${post}`;
      } else out += link.text;
      link = null;
    }
  }
  return out;
}

/**
 * EPUB of the Bible (ArrayBuffer) → Map path → text, with the paths under the publications folder
 * (same format as the exported Bible: .md chapters, <libro>.versi.json with the footnotes, index/<simbolo>.json).
 * Reads only the zip entries that are needed (book indexes and chapters).
 */
async function convertBibleEpub(buffer, { symbol = EPUB_SYMBOL, title = '', lang = '' } = {}) {
  const base = (n) => n.split('/').pop();
  const td = new TextDecoder();
  const nav = {};
  for (const [n, d] of Object.entries(await unzipEntries(buffer, (n) => /^bible(book|chapter)nav\d*\.xhtml$/.test(base(n))))) nav[base(n)] = td.decode(d);
  const books = nav['biblebooknav.xhtml'];
  if (!books) throw new Error(t('The EPUB doesn’t contain the Bible.'));
  // Abbreviations: from the list of books (link to the list of chapters, or to the chapter for single-chapter books).
  const abbrOf = new Map([...books.matchAll(/<a href="([^"#]+)">([^<]+)<\/a>/g)].map((m) => [m[1], decode(m[2]).trim()]));
  const chapterFiles = new Set([...abbrOf.keys()].filter((h) => !h.startsWith('biblechapternav')));
  for (const [n, html] of Object.entries(nav)) if (n.startsWith('biblechapternav')) for (const m of html.matchAll(/<a href="([^"#]+\.xhtml)">\d+<\/a>/g)) chapterFiles.add(m[1]);
  const raw = await unzipEntries(buffer, (n) => chapterFiles.has(base(n)));

  // 1. Chapters: book and chapter from the link "bibleversenavB_C", positions (posN) → following verse.
  const chapters = [];
  const posCode = new Map();
  for (const [n, d] of Object.entries(raw)) {
    const file = base(n);
    const html = td.decode(d);
    delete raw[n];
    const navM = /<p class="w_navigation w_biblebookname">([\s\S]*?)<\/p>/.exec(html);
    const bc = navM && /bibleversenav(\d+)_(\d+)\.xhtml/.exec(navM[1]);
    if (!bc) continue;
    const book = +bc[1];
    const ch = +bc[2];
    const bookTitle = decode((/<a href="biblebooknav\.xhtml">([^<]*)<\/a>/.exec(navM[1]) || [])[1] || String(book)).trim();
    const chapterTitle = decode((/<title>([^<]*)<\/title>/.exec(html) || [])[1] || '').replace(/\s*\d+\s*$/, '').trim()
      .replace(/\s+(\S+)$/, (all, w) => (hebrewNumber(plainText(w)) === ch ? '' : all));
    let waiting = [`${file}#`];
    let last = '';
    for (const m of html.matchAll(/<span id="(pos\d+)"><\/span>|<span id="chapter\d+_verse(\d+)"><\/span>/g)) {
      if (m[1]) waiting.push(`${file}#${m[1]}`);
      else {
        last = verseCode(book, ch, +m[2]);
        for (const k of waiting) posCode.set(k, last);
        waiting = [];
      }
    }
    for (const k of waiting) if (last) posCode.set(k, last);
    chapters.push({ file, book, ch, bookTitle, chapterTitle, html: html.slice(navM.index + navM[0].length) });
  }
  if (!chapters.length) throw new Error(t('The EPUB doesn’t contain the Bible.'));
  chapters.sort((a, b) => a.book - b.book || a.ch - b.ch);

  // 2. Books
  const byBook = new Map();
  for (const c of chapters) {
    if (!byBook.has(c.book)) {
      const slug = slugify(c.bookTitle) || String(c.book);
      const dir = `${symbol}/Libri/${c.bookTitle.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').trim()}`;
      byBook.set(c.book, { num: c.book, title: c.bookTitle, slug, dir, chapters: [], verses: {}, abbr: abbrOf.get(`biblechapternav${c.book}.xhtml`) || abbrOf.get(c.file) || '' });
    }
    const b = byBook.get(c.book);
    b.chapters.push(c.ch);
    if (c.chapterTitle && nameKey(c.chapterTitle) !== nameKey(b.title)) b.chapterName = c.chapterTitle;
  }

  // 3. Chapters in Markdown, footnotes per verse
  const out = new Map();
  const index = { symbol, title: title || symbol, folder: symbol, category: 'bibbie', lang, verses: {}, books: {} };
  for (const c of chapters) {
    const b = byBook.get(c.book);
    const st = { book: c.book, ch: c.ch, cur: 0, pending: 0, fns: new Map(), posCode };
    // Footnotes: <div epub:type="footnote" id="footnoteN"><p><a …>^ Gen. 1:2</a> testo</p></div>
    const notes = [];
    let body = c.html.replace(/<div epub:type="footnote" id="footnote(\d+)">\s*<p[^>]*>\s*<a [^>]*>[\s\S]*?<\/a>\s*([\s\S]*?)<\/p>\s*<\/div>/g, (m, n, t) => {
      notes.push([n, t]);
      return '';
    });
    body = body.replace(/<div class="groupFootnote">[\s\S]*$/, '');
    const readings = readingsOf(body);
    if (readings.length) (b.readings ??= {})[c.ch] = readings;
    const paras = [];
    for (const m of body.matchAll(/<(h[1-6]|p)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
      let t = inlineMd(m[3], st).replace(/^[ \t]+|[ \t]+$/g, '');
      if (m[1][0] === 'h') t = `${'#'.repeat(+m[1][1])} ${t.replace(/\*\*/g, '').trim()}`;
      if (!t.replace(/\*\*/g, '').trim()) continue;
      paras.push(t);
      // Superscription of the Psalms (before verse 1): verse 0, as in the exported Bible.
      if (!st.cur && /class="[^"]*\bsw\b/.test(m[2])) index.verses[verseCode(c.book, c.ch, 0)] = { chapter: `${b.dir}/${b.slug}_${c.ch}.md` };
    }
    const fnLines = [];
    for (const [n, t] of notes) {
      const md = inlineMd(t, { ...st, fns: new Map(), pending: 0 }).trim();
      fnLines.push(`[^${n}]: ${md}`);
      const v = st.fns.get(n);
      if (v == null) continue;
      const e = (b.verses[`${c.ch}:${v}`] ??= { code: verseCode(c.book, c.ch, v), sections: [{ title: 'Note in calce', md: '' }] });
      e.sections[0].md += `${e.sections[0].md ? '\n' : ''}- ${md}`;
    }
    const rel = `${b.dir}/${b.slug}_${c.ch}.md`;
    for (const m of body.matchAll(/<span id="chapter\d+_verse(\d+)"><\/span>/g)) index.verses[verseCode(c.book, c.ch, +m[1])] = { chapter: rel };
    const i = b.chapters.indexOf(c.ch);
    const navLine = [i > 0 && `[[${b.slug}_${b.chapters[i - 1]}|← ${b.title} ${b.chapters[i - 1]}]]`, `[[${b.slug}|${b.title}]]`, i < b.chapters.length - 1 && `[[${b.slug}_${b.chapters[i + 1]}|${b.title} ${b.chapters[i + 1]} →]]`].filter(Boolean).join(' · ');
    const fm = ['---', `title: ${q(`${b.title} ${c.ch}`)}`, 'aliases:', `  - ${q(`${b.title} ${c.ch}`)}`, 'type: "chapter"', `book_code: ${q(symbol)}`, `book: ${q(b.title)}`, `book_num: ${c.book}`, `chapter: ${c.ch}`, '---'];
    out.set(rel, `${fm.join('\n')}\n\n${navLine}\n\n${paras.join('\n\n')}\n${fnLines.length ? `\n${fnLines.join('\n')}\n` : ''}`);
  }
  for (const b of byBook.values()) {
    const rel = `${b.dir}/${b.slug}.md`;
    const fm = ['---', `title: ${q(b.title)}`, 'aliases:', `  - ${q(b.title)}`, 'type: "book"', `book_code: ${q(symbol)}`, `book_num: ${b.num}`, '---'];
    out.set(rel, `${fm.join('\n')}\n\n# ${b.title}\n\n## Capitoli\n\n${b.chapters.map((ch) => `[[${b.slug}_${ch}|${ch}]]`).join(' ')}\n`);
    const versesFile = `${b.dir}/${b.slug}.versi.json`;
    out.set(versesFile, JSON.stringify({ version: 1, symbol, book: b.num, slug: b.slug, verses: b.verses }));
    const readingsFile = b.readings && `${b.dir}/${b.slug}.readings.json`;
    if (readingsFile) out.set(readingsFile, JSON.stringify(b.readings));
    index.books[b.num] = { file: b.slug, rel, title: b.title, slug: b.slug, abbr: b.abbr, chapters: b.chapters, versesFile, ...(b.chapterName ? { chapterName: b.chapterName } : {}), ...(readingsFile ? { readingsFile } : {}) };
  }
  // The index last: if the writing is interrupted, Lampada does not find a half Bible.
  out.set(`index/${symbol}.json`, JSON.stringify(index));
  return out;
}

const infoCache = new Map();
/**
 * Address, size and title of a publication's EPUB: the API of the site's "Download" buttons, no HTML page.
 * null if not there (404: an issue that does not exist or is not out yet).
 */
function epubInfo(lang, pub, issue = '') {
  const key = `${lang}|${pub}|${issue}`;
  if (!infoCache.has(key)) {
    const e = encodeURIComponent;
    const url = `https://b.jw-cdn.org/apis/pub-media/GETPUBMEDIALINKS?output=json&langwritten=${e(lang)}&alllangs=0&fileformat=EPUB&pub=${e(pub)}${issue ? `&issue=${e(issue)}` : ''}`;
    const p = requestUrl({ url, throw: false }).then((r) => {
      if (r.status === 404) return null;
      if (r.status >= 400) throw Object.assign(new Error(t('the site replied with error {code}.', { code: r.status })), { status: r.status });
      const f = r.json?.files?.[lang]?.EPUB?.[0];
      if (!f?.file?.url) return null;
      return { url: f.file.url, size: f.filesize || 0, title: decode((r.json.pubName || '').replace(/<[^>]*>/g, '')).replace(/\u00a0/g, ' '), pub: r.json.pub || pub, issue: r.json.issue || issue };
    });
    // Errors and "not there" do not stay in memory: it can be retried.
    p.then((v) => v || infoCache.delete(key), () => infoCache.delete(key));
    infoCache.set(key, p);
  }
  return infoCache.get(key);
}

/** Bible EPUB in a language. */
const bibleEpubInfo = (lang) =>
  epubInfo(lang, EPUB_SYMBOL).then((i) => {
    if (!i) throw new Error(t('There’s no Bible to download in this language.'));
    return i;
  });

const mb = (n) => `${Math.max(1, Math.round(n / 1e6))} MB`;

/** Downloads the EPUB (with the "Download from jw.org" confirmation), converts it and writes the Bible into the folder of its language; then switches to that language. */
async function downloadBible(plugin, lang, progress = () => {}) {
  // Each language has its own library (constants.js, langRoot): the Bible goes into the folder of its language.
  const root = normalizePath(langRoot(plugin.settings, lang));
  const prefix = root && root !== '/' ? `${root}/` : '';
  // There is already a Bible in that language: just switch to that language.
  const a = plugin.app.vault.adapter;
  for (const sym of ['nwtsty', EPUB_SYMBOL]) if (await a.exists(`${prefix}index/${sym}.json`)) return plugin.setPubLang(lang);
  progress(t('Looking for the Bible…'));
  const info = await bibleEpubInfo(lang);
  progress('');
  await jwDownload(plugin.app, [info], async (i, buf, say) => {
    const p = (t) => (say(t), progress(t));
    p(t('Converting…'));
    const files = await convertBibleEpub(buf || (await requestUrl({ url: i.url })).arrayBuffer, { title: i.title, lang });
    const enc = new TextEncoder();
    let n = 0;
    for (const [path, text] of files) {
      await writeBinary(plugin.app, prefix + path, enc.encode(text).buffer);
      if (++n % 40 === 0) p(t('Saving… {n}%', { n: Math.round((n * 100) / files.size) }));
    }
    const s = plugin.settings;
    if (lang === baseLang(s)) s.symbol = EPUB_SYMBOL;
    else s.symbols = { ...(s.symbols || {}), [lang]: EPUB_SYMBOL };
    p(t('Opening…'));
    // Then switch to that language (if it was another one, the views reopen in the new one).
    if (pubLang(s) !== lang) await plugin.setPubLang(lang);
    else {
      await plugin.saveAll(false);
      await plugin.refresh();
    }
  });
}

/**
 * "download the Bible" panel: language, button with the size, progress, error with "Try again".
 * opts: { title, desc, button, onDone }.
 */
function renderBibleDownload(plugin, el, opts = {}) {
  const box = el.createDiv('lmp-bible-dl');
  box.createEl('h3', { text: opts.title || t('To start, download the Bible') });
  if (opts.desc) box.createEl('p', { cls: 'lmp-bible-dl-desc', text: opts.desc });
  const row = box.createDiv('lmp-bible-dl-row');
  const sel = row.createEl('select', { cls: 'dropdown lmp-bible-dl-lang', attr: { 'aria-label': t('Language') } });
  const fill = (value) => {
    sel.empty();
    for (const [k, n] of pubLangs({ ...plugin.settings, bibleLang: value })) sel.createEl('option', { value: k, text: n });
    sel.createEl('option', { value: '', text: t('Other languages and favorites…') });
    sel.value = value;
  };
  let chosen = plugin.settings.bibleLang || 'I';
  fill(chosen);
  const btn = row.createEl('button', { cls: 'mod-cta' });
  const status = box.createDiv({ cls: 'lmp-bible-dl-status', attr: { 'aria-live': 'polite' } });
  let size = 0;
  const label = (text = opts.button || t('Download from jw.org')) => btn.setText(size ? `${text} (${mb(size)})` : text);
  const look = () => {
    const lang = sel.value;
    size = 0;
    label();
    bibleEpubInfo(lang).then((i) => sel.value === lang && !btn.disabled && ((size = i.size), label()), () => null);
  };
  sel.addEventListener('change', () => {
    if (sel.value) return (chosen = sel.value), look();
    sel.value = chosen; // stays if the window is closed without choosing
    new LanguageModal(plugin, (code) => (fill((chosen = code)), look())).open();
  });
  look();
  btn.addEventListener('click', async () => {
    btn.disabled = sel.disabled = true;
    status.removeClass('mod-error');
    try {
      await downloadBible(plugin, sel.value, (t) => status.setText(t));
      status.setText(t('Done.'));
      if (opts.onDone) opts.onDone();
    } catch (e) {
      if (e && e.cancelled) {
        status.setText('');
        btn.disabled = sel.disabled = false;
        return label();
      }
      console.warn('[lampada] download della Bibbia', e);
      status.addClass('mod-error');
      const code = (e && e.status) || (/status (\d+)/.exec((e && e.message) || '') || [])[1];
      status.setText(t('Failed: {why}', { why: code ? t('the site replied with error {code}.', { code }) : (e && e.message) || e }));
      btn.disabled = sel.disabled = false;
      label(t('Try again'));
    }
  });
  return box;
}

/** All the languages with a Bible to download: searched by name, in that language or in the interface one. The star puts a language first, here and in the menus. */
class LanguageModal extends FuzzySuggestModal {
  constructor(plugin, onChoose) {
    super(plugin.app);
    this.plugin = plugin;
    this.onChoose = onChoose;
    this.setPlaceholder(t('Search among {n} languages…', { n: LANGUAGES.length }));
  }
  getItems() {
    return LANGUAGES.map(([code, , , english]) => ({ code, name: langName(code), here: langNameHere(code), english })).sort((a, b) => this.isFav(b.code) - this.isFav(a.code) || compare(a.here, b.here));
  }
  getItemText({ name, here, english }) {
    return [...new Set([here, name, english])].join(' · ');
  }
  isFav(code) {
    return (this.plugin.settings.favLangs || []).includes(code);
  }
  renderSuggestion(match, el) {
    super.renderSuggestion(match, el);
    const { code, here } = match.item;
    el.addClass('lmp-lang-row');
    const star = el.createEl('button', { cls: 'clickable-icon lmp-lang-star', attr: { type: 'button' } });
    setIcon(star, 'star');
    const show = () => {
      star.toggleClass('is-on', this.isFav(code));
      star.setAttribute('aria-pressed', String(this.isFav(code)));
      star.setAttribute('aria-label', this.isFav(code) ? t('Remove {language} from favorites', { language: here }) : t('Add {language} to favorites', { language: here }));
    };
    show();
    // only the star: the row under it would choose the language
    star.addEventListener('click', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      const s = this.plugin.settings;
      const favs = s.favLangs || [];
      s.favLangs = this.isFav(code) ? favs.filter((c) => c !== code) : [...favs, code];
      show();
      this.plugin.saveAll(false);
    });
  }
  onChooseItem(l) {
    this.onChoose(l.code);
  }
}

/** "Download the Bible" command: only if there isn't one already (it never replaces a more complete Bible). */
class BibleDownloadModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
  }

  async onOpen() {
    if (await this.plugin.bible.ensureLoaded().then(() => true, () => false)) {
      this.titleEl.setText(t('Download the Bible'));
      this.contentEl.createEl('p', { text: t('The Bible is already here (“{title}”).', { title: this.plugin.bible.title }) });
      return;
    }
    renderBibleDownload(this.plugin, this.contentEl, {
      title: t('Download the Bible'),
      button: t('Download from jw.org'),
      onDone: () => {
        this.close();
        this.plugin.openReader({ book: 1, chapter: 1 });
      },
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { BibleDownloadModal, LanguageModal, convertBibleEpub, decode, downloadBible, epubInfo, jwLink, mb, noRuby, q, readingsOf, renderBibleDownload, slugify };
