import { ItemView, Component, Menu, Modal, Notice, setIcon, debounce, normalizePath, Platform, requestUrl } from 'obsidian';
import { fillPar, fillVerses } from './citazioni.js';
import { LIB_VIEW_TYPE, findDocLabel, hasOwnDocs, issueYears, jwFinderUrl, jwPubUrl, isoDate, issueLabel, mergeIssues, mondayOf, pageAt, pubRef, weekLabel, yearOfGroup } from './biblioteca-dati.js';
import { BIBLE_LANGS, downloadBible, epubInfo, renderBibleDownload } from './bibbia-epub.js';
import { EpubImportModal } from './biblioteca-epub.js';
import { CopyMarksModal } from './evidenziazioni-lingue.js';
import { HIGHLIGHTS, langRoot, paneLabel, pubLang } from './costanti.js';
import { mdText, paragraphsOf } from './ricerca.js';
import { JW_LANGS, compare, contentLang, lang, t } from './lingua.js';
import { ANSWER_RE, sheet } from './lingue-contenuti.js';
import { fileAt, fileMeta, fileSrc, linkDest, readFile, renderMd } from './file.js';
import { SCRABB_TYPES } from './scrabb-dati.js';
import { ScrabbNewModal, ScrabbPickModal, linkVerseToScrabb } from './scrabb-vista.js';
import { alignSentences, codesFromJwUrl, norm, noteFreeText, parseCode, parseNoteFile, parseRefLinks, refFromCodes, splitJwTokens, splitSentences, stripFrontmatter } from './testo.js';
import { Pager, ReadingModal, pageKey, paintSelBar, placeSelBar, selectMark, selectedMark, showDefinition } from './lettura.js';
import { SourceList, addScriptureSources, aiMenu, showAnswerRework, renderAskBox, renderRbi8Verse, showAiSuggestions, verseAiCtx } from './studio.js';
import { CitePreviewModal, PlacesModal, addGoToAction, nativeChrome, noteForm, addViewSwitch, autoHideBars, citedPars, hasBibleIn, hasInLang, langName, paneResizer, pubLangButton, pubLangItems, renderCitedIn, renderNoteCites, setBarsHidden, viewKeys } from './ui.js';

/** Il blocco senza le frasi tradotte dell'interlineare (.lmp-par2-line): per copiare, citare, chiedere all'AI. */
const ownBlock = (b) => {
  if (!b.querySelector('.lmp-par2-line')) return b;
  const c = b.cloneNode(true);
  c.querySelectorAll('.lmp-par2-line').forEach((x) => x.remove());
  return c;
};
const blockText = (b) => (ownBlock(b).innerText || ownBlock(b).textContent).replace(/\s+/g, ' ').trim();
/** Domanda stampata: "4. …", "5, 6. …". */
const isQuestionBlock = (b) => /^\d+(\s*[-–,]\s*\d+)*\.\s/.test(blockText(b));
const isLabelBlock = (b) => ANSWER_RE.test(blockText(b));

/**
 * Guida alle ricerche: nel file le sezioni a fisarmonica della Guida originale («Informazioni generali», «Lezioni»…) sono righe in
 * grassetto senza codice di paragrafo. Tornano sezioni da aprire, chiuse come nella Guida originale (aperta se è una sola); i sottotitoli in grassetto
 * (con il codice, es. «Per i bambini») restano dentro, segnati; versetti, sigle e «Vedi:» ricevono una classe per lo stile.
 * Da chiamare prima di wrapDocWords (legge .lmp-pid).
 */
function foldSections(content, onToggle) {
  // Righe della Guida: versetto («1:1», un solo link), sigla sotto il titolo (solo corsivo), «Vedi:» e i suoi rimandi.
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
  // Una sola sezione: chiusa nasconderebbe tutta la voce.
  const all = content.querySelectorAll(':scope > .lmp-fold');
  if (all.length === 1) all[0].open = true;
}

/**
 * Riquadri degli articoli: nelle note sono un titolo (## o ###) seguito da un paragrafo vuoto col solo codice (^pN), poi il
 * contenuto fino al titolo, alla domanda («8. …») o al paragrafo numerato dopo. Si raccolgono in una scheda .lmp-box con
 * l'etichetta (label), così si vede che non fanno parte del filo dell'articolo. Da chiamare prima di wrapDocWords.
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

/** Paragrafo indicato dal link stesso (#^pN), senza guardare gli altri link della riga. */
function ownPars(href) {
  const m = /#\^p(\d+)$/.exec(href || '');
  return m ? [+m[1]] : [];
}

/** Testo di un elemento come lo si legge, senza numeri dei paragrafi, rimandi alle note e frasi già tradotte. */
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
 * Interlineare per frase nel blocco di un paragrafo: dopo ogni frase (o gruppo di frasi, vedi alignSentences) la frase
 * corrispondente dell'altra lingua, in un elemento a parte (.lmp-par2-line) fuori dalle parole contate (.lmp-w), così
 * evidenziazioni e note non cambiano. false = frasi non abbinate: il chiamante mostra il paragrafo intero.
 */
