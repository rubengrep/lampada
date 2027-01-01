import { Modal, SuggestModal, EditorSuggest, Notice, debounce } from 'obsidian';
import { fillVerses } from './quotes.js';
import { SCRABB_TYPES } from './scrabb-data.js';
import { contentLang, t, tLabel } from './i18n.js';
import { findInPage } from './find-bar.js';
import { searchMine } from './my-search.js';
import { findVerses } from './search.js';
import { categoryOf, nameKey, norm } from './text.js';

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */

// Address of the site's search page, where it has been checked; elsewhere the English one.
const SEARCH_PAGE = { it: 'cerca', fr: 'rechercher', de: 'suche', pt: 'busca' };
const onlineSearchUrl = (code, q) => `https://www.jw.org/${SEARCH_PAGE[code] ? `${code}/${SEARCH_PAGE[code]}` : 'en/search'}/?q=${encodeURIComponent(q)}`;

class GotoModal extends SuggestModal {
  constructor(plugin, onChoose) {
    super(plugin.app);
    this.plugin = plugin;
    this.bible = plugin.bible;
    this.onChoose = onChoose;
    this.setPlaceholder(t('E.g. John 3:16, Psalm 23, 1 John 4:8, Jude 5'));
    this.setInstructions([
      { command: '↑↓', purpose: t('choose') },
      { command: '↵', purpose: t('open') },
      { command: 'esc', purpose: t('close') },
    ]);
  }

  async onOpen() {
    super.onOpen();
    await this.bible.ensureLoaded().catch((e) => new Notice(e.message));
    this.inputEl.dispatchEvent(new Event('input'));
  }

  getSuggestions(query) {
    if (!this.bible.books.length) return [];
    const out = [];
    const ref = this.bible.parseReference(query);
    if (ref && !ref.invalid && ref.chapter) out.push({ ref, label: this.bible.refLabel(ref), primary: true });
    const s = norm(query).trim();
    const m = /^(\d?)[ .]*(\p{L}[\p{L}\p{M} .]*)/u.exec(s);
    const key = m ? nameKey(m[1] + m[2]) : '';
    const books = s && !m ? [] : this.bible.booksMatching(key);
    for (const b of books) {
      if (out.some((o) => o.ref.book === b.num && !o.ref.chapter)) continue;
      if (ref && ref.book === b.num && ref.chapter) continue;
      out.push({ ref: { book: b.num }, label: b.title, abbr: b.abbr });
    }
    return out.slice(0, 40);
  }

  renderSuggestion(item, el) {
    el.addClass('lmp-suggest');
    const dot = el.createSpan({ cls: `lmp-suggest-dot cat-${categoryOf(item.ref.book)}` });
    dot.setText(this.bible.byNum.get(item.ref.book)?.abbr || '');
    el.createSpan({ cls: 'lmp-suggest-label', text: item.label });
    if (item.primary) el.createSpan({ cls: 'lmp-suggest-hint', text: t('Open') });
  }

  onChooseSuggestion(item) {
    this.onChoose(item.ref);
  }
}

class SearchModal extends Modal {
  constructor(plugin, onPick) {
    super(plugin.app);
    this.plugin = plugin;
    this.bible = plugin.bible;
    this.onPick = onPick;
  }

