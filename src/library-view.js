import { ItemView, Component, Menu, Modal, Notice, setIcon, debounce, normalizePath, Platform, requestUrl } from 'obsidian';
import { fillPar, fillVerses } from './quotes.js';
import { LIB_VIEW_TYPE, findDocLabel, hasOwnDocs, issueYears, jwFinderUrl, jwPubUrl, isoDate, issueLabel, mergeIssues, mondayOf, pageAt, printPages, pubRef, weekLabel, yearOfGroup } from './library-data.js';
import { downloadBible, epubInfo, renderBibleDownload } from './bible-epub.js';
import { EpubImportModal, runDownloadList } from './library-epub.js';
import { CopyMarksModal } from './highlight-languages.js';
import { HIGHLIGHTS, langRoot, paneLabel, pubLang } from './constants.js';
import { mdText, paragraphsOf } from './search.js';
import { JW_LANGS, compare, contentLang, lang, pubLangs, t, tLabel } from './i18n.js';
import { isAnswer, sheet } from './content-languages.js';
import { fileAt, fileMeta, fileSrc, linkDest, readFile, renderMd } from './file.js';
import { SCRABB_TYPES } from './scrabb-data.js';
import { ScrabbNewModal, ScrabbPickModal, linkVerseToScrabb } from './scrabb-modals.js';
import { alignSentences, codesFromJwUrl, nameKey, norm, noteFreeText, parseCode, parseNoteFile, parseRefLinks, refFromCodes, splitJwTokens, splitSentences, stripFrontmatter } from './text.js';
import { Pager, ReadingModal, pageKey, paintSelBar, placeSelBar, selectMark, selectedMark, showDefinition } from './reading.js';
import { SourceList, addScriptureSources, aiMenu, showAnswerRework, renderAskBox, renderRbi8Verse, showAiSuggestions, verseAiCtx } from './study.js';
import { findInPage } from './find-bar.js';
import { ShareModal, docUrl } from './share.js';
import { CitePreviewModal, PlacesModal, addGoToAction, nativeShell, noteForm, addViewSwitch, autoHideBars, citedPars, hasBibleIn, hasInLang, langName, afterFavs, moreLangsItem, paneResizer, pubLangButton, pubLangItems, renderCitedIn, renderNoteCites, setBarsHidden, viewKeys } from './ui.js';

/** The block without the translated interlinear sentences (.lmp-par2-line): to copy, quote, ask the AI. */
const ownBlock = (b) => {
  if (!b.querySelector('.lmp-par2-line')) return b;
  const c = b.cloneNode(true);
  c.querySelectorAll('.lmp-par2-line').forEach((x) => x.remove());
  return c;
};
const blockText = (b) => (ownBlock(b).innerText || ownBlock(b).textContent).replace(/\s+/g, ' ').trim();
/** Printed question: "4. …", "5, 6. …". */
const isQuestionBlock = (b) => /^\d+(\s*[-–,]\s*\d+)*\.\s/.test(blockText(b));
const isLabelBlock = (b) => isAnswer(blockText(b));

/**
 * Research Guide: in the file the accordion sections of the original Guide («Informazioni generali», «Lezioni»…) are lines in
 * bold without a paragraph code. They become sections to open again, closed as in the original Guide (open if there is only one); the bold subheadings
 * (with the code, e.g. «Per i bambini») stay inside, marked; verses, symbols and «Vedi:» get a class for styling.
 * To be called before wrapDocWords (reads .lmp-pid).
 */
function foldSections(content, onToggle) {
  // Guide lines: verse («1:1», a single link), symbol below the title (italics only), «Vedi:» and its cross-references.
  content.addClass('lmp-rsg');
  let see = false;
  for (const p of content.querySelectorAll(':scope > p')) {
    const kids = [...p.children].filter((c) => !c.matches('.lmp-pid'));
    const text = p.textContent.trim();
    const one = kids.length === 1 && kids[0].textContent.trim() === text ? kids[0].tagName : '';
    if (/^Vedi\b.*:$/.test(text)) {
      p.addClass('lmp-rsg-see');
      see = true;
    } else if (see && one === 'A') p.addClass('lmp-rsg-chip');
    else {
      see = false;
      if (one === 'EM') p.addClass('lmp-rsg-src');
      else if (one === 'A' && /^\d+:\d+/.test(text)) p.addClass('lmp-rsg-verse');
    }
  }
  let box = null;
  for (const el of [...content.children]) {
    const p = el.tagName === 'P' ? el : el.querySelector(':scope > p');
    const bold = p && p.firstChild && p.firstChild.nodeName === 'STRONG';
    if (bold && !p.querySelector('.lmp-pid')) {
      box = createEl('details', { cls: 'lmp-fold' });
      box.addEventListener('toggle', onToggle);
      box.createEl('summary').createSpan().append(...p.childNodes);
      el.replaceWith(box);
    } else if (box && !/^H[12]$/.test(el.tagName) && !el.matches('.el-h1, .el-h2, .footnotes, .mod-footer')) {
      if (bold) el.addClass('lmp-fold-sub');
      box.appendChild(el);
    } else box = null;
  }
  // A single section: closed it would hide the whole entry.
  const all = content.querySelectorAll(':scope > .lmp-fold');
  if (all.length === 1) all[0].open = true;
}

/**
 * Article boxes: in the notes they are a title (## or ###) followed by an empty paragraph with only the code (^pN), then the
 * content up to the title, question («8. …») or numbered paragraph that follows. They are gathered into a .lmp-box card with
 * the label (label), so it is clear they are not part of the article's thread. To be called before wrapDocWords.
 */
function markBoxes(content, label) {
  const kids = [...content.children];
  const inner = (el, sel) => (el.matches(sel) ? el : el.querySelector(`:scope > ${sel}`));
  for (let i = 0; i < kids.length; i++) {
    const h = inner(kids[i], 'h2, h3');
    const p = h && kids[i + 1] && inner(kids[i + 1], 'p');
    if (!p || !p.querySelector('.lmp-pid') || p.textContent.trim()) continue;
    const box = createDiv({ cls: 'lmp-box', attr: { 'data-label': label } });
    kids[i].before(box);
    let j = i;
    for (; j < kids.length; j++) {
      const el = kids[j];
      const par = inner(el, 'p');
      if (j > i + 1 && (inner(el, 'h1, h2') || el.matches('.footnotes, .mod-footer') || isQuestionBlock(el) || (par && par.querySelector(':scope > strong:first-child > sup')))) break;
      box.appendChild(el);
    }
    i = j - 1;
  }
}

/** Paragraph indicated by the link itself (#^pN), without looking at the other links in the line. */
function ownPars(href) {
  const m = /#\^p(\d+)$/.exec(href || '');
  return m ? [+m[1]] : [];
}

/** Text of an element as it is read, without paragraph numbers, footnote references and sentences already translated. */
const SKIP_TEXT = 'sup, .lmp-fn-ref, .lmp-par2-line, .lmp-num, .lmp-ref-mark, img, svg';
function textNodes(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest(SKIP_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const out = [];
  let pos = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    out.push({ node, from: pos, to: (pos += node.nodeValue.length) });
  }
  return out;
}
const textOf = (el) => textNodes(el).map((x) => x.node.nodeValue).join('').replace(/\[\^[^\]\s]+\]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Sentence-by-sentence interlinear in a paragraph's block: after each sentence (or group of sentences, see alignSentences) the
 * corresponding sentence of the other language, in a separate element (.lmp-par2-line) outside the counted words (.lmp-w), so
 * highlights and notes don't change. false = sentences not matched: the caller shows the whole paragraph.
 */
export function interline(block, other) {
  const nodes = textNodes(block);
  const text = nodes.map((x) => x.node.nodeValue).join('');
  const A = splitSentences(text);
  const B = splitSentences(other);
  if (!A.length || !B.length) return false;
  const beads = A.length === 1 && B.length === 1 ? [[0, 1, 0, 1]] : alignSentences(A.map((x) => x.s.length), B.map((x) => x.s.length));
  if (!beads) return false;
  // From last to first: splitting a text node does not move the positions of the earlier ones.
  for (const [, a1, b0, b1] of [...beads].reverse()) {
    const line = createSpan({ cls: 'lmp-par2-line', text: B.slice(b0, b1).map((x) => x.s).join(' ') });
    const end = A[a1 - 1].end;
    const at = nodes.find((x) => end > x.from && end <= x.to) || nodes[nodes.length - 1];
    const word = at.node.parentElement.closest('.lmp-w, .lmp-sp');
    let ref = word && block.contains(word) ? word : null;
    // ". “" in a single separator: it is split in two (same data-a), so the quote mark stays with the following sentence.
    if (ref && ref.hasClass('lmp-sp') && end < at.to && ref.firstChild === at.node && ref.childNodes.length === 1) {
      const rest = ref.cloneNode(false);
      rest.textContent = at.node.nodeValue.slice(end - at.from);
      at.node.nodeValue = at.node.nodeValue.slice(0, end - at.from);
      ref.after(rest);
    }
    if (!ref && end < at.to) {
      at.node.splitText(end - at.from);
      ref = at.node;
    }
    ref = ref || at.node;
    const link = ref.parentElement && ref.parentElement.closest('a');
    let after = link && block.contains(link) ? link : ref;
    // References and notes at the end of the sentence («+», «*») stay with the sentence.
    while (after.nextSibling && after.nextSibling.nodeType === 1 && after.nextSibling.matches('sup, .lmp-ref-mark, .lmp-fn-ref')) after = after.nextSibling;
    after.after(line);
  }
  return true;
}

/** The image is a single color (seen on a small copy). */
function isPlain(img) {
  try {
    const c = createEl('canvas', { attr: { width: 12, height: 16 } }).getContext('2d');
    c.drawImage(img, 0, 0, 12, 16);
    const px = c.getImageData(0, 0, 12, 16).data;
    return px.every((v, i) => Math.abs(v - px[i % 4]) < 10);
  } catch {
    return false; // the image cannot be read: it stays as it is
  }
}