export function interline(block, other) {
  const nodes = textNodes(block);
  const text = nodes.map((x) => x.node.nodeValue).join('');
  const A = splitSentences(text);
  const B = splitSentences(other);
  if (!A.length || !B.length) return false;
  const beads = A.length === 1 && B.length === 1 ? [[0, 1, 0, 1]] : alignSentences(A.map((x) => x.s.length), B.map((x) => x.s.length));
  if (!beads) return false;
  // Dall'ultima alla prima: dividere un nodo di testo non sposta le posizioni di quelle prima.
  for (const [, a1, b0, b1] of [...beads].reverse()) {
    const line = createSpan({ cls: 'lmp-par2-line', text: B.slice(b0, b1).map((x) => x.s).join(' ') });
    const end = A[a1 - 1].end;
    const at = nodes.find((x) => end > x.from && end <= x.to) || nodes[nodes.length - 1];
    const word = at.node.parentElement.closest('.lmp-w, .lmp-sp');
    let ref = word && block.contains(word) ? word : null;
    // ". “" in un solo separatore: si divide in due (stesso data-a), così la virgoletta resta con la frase dopo.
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
    // Rimandi e note in fondo alla frase («+», «*») restano con la frase.
    while (after.nextSibling && after.nextSibling.nodeType === 1 && after.nextSibling.matches('sup, .lmp-ref-mark, .lmp-fn-ref')) after = after.nextSibling;
    after.after(line);
  }
  return true;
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
    if (s.mode === 'doc' && s.doc) return this.lib.byDocId.get(s.doc)?.title || t('Biblioteca');
    if (s.mode === 'week') return t('Adunanze della settimana');
    if (s.mode === 'ext') return s.title || t('Biblioteca');
    if (s.mode === 'cat') return t((this.lib.categories().find((c) => c.id === s.cat) || {}).label || 'Biblioteca');
    if (s.mode === 'issue' && pub) return `${pub.title.replace(/\s*\(\d{4}\)$/, '')} · ${issueLabel(s.issue)}`;
    if (pub) return pub.title;
    return t('Biblioteca');
  }

  /** Titolo nella barra: niente nella home (lo dice il selettore), il percorso dentro una pubblicazione. */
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
    // Telefono e tablet: un tocco che si sposta di poco (es. su un libro della colonna di sinistra) Obsidian lo prendeva per
    // uno swipe e apriva la sua barra laterale. Qui i gesti orizzontali sono di Lampada (capitolo, pagina): Obsidian li salta.
    root.dataset.ignoreSwipe = 'true';
    this.plugin.applyFont(root);
    this.toolbarEl = root.createDiv('lmp-toolbar');
    this.bodyEl = root.createDiv('lmp-body');
    this.mainEl = this.bodyEl.createDiv('lmp-lib-main lmp-main');
    this.paneEl = this.bodyEl.createDiv('lmp-pane lmp-lib-pane');
    // sigla della pubblicazione aperta, piccola e trasparente in un angolo (non si tocca: il testo sotto resta cliccabile)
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
      ['Escape', () => (this.paneMode ? (this.closeLibPane(), false) : true)],
      ['ArrowLeft', () => pageKey(this.pager, -1)],
      ['ArrowRight', () => pageKey(this.pager, 1)],
    ]);
    const btn = (icon, label, fn) => {
      const b = this.toolbarEl.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
      return b;
    };
    this.backBtn = btn('arrow-left', t('Indietro'), () => this.goBack());
    addViewSwitch(this.toolbarEl, this.plugin, 'lib', () => this.navigate({ mode: 'home' }), this.inShell);
    this.titleEl2 = this.toolbarEl.createDiv('lmp-tb-title lmp-lib-title');
    this.toolbarEl.createDiv('lmp-tb-spacer');
    this.prevBtn = btn('chevron-left', t('Documento precedente'), () => this.stepDoc(-1));
    this.nextBtn = btn('chevron-right', t('Documento successivo'), () => this.stepDoc(1));
    btn('search', t('Cerca ovunque'), () => this.plugin.openSearch());
    btn('history', t('Aperti di recente'), () => new PlacesModal(this.plugin, null, 'recent').open());
    btn('bookmark', t('Segnalibri'), () => new PlacesModal(this.plugin, this.herePlace(), 'bookmarks').open());
    btn('type', t('Aspetto del testo'), () => new ReadingModal(this.plugin).open());
    if (Platform.isPhone && this.addAction && !this.inShell) {
      this.addAction('type', t('Aspetto del testo'), () => new ReadingModal(this.plugin).open());
      this.addAction('chevron-right', t('Documento successivo'), () => this.stepDoc(1));
      this.addAction('chevron-left', t('Documento precedente'), () => this.stepDoc(-1));
      this.addAction('bookmark', t('Segnalibri'), () => new PlacesModal(this.plugin, this.herePlace(), 'bookmarks').open());
      this.addAction('history', t('Aperti di recente'), () => new PlacesModal(this.plugin, null, 'recent').open());
      this.addAction('search', t('Cerca ovunque'), () => this.plugin.openSearch());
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
    this.closeVideo();
    setBarsHidden(this, false);
    this.contentEl.empty();
  }

  applyTypography() {
    this.plugin.applyFont(this.contentEl);
    if (this.pager) this.pager.layout();
  }

  /** Documento aperto senza un paragrafo preciso: dove si era arrivati a leggere (anche su un altro dispositivo). */
  async resumeDoc(token) {
    const pos = (await this.plugin.readPositions().catch(() => ({ docs: {} }))).docs[this.state.doc];
    const block = pos && pos.par > 1 && token === this.renderToken && this.docBlock(+pos.par);
    if (block) this.pager.reveal(block, 'start');
  }

  /** Il paragrafo in cima: riaprendo il documento (anche su un altro dispositivo) si riprende da lì. */
  /** Sigla della pubblicazione, con la pagina stampata del paragrafo in cima quando l'indice la conosce. */
  updatePubRef() {
    const d = this.state.mode === 'doc' && this.lib.byDocId.get(this.state.doc);
    if (!d) return this.pubRefEl.setText('');
    const base = pubRef(d.pub.symbol, d.issue, sheet(contentLang(this.plugin.settings)).dates);
    const el = d.pages && this.docWrap && this.pager.anchorEl();
    const page = el ? pageAt(d.pages, +el.dataset.pid, [...this.docWrap.querySelectorAll('[data-pid]')].map((b) => +b.dataset.pid)) : null;
    this.pubRefEl.setText(base && page != null ? `${base} ${t('pag.')} ${page}` : base);
  }

  savePlace() {
    this.updatePubRef();
    const el = this.pager.anchorEl();
    if (this.state.mode === 'doc' && el) this.plugin.savePosition(this.state.doc, { par: +el.dataset.pid });
  }

  snapshot() {
    return { ...this.state, scroll: this.mainEl ? this.mainEl.scrollTop : 0 };
  }

  /** Prima di cambiare pagina: dove si era (nella vista unica la cronologia è del guscio). */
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
      // Senza Bibbia la biblioteca non si apre: il pannello per scaricarla.
      if (e && e.noBible) {
        pubLangButton(this.plugin, this.mainEl.createDiv('lmp-pub-lang-row'));
        renderBibleDownload(this.plugin, this.mainEl.createDiv('lmp-error'), { onDone: () => this.plugin.openReader({ book: 1, chapter: 1 }) });
      }
      else this.mainEl.createDiv({ cls: 'lmp-empty', text: t('Biblioteca non disponibile: {msg}', { msg: e.message }) });
      return;
    }
    if (token !== this.renderToken) return;
    if (opts.push !== false && this.state.mode) this.pushHistory();
    this.state = { mode: target.mode || 'home', sym: target.sym, issue: target.issue, doc: target.doc, letter: target.letter, week: target.week, cat: target.cat, url: target.url, title: target.title };
    this.hideParOffer();
    if (this.videoPlayer && this.videoPlayer.doc !== this.state.doc) this.closeVideo();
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
      // Aperto da una fonte SCRABB: al paragrafo, con il suo pannello.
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
    const search = top.createEl('input', { type: 'search', cls: 'lmp-lib-search', attr: { placeholder: t('Cerca una pubblicazione o un titolo…') } });
    pubLangButton(this.plugin, top);
    const results = wrap.createDiv('lmp-lib-results');
    const sections = wrap.createDiv();
    // Con la vista unica settimana, segnalibri e recenti sono in "Oggi": qui solo il catalogo.
    if (!this.inShell) {
      this.weekHomeCard(sections);
      this.plugin.renderPlaces(sections.createDiv(), null, true);
    }
    // Ultimi numeri: il numero più recente di ogni periodico dell'ultimo anno, con la copertina grande.
    const ago = new Date();
    ago.setMonth(ago.getMonth() - 14);
    const since = `${ago.getFullYear()}${String(ago.getMonth() + 1).padStart(2, '0')}`;
    const latest = this.lib.pubs
      .map((p) => [p, (p.issues || []).find((x) => /^\d{6}/.test(x.key) && hasOwnDocs(x.docs))])
      .filter(([, is]) => is && is.key.slice(0, 6) >= since)
      .sort((a, b) => b[1].key.localeCompare(a[1].key));
    // in testa i numeri nuovi non ancora scaricati (controllo di ogni giorno, plugin.checkNewIssues): un tocco li scarica
    const pending = this.plugin.pendingIssues().map((x) => [this.lib.bySym.get(x.symbol), x]).filter(([p]) => p);
    if (latest.length || pending.length) {
      sections.createEl('h4', { cls: 'lmp-section-title', text: t('Ultimi numeri') });
      const row = sections.createDiv('lmp-lib-latest');
      for (const [p, x] of pending) {
        const name = p.title.replace(/\s*\(\d{4}\)$/, '');
        const b = row.createEl('button', { cls: `lmp-lib-latest-item is-new cat-lib-${p.category}`, attr: { 'aria-label': t('Nuovo: {title}', { title: x.title }) } });
        const art = b.createDiv('lmp-lib-latest-cover');
        const cover = this.lib.pubCover(p);
        if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), loading: 'lazy', alt: '' } });
        else art.addClass('is-fake'), art.setText(name);
        setIcon(art.createDiv('lmp-lib-latest-get'), 'download');
        b.createDiv({ cls: 'lmp-lib-latest-title', text: name });
        b.createDiv({ cls: 'lmp-lib-latest-meta', text: `${t('Nuovo')} · ${issueLabel(x.issue)}` });
        b.addEventListener('click', () => this.offerRemote(b, x, async () => {
          b.disabled = true;
          const n = new Notice(t('Cerco…'), 0);
          try {
            const r = await this.plugin.downloadPub(x.symbol, x.issue, (m) => n.setMessage(m));
            if (!r) throw new Error(t('«{sym}» non c’è: controlla il simbolo, o il numero non è ancora uscito.', { sym: x.title }));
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
      sections.createEl('h4', { cls: 'lmp-section-title', text: t('Categorie') });
    }
    // Catalogo: le categorie in riquadri; le copertine di tutte le pubblicazioni si vedono entrando in una categoria.
    const cats = sections.createDiv('lmp-lib-cats');
    const catalog = this.plugin.has('libraryCatalog'); // anche le categorie vuote: dentro c'è quello da scaricare
    for (const cat of this.lib.categories(catalog)) {
      const row = cats.createEl('button', { cls: `lmp-lib-cat cat-lib-${cat.id}` });
      const covers = row.createDiv('lmp-lib-cat-covers');
      for (const p of cat.pubs.slice(0, 3)) {
        const art = covers.createDiv('lmp-lib-cat-cover');
        const cover = this.lib.pubCover(p);
        if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), loading: 'lazy', alt: '' } });
        else art.addClass('is-fake');
      }
      const tx = row.createDiv('lmp-lib-cat-text');
      tx.createDiv({ cls: 'lmp-lib-cat-title', text: t(cat.label) });
      const one = !catalog && cat.pubs.length === 1 && cat.pubs[0];
      tx.createDiv({ cls: 'lmp-lib-cat-meta', text: !cat.pubs.length ? t('Da scaricare') : one ? (one.issues ? t('{n} numeri', { n: one.issues.length }) : t('{n} documenti', { n: one.docs.length })) : t('{n} pubblicazioni', { n: cat.pubs.length }) });
      setIcon(row.createSpan('lmp-lib-cat-go'), 'chevron-right');
      row.addEventListener('click', () => this.navigate(one ? { mode: 'pub', sym: one.symbol } : { mode: 'cat', cat: cat.id }));
    }
    const tools = sections.createDiv('lmp-lib-tools');
    // Scaricare ha un posto solo, la finestra Scarica (anche le azioni e le pagine delle estensioni); con l'interfaccia
    // nativa il pulsante sta nella barra di Obsidian (railActions)
    if (!(this.inShell && nativeChrome())) tools.createEl('button', { cls: 'lmp-small-btn', text: t('Scarica pubblicazioni…') }).addEventListener('click', () => new EpubImportModal(this.plugin).open());
    if (this.plugin.has('downloadCovers')) {
      const more = tools.createEl('button', { cls: 'lmp-small-btn', text: t('Cerca copertine mancanti') });
      more.addEventListener('click', async () => {
        more.disabled = true;
        try {
          const got = await this.plugin.ask('downloadCovers', (t) => more.setText(t));
          new Notice(got ? t('{n} copertine aggiunte', { n: got }) : t('Nessuna nuova copertina trovata'));
        } catch (e) {
          new Notice(t('Copertine non scaricate: {msg}', { msg: e.message }));
        }
        this.navigate({ mode: 'home' }, { push: false });
      });
    }
    search.addEventListener('input', () => {
      const q = norm(search.value).trim();
      results.empty();
      sections.style.display = q ? 'none' : '';
      if (q.length < 2) return;
      // Link incollato nella ricerca: l'azione la decide un'estensione (es. aprire o scaricare il documento).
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
        results.createEl('h4', { cls: 'lmp-section-title', text: t('Pubblicazioni') });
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
        results.createEl('h4', { cls: 'lmp-section-title', text: t('Titoli') });
        const list = results.createDiv('lmp-lib-doclist');
        for (const d of docs) this.docRow(list, d, true);
      }
      if (!pubs.length && !docs.length) results.createDiv({ cls: 'lmp-empty', text: t('Nessun risultato.') });
      this.fillLabels(this.renderToken);
    });
  }

  /** Pagina di un'estensione (hook libraryPage): la disegna lei; go() apre un'altra pagina con la cronologia della biblioteca. */
  async renderExt(token) {
    if (!this.state.url || !this.plugin.has('libraryPage')) return this.renderHome();
    const wrap = this.mainEl.createDiv('lmp-lib-page');
    const ctx = {
      go: (url, title) => this.navigate({ mode: 'ext', url, title }),
      reload: () => this.navigate({ ...this.state }, { push: false }),
      current: () => token === this.renderToken,
    };
    try {
      await this.plugin.ask('libraryPage', this.state.url, wrap, ctx);
    } catch (e) {
      wrap.createDiv({ cls: 'lmp-empty', text: t('Pagina non caricata: {msg}', { msg: e.message || e }) });
    }
  }

  /**
   * Una categoria: le pubblicazioni con le copertine, scaricate e del catalogo dell'estensione (hook libraryCatalog, con ⬇).
   * I periodici sono per anno (renderYears), sempre con tutti i numeri insieme.
   */
  async renderCat() {
    const token = this.renderToken;
    const catalog = this.plugin.has('libraryCatalog');
    const cat = this.lib.categories(catalog).find((c) => c.id === this.state.cat);
    if (!cat) return this.renderHome();
    const wrap = this.mainEl.createDiv('lmp-lib-page');
    wrap.createEl('h2', { cls: 'lmp-lib-cat-heading', text: t(cat.label) });
    const periodicals = cat.pubs.filter((p) => p.issues);
    let books = cat.pubs.filter((p) => !p.issues);
    let remote = [];
    let state = catalog ? 'loading' : '';
    const label = t('Cerca in {nome}…', { nome: lang() === 'it' ? t(cat.label).toLowerCase() : t(cat.label) });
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
      if (!grid.childElementCount && !years.childElementCount && state !== 'error') grid.createDiv({ cls: 'lmp-empty', text: state === 'loading' ? t('Carico…') : t('Nessun risultato.') });
    };
    filter.addEventListener('input', draw);
    this.renderYears(years, cat, periodicals, []);
    draw();
    for (const p of periodicals) foot.createEl('button', { cls: 'lmp-small-btn', text: t('Togli {nome}…', { nome: p.title }) }).addEventListener('click', () => this.askRemove(p, ''));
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
    // Di queste c'è solo qualche paragrafo citato da altre: una voce sola, da scaricare
    books = books.filter((p) => hasOwnDocs(p.docs) || !remote.some((x) => x.symbol.toLowerCase() === p.symbol.toLowerCase()));
    const groups = list.filter((x) => typeof x.issues === 'function');
    if (groups.length) this.renderYears(years, cat, periodicals, groups);
    draw();
    if (state === 'error') {
      const err = foot.createDiv({ cls: 'lmp-empty', text: t('Non riesco a leggere cosa c’è da scaricare.') });
      err.createEl('button', { cls: 'lmp-small-btn', text: t('Riprova') }).addEventListener('click', () => this.navigate({ ...this.state }, { push: false }));
    }
  }

  /**
   * Periodici per anno, un anno per riga da aprire: dentro tutti i numeri, scaricati e da scaricare. I numeri del
   * catalogo (groups: { title, issues() }) si chiedono solo quando si apre l'anno. Gli anni aperti restano tali tornando indietro.
   */
  renderYears(box, cat, pubs, groups) {
    box.empty();
    const token = this.renderToken;
    const list = issueYears(pubs, groups.filter(yearOfGroup));
    this.yearsOpen = this.yearsOpen || {};
    const key = `${pubLang(this.plugin.settings)}|${cat.id}`;
    const others = groups.filter((g) => !yearOfGroup(g)); // gruppi senza anno (es. "Congresso")
    if (!list.length && !others.length) return;
    const open = (this.yearsOpen[key] = this.yearsOpen[key] || new Set(list.slice(0, 1).map((y) => y.year)));
    const fold = (id, title, have, sources) => {
      const el = box.createEl('details', { cls: 'lmp-fold' });
      const head = el.createEl('summary');
      head.createSpan({ text: title });
      const own = have.filter((h) => hasOwnDocs(h.iss.docs)).length;
      if (own) head.createSpan({ cls: 'lmp-lib-year-count', text: own === 1 ? t('1 scaricato') : t('{n} scaricati', { n: own }) });
      const body = el.createDiv('lmp-lib-year');
      let filled = false;
      const fill = async () => {
        if (filled) return;
        filled = true;
        const drawIssues = (items) => {
          body.empty();
          const grid = body.createDiv('lmp-lib-grid lmp-lib-grid-issues');
          const nameOf = (o) => (o.p || pubs.find((p) => p.symbol.toLowerCase() === o.x.symbol.toLowerCase()) || { title: o.x.symbol }).title.replace(/\s*\(?\d{4}\)?$/, '');
          const many = new Set(items.map((o) => (o.p || o.x).symbol.toLowerCase())).size > 1; // es. edizione per lo studio e per il pubblico
          for (const o of items) {
            if (o.iss) this.issueTile(grid, o.p, o.iss, many ? nameOf(o) : t('{n} articoli', { n: o.iss.docs.length }));
            else this.remoteTile(grid, { ...o.x, title: o.x.issue ? issueLabel(o.x.issue) : o.x.title || o.x.symbol, meta: many ? nameOf(o) : '' }, cat.id);
          }
        };
        drawIssues(mergeIssues(have, []));
        if (!sources.length) return;
        const wait = body.createDiv({ cls: 'lmp-empty', text: t('Carico…'), attr: { 'aria-live': 'polite' } });
        try {
          const got = (await Promise.all(sources.map((g) => g.issues()))).flat().filter((x) => x && x.symbol);
          if (token !== this.renderToken || !el.isConnected) return;
          // Voci senza numero (es. programmi delle assemblee): una pubblicazione intera
          const whole = got.filter((x) => !x.issue).map((x) => [this.lib.pubs.find((p) => p.symbol.toLowerCase() === x.symbol.toLowerCase() && hasOwnDocs(p.docs)), x]);
          drawIssues([...mergeIssues(have, got), ...whole.filter(([p]) => !p).map(([, x]) => ({ x }))]);
          for (const [p] of whole) if (p) this.pubTile(body.firstElementChild, p);
          if (!body.firstElementChild.childElementCount) body.createDiv({ cls: 'lmp-empty', text: t('Niente qui.') });
        } catch (e) {
          console.warn('[lampada] numeri', e);
          if (!wait.isConnected) return;
          wait.setText(t('Non riesco a leggere cosa c’è da scaricare.'));
          wait.createEl('button', { cls: 'lmp-small-btn', text: t('Riprova') }).addEventListener('click', () => ((filled = false), fill()));
        }
      };
      el.addEventListener('toggle', () => {
        if (!el.isConnected) return;
        if (!el.open) return open.delete(id);
        open.add(id);
        fill();
      });
      if (open.has(id)) (el.open = true), fill(); // subito: tornando indietro la pagina ha già la sua altezza
    };
    for (const y of list) fold(y.year, y.year || t('Altro'), y.have, y.groups);
    for (const g of others) fold(g.title, g.title, [], [g]);
  }

  /** Quello che non c'è ancora nella biblioteca: scaricarlo, leggerlo senza salvarlo (hook readPub) o aprirlo sul sito. */
  offerRemote(el, x, download, category = '') {
    const menu = new Menu();
    // Una Bibbia no: il lettore legge i capitoli dal vault
    if (category !== 'bibbie' && this.plugin.has('readPub')) menu.addItem((i) => i.setTitle(t('Leggi senza scaricare')).setIcon('book-open').onClick(() => this.getRemote(el, x, true)));
    menu.addItem((i) => i.setTitle(t('Scarica')).setIcon('download').onClick(download));
    menu.addItem((i) => i.setTitle(t('Apri su jw.org')).setIcon('external-link').onClick(() => window.open(jwPubUrl(this.plugin.settings, x.symbol, x.issue))));
    const r = el.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom });
  }

  /** Scarica (o, con read, apre senza salvare) una pubblicazione o un numero del catalogo e va alla sua pagina. */
  async getRemote(el, x, read = false) {
    if (el.hasClass('is-busy')) return;
    el.addClass('is-busy');
    const n = new Notice(t('Cerco…'), 0);
    const from = this.renderToken;
    try {
      const say = (m) => n.setMessage(m);
      let to = null;
      if (read) to = await this.plugin.readPub(x.symbol, x.issue || '', say);
      else if (await this.plugin.downloadPub(x.symbol, x.issue || '', say)) {
        this.lib.closeTemp(); // ora c'è davvero
        await this.lib.ensureLoaded();
        const p = this.lib.pubs.find((q) => q.symbol.toLowerCase() === x.symbol.toLowerCase());
        const iss = p && x.issue && (p.issues || []).find((i) => String(i.key).startsWith(x.issue) || x.issue.startsWith(String(i.key)));
        to = p ? (iss ? { mode: 'issue', sym: p.symbol, issue: iss.key } : { mode: 'pub', sym: p.symbol }) : { mode: 'home' };
      }
      if (!to) throw new Error(t('«{sym}» non c’è: controlla il simbolo, o il numero non è ancora uscito.', { sym: x.title }));
      // Intanto si è andati altrove: non si cambia pagina sotto le mani
      if (!read || from === this.renderToken) this.navigate(to);
      else new Notice(t('«{sym}» è pronta da leggere.', { sym: x.title }));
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
      new Notice(t('Tolto: {nome}', { nome: issue ? issueLabel(issue) : p.title }));
      this.navigate(issue && this.lib.bySym.has(p.symbol) ? { mode: 'pub', sym: p.symbol } : { mode: 'home' }, { push: false });
    }).open();
  }

  /** Pubblicazione del catalogo non ancora scaricata: copertina disegnata, tocco = scaricarla (formato preferito, poi gli altri) o aprirla su jw.org. */
  remoteTile(grid, x, category) {
    const tile = grid.createDiv({ cls: `lmp-lib-tile is-remote cat-lib-${category}`, attr: { role: 'button', tabindex: '0', 'aria-haspopup': 'menu', 'aria-label': [x.title, x.meta, t('Da scaricare')].filter(Boolean).join(' · ') } });
    const art = tile.createDiv('lmp-lib-cover');
    this.fakeCover(art, x);
    setIcon(art.createDiv('lmp-lib-latest-get'), 'download');
    tile.createDiv({ cls: 'lmp-lib-tile-title', text: x.title });
    tile.createDiv({ cls: 'lmp-lib-tile-meta', text: x.meta ? `${t('Da scaricare')} · ${x.meta}` : t('Da scaricare') });
    const choose = () => this.offerRemote(tile, x, () => this.getRemote(tile, x), category);
    tile.addEventListener('click', choose);
    tile.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), choose()));
  }

  /* ---------------- settimana ---------------- */

  /** Home: la settimana in una scheda (lettura, infrasettimanale con le risposte scritte, Torre di Guardia). */
  weekHomeCard(parent) {
    renderWeekCard(this.plugin, parent, (st) => this.navigate(st));
  }

  /** Programma della settimana: lettura biblica, adunanza infrasettimanale (con le risposte), articolo di studio. */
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
    navBtn('chevron-left', t('Settimana precedente'), () => shift(-1));
    const head = nav.createDiv('lmp-week-head');
    head.createEl('h2', { text: weekLabel(k) });
    if (k !== today) {
      const back = head.createEl('button', { cls: 'lmp-small-btn', text: t('Torna a questa settimana') });
      back.addEventListener('click', () => this.navigate({ mode: 'week' }, { push: false }));
    } else head.createDiv({ cls: 'lmp-week-now', text: t('Questa settimana') });
    navBtn('chevron-right', t('Settimana successiva'), () => shift(1));

    // Prima le cose brevi (lettura, articolo di studio), poi il programma completo.
    const readingEl = wrap.createDiv();
    if (wt) this.weekStudyCard(wrap, wt);
    await this.weekMeeting(readingEl, wrap.createDiv(), k, token);
  }

  async weekMeeting(readingEl, el, k, token) {
    const status = el.createDiv({ cls: 'lmp-empty', text: t('Carico il programma…') });
    const [res, base] = await Promise.all([this.plugin.meetingWeek(k).catch((e) => ({ error: e })), this.plugin.baseAnswers()]);
    if (token !== this.renderToken) return;
    status.remove();
    if (!res || res.error) {
      const box = el.createDiv('lmp-week-card');
      box.createEl('h3', { text: t('Adunanza infrasettimanale') });
      box.createDiv({
        cls: 'lmp-empty',
        text:
          !res || /non disponibile per|not available for/.test(res.error.message)
            ? t('Programma non disponibile per questa settimana.')
            : t('Programma non disponibile ({msg}). Se sei offline, riprova quando sei connesso.', { msg: res.error.message }),
      });
      return;
    }
    const { id, items } = res;
    const d = this.lib.byDocId.get(id);
    const bible = this.plugin.bible;
    const refOf = (seg) => refFromCodes(seg[1], seg[2] || undefined);
    // Lettura biblica: il titolo con il link ai capitoli (es. "GEREMIA 49-50")
    const ri = items.findIndex((x) => x.k === 'h2' && !x.s && x.x.some((t) => Array.isArray(t)));
    if (ri >= 0) {
      const box = readingEl.createDiv('lmp-week-card lmp-week-reading');
      box.createEl('h3', { text: t('Lettura biblica') });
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
    box.createEl('h3', { text: t('Adunanza infrasettimanale') });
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
          const ta = body.appendChild(this.plugin.answerBox(id, tag, t('La tua risposta'), base));
          this.aiField(ta, () => this.weekAiCtx(items, i, k));
        }
        continue;
      }
      // "(10 min)" da solo: accanto al titolo della parte; all'inizio di un paragrafo: in grigio.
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
          // Scrittura: il popup col testo (Lampada, JW Library®), come nei documenti.
          if (Array.isArray(seg)) {
            body.querySelectorAll('.lmp-week-verse').forEach((e) => e.remove());
            return this.plugin.showHover({ kind: 'jw', ref: refOf(seg), el: a, pinned: true });
          }
          const doc = !Array.isArray(seg) && this.lib.byDocId.get(seg.doc);
          // Pubblicazione che non è nel vault (cantici, opuscoli…): sul sito, dal numero del documento.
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
            // Testo citato preso dall'EPUB
            card.createDiv({ cls: 'lmp-ref-label', text: seg.t });
            for (const t of seg.ex) card.createDiv({ cls: 'lmp-ref-text', text: t });
          }
        });
      }
    }
    if (d) {
      this.weekParLinks(body, d, lines);
      const b = box.createEl('button', { cls: 'lmp-small-btn', text: t('Apri nella biblioteca') });
      b.addEventListener('click', () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id }));
    }
  }

  /**
   * Righe del programma → paragrafi della Guida nel vault (stesso testo, senza link e punteggiatura). Toccata una riga, come
   * nei documenti: si colora e compare il pulsante del pannello di studio, che apre la Guida su quel paragrafo col pannello.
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

  /** Icone delle estensioni accanto a un link (hook urlButton, es. la trascrizione di un video); dopo run() si ridisegna. */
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

  /** Immagine del programma con didascalia e testo alternativo (senza file nel vault: solo i testi). */
  weekFigure(el, it) {
    const f = linkDest(this.app, it.file, '');
    if (!f && !it.alt && !it.cap) return;
    const fig = el.createEl('figure', { cls: 'lmp-week-figure' });
    if (f) {
      fig.createEl('img', { attr: { src: fileSrc(this.app, f), alt: it.alt || '', loading: 'lazy' } });
    }
    if (it.cap) fig.createEl('figcaption', { cls: 'lmp-img-caption', text: it.cap });
    if (it.alt && it.alt !== it.cap) fig.createDiv({ cls: 'lmp-img-alt', text: it.alt, attr: { 'data-label': t("Descrizione dell'immagine") } });
  }

  /** Rimando a una pubblicazione del vault: i paragrafi citati (al massimo 4), tocca per aprirla lì. */
  async weekPubCard(card, d, seg) {
    card.createDiv({ cls: 'lmp-ref-label', text: `${d.pub.title}${d.issue && d.issue !== 'altro' ? ` · ${issueLabel(d.issue)}` : ''} — ${d.title}` });
    const pars = [];
    for (let p = seg.a; p && p <= seg.b && pars.length < 4; p++) pars.push(p);
    card.addEventListener('click', () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id, par: seg.a || undefined }));
    if (!pars.length) {
      card.createDiv({ cls: 'lmp-ref-text', text: t('Tocca per aprire.') });
      return;
    }
    let found = false;
    for (const p of pars) {
      const txt = card.createDiv('lmp-ref-text');
      if (await fillPar(this.plugin, txt, d, p)) found = true;
      else txt.remove();
    }
    if (!found) card.createDiv({ cls: 'lmp-ref-text', text: t('Tocca per aprire.') });
    if (seg.b - seg.a + 1 > pars.length) card.createDiv({ cls: 'lmp-ref-text lmp-week-more', text: t('Continua nella pubblicazione…') });
  }

  weekStudyCard(el, d) {
    const box = el.createDiv('lmp-week-card lmp-week-study');
    box.createEl('h3', { text: t('Studio Torre di Guardia') });
    const row = box.createDiv({ cls: 'lmp-week-article', attr: { role: 'button', tabindex: '0' } });
    row.createDiv({ cls: 'lmp-week-article-title', text: d.title });
    row.createDiv({ cls: 'lmp-week-article-sub', text: `${t('La Torre di Guardia')} · ${issueLabel(d.issue)}` });
    const go = () => this.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id });
    row.addEventListener('click', go);
    row.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  }

  pubTile(grid, p) {
    const tile = grid.createDiv({ cls: `lmp-lib-tile cat-lib-${p.category}` });
    const cover = this.lib.pubCover(p);
    const art = tile.createDiv('lmp-lib-cover');
    if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), loading: 'lazy', alt: '' } });
    else this.fakeCover(art, p);
    tile.createDiv({ cls: 'lmp-lib-tile-title', text: p.title });
    tile.createDiv({ cls: 'lmp-lib-tile-meta', text: p.issues ? t('{n} numeri', { n: p.issues.length }) : p.docs.length === 1 ? t('1 documento') : t('{n} documenti', { n: p.docs.length }) });
    tile.addEventListener('click', () => this.navigate({ mode: 'pub', sym: p.symbol }));
  }

  /** Copertina disegnata per le pubblicazioni senza immagine: titolo e simbolo, nel colore della categoria. */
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
      if (label.kind !== 'Capitolo') kind.setText(t(label.kind));
    };
    if (d.label !== undefined) fill(d.label);
    else (this.pendingLabels = this.pendingLabels || []).push([d, fill]);
  }

  /** Legge i numeri dei capitoli dopo aver disegnato l'elenco, un po' per volta. */
  async fillLabels(token) {
    const queue = this.pendingLabels || [];
    this.pendingLabels = [];
    for (let i = 0; i < queue.length; i += 12) {
      if (token !== this.renderToken) return;
      await Promise.all(queue.slice(i, i + 12).map(([d, fill]) => this.lib.docLabel(d).then(fill)));
    }
  }

  /* ---------------- pubblicazione ---------------- */

  pubHeader(wrap, p, docs, subtitle, issue = '') {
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
    const del = head.createEl('button', { cls: 'clickable-icon lmp-lib-del', attr: { 'aria-label': issue ? t('Togli questo numero') : t('Togli la pubblicazione') } });
    setIcon(del, 'trash-2');
    del.addEventListener('click', () => this.askRemove(p, issue));
  }

  /** Pubblicazione aperta senza salvarla: lo dice, e si può scaricare davvero. */
  tempSource(el, p, issue) {
    el.createSpan({ text: t('Solo lettura: non è salvata, chiudendo Obsidian sparisce.') });
    const b = el.createEl('button', { cls: 'mod-cta', text: t('Scarica') });
    b.addEventListener('click', () => this.getRemote(b, { symbol: p.symbol, issue, title: p.title }));
  }

  /** Lingue (codici) in cui c'è questa pubblicazione, oltre a quella attuale. */
  async pubLangsOf(p) {
    const cur = pubLang(this.plugin.settings);
    const others = BIBLE_LANGS.filter(([code]) => code !== cur);
    const there = await Promise.all(others.map(([code]) => hasInLang(this.plugin, code, ['', '.epub', '.wol'].map((x) => p.symbol + x))));
    return others.filter((_, i) => there[i]).map(([code]) => code);
  }

  /**
   * Menu delle lingue della pubblicazione (ogni lingua è una biblioteca a parte): ✓ quella attuale, il nome se lì c'è già
   * (apre lo stesso documento, numero o pubblicazione), "Scarica in English" (EPUB da jw.org) se lì c'è la Bibbia,
   * altrimenti si passa a quella lingua e si scarica prima la Bibbia. d: il documento aperto, se c'è.
   */
  async pubLangMenu(evt, p, issue, d) {
    const menu = new Menu();
    await this.pubLangItemsOf(menu, p, issue, d);
    menu.showAtMouseEvent(evt);
  }

  /** "Altre opzioni" di Obsidian con l'interfaccia nativa (guscio.js onPaneMenu). */
  fillMenu(menu) {
    menu.addItem((i) => i.setTitle(t('Aspetto del testo…')).setIcon('type').onClick(() => new ReadingModal(this.plugin).open()));
  }

  /** Barra verticale (guscio.js): Scarica, fuori dai documenti (lì servono precedente e successivo). */
  railActions() {
    if (this.state.mode === 'doc') return [];
    return [['download', t('Scarica pubblicazioni…'), () => new EpubImportModal(this.plugin).open()]];
  }

  /** Pulsante Lingua della barra (guscio.js): la stessa pagina in un'altra lingua e, in un documento, la lingua affiancata. */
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

  /** Lingue affiancate di un documento: solo questa, affianca una lingua, il modo, copia le evidenziazioni. */
  par2Items(menu, d, file, have, copy = true) {
    const par2 = this.plugin.ui.libPar2;
    const on = have.includes(par2);
    const mode = this.plugin.ui.libPar2Mode || 'cols';
    menu.addItem((it) => it.setTitle(t('Solo questa lingua')).setChecked(!on).onClick(() => this.setPar2(null)));
    for (const code of have) menu.addItem((it) => it.setTitle(t('Affianca: {lingua}', { lingua: langName(code) })).setChecked(code === par2).onClick(() => this.setPar2(code)));
    menu.addSeparator();
    for (const [k, label, icon] of this.par2Modes())
      menu.addItem((it) => it.setTitle(label).setIcon(icon).setChecked(k === mode).onClick(() => {
        this.plugin.ui.libPar2Mode = k;
        this.setPar2(on ? par2 : have[0]);
      }));
    if (!copy) return;
    menu.addSeparator();
    menu.addItem((it) => it.setTitle(t('Copia le evidenziazioni in un’altra lingua…')).setIcon('languages').onClick(() => this.copyMarksToLang(d, file, have)));
  }

  par2Modes() {
    return [['cols', t('In colonne'), 'columns-2'], ['below', t('Sotto ogni paragrafo'), 'rows-2'], ['lines', t('Interlineare, frase per frase'), 'list']];
  }

  async pubLangItemsOf(menu, p, issue, d) {
    const cur = pubLang(this.plugin.settings);
    const [have, bibles] = await Promise.all([this.pubLangsOf(p), Promise.all(BIBLE_LANGS.map(([code]) => hasBibleIn(this.plugin, code)))]);
    BIBLE_LANGS.forEach(([code, name], i) => {
      menu.addItem((it) => {
        if (code === cur) return it.setTitle(name).setChecked(true);
        if (have.includes(code)) return it.setTitle(name).onClick(() => this.openInLang(code, p, issue, d));
        it.setTitle(bibles[i] ? t('Scarica in {lingua}', { lingua: name }) : t('Scarica in {lingua} (con la Bibbia)', { lingua: name }))
          .setIcon('download')
          .onClick(() => this.downloadInLang(code, name, p, issue, d));
      });
    });
  }

  /**
   * Passa alla lingua code e apre lì la stessa pagina. Il documento: stesso id (l'id dei documenti di JW è uguale in tutte le
   * lingue), altrimenti (EPUB, id diversi) quello nella stessa posizione del numero, se i documenti sono tanti quanti.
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
   * Scarica la pubblicazione (o il numero) nella lingua code, e prima la Bibbia di quella lingua se manca (serve per i
   * versetti). Dalla pubblicazione: apre quella lingua. Da un documento (d): si resta qui, con la nuova lingua affiancata.
   */
  async downloadInLang(code, name, p, issue, d) {
    const back = pubLang(this.plugin.settings);
    let done = false;
    try {
      // Con un altro formato lo si sa solo scaricando
      if (this.plugin.downloadFormat() === 'epub' && !(await epubInfo(code, p.symbol, issue || ''))) return new Notice(t('Su jw.org non c’è un EPUB in {lingua} di questa pubblicazione.', { lingua: name }));
      if (await hasBibleIn(this.plugin, code)) await this.plugin.setPubLang(code);
      else await downloadBible(this.plugin, code); // poi passa da sola a quella lingua
      done = !!(await this.plugin.downloadPub(p.symbol, issue || '', () => {}, p.category));
      if (!done) new Notice(t('Su jw.org non c’è questa pubblicazione in {lingua}.', { lingua: name }));
      if (done && !d) await this.plugin.openLibraryAt(issue ? { mode: 'issue', sym: p.symbol, issue } : { mode: 'pub', sym: p.symbol });
    } catch (e) {
      if (!e.cancelled) new Notice(`${t('Scarica in {lingua}', { lingua: name })}: ${e.message || e}`);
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

  /** Da dove arriva la pubblicazione (o il numero), dai fornitori: { text, action?: { label, run } }. */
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

  /** Numero di un periodico nella griglia: copertina, mese, una riga sotto (meta); tocco = apre il numero. */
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
    // Un periodico ha una pagina sola, quella della sua categoria per anni
    const cat = p.issues && !p.temp && this.lib.categories().find((c) => c.pubs.includes(p));
    if (cat && cat.pubs.every((x) => x.issues)) {
      this.state = { mode: 'cat', cat: cat.id };
      return this.renderCat();
    }
    const wrap = this.mainEl.createDiv('lmp-lib-page');
    if (p.issues) {
      this.pubHeader(wrap, p, p.issues[0].docs, t('{n} numeri · {m} articoli', { n: p.issues.length, m: p.docs.length }));
      let year = '';
      let grid = null;
      for (const iss of p.issues) {
        const y = iss.key.slice(0, 4);
        if (y !== year) {
          year = y;
          wrap.createEl('h4', { cls: 'lmp-section-title', text: /^\d{4}$/.test(y) ? y : t('Altro') });
          grid = wrap.createDiv('lmp-lib-grid lmp-lib-grid-issues');
        }
        this.issueTile(grid, p, iss, t('{n} articoli', { n: iss.docs.length }));
      }
      return;
    }
    this.pubHeader(wrap, p, p.docs, p.docs.length === 1 ? t('1 documento') : t('{n} documenti', { n: p.docs.length }));
    let docs = p.docs;
    // Opere molto grandi (es. Perspicacia): indice alfabetico
    if (docs.length > 300) {
      const letters = [...new Set(docs.map((d) => norm(d.title).replace(/[^a-z]/g, '').charAt(0).toUpperCase()).filter(Boolean))].sort();
      const bar = wrap.createDiv('lmp-lib-letters');
      const letter = this.state.letter || letters[0];
      for (const l of letters) {
        const b = bar.createEl('button', { cls: `lmp-lib-letter${l === letter ? ' is-active' : ''}`, text: l });
        b.addEventListener('click', () => this.navigate({ mode: 'pub', sym: p.symbol, letter: l }, { push: false }));
      }
      const filter = wrap.createEl('input', { type: 'search', cls: 'lmp-lib-search', attr: { placeholder: t('Cerca in {nome}…', { nome: p.title }) } });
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
    // Con l'indice della pubblicazione (toc: id dei documenti e gruppi { t, items }, come in JW Library®) i documenti
    // seguono il suo ordine e i gruppi hanno un titolo; quelli fuori dall'indice vanno in fondo.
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
    this.pubHeader(wrap, p, iss.docs, `${issueLabel(iss.key)} · ${t('{n} articoli', { n: iss.docs.length })}`, iss.key);
    const list = wrap.createDiv('lmp-lib-doclist');
    for (const d of iss.docs) this.docRow(list, d);
  }

  /* ---------------- documento ---------------- */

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
    // Lingua: apre o scarica il documento in un'altra lingua; le lingue affiancate solo se c'è già in un'altra.
    this.pubLangsOf(d.pub).then((have) => {
      if (token !== this.renderToken) return;
      pubLangButton(this.plugin, top, (evt) => this.pubLangMenu(evt, d.pub, d.issue !== 'altro' ? d.issue : '', d));
      if (!have.length) return;
      const par2 = this.plugin.ui.libPar2;
      const on = have.includes(par2);
      const mode = this.plugin.ui.libPar2Mode || 'cols';
      const MODES = this.par2Modes();
      // Pillola come «IT», con l'icona della modalità; accesa mostra le due lingue («IT · EN»).
      const code = (c) => (JW_LANGS[c] || c).toUpperCase();
      const b = top.createEl('button', { cls: 'lmp-lang-btn lmp-par2-btn', attr: { 'aria-label': on ? t('Lingue affiancate: {lingua}', { lingua: langName(par2) }) : t('Affianca un’altra lingua') } });
      b.toggleClass('is-active', on);
      setIcon(b.createSpan('lmp-lang-btn-icon'), (MODES.find(([k]) => k === mode) || MODES[0])[2]);
      if (on) b.createSpan({ text: `${code(pubLang(this.plugin.settings))} · ${code(par2)}` });
      b.addEventListener('click', (evt) => {
        const menu = new Menu();
        // con l'interfaccia nativa la copia delle evidenziazioni sta nel pulsante Lingua della barra
        this.par2Items(menu, d, file, have, !(this.inShell && nativeChrome()));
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
      wrap.createDiv({ cls: 'lmp-empty', text: t('File del documento non trovato.') });
      return;
    }
    const text = await readFile(this.app, file);
    if (token !== this.renderToken) return;
    let body = stripFrontmatter(text)
      .replace(/<!--[\s\S]*?-->/g, '')
      // codici dei paragrafi (^p12): non si leggono, ma segnano il paragrafo per le evidenziazioni
      .replace(/[ \t]+\^p(\d+)[ \t]*$/gm, ' <span class="lmp-pid lmp-pid-$1"></span>')
      .replace(/[ \t]+\^[\w-]+[ \t]*$/gm, '');
    const label = findDocLabel(body);
    if (label) {
      const lines = body.split('\n');
      lines.splice(label.line, 1);
      body = lines.join('\n');
      wrap.createDiv({ cls: 'lmp-lib-doc-kicker', text: `${t(label.kind)} ${label.num}` });
    }
    const titleEl = wrap.createEl('h1', { cls: 'lmp-lib-doc-title', text: d.title });
    // Il titolo lo mostriamo noi: togli il primo titolo del documento se è lo stesso.
    // Nel file non ha il codice del paragrafo: è quello dopo il paragrafo precedente (serve alle evidenziazioni).
    const key = norm(d.title).replace(/[^a-z0-9]/g, '').slice(0, 24);
    body = body.replace(/^#{1,2}\s+(.+)$/m, (h, t, at) => {
      if (!norm(t).replace(/[^a-z0-9]/g, '').startsWith(key)) return h;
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
    else markBoxes(content, t('Riquadro'));
    this.docBody = wrap;
    this.docWrap = wrap;
    window.setTimeout(() => token === this.renderToken && this.updatePubRef(), 400);
    this.wrapDocWords(wrap);
    this.applyDocMarks();
    this.renderImageText(d, file, content, token);
    // Senza attendere: i campi possono arrivare da un'estensione.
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

  /**
   * Le evidenziazioni del documento nella stessa pagina di un'altra lingua (stesso documento, paragrafi ^pN uguali):
   * finestra con lingua e modo. Le parole si contano come nel lettore: ogni paragrafo passa da renderMd e wrapDocWords.
   */
  copyMarksToLang(d, file, langs) {
    const marks = this.plugin.marksForDoc(d.id);
    if (!marks.length) return new Notice(t('In questo documento non ci sono evidenziazioni.'));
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
      label: t('in questo documento'),
      langs,
      source: async () => parts(await readFile(this.app, file), file.path),
      target: async (code) => {
        const o = await this.docInLang(code, d).catch(() => null);
        const text = o && (await this.app.vault.adapter.read(o.path).catch(() => null));
        return text ? parts(text, o.path) : null;
      },
    }).open();
  }

  /** Lingua da affiancare ai documenti (null = nessuna): vale per tutti i documenti che la hanno. */
  setPar2(code) {
    this.plugin.ui.libPar2 = code;
    this.plugin.requestSave();
    this.navigate({ ...this.state }, { push: false });
  }

  /**
   * Lo stesso documento in un'altra lingua, dagli indici di quella lingua: stesso id (uguale in tutte le lingue),
   * altrimenti la stessa posizione tra i documenti della pubblicazione, se sono tanti quanti. { path, title } o null.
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
   * Lingue affiancate: dopo ogni paragrafo (data-pid) lo stesso paragrafo nell'altra lingua (^pN uguale in tutte le
   * lingue, come in JW Library). Largo: in due colonne allineate; stretto o a pagine: sotto, più piccolo.
   */
  async renderParallel(d, wrap, token) {
    const code = this.plugin.ui.libPar2;
    if (!code || code === pubLang(this.plugin.settings)) return;
    const o = await this.docInLang(code, d).catch(() => null);
    // Dal disco: le cartelle nascoste delle altre lingue non sono elencate (fileAt vede solo la lingua in uso).
    const text = o && (await this.app.vault.adapter.read(o.path).catch(() => null));
    if (token !== this.renderToken) return;
    if (!text) return; // non c'è in quella lingua: solo il testo di sempre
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
      if (!md || isLabelBlock(block)) continue; // «La tua risposta»: il campo resta subito sotto
      const el = createDiv('lmp-par2');
      // Senza il codice del paragrafo e senza le immagini, che sono già nel testo principale.
      await renderMd(this.app, md.replace(/[ \t]+\^p\d+[ \t]*$/, '').replace(/!\[\[[^\]]*\]\]/g, ''), el, file.path, this.comp);
      if (token !== this.renderToken) return;
      // Interlineare: ogni frase con sotto la sua; se le frasi non si abbinano con sicurezza, il paragrafo intero sotto.
      if (mode === 'lines' && interline(block, textOf(el))) continue;
      block.addClass('lmp-par2-src');
      block.after(el);
    }
    if (this.pager) this.pager.layout();
  }

  /**
   * Immagini: la riga subito sotto senza codice di paragrafo è la didascalia e si mostra come tale; il testo alternativo
   * (quando si conosce) va sotto la didascalia, con l'etichetta «Descrizione dell'immagine».
   */
  async renderImageText(d, file, content, token) {
    const figs = [...content.querySelectorAll('.internal-embed[src]')]
      .filter((e) => /\.(png|jpe?g|gif|webp|avif)$/i.test(e.getAttribute('src')))
      .map((e) => {
        const block = e.closest('p') || e;
        const next = block.nextElementSibling;
        // wrapDocWords ha già tolto i codici (.lmp-pid) e messo data-pid sul blocco.
        const cap = next && next.tagName === 'P' && !next.dataset.pid && !next.querySelector('[data-pid], .lmp-pid, .internal-embed') ? next : null;
        if (cap) cap.addClass('lmp-img-caption');
        return { e, block, cap };
      });
    // Elenchi con il numero già nel testo ("1. **1.** Domanda"): senza il numero dell'elenco, se no si legge "1. 1.".
    for (const ol of content.querySelectorAll('ol')) {
      const items = [...ol.children].filter((li) => li.tagName === 'LI');
      if (items.length && items.every((li, i) => +(/^(\d+)\.\s/.exec(li.innerText.trim()) || [])[1] === i + (ol.start || 1))) ol.addClass('lmp-ol-plain');
    }
    // Etichetta breve ripetuta subito sotto ("Immagine A" due volte nel file esportato): basta una.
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
      (cap || block).after(createDiv({ cls: 'lmp-img-alt', text: alt, attr: { 'data-label': t("Descrizione dell'immagine") } }));
    }
  }

  /**
   * Paragrafi numerati come in JW Library (data-pid) e parole contate con la stessa regola,
   * così le evidenziazioni del backup cadono sulle parole giuste. Il numero del paragrafo (<sup>) non conta.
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
        // Rimandi alle note in calce rimasti come testo ("[^1]"): JW Library non li conta come parole.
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

  /** Dove sei: il paragrafo aperto nel pannello, altrimenti il primo visibile. */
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

  /** Campi "La tua risposta" come in JW Library: la risposta del backup o quella scritta qui, modificabile. */
  async renderAnswerFields(d, wrap, token) {
    const labels = [...wrap.querySelectorAll('[data-pid]')].filter((b) => ANSWER_RE.test(b.textContent.trim()));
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
      // Lampadina discreta dentro ogni campo: propone qualche spunto di commento per la domanda.
      for (const ta of tas) this.aiField(ta, () => this.docAiCtx({ label: block }), undefined, this.answerRef(block));
    }
  }

  /** Lampadina dentro un campo di risposta: prompt rapidi, poi gli spunti sotto il campo, con "Usa" per metterli lì. */
  aiField(ta, getCtx, qpid, reference) {
    const wrap = createDiv('lmp-answer-wrap');
    ta.before(wrap);
    wrap.appendChild(ta);
    const btn = wrap.createEl('button', { cls: 'clickable-icon lmp-ai-btn', attr: { 'aria-label': t('Spunti per il commento') } });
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
   * Per la risposta sotto `label`: la domanda e i suoi paragrafi (gli stessi ^pN in tutte le lingue) come testo, nella lingua
   * `code` (null = quella che stai leggendo). Serve alla traduzione della risposta per usare le parole della pubblicazione.
   */
  answerRef(label) {
    const blocks = [...this.docWrap.querySelectorAll('[data-pid]')];
    const q = blocks[blocks.indexOf(label) - 1];
    // Come in docAiCtx: la domanda e i paragrafi fino alla domanda dopo (una domanda di ripasso: solo lei).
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

  /** Spunti su un paragrafo (o sul testo selezionato), nel pannello del paragrafo. */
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
   * Domanda e paragrafi per un paragrafo qualsiasi: se è una domanda, i paragrafi che seguono; altrimenti il paragrafo
   * stesso e la domanda stampata prima (se c'è), con il suo campo di risposta per "Usa".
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
   * Contesto per gli spunti in un documento. Al modello vanno l'articolo intero, la domanda e i suoi paragrafi, le
   * scritture citate con note di studio, note in calce, riferimenti a margine e "Citato in", e le tue note sui paragrafi.
   */
  async docAiCtx({ label, q, used, focus }) {
    const d = this.currentDoc();
    // Paragrafo scelto (non una domanda): i commenti parlano di quello.
    const chosen = !label && Array.isArray(used) && used.length === 1;
    const blocks = [...this.docWrap.querySelectorAll('[data-pid]')];
    if (label) q = blocks[blocks.indexOf(label) - 1];
    // Domanda di ripasso ("Come rispondereste?", senza numero): riguarda tutto l'articolo. Prima qui finivano
    // come "paragrafi della domanda" le altre domande del riquadro e il cantico finale.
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
    // Solo la domanda e i suoi paragrafi: con l'articolo intero il modello rispondeva quasi uguale per ogni paragrafo.
    // L'articolo intero serve alle domande di ripasso, che lo riassumono (e a un documento senza domande né paragrafi scelti).
    const whole = review || !used.length;
    const mine = new Set([q, ...used]);
    const parIds = new Map();
    for (const b of blocks) {
      if (isLabelBlock(b) || !blockText(b) || (!whole && !mine.has(b))) continue;
      const id = sources.add(this.parLabel(+b.dataset.pid), blockText(b), { par: +b.dataset.pid });
      if (id) parIds.set(b, id);
    }
    // Immagini: testo alternativo e didascalia, con il paragrafo che le precede (toccando la fonte si va lì).
    for (const el of this.docWrap.querySelectorAll('.lmp-img-alt, p.lmp-img-caption')) {
      const prev = blocks.filter((b) => b.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      if (!whole && !mine.has(prev)) continue;
      const pid = prev ? +prev.dataset.pid : null;
      const where = pid ? this.parLabel(pid) : t('Paragrafo');
      sources.add(where === t('Paragrafo') ? t('Immagine') : t('Immagine dopo {where}', { where }), blockText(el), pid ? { par: pid } : {});
    }
    const refs = new Map();
    for (const b of [q, ...used].filter(Boolean))
      for (const a of b.querySelectorAll('a[href*="bible="]')) {
        const codes = codesFromJwUrl(a.getAttribute('href'));
        const ref = codes && refFromCodes(codes[0], codes[1]);
        const lbl = ref && ref.chapter && this.plugin.bible.refLabel(ref);
        if (lbl && !refs.has(lbl)) refs.set(lbl, ref);
      }
    // L'articolo intero (e le immagini) è uguale per tutte le domande dell'articolo: resta in cache (vedi aiChat).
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

  /** Contesto per un campo della Guida per l'adunanza: la parte del programma, le scritture e i paragrafi citati. */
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
    // La domanda è la riga subito sopra il campo (in "Gemme spirituali" ce ne sono due); il resto della parte fa da contesto.
    const last = part.filter((it) => it.k === 'p').pop();
    const q = last ? last.x.map(segText).join('').replace(/^\(\d+\s+min\)\s*/, '') : '';
    // "Quali gemme spirituali avete trovato?": il contesto è la lettura biblica della settimana, non il programma.
    if (/gemme spirituali|spiritual gems/i.test(q) && /lettura|reading/i.test(q)) {
      const reading = items.find((x) => x.k === 'h2' && !x.s && x.x.some((t) => Array.isArray(t)));
      const link = reading && reading.x.find((t) => Array.isArray(t));
      const ctx = link && (await this.readingAiCtx(link, q));
      if (ctx) return ctx;
    }
    const sources = new SourceList();
    const text = (it) => (it.k === 'img' ? [it.cap, it.alt].filter(Boolean).join(' — ') : it.x.map(segText).join(''));
    const label = (it) => (it.k === 'h3' ? t('Parte del programma') : it.k === 'img' ? t('Immagine del programma') : t('Guida per l’adunanza'));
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
    return { title: t('Guida per l’adunanza, {settimana}', { settimana: weekLabel(k) }), question: q, paragraphIds: ids, sources, notes: [] };
  }

  /**
   * Gemme spirituali: i capitoli della lettura (in cache, uguali per ogni richiesta della settimana), poi per ogni
   * versetto note di studio, note in calce, "Citato in" e riferimenti a margine, e le tue note che citano i versetti.
   * `link` è il link della lettura nel programma: [testo, codice inizio, codice fine].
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
        sources.add(t('Mia nota «{nome}» (cita {ref})', { nome: e.path.split('/').pop().replace(/\.md$/, ''), ref: bible.refLabel(r) }), e.snippet, { note: e.path, line: e.line });
      }
    await addScriptureSources(this.plugin, refs, sources, '', { maxVerses: Infinity, citesFirst: true, maxMargin: 30, maxCites: 30 });
    return {
      title: t('Lettura biblica della settimana: {ref}', { ref: `${bible.refLabel({ book: a.book, chapter: a.chapter })}${b.chapter !== a.chapter ? `-${b.chapter}` : ''}` }),
      question: `${q} ${t("(Ogni commento parte da un versetto preciso della lettura, che va nominato all'inizio, e aggiunge un dettaglio che lo rende prezioso: una nota di studio, un riferimento a margine o una pubblicazione che lo cita. Tre versetti diversi.)")}`,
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

  /** Fonte di uno spunto: paragrafo dell'articolo, versetto (nel pannello "approfondisci") o pubblicazione citata. */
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
   * Note di JW Library sul documento, come nell'app: un quadratino nel margine sulla riga dove inizia
   * l'evidenziazione collegata (del suo colore), o all'inizio del paragrafo. Toccandolo si apre il
   * pannello del paragrafo con la nota. A destra, un segno sui paragrafi usati come fonte da schede SCRABB.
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
        const btn = crumbs.createSpan({ cls: 'lmp-doc-notes-btn', attr: { 'aria-label': t('Tutte le note del documento') } });
        setIcon(btn.createSpan(), 'sticky-note');
        btn.createSpan({ text: notes.length === 1 ? t('1 nota') : t('{n} note', { n: notes.length }) });
        btn.addEventListener('click', () => this.openNotesPane());
      }
    }
    this.layoutDocNoteSquares();
    // quiet: il file è cambiato da sé (o dopo un salvataggio già ridisegnato): un modulo aperto non si chiude
    if (this.paneMode && !(quiet && this.paneEl && this.paneEl.querySelector('.lmp-note-form'))) this.renderLibPane();
  }

  /** Blocco del paragrafo; se manca nel file esportato, il più vicino prima di lui. */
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
   * Nome del paragrafo come lo si legge nella pagina: "par. 3", "domanda 4", il titolo per i titoletti.
   * (Il numero interno di JW Library, ^p11, non coincide con quello stampato.)
   */
  parLabel(pid) {
    const b = this.docWrap && this.docWrap.querySelector(`[data-pid="${pid}"]`);
    if (!b) return t('Paragrafo');
    const sup = b.querySelector('sup');
    if (sup && /^\d+$/.test(sup.textContent.trim())) return t('par. {n}', { n: sup.textContent.trim() });
    const txt = ownBlock(b).textContent.replace(/\s+/g, ' ').trim();
    const q = /^(\d+(?:[-–]\d+)?)\.\s/.exec(txt);
    if (q) return t('domanda {n}', { n: q[1] });
    if (/^H[1-6]$/.test(b.tagName)) return txt.length > 40 ? `${txt.slice(0, 40)}…` : txt;
    return t('Paragrafo');
  }

  /** Schede SCRABB che usano un paragrafo di questo documento come fonte. */
  docFonti(par) {
    const d = this.currentDoc();
    const sc = this.plugin.scrabb;
    if (!d || !d.file || !sc || !sc.ready) return [];
    return sc.fontiOf(d.file, par);
  }

  /** Quadratini delle note (a sinistra) e segni delle schede SCRABB (a destra), riga per riga. */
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
    for (const f of this.docFonti()) {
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

  /** Nota collegata a un'evidenziazione del documento aperto. */
  markNote(mid) {
    return mid ? (this.docNotes || []).find((x) => x.mark && x.mark.id === mid && x.pid != null) : null;
  }

  /* ---------- video delle trascrizioni ---------- */

  /** Piccolo lettore sopra il testo, col video di jw.org (dal link «Guarda il video» della nota), da `seconds`. */
  async playVideoAt(seconds) {
    const d = this.lib.byDocId.get(this.state.doc);
    if (!d) return;
    const href = (this.docWrap && this.docWrap.querySelector('a[href*="lank="]')?.getAttribute('href')) || '';
    const lank = decodeURIComponent((/[?&]lank=([^&#]+)/.exec(href) || [])[1] || d.id);
    const lang = (/[?&]wtlocale=([^&#]+)/.exec(href) || [])[1] || 'I';
    let p = this.videoPlayer;
    if (!p || p.lank !== lank) {
      this.closeVideo();
      const box = this.bodyEl.createDiv('lmp-video');
      const bar = box.createDiv('lmp-video-bar');
      bar.createSpan({ cls: 'lmp-video-title', text: d.title });
      const quality = bar.createEl('button', { cls: 'lmp-video-q', attr: { 'aria-label': t('Qualità del video') } });
      const full = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': t('Schermo intero') } });
      setIcon(full, 'maximize');
      const x = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': t('Chiudi') } });
      setIcon(x, 'x');
      x.addEventListener('click', () => this.closeVideo());
      const video = box.createEl('video', { attr: { controls: '', playsinline: '', preload: 'metadata' } });
      full.addEventListener('click', () => {
        // iPhone: solo il video a schermo intero (webkitEnterFullscreen); altrove lo standard
        if (video.requestFullscreen && !(Platform.isIosApp && video.webkitEnterFullscreen)) video.requestFullscreen().catch(() => {});
        else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      });
      p = this.videoPlayer = { lank, doc: this.state.doc, box, video, quality, files: [] };
      try {
        const r = await requestUrl({ url: `https://b.jw-cdn.org/apis/mediator/v1/media-items/${encodeURIComponent(lang)}/${encodeURIComponent(lank)}?clientType=www` });
        p.files = ((r.json && r.json.media && r.json.media[0] && r.json.media[0].files) || []).filter((f) => f.progressiveDownloadURL).sort((a, b) => a.frameHeight - b.frameHeight);
        if (!p.files.length) throw new Error(t('video non trovato'));
      } catch (e) {
        if (this.videoPlayer === p) this.closeVideo();
        new Notice(t('Non riesco ad aprire il video ({msg}). Se sei offline, riprova quando sei connesso.', { msg: e.message || e }));
        return;
      }
      if (this.videoPlayer !== p) return;
      quality.addEventListener('click', (evt) => {
        const menu = new Menu();
        for (const f of p.files)
          menu.addItem((it) => it.setTitle(f.label).setChecked(f === p.file).onClick(() => {
            this.plugin.ui.videoQuality = f.label;
            this.plugin.requestSave();
            this.setVideoFile(p, f);
          }));
        menu.showAtMouseEvent(evt);
      });
      // la qualità scelta l'ultima volta; se no sul telefono la più leggera che si vede bene, sul computer fino a 720p
      const max = Platform.isPhone ? 360 : 720;
      this.setVideoFile(p, p.files.find((f) => f.label === this.plugin.ui.videoQuality) || p.files.filter((f) => f.frameHeight <= max).pop() || p.files[0]);
    }
    const v = p.video;
    const go = () => {
      v.currentTime = seconds;
      v.play().catch(() => {});
    };
    if (v.readyState >= 1) go();
    else v.addEventListener('loadedmetadata', go, { once: true });
  }

  /** Cambia la qualità: si riprende dallo stesso punto (e si continua, se andava). */
  setVideoFile(p, f) {
    const v = p.video;
    const at = v.currentTime;
    const going = p.file && !v.paused;
    p.file = f;
    p.quality.setText(f.label);
    v.src = f.progressiveDownloadURL;
    if (!at) return;
    v.addEventListener('loadedmetadata', () => {
      v.currentTime = at;
      if (going) v.play().catch(() => {});
    }, { once: true });
  }

  closeVideo() {
    const p = this.videoPlayer;
    if (!p) return;
    this.videoPlayer = null;
    p.video.pause();
    p.video.removeAttribute('src');
    p.video.load();
    p.box.remove();
  }

  /* ---------- pannello laterale della biblioteca ---------- */

  /** Tocco su un paragrafo col pannello chiuso: il paragrafo resta in evidenza e per qualche secondo compare l'icona del pannello di studio. */
  offerParPane(block, pid, open = () => this.openParPane(pid)) {
    const btn = this.bodyEl.createEl('button', { cls: 'lmp-par-offer', attr: { 'aria-label': t('Apri il pannello di studio') } });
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

  /** Il paragrafo toccato resta colorato finché non ne tocchi un altro (o fuori dai paragrafi). */
  pickPar(block) {
    if (this.pickedPar && this.pickedPar !== block) this.pickedPar.removeClass('is-par-picked');
    this.pickedPar = block;
    if (block) block.addClass('is-par-picked');
  }

  /**
   * Aprire o chiudere il pannello cambia lo spazio del testo (più stretto, o a pagine più basse): si resta sullo stesso
   * punto. Aprendo, il paragrafo del pannello resta visibile sopra il foglio dal basso.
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

  /** Pulsante della barra laterale destra di Obsidian (guscio.js): il pannello del paragrafo scelto o in cima, o lo chiude. */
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
    this.pickPar(null); // ora lo segna il pannello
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

    const handle = pane.createDiv({ cls: 'lmp-pane-handle', attr: { 'aria-label': t('Ingrandisci o riduci') } });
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
      header.createDiv({ cls: 'lmp-pane-title', text: `${t('Note')} · ${d.title}` });
      iconBtn('x', t('Chiudi'), () => this.closeLibPane());
      pane.appendChild(content);
      const notes = (this.docNotes || []).slice().sort((a, b) => (a.pid ?? 1e9) - (b.pid ?? 1e9));
      if (!notes.length) content.createDiv({ cls: 'lmp-empty', text: t('Nessuna nota su questo documento.') });
      let last = undefined;
      let list = null;
      for (const x of notes) {
        if (x.pid !== last) {
          last = x.pid;
          const pl = x.pid != null ? this.parLabel(x.pid) : t('Documento');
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
    iconBtn('chevron-up', t('Paragrafo precedente'), () => i > 0 && this.openParPane(pids[i - 1]));
    iconBtn('chevron-down', t('Paragrafo successivo'), () => i >= 0 && i < pids.length - 1 && this.openParPane(pids[i + 1]));
    iconBtn('x', t('Chiudi'), () => this.closeLibPane());

    // Azioni: copia, collega a SCRABB, apri in JW Library
    const actions = pane.createDiv('lmp-actions');
    const tools = actions.createDiv('lmp-tools');
    const tool = (icon, label, fn) => {
      const b = tools.createEl('button', { cls: 'clickable-icon lmp-tool lmp-tool-labeled', attr: { 'aria-label': label } });
      setIcon(b.createSpan(), icon);
      b.createSpan({ cls: 'lmp-tool-text', text: label });
      b.addEventListener('click', fn);
    };
    const parText = () => (block ? blockText(block).replace(/^\d+\s+/, '') : '');
    tool('waypoints', t('Collega a SCRABB'), () => this.linkToScrabb(pid, parText()));
    tool('copy', t('Copia'), async () => {
      await navigator.clipboard.writeText(parText());
      new Notice(t('Paragrafo copiato'));
    });
    tool('smartphone', 'JW Library®', () => window.open(`jwlibrary:///finder?docid=${d.id}&par=${pid}`));
    tool('lightbulb', t('Spunti'), (evt) => this.aiOnParagraph(evt, pid));
    pane.appendChild(content);
    // Domande libere all'AI su questo paragrafo (solo con la chiave OpenRouter): la conversazione resta per paragrafo.
    if ((this.plugin.settings.openrouterKey || '').trim()) {
      this.paneChats = this.paneChats || new Map();
      const key = `${this.state.doc}:${pid}`;
      if (!this.paneChats.has(key)) this.paneChats.set(key, { turns: [] });
      if (this.paneChats.size > 30) this.paneChats.delete(this.paneChats.keys().next().value);
      const ask = renderAskBox(this.plugin, () => this.docAiCtx({ ...this.docAiFocus(pid) }), this.paneChats.get(key), (t) => this.openCommentSource(t, pid));
      content.prepend(ask);
    }
    if (this.paneAi && this.paneAi.doc === this.state.doc && this.paneAi.pid === pid) content.prepend(this.paneAi.box);

    // Note come in JW Library®: quelle importate e quelle scritte qui, su qualsiasi paragrafo.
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
    noteActions.createEl('button', { cls: 'mod-cta lmp-add-note', text: t('+ Aggiungi nota') }).addEventListener('click', () => newNote());
    if (this.pendingNote && this.pendingNote.pid === pid) {
      const { title, mark } = this.pendingNote;
      this.pendingNote = null;
      newNote({ title, mark });
      notesSec.parentElement.scrollIntoView({ block: 'start' });
    }
    // Schede SCRABB che usano il paragrafo come fonte
    const fonti = this.docFonti(pid);
    if (fonti.length) {
      const sec = this.libSection(content, t('SCRABB'), fonti.length);
      const chips = sec.createDiv('scrabb-chips');
      for (const { e } of fonti) {
        const chip = chips.createSpan({ cls: `scrabb-chip scrabb-t-${e.tipo}`, attr: { 'aria-label': t(SCRABB_TYPES[e.tipo].label) } });
        chip.createSpan('scrabb-dot');
        chip.createSpan({ text: e.name });
        chip.addEventListener('click', () => this.plugin.showInScrabb(e.path));
      }
    }
    // Scritture citate nel paragrafo, con il testo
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
      const sec = this.libSection(content, t('Scritture'), refs.length);
      for (const r of refs) {
        const item = sec.createDiv('lmp-ref');
        item.createDiv({ cls: 'lmp-ref-label', text: r.label });
        const txt = item.createDiv({ cls: 'lmp-ref-text', text: '…' });
        this.plugin.bible.previewRef(r.ref, r.label).then((x) => (x ? fillVerses(this.plugin, txt, x.data, x.ref, x.verses) : txt.setText(''))).catch(() => txt.setText(''));
        // si entra nel versetto qui nel pannello (approfondimenti e riferimenti), senza lasciare la pubblicazione
        item.addEventListener('click', () => this.goDeep(r.ref));
      }
    }
    // Altre pubblicazioni citate nel paragrafo (rimandi della biblioteca o di JW Library®)
    const pubs = block ? this.citedPubs(block) : [];
    if (pubs.length) {
      const sec = this.libSection(content, t('Pubblicazioni'), pubs.length);
      for (const x of pubs) {
        const item = sec.createDiv('lmp-ref');
        item.createDiv({ cls: 'lmp-ref-label', text: x.label || (x.doc ? x.doc.title : '') });
        const txt = item.createDiv({ cls: 'lmp-ref-text' });
        if (!x.doc) txt.setText(t('Non è nella biblioteca: si apre in JW Library®.'));
        else {
          txt.setText(`${x.doc.pub.title} · ${x.doc.title}`);
          const r = await this.lib.citedIn(x.doc, x.pars, x.label);
          if (token !== this.libPaneToken) return;
          if (r.missing) {
            item.addClass('is-missing');
            txt.setText(t('Nella biblioteca c’è solo un estratto di «{titolo}», senza il punto citato. Tocca per aprirlo su jw.org.', { titolo: x.doc.title.replace(/^[“"«]+|[”"»]+$/g, '') }));
          } else if (r.pars.length) {
            const p = await fillPar(this.plugin, txt, x.doc, r.pars[0], { max: 240 });
            if (token !== this.libPaneToken) return;
            // citazione lunga (o di più paragrafi): il resto qui, senza aprire la pubblicazione
            if (p && (p.length > 240 || r.pars.length > 1)) {
              const more = item.createEl('button', { cls: 'lmp-ref-more', text: t('Leggi di più') });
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
      content.createDiv({ cls: 'lmp-empty', text: t('Nessuna nota, scheda o scrittura su questo paragrafo. Seleziona del testo per evidenziarlo o collegarlo a una scheda SCRABB.') });
    this.layoutDocNoteSquares();
  }

  /**
   * Link di un paragrafo ad altre pubblicazioni: documenti della biblioteca ([[file#^pN]] o jwlibrary:…docid=) con i
   * paragrafi citati, e link di JW Library® a documenti che non ci sono. Niente versetti.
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

  /** Modulo per scrivere o modificare una nota sul paragrafo pid (vedi noteForm in ui.js). */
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

  /** Testo evidenziato di un'evidenziazione del documento aperto. */
  docMarkText(m) {
    return [...(this.docWrap ? this.docWrap.querySelectorAll(`.lmp-w[data-mid="${m.id}"], .lmp-sp[data-mid="${m.id}"]`) : [])]
      .map((e) => e.textContent)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Come nella Bibbia: evidenzia la selezione e apre una nota sul paragrafo con il testo evidenziato come titolo. */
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
    if (known) return this.openParPane(known.pid); // ha già una nota: si apre quella
    this.applyDocMarks();
    const pid = info.ranges[0].v;
    this.pendingNote = { pid, title: info.text.replace(/\s+/g, ' ').trim(), mark: mark.id };
    this.openParPane(pid);
  }

  /* ---------- approfondire un versetto senza lasciare la pubblicazione ---------- */

  goDeep(ref, reset) {
    if (reset) this.paneDeep = [];
    this.paneDeep = [...(this.paneDeep || []), ref];
    this.renderLibPane();
  }

  /**
   * Un versetto citato nel paragrafo: testo, approfondimenti, note in calce e riferimenti.
   * Ogni riferimento (o versetto citato negli approfondimenti) porta un livello più in giù; ← risale.
   */
  async renderDeepVerse(pane, header, iconBtn, content, token) {
    const bible = this.plugin.bible;
    const stack = this.paneDeep;
    const ref = stack[stack.length - 1];
    const up = () => {
      stack.pop();
      this.renderLibPane();
    };
    iconBtn('arrow-left', stack.length > 1 ? t('Torna a {ref}', { ref: bible.refLabel(stack[stack.length - 2]) }) : t('Torna al paragrafo'), up);
    header.createDiv({ cls: 'lmp-pane-title', text: bible.refLabel(ref) });
    iconBtn('book-open', t('Apri nella Bibbia'), () => this.plugin.openReader(ref));
    iconBtn('external-link', t('Apri in una nuova scheda'), () => this.plugin.openReaderInNewTab(ref));
    iconBtn('x', t('Chiudi'), () => this.closeLibPane());
    pane.appendChild(content);
    content.addClass('lmp-deep');

    // Percorso: ¶3 › Genesi 2:16 › Luca 19:10 (tocca un passo per tornarci)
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
    // le note del versetto indicato hanno la loro sezione qui sotto
    if (!fillVerses(this.plugin, deepText, data, ref, shownVerses, { notes: last > first })) deepText.setText(t('Testo non trovato.'));
    const book = bible.byNum.get(ref.book);
    const label = bible.refLabel(ref);
    const sc = this.plugin.scrabb;
    const hasAi = !!(this.plugin.settings.openrouterKey || '').trim() && !!data;
    const acts = content.createDiv('lmp-deep-actions');
    const act = (text, fn) => acts.createEl('button', { cls: 'lmp-small-btn', text }).addEventListener('click', fn);
    act(t('Apri nella Bibbia'), () => this.plugin.openReader(ref));
    if (sc && sc.ready) act(t('Collega a SCRABB'), () => linkVerseToScrabb(this.plugin, label, () => this.renderLibPane()));

    // AI sul versetto, con lo stesso contesto della Bibbia (capitolo, note, approfondimenti, "Citato in").
    const verses = [];
    for (let v = first; data && v <= last; v++) verses.push(v);
    const getCtx = () => verseAiCtx(this.plugin, data, ref.verse ? verses : null, label);
    const onSource = (t) => (t && t.verse ? this.goDeep(t.verse) : this.openCommentSource(t, this.panePar));
    let aiAnchor = acts;
    if (hasAi) {
      act(t('Spunti'), (evt) =>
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
      aiAnchor = renderAskBox(this.plugin, getCtx, this.paneChats.get(key), onSource, t('Chiedi qualcosa su questo versetto…'));
      acts.after(aiAnchor);
      if (this.paneAi && this.paneAi.doc === this.state.doc && this.paneAi.deep === label) aiAnchor.after(this.paneAi.box);
    }
    let shown = 0;

    // Le tue note sul versetto (di sola lettura qui: la matita apre il file)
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
        const edit = head.createEl('button', { cls: 'clickable-icon lmp-note-edit', attr: { 'aria-label': t('Apri nel file delle note') } });
        setIcon(edit, 'pencil');
        edit.addEventListener('click', () => this.plugin.openNoteAt(noteFile, line));
        if (md) renderMd(this.app, md, c.createDiv('lmp-md lmp-note-card-body'), noteFile.path, this.paneComp);
      };
      for (const b of parsed.blocks) card(b.title && b.title !== 'Nota' ? b.title : t('Nota'), b.content, b.start);
      const free = noteFreeText(parsed.rest);
      if (free) card(t('Appunti'), free, 0);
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

    // Bibbia con riferimenti (1987), come nella Bibbia: i riferimenti a margine portano un livello più in giù.
    if (book && ref.verse) {
      shown++;
      const sec = this.libSection(content, paneLabel('Bibbia con riferimenti'));
      renderRbi8Verse(this.plugin, sec, ref, {
        alive: () => token === this.libPaneToken && sec.isConnected,
        onRef: (link, to) => this.goDeep(to),
        refresh: () => this.renderLibPane(),
      }).catch((e) => console.warn('[lampada] Bibbia con riferimenti', e));
    }

    // Dove ne hai scritto nelle tue note
    if (book && ref.verse) {
      const cites = this.plugin.noteIndex.cites(book.num, ref.chapter, ref.verse).filter((e) => !noteFile || e.path !== noteFile.path);
      if (cites.length) {
        shown++;
        const sec = this.libSection(content, t('Nelle mie note'), new Set(cites.map((e) => e.path)).size);
        renderNoteCites(this.plugin, sec, cites, (file, line, evt) => this.plugin.openNoteAt(file, line, evt));
      }
    }

    // Pubblicazioni che citano il versetto (toccane una per aprirla qui al paragrafo)
    const cited = details && details.sections.find((x) => x.title === 'Citato in');
    if (cited) {
      shown++;
      const sec = this.libSection(content, t('Citato in'));
      await renderCitedIn(this.plugin, sec, cited.body, src, this.paneComp);
      if (token !== this.libPaneToken) return;
    }
    // Schede SCRABB che citano il versetto
    const ents = sc && sc.ready && book && ref.verse ? sc.lookup(book.num, ref.chapter, ref.verse) : [];
    if (ents.length) {
      shown++;
      const sec = this.libSection(content, t('SCRABB'), ents.length);
      const chips = sec.createDiv('scrabb-chips');
      for (const e of ents) {
        const chip = chips.createSpan({ cls: `scrabb-chip scrabb-t-${e.tipo}`, attr: { 'aria-label': t(SCRABB_TYPES[e.tipo].label) } });
        chip.createSpan('scrabb-dot');
        chip.createSpan({ text: e.name });
        chip.addEventListener('click', () => this.plugin.showInScrabb(e.path));
      }
    }
    if (!shown) content.createDiv({ cls: 'lmp-empty', text: t('Nessun approfondimento per questo versetto.') });

    // Versetti citati dentro gli approfondimenti: anche loro portano un livello più in giù.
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
        // pubblicazione della biblioteca ("Citato in"): anteprima dei paragrafi, poi si apre qui o in una scheda nuova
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

  /** Approfondimenti: i blocchi incorporati (![[file#^id]]) si mostrano con il loro testo. */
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
    head.createDiv({ cls: 'lmp-note-card-title', text: n.title && n.title !== 'Nota' ? n.title : t('Nota') });
    const edit = head.createEl('button', { cls: 'clickable-icon lmp-note-edit', attr: { 'aria-label': t('Modifica') } });
    setIcon(edit, 'pencil');
    edit.addEventListener('click', () => {
      card.hide();
      this.docNoteForm(list, n, x.pid, () => card.show(), card);
    });
    const open = head.createEl('button', { cls: 'clickable-icon lmp-note-edit', attr: { 'aria-label': t('Apri nel file delle note') } });
    setIcon(open, 'file-text');
    open.addEventListener('click', () => this.plugin.openNoteAt(n.file, n.line));
    // Testo di JW Library: gli a capo sono quelli scritti nell'app.
    if (n.content) await renderMd(this.app, n.content.replace(/([^\n])\n(?!\n)/g, '$1  \n'), card.createDiv('lmp-md lmp-note-card-body'), n.file.path, this.paneComp || this.comp);
    const meta = [n.tags.length ? n.tags.map((t) => this.plugin.tagLabel(t)).join(' · ') : '', n.date.replace(/\*/g, '')].filter(Boolean).join(' · ');
    if (meta) card.createDiv({ cls: 'lmp-note-card-meta', text: meta });
  }

  /** Collega un paragrafo (o il testo selezionato) a una scheda SCRABB esistente o nuova. */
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
    new ScrabbPickModal(this.plugin, { placeholder: t('Collega {par} a una scheda (illustrazione, principio, persona…)', { par: pl }), allowCreate: true }, async (e) => {
      if (e.create) {
        new ScrabbNewModal(this.plugin, { name: e.name, tipo: 'illustrazione', fonti: [link], body: text ? `> ${text}\n> — ${link}` : '' }, refresh).open();
        return;
      }
      await sc.addFonte(e, link, text);
      new Notice(t('{par} collegato a {nome}', { par: `${pl.charAt(0).toUpperCase()}${pl.slice(1)}`, nome: e.name }));
      refresh();
    }).open();
  }

  /** Parole selezionate in un documento, raggruppate per paragrafo. */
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
      const dot = bar.createEl('button', { cls: `lmp-color-dot hl-${h.id}`, attr: { 'data-color': h.id, 'aria-label': t('Evidenzia: {colore}', { colore: t(h.label) }) } });
      dot.addEventListener('click', () => this.applySelection(h.id));
    }
    const erase = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Rimuovi evidenziazione') } });
    setIcon(erase, 'eraser');
    erase.addEventListener('click', () => this.applySelection(null));
    const note = (this.selNote = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Nota sul testo selezionato') } }));
    setIcon(note, 'sticky-note');
    note.addEventListener('click', () => this.noteFromSelection());
    const scr = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Collega a una scheda SCRABB') } });
    setIcon(scr, 'waypoints');
    scr.addEventListener('click', () => {
      const info = this.selInfo;
      if (!info) return;
      window.getSelection().removeAllRanges();
      this.hideSelectionBar();
      this.linkToScrabb(info.ranges[0].v, info.text);
    });
    const copy = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Copia') } });
    setIcon(copy, 'copy');
    copy.addEventListener('click', async () => {
      if (!this.selInfo) return;
      await navigator.clipboard.writeText(this.selInfo.text);
      new Notice(t('Testo copiato'));
      this.hideSelectionBar();
    });
    const ai = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Spunti sul testo selezionato') } });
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
    if (known) this.renderDocNotes(true); // il quadratino prende il colore nuovo
  }

  /** Link nei documenti: altri documenti si aprono qui, i versetti nel lettore della Bibbia. */
  onLinkClick(evt) {
    const target = evt.target;
    if (!(target instanceof HTMLElement)) return;
    const a = target.closest('a');
    if (!a) {
      const sel = window.getSelection();
      if (this.state.mode !== 'doc') return;
      // Minuti delle trascrizioni dei video (`03:21`): il video parte da lì.
      const code = this.docWrap && this.docWrap.hasClass('is-video') && target.closest('code');
      const ts = code && /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(code.textContent.trim());
      if (ts) return this.playVideoAt(+(ts[1] || 0) * 3600 + +ts[2] * 60 + +ts[3]);
      // Doppio tocco su un paragrafo (sul telefono): apre subito il pannello, o lo chiude se è già su quel paragrafo. Sul computer il doppio clic resta
      // per selezionare una parola.
      const tapped = this.docWrap && target.closest('[data-pid]');
      const last = this.lastParTap;
      this.lastParTap = tapped ? { block: tapped, at: Date.now() } : null;
      if (Platform.isMobile && tapped && last && last.block === tapped && Date.now() - last.at < 400 && this.docWrap.contains(tapped)) {
        this.lastParTap = null;
        if (sel) sel.removeAllRanges();
        this.hideSelectionBar();
        const pid = +tapped.dataset.pid;
        // Sul paragrafo già nel pannello lo chiude (come nella Bibbia); altrimenti lo apre lì.
        if (this.paneMode === 'par' && this.panePar === pid) this.closeLibPane();
        else this.openParPane(pid);
        return;
      }
      if (sel && !sel.isCollapsed) return;
      const w = target.closest('.lmp-w[data-mid], .lmp-sp[data-mid]');
      const block = target.closest('[data-pid]');
      // Su un'evidenziazione: la barra per cambiarle colore, toglierla o scriverci una nota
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
      // Pannello già aperto: il tocco lo porta su questo paragrafo (il testo non si sposta). Chiuso: un tocco per sbaglio
      // non deve aprirlo e rimpaginare tutto, quindi si offre solo un pulsante.
      if (this.paneMode) {
        if (this.paneMode !== 'par' || this.panePar !== pid) this.openParPane(pid);
      } else if (this.pickedPar === block) this.pickPar(null); // di nuovo sullo stesso: torna tutto normale
      else this.offerParPane(block, pid);
      return;
    }
    const href = a.getAttribute('href') || '';
    // Versetto citato nel documento: sempre il popup col testo, con Lampada, JW Library® e (in un paragrafo) il pannello
    // per scendere nei riferimenti. ⌘/Ctrl-clic: come prima, nel lettore della Bibbia.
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
    if (ref && ref.chapter) return; // gestito dal lettore della Bibbia
    const d = this.lib.byFile.get(link.split('/').pop().replace(/\.md$/, ''));
    if (d) {
      evt.preventDefault();
      evt.stopPropagation();
      this.openCited(d, ownPars(a.dataset.href || href), a.textContent, evt);
    }
  }

  /**
   * Rimando a una pubblicazione: la sua anteprima in una finestra (si resta dove si è), da lì si apre qui o in una scheda
   * nuova. ⌘/Ctrl-clic: subito in una scheda nuova. Dentro lo stesso documento, o dall'indice della stessa pubblicazione, si va lì.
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
 * La settimana in una scheda (lettura, infrasettimanale con le risposte scritte, Torre di Guardia), per la home della
 * Biblioteca e per "Oggi". `go(stato)` apre uno stato della Biblioteca.
 */
function renderWeekCard(plugin, parent, go) {
    const k = mondayOf(new Date());
    const card = parent.createDiv('lmp-week-home');
    const head = card.createEl('button', { cls: 'lmp-week-entry' });
    setIcon(head.createSpan('lmp-week-entry-icon'), 'calendar-days');
    const tx = head.createSpan();
    tx.createDiv({ cls: 'lmp-week-entry-title', text: t('Adunanze della settimana') });
    tx.createDiv({ cls: 'lmp-week-entry-sub', text: weekLabel(k) });
    setIcon(head.createSpan('lmp-week-entry-go'), 'chevron-right');
    head.addEventListener('click', () => go({ mode: 'week' }));
    const rows = card.createDiv('lmp-week-rows');
    const row = (icon, label, value, fn, done) => {
      const r = rows.createEl('button', { cls: `lmp-week-row${done ? ' is-done' : ''}` });
      setIcon(r.createSpan('lmp-week-row-icon'), done ? 'check-circle-2' : icon);
      r.createSpan({ cls: 'lmp-week-row-label', text: label });
      r.createSpan({ cls: 'lmp-week-row-value', text: value });
      r.addEventListener('click', fn);
    };
    const ownTags = (docId) => new Set(Object.values(plugin.answers).filter((a) => a.doc === String(docId) && (a.v || '').trim()).map((a) => a.tag));
    // Anche la Bibbia: senza, «Geremia 51-52» diventerebbe «-52» (manca il nome del libro).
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
          row('book-open', t('Lettura biblica'), !lbl ? link[0] : x.book === y.book && y.chapter > x.chapter ? `${lbl}-${y.chapter}` : lbl, () => plugin.openReader({ book: x.book, chapter: x.chapter }));
        }
        const tags = mw.items.filter((x) => x.k === 'f').flatMap((x) => x.f);
        const own = ownTags(mw.id);
        const n = tags.filter((tag) => own.has(tag)).length;
        row('users', t('Infrasettimanale'), tags.length ? t('{n}/{tot} risposte', { n, tot: tags.length }) : t('programma'), () => go({ mode: 'week' }), tags.length > 0 && n === tags.length);
      } else row('users', t('Infrasettimanale'), t('apri per scaricare il programma'), () => go({ mode: 'week' }));
      const wt = arts && arts.get(k);
      if (wt) {
        const n = ownTags(wt.id).size;
        row('tower-control', t('Torre di Guardia'), `${wt.title}${n ? ` · ${t('{n} risposte', { n })}` : ''}`, () => go({ mode: 'doc', sym: wt.pub.symbol, doc: wt.id }));
      }
    });
}

export { LibraryView, renderWeekCard };

/** Conferma prima di togliere una pubblicazione (o un numero) dal vault. */
class RemovePubModal extends Modal {
  constructor(app, name, run) {
    super(app);
    Object.assign(this, { name, run });
  }

  onOpen() {
    this.titleEl.setText(t('Togliere dalla biblioteca?'));
    const el = this.contentEl;
    el.createEl('p', { text: t('«{nome}»: note e immagini vengono cancellate dal vault. Le tue note personali e le evidenziazioni restano. Potrai scaricarla di nuovo.', { nome: this.name }) });
    const status = el.createDiv({ cls: 'lmp-bible-dl-status', attr: { 'aria-live': 'polite' } });
    const row = el.createDiv('modal-button-container');
    row.createEl('button', { text: t('Annulla') }).addEventListener('click', () => this.close());
    const ok = row.createEl('button', { cls: 'mod-warning', text: t('Togli') });
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      status.setText(t('Cancello…'));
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