  async onOpen() {
    this.page = this.plugin.pageView(); // the chapter or document under the window
    this.modalEl.addClass('lmp-search-modal');
    this.titleEl.setText(t('Search or ask'));
    const input = this.contentEl.createEl('input', { type: 'search', cls: 'lmp-search-input', attr: { placeholder: t('A verse (john 3:16), a title, a topic… or a question') } });
    this.inputEl = input;
    this.tabsEl = this.contentEl.createDiv({ cls: 'lmp-search-tabs', attr: { role: 'group', 'aria-label': t('Where to search') } });
    this.more = this.plugin.providers.map((p) => p.searchTab?.()).find(Boolean); // results of an extension
    for (const [kind, name] of [['', t('All')], ['bible', t('Bible')], ['pubs', t('Publications')], ...(this.more ? [['more', this.more.name]] : []), ['study', t('My study')]]) {
      const b = this.tabsEl.createEl('button', { text: name, attr: { 'data-tab': kind } });
      b.addEventListener('click', () => this.showKind(kind));
    }
    this.statusEl = this.contentEl.createDiv({ cls: 'lmp-search-status', attr: { role: 'status' } });
    this.resultsEl = this.contentEl.createDiv('lmp-search-results');
    this.showKind('');
    input.focus();
    if (this.plugin.lastSearch) {
      input.value = this.plugin.lastSearch;
      input.select();
    }
    const run = debounce(() => this.search(input.value), 250, true);
    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = [...this.resultsEl.querySelectorAll('.lmp-search-item')].filter((x) => x.offsetParent).sort((a, b) => (a.dataset.kind === 'page') - (b.dataset.kind === 'page'))[0];
        if (first) first.click();
      }
    });

    try {
      await this.bible.ensureLoaded();
      if (!this.bible.searchIndex) this.statusEl.setText(t('Preparing the search index…'));
      this.index = await this.bible.getSearchIndex((done, total) => this.statusEl.setText(t('Preparing the index… {p}%', { p: Math.round((done / total) * 100) })));
      this.statusEl.setText('');
      this.cited = (await this.plugin.librarySearch?.cited().catch(() => null)) || null;
      this.search(input.value);
    } catch (e) {
      this.statusEl.setText(e.message);
    }
  }

  /** All the results, or only those of one kind (each group and item has data-kind). */
  showKind(kind) {
    this.resultsEl.dataset.show = kind;
    for (const b of this.tabsEl.children) {
      b.toggleClass('is-active', b.dataset.tab === kind);
      b.setAttribute('aria-pressed', String(b.dataset.tab === kind));
    }
  }

  group(el, kind, text) {
    return el.createDiv({ cls: 'lmp-search-group', text, attr: { 'data-kind': kind } });
  }

  item(el, kind, cls = '') {
    return el.createDiv({ cls: `lmp-search-item ${cls}`.trim(), attr: { 'data-kind': kind } });
  }

  /** Small button in a group's title: changes the order and searches again. */
  sortButton(head, key, labels) {
    const ui = this.plugin.ui;
    const on = !!ui[key];
    const b = head.createEl('button', { cls: 'lmp-search-sort', text: labels[+on], attr: { 'aria-label': t('Order: {order}. Tap to change', { order: labels[+on] }) } });
    b.addEventListener('click', () => {
      ui[key] = !on;
      this.plugin.saveSettings();
      this.search(this.inputEl.value);
    });
  }

  /** "Results for “…”": a word was corrected. */
  fixedLine(el, kind, fixed) {
    if (fixed && fixed.length) el.createDiv({ cls: 'lmp-search-more', text: t('Results for: {words}', { words: fixed.map(([a, b]) => `${b} (${a})`).join(', ') }), attr: { 'data-kind': kind } });
  }

  /** The last searches, when the field is empty. */
  recent() {
    const list = this.plugin.ui.searches || [];
    if (!list.length) return;
    this.group(this.resultsEl, 'recent', t('Recent searches'));
    for (const q of list) {
      const item = this.item(this.resultsEl, 'recent', 'is-other');
      item.createDiv({ cls: 'lmp-search-ref', text: q });
      item.addEventListener('click', () => {
        this.inputEl.value = q;
        this.search(q);
      });
    }
  }

  /** A result was opened: the search is worth remembering. */
  remember() {
    const q = String(this.plugin.lastSearch || '').trim();
    if (q.length < 2) return;
    const ui = this.plugin.ui;
    ui.searches = [q, ...(ui.searches || []).filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 10);
    this.plugin.saveSettings();
  }

  search(query) {
    this.plugin.lastSearch = query;
    this.parToken = (this.parToken || 0) + 1;
    this.resultsEl.empty();
    if (!this.index) return;
    const q = norm(query).trim();
    if (q.length < 2) {
      this.statusEl.setText('');
      if (!q) this.recent();
      return;
    }

    const ref = this.bible.parseReference(query);
    if (ref && !ref.invalid && ref.chapter) {
      const item = this.item(this.resultsEl, 'bible', 'lmp-search-goto');
      item.createDiv({ cls: 'lmp-search-ref', text: t('Go to {ref}', { ref: this.bible.refLabel(ref) }) });
      item.addEventListener('click', () => this.pick(ref));
    }

    if (this.page) {
      const item = this.item(this.resultsEl, 'page', 'is-other');
      item.createDiv({ cls: 'lmp-search-ref', text: t('Find “{text}” in this page', { text: query.trim() }) });
      item.addEventListener('click', () => {
        this.done();
        findInPage(this.page, query.trim());
      });
    }

    // A question ("why…?", long sentence): first of all the proposal to ask the library.
    const question = /\?\s*$/.test(query) || /^(perch[eé]|come|cosa|che cosa|chi|quando|dove|quale|quali|quanto|in che modo|cosa dice|cosa insegna|why|how|what|who|when|where|which)\b/i.test(query.trim()) || q.split(/\s+/).length >= 5;
    if (question) this.askItem(query);
    this.searchOthers(q);
    this.searchNotes(query);
    this.searchParagraphs(query);
    this.searchMore(query);
    this.onlineItem(query);
    if (!question) this.askItem(query);
    this.searchVerses(q);
  }

  searchVerses(q) {
    const SHOW = 300;
    let { hits, words, fixed } = findVerses(this.index, q, contentLang(this.plugin.settings));
    const code = (e) => e.book * 1000000 + e.chapter * 1000 + e.verse;
    const top = this.cited && this.plugin.ui.searchTopVerses;
    if (top) hits = [...hits].sort((a, b) => (this.cited[code(b)] || 0) - (this.cited[code(a)] || 0));
    const shown = hits.slice(0, SHOW);
    this.statusEl.setText(hits.length ? t('{n} verses', { n: hits.length }) + (hits.length > SHOW ? ` ${t('({n} shown)', { n: SHOW })}` : '') : t('No verses'));
    if (!hits.length) return;
    const head = this.group(this.resultsEl, 'bible', t('Verses'));
    if (this.cited && hits.length > 1) this.sortButton(head, 'searchTopVerses', [t('Bible order'), t('Most cited')]);
    this.fixedLine(this.resultsEl, 'bible', fixed);
    for (const e of shown) {
      const item = this.item(this.resultsEl, 'bible');
      item.createDiv({ cls: 'lmp-search-ref', text: this.bible.refLabel(e) });
      this.renderHighlighted(item.createDiv('lmp-search-text'), e, words);
      item.addEventListener('click', () => this.pick({ book: e.book, chapter: e.chapter, verse: e.verse }));
    }
  }

  /** What you wrote: text and tags of the notes, answers in the publications. */
  searchNotes(query) {
    const box = this.resultsEl.createDiv();
    const token = this.parToken;
    const MAX = 8;
    searchMine(this.plugin, query)
      .then((found) => {
        if (token !== this.parToken || !found.length) return;
        this.group(box, 'study', t('In my notes'));
        const draw = (list) => {
          for (const x of list) {
            const item = this.item(box, 'study', 'is-other');
            item.createDiv({ cls: 'lmp-search-ref', text: x.sub ? `${x.title} · ${x.sub}` : x.title });
            const text = x.text.length > 260 ? `${x.text.slice(0, 260)}…` : x.text;
            this.renderHighlighted(item.createDiv('lmp-search-text'), { text, n: norm(text) }, x.words);
            item.addEventListener('click', () => {
              this.done();
              x.open();
            });
          }
        };
        draw(found.slice(0, MAX));
        if (found.length > MAX) this.moreButton(box, 'study', t('Show all ({n})', { n: found.length }), () => draw(found.slice(MAX, 200)));
      })
      .catch((e) => console.warn('[lampada] ricerca nelle note non riuscita', e));
  }

  /** Results of an extension (`searchTab` hook). */
  searchMore(query) {
    if (!this.more) return;
    const box = this.resultsEl.createDiv();
    const token = this.parToken;
    const MAX = 5;
    this.more
      .find(query)
      .then((found) => {
        if (token !== this.parToken || !found.length) return;
        this.group(box, 'more', this.more.title);
        const draw = (list) => {
          for (const x of list) {
            const item = this.item(box, 'more', 'is-other');
            item.createDiv({ cls: 'lmp-search-ref', text: x.title });
            if (x.text) item.createDiv({ cls: 'lmp-search-text', text: x.text });
            item.addEventListener('click', () => {
              this.done();
              x.open();
            });
          }
        };
        draw(found.slice(0, MAX));
        if (found.length > MAX) this.moreButton(box, 'more', t('Show all ({n})', { n: found.length }), () => draw(found.slice(MAX)));
      })
      .catch((e) => console.warn('[lampada] results of the extension', e));
  }

  /** The search of jw.org: only with a tap, the words are sent there. With an extension the results open here, otherwise in the browser. */
  onlineItem(query) {
    const q = query.trim();
    const here = this.plugin.has('onlineSearch');
    const item = this.item(this.resultsEl, 'online', 'is-other');
    item.createDiv({ cls: 'lmp-search-ref', text: t('Search “{text}” on jw.org', { text: q }) });
    const box = this.resultsEl.createDiv();
    item.addEventListener('click', async () => {
      if (!here) {
        this.done();
        window.open(onlineSearchUrl(contentLang(this.plugin.settings), q));
        return;
      }
      const token = this.parToken;
      box.empty();
      const wait = box.createDiv({ cls: 'lmp-search-more', text: t('Searching…'), attr: { 'data-kind': 'online', role: 'status' } });
      try {
        const found = (await this.plugin.ask('onlineSearch', q)) || [];
        if (token !== this.parToken) return;
        wait.remove();
        item.remove();
        if (!found.length) box.createDiv({ cls: 'lmp-search-more', text: t('No results'), attr: { 'data-kind': 'online' } });
        for (const g of found) {
          this.group(box, 'online', g.title ? `jw.org · ${g.title}` : 'jw.org');
          for (const x of g.items) {
            const el = this.item(box, 'online', 'is-other');
            el.createDiv({ cls: 'lmp-search-ref', text: x.title });
            if (x.text) el.createDiv({ cls: 'lmp-search-text', text: x.text });
            el.addEventListener('click', () => {
              this.done();
              x.open();
            });
          }
        }
      } catch (e) {
        if (token === this.parToken) wait.setText(t('Error: {msg}', { msg: e.message || e }));
      }
    });
  }

  moreButton(el, kind, text, run) {
    const b = el.createEl('button', { cls: 'lmp-search-all', text, attr: { 'data-kind': kind } });
    b.addEventListener('click', () => {
      b.remove();
      run();
    });
  }

  done() {
    this.remember();
    this.close();
  }

  /** "Ask the library": the AI searches the publications and answers with the sources. */
  askItem(query) {
    const item = this.item(this.resultsEl, 'ask', 'lmp-search-ask');
    item.createDiv({ cls: 'lmp-search-ref', text: t('Ask the library') });
    item.createDiv({ cls: 'lmp-search-text', text: `«${query.trim()}» · ${t('the AI searches the publications and answers with sources')}` });
    item.addEventListener('click', () => {
      this.done();
      this.plugin.askLibrary(query.trim());
    });
  }

  /** Paragraphs of the publications that talk about the topic (Ask word index), under the titles. */
  searchParagraphs(query, limit = 8, box = this.resultsEl.createDiv()) {
    const ls = this.plugin.librarySearch;
    if (!ls || query.trim().length < 3) return;
    const token = this.parToken;
    ls.find(query, { limit, newest: !!this.plugin.ui.searchNewest })
      .then((found) => {
        if (token !== this.parToken || !found || !found.length) return;
        box.empty();
        const head = this.group(box, 'pubs', found.some((x) => !x.d) ? t('Paragraphs from publications and notes') : t('Paragraphs from publications'));
        this.sortButton(head, 'searchNewest', [t('Most relevant'), t('Most recent')]);
        this.fixedLine(box, 'pubs', found.fixed);
        for (const x of found) {
          const item = this.item(box, 'pubs', 'is-other');
          item.createDiv({ cls: 'lmp-search-ref', text: `${x.title} · ${x.pub}` });
          item.createDiv({ cls: 'lmp-search-text', text: x.text.length > 260 ? `${x.text.slice(0, 260)}…` : x.text });
          item.addEventListener('click', () => {
            this.done();
            if (x.d) this.plugin.openLibraryDoc(x.d, x.pid);
            else this.plugin.openNoteAt(x.file, x.pid);
          });
        }
        // ponytail: up to 100 paragraphs, each time read again; the search words narrow better than a longer list
        if (found.more && limit < 100) this.moreButton(box, 'pubs', t('More results'), () => this.searchParagraphs(query, limit < 30 ? 30 : 100, box));
      })
      .catch((e) => console.warn('[lampada] ricerca nelle pubblicazioni non riuscita', e));
  }

  /** Before the verses: publications, SCRABB cards and notes that have the search in the title (few per group). */
  searchOthers(q) {
    const MAX = 6;
    const group = (kind, title, items, render) => {
      if (!items.length) return;
      this.group(this.resultsEl, kind, title);
      for (const x of items.slice(0, MAX)) {
        const item = this.item(this.resultsEl, kind, 'is-other');
        const [label, sub, open] = render(x);
        item.createDiv({ cls: 'lmp-search-ref', text: label });
        if (sub) item.createDiv({ cls: 'lmp-search-text', text: sub });
        item.addEventListener('click', () => {
          this.done();
          open();
        });
      }
      if (items.length > MAX) this.resultsEl.createDiv({ cls: 'lmp-search-more', text: t('and {n} more', { n: items.length - MAX }), attr: { 'data-kind': kind } });
    };
    const p = this.plugin;
    const lib = p.library;
    if (lib.pubs && lib.pubs.length) {
      const hits = [];
      for (const pub of lib.pubs) {
        if (norm(pub.title).includes(q) || norm(pub.symbol) === q) hits.push({ pub });
        for (const d of pub.docs) if (hits.length < 60 && norm(d.title).includes(q)) hits.push({ d });
      }
      group('pubs', t('Publications'), hits, (h) =>
        h.pub
          ? [h.pub.title, t('Publication'), () => p.openLibraryAt({ mode: 'pub', sym: h.pub.symbol })]
          : [h.d.title, h.d.pub.title, () => p.openLibraryDoc(h.d)]
      );
    } else lib.ensureLoaded().catch(() => null);
    if (p.scrabb && p.scrabb.ready) {
      group('study', t('SCRABB cards'), p.scrabb.all().filter((e) => norm(e.name).includes(q)), (e) => [e.name, tLabel(SCRABB_TYPES[e.tipo].label), () => p.showInScrabb(e.path)]);
    }
    const notes = this.app.vault
      .getMarkdownFiles()
      .filter((f) => norm(f.basename).includes(q) && !this.bible.refFromFile(f) && !(lib.byFile && lib.byFile.get(f.basename)) && !(p.scrabb && p.scrabb.get && p.scrabb.get(f.path)) && !this.app.metadataCache.getFileCache(f)?.frontmatter?.pubblicazione)
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
    group('study', t('Notes'), notes, (f) => [f.basename, f.parent && f.parent.path !== '/' ? f.parent.path : '', () => this.app.workspace.getLeaf('tab').openFile(f)]);
  }

  renderHighlighted(el, entry, words) {
    const { text, n } = entry;
    // Where each character of n is in the text (vowel points and accents written apart are not in n).
    const at = [];
    let k = 0;
    for (const c of text) {
      for (let i = norm(c).length; i > 0; i--) at.push(k);
      k += c.length;
    }
    if (n.length !== at.length) {
      el.setText(text);
      return;
    }
    const marks = [];
    for (const w of words) {
      if (w instanceof RegExp) {
        for (const m of n.matchAll(w)) marks.push([at[m.index], at[m.index + m[0].length] ?? text.length]);
        continue;
      }
      let i = n.indexOf(w);
      while (i !== -1) {
        marks.push([at[i], at[i + w.length] ?? text.length]);
        i = n.indexOf(w, i + w.length);
      }
    }
    marks.sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [a, b] of marks) {
      if (a < pos) continue;
      el.appendText(text.slice(pos, a));
      el.createEl('mark', { text: text.slice(a, b) });
      pos = b;
    }
    el.appendText(text.slice(pos));
  }

  pick(ref) {
    this.done();
    this.onPick(ref);
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** Type "@gv 3:16" (or the chosen prefix) to insert a link or a quote. */
class RefSuggest extends EditorSuggest {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.bible = plugin.bible;
    this.limit = 30;
  }

  onTrigger(cursor, editor) {
    const prefix = this.plugin.settings.suggestTrigger;
    if (!prefix || !this.bible.books.length) return null;
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const idx = before.lastIndexOf(prefix);
    if (idx < 0) return null;
    if (idx > 0 && !/[\s(\[>]/.test(before[idx - 1])) return null;
    const query = before.slice(idx + prefix.length);
    if (!/^[1-3]?\s?[A-Za-zÀ-ÿ]/.test(query) || query.length > 40 || /\s{2}$/.test(query)) return null;
    return { start: { line: cursor.line, ch: idx }, end: cursor, query };
  }

  async getSuggestions(ctx) {
    const ref = this.bible.parseReference(ctx.query);
    if (ref && !ref.invalid && ref.chapter) {
      let text = '';
      try {
        const data = await this.bible.getChapter(ref.book, ref.chapter);
        const verses = ref.verse ? this.bible.versesOf(ref) : [];
        text = verses.map((v) => (verses.length > 1 ? `${v} ` : '') + this.bible.verseText(data, v)).join(' ');
      } catch (e) {
        /* chapter not found */
      }
      const items = [{ type: 'link', ref, text }];
      if (ref.verse) items.push({ type: 'quote', ref, text });
      items.push({ type: 'open', ref, text });
      return items;
    }
    const s = norm(ctx.query).trim();
    const m = /^(\d?)[ .]*(\p{L}[\p{L}\p{M} .]*)$/u.exec(s);
    if (!m) return [];
    return this.bible.booksMatching(nameKey(m[1] + m[2])).map((b) => ({ type: 'book', book: b }));
  }

  renderSuggestion(item, el) {
    el.addClass('lmp-suggest', 'lmp-editor-suggest');
    const num = item.book ? item.book.num : item.ref.book;
    el.createSpan({ cls: `lmp-suggest-dot cat-${categoryOf(num)}`, text: this.bible.byNum.get(num)?.abbr || '' });
    const body = el.createDiv('lmp-suggest-body');
    if (item.type === 'book') {
      body.createDiv({ cls: 'lmp-suggest-label', text: item.book.title });
      return;
    }
    const hint = tLabel({ link: 'Inserisci link', quote: 'Inserisci link + testo', open: 'Apri nel lettore' }[item.type]);
    const row = body.createDiv('lmp-suggest-row');
    row.createSpan({ cls: 'lmp-suggest-label', text: this.bible.refLabel(item.ref) });
    row.createSpan({ cls: 'lmp-suggest-hint', text: hint });
    if (item.text && item.type !== 'open') body.createDiv({ cls: 'lmp-suggest-text', text: item.text });
  }

  selectSuggestion(item) {
    const ctx = this.context;
    if (!ctx) return;
    const { editor, start, end } = ctx;
    if (item.type === 'book') {
      const text = `${this.plugin.settings.suggestTrigger}${item.book.abbr} `;
      editor.replaceRange(text, start, end);
      editor.setCursor({ line: start.line, ch: start.ch + text.length });
      return;
    }
    if (item.type === 'open') {
      editor.replaceRange('', start, end);
      this.plugin.openReader(item.ref);
      this.close();
      return;
    }
    const link = this.bible.formatLink(item.ref);
    const out = item.type === 'quote' ? this.plugin.fillTemplate({ link, label: this.bible.refLabel(item.ref), text: item.text }) : link;
    editor.replaceRange(out, start, end);
    const lines = out.split('\n');
    editor.setCursor({ line: start.line + lines.length - 1, ch: (lines.length === 1 ? start.ch : 0) + lines[lines.length - 1].length });
    this.plugin.openAfterCite(item.ref, editor);
  }
}

/** List of the Bible references present in the active note, with the text of the verses. */
class NoteRefsModal extends Modal {
  constructor(plugin, file, hits) {
    super(plugin.app);
    this.plugin = plugin;
    this.file = file;
    this.hits = hits;
  }

  async onOpen() {
    const bible = this.plugin.bible;
    this.modalEl.addClass('lmp-search-modal');
    this.titleEl.setText(t('Verses in «{name}»', { name: this.file.basename }));
    const seen = new Set();
    const list = this.contentEl.createDiv('lmp-search-results');
    if (!this.hits.length) list.createDiv({ cls: 'lmp-empty', text: t('No Bible references found in this note.') });
    for (const h of this.hits) {
      const key = `${h.ref.book}:${h.ref.chapter}:${h.verses.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const item = list.createDiv('lmp-search-item');
      const head = item.createDiv('lmp-search-ref');
      head.setText(bible.refLabel(h.ref, h.versesText));
      if (h.kind === 'plain') head.createSpan({ cls: 'lmp-suggest-hint', text: ` · ${t('plain text')}` });
      const txt = item.createDiv({ cls: 'lmp-search-text', text: '…' });
      item.addEventListener('click', () => {
        this.close();
        this.plugin.openReader(h.ref);
      });
      bible
        .getChapter(h.ref.book, h.ref.chapter)
        .then((data) => {
          const vs = h.verses.length ? h.verses : [1, 2];
          fillVerses(this.plugin, txt, data, h.ref, vs, { max: 600 });
        })
        .catch(() => txt.setText(''));
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { GotoModal, SearchModal, RefSuggest, NoteRefsModal };