class LibraryView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.lib = plugin.library;
    this.state = { mode: 'home' };
    this.history = [];
    this.renderToken = 0;
    this.comp = null;
  }

  getViewType() {
    return LIB_VIEW_TYPE;
  }

  getIcon() {
    return 'library-big';
  }

  getDisplayText() {
    const s = this.state;
    const pub = s.sym && this.lib.pubOf(s.sym, s.issue);
    if (s.mode === 'doc' && s.doc) return this.lib.byDocId.get(s.doc)?.title || t('Library');
    if (s.mode === 'week') return t('This week’s meetings');
    if (s.mode === 'ext') return s.title || t('Library');
    if (s.mode === 'cat') return tLabel((this.lib.categories().find((c) => c.id === s.cat) || {}).label || 'Biblioteca');
    if (s.mode === 'issue' && pub) return `${pub.title.replace(/\s*\(\d{4}\)$/, '')} · ${issueLabel(s.issue)}`;
    if (pub) return pub.title;
    return t('Library');
  }

  /** Title in the bar: nothing on the home (the selector says it), the path inside a publication. */
  toolbarTitle() {
    const s = this.state;
    if (s.mode === 'home' || !s.mode) return '';
    const d = s.mode === 'doc' && s.doc && this.lib.byDocId.get(s.doc);
    if (d && d.pub) {
      const pub = d.pub.title.replace(/\s*\(\d{4}\)$/, '');
      return `${pub}${d.issue && d.issue !== 'altro' ? ` ${issueLabel(d.issue)}` : ''} › ${d.title}`;
    }
    return this.getDisplayText();
  }

  getState() {
    return { ...this.state };
  }

  async setState(state, result) {
    await super.setState(state, result);
    if (state && state.mode) await this.navigate(state, { push: false });
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass('lmp-lib');
    // Phone and tablet: a tap that moves slightly (e.g. on a book of the left column) was taken by Obsidian for
    // a swipe and it opened its sidebar. Here horizontal gestures belong to Lampada (chapter, page): Obsidian skips them.
    root.dataset.ignoreSwipe = 'true';
    this.plugin.applyFont(root);
    this.toolbarEl = root.createDiv('lmp-toolbar');
    this.bodyEl = root.createDiv('lmp-body');
    this.mainEl = this.bodyEl.createDiv('lmp-lib-main lmp-main');
    this.paneEl = this.bodyEl.createDiv('lmp-pane lmp-lib-pane');
    // symbol of the open publication, small and transparent in a corner (not touchable: the text below stays clickable)
    this.pubRefEl = this.bodyEl.createDiv({ cls: 'lmp-pubref', attr: { 'aria-hidden': 'true' } });
    paneResizer(this);
    this.pager = new Pager(this, this.mainEl, this.bodyEl, {
      content: () => (this.state.mode === 'doc' ? this.docWrap : null),
      label: () => (this.lib.byDocId.get(this.state.doc) || {}).title || '',
      edge: (d) => this.stepDoc(d),
      settle: () => this.savePlace(),
      anchor: () => (this.panePar != null && this.docWrap ? this.docBlock(this.panePar) : null),
    });
    const ro = new ResizeObserver(() => {
      this.bodyEl.toggleClass('is-narrow', this.bodyEl.clientWidth < 760);
      this.layoutDocNoteSquares();
    });
    ro.observe(this.bodyEl);
    this.register(() => ro.disconnect());
    viewKeys(this, [
      ['Escape', () => (this.findBar ? (this.findBar.close(), false) : this.paneMode ? (this.closeLibPane(), false) : true)],
      ['Mod+F', () => !findInPage(this)],
      ['ArrowLeft', () => pageKey(this.pager, -1)],
      ['ArrowRight', () => pageKey(this.pager, 1)],
    ]);
    const btn = (icon, label, fn) => {
      const b = this.toolbarEl.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
      return b;
    };
    this.backBtn = btn('arrow-left', t('Back'), () => this.goBack());
    addViewSwitch(this.toolbarEl, this.plugin, 'lib', () => this.navigate({ mode: 'home' }), this.inShell);
    this.titleEl2 = this.toolbarEl.createDiv('lmp-tb-title lmp-lib-title');
    this.toolbarEl.createDiv('lmp-tb-spacer');
    this.prevBtn = btn('chevron-left', t('Previous document'), () => this.stepDoc(-1));
    this.nextBtn = btn('chevron-right', t('Next document'), () => this.stepDoc(1));
    btn('search', t('Search everywhere'), () => this.plugin.openSearch());
    this.findBtn = btn('text-search', t('Find in this page'), () => findInPage(this));
    this.findBtn.addClass('lmp-desktop-only');
    btn('history', t('Recently opened'), () => new PlacesModal(this.plugin, null, 'recent').open());
    btn('bookmark', t('Bookmarks'), () => new PlacesModal(this.plugin, this.herePlace(), 'bookmarks').open());
    btn('type', t('Text appearance'), () => new ReadingModal(this.plugin).open());
    if (Platform.isPhone && this.addAction && !this.inShell) {
      this.addAction('type', t('Text appearance'), () => new ReadingModal(this.plugin).open());
      this.addAction('chevron-right', t('Next document'), () => this.stepDoc(1));
      this.addAction('chevron-left', t('Previous document'), () => this.stepDoc(-1));
      this.addAction('bookmark', t('Bookmarks'), () => new PlacesModal(this.plugin, this.herePlace(), 'bookmarks').open());
      this.addAction('history', t('Recently opened'), () => new PlacesModal(this.plugin, null, 'recent').open());
      this.addAction('search', t('Search everywhere'), () => this.plugin.openSearch());
      addGoToAction(this, 'lib', () => this.navigate({ mode: 'home' }));
      root.addClass('lmp-native-header');
    }
    this.registerDomEvent(this.mainEl, 'click', (evt) => this.onLinkClick(evt), { capture: true });
    this.buildSelectionBar();
    this.registerDomEvent(document, 'selectionchange', debounce(() => this.onSelectionChange(), 200, true));
    const pubRefLater = debounce(() => this.updatePubRef(), 250, true);
    this.registerDomEvent(this.mainEl, 'scroll', () => (this.hideSelectionBar(), this.hideParOffer(), pubRefLater()));
    autoHideBars(this, this.mainEl);
    this.registerEvent(this.app.workspace.on('lampada:new-issues', () => this.state.mode === 'home' && this.navigate({ mode: 'home' }, { push: false })));
    this.registerEvent(this.app.workspace.on('lampada:scrabb-changed', () => {
      this.layoutDocNoteSquares();
      if (this.paneMode === 'par') this.renderLibPane();
    }));
    if (!this.renderToken) await this.navigate(this.plugin.ui.libLast || { mode: 'home' }, { push: false });
  }

  async onClose() {
    setBarsHidden(this, false);
    this.contentEl.empty();
  }

  applyTypography() {
    this.plugin.applyFont(this.contentEl);
    if (this.pager) this.pager.layout();
  }

  /** Document opened without a specific paragraph: where you had got to reading (also on another device). */
  async resumeDoc(token) {
    const pos = (await this.plugin.readPositions().catch(() => ({ docs: {} }))).docs[this.state.doc];
    const block = pos && pos.par > 1 && token === this.renderToken && !this.docWrap?.hasClass('is-print') && this.docBlock(+pos.par);
    if (block) this.pager.reveal(block, 'start');
  }

  /** The paragraph at the top: on reopening the document (also on another device) you resume from there. */
  /** Publication symbol, with the printed page of the top paragraph when the index knows it. */
  updatePubRef() {
    const d = this.state.mode === 'doc' && this.lib.byDocId.get(this.state.doc);
    if (!d) return this.pubRefEl.setText('');
    const base = pubRef(d.pub.symbol, d.issue, sheet(contentLang(this.plugin.settings)).dates);
    const el = d.pages && this.docWrap && this.pager.anchorEl();
    const page = el ? pageAt(d.pages, +el.dataset.pid, [...this.docWrap.querySelectorAll('[data-pid]')].map((b) => +b.dataset.pid)) : null;
    this.pubRefEl.setText(base && page != null ? `${base} ${t('p.')} ${page}` : base);
  }

  savePlace() {
    this.updatePubRef();
    const el = this.pager.anchorEl();
    if (this.state.mode === 'doc' && el) this.plugin.savePosition(this.state.doc, { par: +el.dataset.pid });
  }

  snapshot() {
    return { ...this.state, scroll: this.mainEl ? this.mainEl.scrollTop : 0 };
  }

  /** Before changing page: where you were (in the single view the history belongs to the shell). */
  pushHistory() {
    if (this.inShell) return this.inShell.push(this, this.snapshot());
    this.history.push(this.snapshot());
    if (this.history.length > 100) this.history.shift();
  }

  canGoBack() {
    return this.inShell ? this.inShell.stack.length > 0 : this.history.length > 0;
  }

  async goBack() {
    if (this.inShell) return this.inShell.goBack();
    const prev = this.history.pop();
    if (prev) await this.restore(prev);
  }

  async restore(prev) {
    await this.navigate(prev, { push: false });
    if (prev.scroll) this.mainEl.scrollTop = prev.scroll;
  }

  async navigate(target, opts = {}) {
    const token = ++this.renderToken;
    if (!this.mainEl) return;
    try {
      await this.lib.ensureLoaded();
    } catch (e) {
      this.mainEl.empty();
      // Without a Bible the library doesn't open: the panel to download it.
      if (e && e.noBible) {
        pubLangButton(this.plugin, this.mainEl.createDiv('lmp-pub-lang-row'));
        renderBibleDownload(this.plugin, this.mainEl.createDiv('lmp-error'), { onDone: () => this.plugin.openReader({ book: 1, chapter: 1 }) });
      }
      else this.mainEl.createDiv({ cls: 'lmp-empty', text: t('Library not available: {msg}', { msg: e.message }) });
      return;
    }
    if (token !== this.renderToken) return;
    if (opts.push !== false && this.state.mode) this.pushHistory();
    this.state = { mode: target.mode || 'home', sym: target.sym, issue: target.issue, doc: target.doc, letter: target.letter, week: target.week, cat: target.cat, url: target.url, title: target.title };
    if (target.par != null) this.printSym = null; // a paragraph is in the text
    this.hideParOffer();
    this.pubRefEl.setText('');
    this.paneMode = null;
    this.panePar = null;
    this.docWrap = null;
    this.docNotes = [];
    if (this.paneEl) {
      this.paneEl.empty();
      this.bodyEl.removeClass('has-pane');
    }
    if (this.comp) this.removeChild(this.comp);
    this.comp = this.addChild(new Component());
    this.mainEl.empty();
    this.mainEl.scrollTop = 0;
    this.docBody = null;
    this.hideSelectionBar();
    const m = this.state.mode;
    this.pendingLabels = [];
    if (m === 'doc') {
      await this.renderDoc(token);
      if (token === this.renderToken) this.pager.refresh();
      // Opened from a SCRABB source: at the paragraph, with its panel.
      const block = target.par != null && this.docBlock(+target.par);
      if (!block && token === this.renderToken) this.resumeDoc(token);
      if (block && token === this.renderToken) {
        window.setTimeout(() => {
          this.pager.reveal(block, 'center');
          block.addClass('is-flash');
          window.setTimeout(() => block.removeClass('is-flash'), 1400);
          this.openParPane(+block.dataset.pid);
        }, 50);
      }
    }
    else if (m === 'week') await this.renderWeek(token);
    else if (m === 'issue') this.renderIssue();
    else if (m === 'pub') this.renderPub();
    else if (m === 'cat') this.renderCat();
    else if (m === 'ext') await this.renderExt(token);
    else this.renderHome();
    if (m !== 'doc') this.pager.refresh();
    if (m === 'pub' || m === 'issue') this.fillLabels(token);
    if (token !== this.renderToken) return;
    this.titleEl2.setText(this.toolbarTitle());
    this.backBtn.toggleClass('is-disabled', !this.canGoBack());
    const inDoc = m === 'doc';
    this.prevBtn.style.display = inDoc ? '' : 'none';
    this.findBtn.style.display = inDoc ? '' : 'none';
    this.nextBtn.style.display = inDoc ? '' : 'none';
    this.plugin.ui.libLast = { ...this.state };
    this.plugin.requestSave();
    this.leaf.updateHeader?.();
    this.app.workspace.requestSaveLayout();
  }

  /* ---------------- home ---------------- */

  renderHome() {
    const wrap = this.mainEl.createDiv('lmp-lib-home');
    const top = wrap.createDiv('lmp-lib-top');
    const search = top.createEl('input', { type: 'search', cls: 'lmp-lib-search', attr: { placeholder: t('Search for a publication or a title…') } });
    pubLangButton(this.plugin, top);
    const results = wrap.createDiv('lmp-lib-results');
    const sections = wrap.createDiv();
    // With the single view, week, bookmarks and recents are in "Today": here only the catalog.
    if (!this.inShell) {
      this.weekHomeCard(sections);
      this.plugin.renderPlaces(sections.createDiv(), null, true);
    }
    // Latest issues: the most recent issue of each periodical of the last year, with the large cover.
    const ago = new Date();
    ago.setMonth(ago.getMonth() - 14);
    const since = `${ago.getFullYear()}${String(ago.getMonth() + 1).padStart(2, '0')}`;
    const latest = this.lib.pubs
      .map((p) => [p, (p.issues || []).find((x) => /^\d{6}/.test(x.key) && hasOwnDocs(x.docs))])
      .filter(([, is]) => is && is.key.slice(0, 6) >= since)
      .sort((a, b) => b[1].key.localeCompare(a[1].key));
    // at the top the new issues not yet downloaded (daily check, plugin.checkNewIssues): one tap downloads them
    const pending = this.plugin.pendingIssues().map((x) => [this.lib.bySym.get(x.symbol), x]).filter(([p]) => p);
    if (latest.length || pending.length) {
      sections.createEl('h4', { cls: 'lmp-section-title', text: t('Latest issues') });
      const row = sections.createDiv('lmp-lib-latest');
      for (const [p, x] of pending) {
        const name = p.title.replace(/\s*\(\d{4}\)$/, '');
        const b = row.createEl('button', { cls: `lmp-lib-latest-item is-new cat-lib-${p.category}`, attr: { 'aria-label': t('New: {title}', { title: x.title }) } });
        const art = b.createDiv('lmp-lib-latest-cover');
        const cover = this.lib.pubCover(p);
        if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), loading: 'lazy', alt: '' } });
        else art.addClass('is-fake'), art.setText(name);
        setIcon(art.createDiv('lmp-lib-latest-get'), 'download');
        b.createDiv({ cls: 'lmp-lib-latest-title', text: name });
        b.createDiv({ cls: 'lmp-lib-latest-meta', text: `${t('New')} · ${issueLabel(x.issue)}` });
        b.addEventListener('click', () => this.offerRemote(b, x, async () => {
          b.disabled = true;
          const n = new Notice(t('Searching…'), 0);
          try {
            const r = await this.plugin.downloadPub(x.symbol, x.issue, (m) => n.setMessage(m));
            if (!r) throw new Error(t('“{sym}” isn’t available: check the symbol, or the issue isn’t out yet.', { sym: x.title }));
            this.navigate({ mode: 'issue', sym: x.symbol, issue: x.issue });
          } catch (e) {
            if (!(e && e.cancelled)) new Notice(e.message || String(e));
            b.disabled = false;
          } finally {
            n.hide();
          }
        }));
      }
      for (const [p, is] of latest) {
        const name = p.title.replace(/\s*\(\d{4}\)$/, '');
        const b = row.createEl('button', { cls: `lmp-lib-latest-item cat-lib-${p.category}`, attr: { 'aria-label': `${name} · ${issueLabel(is.key)}` } });
        const art = b.createDiv('lmp-lib-latest-cover');
        const cover = this.lib.coverOf(is.docs) || this.lib.pubCover(p);
        if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), loading: 'lazy', alt: '' } });
        else art.addClass('is-fake'), art.setText(name);
        b.createDiv({ cls: 'lmp-lib-latest-title', text: name });
        b.createDiv({ cls: 'lmp-lib-latest-meta', text: issueLabel(is.key) });
        b.addEventListener('click', () => this.navigate({ mode: 'issue', sym: p.symbol, issue: is.key }));
      }
      sections.createEl('h4', { cls: 'lmp-section-title', text: t('Categories') });
    }
    // Catalog: the categories in tiles; the covers of all publications are seen by entering a category.
    const cats = sections.createDiv('lmp-lib-cats');
    const catalog = this.plugin.has('libraryCatalog'); // empty categories too: inside there is what can be downloaded
    for (const cat of this.lib.categories(catalog)) {
      const row = cats.createEl('button', { cls: `lmp-lib-cat cat-lib-${cat.id}` });
      const covers = row.createDiv('lmp-lib-cat-covers');
      // those with a real cover first
      for (const p of [...cat.pubs].sort((a, b) => !!this.lib.pubCover(b) - !!this.lib.pubCover(a)).slice(0, 3)) {
        const art = covers.createDiv('lmp-lib-cat-cover');
        const cover = this.lib.pubCover(p);
        if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), loading: 'lazy', alt: '' } });
        else art.addClass('is-fake');
      }
      const tx = row.createDiv('lmp-lib-cat-text');
      tx.createDiv({ cls: 'lmp-lib-cat-title', text: tLabel(cat.label) });
      const one = !catalog && cat.pubs.length === 1 && cat.pubs[0];
      tx.createDiv({ cls: 'lmp-lib-cat-meta', text: !cat.pubs.length ? t('Not downloaded') : one ? (one.issues ? t('{n} issues', { n: one.issues.length }) : t('{n} documents', { n: one.docs.length })) : t('{n} publications', { n: cat.pubs.length }) });
      setIcon(row.createSpan('lmp-lib-cat-go'), 'chevron-right');
      row.addEventListener('click', () => this.navigate(one ? { mode: 'pub', sym: one.symbol } : { mode: 'cat', cat: cat.id }));
    }
    this.plugin.ask('libraryHome', cats).catch((e) => console.warn('[lampada] library home', e));
    const tools = sections.createDiv('lmp-lib-tools');
    // Downloading has one place only, the Download window (also the extensions' actions and pages); with the native
    // interface the button is in Obsidian's bar (railActions)
    if (!nativeShell(this)) tools.createEl('button', { cls: 'lmp-small-btn', text: t('Download publications…') }).addEventListener('click', () => new EpubImportModal(this.plugin).open());
    if (this.plugin.has('downloadCovers')) {
      const more = tools.createEl('button', { cls: 'lmp-small-btn', text: t('Find missing covers') });
      more.addEventListener('click', async () => {
        more.disabled = true;
        try {
          const got = await this.plugin.ask('downloadCovers', (t) => more.setText(t));
          new Notice(got ? t('{n} covers added', { n: got }) : t('No new covers found'));
        } catch (e) {
          new Notice(t('Covers not downloaded: {msg}', { msg: e.message }));
        }
        this.navigate({ mode: 'home' }, { push: false });
      });
    }
    search.addEventListener('input', () => {
      const q = norm(search.value).trim();
      results.empty();
      sections.style.display = q ? 'none' : '';
      if (q.length < 2) return;
      // Link pasted into the search: an extension decides the action (e.g. open or download the document).
      const url = search.value.trim();
      if (/^https?:\/\//.test(url)) {
        this.plugin
          .ask('linkAction', url)
          .then((act) => {
            if (!act || search.value.trim() !== url) return;
            results.createEl('button', { cls: 'mod-cta', text: act.text }).addEventListener('click', () => act.run());
          })
          .catch((e) => console.warn('[lampada] link', e));
        return;
      }
      const pubs = this.lib.pubs.filter((p) => norm(p.title).includes(q) || norm(p.symbol) === q);
      if (pubs.length) {
        results.createEl('h4', { cls: 'lmp-section-title', text: t('Publications') });
        const grid = results.createDiv('lmp-lib-grid');
        for (const p of pubs.slice(0, 24)) this.pubTile(grid, p);
      }
      const docs = [];
      for (const p of this.lib.pubs) {
        for (const d of p.docs) {
          if (norm(d.title).includes(q)) docs.push(d);
          if (docs.length >= 80) break;
        }
        if (docs.length >= 80) break;
      }
      if (docs.length) {
        results.createEl('h4', { cls: 'lmp-section-title', text: t('Titles') });
        const list = results.createDiv('lmp-lib-doclist');
        for (const d of docs) this.docRow(list, d, true);
      }
      if (!pubs.length && !docs.length) results.createDiv({ cls: 'lmp-empty', text: t('No results.') });
      this.fillLabels(this.renderToken);
    });
  }

  /** An extension's page (libraryPage hook): the extension draws it; go() opens another page with the library's history. */
  async renderExt(token) {
    if (!this.state.url || !this.plugin.has('libraryPage')) return this.renderHome();
    const wrap = this.mainEl.createDiv('lmp-lib-page');
    const ctx = {
      go: (url, title, opts) => this.navigate({ mode: 'ext', url, title }, opts),
      reload: () => this.navigate({ ...this.state }, { push: false }),
      current: () => token === this.renderToken,
      at: () => this.state.url,
    };
    try {
      await this.plugin.ask('libraryPage', this.state.url, wrap, ctx);
    } catch (e) {
      wrap.createDiv({ cls: 'lmp-empty', text: t('Page not loaded: {msg}', { msg: e.message || e }) });
    }
  }

  /**
   * A category: the publications with their covers, downloaded and from the extension's catalog (libraryCatalog hook, with ⬇).
   * Periodicals are by year (renderYears), always with all the issues together.
   */
  async renderCat() {
    const token = this.renderToken;
    const catalog = this.plugin.has('libraryCatalog');
    const cat = this.lib.categories(catalog).find((c) => c.id === this.state.cat);
    if (!cat) return this.renderHome();
    const wrap = this.mainEl.createDiv('lmp-lib-page');
    wrap.createEl('h2', { cls: 'lmp-lib-cat-heading', text: tLabel(cat.label) });
    const periodicals = cat.pubs.filter((p) => p.issues);
    let books = cat.pubs.filter((p) => !p.issues);
    let remote = [];
    let state = catalog ? 'loading' : '';
    const label = t('Search in {name}…', { name: lang() === 'it' ? tLabel(cat.label).toLowerCase() : tLabel(cat.label) });
    const filter = wrap.createEl('input', { type: 'search', cls: 'lmp-lib-search', attr: { placeholder: label, 'aria-label': label } });
    const grid = wrap.createDiv('lmp-lib-grid');
    const years = wrap.createDiv('lmp-lib-years');
    const foot = wrap.createDiv('lmp-lib-tools');
    const draw = () => {
      grid.empty();
      const n = books.length + remote.length;
      filter.toggle(n > 12);
      const q = n > 12 ? norm(filter.value).trim() : '';
      const hit = (p) => !q || norm(p.title).includes(q) || norm(p.symbol) === q;
      for (const p of books) if (hit(p)) this.pubTile(grid, p);
      for (const x of remote) if (hit(x)) this.remoteTile(grid, x, cat.id);
      if (!grid.childElementCount && !years.childElementCount && state !== 'error') grid.createDiv({ cls: 'lmp-empty', text: state === 'loading' ? t('Loading…') : t('No results.') });
    };
    filter.addEventListener('input', draw);
    this.renderYears(years, cat, periodicals, []);
    draw();
    for (const p of periodicals) foot.createEl('button', { cls: 'lmp-small-btn', text: t('Remove {name}…', { name: p.title }) }).addEventListener('click', () => this.askRemove(p, ''));
    if (!catalog) return;
    let list = null;
    try {
      list = await this.plugin.ask('libraryCatalog', cat.id);
      state = '';
    } catch (e) {
      console.warn('[lampada] catalogo', e);
      state = 'error';
    }
    if (token !== this.renderToken) return;
    list = (list || []).filter(Boolean);
    const have = new Set(this.lib.pubs.filter((p) => hasOwnDocs(p.docs)).map((p) => p.symbol.toLowerCase()));
    remote = list.filter((x) => x.symbol && !x.issues && !have.has(x.symbol.toLowerCase()));
    // Of these there are only a few paragraphs cited by others: a single entry, to download
    books = books.filter((p) => hasOwnDocs(p.docs) || !remote.some((x) => x.symbol.toLowerCase() === p.symbol.toLowerCase()));
    const groups = list.filter((x) => typeof x.issues === 'function');
    if (groups.length) this.renderYears(years, cat, periodicals, groups);
    draw();
    if (state === 'error') {
      const err = foot.createDiv({ cls: 'lmp-empty', text: t('Can’t load what’s available to download.') });
      err.createEl('button', { cls: 'lmp-small-btn', text: t('Try again') }).addEventListener('click', () => this.navigate({ ...this.state }, { push: false }));
    }
  }

  /**
   * Periodicals by year, one year per row to open: inside all the issues, downloaded and to download. The catalog's
   * issues (groups: { title, issues() }) are requested only when the year is opened. Open years stay open when going back.
   */
  renderYears(box, cat, pubs, groups) {
    box.empty();
    const token = this.renderToken;
    const list = issueYears(pubs, groups.filter(yearOfGroup));
    this.yearsOpen = this.yearsOpen || {};
    const key = `${pubLang(this.plugin.settings)}|${cat.id}`;
    const others = groups.filter((g) => !yearOfGroup(g)); // groups without a year (e.g. "Congresso")
    if (!list.length && !others.length) return;
    const open = (this.yearsOpen[key] = this.yearsOpen[key] || new Set(list.slice(0, 1).map((y) => y.year)));
    const fold = (id, title, have, sources) => {
      const el = box.createEl('details', { cls: 'lmp-fold' });
      const head = el.createEl('summary');
      head.createSpan({ text: title });
      const own = have.filter((h) => hasOwnDocs(h.iss.docs)).length;
      if (own) head.createSpan({ cls: 'lmp-lib-year-count', text: own === 1 ? t('1 downloaded') : t('{n} downloaded', { n: own }) });
      const body = el.createDiv('lmp-lib-year');
      let filled = false;
      const fill = async () => {
        if (filled) return;
        filled = true;
        const drawIssues = (items) => {
          body.empty();
          const bar = body.createDiv('lmp-lib-tools lmp-lib-year-tools');
          const grid = body.createDiv('lmp-lib-grid lmp-lib-grid-issues');
          const nameOf = (o) => (o.p || pubs.find((p) => p.symbol.toLowerCase() === o.x.symbol.toLowerCase()) || { title: o.x.symbol }).title.replace(/\s*\(?\d{4}\)?$/, '');
          const many = new Set(items.map((o) => (o.p || o.x).symbol.toLowerCase())).size > 1; // e.g. study edition and public edition
          for (const o of items) {
            if (o.iss) this.issueTile(grid, o.p, o.iss, many ? nameOf(o) : t('{n} articles', { n: o.iss.docs.length }));
            else this.remoteTile(grid, { ...o.x, title: o.x.issue ? issueLabel(o.x.issue) : o.x.title || o.x.symbol, meta: many ? nameOf(o) : '' }, cat.id);
          }
          const missing = items.filter((o) => o.x).map((o) => ({ symbol: o.x.symbol, issue: o.x.issue || '', title: [many || !o.x.issue ? (o.x.issue ? nameOf(o) : o.x.title || o.x.symbol) : '', o.x.issue ? issueLabel(o.x.issue) : ''].filter(Boolean).join(', '), edition: nameOf(o) }));
          if (missing.length > 1) this.yearDownload(bar, `${tLabel(cat.label)} ${title}`, title, missing);
        };
        drawIssues(mergeIssues(have, []));
        if (!sources.length) return;
        const wait = body.createDiv({ cls: 'lmp-empty', text: t('Loading…'), attr: { 'aria-live': 'polite' } });
        try {
          const got = (await Promise.all(sources.map((g) => g.issues()))).flat().filter((x) => x && x.symbol);
          if (token !== this.renderToken || !el.isConnected) return;
          // Entries without an issue number (e.g. assembly programs): a whole publication
          const whole = got.filter((x) => !x.issue).map((x) => [this.lib.pubs.find((p) => p.symbol.toLowerCase() === x.symbol.toLowerCase() && hasOwnDocs(p.docs)), x]);
          drawIssues([...mergeIssues(have, got), ...whole.filter(([p]) => !p).map(([, x]) => ({ x }))]);
          for (const [p] of whole) if (p) this.pubTile(body.firstElementChild, p);
          if (!body.firstElementChild.childElementCount) body.createDiv({ cls: 'lmp-empty', text: t('Nothing here.') });
        } catch (e) {
          console.warn('[lampada] numeri', e);
          if (!wait.isConnected) return;
          wait.setText(t('Can’t load what’s available to download.'));
          wait.createEl('button', { cls: 'lmp-small-btn', text: t('Try again') }).addEventListener('click', () => ((filled = false), fill()));
        }
      };
      el.addEventListener('toggle', () => {
        if (!el.isConnected) return;
        if (!el.open) return open.delete(id);
        open.add(id);
        fill();
      });
      if (open.has(id)) (el.open = true), fill(); // right away: going back, the page already has its height
    };
    for (const y of list) fold(y.year, y.year || t('Other'), y.have, y.groups);
    for (const g of others) fold(g.title, g.title, [], [g]);
  }

  /** Button that downloads what is missing of a year; with several editions (e.g. study and public) a menu lets you choose one. */
  yearDownload(bar, title, year, missing) {
    const b = bar.createEl('button', { cls: 'lmp-small-btn', attr: { 'aria-label': `${t('Download all ({n})', { n: missing.length })} · ${title}` } });
    setIcon(b.createSpan('lmp-btn-icon'), 'download');
    b.createSpan({ text: t('Download all ({n})', { n: missing.length }) });
    const page = { ...this.state };
    const run = (list, name) => {
      b.disabled = true;
      // the page shows the new covers, if it is still this one
      runDownloadList(this.plugin, name, list, async () => {
        await this.lib.ensureLoaded();
        b.disabled = false;
        if (this.containerEl.isConnected && this.state.mode === 'cat' && this.state.cat === page.cat) this.navigate(page, { push: false });
      });
    };
    const editions = [...new Set(missing.map((x) => x.edition))];
    b.addEventListener('click', () => {
      if (editions.length < 2) return run(missing, title);
      const menu = new Menu();
      menu.addItem((i) => i.setTitle(t('Download all ({n})', { n: missing.length })).setIcon('download').onClick(() => run(missing, title)));
      menu.addSeparator();
      for (const e of editions) {
        const list = missing.filter((x) => x.edition === e);
        menu.addItem((i) => i.setTitle(`${e} (${list.length})`).setIcon('download').onClick(() => run(list, `${e} ${year}`)));
      }
      const r = b.getBoundingClientRect();
      menu.showAtPosition({ x: r.left, y: r.bottom });
    });
  }

  /** What is not in the library yet: download it, read it without saving it (readPub hook) or open it on the website. */
  offerRemote(el, x, download, category = '') {
    const menu = new Menu();
    // Not a Bible: the reader reads the chapters from the vault
    if (category !== 'bibbie' && this.plugin.has('readPub')) menu.addItem((i) => i.setTitle(t('Read without downloading')).setIcon('book-open').onClick(() => this.getRemote(el, x, true)));
    menu.addItem((i) => i.setTitle(t('Download')).setIcon('download').onClick(download));
    menu.addItem((i) => i.setTitle(t('Open on jw.org')).setIcon('external-link').onClick(() => window.open(jwPubUrl(this.plugin.settings, x.symbol, x.issue))));
    const r = el.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom });
  }

  /** Downloads (or, with read, opens without saving) a publication or an issue from the catalog and goes to its page. */
  async getRemote(el, x, read = false) {
    if (el.hasClass('is-busy')) return;
    el.addClass('is-busy');
    const n = new Notice(t('Searching…'), 0);
    const from = this.renderToken;
    try {
      const say = (m) => n.setMessage(m);
      let to = null;
      if (read) to = await this.plugin.readPub(x.symbol, x.issue || '', say);
      else if (await this.plugin.downloadPub(x.symbol, x.issue || '', say)) {
        this.lib.closeTemp(); // now it really is there
        await this.lib.ensureLoaded();
        const p = this.lib.pubs.find((q) => q.symbol.toLowerCase() === x.symbol.toLowerCase());
        const iss = p && x.issue && (p.issues || []).find((i) => String(i.key).startsWith(x.issue) || x.issue.startsWith(String(i.key)));
        to = p ? (iss ? { mode: 'issue', sym: p.symbol, issue: iss.key } : { mode: 'pub', sym: p.symbol }) : { mode: 'home' };
      }
      if (!to) throw new Error(t('“{sym}” isn’t available: check the symbol, or the issue isn’t out yet.', { sym: x.title }));
      // Meanwhile the user went elsewhere: don't switch page under their hands
      if (!read || from === this.renderToken) this.navigate(to);
      else new Notice(t('“{sym}” is ready to read.', { sym: x.title }));
    } catch (e) {
      if (!(e && e.cancelled)) new Notice(e.message || String(e));
    } finally {
      n.hide();
      el.removeClass('is-busy');
    }
  }

  askRemove(p, issue) {
    new RemovePubModal(this.app, issue ? `${p.title} · ${issueLabel(issue)}` : p.title, async () => {
      await this.lib.remove(p.symbol, issue);
      new Notice(t('Removed: {name}', { name: issue ? issueLabel(issue) : p.title }));
      this.navigate(issue && this.lib.bySym.has(p.symbol) ? { mode: 'pub', sym: p.symbol } : { mode: 'home' }, { push: false });
    }).open();
  }

  /** Catalog publication not yet downloaded: drawn cover, tap = download it (preferred format, then the others) or open it on jw.org. */
  remoteTile(grid, x, category) {
    const tile = grid.createDiv({ cls: `lmp-lib-tile is-remote cat-lib-${category}`, attr: { role: 'button', tabindex: '0', 'aria-haspopup': 'menu', 'aria-label': [x.title, x.meta, t('Not downloaded')].filter(Boolean).join(' · ') } });
    const art = tile.createDiv('lmp-lib-cover');
    this.fakeCover(art, x);
    setIcon(art.createDiv('lmp-lib-latest-get'), 'download');
    tile.createDiv({ cls: 'lmp-lib-tile-title', text: x.title });
    tile.createDiv({ cls: 'lmp-lib-tile-meta', text: x.meta ? `${t('Not downloaded')} · ${x.meta}` : t('Not downloaded') });
    const choose = () => this.offerRemote(tile, x, () => this.getRemote(tile, x), category);
    tile.addEventListener('click', choose);
    tile.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), choose()));
  }

  /* ---------------- week ---------------- */

  /** Home: the week in a card (reading, midweek with the written answers, Watchtower). */
  weekHomeCard(parent) {
    renderWeekCard(this.plugin, parent, (st) => this.navigate(st));
  }

  /** The week's program: Bible reading, midweek meeting (with the answers), study article. */
  async renderWeek(token) {
    const today = mondayOf(new Date());
    const k = this.state.week || today;
    const wt = (await this.lib.studyArticles()).get(k);
    if (token !== this.renderToken) return;
    const wrap = this.mainEl.createDiv('lmp-lib-page lmp-week');
    const nav = wrap.createDiv('lmp-week-nav');
    const shift = (n) => {
      const d = new Date(`${k}T12:00:00`);
      d.setDate(d.getDate() + 7 * n);
      this.navigate({ mode: 'week', week: isoDate(d) }, { push: false });
    };
    const navBtn = (icon, label, fn) => {
      const b = nav.createEl('button', { cls: 'clickable-icon lmp-week-arrow', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
    };
    navBtn('chevron-left', t('Previous week'), () => shift(-1));
    const head = nav.createDiv('lmp-week-head');
    head.createEl('h2', { text: weekLabel(k) });
    if (k !== today) {
      const back = head.createEl('button', { cls: 'lmp-small-btn', text: t('Back to this week') });
      back.addEventListener('click', () => this.navigate({ mode: 'week' }, { push: false }));
    } else head.createDiv({ cls: 'lmp-week-now', text: t('This week') });
    navBtn('chevron-right', t('Next week'), () => shift(1));

    // First the short things (reading, study article), then the full program.
    const readingEl = wrap.createDiv();
    if (wt) this.weekStudyCard(wrap, wt);
    await this.weekMeeting(readingEl, wrap.createDiv(), k, token);
  }

  async weekMeeting(readingEl, el, k, token) {
    const status = el.createDiv({ cls: 'lmp-empty', text: t('Loading the schedule…') });
    const [res, base] = await Promise.all([this.plugin.meetingWeek(k).catch((e) => ({ error: e })), this.plugin.baseAnswers()]);
    if (token !== this.renderToken) return;
    status.remove();
    if (!res || res.error) {
      const box = el.createDiv('lmp-week-card');
      box.createEl('h3', { text: t('Midweek meeting') });
      box.createDiv({
        cls: 'lmp-empty',
        text:
          !res || /non disponibile per|not available for/.test(res.error.message)
            ? t('Schedule not available for this week.')
            : t('Schedule not available ({msg}). If you’re offline, try again when you’re connected.', { msg: res.error.message }),
      });
      return;
    }
    const { id, items } = res;
    const d = this.lib.byDocId.get(id);
    const bible = this.plugin.bible;
    const refOf = (seg) => refFromCodes(seg[1], seg[2] || undefined);
    // Bible reading: the title with the link to the chapters (e.g. "GEREMIA 49-50")
    const ri = items.findIndex((x) => x.k === 'h2' && !x.s && x.x.some((t) => Array.isArray(t)));
    if (ri >= 0) {
      const box = readingEl.createDiv('lmp-week-card lmp-week-reading');
      box.createEl('h3', { text: t('Bible reading') });
      const link = items[ri].x.find((t) => Array.isArray(t));
      const a = parseCode(link[1]);
      const b = parseCode(link[2] || link[1]);
      const chips = box.createDiv('lmp-week-chips');
      for (let c = a.chapter; a.book === b.book && c <= b.chapter; c++) {
        const ref = { book: a.book, chapter: c };
        const chip = chips.createEl('button', { cls: 'lmp-week-chip', text: bible.refLabel(ref) });
        chip.addEventListener('click', () => this.plugin.openReader(ref));
      }
      if (!chips.childElementCount) chips.createEl('button', { cls: 'lmp-week-chip', text: link[0] }).addEventListener('click', () => this.plugin.openReader(refOf(link)));
    }
    const box = el.createDiv('lmp-week-card lmp-week-meeting');
    box.createEl('h3', { text: t('Midweek meeting') });
    const body = box.createDiv('lmp-week-body');
    const lines = [];
    for (const [i, it] of items.entries()) {
      if (i === ri || it.k === 'h1') continue;
      if (it.k === 'img') {
        this.weekFigure(body, it);
        continue;
      }
      if (it.k === 'f') {
        for (const tag of it.f) {
          const ta = body.appendChild(this.plugin.answerBox(id, tag, t('Your answer'), base));
          this.aiField(ta, () => this.weekAiCtx(items, i, k));
        }
        continue;
      }
      // "(10 min)" on its own: next to the part's title; at the start of a paragraph: in grey.
      const min = typeof it.x[0] === 'string' && /^\((\d+)\s+min\)\s*/.exec(it.x[0]);
      const prev = body.lastElementChild;
      if (min && it.k === 'p' && it.x.length === 1 && min[0].length === it.x[0].length && prev && prev.hasClass('lmp-week-part')) {
        prev.createSpan({ cls: 'lmp-week-min', text: `${min[1]} min` });
        continue;
      }
      const cls = it.k === 'h2' ? `lmp-week-sec is-${it.s || 'plain'}` : it.k === 'h3' ? `lmp-week-part is-${it.s || 'plain'}${it.song ? ' is-song' : ''}` : 'lmp-week-p';
      const line = body.createDiv(cls);
      lines.push([line, it.x.map((seg) => (typeof seg === 'string' ? seg : Array.isArray(seg) ? seg[0] : seg.t)).join('')]);
      if (it.song) setIcon(line.createSpan('lmp-week-song'), 'music');
      for (const [si, seg] of it.x.entries()) {
        if (typeof seg === 'string') {
          if (si === 0 && min && it.k === 'p') {
            line.createSpan({ cls: 'lmp-week-min', text: `${min[1]} min` });
            line.appendText(` ${seg.slice(min[0].length)}`);
          } else line.appendText(seg);
          continue;
        }
        const a = line.createEl('a', { cls: 'lmp-week-ref', text: Array.isArray(seg) ? seg[0] : seg.t, href: '#' });
        if (seg.url) this.urlButtons(line, seg.url);
        a.addEventListener('click', (evt) => {
          evt.preventDefault();
          if (seg.url) return window.open(seg.url);
          // Scripture: the popup with the text (Lampada, JW Library®), as in documents.
          if (Array.isArray(seg)) {
            body.querySelectorAll('.lmp-week-verse').forEach((e) => e.remove());
            return this.plugin.showHover({ kind: 'jw', ref: refOf(seg), el: a, pinned: true });
          }
          const doc = !Array.isArray(seg) && this.lib.byDocId.get(seg.doc);
          // Publication that is not in the vault (songs, brochures…): on the website, from the document number.
          if (!Array.isArray(seg) && !doc && !seg.ex) return window.open(`https://www.jw.org/finder?wtlocale=${this.plugin.settings.bibleLang || 'I'}&docid=${seg.doc}`);
          const key = `${seg.doc || seg.t}:${seg.a}`;
          const open = line.nextElementSibling && line.nextElementSibling.dataset.code === key;
          body.querySelectorAll('.lmp-week-verse').forEach((e) => e.remove());
          if (open) return;
          const card = createDiv({ cls: 'lmp-ref lmp-week-verse' });
          card.dataset.code = key;
          line.after(card);
          if (doc) this.weekPubCard(card, doc, seg);
          else if (seg.ex) {
            // Quoted text taken from the EPUB
            card.createDiv({ cls: 'lmp-ref-label', text: seg.t });
            for (const t of seg.ex) card.createDiv({ cls: 'lmp-ref-text', text: t });
          }
        });
      }
    }
    if (d) {
      this.weekParLinks(body, d, lines);
      const b = box.createEl('button', { cls: 'lmp-small-btn', text: t('Open in the library') });
      b.addEventListener('click', () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id }));
    }
  }

  /**
   * Program lines → paragraphs of the Guide in the vault (same text, without links and punctuation). When a line is tapped, as
   * in documents: it gets colored and the study panel button appears, which opens the Guide at that paragraph with the panel.
   */
  async weekParLinks(body, d, lines) {
    const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    const md = f ? await readFile(this.app, f).catch(() => '') : '';
    const key = (s) => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\]\([^)]*\)/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 80);
    const pids = new Map();
    for (const m of md.matchAll(/^(.+?)\s\^p(\d+)\s*$/gm)) {
      const k = key(m[1]);
      if (k && !pids.has(k)) pids.set(k, +m[2]);
    }
    for (const [line, text] of lines) {
      const pid = pids.get(key(text));
      if (pid == null) continue;
      line.dataset.pid = String(pid);
      line.addClass('is-par');
    }
    body.addEventListener('click', (evt) => {
      const el = evt.target;
      if (!(el instanceof HTMLElement) || el.closest('a, .lmp-url-btn, textarea, button, .lmp-week-verse')) return;
      const line = el.closest('.is-par');
      const sel = window.getSelection();
      this.hideParOffer();
      if (!line || this.pickedPar === line || (sel && !sel.isCollapsed)) return this.pickPar(null);
      const par = +line.dataset.pid;
      this.offerParPane(line, par, () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id, par }));
    });
  }

  /** Extension icons next to a link (urlButton hook, e.g. the transcript of a video); after run() it is redrawn. */
  urlButtons(parent, url) {
    for (const p of this.plugin.providers) {
      const b = typeof p.urlButton === 'function' && p.urlButton(url);
      if (!b) continue;
      const el = parent.createSpan({ cls: 'clickable-icon lmp-url-btn', attr: { 'aria-label': b.label, role: 'button', tabindex: '0' } });
      setIcon(el, b.icon);
      el.addEventListener('click', async () => {
        if (el.hasClass('is-busy')) return;
        el.addClass('is-busy');
        try {
          if (await b.run()) this.navigate({ ...this.state }, { push: false });
        } catch (e) {
          new Notice(`${b.label}: ${e.message || e}`);
        } finally {
          el.removeClass('is-busy');
        }
      });
    }
  }

  /** Program image with caption and alt text (without a file in the vault: only the texts). */
  weekFigure(el, it) {
    const f = linkDest(this.app, it.file, '');
    if (!f && !it.alt && !it.cap) return;
    const fig = el.createEl('figure', { cls: 'lmp-week-figure' });
    if (f) {
      fig.createEl('img', { attr: { src: fileSrc(this.app, f), alt: it.alt || '', loading: 'lazy' } });
    }
    if (it.cap) fig.createEl('figcaption', { cls: 'lmp-img-caption', text: it.cap });
    if (it.alt && it.alt !== it.cap) fig.createDiv({ cls: 'lmp-img-alt', text: it.alt, attr: { 'data-label': t('Image description') } });
  }

  /** Reference to a publication in the vault: the cited paragraphs (at most 4), tap to open it there. */
  async weekPubCard(card, d, seg) {
    card.createDiv({ cls: 'lmp-ref-label', text: `${d.pub.title}${d.issue && d.issue !== 'altro' ? ` · ${issueLabel(d.issue)}` : ''} — ${d.title}` });
    const pars = [];
    for (let p = seg.a; p && p <= seg.b && pars.length < 4; p++) pars.push(p);
    card.addEventListener('click', () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id, par: seg.a || undefined }));
    if (!pars.length) {
      card.createDiv({ cls: 'lmp-ref-text', text: t('Tap to open.') });
      return;
    }
    let found = false;
    for (const p of pars) {
      const txt = card.createDiv('lmp-ref-text');
      if (await fillPar(this.plugin, txt, d, p)) found = true;
      else txt.remove();
    }
    if (!found) card.createDiv({ cls: 'lmp-ref-text', text: t('Tap to open.') });
    if (seg.b - seg.a + 1 > pars.length) card.createDiv({ cls: 'lmp-ref-text lmp-week-more', text: t('Continue in the publication…') });
  }

  weekStudyCard(el, d) {
    const box = el.createDiv('lmp-week-card lmp-week-study');
    box.createEl('h3', { text: t('Watchtower Study') });
    const row = box.createDiv({ cls: 'lmp-week-article', attr: { role: 'button', tabindex: '0' } });
    row.createDiv({ cls: 'lmp-week-article-title', text: d.title });
    row.createDiv({ cls: 'lmp-week-article-sub', text: `${t('The Watchtower')} · ${issueLabel(d.issue)}` });
    const go = () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id });
    row.addEventListener('click', go);
    row.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  }

  pubTile(grid, p) {
    const tile = grid.createDiv({ cls: `lmp-lib-tile cat-lib-${p.category}` });
    const cover = this.lib.pubCover(p);
    const art = tile.createDiv('lmp-lib-cover');
    if (cover) {
      const img = art.createEl('img', { attr: { crossorigin: 'anonymous', loading: 'lazy', alt: '' } });
      // some covers are one plain color, without a title: it is written on them
      img.addEventListener('load', () => { if (isPlain(img)) art.createDiv({ cls: 'lmp-lib-plain-title', text: p.title }); }, { once: true });
      // where the address does not allow reading the pixels, the plain image
      img.addEventListener('error', () => { img.removeAttribute('crossorigin'); img.src = fileSrc(this.app, cover); }, { once: true });
      img.src = fileSrc(this.app, cover);
    } else this.fakeCover(art, p);
    tile.createDiv({ cls: 'lmp-lib-tile-title', text: p.title });
    tile.createDiv({ cls: 'lmp-lib-tile-meta', text: p.issues ? t('{n} issues', { n: p.issues.length }) : p.docs.length === 1 ? t('1 document') : t('{n} documents', { n: p.docs.length }) });
    tile.addEventListener('click', () => this.navigate({ mode: 'pub', sym: p.symbol }));
  }

  /** Drawn cover for publications without an image: title and symbol, in the category's color. */
  fakeCover(art, p, subtitle) {
    art.addClass('is-fake');
    art.createDiv({ cls: 'lmp-lib-fake-title', text: subtitle || p.title });
    art.createDiv({ cls: 'lmp-lib-fake-sym', text: p.symbol });
  }

  docRow(list, d, showPub) {
    const row = list.createDiv('lmp-lib-docrow');
    const num = row.createDiv('lmp-lib-docnum');
    const txt = row.createDiv('lmp-lib-docrow-text');
    if (showPub) txt.createDiv({ cls: 'lmp-lib-docrow-pub', text: `${d.pub.title}${d.issue && d.issue !== 'altro' ? ` · ${issueLabel(d.issue)}` : ''}` });
    const kind = txt.createDiv('lmp-lib-docrow-kind');
    txt.createDiv({ cls: 'lmp-lib-docrow-title', text: d.title });
    row.addEventListener('click', () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id }));
    const fill = (label) => {
      if (!label || !num.isConnected) return;
      num.setText(String(label.num));
      list.addClass('has-numbers');
      if (label.kind !== 'Capitolo') kind.setText(tLabel(label.kind));
    };
    if (d.label !== undefined) fill(d.label);
    else (this.pendingLabels = this.pendingLabels || []).push([d, fill]);
  }

  /** Reads the chapter numbers after drawing the list, a little at a time. */
  async fillLabels(token) {
    const queue = this.pendingLabels || [];
    this.pendingLabels = [];
    for (let i = 0; i < queue.length; i += 12) {
      if (token !== this.renderToken) return;
      await Promise.all(queue.slice(i, i + 12).map(([d, fill]) => this.lib.docLabel(d).then(fill)));
    }
  }

  /* ---------------- publication ---------------- */

  pubHeader(wrap, p, docs, subtitle, issue = '') {
    wrap.addClass(`cat-lib-${p.category}`); // the numbers of the list too take its color
    const head = wrap.createDiv({ cls: `lmp-lib-head cat-lib-${p.category}` });
    const cover = p.cover || this.lib.coverOf(docs) || this.lib.symCovers.get(p.symbol);
    const art = head.createDiv('lmp-lib-cover lmp-lib-cover-big');
    if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), alt: '' } });
    else this.fakeCover(art, p);
    const txt = head.createDiv();
    txt.createEl('h2', { text: p.title });
    txt.createDiv({ cls: 'lmp-lib-head-meta', text: subtitle });
    if (p.temp) return this.tempSource(txt.createDiv('lmp-lib-head-src'), p, issue);
    if (!(p.issues && !issue) && this.plugin.has('pubSource')) this.pubSource(txt.createDiv('lmp-lib-head-src'), p, issue, docs);
    pubLangButton(this.plugin, head, (evt) => this.pubLangMenu(evt, p, issue));
    const del = head.createEl('button', { cls: 'clickable-icon lmp-lib-del', attr: { 'aria-label': issue ? t('Remove this issue') : t('Remove the publication') } });
    setIcon(del, 'trash-2');
    del.addEventListener('click', () => this.askRemove(p, issue));
  }

  /** Publication opened without saving it: it says so, and it can be downloaded for real. */
  tempSource(el, p, issue) {
    el.createSpan({ text: t('Read only: not saved, it disappears when you close Obsidian.') });
    const b = el.createEl('button', { cls: 'mod-cta', text: t('Download') });
    b.addEventListener('click', () => this.getRemote(b, { symbol: p.symbol, issue, title: p.title }));
  }

  /** Languages (codes) in which this publication exists, besides the current one. */
  async pubLangsOf(p) {
    const cur = pubLang(this.plugin.settings);
    const others = pubLangs(this.plugin.settings).filter(([code]) => code !== cur);
    const there = await Promise.all(others.map(([code]) => hasInLang(this.plugin, code, ['', '.epub', '.wol'].map((x) => p.symbol + x))));
    return others.filter((_, i) => there[i]).map(([code]) => code);
  }

  /**
   * Publication language menu (each language is a separate library): ✓ the current one, the name if it is already there
   * (opens the same document, issue or publication), "Download in English" (EPUB from jw.org) if the Bible is there,
   * otherwise it switches to that language and the Bible is downloaded first. d: the open document, if any.
   */
  async pubLangMenu(evt, p, issue, d) {
    const menu = new Menu();
    await this.pubLangItemsOf(menu, p, issue, d);
    menu.showAtMouseEvent(evt);
  }

  /** Obsidian's "More options" with the native interface (shell.js onPaneMenu). */
  fillMenu(menu) {
    const st = this.state;
    const d = this.currentDoc();
    const p = !d && st.sym && this.lib.pubOf(st.sym, st.issue);
    const s = this.plugin.settings;
    if (d || p) menu.addItem((i) => i.setTitle(t('Share…')).setIcon('share-2').onClick(() => (d ? new ShareModal(this.app, d.title, docUrl(s, d.id)) : new ShareModal(this.app, this.getDisplayText(), jwPubUrl(s, p.symbol, st.issue || ''))).open()));
    menu.addItem((i) => i.setTitle(t('Text appearance…')).setIcon('type').onClick(() => new ReadingModal(this.plugin).open()));
  }

  /** Vertical bar (shell.js): Download, outside documents (there previous and next are needed). */
  railActions() {
    if (this.state.mode === 'doc') return [];
    return [['download', t('Download publications…'), () => new EpubImportModal(this.plugin).open()]];
  }

  /** The bar's Language button (shell.js): the same page in another language and, in a document, the side-by-side language. */
  async langItems(menu) {
    const st = this.state;
    const d = st.mode === 'doc' ? this.lib.byDocId.get(st.doc) : null;
    const p = d ? d.pub : st.sym ? this.lib.pubOf(st.sym, st.issue) : null;
    if (!p) return pubLangItems(this.plugin, menu);
    await this.pubLangItemsOf(menu, p, d ? (d.issue !== 'altro' ? d.issue : '') : st.issue || '', d);
    const have = d ? await this.pubLangsOf(p) : [];
    if (!have.length) return;
    menu.addSeparator();
    this.par2Items(menu, d, fileAt(this.app, `${d.pub.prefix}${d.rel}`), have);
  }

  /** Side-by-side languages of a document: only this one, put a language alongside, the mode, copy the highlights. */
  par2Items(menu, d, file, have, copy = true) {
    const par2 = this.plugin.ui.libPar2;
    const on = have.includes(par2);
    const mode = this.plugin.ui.libPar2Mode || 'cols';
    menu.addItem((it) => it.setTitle(t('This language only')).setChecked(!on).onClick(() => this.setPar2(null)));
    for (const code of have) menu.addItem((it) => it.setTitle(t('Alongside: {language}', { language: langName(code) })).setChecked(code === par2).onClick(() => this.setPar2(code)));
    menu.addSeparator();
    for (const [k, label, icon] of this.par2Modes())
      menu.addItem((it) => it.setTitle(label).setIcon(icon).setChecked(k === mode).onClick(() => {
        this.plugin.ui.libPar2Mode = k;
        this.setPar2(on ? par2 : have[0]);
      }));
    if (!copy) return;
    menu.addSeparator();
    menu.addItem((it) => it.setTitle(t('Copy highlights to another language…')).setIcon('languages').onClick(() => this.copyMarksToLang(d, file, have)));
  }

  par2Modes() {
    return [['cols', t('In columns'), 'columns-2'], ['below', t('Under each paragraph'), 'rows-2'], ['lines', t('Interlinear, sentence by sentence'), 'list']];
  }

  async pubLangItemsOf(menu, p, issue, d) {
    const cur = pubLang(this.plugin.settings);
    const langs = pubLangs(this.plugin.settings);
    const [have, bibles] = await Promise.all([this.pubLangsOf(p), Promise.all(langs.map(([code]) => hasBibleIn(this.plugin, code)))]);
    langs.forEach(([code, name], i) => {
      afterFavs(this.plugin, menu, i);
      menu.addItem((it) => {
        if (code === cur) return it.setTitle(name).setChecked(true);
        if (have.includes(code)) return it.setTitle(name).onClick(() => this.openInLang(code, p, issue, d));
        it.setTitle(bibles[i] ? t('Download in {language}', { language: name }) : t('Download in {language} (with the Bible)', { language: name }))
          .setIcon('download')
          .onClick(() => this.downloadInLang(code, name, p, issue, d));
      });
    });
    moreLangsItem(this.plugin, menu, (code) => code !== cur && this.downloadInLang(code, langName(code), p, issue, d));
  }

  /**
   * Switches to language code and opens the same page there. The document: same id (the id of JW documents is the same in all
   * languages), otherwise (EPUB, different ids) the one in the same position in the issue, if there are as many documents.
   */
  async openInLang(code, p, issue, d) {
    const listOf = (pub) => (issue ? (pub.issues || []).find((x) => x.key === issue)?.docs : pub.docs) || [];
    const oldList = listOf(p);
    await this.plugin.setPubLang(code);
    await this.lib.ensureLoaded();
    const np = this.lib.bySym.get(p.symbol);
    if (!np) return this.navigate({ mode: 'home' }, { push: false });
    const list = listOf(np);
    let target = issue && list.length ? { mode: 'issue', sym: np.symbol, issue } : { mode: 'pub', sym: np.symbol };
    if (d) {
      const same = this.lib.byDocId.get(d.id);
      const nd = same && same.pub === np ? same : list.length === oldList.length ? list[oldList.indexOf(d)] : null;
      if (nd) target = { mode: 'doc', doc: nd.id };
    }
    this.navigate(target, { push: false });
  }

  /**
   * Downloads the publication (or issue) in language code, and first that language's Bible if missing (needed for the
   * verses). From the publication: opens that language. From a document (d): you stay here, with the new language alongside.
   */
  async downloadInLang(code, name, p, issue, d) {
    const back = pubLang(this.plugin.settings);
    let done = false;
    try {
      // With another format you only know by downloading
      if (this.plugin.downloadFormat() === 'epub' && !(await epubInfo(code, p.symbol, issue || ''))) return new Notice(t('jw.org has no EPUB of this publication in {language}.', { language: name }));
      if (await hasBibleIn(this.plugin, code)) await this.plugin.setPubLang(code);
      else await downloadBible(this.plugin, code); // then it switches to that language by itself
      done = !!(await this.plugin.downloadPub(p.symbol, issue || '', () => {}, p.category));
      if (!done) new Notice(t('jw.org doesn’t have this publication in {language}.', { language: name }));
      if (done && !d) await this.plugin.openLibraryAt(issue ? { mode: 'issue', sym: p.symbol, issue } : { mode: 'pub', sym: p.symbol });
    } catch (e) {
      if (!e.cancelled) new Notice(`${t('Download in {language}', { language: name })}: ${e.message || e}`);
    } finally {
      if (d && (done || pubLang(this.plugin.settings) !== back)) {
        if (done) {
          this.plugin.ui.libPar2 = code;
          this.plugin.requestSave();
        }
        await this.plugin.setPubLang(back);
        await this.plugin.openLibraryAt({ mode: 'doc', sym: p.symbol, doc: d.id });
      }
    }
  }

  /** Where the publication (or issue) comes from, from the providers: { text, action?: { label, run } }. */
  async pubSource(el, p, issue, docs) {
    const r = await this.plugin.ask('pubSource', p, issue, docs).catch(() => null);
    if (!r) return el.remove();
    el.createSpan({ text: r.text });
    if (!r.action) return;
    const b = el.createEl('button', { cls: 'mod-cta', text: r.action.label });
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        if (await r.action.run()) this.navigate({ ...this.state }, { push: false });
      } catch (e) {
        if (!e.cancelled) new Notice(`${r.action.label}: ${e.message || e}`);
      } finally {
        b.disabled = false;
      }
    });
  }

  /** Issue of a periodical in the grid: cover, month, a line below (meta); tap = opens the issue. */
  issueTile(grid, p, iss, meta) {
    const tile = grid.createDiv(`lmp-lib-tile cat-lib-${p.category}`);
    const cover = this.lib.coverOf(iss.docs);
    const art = tile.createDiv('lmp-lib-cover');
    if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), loading: 'lazy', alt: '' } });
    else this.fakeCover(art, p, issueLabel(iss.key));
    tile.createDiv({ cls: 'lmp-lib-tile-title', text: issueLabel(iss.key) });
    tile.createDiv({ cls: 'lmp-lib-tile-meta', text: meta });
    tile.addEventListener('click', () => this.navigate({ mode: 'issue', sym: p.symbol, issue: iss.key }));
  }

  renderPub() {
    const p = this.lib.pubOf(this.state.sym, this.state.issue);
    if (!p) return this.renderHome();
    // A periodical has one page only, that of its category by years
    const cat = p.issues && !p.temp && this.lib.categories().find((c) => c.pubs.includes(p));
    if (cat && cat.pubs.every((x) => x.issues)) {
      this.state = { mode: 'cat', cat: cat.id };
      return this.renderCat();
    }
    const wrap = this.mainEl.createDiv('lmp-lib-page');
    if (p.issues) {
      this.pubHeader(wrap, p, p.issues[0].docs, t('{n} issues · {m} articles', { n: p.issues.length, m: p.docs.length }));
      let year = '';
      let grid = null;
      for (const iss of p.issues) {
        const y = iss.key.slice(0, 4);
        if (y !== year) {
          year = y;
          wrap.createEl('h4', { cls: 'lmp-section-title', text: /^\d{4}$/.test(y) ? y : t('Other') });
          grid = wrap.createDiv('lmp-lib-grid lmp-lib-grid-issues');
        }
        this.issueTile(grid, p, iss, t('{n} articles', { n: iss.docs.length }));
      }
      return;
    }
    this.pubHeader(wrap, p, p.docs, p.docs.length === 1 ? t('1 document') : t('{n} documents', { n: p.docs.length }));
    let docs = p.docs;
    // Very large works (e.g. Insight): alphabetical index
    if (docs.length > 300) {
      const letters = [...new Set(docs.map((d) => norm(d.title).replace(/[^a-z]/g, '').charAt(0).toUpperCase()).filter(Boolean))].sort();
      const bar = wrap.createDiv('lmp-lib-letters');
      const letter = this.state.letter || letters[0];
      for (const l of letters) {
        const b = bar.createEl('button', { cls: `lmp-lib-letter${l === letter ? ' is-active' : ''}`, text: l });
        b.addEventListener('click', () => this.navigate({ mode: 'pub', sym: p.symbol, letter: l }, { push: false }));
      }
      const filter = wrap.createEl('input', { type: 'search', cls: 'lmp-lib-search', attr: { placeholder: t('Search in {name}…', { name: p.title }) } });
      const list = wrap.createDiv('lmp-lib-doclist');
      const draw = () => {
        list.empty();
        const q = norm(filter.value).trim();
        const shown = q ? docs.filter((d) => norm(d.title).includes(q)).slice(0, 200) : docs.filter((d) => norm(d.title).replace(/[^a-z]/g, '').charAt(0).toUpperCase() === letter);
        for (const d of shown.sort((a, b) => compare(a.title, b.title))) this.docRow(list, d);
      };
      filter.addEventListener('input', draw);
      draw();
      return;
    }
    // With the publication's index (toc: document ids and groups { t, items }, as in JW Library®) the documents
    // follow its order and the groups have a title; those outside the index go at the end.
    const left = new Map(docs.map((d) => [d.id, d]));
    let list = null;
    const walk = (items) => {
      for (const it of items) {
        if (typeof it !== 'string') {
          wrap.createEl('h4', { cls: 'lmp-section-title', text: it.t });
          list = null;
          walk(it.items || []);
          list = null;
          continue;
        }
        const d = left.get(it);
        if (!d) continue;
        left.delete(it);
        this.docRow((list = list || wrap.createDiv('lmp-lib-doclist')), d);
      }
    };
    walk(p.toc || []);
    for (const d of docs) if (left.has(d.id)) this.docRow((list = list || wrap.createDiv('lmp-lib-doclist')), d);
  }

  renderIssue() {
    const p = this.lib.pubOf(this.state.sym, this.state.issue);
    const iss = p && p.issues && p.issues.find((i) => i.key === this.state.issue);
    if (!iss) return this.renderPub();
    const wrap = this.mainEl.createDiv('lmp-lib-page');
    this.pubHeader(wrap, p, iss.docs, `${issueLabel(iss.key)} · ${t('{n} articles', { n: iss.docs.length })}`, iss.key);
    const list = wrap.createDiv('lmp-lib-doclist');
    for (const d of iss.docs) this.docRow(list, d);
  }

  /* ---------------- document ---------------- */

  docSiblings(d) {
    if (d.issue && d.pub.issues) return (d.pub.issues.find((i) => i.key === d.issue) || { docs: [] }).docs;
    return d.pub.docs;
  }

  stepDoc(delta) {
    const d = this.state.mode === 'doc' && this.lib.byDocId.get(this.state.doc);
    if (!d) return;
    const list = this.docSiblings(d);
    const i = list.indexOf(d) + delta;
    if (i >= 0 && i < list.length) this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: list[i].id });
  }

  async renderDoc(token) {
    const d = this.lib.byDocId.get(this.state.doc);
    if (!d) return this.renderHome();
    const file = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    const wrap = this.mainEl.createDiv('lmp-lib-doc');
    if (d.pub.symbol === 'video') wrap.addClass('is-video');
    this.updatePubRef();
    const top = wrap.createDiv('lmp-lib-doc-top');
    const crumbs = top.createDiv('lmp-lib-crumbs');
    // Language: opens or downloads the document in another language; side-by-side languages only if it is already there in another one.
    this.pubLangsOf(d.pub).then((have) => {
      if (token !== this.renderToken) return;
      pubLangButton(this.plugin, top, (evt) => this.pubLangMenu(evt, d.pub, d.issue !== 'altro' ? d.issue : '', d));
      if (!have.length) return;
      const par2 = this.plugin.ui.libPar2;
      const on = have.includes(par2);
      const mode = this.plugin.ui.libPar2Mode || 'cols';
      const MODES = this.par2Modes();
      // Pill like «IT», with the mode's icon; when on it shows the two languages («IT · EN»).
      const code = (c) => (JW_LANGS[c] || c).toUpperCase();
      const b = top.createEl('button', { cls: 'lmp-lang-btn lmp-par2-btn', attr: { 'aria-label': on ? t('Languages side by side: {language}', { language: langName(par2) }) : t('Show another language alongside') } });
      b.toggleClass('is-active', on);
      setIcon(b.createSpan('lmp-lang-btn-icon'), (MODES.find(([k]) => k === mode) || MODES[0])[2]);
      if (on) b.createSpan({ text: `${code(pubLang(this.plugin.settings))} · ${code(par2)}` });
      b.addEventListener('click', (evt) => {
        const menu = new Menu();
        // with the native interface copying the highlights is in the bar's Language button
        this.par2Items(menu, d, file, have, !nativeShell(this));
        menu.showAtMouseEvent(evt);
      });
    });
    const pubLink = crumbs.createSpan({ cls: 'lmp-lib-crumb', text: d.pub.title });
    pubLink.addEventListener('click', () => this.navigate({ mode: 'pub', sym: d.pub.symbol }));
    if (d.issue && d.issue !== 'altro') {
      crumbs.appendText(' › ');
      const il = crumbs.createSpan({ cls: 'lmp-lib-crumb', text: issueLabel(d.issue) });
      il.addEventListener('click', () => this.navigate({ mode: 'issue', sym: d.pub.symbol, issue: d.issue }));
    }
    if (!file) {
      wrap.createDiv({ cls: 'lmp-empty', text: t('Document file not found.') });
      return;
    }
    const text = await readFile(this.app, file);
    if (token !== this.renderToken) return;
    let body = stripFrontmatter(text)
      .replace(/<!--[\s\S]*?-->/g, '')
      // paragraph codes (^p12): they are not read, but they mark the paragraph for highlights
      .replace(/[ \t]+\^p(\d+)[ \t]*$/gm, ' <span class="lmp-pid lmp-pid-$1"></span>')
      .replace(/[ \t]+\^[\w-]+[ \t]*$/gm, '');
    // Pages of the printed edition (drawings of the whole page, sheet music): not among the text, but behind their button.
    const pages = printPages(body);
    body = pages.body;
    if (pages.files.length) this.printButton(d, wrap, top, pages.files, file, !pages.hasText);
    const label = findDocLabel(body);
    if (label) {
      const lines = body.split('\n');
      lines.splice(label.line, 1);
      body = lines.join('\n');
      wrap.createDiv({ cls: 'lmp-lib-doc-kicker', text: `${tLabel(label.kind)} ${label.num}` });
    }
    const titleEl = wrap.createEl('h1', { cls: 'lmp-lib-doc-title', text: d.title });
    // We show the title ourselves: remove the document's first heading if it is the same.
    // In the file it has no paragraph code: it is the one after the previous paragraph (needed for highlights).
    const key = nameKey(d.title).slice(0, 24);
    body = body.replace(/^#{1,2}\s+(.+)$/m, (h, t, at) => {
      if (!nameKey(t).startsWith(key)) return h;
      const before = [...body.slice(0, at).matchAll(/lmp-pid-(\d+)/g)].map((x) => +x[1]);
      const pid = before.length ? Math.max(...before) + 1 : 1;
      const own = /lmp-pid-(\d+)/.exec(t);
      const plain = t.replace(/<span class="lmp-pid[^>]*><\/span>/, '').replace(/[*_]/g, '').trim();
      if (own || !body.includes(`lmp-pid-${pid}"`)) {
        titleEl.setText(plain || d.title);
        titleEl.appendChild(createSpan({ cls: `lmp-pid lmp-pid-${own ? own[1] : pid}` }));
        this.titlePidEl = titleEl;
      }
      return '';
    });
    const content = wrap.createDiv('lmp-lib-doc-body markdown-rendered');
    content.dataset.sourcePath = file.path;
    await renderMd(this.app, body, content, file.path, this.comp);
    if (token !== this.renderToken) return;
    if (d.pub.symbol === 'rsg') foldSections(content, () => this.pager && this.pager.layout());
    else markBoxes(content, t('Box'));
    this.docBody = wrap;
    this.docWrap = wrap;
    window.setTimeout(() => token === this.renderToken && this.updatePubRef(), 400);
    this.wrapDocWords(wrap);
    this.applyDocMarks();
    this.renderImageText(d, file, content, token);
    // Without waiting: the fields may come from an extension.
    this.renderAnswerFields(d, wrap, token);
    this.renderParallel(d, wrap, token);
    await this.renderDocNotes();
    if (token !== this.renderToken) return;
    const nav = wrap.createDiv('lmp-chapter-nav');
    const sib = this.docSiblings(d);
    const i = sib.indexOf(d);
    const navBtn = (doc, icon, after) => {
      const b = nav.createEl('button', { cls: 'lmp-nav-btn' });
      if (!doc) return b.addClass('is-hidden');
      const ic = createSpan();
      setIcon(ic, icon);
      if (!after) b.appendChild(ic);
      b.createSpan({ text: doc.title.length > 40 ? `${doc.title.slice(0, 40)}…` : doc.title });
      if (after) b.appendChild(ic);
      b.addEventListener('click', () => this.navigate({ mode: 'doc', sym: doc.pub.symbol, doc: doc.id }));
    };
    navBtn(sib[i - 1], 'chevron-left', false);
    navBtn(sib[i + 1], 'chevron-right', true);
    if (!(this.inShell && this.inShell.preloading)) this.plugin.addRecent({ doc: d.id });
  }

  /** «Printed edition» button: switches between text and printed pages. The choice holds for the publication while the view is open. */
  printButton(d, wrap, top, files, file, only) {
    const b = top.createEl('button', { cls: 'lmp-lang-btn lmp-print-btn' });
    setIcon(b.createSpan('lmp-lang-btn-icon'), 'book-open');
    b.createSpan({ text: t('Printed edition') });
    let box = null, scroll = 0;
    const set = (on) => {
      wrap.toggleClass('is-print', on);
      b.toggleClass('is-active', on);
      b.setAttribute('aria-pressed', String(on));
      if (!on || box) return;
      box = createDiv('lmp-lib-doc-body lmp-print');
      top.after(box);
      renderMd(this.app, files.map((f) => `![[${f}]]`).join('\n\n'), box, file.path, this.comp).then(() => {
        for (const img of box.querySelectorAll('img')) {
          img.alt = t('Printed edition');
          img.addEventListener('load', () => this.pager.layout(null), { once: true });
        }
      });
    };
    b.addEventListener('click', () => {
      const on = !wrap.hasClass('is-print');
      const was = this.mainEl.scrollTop;
      this.printSym = on ? d.pub.symbol : null;
      set(on);
      this.pager.layout(null);
      this.mainEl.scrollTop = on ? 0 : scroll;
      scroll = was;
    });
    set(only || this.printSym === d.pub.symbol);
  }

  /**
   * The document's highlights in the same page of another language (same document, identical ^pN paragraphs):
   * window with language and mode. Words are counted as in the reader: each paragraph goes through renderMd and wrapDocWords.
   */
  copyMarksToLang(d, file, langs) {
    const marks = this.plugin.marksForDoc(d.id);
    if (!marks.length) return new Notice(t('There are no highlights in this document.'));
    const pids = new Set(marks.flatMap((m) => m.ranges.map((r) => r.v)));
    const parts = async (text, path) => {
      const out = new Map();
      for (const { pid, md } of paragraphsOf(stripFrontmatter(text))) {
        if (!pids.has(pid)) continue;
        const el = createDiv();
        const body = md.replace(/<!--[\s\S]*?-->/g, '').replace(/[ \t]+\^p(\d+)[ \t]*$/, ' <span class="lmp-pid lmp-pid-$1"></span>');
        await renderMd(this.app, body, el, path, this.comp);
        this.wrapDocWords(el);
        out.set(pid, [...el.querySelectorAll('.lmp-w, .lmp-sp')].map((x) => ({ w: x.hasClass('lmp-w'), s: x.textContent })));
      }
      return out;
    };
    new CopyMarksModal(this.plugin, {
      marks,
      where: { doc: String(d.id) },
      label: t('in this document'),
      langs,
      source: async () => parts(await readFile(this.app, file), file.path),
      target: async (code) => {
        const o = await this.docInLang(code, d).catch(() => null);
        const text = o && (await this.app.vault.adapter.read(o.path).catch(() => null));
        return text ? parts(text, o.path) : null;
      },
    }).open();
  }

  /** Language to put alongside documents (null = none): applies to all documents that have it. */
  setPar2(code) {
    this.plugin.ui.libPar2 = code;
    this.plugin.requestSave();
    this.navigate({ ...this.state }, { push: false });
  }

  /**
   * The same document in another language, from that language's indexes: same id (the same in all languages),
   * otherwise the same position among the publication's documents, if there are as many. { path, title } or null.
   */
  async docInLang(code, d) {
    const root = normalizePath(langRoot(this.plugin.settings, code));
    const pre = root && root !== '/' ? `${root}/` : '';
    const docs = [];
    for (const x of ['', '.epub', '.wol']) {
      const idx = await this.app.vault.adapter.read(`${pre}index/${d.pub.symbol}${x}.json`).then(JSON.parse, () => null);
      for (const [id, o] of Object.entries((idx && idx.docs) || {})) if (o && o.rel && !docs.some((y) => y.id === String(id))) docs.push({ ...o, id: String(id) });
    }
    const o = docs.find((y) => y.id === d.id) || (docs.length === d.pub.docs.length ? docs[d.pub.docs.indexOf(d)] : null);
    return o ? { path: `${pre}${o.rel}`, title: o.title || '' } : null;
  }

  /**
   * Side-by-side languages: after each paragraph (data-pid) the same paragraph in the other language (^pN the same in all
   * languages, as in JW Library). Wide: in two aligned columns; narrow or paged: below, smaller.
   */
  async renderParallel(d, wrap, token) {
    const code = this.plugin.ui.libPar2;
    if (!code || code === pubLang(this.plugin.settings)) return;
    const o = await this.docInLang(code, d).catch(() => null);
    // From disk: the hidden folders of the other languages are not listed (fileAt sees only the language in use).
    const text = o && (await this.app.vault.adapter.read(o.path).catch(() => null));
    if (token !== this.renderToken) return;
    if (!text) return; // not there in that language: only the usual text
    const file = { path: o.path };
    const pars = new Map(paragraphsOf(stripFrontmatter(text)).map((x) => [x.pid, x.md]));
    if (token !== this.renderToken || !pars.size) return;
    const mode = this.plugin.ui.libPar2Mode || 'cols';
    wrap.addClass('lmp-par2-on');
    wrap.addClass(`lmp-par2-${mode}`);
    const title = wrap.querySelector('.lmp-lib-doc-title');
    if (title && o.title) title.after(createDiv({ cls: 'lmp-par2 lmp-par2-title', text: o.title }));
    for (const block of wrap.querySelectorAll('.lmp-lib-doc-body [data-pid]')) {
      const md = pars.get(+block.dataset.pid);
      if (!md || isLabelBlock(block)) continue; // «La tua risposta»: the field stays right below
      const el = createDiv('lmp-par2');
      // Without the paragraph code and without the images, which are already in the main text.
      await renderMd(this.app, md.replace(/[ \t]+\^p\d+[ \t]*$/, '').replace(/!\[\[[^\]]*\]\]/g, ''), el, file.path, this.comp);
      if (token !== this.renderToken) return;
      // Interlinear: each sentence with its own below; if the sentences can't be matched reliably, the whole paragraph below.
      if (mode === 'lines' && interline(block, textOf(el))) continue;
      block.addClass('lmp-par2-src');
      block.after(el);
    }
    if (this.pager) this.pager.layout();
  }

  /**
   * Images: the line right below without a paragraph code is the caption and is shown as such; the alt text
   * (when known) goes below the caption, with the label «Image description».
   */
  async renderImageText(d, file, content, token) {
    const figs = [...content.querySelectorAll('.internal-embed[src]')]
      .filter((e) => /\.(png|jpe?g|gif|webp|avif)$/i.test(e.getAttribute('src')))
      .map((e) => {
        const block = e.closest('p') || e;
        const next = block.nextElementSibling;
        // wrapDocWords has already removed the codes (.lmp-pid) and put data-pid on the block.
        const cap = next && next.tagName === 'P' && !next.dataset.pid && !next.querySelector('[data-pid], .lmp-pid, .internal-embed') ? next : null;
        if (cap) cap.addClass('lmp-img-caption');
        return { e, block, cap };
      });
    // Lists with the number already in the text ("1. **1.** Domanda"): without the list number, otherwise you read "1. 1.".
    for (const ol of content.querySelectorAll('ol')) {
      const items = [...ol.children].filter((li) => li.tagName === 'LI');
      if (items.length && items.every((li, i) => +(/^(\d+)\.\s/.exec(li.innerText.trim()) || [])[1] === i + (ol.start || 1))) ol.addClass('lmp-ol-plain');
    }
    // Short label repeated right below ("Immagine A" twice in the exported file): one is enough.
    for (const p of content.querySelectorAll('p + p')) {
      const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
      const t = text(p);
      if (t && t.length < 40 && t === text(p.previousElementSibling)) p.addClass('lmp-dup-label');
    }
    if (!figs.length) return;
    const files = figs.map((f) => f.e.getAttribute('src').split('/').pop());
    const alts = await this.plugin.imageAlts(d, files, fileMeta(this.app, file)?.frontmatter?.source);
    if (token !== this.renderToken) return;
    for (const [i, { e, block, cap }] of figs.entries()) {
      const alt = alts[files[i]];
      if (!alt || (cap && norm(cap.textContent) === norm(alt))) continue;
      e.setAttribute('alt', alt);
      const img = e.querySelector('img');
      if (img) img.setAttribute('alt', alt);
      (cap || block).after(createDiv({ cls: 'lmp-img-alt', text: alt, attr: { 'data-label': t('Image description') } }));
    }
  }

  /**
   * Paragraphs numbered as in JW Library (data-pid) and words counted with the same rule,
   * so the backup's highlights fall on the right words. The paragraph number (<sup>) does not count.
   */
  wrapDocWords(root) {
    root.querySelectorAll('.lmp-pid').forEach((mk) => {
      const pid = /lmp-pid-(\d+)/.exec(mk.className);
      const block = mk.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, figcaption') || mk.parentElement;
      mk.remove();
      if (!pid || !block || block.dataset.pid) return;
      block.dataset.pid = pid[1];
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement.closest('sup, .lmp-w, .lmp-sp, img, svg') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      let n = 0;
      for (const node of nodes) {
        const frag = document.createDocumentFragment();
        // Footnote references left as text ("[^1]"): JW Library does not count them as words.
        for (const chunk of node.nodeValue.split(/(\[\^[^\]\s]+\])/)) {
          if (/^\[\^[^\]\s]+\]$/.test(chunk)) {
            frag.appendChild(createSpan({ cls: 'lmp-fn-ref', text: chunk }));
            continue;
          }
          for (const part of splitJwTokens(chunk)) {
            if (part.w) frag.appendChild(createSpan({ cls: 'lmp-w', text: part.s, attr: { 'data-t': String(n++) } }));
            else if (n > 0) frag.appendChild(createSpan({ cls: 'lmp-sp', text: part.s, attr: { 'data-a': String(n - 1) } }));
            else frag.appendChild(document.createTextNode(part.s));
          }
        }
        node.replaceWith(frag);
      }
    });
  }

  /** Where you are: the paragraph open in the panel, otherwise the first visible one. */
  herePlace() {
    const d = this.state.mode === 'doc' && this.lib.byDocId.get(this.state.doc);
    if (!d || !this.docWrap) return null;
    let par = this.panePar;
    if (par == null) {
      const top = this.mainEl.getBoundingClientRect().top;
      const b = [...this.docWrap.querySelectorAll('[data-pid]')].find((x) => x.getBoundingClientRect().bottom > top + 4);
      par = b ? +b.dataset.pid : undefined;
    }
    return { place: { doc: d.id, par }, label: d.title };
  }

  /** "La tua risposta" fields as in JW Library: the answer from the backup or the one written here, editable. */
  async renderAnswerFields(d, wrap, token) {
    const labels = [...wrap.querySelectorAll('[data-pid]')].filter((b) => isAnswer(b.textContent.trim()));
    if (!labels.length) return;
    const [fields, base] = await Promise.all([this.plugin.docAnswerFields(d), this.plugin.baseAnswers()]);
    if (token !== this.renderToken || !fields) return;
    for (const block of labels) {
      const label = block.textContent.trim();
      let after = block;
      const tas = [];
      for (const tag of fields[block.dataset.pid] || []) {
        const ta = this.plugin.answerBox(d.id, tag, label, base);
        after.after(ta);
        after = ta;
        tas.push(ta);
      }
      if (after === block) continue;
      block.addClass('lmp-answer-label');
      // Discreet light bulb inside each field: suggests a few comment ideas for the question.
      for (const ta of tas) this.aiField(ta, () => this.docAiCtx({ label: block }), undefined, this.answerRef(block));
    }
  }

  /** Light bulb inside an answer field: quick prompts, then the ideas below the field, with "Use" to put them there. */
  aiField(ta, getCtx, qpid, reference) {
    const wrap = createDiv('lmp-answer-wrap');
    ta.before(wrap);
    wrap.appendChild(ta);
    const btn = wrap.createEl('button', { cls: 'clickable-icon lmp-ai-btn', attr: { 'aria-label': t('Comment ideas') } });
    setIcon(btn, 'lightbulb');
    const place = (box) => {
      const old = wrap.nextElementSibling;
      if (old && old.hasClass('lmp-ai-box')) old.remove();
      wrap.after(box);
    };
    btn.addEventListener('click', (evt) =>
      aiMenu(this.plugin, evt, (preset) => this.runAi(preset, getCtx, { btn, ta, qpid, place }), {
        text: () => ta.value.trim(),
        run: (job) => showAnswerRework(this.plugin, job, { btn, ta, place, reference }),
      })
    );
  }

  /**
   * For the answer below `label`: the question and its paragraphs (the same ^pN in all languages) as text, in language
   * `code` (null = the one you are reading). Used when translating the answer so it uses the publication's words.
   */
  answerRef(label) {
    const blocks = [...this.docWrap.querySelectorAll('[data-pid]')];
    const q = blocks[blocks.indexOf(label) - 1];
    // As in docAiCtx: the question and the paragraphs up to the next question (a review question: only itself).
    const pids = q ? [+q.dataset.pid] : [];
    for (let j = blocks.indexOf(q) + 1; q && isQuestionBlock(q) && j < blocks.length && pids.length < 7; j++) {
      if (isQuestionBlock(blocks[j])) break;
      if (!isLabelBlock(blocks[j]) && blockText(blocks[j])) pids.push(+blocks[j].dataset.pid);
    }
    const d = this.currentDoc();
    return async (code) => {
      if (!pids.length) return null;
      if (!code || code === pubLang(this.plugin.settings)) return pids.map((pid) => blockText(blocks.find((b) => +b.dataset.pid === pid))).join('\n\n');
      const o = d && (await this.docInLang(code, d).catch(() => null));
      const text = o && (await this.app.vault.adapter.read(o.path).catch(() => null));
      if (!text) return null;
      const pars = new Map(paragraphsOf(stripFrontmatter(text)).map((x) => [x.pid, x.md]));
      return pids.map((pid) => pars.get(pid)).filter(Boolean).map((md) => mdText(md).replace(/\s+/g, ' ').trim()).join('\n\n') || null;
    };
  }

  /** Ideas on a paragraph (or on the selected text), in the paragraph panel. */
  aiOnParagraph(evt, pid, focus) {
    aiMenu(this.plugin, evt, (preset) => {
      if (this.paneMode !== 'par' || this.panePar !== pid) this.openParPane(pid);
      const f = this.docAiFocus(pid);
      this.runAi(preset, () => this.docAiCtx({ ...f, focus }), {
        ta: f.ta,
        qpid: pid,
        place: (box) => {
          if (this.paneAi && this.paneAi.box !== box) this.paneAi.box.remove();
          this.paneAi = { doc: this.state.doc, pid, box };
          const content = this.paneEl && this.paneEl.querySelector('.lmp-pane-content');
          if (content) content.prepend(box);
        },
      });
    });
  }

  /**
   * Question and paragraphs for any paragraph: if it is a question, the paragraphs that follow; otherwise the paragraph
   * itself and the question printed before it (if any), with its answer field for "Use".
   */
  docAiFocus(pid) {
    const blocks = [...this.docWrap.querySelectorAll('[data-pid]')];
    const i = blocks.findIndex((b) => +b.dataset.pid === pid);
    let q = null;
    for (let j = i; j >= 0 && j > i - 12; j--) {
      if (isQuestionBlock(blocks[j])) {
        q = blocks[j];
        break;
      }
      if (j < i && /^H[1-6]$/.test(blocks[j].tagName)) break;
    }
    const label = q && blocks[blocks.indexOf(q) + 1];
    const wrap = label && isLabelBlock(label) && label.nextElementSibling;
    const ta = wrap && wrap.hasClass && wrap.hasClass('lmp-answer-wrap') ? wrap.querySelector('textarea') : null;
    return { q, used: q === blocks[i] ? null : [blocks[i]], ta };
  }

  /**
   * Context for the ideas in a document. The model gets the whole article, the question and its paragraphs, the
   * cited scriptures with study notes, footnotes, marginal references and "Citato in", and your notes on the paragraphs.
   */
  async docAiCtx({ label, q, used, focus }) {
    const d = this.currentDoc();
    // Chosen paragraph (not a question): the comments are about it.
    const chosen = !label && Array.isArray(used) && used.length === 1;
    const blocks = [...this.docWrap.querySelectorAll('[data-pid]')];
    if (label) q = blocks[blocks.indexOf(label) - 1];
    // Review question ("Come rispondereste?", without a number): it concerns the whole article. Before, the other
    // questions of the box and the closing song ended up here as "paragraphs of the question".
    const review = !!(label && q && !isQuestionBlock(q));
    if (review) used = [];
    if (!used) {
      used = [];
      for (let j = blocks.indexOf(q) + 1; q && j < blocks.length && used.length < 6; j++) {
        if (isQuestionBlock(blocks[j])) break;
        if (!isLabelBlock(blocks[j]) && blockText(blocks[j])) used.push(blocks[j]);
      }
    }
    const sources = new SourceList();
    // Only the question and its paragraphs: with the whole article the model answered almost the same for every paragraph.
    // The whole article is needed for review questions, which summarize it (and for a document without questions or chosen paragraphs).
    const whole = review || !used.length;
    const mine = new Set([q, ...used]);
    const parIds = new Map();
    for (const b of blocks) {
      if (isLabelBlock(b) || !blockText(b) || (!whole && !mine.has(b))) continue;
      const id = sources.add(this.parLabel(+b.dataset.pid), blockText(b), { par: +b.dataset.pid });
      if (id) parIds.set(b, id);
    }
    // Images: alt text and caption, with the paragraph preceding them (tapping the source goes there).
    for (const el of this.docWrap.querySelectorAll('.lmp-img-alt, p.lmp-img-caption')) {
      const prev = blocks.filter((b) => b.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      if (!whole && !mine.has(prev)) continue;
      const pid = prev ? +prev.dataset.pid : null;
      const where = pid ? this.parLabel(pid) : t('Paragraph');
      sources.add(where === t('Paragraph') ? t('Image') : t('Image after {where}', { where }), blockText(el), pid ? { par: pid } : {});
    }
    const refs = new Map();
    for (const b of [q, ...used].filter(Boolean))
      for (const a of b.querySelectorAll('a[href*="bible="]')) {
        const codes = codesFromJwUrl(a.getAttribute('href'));
        const ref = codes && refFromCodes(codes[0], codes[1]);
        const lbl = ref && ref.chapter && this.plugin.bible.refLabel(ref);
        if (lbl && !refs.has(lbl)) refs.set(lbl, ref);
      }
    // The whole article (and the images) is the same for all the article's questions: it stays in cache (see aiChat).
    const shared = whole ? sources.items.length : 0;
    const about = [q, ...used].filter(Boolean).map(blockText).concat(focus || []).join(' ');
    await addScriptureSources(this.plugin, [...refs.values()], sources, d ? d.file : '', { about });
    const pids = new Set([q, ...used].filter(Boolean).map((b) => +b.dataset.pid));
    return {
      title: d ? d.title : '',
      question: q ? blockText(q) : '',
      review,
      chosen,
      shared,
      paragraphIds: used.map((b) => parIds.get(b)).filter(Boolean),
      focus: focus ? focus.replace(/\s+/g, ' ').trim().slice(0, 1500) : '',
      sources,
      notes: (this.docNotes || []).filter((x) => pids.has(x.pid)).map((x) => [x.n.title, x.n.content].filter((t) => t && t !== 'Nota').join(': ')).filter(Boolean),
      qpid: q ? +q.dataset.pid : null,
    };
  }

  /** Context for a field of the meeting Guide: the part of the program, the scriptures and the cited paragraphs. */
  async weekAiCtx(items, fi, k) {
    const segText = (s) => (typeof s === 'string' ? s : Array.isArray(s) ? s[0] : s.t);
    const part = [];
    for (let j = fi - 1; j >= 0 && part.length < 12; j--) {
      const it = items[j];
      if (it.k === 'f') continue;
      if (it.k === 'h1' || it.k === 'h2') break;
      part.unshift(it);
      if (it.k === 'h3') break;
    }
    // The question is the line right above the field (in "Gemme spirituali" there are two); the rest of the part is context.
    const last = part.filter((it) => it.k === 'p').pop();
    const q = last ? last.x.map(segText).join('').replace(/^\(\d+\s+min\)\s*/, '') : '';
    // "Quali gemme spirituali avete trovato?": the context is the week's Bible reading, not the program.
    if (/gemme spirituali|spiritual gems/i.test(q) && /lettura|reading/i.test(q)) {
      const reading = items.find((x) => x.k === 'h2' && !x.s && x.x.some((t) => Array.isArray(t)));
      const link = reading && reading.x.find((t) => Array.isArray(t));
      const ctx = link && (await this.readingAiCtx(link, q));
      if (ctx) return ctx;
    }
    const sources = new SourceList();
    const text = (it) => (it.k === 'img' ? [it.cap, it.alt].filter(Boolean).join(' — ') : it.x.map(segText).join(''));
    const label = (it) => (it.k === 'h3' ? t('Part of the schedule') : it.k === 'img' ? t('Image from the schedule') : t('Meeting Workbook'));
    const ids = part.map((it) => sources.add(label(it), text(it), {})).filter(Boolean);
    const refs = [];
    for (const it of part)
      for (const s of it.x || []) {
        if (Array.isArray(s)) {
          const ref = refFromCodes(s[1], s[2] || undefined);
          if (ref && ref.chapter) refs.push(ref);
          continue;
        }
        if (s && s.ex) sources.add(s.t, s.ex.join('\n'), {});
        const d = s && s.doc && this.lib.byDocId.get(s.doc);
        if (!d) continue;
        for (let p = s.a; p && p <= s.b && p < s.a + 6; p++) {
          const t = await this.lib.paragraphText(d, p).catch(() => '');
          if (t) sources.add(`«${d.title}» ¶${p}`, t, { cite: d.file, par: p });
        }
      }
    await addScriptureSources(this.plugin, refs, sources, '');
    return { title: t('Meeting Workbook, {week}', { week: weekLabel(k) }), question: q, paragraphIds: ids, sources, notes: [] };
  }

  /**
   * Spiritual gems: the chapters of the reading (cached, the same for every request of the week), then for each
   * verse study notes, footnotes, "Citato in" and marginal references, and your notes that cite the verses.
   * `link` is the reading's link in the program: [text, start code, end code].
   */
  async readingAiCtx(link, q) {
    const bible = this.plugin.bible;
    const a = parseCode(link[1]);
    const b = parseCode(link[2] || link[1]);
    if (a.book !== b.book) return null;
    const sources = new SourceList(400000);
    const ids = [];
    const refs = [];
    for (let c = a.chapter; c <= b.chapter && c < a.chapter + 8; c++) {
      const d = await bible.getChapter(a.book, c).catch(() => null);
      if (!d) continue;
      for (const v of [...d.verseLines.keys()].sort((x, y) => x - y)) {
        if ((c === a.chapter && a.verse && v < a.verse) || (c === b.chapter && b.verse && v > b.verse)) continue;
        const ref = { book: a.book, chapter: c, verse: v };
        const id = sources.add(bible.refLabel(ref), bible.verseText(d, v), { verse: ref });
        if (id) ids.push(id);
        refs.push(ref);
      }
    }
    if (!ids.length) return null;
    const shared = sources.items.length;
    const seen = new Set();
    for (const r of refs)
      for (const e of this.plugin.noteIndex ? this.plugin.noteIndex.lookup(r.book, r.chapter, r.verse) : []) {
        const key = `${e.path}:${e.line}`;
        if (seen.has(key) || seen.size >= 30) continue;
        seen.add(key);
        sources.add(t('My note “{name}” (cites {ref})', { name: e.path.split('/').pop().replace(/\.md$/, ''), ref: bible.refLabel(r) }), e.snippet, { note: e.path, line: e.line });
      }
    await addScriptureSources(this.plugin, refs, sources, '', { maxVerses: Infinity, citesFirst: true, maxMargin: 30, maxCites: 30 });
    return {
      title: t('Bible reading for the week: {ref}', { ref: `${bible.refLabel({ book: a.book, chapter: a.chapter })}${b.chapter !== a.chapter ? `-${b.chapter}` : ''}` }),
      question: `${q} ${t('(Each comment starts from a specific verse of the reading, named at the beginning, and adds a detail that makes it valuable: a study note, a marginal reference, or a publication that cites it. Three different verses.)')}`,
      paragraphIds: ids,
      sources,
      shared,
      notes: [],
    };
  }

  runAi(preset, getCtx, { btn, ta, qpid, place }) {
    return showAiSuggestions(this.plugin, preset, getCtx, {
      btn,
      ta,
      place,
      onSource: (t, ctx) => this.openCommentSource(t, qpid ?? ctx.qpid),
      onClose: (box) => {
        if (this.paneAi && this.paneAi.box === box) this.paneAi = null;
      },
    });
  }

  /** Source of an idea: article paragraph, verse (in the "dig deeper" panel) or cited publication. */
  openCommentSource(t, qpid) {
    if (!t) return;
    if (t.note) return this.app.workspace.openLinkText(t.note, '', true);
    if (t.verse && this.state.mode !== 'doc') return this.plugin.openReader(t.verse);
    if (t.par != null && !t.cite) return this.openParPane(t.par);
    if (t.verse) {
      if (qpid != null) this.openParPane(qpid);
      return this.goDeep(t.verse, true);
    }
    const doc = t.cite && this.plugin.library.byFile && this.plugin.library.byFile.get(t.cite);
    if (doc) this.navigate({ mode: 'doc', sym: doc.pub.symbol, doc: doc.id, par: t.par || undefined });
  }

  applyDocMarks() {
    const root = this.docBody;
    if (!root || this.state.mode !== 'doc') return;
    root.querySelectorAll('.lmp-w[data-hl], .lmp-sp[data-hl]').forEach((e) => {
      delete e.dataset.hl;
      delete e.dataset.mid;
    });
    const marks = this.plugin.marksForDoc(this.state.doc);
    if (!marks.length) return;
    const blocks = new Map();
    root.querySelectorAll('[data-pid]').forEach((b) => blocks.set(+b.dataset.pid, b));
    for (const m of marks) {
      for (const r of m.ranges) {
        const b = blocks.get(r.v);
        if (!b) continue;
        const end = r.e < 0 ? Infinity : r.e;
        b.querySelectorAll('.lmp-w, .lmp-sp').forEach((e) => {
          const w = e.hasClass('lmp-w');
          const t = w ? +e.dataset.t : +e.dataset.a;
          if (t >= r.s && (w ? t <= end : t < end)) {
            e.dataset.hl = m.color;
            e.dataset.mid = m.id;
          }
        });
      }
    }
  }

  /**
   * JW Library notes on the document, as in the app: a small square in the margin on the line where the
   * linked highlight begins (in its color), or at the start of the paragraph. Tapping it opens the
   * paragraph panel with the note. On the right, a mark on the paragraphs used as a source by SCRABB cards.
   */
  async renderDocNotes(quiet) {
    const wrap = this.docWrap;
    if (!wrap || !wrap.isConnected || this.state.mode !== 'doc') return;
    const doc = this.state.doc;
    const notes = await this.plugin.pubNotesFor(doc);
    if (this.state.doc !== doc || !wrap.isConnected) return;
    wrap.querySelectorAll('.lmp-doc-notes-btn').forEach((e) => e.remove());
    this.docNotes = [];
    const marks = new Map(this.plugin.marksForDoc(doc).map((m) => [m.id, m]));
    for (const n of notes) {
      const mark = n.mark ? marks.get(n.mark) : null;
      const par = n.par || (mark && mark.ranges[0] && mark.ranges[0].v) || null;
      const block = this.docBlock(par);
      const anchor = (mark && wrap.querySelector(`.lmp-w[data-mid="${mark.id}"]`)) || (block && block.querySelector('.lmp-w')) || block;
      this.docNotes.push({ n, mark, block, anchor, pid: block ? +block.dataset.pid : null });
    }
    if (notes.length) {
      const crumbs = wrap.querySelector('.lmp-lib-crumbs');
      if (crumbs) {
        const btn = crumbs.createSpan({ cls: 'lmp-doc-notes-btn', attr: { 'aria-label': t('All notes on the document') } });
        setIcon(btn.createSpan(), 'sticky-note');
        btn.createSpan({ text: notes.length === 1 ? t('1 note') : t('{n} notes', { n: notes.length }) });
        btn.addEventListener('click', () => this.openNotesPane());
      }
    }
    this.layoutDocNoteSquares();
    // quiet: the file changed by itself (or after a save already redrawn): an open form is not closed
    if (this.paneMode && !(quiet && this.paneEl && this.paneEl.querySelector('.lmp-note-form'))) this.renderLibPane();
  }

  /** Paragraph block; if it is missing in the exported file, the nearest one before it. */
  docBlock(par) {
    const wrap = this.docWrap;
    if (!wrap || par == null) return null;
    let block = wrap.querySelector(`[data-pid="${par}"]`);
    if (!block) {
      wrap.querySelectorAll('[data-pid]').forEach((b) => {
        const p = +b.dataset.pid;
        if (p < par && (!block || p > +block.dataset.pid)) block = b;
      });
    }
    return block;
  }

  currentDoc() {
    return this.state.mode === 'doc' ? this.lib.byDocId.get(this.state.doc) : null;
  }

  /**
   * Name of the paragraph as it is read on the page: "par. 3", "domanda 4", the title for subheadings.
   * (JW Library's internal number, ^p11, does not match the printed one.)
   */
  parLabel(pid) {
    const b = this.docWrap && this.docWrap.querySelector(`[data-pid="${pid}"]`);
    if (!b) return t('Paragraph');
    const sup = b.querySelector('sup');
    if (sup && /^\d+$/.test(sup.textContent.trim())) return t('par. {n}', { n: sup.textContent.trim() });
    const txt = ownBlock(b).textContent.replace(/\s+/g, ' ').trim();
    const q = /^(\d+(?:[-–]\d+)?)\.\s/.exec(txt);
    if (q) return t('question {n}', { n: q[1] });
    if (/^H[1-6]$/.test(b.tagName)) return txt.length > 40 ? `${txt.slice(0, 40)}…` : txt;
    return t('Paragraph');
  }

  /** SCRABB cards that use a paragraph of this document as a source. */
  docSources(par) {
    const d = this.currentDoc();
    const sc = this.plugin.scrabb;
    if (!d || !d.file || !sc || !sc.ready) return [];
    return sc.sourcesFor(d.file, par);
  }

  /** Small squares of the notes (left) and marks of the SCRABB cards (right), line by line. */
  layoutDocNoteSquares() {
    const wrap = this.docWrap;
    if (!wrap || !wrap.isConnected) return;
    wrap.querySelectorAll('.lmp-doc-note-margin, .lmp-doc-scrabb-margin').forEach((e) => e.remove());
    const base = wrap.getBoundingClientRect().top;
    const list = (this.docNotes || []).filter((x) => x.anchor && x.anchor.isConnected);
    if (list.length) {
      const margin = wrap.createDiv('lmp-doc-note-margin');
      const rows = new Map();
      for (const x of list) {
        const r = x.anchor.getClientRects()[0] || x.anchor.getBoundingClientRect();
        const key = Math.round((r.top - base) / 12);
        if (!rows.has(key)) rows.set(key, { top: r.top - base, h: r.height, items: [] });
        rows.get(key).items.push(x);
      }
      for (const row of rows.values()) {
        const many = row.items.length > 1;
        const size = many ? 15 : 12;
        const sq = margin.createDiv({ cls: `lmp-margin-square${many ? ' is-many' : ''}`, attr: { 'aria-label': row.items.map((x) => x.n.title).join(' · ') } });
        const colored = row.items.find((x) => x.mark);
        if (colored) sq.dataset.hl = colored.mark.color;
        if (many) sq.setText(String(row.items.length));
        if (this.paneMode === 'par' && row.items.some((x) => x.pid === this.panePar)) sq.addClass('is-open');
        sq.style.top = `${row.top + (row.h - size) / 2}px`;
        sq.addEventListener('click', () => row.items[0].pid != null && this.openParPane(row.items[0].pid));
      }
    }
    const byPar = new Map();
    for (const f of this.docSources()) {
      if (f.par == null) continue;
      if (!byPar.has(f.par)) byPar.set(f.par, []);
      byPar.get(f.par).push(f.e);
    }
    if (byPar.size) {
      const margin = wrap.createDiv('lmp-doc-scrabb-margin');
      for (const [par, ents] of byPar) {
        const block = wrap.querySelector(`[data-pid="${par}"]`);
        const first = block && (block.querySelector('.lmp-w') || block);
        if (!first) continue;
        const r = first.getClientRects()[0] || first.getBoundingClientRect();
        const ic = margin.createDiv({ cls: `lmp-doc-scrabb-mark scrabb-t-${ents[0].tipo}`, attr: { 'aria-label': ents.map((e) => e.name).join(' · ') } });
        setIcon(ic, SCRABB_TYPES[ents[0].tipo].icon);
        if (ents.length > 1) ic.createSpan({ cls: 'lmp-doc-scrabb-n', text: String(ents.length) });
        ic.style.top = `${r.top - base + (r.height - 16) / 2}px`;
        ic.addEventListener('click', () => this.openParPane(par));
      }
    }
  }

  /** Note linked to a highlight of the open document. */
  markNote(mid) {
    return mid ? (this.docNotes || []).find((x) => x.mark && x.mark.id === mid && x.pid != null) : null;
  }

  /* ---------- library side panel ---------- */

  /** Tap on a paragraph with the panel closed: the paragraph stays highlighted and for a few seconds the study panel icon appears. */
  offerParPane(block, pid, open = () => this.openParPane(pid)) {
    const btn = this.bodyEl.createEl('button', { cls: 'lmp-par-offer', attr: { 'aria-label': t('Open the study panel') } });
    setIcon(btn, Platform.isPhone ? 'panel-bottom-open' : 'panel-right-open');
    btn.addEventListener('click', () => {
      this.hideParOffer();
      open();
    });
    this.pickPar(block);
    this.parOffer = { btn, timer: window.setTimeout(() => this.hideParOffer(), 5000) };
  }

  hideParOffer() {
    const o = this.parOffer;
    if (!o) return;
    this.parOffer = null;
    window.clearTimeout(o.timer);
    o.btn.remove();
  }

  /** The tapped paragraph stays colored until you tap another one (or outside the paragraphs). */
  pickPar(block) {
    if (this.pickedPar && this.pickedPar !== block) this.pickedPar.removeClass('is-par-picked');
    this.pickedPar = block;
    if (block) block.addClass('is-par-picked');
  }

  /**
   * Opening or closing the panel changes the space for the text (narrower, or shorter pages): you stay at the same
   * point. When opening, the panel's paragraph stays visible above the bottom sheet.
   */
  keepPlace() {
    const main = this.mainEl;
    const anchor = this.pager.anchorEl();
    if (!anchor) return () => {};
    const dy = anchor.getBoundingClientRect().top - main.getBoundingClientRect().top;
    return () => {
      const par = this.paneMode === 'par' ? this.docBlock(this.panePar) : null;
      if (this.pager.on) return this.pager.layout(par || anchor);
      main.scrollTop += anchor.getBoundingClientRect().top - main.getBoundingClientRect().top - dy;
      if (!par) return;
      const top = main.getBoundingClientRect().top;
      const bottom = this.bodyEl.hasClass('is-narrow') ? this.paneEl.getBoundingClientRect().top : main.getBoundingClientRect().bottom;
      const r = par.getBoundingClientRect();
      if (r.top < top || r.top > bottom - 40) main.scrollTop += r.top - top - 12;
    };
  }

  /** Button of Obsidian's right sidebar (shell.js): the panel of the chosen or top paragraph, or closes it. */
  toggleStudyPane() {
    if (this.state.mode !== 'doc') return false;
    if (this.paneMode) return this.closeLibPane(), true;
    const el = this.pickedPar || this.pager.anchorEl();
    if (el && el.dataset.pid) this.openParPane(+el.dataset.pid);
    else this.openNotesPane();
    return true;
  }

  openParPane(pid) {
    this.hideParOffer();
    this.pickPar(null); // now the panel marks it
    this.paneMode = 'par';
    this.panePar = pid;
    this.paneDeep = [];
    this.renderLibPane();
  }

  openNotesPane() {
    this.paneMode = 'notes';
    this.panePar = null;
    this.renderLibPane();
  }

  closeLibPane() {
    this.paneMode = null;
    this.panePar = null;
    this.paneDeep = [];
    this.renderLibPane();
  }

  libSection(parent, title, count) {
    const det = parent.createEl('details', { cls: 'lmp-section' });
    det.open = true;
    const sum = det.createEl('summary', { text: title });
    if (count) sum.createSpan({ cls: 'lmp-badge', text: String(count) });
    return det.createDiv('lmp-section-body');
  }

  async renderLibPane() {
    const pane = this.paneEl;
    if (!pane) return;
    const token = (this.libPaneToken = (this.libPaneToken || 0) + 1);
    const d = this.currentDoc();
    const show = !!(d && this.paneMode);
    const restore = show !== this.bodyEl.hasClass('has-pane') && this.docWrap ? this.keepPlace() : null;
    this.bodyEl.toggleClass('has-pane', show);
    if (restore) restore();
    if (!show) this.bodyEl.removeClass('pane-expanded');
    if (this.docWrap) this.docWrap.querySelectorAll('.is-par-selected').forEach((b) => b.removeClass('is-par-selected'));
    pane.empty();
    if (!show) {
      this.layoutDocNoteSquares();
      return;
    }
    if (this.paneComp) this.removeChild(this.paneComp);
    this.paneComp = this.addChild(new Component());

    const handle = pane.createDiv({ cls: 'lmp-pane-handle', attr: { 'aria-label': t('Expand or shrink') } });
    handle.createDiv('lmp-pane-handle-bar');
    handle.addEventListener('click', () => this.bodyEl.toggleClass('pane-expanded', !this.bodyEl.hasClass('pane-expanded')));
    const header = pane.createDiv('lmp-pane-header');
    const iconBtn = (icon, label, fn) => {
      const b = header.createEl('button', { cls: 'clickable-icon lmp-pane-btn', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
      return b;
    };
    const content = createDiv('lmp-pane-content');

    if (this.paneMode === 'notes') {
      header.createDiv({ cls: 'lmp-pane-title', text: `${t('Notes')} · ${d.title}` });
      iconBtn('x', t('Close'), () => this.closeLibPane());
      pane.appendChild(content);
      const notes = (this.docNotes || []).slice().sort((a, b) => (a.pid ?? 1e9) - (b.pid ?? 1e9));
      if (!notes.length) content.createDiv({ cls: 'lmp-empty', text: t('No notes on this document.') });
      let last = undefined;
      let list = null;
      for (const x of notes) {
        if (x.pid !== last) {
          last = x.pid;
          const pl = x.pid != null ? this.parLabel(x.pid) : t('Document');
          const h = content.createDiv({ cls: 'lmp-cite-pub lmp-lib-pane-par', text: pl.charAt(0).toUpperCase() + pl.slice(1) });
          if (x.pid != null) h.addEventListener('click', () => this.openParPane(x.pid));
          list = content.createDiv('lmp-notes');
        }
        await this.renderDocNoteCard(list, x);
        if (token !== this.libPaneToken) return;
      }
      this.layoutDocNoteSquares();
      return;
    }

    if (this.paneDeep && this.paneDeep.length) return this.renderDeepVerse(pane, header, iconBtn, content, token);

    const pid = this.panePar;
    const block = this.docWrap && this.docWrap.querySelector(`[data-pid="${pid}"]`);
    if (block) block.addClass('is-par-selected');
    const pl = this.parLabel(pid);
    header.createDiv({ cls: 'lmp-pane-title', text: `${pl.charAt(0).toUpperCase()}${pl.slice(1)} · ${d.title}` });
    const pids = this.docWrap ? [...this.docWrap.querySelectorAll('[data-pid]')].map((b) => +b.dataset.pid) : [];
    const i = pids.indexOf(pid);
    iconBtn('chevron-up', t('Previous paragraph'), () => i > 0 && this.openParPane(pids[i - 1]));
    iconBtn('chevron-down', t('Next paragraph'), () => i >= 0 && i < pids.length - 1 && this.openParPane(pids[i + 1]));
    iconBtn('x', t('Close'), () => this.closeLibPane());

    // Actions: copy, link to SCRABB, open in JW Library
    const actions = pane.createDiv('lmp-actions');
    const tools = actions.createDiv('lmp-tools');
    const tool = (icon, label, fn) => {
      const b = tools.createEl('button', { cls: 'clickable-icon lmp-tool lmp-tool-labeled', attr: { 'aria-label': label } });
      setIcon(b.createSpan(), icon);
      b.createSpan({ cls: 'lmp-tool-text', text: label });
      b.addEventListener('click', fn);
    };
    const parText = () => (block ? blockText(block).replace(/^\d+\s+/, '') : '');
    tool('waypoints', t('Link to SCRABB'), () => this.linkToScrabb(pid, parText()));
    tool('copy', t('Copy'), async () => {
      await navigator.clipboard.writeText(parText());
      new Notice(t('Paragraph copied'));
    });
    tool('smartphone', 'JW Library®', () => window.open(`jwlibrary:///finder?docid=${d.id}&par=${pid}`));
    tool('share-2', t('Share…'), () => new ShareModal(this.app, d.title, docUrl(this.plugin.settings, d.id, pid)).open());
    tool('lightbulb', t('Ideas'), (evt) => this.aiOnParagraph(evt, pid));
    pane.appendChild(content);
    // Free questions to the AI about this paragraph (only with the OpenRouter key): the conversation is kept per paragraph.
    if ((this.plugin.settings.openrouterKey || '').trim()) {
      this.paneChats = this.paneChats || new Map();
      const key = `${this.state.doc}:${pid}`;
      if (!this.paneChats.has(key)) this.paneChats.set(key, { turns: [] });
      if (this.paneChats.size > 30) this.paneChats.delete(this.paneChats.keys().next().value);
      const ask = renderAskBox(this.plugin, () => this.docAiCtx({ ...this.docAiFocus(pid) }), this.paneChats.get(key), (t) => this.openCommentSource(t, pid));
      content.prepend(ask);
    }
    if (this.paneAi && this.paneAi.doc === this.state.doc && this.paneAi.pid === pid) content.prepend(this.paneAi.box);

    // Notes as in JW Library®: the imported ones and those written here, on any paragraph.
    const notes = (this.docNotes || []).filter((x) => x.pid === pid);
    const notesSec = this.libSection(content, paneLabel('Note'), notes.length);
    const noteList = notesSec.createDiv('lmp-notes');
    for (const x of notes) {
      await this.renderDocNoteCard(noteList, x);
      if (token !== this.libPaneToken) return;
    }
    const noteActions = notesSec.createDiv('lmp-note-actions');
    const newNote = (extra) => {
      noteActions.hide();
      this.docNoteForm(noteList, { tags: [], par: pid, ...extra }, pid, () => noteActions.show());
    };
    noteActions.createEl('button', { cls: 'mod-cta lmp-add-note', text: t('+ Add note') }).addEventListener('click', () => newNote());
    if (this.pendingNote && this.pendingNote.pid === pid) {
      const { title, mark } = this.pendingNote;
      this.pendingNote = null;
      newNote({ title, mark });
      notesSec.parentElement.scrollIntoView({ block: 'start' });
    }
    // SCRABB cards that use the paragraph as a source
    const fonti = this.docSources(pid);
    if (fonti.length) {
      const sec = this.libSection(content, t('SCRABB'), fonti.length);
      const chips = sec.createDiv('scrabb-chips');
      for (const { e } of fonti) {
        const chip = chips.createSpan({ cls: `scrabb-chip scrabb-t-${e.tipo}`, attr: { 'aria-label': tLabel(SCRABB_TYPES[e.tipo].label) } });
        chip.createSpan('scrabb-dot');
        chip.createSpan({ text: e.name });
        chip.addEventListener('click', () => this.plugin.showInScrabb(e.path));
      }
    }
    // Scriptures cited in the paragraph, with the text
    const refs = [];
    if (block) {
      for (const a of block.querySelectorAll('a')) {
        const href = a.getAttribute('href') || '';
        const codes = /bible=/.test(href) ? codesFromJwUrl(href) : null;
        let ref = codes ? refFromCodes(codes[0], codes[1]) : null;
        if (!ref && a.hasClass('internal-link')) ref = this.plugin.bible.refFromLinkpath((a.dataset.href || href).split('#')[0]);
        if (!ref || !ref.chapter) continue;
        const label = this.plugin.bible.refLabel(ref);
        if (!refs.some((r) => r.label === label)) refs.push({ ref, label });
      }
    }
    if (refs.length) {
      const sec = this.libSection(content, t('Scriptures'), refs.length);
      for (const r of refs) {
        const item = sec.createDiv('lmp-ref');
        item.createDiv({ cls: 'lmp-ref-label', text: r.label });
        const txt = item.createDiv({ cls: 'lmp-ref-text', text: '…' });
        this.plugin.bible.previewRef(r.ref, r.label).then((x) => (x ? fillVerses(this.plugin, txt, x.data, x.ref, x.verses) : txt.setText(''))).catch(() => txt.setText(''));
        // you go into the verse here in the panel (Approfondimenti and references), without leaving the publication
        item.addEventListener('click', () => this.goDeep(r.ref));
      }
    }
    // Other publications cited in the paragraph (cross-references of the library or of JW Library®)
    const pubs = block ? this.citedPubs(block) : [];
    if (pubs.length) {
      const sec = this.libSection(content, t('Publications'), pubs.length);
      for (const x of pubs) {
        const item = sec.createDiv('lmp-ref');
        item.createDiv({ cls: 'lmp-ref-label', text: x.label || (x.doc ? x.doc.title : '') });
        const txt = item.createDiv({ cls: 'lmp-ref-text' });
        if (!x.doc) txt.setText(t('Not in the library: opens in JW Library®.'));
        else {
          txt.setText(`${x.doc.pub.title} · ${x.doc.title}`);
          const r = await this.lib.citedIn(x.doc, x.pars, x.label);
          if (token !== this.libPaneToken) return;
          if (r.missing) {
            item.addClass('is-missing');
            txt.setText(t('The library only has an excerpt of “{title}”, without the cited part. Tap to open it on jw.org.', { title: x.doc.title.replace(/^[“"«]+|[”"»]+$/g, '') }));
          } else if (r.pars.length) {
            const p = await fillPar(this.plugin, txt, x.doc, r.pars[0], { max: 240 });
            if (token !== this.libPaneToken) return;
            // long quote (or of several paragraphs): the rest here, without opening the publication
            if (p && (p.length > 240 || r.pars.length > 1)) {
              const more = item.createEl('button', { cls: 'lmp-ref-more', text: t('Read more') });
              more.addEventListener('click', async (evt) => {
                evt.stopPropagation();
                more.remove();
                txt.empty();
                for (const n of r.pars) await fillPar(this.plugin, txt.createDiv('lmp-cite-full'), x.doc, n);
              });
            }
          }
          Object.assign(x, { found: r.pars, missing: r.missing });
        }
        item.addEventListener('click', (evt) => {
          if (!x.doc) return window.open(x.href);
          if (x.missing) return window.open(jwFinderUrl(this.plugin.settings, x.doc.id, x.pars[0]));
          this.openCited(x.doc, x.found, '', evt);
        });
      }
    }
    if (!notes.length && !fonti.length && !refs.length && !pubs.length)
      content.createDiv({ cls: 'lmp-empty', text: t('No notes, cards, or scriptures on this paragraph. Select some text to highlight it or link it to a SCRABB card.') });
    this.layoutDocNoteSquares();
  }

  /**
   * A paragraph's links to other publications: library documents ([[file#^pN]] or jwlibrary:…docid=) with the
   * cited paragraphs, and JW Library® links to documents that are not there. No verses.
   */
  citedPubs(block) {
    const out = [];
    for (const a of block.querySelectorAll('a')) {
      const href = a.dataset.href || a.getAttribute('href') || '';
      if (/bible=/.test(href)) continue;
      const id = /^jwlibrary:.*[?&]docid=(\d+)/.exec(href);
      let doc = null;
      let pars = [];
      if (id) {
        doc = this.lib.byDocId.get(id[1]) || null;
        const p = /[?&]par=(\d+)/.exec(href);
        if (p) pars = [+p[1]];
      } else if (a.hasClass('internal-link')) {
        const link = href.split('#')[0];
        if (this.plugin.bible.refFromLinkpath(link)) continue;
        doc = this.lib.byFile.get(link.split('/').pop().replace(/\.md$/, ''));
        if (!doc) continue;
        pars = ownPars(href);
      } else continue;
      const key = doc ? `${doc.id}:${pars.join(',')}` : href;
      if (!out.some((x) => x.key === key)) out.push({ key, doc, pars, href, label: a.textContent.replace(/\s+/g, ' ').trim() });
    }
    return out;
  }

  /** Form to write or edit a note on paragraph pid (see noteForm in ui.js). */
  docNoteForm(list, initial, pid, onCancel, before) {
    const d = this.currentDoc();
    return noteForm(this.plugin, list, initial, {
      onCancel,
      before,
      onSave: async (note) => {
        await this.plugin.savePubNote(d, note);
        await this.renderDocNotes();
      },
      onDelete: async (note) => {
        if (note.file) await this.plugin.removeNoteBlock(note.file, note.guid);
        await this.renderDocNotes();
      },
    });
  }

  /** Highlighted text of a highlight of the open document. */
  docMarkText(m) {
    return [...(this.docWrap ? this.docWrap.querySelectorAll(`.lmp-w[data-mid="${m.id}"], .lmp-sp[data-mid="${m.id}"]`) : [])]
      .map((e) => e.textContent)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** As in the Bible: highlights the selection and opens a note on the paragraph with the highlighted text as title. */
  noteFromSelection() {
    const info = this.selInfo;
    if (!info || this.state.mode !== 'doc') return;
    const doc = this.state.doc;
    let mark = info.mark && this.plugin.marks.find((m) => m.id === info.mark);
    const known = mark && this.markNote(mark.id);
    if (!mark) {
      this.plugin.cutDocMarks(doc, info.ranges);
      mark = this.plugin.addDocMark(doc, this.plugin.ui.lastColor || 'yellow', info.ranges);
    }
    window.getSelection().removeAllRanges();
    this.hideSelectionBar();
    if (known) return this.openParPane(known.pid); // it already has a note: that one is opened
    this.applyDocMarks();
    const pid = info.ranges[0].v;
    this.pendingNote = { pid, title: info.text.replace(/\s+/g, ' ').trim(), mark: mark.id };
    this.openParPane(pid);
  }

  /* ---------- digging into a verse without leaving the publication ---------- */

  goDeep(ref, reset) {
    if (reset) this.paneDeep = [];
    this.paneDeep = [...(this.paneDeep || []), ref];
    this.renderLibPane();
  }

  /**
   * A verse cited in the paragraph: text, Approfondimenti, footnotes and references.
   * Each reference (or verse cited in the Approfondimenti) goes one level further down; ← goes back up.
   */
  async renderDeepVerse(pane, header, iconBtn, content, token) {
    const bible = this.plugin.bible;
    const stack = this.paneDeep;
    const ref = stack[stack.length - 1];
    const up = () => {
      stack.pop();
      this.renderLibPane();
    };
    iconBtn('arrow-left', stack.length > 1 ? t('Back to {ref}', { ref: bible.refLabel(stack[stack.length - 2]) }) : t('Back to the paragraph'), up);
    header.createDiv({ cls: 'lmp-pane-title', text: bible.refLabel(ref) });
    iconBtn('book-open', t('Open in the Bible'), () => this.plugin.openReader(ref));
    iconBtn('external-link', t('Open in a new tab'), () => this.plugin.openReaderInNewTab(ref));
    iconBtn('x', t('Close'), () => this.closeLibPane());
    pane.appendChild(content);
    content.addClass('lmp-deep');

    // Path: ¶3 › Genesi 2:16 › Luca 19:10 (tap a step to return to it)
    const crumbs = content.createDiv('lmp-deep-crumbs');
    const pl = this.parLabel(this.panePar);
    const steps = [pl.charAt(0).toUpperCase() + pl.slice(1), ...stack.map((r) => bible.refLabel(r))];
    steps.forEach((label, i) => {
      if (i) crumbs.createSpan({ cls: 'lmp-deep-sep', text: '›' });
      const last = i === steps.length - 1;
      const b = crumbs.createEl(last ? 'span' : 'a', { cls: 'lmp-deep-step', text: label, attr: last ? {} : { href: '#' } });
      if (!last)
        b.addEventListener('click', (evt) => {
          evt.preventDefault();
          stack.length = i;
          this.renderLibPane();
        });
    });

    const data = await bible.getChapter(ref.book, ref.chapter).catch(() => null);
    if (token !== this.libPaneToken) return;
    const first = ref.verse || 1;
    const last = Math.max(first, ref.verseEnd || first);
    const shownVerses = [];
    for (let v = first; v <= last; v++) shownVerses.push(v);
    const deepText = content.createDiv('lmp-deep-text');
    // the notes of the indicated verse have their own section below
    if (!fillVerses(this.plugin, deepText, data, ref, shownVerses, { notes: last > first })) deepText.setText(t('Text not found.'));
    const book = bible.byNum.get(ref.book);
    const label = bible.refLabel(ref);
    const sc = this.plugin.scrabb;
    const hasAi = !!(this.plugin.settings.openrouterKey || '').trim() && !!data;
    const acts = content.createDiv('lmp-deep-actions');
    const act = (text, fn) => acts.createEl('button', { cls: 'lmp-small-btn', text }).addEventListener('click', fn);
    act(t('Open in the Bible'), () => this.plugin.openReader(ref));
    if (sc && sc.ready) act(t('Link to SCRABB'), () => linkVerseToScrabb(this.plugin, label, () => this.renderLibPane()));

    // AI on the verse, with the same context as the Bible (chapter, notes, Approfondimenti, "Citato in").
    const verses = [];
    for (let v = first; data && v <= last; v++) verses.push(v);
    const getCtx = () => verseAiCtx(this.plugin, data, ref.verse ? verses : null, label);
    const onSource = (t) => (t && t.verse ? this.goDeep(t.verse) : this.openCommentSource(t, this.panePar));
    let aiAnchor = acts;
    if (hasAi) {
      act(t('Ideas'), (evt) =>
        aiMenu(this.plugin, evt, (preset) =>
          showAiSuggestions(this.plugin, preset, getCtx, {
            place: (box) => {
              if (this.paneAi && this.paneAi.box !== box) this.paneAi.box.remove();
              this.paneAi = { doc: this.state.doc, pid: null, deep: label, box };
              aiAnchor.after(box);
            },
            onSource,
            onClose: (box) => {
              if (this.paneAi && this.paneAi.box === box) this.paneAi = null;
            },
          })
        )
      );
      this.paneChats = this.paneChats || new Map();
      const key = `${this.state.doc}:${label}`;
      if (!this.paneChats.has(key)) this.paneChats.set(key, { turns: [] });
      if (this.paneChats.size > 30) this.paneChats.delete(this.paneChats.keys().next().value);
      aiAnchor = renderAskBox(this.plugin, getCtx, this.paneChats.get(key), onSource, t('Ask something about this verse…'));
      acts.after(aiAnchor);
      if (this.paneAi && this.paneAi.doc === this.state.doc && this.paneAi.deep === label) aiAnchor.after(this.paneAi.box);
    }
    let shown = 0;

    // Your notes on the verse (read-only here: the pencil opens the file)
    const noteFile = book && ref.verse ? this.plugin.verseNoteFile(book, ref.chapter, ref.verse) : null;
    const parsed = noteFile ? parseNoteFile(await this.app.vault.cachedRead(noteFile)) : null;
    if (token !== this.libPaneToken) return;
    if (parsed && (parsed.blocks.length || noteFreeText(parsed.rest))) {
      shown++;
      const sec = this.libSection(content, paneLabel('Note'), parsed.blocks.length || 1);
      const list = sec.createDiv('lmp-notes');
      const card = (title, md, line) => {
        const c = list.createDiv('lmp-note-card lmp-doc-note-card');
        const head = c.createDiv('lmp-note-card-head');
        head.createDiv({ cls: 'lmp-note-card-title', text: title });
        const edit = head.createEl('button', { cls: 'clickable-icon lmp-note-edit', attr: { 'aria-label': t('Open in the notes file') } });
        setIcon(edit, 'pencil');
        edit.addEventListener('click', () => this.plugin.openNoteAt(noteFile, line));
        if (md) renderMd(this.app, md, c.createDiv('lmp-md lmp-note-card-body'), noteFile.path, this.paneComp);
      };
      for (const b of parsed.blocks) card(b.title && b.title !== 'Nota' ? b.title : t('Note'), b.content, b.start);
      const free = noteFreeText(parsed.rest);
      if (free) card(t('Notes##free'), free, 0);
    }

    const details = ref.verse && book ? await bible.getVerseDetails(book, ref.chapter, ref.verse).catch(() => null) : null;
    if (token !== this.libPaneToken) return;
    const src = details && details.file ? details.file.path : '';
    for (const title of ['Approfondimenti', 'Note in calce', 'Riferimenti']) {
      const s = details && details.sections.find((x) => x.title === title);
      if (!s) continue;
      shown++;
      const sec = this.libSection(content, paneLabel(title));
      if (title !== 'Riferimenti') {
        await this.renderStudyMd(sec, s.body, src);
        if (token !== this.libPaneToken) return;
        continue;
      }
      for (const l of parseRefLinks(s.body)) {
        const item = sec.createDiv('lmp-ref lmp-deep-ref');
        item.createDiv({ cls: 'lmp-ref-label', text: l.label });
        const txt = item.createDiv({ cls: 'lmp-ref-text', text: '…' });
        let target = l.ref || null;
        (l.ref ? bible.previewRef(l.ref, l.label) : bible.refPreview(l.link, l.label, src))
          .then((r) => {
            if (r) target = r.ref;
            if (r) fillVerses(this.plugin, txt, r.data, r.ref, r.verses);
            else txt.setText('');
          })
          .catch(() => txt.setText(''));
        item.addEventListener('click', () => target && this.goDeep(target));
      }
    }

    // Reference Bible (1987), as in the Bible: the marginal references go one level further down.
    if (book && ref.verse) {
      shown++;
      const sec = this.libSection(content, paneLabel('Bibbia con riferimenti'));
      renderRbi8Verse(this.plugin, sec, ref, {
        alive: () => token === this.libPaneToken && sec.isConnected,
        onRef: (link, to) => this.goDeep(to),
        refresh: () => this.renderLibPane(),
      }).catch((e) => console.warn('[lampada] Bibbia con riferimenti', e));
    }

    // Where you have written about it in your notes
    if (book && ref.verse) {
      const cites = this.plugin.noteIndex.cites(book.num, ref.chapter, ref.verse).filter((e) => !noteFile || e.path !== noteFile.path);
      if (cites.length) {
        shown++;
        const sec = this.libSection(content, t('In my notes'), new Set(cites.map((e) => e.path)).size);
        renderNoteCites(this.plugin, sec, cites, (file, line, evt) => this.plugin.openNoteAt(file, line, evt));
      }
    }

    // Publications that cite the verse (tap one to open it here at the paragraph)
    const cited = details && details.sections.find((x) => x.title === 'Citato in');
    if (cited) {
      shown++;
      const sec = this.libSection(content, t('Cited in'));
      await renderCitedIn(this.plugin, sec, cited.body, src, this.paneComp);
      if (token !== this.libPaneToken) return;
    }
    // SCRABB cards that cite the verse
    const ents = sc && sc.ready && book && ref.verse ? sc.lookup(book.num, ref.chapter, ref.verse) : [];
    if (ents.length) {
      shown++;
      const sec = this.libSection(content, t('SCRABB'), ents.length);
      const chips = sec.createDiv('scrabb-chips');
      for (const e of ents) {
        const chip = chips.createSpan({ cls: `scrabb-chip scrabb-t-${e.tipo}`, attr: { 'aria-label': tLabel(SCRABB_TYPES[e.tipo].label) } });
        chip.createSpan('scrabb-dot');
        chip.createSpan({ text: e.name });
        chip.addEventListener('click', () => this.plugin.showInScrabb(e.path));
      }
    }
    if (!shown) content.createDiv({ cls: 'lmp-empty', text: t('No study material for this verse.') });

    // Verses cited inside the Approfondimenti: they too go one level further down.
    content.addEventListener('click', (evt) => {
      const a = evt.target instanceof HTMLElement && evt.target.closest('a');
      if (!a || a.hasClass('lmp-deep-step')) return;
      const href = a.dataset.href || a.getAttribute('href') || '';
      let r = null;
      const codes = /^jwlibrary:/.test(href) && /bible=/.test(href) ? codesFromJwUrl(href) : null;
      if (codes) r = refFromCodes(codes[0], codes[1]);
      else if (a.hasClass('internal-link')) {
        const f = bible.resolveLink(href, src);
        r = (f && bible.refFromFile(f)) || bible.refFromLinkpath(href.split('#')[0]);
        // library publication ("Citato in"): preview of the paragraphs, then it opens here or in a new tab
        const doc = !r && f && this.lib.byFile && this.lib.byFile.get(f.basename);
        if (doc) {
          evt.preventDefault();
          evt.stopPropagation();
          this.openCited(doc, citedPars(a, href), '', evt);
          return;
        }
      }
      if (!r || !r.chapter) return;
      evt.preventDefault();
      evt.stopPropagation();
      this.goDeep(r);
    }, true);
  }

  /** Approfondimenti: the embedded blocks (![[file#^id]]) are shown with their text. */
  async renderStudyMd(el, md, src) {
    const bible = this.plugin.bible;
    const re = /!\[\[([^\]#|]+)#\^([^\]|]+)(?:\|[^\]]*)?\]\]/g;
    const embeds = [...md.matchAll(re)];
    if (!embeds.length) return renderMd(this.app, md, el.createDiv('lmp-md'), src, this.paneComp);
    for (const m of embeds) {
      const r = await bible.getBlock(m[1], m[2], src).catch(() => null);
      if (r) await renderMd(this.app, r.md, el.createDiv('lmp-study-card'), r.file.path, this.paneComp);
    }
  }

  async renderDocNoteCard(list, x) {
    const { n, mark } = x;
    const card = list.createDiv('lmp-note-card lmp-doc-note-card');
    if (mark) {
      card.dataset.hl = mark.color;
      const quote = this.docMarkText(mark);
      if (quote && quote !== n.title) card.createDiv({ cls: 'lmp-note-quote', text: `«${quote.length > 140 ? `${quote.slice(0, 140)}…` : quote}»` });
    }
    const head = card.createDiv('lmp-note-card-head');
    head.createDiv({ cls: 'lmp-note-card-title', text: n.title && n.title !== 'Nota' ? n.title : t('Note') });
    const edit = head.createEl('button', { cls: 'clickable-icon lmp-note-edit', attr: { 'aria-label': t('Edit') } });
    setIcon(edit, 'pencil');
    edit.addEventListener('click', () => {
      card.hide();
      this.docNoteForm(list, n, x.pid, () => card.show(), card);
    });
    const open = head.createEl('button', { cls: 'clickable-icon lmp-note-edit', attr: { 'aria-label': t('Open in the notes file') } });
    setIcon(open, 'file-text');
    open.addEventListener('click', () => this.plugin.openNoteAt(n.file, n.line));
    // JW Library text: the line breaks are those written in the app.
    if (n.content) await renderMd(this.app, n.content.replace(/([^\n])\n(?!\n)/g, '$1  \n'), card.createDiv('lmp-md lmp-note-card-body'), n.file.path, this.paneComp || this.comp);
    const meta = [n.tags.length ? n.tags.map((t) => this.plugin.tagLabel(t)).join(' · ') : '', n.date.replace(/\*/g, '')].filter(Boolean).join(' · ');
    if (meta) card.createDiv({ cls: 'lmp-note-card-meta', text: meta });
  }

  /** Links a paragraph (or the selected text) to an existing or new SCRABB card. */
  async linkToScrabb(pid, quote) {
    const d = this.currentDoc();
    const sc = this.plugin.scrabb;
    if (!d || !d.file || !sc) return;
    await sc.ensure();
    const pl = this.parLabel(pid);
    const link = `[[${d.file}#^p${pid}|${d.title.replace(/[\[\]|]/g, '')}, ${pl}]]`;
    const text = (quote || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    const refresh = () => window.setTimeout(() => {
      this.layoutDocNoteSquares();
      if (this.paneMode) this.renderLibPane();
    }, 1500);
    new ScrabbPickModal(this.plugin, { placeholder: t('Link {par} to a card (illustration, principle, person…)', { par: pl }), allowCreate: true }, async (e) => {
      if (e.create) {
        new ScrabbNewModal(this.plugin, { name: e.name, tipo: 'illustrazione', fonti: [link], body: text ? `> ${text}\n> — ${link}` : '' }, refresh).open();
        return;
      }
      await sc.addSource(e, link, text);
      new Notice(t('{par} linked to {name}', { par: `${pl.charAt(0).toUpperCase()}${pl.slice(1)}`, name: e.name }));
      refresh();
    }).open();
  }

  /** Words selected in a document, grouped by paragraph. */
  docSelectionWords() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !this.docBody || this.state.mode !== 'doc') return null;
    const range = sel.getRangeAt(0);
    if (!this.docBody.contains(range.commonAncestorContainer)) return null;
    const byP = new Map();
    const words = [];
    this.docBody.querySelectorAll('[data-pid] .lmp-w').forEach((el) => {
      if (!range.intersectsNode(el)) return;
      words.push(el);
      const v = +el.closest('[data-pid]').dataset.pid;
      const t = +el.dataset.t;
      const r = byP.get(v);
      if (!r) byP.set(v, { v, s: t, e: t });
      else {
        r.s = Math.min(r.s, t);
        r.e = Math.max(r.e, t);
      }
    });
    if (!byP.size) return null;
    return { ranges: [...byP.values()].sort((a, b) => a.v - b.v), rect: range.getBoundingClientRect(), text: sel.toString(), mark: selectedMark(this.docBody, words) };
  }

  buildSelectionBar() {
    const bar = (this.selBar = this.contentEl.createDiv('lmp-selbar'));
    bar.hide();
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    for (const h of HIGHLIGHTS) {
      const dot = bar.createEl('button', { cls: `lmp-color-dot hl-${h.id}`, attr: { 'data-color': h.id, 'aria-label': t('Highlight: {color}', { color: tLabel(h.label) }) } });
      dot.addEventListener('click', () => this.applySelection(h.id));
    }
    const erase = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Remove highlight') } });
    setIcon(erase, 'eraser');
    erase.addEventListener('click', () => this.applySelection(null));
    const note = (this.selNote = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Note on the selected text') } }));
    setIcon(note, 'sticky-note');
    note.addEventListener('click', () => this.noteFromSelection());
    const scr = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Link to a SCRABB card') } });
    setIcon(scr, 'waypoints');
    scr.addEventListener('click', () => {
      const info = this.selInfo;
      if (!info) return;
      window.getSelection().removeAllRanges();
      this.hideSelectionBar();
      this.linkToScrabb(info.ranges[0].v, info.text);
    });
    const copy = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Copy') } });
    setIcon(copy, 'copy');
    copy.addEventListener('click', async () => {
      if (!this.selInfo) return;
      await navigator.clipboard.writeText(this.selInfo.text);
      new Notice(t('Text copied'));
      this.hideSelectionBar();
    });
    const ai = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Ideas on the selected text') } });
    setIcon(ai, 'lightbulb');
    ai.addEventListener('click', (evt) => {
      const info = this.selInfo;
      if (!info) return;
      window.getSelection().removeAllRanges();
      this.hideSelectionBar();
      this.aiOnParagraph(evt, info.ranges[0].v, info.text);
    });
    this.selDef = bar.createDiv('lmp-selbar-def');
    this.selDef.hide();
  }

  onSelectionChange() {
    const info = this.docSelectionWords();
    if (!info) return this.hideSelectionBar();
    const same = this.selInfo && this.selInfo.text === info.text;
    this.selInfo = info;
    this.selBar.show();
    paintSelBar(this, this.plugin.marks.find((m) => m.id === info.mark), !!this.markNote(info.mark));
    if (!same) {
      showDefinition(this, this.selDef, info.text, (def) => {
        window.getSelection().removeAllRanges();
        this.hideSelectionBar();
        this.plugin.openPerspicacia({ perspicacia: def.file.basename, path: def.file.path });
      }, () => placeSelBar(this));
    }
    placeSelBar(this);
  }

  hideSelectionBar() {
    if (this.selBar) this.selBar.hide();
    this.selInfo = null;
  }

  applySelection(color) {
    const info = this.selInfo;
    if (!info || this.state.mode !== 'doc') return;
    const mark = info.mark && this.plugin.marks.find((m) => m.id === info.mark);
    const known = mark && this.markNote(mark.id);
    if (mark && color) this.plugin.recolorMark(mark, color);
    else {
      this.plugin.cutDocMarks(this.state.doc, mark ? mark.ranges : info.ranges);
      if (color) this.plugin.addDocMark(this.state.doc, color, info.ranges);
    }
    if (color) this.plugin.ui.lastColor = color;
    window.getSelection().removeAllRanges();
    this.hideSelectionBar();
    this.applyDocMarks();
    if (known) this.renderDocNotes(true); // the small square takes the new colour
  }

  /** Links in documents: other documents open here, verses in the Bible reader. */
  onLinkClick(evt) {
    const target = evt.target;
    if (!(target instanceof HTMLElement)) return;
    const a = target.closest('a');
    if (!a) {
      const sel = window.getSelection();
      if (this.state.mode !== 'doc') return;
      // Double tap on a paragraph (on the phone): opens the panel right away, or closes it if already on that paragraph. On the computer double click remains
      // for selecting a word.
      const tapped = this.docWrap && target.closest('[data-pid]');
      const last = this.lastParTap;
      this.lastParTap = tapped ? { block: tapped, at: Date.now() } : null;
      if (Platform.isMobile && tapped && last && last.block === tapped && Date.now() - last.at < 400 && this.docWrap.contains(tapped)) {
        this.lastParTap = null;
        if (sel) sel.removeAllRanges();
        this.hideSelectionBar();
        const pid = +tapped.dataset.pid;
        // On the paragraph already in the panel it closes it (as in the Bible); otherwise it opens it there.
        if (this.paneMode === 'par' && this.panePar === pid) this.closeLibPane();
        else this.openParPane(pid);
        return;
      }
      if (sel && !sel.isCollapsed) return;
      const w = target.closest('.lmp-w[data-mid], .lmp-sp[data-mid]');
      const block = target.closest('[data-pid]');
      // On a highlight: the bar to change its color, remove it or write a note on it
      if (w) {
        this.hideParOffer();
        if (this.paneMode && block && this.panePar !== +block.dataset.pid) this.openParPane(+block.dataset.pid);
        window.setTimeout(() => this.docBody && selectMark(this.docBody, w.dataset.mid), 0);
        return;
      }
      if (target.closest('.lmp-par-offer')) return;
      this.hideParOffer();
      if (!block || !this.docWrap || !this.docWrap.contains(block)) return this.pickPar(null);
      const pid = +block.dataset.pid;
      // Panel already open: the tap moves it to this paragraph (the text doesn't move). Closed: an accidental tap
      // must not open it and repaginate everything, so only a button is offered.
      if (this.paneMode) {
        if (this.paneMode !== 'par' || this.panePar !== pid) this.openParPane(pid);
      } else if (this.pickedPar === block) this.pickPar(null); // again on the same one: everything back to normal
      else this.offerParPane(block, pid);
      return;
    }
    const href = a.getAttribute('href') || '';
    // Verse cited in the document: always the popup with the text, with Lampada, JW Library® and (in a paragraph) the panel
    // to go down into the references. ⌘/Ctrl-click: as before, in the Bible reader.
    if (this.state.mode === 'doc' && !(evt.metaKey || evt.ctrlKey)) {
      const codes = /bible=/.test(href) ? codesFromJwUrl(href) : null;
      const vref = codes ? refFromCodes(codes[0], codes[1]) : a.hasClass('internal-link') ? this.plugin.bible.refFromLinkpath((a.dataset.href || href).split('#')[0]) : null;
      if (vref && vref.chapter) {
        evt.preventDefault();
        evt.stopPropagation();
        const block = a.closest('[data-pid]');
        const deep = block
          ? () => {
              this.paneMode = 'par';
              this.panePar = +block.dataset.pid;
              this.goDeep(vref, true);
            }
          : null;
        this.plugin.showHover({ kind: 'jw', ref: vref, el: a, pinned: true, deep });
        return;
      }
    }
    const docid = /jwlibrary:\/\/\/finder\?[^)]*docid=(\d+)/.exec(href);
    if (docid && this.lib.byDocId.has(docid[1])) {
      evt.preventDefault();
      evt.stopPropagation();
      const p = /[?&]par=(\d+)/.exec(href);
      this.openCited(this.lib.byDocId.get(docid[1]), p ? [+p[1]] : [], a.textContent, evt);
      return;
    }
    if (!a.hasClass('internal-link')) return;
    const link = (a.dataset.href || href).split('#')[0];
    const ref = this.plugin.bible.refFromLinkpath(link);
    if (ref && ref.chapter) return; // handled by the Bible reader
    const d = this.lib.byFile.get(link.split('/').pop().replace(/\.md$/, ''));
    if (d) {
      evt.preventDefault();
      evt.stopPropagation();
      this.openCited(d, ownPars(a.dataset.href || href), a.textContent, evt);
    }
  }

  /**
   * Reference to a publication: its preview in a window (you stay where you are), from there it opens here or in a new
   * tab. ⌘/Ctrl-click: straight into a new tab. Within the same document, or from the index of the same publication, you go there.
   */
  openCited(d, pars, label, evt) {
    if (evt && (evt.metaKey || evt.ctrlKey)) return this.plugin.openLibraryDocInNewTab(d, pars[0]);
    const go = (par) => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id, par: par || undefined });
    const cur = this.currentDoc();
    if (cur && (cur.id === d.id || (!pars.length && cur.pub === d.pub && cur.issue === d.issue))) return go(pars[0]);
    new CitePreviewModal(this.plugin, d, pars, go, label).open();
  }
}

/**
 * The week in a card (reading, midweek with the written answers, Watchtower), for the Library
 * home and for "Today". `go(stato)` opens a Library state.
 */
function renderWeekCard(plugin, parent, go) {
    const k = mondayOf(new Date());
    const card = parent.createDiv('lmp-week-home');
    const head = card.createEl('button', { cls: 'lmp-week-entry' });
    setIcon(head.createSpan('lmp-week-entry-icon'), 'calendar-days');
    const tx = head.createSpan();
    tx.createDiv({ cls: 'lmp-week-entry-title', text: t('This week’s meetings') });
    tx.createDiv({ cls: 'lmp-week-entry-sub', text: weekLabel(k) });
    setIcon(head.createSpan('lmp-week-entry-go'), 'chevron-right');
    head.addEventListener('click', () => go({ mode: 'week' }));
    const rows = card.createDiv('lmp-week-rows');
    const row = (icon, label, value, fn, done) => {
      const r = rows.createEl('button', { cls: `lmp-week-row is-${icon}${done ? ' is-done' : ''}` });
      setIcon(r.createSpan('lmp-week-row-icon'), done ? 'check-circle-2' : icon);
      r.createSpan({ cls: 'lmp-week-row-label', text: label });
      r.createSpan({ cls: 'lmp-week-row-value', text: value });
      r.addEventListener('click', fn);
    };
    const ownTags = (docId) => new Set(Object.values(plugin.answers).filter((a) => a.doc === String(docId) && (a.v || '').trim()).map((a) => a.tag));
    // The Bible too: without it, «Geremia 51-52» would become «-52» (the book name is missing).
    Promise.all([plugin.meetingWeek(k, true).catch(() => null), plugin.library.studyArticles().catch(() => null), plugin.bible.ensureLoaded().catch(() => null)]).then(([mw, arts]) => {
      if (!card.isConnected) return;
      if (mw) {
        const reading = mw.items.find((x) => x.k === 'h2' && !x.s && x.x.some((s) => Array.isArray(s)));
        const link = reading && reading.x.find((s) => Array.isArray(s));
        if (link) {
          // "GEREMIA 51-52" → "Geremia 51-52"
          const x = parseCode(link[1]);
          const y = parseCode(link[2] || link[1]);
          const lbl = plugin.bible.refLabel({ book: x.book, chapter: x.chapter });
          row('book-open', t('Bible reading'), !lbl ? link[0] : x.book === y.book && y.chapter > x.chapter ? `${lbl}-${y.chapter}` : lbl, () => plugin.openReader({ book: x.book, chapter: x.chapter }));
        }
        const tags = mw.items.filter((x) => x.k === 'f').flatMap((x) => x.f);
        const own = ownTags(mw.id);
        const n = tags.filter((tag) => own.has(tag)).length;
        row('users', t('Midweek'), tags.length ? t('{n}/{total} answers', { n, total: tags.length }) : t('schedule'), () => go({ mode: 'week' }), tags.length > 0 && n === tags.length);
      } else row('users', t('Midweek'), t('open to download the schedule'), () => go({ mode: 'week' }));
      const wt = arts && arts.get(k);
      if (wt) {
        const n = ownTags(wt.id).size;
        row('tower-control', t('Watchtower'), `${wt.title}${n ? ` · ${t('{n} answers', { n })}` : ''}`, () => go({ mode: 'doc', sym: wt.pub.symbol, doc: wt.id }));
      }
    });
}

export { LibraryView, renderWeekCard };

/** Confirmation before removing a publication (or an issue) from the vault. */
class RemovePubModal extends Modal {
  constructor(app, name, run) {
    super(app);
    Object.assign(this, { name, run });
  }

  onOpen() {
    this.titleEl.setText(t('Remove from the library?'));
    const el = this.contentEl;
    el.createEl('p', { text: t('“{name}”: its notes and images will be deleted from the vault. Your personal notes and highlights stay. You can download it again.', { name: this.name }) });
    const status = el.createDiv({ cls: 'lmp-bible-dl-status', attr: { 'aria-live': 'polite' } });
    const row = el.createDiv('modal-button-container');
    row.createEl('button', { text: t('Cancel') }).addEventListener('click', () => this.close());
    const ok = row.createEl('button', { cls: 'mod-warning', text: t('Remove') });
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      status.setText(t('Deleting…'));
      try {
        await this.run();
        this.close();
      } catch (e) {
        ok.disabled = false;
        status.setText(e.message || String(e));
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}
