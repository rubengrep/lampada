import { compare, lang, pubLangs, t, tLabel } from './i18n.js';
import { fillPar, fillVerses } from './quotes.js';
import { ShareModal, bibleUrl } from './share.js';
import { drawReadings } from './readings.js';
import { ItemView, Component, Notice, setIcon, debounce, Platform, Menu, normalizePath } from 'obsidian';
import { GotoModal } from './bible-modals.js';
import { renderBibleDownload } from './bible-epub.js';
import { CITE_CATEGORIES, LIB_VIEW_TYPE } from './library-data.js';
import { interline } from './library-view.js';
import { CopyMarksModal } from './highlight-languages.js';
import { CATEGORIES, HIGHLIGHTS, SECTION_ORDER, VIEW_TYPE, paneOrder, paneLabel, pubLang } from './constants.js';
import { geoPlaces, loadMaps, placeFold } from './maps.js';
import { fileAt, fileMeta, fileSrc, readFile, renderMd } from './file.js';
import { SCRABB_TYPES } from './scrabb-data.js';
import { focusOf, named, renderTimeBar } from './time-bar.js';
import { GEO_LAYERS, renderToday } from './scrabb-geo.js';
import { linkVerseToScrabb } from './scrabb-modals.js';
import { BY_SEA_RE, distanceKm, nameMatcher, placesInText, routeStats, routeToList } from './maps-geo.js';
import { categoryOf, codesFromJwUrl, parseRefLinks, compressVerses, extractBlock, jwTokenText, norm, noteFreeText, parseNoteFile, refFromCodes, splitJwTokens, stripFrontmatter, verseCode } from './text.js';
import { Pager, ReadingModal, pageKey, paintSelBar, placeSelBar, selectMark, selectedMark, showDefinition } from './reading.js';
import { GOSPELS, ParallelModal, aiMenu, GUIDE_FEW, bodyPars, guideBookId, guideOrder, guidePars, guideVerse, quickDefinition, highlightParts, parallelsInChapter, parseGuide, renderRbi8Verse, showAiSuggestions, verseAiCtx, wordStudy } from './study.js';
import { ChapterAudio } from './audio.js';
import { findInPage } from './find-bar.js';
import { unitAt } from './reading-plans.js';
import { PlacesModal, addGoToAction, nativeShell, pubLangItems, noteForm, addViewSwitch, autoHideBars, citedPars, fillCitePreview, hasBibleIn, langName, paneResizer, renderCitedIn, renderNoteCites, pubLangButton, setBarsHidden, viewKeys } from './ui.js';

/* ------------------------------------------------------------------ */
/* Reader view                                                         */
/* ------------------------------------------------------------------ */

class BibleView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.bible = plugin.bible;
    this.state = { mode: 'books' };
    this.history = [];
    this.selected = new Set();
    this.primary = null;
    this.anchor = null;
    this.paneVisible = true;
    this.paneStack = [];
    this.paneComponent = null;
    this.chapterData = null;
    this.renderToken = 0;
    this.paneToken = 0;
    this.hoverPopover = null;
    this.navigationId = 0;
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getIcon() {
    return 'book-open';
  }

  getDisplayText() {
    const s = this.state;
    if (s.mode === 'reader' && s.book) return this.bible.refLabel({ book: s.book, chapter: s.chapter });
    if (s.mode === 'chapters' && s.book) return this.bible.byNum.get(s.book)?.title || t('Bible');
    if (s.mode === 'tags') return t('Tags');
    if (s.mode === 'tag') return this.plugin.tagLabel(s.tag);
    return t('Bible');
  }

  getState() {
    const s = this.state;
    // at: the verse at the top, to reopen Obsidian where you were reading
    const top = s.mode === 'reader' && this.primary == null && this.pager ? this.pager.anchorEl() : null;
    return { mode: s.mode, book: s.book, chapter: s.chapter, tag: s.tag, verse: this.primary ?? undefined, at: top ? +top.dataset.v : undefined };
  }

  async setState(state, result) {
    await super.setState(state, result);
    if (state && state.peek) this.peek = true;
    if (state && (state.book || state.mode)) await this.navigate(state, { push: false });
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass('lmp-view');
    // Phone and tablet: a tap that moves slightly (e.g. on a book of the left column) was taken by Obsidian for
    // a swipe and it opened its sidebar. Here horizontal gestures belong to Lampada (chapter, page): Obsidian skips them.
    root.dataset.ignoreSwipe = 'true';
    this.applyTypography();

    this.toolbarEl = root.createDiv('lmp-toolbar');
    this.bodyEl = root.createDiv('lmp-body');
    this.mainEl = this.bodyEl.createDiv('lmp-main');
    this.paneEl = this.bodyEl.createDiv('lmp-pane');
    paneResizer(this);
    this.pager = new Pager(this, this.mainEl, this.bodyEl, {
      content: () => (this.state.mode === 'reader' && this.chapterData ? this.mainEl.querySelector('.lmp-reader') : null),
      label: () => this.getDisplayText(),
      edge: (d) => this.stepChapter(d),
      settle: () => this.savePlace(),
      anchor: () => (this.primary != null ? this.mainEl.querySelector(`.lmp-verse[data-v="${this.primary}"]`) : null),
    });
    this.popoverEl = root.createDiv('lmp-fn-popover');
    this.popoverEl.hide();
    this.buildSelectionBar();
    this.registerDomEvent(document, 'selectionchange', debounce(() => this.onSelectionChange(), 200, true));
    this.buildToolbar();
    if (Platform.isPhone && this.addAction && !this.inShell) {
      // Obsidian's header already shows the title: the actions go there, the plugin bar is hidden.
      this.addAction('chevron-right', t('Next chapter'), () => this.stepChapter(1));
      this.addAction('chevron-left', t('Previous chapter'), () => this.stepChapter(-1));
      this.addAction('search', t('Search everywhere'), () => this.plugin.openSearch(this));
      this.addAction('bookmark', t('Bookmarks'), () => new PlacesModal(this.plugin, this.herePlace(), 'bookmarks').open());
      this.addAction('history', t('Recently opened'), () => new PlacesModal(this.plugin, null, 'recent').open());
      this.addAction('list', t('Books and chapters'), () => {
        const st = this.state;
        if (st.mode === 'reader' && st.book) this.navigate({ mode: 'chapters', book: st.book });
        else this.navigate({ mode: 'books' });
      });
      addGoToAction(this, 'bible', () => this.navigate({ mode: 'books' }));
      root.addClass('lmp-native-header');
    }

    this.registerDomEvent(this.mainEl, 'click', (evt) => this.onMainClick(evt));
    this.registerDomEvent(this.mainEl, 'mouseover', (evt) => {
      const w = evt.target instanceof HTMLElement && evt.target.closest('[data-mid]');
      const mid = w ? w.dataset.mid : null;
      if (mid === this.hoverMid) return;
      this.hoverMid = mid;
      const links = mid ? (this.noteLinks || []).filter((l) => l.mark && l.mark.id === mid) : [];
      if (links.length) this.showNoteLinks(links);
      else this.showSelectedNoteLinks();
    });
    // Scroll work at most once per frame.
    let scrollFrame = 0;
    this.registerDomEvent(this.mainEl, 'scroll', () => {
      if (scrollFrame) return;
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = 0;
        this.hidePopover();
        this.redrawLinksSoon();
        this.updateProgress();
      });
    }, { passive: true });
    autoHideBars(this, this.mainEl);
    this.registerDomEvent(this.paneEl, 'scroll', () => {
      this.hidePopover();
      this.redrawLinksSoon();
    }, { passive: true });
    this.registerDomEvent(this.paneEl, 'click', (evt) => this.onLinkClick(evt));
    this.registerDomEvent(this.mainEl, 'click', (evt) => this.onNameClick(evt), { capture: true });
    this.registerDomEvent(this.paneEl, 'mouseover', (evt) => this.onLinkHover(evt));

    // No swipe to change chapter: it fired while selecting text. Change with ‹ › (or turning the page in paged mode).

    viewKeys(this, [
      ['ArrowLeft', () => (this.pager.on ? pageKey(this.pager, -1) : (this.stepChapter(-1), false))],
      ['ArrowRight', () => (this.pager.on ? pageKey(this.pager, 1) : (this.stepChapter(1), false))],
      ['ArrowUp', () => (this.primary == null ? true : (this.stepVerse(-1), false))],
      ['ArrowDown', () => (this.primary == null ? true : (this.stepVerse(1), false))],
      ['Escape', () => (this.findBar ? this.findBar.close() : this.clearSelection(), false)],
      ['Mod+F', () => !findInPage(this)],
    ]);

    // Bursts of resizes (bars closing, phone opening): recalculate only once at the end.
    const relayout = debounce(() => this.applyLayout(), 120, true);
    const ro = new ResizeObserver(() => relayout());
    ro.observe(this.bodyEl);
    this.register(() => ro.disconnect());
    this.progressEl = this.bodyEl.createDiv('lmp-progress').createDiv();

    this.registerEvent(this.app.vault.on('create', (f) => this.onVaultChange(f)));
    this.registerEvent(this.app.vault.on('delete', (f) => this.onVaultChange(f)));
    this.registerEvent(this.app.vault.on('rename', (f) => this.onVaultChange(f)));
    this.registerEvent(
      this.app.workspace.on('lampada:index-changed', () => {
        if (this.state.mode !== 'reader' || !this.chapterData) return;
        this.decorateVerses();
        if (this.primary != null && !this.paneStack.length) {
          const n = this.plugin.noteIndex.lookup(this.chapterData.book.num, this.chapterData.chapter, this.primary).length;
          if (n !== this.paneCiteCount) this.renderPane();
        }
      })
    );

    if (!this.renderToken) await this.navigate({ mode: 'books' }, { push: false });
    this.plugin.checkUserDataFile();
  }

  /** Listens to the chapter from the chosen verse (or from the start); again: stops. */
  toggleAudio() {
    if (!this.player) this.player = new ChapterAudio(this);
    if (this.player.audio) this.player.stop();
    else this.player.start();
    this.updateToolbar();
  }

  async onClose() {
    if (this.player) this.player.stop();
    setBarsHidden(this, false);
    this.contentEl.empty();
  }

  onVaultChange(file) {
    const folder = normalizePath(this.plugin.settings.notesFolder || '');
    // Only notes (.md): chats, Syncthing copies and backups in the same folder would bring the pane back to the top.
    if (this.state.mode === 'reader' && file && file.extension === 'md' && file.path.startsWith(folder)) {
      this.decorateVerses();
      this.renderPane();
    }
  }

  applyTypography() {
    this.plugin.applyFont(this.contentEl);
    if (this.pager) this.pager.layout();
  }

  /** How far the reading got: the verse at the top, for "Continue reading" also on another device. */
  savePlace() {
    const d = this.chapterData;
    const el = this.pager.anchorEl();
    if (this.state.mode !== 'reader' || !d || !el) return;
    this.plugin.last = { book: d.book.num, chapter: d.chapter, verse: +el.dataset.v, t: Date.now() };
    this.plugin.savePosition(null, this.plugin.last);
    this.plugin.requestSave();
    const s = this.reading;
    if (!s) return;
    const v = this.plugin.last.verse;
    this.plugin.readingPlans.follow(s, v, false, d.verseCount);
    // The end is in view: the chapter is read after the time for the verses on the screen.
    window.clearTimeout(this.endTimer);
    if (this.endShown()) this.endTimer = window.setTimeout(() => this.reading === s && this.contentEl.isShown() && this.endShown() && this.plugin.readingPlans.follow(s, 0, true, d.verseCount), (d.verseCount - v + 1) * 2000);
  }

  /** The last verse of the chapter is on the screen. */
  endShown() {
    if (this.pager.on) return this.pager.page >= this.pager.pages() - 1;
    const r = [...this.mainEl.querySelectorAll('.lmp-reader .lmp-verse')].pop()?.getBoundingClientRect();
    return !!r && r.height > 0 && r.bottom <= this.mainEl.getBoundingClientRect().bottom + 4;
  }

  /* ---------------- toolbar ---------------- */

  buildToolbar() {
    const tb = this.toolbarEl;
    tb.empty();
    const btn = (icon, label, onClick, cls = '') => {
      const b = tb.createEl('button', { cls: `lmp-tb-btn clickable-icon ${cls}`, attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', onClick);
      return b;
    };
    this.backBtn = btn('arrow-left', t('Back'), () => this.goBack());
    addViewSwitch(tb, this.plugin, 'bible', () => this.navigate({ mode: 'books' }), this.inShell);
    this.titleBtn = tb.createEl('button', { cls: 'lmp-tb-title' });
    this.titleBtn.addEventListener('click', () => {
      const s = this.state;
      if (s.mode === 'reader') this.navigate({ mode: 'chapters', book: s.book });
      else this.navigate({ mode: 'books' });
    });
    tb.createDiv('lmp-tb-spacer');
    this.prevBtn = btn('chevron-left', t('Previous chapter (←)'), () => this.stepChapter(-1), 'lmp-reader-only');
    this.nextBtn = btn('chevron-right', t('Next chapter (→)'), () => this.stepChapter(1), 'lmp-reader-only');
    // Listening: only if an extension provides the audio (chapterAudio hook), see updateToolbar
    this.audioBtn = btn('headphones', t('Listen to the chapter'), () => this.toggleAudio(), 'lmp-reader-only lmp-desktop-only');
    btn('search', t('Search everywhere'), () => this.plugin.openSearch(this));
    // On the phone these are in the ⋯ menu (fillMenu): the bar stays readable, with the full title.
    btn('text-search', t('Find in this page'), () => findInPage(this), 'lmp-reader-only lmp-desktop-only');
    this.parBtn = btn('columns-3', t('Parallel accounts'), () => this.toggleParallels(), 'lmp-reader-only lmp-desktop-only');
    this.outlineBtn = btn('list-tree', t('Chapter outline'), () => this.openOutline(), 'lmp-reader-only lmp-desktop-only');
    this.histBtn = btn('history', t('Recently opened'), () => new PlacesModal(this.plugin, null, 'recent').open(), 'lmp-desktop-only');
    btn('bookmark', t('Bookmarks'), () => new PlacesModal(this.plugin, this.herePlace(), 'bookmarks').open(), 'lmp-desktop-only lmp-rail-keep');
    btn('type', t('Text appearance'), () => new ReadingModal(this.plugin).open(), 'lmp-desktop-only');
    this.paneBtn = btn('panel-right', t('Show/hide study panel'), () => this.togglePane(), `lmp-reader-only lmp-desktop-only${Platform.isPhone ? '' : ' lmp-rail-keep'}`);
    btn('more-vertical', t('More options'), (evt) => this.showMoreMenu(evt));
    this.updateToolbar();
  }

  isPhoneNavigator() {
    return Platform.isPhone && this.leaf && this.plugin.leafLocation(this.leaf) !== 'tab' && this.plugin.settings.readerLocation === 'tab';
  }

  openGoto() {
    new GotoModal(this.plugin, (ref) => this.navigate(ref)).open();
  }

  /** Button of Obsidian's right sidebar, with Lampada in front (shell.js). false = there is no pane here. */
  toggleStudyPane() {
    if (this.state.mode !== 'reader') return false;
    this.togglePane();
    return true;
  }

  togglePane() {
    this.peek = false;
    this.paneVisible = !this.paneVisible;
    this.renderPane();
    this.updateToolbar();
  }

  /**
   * Side-by-side languages (the same choice as the Library, plugin.ui.libPar2): under each verse the same verse
   * in the Bible of the other language. Outside .lmp-verse, so words, highlights and notes don't change.
   */
  par2Key() {
    return `${this.plugin.ui.libPar2 || ''}|${this.plugin.ui.libPar2Mode || 'cols'}`;
  }

  /** In the shell, going back to the Bible: language or mode changed in the Library show up right away. */
  onShown() {
    if (this.state.mode === 'reader' && this.par2Shown !== undefined && this.par2Shown !== this.par2Key()) this.setOtherLang(this.plugin.ui.libPar2);
  }

  async renderOtherLang(wrap, book, chapter, token) {
    this.par2Shown = this.par2Key();
    const code = this.plugin.ui.libPar2;
    if (!code || code === pubLang(this.plugin.settings)) return;
    const other = await this.bible.chapterInLang(code, book.num, chapter).catch(() => null);
    if (!other || token !== this.renderToken) return;
    const mode = this.plugin.ui.libPar2Mode || 'cols';
    // The last piece of each verse (a verse can continue in the following paragraph).
    const last = new Map();
    for (const el of wrap.querySelectorAll('.lmp-verse[data-v]')) last.set(+el.dataset.v, el);
    if (mode === 'lines') {
      // Sentence-by-sentence interlinear, as in the Library. Verses over several poetry lines, or unmatched sentences: under the verse.
      for (const [v, el] of last) {
        const text = this.bible.verseText(other, v);
        if (!text) continue;
        const pieces = wrap.querySelectorAll(`.lmp-verse[data-v="${v}"]`).length;
        if (pieces > 1 || !interline(el, text)) el.after(createSpan({ cls: 'lmp-par2-line lmp-par2-verse', text }));
      }
    } else {
      // Columns or under: the numbered verses, in groups. A group starts with the paragraph where a verse starts and
      // includes the following paragraphs without new verses (the poetry lines): the translation goes after the last one
      // (when narrow it is read below) and, in columns, next to all those lines, from the first.
      const started = new Set();
      const groups = [];
      for (const el of wrap.children) {
        if (!el.matches('p.lmp-p')) {
          if (!el.matches('p')) groups.push(null); // a title closes the group
          continue;
        }
        const vs = [...new Set([...el.querySelectorAll('.lmp-verse[data-v]')].map((x) => +x.dataset.v))].filter((v) => !started.has(v));
        vs.forEach((v) => started.add(v));
        const g = groups[groups.length - 1];
        if (vs.length || !g) groups.push(vs.length ? { ps: [el], vs } : null);
        else g.ps.push(el);
      }
      const boxes = new Map(); // first paragraph of the group → translation
      for (const g of groups) {
        if (!g) continue;
        const box = createDiv('lmp-par2 lmp-par2-bible');
        for (const v of g.vs) {
          const text = this.bible.verseText(other, v);
          if (!text) continue;
          box.createSpan({ cls: 'lmp-par2-vnum', text: String(v) });
          box.appendText(`${text} `);
        }
        if (!box.childNodes.length) continue;
        g.ps.forEach((p) => p.addClass('lmp-par2-src'));
        g.ps[g.ps.length - 1].after(box);
        boxes.set(g.ps[0], box);
      }
      // Grid rows (they only count in columns): each translation from the row of its first paragraph to the last.
      let row = 0;
      const from = new Map();
      for (const el of wrap.children) {
        if (el.hasClass('lmp-par2')) {
          el.style.gridRow = `${from.get(el) || row} / ${row + 1}`;
          continue;
        }
        el.style.gridRow = String(++row);
        if (boxes.has(el)) from.set(boxes.get(el), row);
      }
    }
    wrap.addClass('lmp-par2-on');
    wrap.addClass(`lmp-par2-${mode}`);
    this.pager.refresh();
    this.applyLayout();
  }

  /** Languages with a Bible, besides the one in use (for the ⋯ menu): computed in advance, the menu doesn't wait. */
  async loadOtherLangs() {
    const cur = pubLang(this.plugin.settings);
    const others = pubLangs(this.plugin.settings).map(([c]) => c).filter((c) => c !== cur);
    const ok = await Promise.all(others.map((c) => hasBibleIn(this.plugin, c)));
    this.otherLangs = others.filter((_, i) => ok[i]);
  }

  setOtherLang(code) {
    this.plugin.ui.libPar2 = code;
    this.plugin.requestSave();
    if (this.state.mode !== 'reader') return;
    this.chapterData = null; // same chapter: without this navigate does not redraw it
    this.navigate({ ...this.state }, { push: false });
  }

  showMoreMenu(evt) {
    const menu = new Menu();
    this.fillMenu(menu);
    menu.showAtMouseEvent(evt);
  }

  /** On the phone the options are in Obsidian's ⋮ menu of the tab. */
  onPaneMenu(menu, source) {
    if (super.onPaneMenu) super.onPaneMenu(menu, source);
    if (!Platform.isPhone) return;
    menu.addSeparator();
    this.fillMenu(menu);
  }

  /** Language button: publication language, then translation and side-by-side language. */
  async langItems(menu) {
    await pubLangItems(this.plugin, menu);
    menu.addSeparator();
    this.translationItems(menu);
    if (this.state.mode === 'reader')
      menu.addItem((i) => i.setTitle(t('Copy highlights to another language…')).setIcon('languages').onClick(() => this.copyMarksToLang()));
  }

  /** Bible translations and side-by-side language (with the mode). */
  translationItems(menu) {
    if ((this.bible.bibles || []).length > 1) {
      menu.addSeparator();
      for (const b of this.bible.bibles) menu.addItem((i) => i.setTitle(b.title).setIcon('book').setChecked(b.symbol === this.bible.symbol).onClick(() => this.plugin.setBible(b.symbol)));
      menu.addSeparator();
    }
    const langs = this.otherLangs || [];
    if (langs.length) {
      const par2 = this.plugin.ui.libPar2;
      menu.addItem((i) => i.setTitle(t('This language only')).setIcon('languages').setChecked(!langs.includes(par2)).onClick(() => this.setOtherLang(null)));
      for (const code of langs) menu.addItem((i) => i.setTitle(t('Alongside: {language}', { language: langName(code) })).setIcon('languages').setChecked(code === par2).onClick(() => this.setOtherLang(code)));
      const mode = this.plugin.ui.libPar2Mode || 'cols';
      for (const [k, label, icon] of [['cols', t('In columns'), 'columns-2'], ['below', t('Under each paragraph'), 'rows-2'], ['lines', t('Interlinear, sentence by sentence'), 'list']])
        menu.addItem((i) => i.setTitle(label).setIcon(icon).setChecked(langs.includes(par2) && k === mode).onClick(() => {
          this.plugin.ui.libPar2Mode = k;
          this.setOtherLang(langs.includes(par2) ? par2 : langs[0]);
        }));
      menu.addSeparator();
    }
  }

  fillMenu(menu) {
    const s = this.plugin.settings;
    // compact bar (phone, app mode column): recents and bookmarks move here
    // with the native interface the buttons are already in Obsidian's bar (shell.js syncNative)
    if (!nativeShell(this) && (Platform.isPhone || (this.histBtn && !this.histBtn.offsetParent))) {
      menu.addItem((i) => i.setTitle(t('Bookmarks')).setIcon('bookmark').onClick(() => new PlacesModal(this.plugin, this.herePlace(), 'bookmarks').open()));
      menu.addItem((i) => i.setTitle(t('Recently opened')).setIcon('history').onClick(() => new PlacesModal(this.plugin, null, 'recent').open()));
      menu.addSeparator();
    }
    // Native interface (shell): the buttons of Obsidian's bar are not repeated here (those that don't fit there are
    // added by the shell); languages and translations are in the Language button, the switches in Text appearance.
    const rail = nativeShell(this);
    menu.addItem((i) => i.setTitle(t('Go to reference…')).setIcon('locate').onClick(() => this.openGoto()));
    if (rail) menu.addItem((i) => i.setTitle(t('Books and chapters')).setIcon('list').onClick(() => this.titleBtn.click()));
    else menu.addItem((i) => i.setTitle(t('Books of the Bible')).setIcon('library').onClick(() => this.navigate({ mode: 'books' })));
    if (!rail) this.translationItems(menu);
    menu.addItem((i) => i.setTitle(t('Tags')).setIcon('tags').onClick(() => this.navigate({ mode: 'tags' })));
    if (this.state.mode === 'reader' && this.canLinkLines()) {
      const on = this.plugin.ui.autoLinks !== false;
      menu.addItem((i) => i.setTitle(on ? t('Hide link lines') : t('Show link lines')).setIcon(on ? 'unlink' : 'spline').onClick(() => this.toggleLinkLines()));
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t('Text appearance…')).setIcon('type').onClick(() => new ReadingModal(this.plugin).open()));
    menu.addSeparator();
    if (this.state.mode === 'reader') {
      if (!rail) {
        if (Platform.isPhone) menu.addItem((i) => i.setTitle(t('Find in this page')).setIcon('text-search').onClick(() => findInPage(this)));
        if (Platform.isPhone || (this.outlineBtn && !this.outlineBtn.offsetParent))
          menu.addItem((i) => i.setTitle(t('Chapter outline')).setIcon('list-tree').onClick(() => this.openOutline()));
        // compact bar: the headphones are not visible, listening moves here
        if (this.plugin.has('chapterAudio') && !this.audioBtn.offsetParent)
          menu.addItem((i) => i.setTitle(t('Listen to the chapter')).setIcon('headphones').setChecked(!!(this.player && this.player.audio)).onClick(() => this.toggleAudio()));
        menu.addItem((i) =>
          i
            .setTitle(this.paneVisible ? t('Hide study panel') : t('Show study panel'))
            .setIcon('panel-right')
            .onClick(() => this.togglePane())
        );
        if (this.isGospel())
          menu.addItem((i) => i.setTitle(t('Parallel accounts')).setIcon('columns-3').setChecked(!!this.plugin.ui.parallels).onClick(() => this.toggleParallels()));
        menu.addItem((i) => i.setTitle(t('Copy highlights to another language…')).setIcon('languages').onClick(() => this.copyMarksToLang()));
      }
      const { book, chapter } = this.chapterData || {};
      if (book) menu.addItem((i) => i.setTitle(t('Share…')).setIcon('share-2').onClick(() => new ShareModal(this.app, this.bible.refLabel({ book: book.num, chapter }), bibleUrl(this.plugin.settings, { book: book.num, chapter })).open()));
      if (book?.readingsFile)
        menu.addItem((i) => i.setTitle(t('Pronunciation above the text')).setIcon('a-large-small').setChecked(!!this.plugin.ui.readings).onClick(() => {
          this.plugin.ui.readings = !this.plugin.ui.readings;
          this.plugin.requestSave();
          this.navigate({ ...this.state }, { push: false });
        }));
      menu.addItem((i) => i.setTitle(t('Ideas on the chapter')).setIcon('lightbulb').onClick((evt) => this.bibleAi(evt, null)));
    }
    const here = this.plugin.leafLocation(this.leaf);
    for (const [where, title, icon] of [
      ['tab', 'Sposta in una scheda', 'square'],
      ['left', 'Sposta nella barra laterale sinistra', 'panel-left-open'],
      ['right', 'Sposta nella barra laterale destra', 'panel-right-open'],
    ]) {
      if (where === here) continue;
      menu.addItem((i) =>
        i
          .setTitle(tLabel(title))
          .setIcon(icon)
          .onClick(async () => {
            s.readerLocation = where;
            await this.plugin.saveAll(false);
            this.plugin.openReader(null, where, true);
          })
      );
    }
  }

  updateToolbar() {
    if (!this.toolbarEl) return;
    const s = this.state;
    this.toolbarEl.toggleClass('is-reader', s.mode === 'reader');
    this.backBtn.toggleClass('is-disabled', !this.canGoBack());
    // In the home the selector already says "Bibbia": the title is only needed inside a book or a tag.
    this.titleBtn.setText(s.mode === 'books' || !s.mode ? '' : this.getDisplayText());
    this.paneBtn.toggleClass('is-active', this.paneVisible);
    this.parBtn.toggle(this.isGospel());
    this.audioBtn.toggle(this.plugin.has('chapterAudio'));
    this.audioBtn.toggleClass('is-active', !!(this.player && this.player.audio));
    this.parBtn.toggleClass('is-active', !!this.plugin.ui.parallels);
    this.applyLayout();
  }

  /** View width: margin notes and progress line. */
  applyLayout() {
    if (!this.bodyEl) return;
    this.bodyEl.toggleClass('is-narrow', this.bodyEl.clientWidth < 760);
    this.layoutMarginNotes();
    this.layoutCiteHeat();
    this.updateProgress();
  }

  /**
   * Thin mark to the right of the verses most cited in the publications ("Citato in"), stronger where there are more.
   * Relative to the chapter: only the verses cited at least twice the median (×3 and ×5 for the stronger levels),
   * about 6% of the verses; in chapters where all are cited similarly nothing appears.
   */
  async layoutCiteHeat() {
    const d = this.chapterData;
    const wrap = this.mainEl && this.mainEl.querySelector('.lmp-reader');
    if (this.citeHeatEl) this.citeHeatEl.remove();
    this.citeHeatEl = null;
    if (!d || !wrap || this.state.mode !== 'reader' || this.plugin.ui.citeHeat === false || !d.book.versesFile) return;
    const data = await this.bible.getBookVerses(d.book).catch(() => null);
    if (!data || this.chapterData !== d || !wrap.isConnected || this.citeHeatEl) return;
    const counts = [];
    for (let v = 1; v <= d.verseCount; v++) {
      const sec = ((data[`${d.chapter}:${v}`] || {}).sections || []).find((x) => x.title === 'Citato in');
      const n = sec && sec.md ? (sec.md.match(/^\s*-\s/gm) || []).length : 0;
      if (n) counts.push([v, n]);
    }
    const sorted = Array.from({ length: d.verseCount }, (_, i) => (counts.find((x) => x[0] === i + 1) || [0, 0])[1]).sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)] || 0;
    const levelOf = (n) => (n >= Math.max(5, med * 5) ? 3 : n >= Math.max(4, med * 3) ? 2 : n >= Math.max(3, med * 2) ? 1 : 0);
    const wrapTop = wrap.getBoundingClientRect().top;
    const cs = getComputedStyle(wrap);
    const lineH = parseFloat(cs.lineHeight) || 30;
    const glyph = parseFloat(cs.fontSize) || 19;
    // Several verses on the same line: only one mark, the strongest.
    const lines = new Map();
    for (const [v, n] of counts) {
      const level = levelOf(n);
      const r = level && wrap.querySelector(`.lmp-verse[data-v="${v}"]`)?.getClientRects()[0];
      if (!r) continue;
      const top = r.top - wrapTop;
      const key = Math.round(top / lineH);
      if (!lines.has(key) || lines.get(key).n < n) lines.set(key, { v, n, level, top });
    }
    if (!lines.size) return;
    const layer = (this.citeHeatEl = wrap.createDiv('lmp-cite-heat'));
    for (const x of lines.values()) {
      const m = layer.createDiv({ cls: 'lmp-cite-heat-mark', attr: { 'data-level': String(x.level), 'aria-label': t('{ref} · cited in {n} publications', { ref: `${d.chapter}:${x.v}`, n: x.n }) } });
      m.style.top = `${x.top + (glyph * 1.15 - glyph) / 2}px`;
      m.style.height = `${glyph}px`;
      m.addEventListener('click', (evt) => {
        evt.stopPropagation();
        this.selectVerses([x.v], x.v);
      });
    }
  }

  /** Where you are: the chosen verse, otherwise the first visible one. */
  herePlace() {
    const d = this.chapterData;
    if (this.state.mode !== 'reader' || !d) return null;
    let v = this.primary;
    if (v == null) {
      const el = this.pager.anchorEl();
      v = el ? +el.dataset.v : 1;
    }
    const place = { book: d.book.num, chapter: d.chapter, verse: v };
    return { place, label: this.bible.refLabel(place) };
  }

  /** Thin line at the top: how much is left to the end of the chapter. */
  updateProgress() {
    if (!this.progressEl || !this.mainEl) return;
    const m = this.mainEl;
    const p = m.scrollHeight > m.clientHeight ? m.scrollTop / (m.scrollHeight - m.clientHeight) : 1;
    this.progressEl.style.transform = `scaleX(${Math.min(1, Math.max(0, p)).toFixed(3)})`;
  }

  /** "Separate pane" mode (not on the phone, where the screen can't be split). */
  wantSplit() {
    return !!this.plugin.ui.splitRefs && !Platform.isPhone;
  }

  /**
   * Opens a verse, a library document or a note in a pane next to the reader.
   * The pane is always the same: later clicks change its content.
   */
  async openInSplit(target) {
    const ws = this.app.workspace;
    let leaf = this.splitLeaf;
    let alive = false;
    if (leaf) ws.iterateAllLeaves((l) => (alive = alive || l === leaf));
    if (!alive || leaf === this.leaf) {
      leaf = ws.createLeafBySplit(this.leaf, 'vertical');
      this.splitLeaf = leaf;
    }
    if (target.ref) {
      // In the separate pane the cited verse stays only highlighted: the study pane opens by tapping it.
      if (leaf.view instanceof BibleView) {
        leaf.view.peek = true;
        await leaf.view.navigate(target.ref);
      } else await leaf.setViewState({ type: VIEW_TYPE, active: false, state: { ...target.ref, peek: true } });
    } else if (target.doc) {
      await leaf.setViewState({ type: LIB_VIEW_TYPE, active: false, state: { mode: 'doc', sym: target.doc.pub.symbol, doc: target.doc.id, par: target.par ?? undefined } });
    } else if (target.file) {
      await leaf.openFile(target.file, { active: false, eState: target.line != null ? { line: target.line } : target.subpath ? { subpath: target.subpath } : undefined });
    }
    ws.revealLeaf(leaf);
  }

  /** A file opened from a reference or from "Citato in": in the separate pane, as a library document if it is one. */
  async openFileInSplit(file, subpath) {
    await this.plugin.library.ensureLoaded().catch(() => null);
    const doc = this.plugin.library.byFile && this.plugin.library.byFile.get(file.basename);
    if (doc && !(subpath && subpath.startsWith('#^'))) return this.openInSplit({ doc });
    // Hidden (Obsidian doesn't open it): in the library, at the paragraph.
    if (file.disk) return this.plugin.openFileRaw(file, 'tab', subpath);
    return this.openInSplit({ file, subpath });
  }

  /* ---------------- navigation ---------------- */

  snapshot() {
    const s = this.state;
    return { mode: s.mode, book: s.book, chapter: s.chapter, tag: s.tag, verse: this.primary ?? undefined, scroll: this.mainEl?.scrollTop || 0 };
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
    await this.navigate({ ...prev, noSelect: !prev.verse }, { push: false });
    if (prev.scroll != null && !prev.verse) this.mainEl.scrollTop = prev.scroll;
  }

  stepChapter(delta) {
    if (this.state.mode !== 'reader') return;
    const t = this.bible.adjacentChapter(this.state.book, this.state.chapter, delta);
    if (!t) return;
    this.navigate(t);
  }

  stepVerse(delta) {
    if (this.state.mode !== 'reader' || !this.chapterData) return;
    const max = this.chapterData.verseCount;
    const v = Math.min(max, Math.max(1, (this.primary ?? 0) + delta));
    this.selectVerses([v], v);
    this.scrollToVerse(v);
  }

  async navigate(target, opts = {}) {
    const push = opts.push !== false;
    const token = ++this.renderToken;
    if (!this.mainEl) return;
    try {
      await this.bible.ensureLoaded();
    } catch (e) {
      if (token === this.renderToken) this.renderError(e);
      return;
    }
    if (token !== this.renderToken) return;
    this.clearNoteLinks(); // the line between a word and its note stayed drawn over the next page

    if (target.mode === 'tags' || target.mode === 'tag') {
      if (push && this.state.mode) {
        this.pushHistory();
      }
      this.state = { mode: target.mode, tag: target.tag };
      this.hidePopover();
      this.contentEl.dataset.mode = target.mode;
      this.chapterData = null;
      this.paneStack = [];
      this.selected.clear();
      this.primary = null;
      this.renderPane();
      if (target.mode === 'tags') await this.renderTags(token);
      else await this.renderTag(target.tag, token);
      if (token !== this.renderToken) return;
      this.pager.refresh();
      this.updateToolbar();
      this.leaf.updateHeader?.();
      this.app.workspace.requestSaveLayout();
      return;
    }
    if (this.isPhoneNavigator() && (target.chapter || (target.book && this.bible.byNum.get(+target.book)?.chapters.length === 1 && target.mode !== 'chapters' && target.mode !== 'books'))) {
      // On the phone the tab in the sidebar works as an index: the chapter opens in the main tab.
      const ws = this.app.workspace;
      const side = this.plugin.leafLocation(this.leaf) === 'left' ? ws.leftSplit : ws.rightSplit;
      if (side && side.collapse) side.collapse();
      await this.plugin.openReader({ ...target }, this.plugin.settings.appShell ? undefined : 'tab');
      return;
    }
    let book = target.book ? this.bible.byNum.get(+target.book) : null;
    let mode = target.mode || (target.chapter ? 'reader' : book ? 'chapters' : 'books');
    if (mode !== 'books' && !book) mode = 'books';
    let chapter = target.chapter ? +target.chapter : undefined;
    if (mode === 'chapters' && book.chapters.length === 1) {
      mode = 'reader';
      chapter = book.chapters[0];
    }
    if (mode === 'reader' && !book.chapters.includes(chapter)) chapter = book.chapters[0];

    const sameChapter = this.state.mode === 'reader' && mode === 'reader' && this.state.book === book.num && this.state.chapter === chapter;
    if (push && this.state.mode && !(sameChapter && !target.verse)) {
      this.pushHistory();
    }
    // On to the next chapter: for the reading programs without a daily amount this one is finished.
    if (this.reading && this.chapterData && mode === 'reader' && !sameChapter) {
      const next = this.bible.adjacentChapter(this.reading.b, this.reading.c, 1);
      if (next && next.book === book.num && next.chapter === chapter) this.plugin.readingPlans.follow(this.reading, 0, true, this.chapterData.verseCount, this.endShown());
    }
    if (!sameChapter) this.reading = null;
    this.state = { mode, book: book?.num, chapter };
    this.hidePopover();
    this.contentEl.dataset.mode = mode;

    if (mode === 'books') {
      this.chapterData = null;
      this.paneStack = [];
      this.selected.clear();
      this.primary = null;
      this.renderBooks();
      this.renderPane();
      this.pager.refresh();
    } else if (mode === 'chapters') {
      this.chapterData = null;
      this.paneStack = [];
      this.selected.clear();
      this.primary = null;
      await this.renderChapters(book, token);
      this.renderPane();
      this.pager.refresh();
    } else {
      if (sameChapter && this.chapterData) {
        this.applyTargetSelection(target);
      } else {
        await this.renderReader(book, chapter, target, token);
      }
      if (!(sameChapter && target.verse)) {
        const plans = this.plugin.readingPlans;
        plans.load().then(() => token === this.renderToken && (this.reading = plans.open(book.num, chapter, target.verse ?? target.at)));
      }
      this.plugin.last = { book: book.num, chapter, verse: target.verse ?? target.at, t: Date.now() };
      this.plugin.savePosition(null, this.plugin.last);
      this.plugin.requestSave();
    }
    if (token !== this.renderToken) return;
    this.updateToolbar();
    this.leaf.updateHeader?.();
    this.app.workspace.requestSaveLayout();
  }

  renderError(e) {
    this.mainEl.empty();
    // No Bible in the vault: download it from here.
    if (e && e.noBible) {
      // Also the language change: to go back to a language in which the Bible is already there.
      pubLangButton(this.plugin, this.mainEl.createDiv('lmp-pub-lang-row'));
      return renderBibleDownload(this.plugin, this.mainEl.createDiv('lmp-error'), { onDone: () => this.navigate({ book: 1, chapter: 1 }) });
    }
    const box = this.mainEl.createDiv('lmp-error');
    box.createEl('h3', { text: t('Can’t open the Bible') });
    box.createEl('p', { text: e && e.message ? e.message : String(e) });
    const b = box.createEl('button', { text: t('Open settings') });
    b.addEventListener('click', () => {
      this.app.setting.open();
      this.app.setting.openTabById(this.plugin.manifest.id);
    });
  }

  /* ---------------- home: books ---------------- */

  /** Selector of the Bible in use, if the vault has more than one complete one. */
  biblePicker(parent) {
    const list = this.bible.bibles || [];
    if (list.length < 2) return;
    const sel = parent.createDiv('lmp-bible-pick').createEl('select', { cls: 'dropdown', attr: { 'aria-label': t('Bible') } });
    for (const b of list) sel.createEl('option', { text: b.title, value: b.symbol });
    sel.value = this.bible.symbol;
    sel.addEventListener('change', () => this.plugin.setBible(sel.value));
  }

  renderBooks() {
    const main = this.mainEl;
    main.empty();
    main.scrollTop = 0;
    const wrap = main.createDiv('lmp-home');
    // At the top: the Bible in use (if there is more than one) and the publication language, on the same line.
    const top = wrap.createDiv('lmp-home-top');
    this.biblePicker(top);
    pubLangButton(this.plugin, top);

    const quick = wrap.createDiv('lmp-quick');
    // The last reading, even if done on another device.
    const card = quick.createDiv('lmp-continue');
    card.hide();
    this.plugin.readPositions().catch(() => ({})).then(({ bible }) => {
      const last = [this.plugin.last, bible].filter(Boolean).sort((a, b) => (b.t || 0) - (a.t || 0))[0];
      if (!last || !this.bible.byNum.get(last.book) || !card.isConnected) return;
      setIcon(card.createDiv('lmp-continue-icon'), 'book-open');
      const txt = card.createDiv();
      txt.createDiv({ cls: 'lmp-continue-label', text: t('Continue reading') });
      txt.createDiv({ cls: 'lmp-continue-ref', text: this.bible.refLabel({ book: last.book, chapter: last.chapter, verse: last.verse }) });
      card.addEventListener('click', () => this.navigate({ book: last.book, chapter: last.chapter, at: last.verse }));
      card.show();
    });

    const tagsCard = quick.createDiv('lmp-continue lmp-tags-card');
    setIcon(tagsCard.createDiv('lmp-continue-icon'), 'tags');
    const tagsTxt = tagsCard.createDiv();
    tagsTxt.createDiv({ cls: 'lmp-continue-label', text: t('JW Library® notes') });
    tagsTxt.createDiv({ cls: 'lmp-continue-ref', text: t('Tags') });
    tagsCard.addEventListener('click', () => this.navigate({ mode: 'tags' }));

    this.plugin.renderPlaces(wrap.createDiv(), null, true);

    const tiles = [];
    const group = (title, from, to) => {
      wrap.createEl('h4', { cls: 'lmp-section-title', text: title });
      const legend = wrap.createDiv('lmp-legend');
      for (const cat of CATEGORIES.filter((c) => c.from >= from && c.to <= to)) {
        legend.createSpan({ cls: `lmp-cat-label cat-${cat.id}`, text: tLabel(cat.label) });
      }
      const grid = wrap.createDiv('lmp-book-grid');
      for (const b of this.bible.books.filter((b) => b.num >= from && b.num <= to)) {
        const tile = grid.createDiv({ cls: `lmp-tile cat-${categoryOf(b.num)}` });
        const top = tile.createDiv('lmp-tile-top');
        top.createSpan({ cls: 'lmp-tile-abbr', text: b.abbr });
        top.createSpan({ cls: 'lmp-tile-num', text: String(b.num) });
        tile.createDiv({ cls: 'lmp-tile-name', text: b.title });
        const writer = tile.createDiv('lmp-tile-writer');
        const date = tile.createDiv('lmp-tile-date');
        tile.addEventListener('click', () => this.navigate({ book: b.num }));
        tiles.push({ b, tile, writer, date });
      }
    };
    group(t('Hebrew-Aramaic Scriptures'), 1, 39);
    group(t('Christian Greek Scriptures'), 40, 66);

    Promise.all(tiles.map((t) => this.bible.getBookInfo(t.b).then((info) => ({ ...t, info })))).then((list) => {
      for (const { b, tile, writer, date, info } of list) {
        if (!tile.isConnected) return;
        // "Matteo / Matteo": the writer is shown only if it says something more than the book name.
        writer.setText(info.writer && info.writer !== b.title ? info.writer : '');
        date.setText(info.completed || '');
        const cat = CATEGORIES.find((c) => b.num >= c.from && b.num <= c.to);
        tile.setAttr(
          'title',
          [
            `${b.title}${cat ? ` · ${tLabel(cat.label)}` : ''}`,
            info.writer && t('Writer: {name}', { name: info.writer }),
            info.place && t('Place: {place}', { place: info.place }),
            info.completed && t('Completed: {date}', { date: info.completed }),
            info.period && t('Period: {period}', { period: info.period }),
          ]
            .filter(Boolean)
            .join('\n')
        );
      }
    });
  }

  /* ---------------- tags ---------------- */

  async renderTags(token) {
    const main = this.mainEl;
    main.empty();
    main.scrollTop = 0;
    const wrap = main.createDiv('lmp-tags');
    wrap.createEl('h2', { text: t('Tags') });
    const status = wrap.createDiv({ cls: 'lmp-empty', text: t('Loading notes…') });
    const notes = await this.plugin.collectTaggedNotes();
    if (token !== this.renderToken) return;
    status.remove();
    const counts = new Map();
    for (const n of notes) for (const t of n.tags) counts.set(t, (counts.get(t) || 0) + 1);
    if (!counts.size) {
      wrap.createDiv({ cls: 'lmp-empty', text: t('No tags: import a JW Library® backup or add #tags in the note blocks.') });
      return;
    }
    const input = wrap.createEl('input', { type: 'search', cls: 'lmp-tags-filter', attr: { placeholder: t('Filter tags…') } });
    const list = wrap.createDiv('lmp-tag-list');
    const tags = [...counts.entries()].sort((a, b) => compare(this.plugin.tagLabel(a[0]), this.plugin.tagLabel(b[0])));
    const draw = () => {
      list.empty();
      const q = norm(input.value).trim();
      for (const [tag, n] of tags) {
        const label = this.plugin.tagLabel(tag);
        if (q && !norm(label).includes(q)) continue;
        const row = list.createDiv('lmp-tag-row');
        setIcon(row.createSpan('lmp-tag-icon'), 'tag');
        row.createSpan({ cls: 'lmp-tag-name', text: label });
        row.createSpan({ cls: 'lmp-badge', text: String(n) });
        row.addEventListener('click', () => this.navigate({ mode: 'tag', tag }));
      }
    };
    input.addEventListener('input', draw);
    draw();
  }

  async renderTag(tag, token) {
    const main = this.mainEl;
    main.empty();
    main.scrollTop = 0;
    const wrap = main.createDiv('lmp-tags');
    const head = wrap.createDiv('lmp-tag-head');
    setIcon(head.createSpan('lmp-tag-icon'), 'tag');
    head.createEl('h2', { text: this.plugin.tagLabel(tag) });
    const notes = (await this.plugin.collectTaggedNotes()).filter((n) => n.tags.includes(tag));
    if (token !== this.renderToken) return;
    // First the notes on the Bible, in book/chapter/verse order, then those on the publications.
    notes.sort((a, b) => (a.ref ? 0 : 1) - (b.ref ? 0 : 1) || (a.ref && b.ref ? verseCode(a.ref.book, a.ref.chapter, a.ref.verse || 0).localeCompare(verseCode(b.ref.book, b.ref.chapter, b.ref.verse || 0)) : a.where.localeCompare(b.where)));
    head.createSpan({ cls: 'lmp-badge', text: String(notes.length) });
    for (const n of notes) {
      const card = wrap.createDiv('lmp-tag-note');
      if (n.ref) card.addClass(`cat-${categoryOf(n.ref.book)}`);
      card.createDiv({ cls: 'lmp-tag-note-where', text: n.ref ? this.bible.refLabel(n.ref) : n.where });
      if (n.title) card.createDiv({ cls: 'lmp-tag-note-title', text: n.title });
      if (n.snippet) card.createDiv({ cls: 'lmp-tag-note-text', text: n.snippet });
      const others = n.tags.filter((t) => t !== tag);
      if (others.length) {
        const chips = card.createDiv('lmp-tag-chips');
        for (const t of others) {
          const chip = chips.createSpan({ cls: 'lmp-tag-chip', text: this.plugin.tagLabel(t) });
          chip.addEventListener('click', (evt) => {
            evt.stopPropagation();
            this.navigate({ mode: 'tag', tag: t });
          });
        }
      }
      card.addEventListener('click', (evt) => {
        const file = evt.metaKey || evt.ctrlKey;
        const d = !file && n.doc && this.plugin.library.byDocId?.get(n.doc);
        if (n.ref && !file) this.navigate({ ...n.ref });
        else if (d) this.plugin.openDocNote(d, n.par);
        else {
          const f = this.bible.getFile(n.path);
          if (f) this.plugin.openNoteAt(f, n.line, evt);
        }
      });
    }
  }

  /* ---------------- chapters ---------------- */

  async renderChapters(book, token) {
    await this.plugin.userDataReady;
    if (token !== this.renderToken) return;
    const main = this.mainEl;
    main.empty();
    main.scrollTop = 0;
    const wrap = main.createDiv('lmp-chapters');
    const head = wrap.createDiv({ cls: `lmp-book-head cat-${categoryOf(book.num)}` });
    head.createDiv({ cls: 'lmp-book-head-abbr', text: book.abbr });
    head.createEl('h2', { text: book.title });
    const info = wrap.createDiv('lmp-book-info');
    const links = wrap.createDiv('lmp-book-links');

    const grid = wrap.createDiv('lmp-chapter-grid');
    for (const ch of book.chapters) {
      const cell = grid.createDiv({ cls: 'lmp-chapter-cell', text: String(ch) });
      if (this.plugin.last && this.plugin.last.book === book.num && this.plugin.last.chapter === ch) cell.addClass('is-last');
      const marks = this.plugin.marksFor(book.num, ch);
      if (marks.length) {
        cell.addClass('has-marks');
        cell.setAttr('aria-label', marks.length === 1 ? t('1 highlight') : t('{n} highlights', { n: marks.length }));
        cell.createSpan({ cls: 'lmp-chapter-dot' }).dataset.hl = marks[marks.length - 1].color;
      }
      cell.addEventListener('click', () => this.navigate({ book: book.num, chapter: ch }));
    }

    const file = this.bible.getFile(this.bible.bookPath(book));
    if (!file) return;
    this.bible.getOutline(book).then((items) => {
      if (!items.length || token !== this.renderToken) return;
      const box = wrap.createEl('details', { cls: 'lmp-book-outline' });
      box.open = !!this.plugin.ui.bookOutlineOpen;
      box.addEventListener('toggle', () => {
        this.plugin.ui.bookOutlineOpen = box.open;
        this.plugin.requestSave();
      });
      box.createEl('summary', { text: t('Book outline') });
      this.renderOutline(box, items, { book, pick: (it) => this.navigate({ book: book.num, chapter: it.chapter, at: it.verse }) });
    });
    const text = stripFrontmatter(await readFile(this.app, file));
    if (token !== this.renderToken) return;
    for (const line of text.split('\n')) {
      const m = /^([^:#\-\[][^:]*):\s*\*\*(.+)\*\*\s*$/.exec(line);
      if (m) {
        const row = info.createDiv('lmp-book-info-row');
        row.createSpan({ cls: 'lmp-book-info-key', text: m[1].trim() });
        row.createSpan({ cls: 'lmp-book-info-val', text: m[2].trim() });
      }
      const l = /^- \[\[([^\]|]+)\|([^\]]+)\]\]/.exec(line);
      if (l) {
        const b = links.createEl('button', { cls: 'lmp-book-link', text: l[2] });
        b.addEventListener('click', (evt) => this.app.workspace.openLinkText(l[1], file.path, evt.metaKey || evt.ctrlKey ? 'split' : 'tab'));
      }
    }
  }

  /* ---------------- reader ---------------- */

  async renderReader(book, chapter, target, token) {
    let data;
    try {
      data = await this.bible.getChapter(book.num, chapter);
    } catch (e) {
      if (token === this.renderToken) this.renderError(e);
      return;
    }
    await this.plugin.userDataReady;
    if (book.versesFile) await this.bible.getBookVerses(book).catch(() => null);
    const notes = await this.loadChapterNotes(book, chapter).catch(() => new Map());
    if (token === this.renderToken) this.chapterNotes = notes;
    if (token !== this.renderToken) return;
    this.chapterData = data;
    this.loadOtherLangs();
    if (!(this.inShell && this.inShell.preloading)) this.plugin.addRecent({ book: book.num, chapter });
    this.selected.clear();
    this.primary = null;
    this.paneStack = [];

    const main = this.mainEl;
    main.empty();
    main.scrollTop = 0;
    const wrap = main.createDiv('lmp-reader');
    const titleEl = wrap.createDiv({ cls: 'lmp-chapter-title' });
    titleEl.createSpan({ cls: 'lmp-chapter-title-book', text: book.title });
    titleEl.createSpan({ cls: 'lmp-chapter-title-num', text: book.chapters.length > 1 ? ` ${chapter}` : '' });

    const counters = new Map();
    let refCount = 0;
    // Letter and word of each cross-reference and footnote of the chapter, to show them in the pane (also without the marks in the text)
    const marks = (this.chapterMarks = { key: `${book.num}:${chapter}`, refs: new Map(), fns: new Map() });
    for (const block of data.blocks) {
      if (block.type === 'heading') {
        wrap.createDiv({ cls: 'lmp-book-heading', text: block.text });
        continue;
      }
      const cls = ['lmp-p'];
      if (block.type === 'super') cls.push('lmp-superscription');
      if (block.poetry) cls.push('is-poetry');
      if (block.indent) cls.push('is-indent');
      const p = wrap.createEl('p', { cls: cls.join(' ') });
      for (const seg of block.segs) {
        const span = seg.v ? p.createSpan({ cls: 'lmp-verse', attr: { 'data-v': String(seg.v) } }) : p.createSpan();
        if (seg.marker) {
          const isFirst = seg.v === 1;
          span.createSpan({ cls: isFirst ? 'lmp-num lmp-chnum' : 'lmp-num lmp-vnum', text: seg.marker });
        }
        let word = '';
        for (const tok of seg.tokens) {
          if (tok.t === 'text') word = (/([\p{L}\p{N}’'-]+)[^\p{L}\p{N}]*$/u.exec(tok.s) || [])[1] || word;
          if (tok.t === 'ref') {
            // Letter of the cross-reference (a, b, c… along the chapter, superscription included): the «noto» style shows it.
            const letter = String.fromCharCode(97 + (refCount++ % 26));
            if (seg.v) marks.refs.set(`${seg.v}|${tok.n}`, { l: letter, w: word });
            if (seg.v && this.plugin.settings.showRefMarkers) {
              span.createSpan({ cls: 'lmp-ref-mark lmp-ref-inline', text: '+', attr: { 'data-v': String(seg.v), 'data-r': String(tok.n), 'data-l': letter, 'aria-label': t('References') } });
            }
            continue;
          }
          if (tok.t !== 'text') {
            if (seg.v) marks.fns.set(seg.v, [...(marks.fns.get(seg.v) || []), word]);
            span.createEl('sup', { cls: 'lmp-fn', text: '*', attr: { 'data-fn': tok.n, 'aria-label': t('Footnote') } });
            continue;
          }
          const into = tok.i ? span.createEl('em') : span;
          if (!seg.v) {
            into.appendText(tok.s);
            continue;
          }
          // Each word has its own index (as in JW Library), so highlights are word by word.
          for (const part of splitJwTokens(tok.s)) {
            const n = counters.get(seg.v) || 0;
            if (part.w) {
              into.createSpan({ cls: 'lmp-w', text: part.s, attr: { 'data-t': String(n) } });
              counters.set(seg.v, n + 1);
            } else into.createSpan({ cls: 'lmp-sp', text: part.s, attr: { 'data-a': String(n - 1) } });
          }
        }
      }
    }

    if (book.readingsFile && this.plugin.ui.readings) {
      const list = await this.bible.chapterReadings(book, chapter);
      if (token !== this.renderToken) return;
      drawReadings(wrap, list);
    }
    const nav = wrap.createDiv('lmp-chapter-nav');
    const prev = this.bible.adjacentChapter(book.num, chapter, -1);
    const next = this.bible.adjacentChapter(book.num, chapter, 1);
    const navBtn = (ref, label, icon, after) => {
      const b = nav.createEl('button', { cls: 'lmp-nav-btn' });
      if (!ref) {
        b.addClass('is-hidden');
        return;
      }
      const i = createSpan();
      setIcon(i, icon);
      if (!after) b.appendChild(i);
      b.createSpan({ text: label + ' ' + this.bible.refLabel(ref) });
      if (after) b.appendChild(i);
      b.addEventListener('click', () => this.navigate(ref));
    };
    navBtn(prev, '', 'chevron-left', false);
    navBtn(next, '', 'chevron-right', true);
    // the next and previous chapter are read in advance: changing chapter doesn't wait for the file
    window.setTimeout(() => [next, prev].forEach((r) => r && this.bible.getChapter(+r.book, +r.chapter).catch(() => null)), 400);

    this.decorateVerses();
    this.decorateParallels();
    this.pager.refresh();
    this.applyTargetSelection(target);
    if (this.player) this.player.chapterShown();
    this.renderOtherLang(wrap, book, chapter, token);
    this.marginEl = wrap.createDiv('lmp-margin');
    window.requestAnimationFrame(() => this.applyLayout());
  }

  /**
   * Highlight linked to a note: the one given in the block or, for notes imported before
   * the link was saved, that of the verse whose text matches the title (as in JW Library).
   */
  noteMark(blk, book, chapter, v, data) {
    const marks = this.plugin.marksFor(book.num, chapter);
    if (blk.mark) {
      const m = marks.find((x) => x.id === blk.mark) || this.plugin.marks.find((x) => x.id === blk.mark);
      if (m) return m;
    }
    const title = (blk.title || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!title || !data) return null;
    for (const m of marks) {
      if (!m.ranges.some((r) => r.v === v)) continue;
      const text = m.ranges
        .map((r) => jwTokenText(this.bible.verseText(data, r.v), r.s, r.e))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      if (text && (text === title || text.startsWith(title) || title.startsWith(text))) return m;
    }
    return null;
  }

  /** Notes of the chapter's verses: title and color of the linked highlight. */
  async loadChapterNotes(book, chapter) {
    const out = new Map();
    const prefix = this.plugin.notePath(book, chapter, 1).replace(/-1\.md$/, '-');
    const folder = prefix.split('/').slice(0, -1).join('/');
    const byVerse = new Map();
    for (const f of this.app.vault.getMarkdownFiles())
      if (f.path.startsWith(prefix) && /-\d+\.md$/.test(f.path) && f.path.split('/').slice(0, -1).join('/') === folder) byVerse.set(+/-(\d+)\.md$/.exec(f.path)[1], f);
    // Notes with the book name in another language: by code (plugin.verseNoteFile).
    const chCode = verseCode(book.num, chapter, 0).slice(0, -3);
    for (const [code, f] of this.plugin.verseNotesByCode()) if (code.startsWith(chCode) && !byVerse.has(+code.slice(-3))) byVerse.set(+code.slice(-3), f);
    for (const [v, f] of byVerse) {
      const parsed = parseNoteFile(await this.app.vault.cachedRead(f));
      const data = await this.bible.getChapter(book.num, chapter).catch(() => null);
      const list = parsed.blocks.map((b) => {
        const m = this.noteMark(b, book, chapter, v, data);
        return { title: b.title && b.title !== 'Nota' ? b.title : b.content.split('\n')[0], color: m ? m.color : '', mark: m || null };
      });
      if (!list.length && noteFreeText(parsed.rest)) list.push({ title: t('Notes##free'), color: '' });
      if (list.length) out.set(v, list);
    }
    return out;
  }

  /** Opens the pane on the verse, at the Note section. */
  openNotesOf(v) {
    this.paneVisible = true;
    this.scrollNotesOnRender = true;
    this.selectVerses([v], v);
  }

  /** As in JW Library: a small square of the note color in the left margin, next to the first line of the verse. */
  layoutMarginNotes() {
    const margin = this.marginEl;
    if (!margin || !margin.isConnected) return;
    margin.empty();
    const has = !!(this.chapterNotes && this.chapterNotes.size);
    this.mainEl.toggleClass('has-margin-notes', has);
    if (!has) return;
    const wrap = margin.parentElement;
    const lineH = parseFloat(getComputedStyle(wrap).lineHeight) || 30;
    // As in JW Library: the small square is on the line where the note's highlight starts
    // (or where the verse starts, if the note has no highlight). Notes on the same line: a small square with the number.
    const wrapTop = wrap.getBoundingClientRect().top;
    const lines = new Map();
    for (const [v, list] of this.chapterNotes) {
      for (const n of list) {
        const r = n.mark && (n.mark.ranges.find((x) => x.v === v) || n.mark.ranges[0]);
        const anchor =
          (r && wrap.querySelector(`.lmp-verse[data-v="${r.v}"] .lmp-w[data-t="${r.s}"]`)) || wrap.querySelector(`.lmp-verse[data-v="${v}"] .lmp-w`) || wrap.querySelector(`.lmp-verse[data-v="${v}"]`);
        if (!anchor) continue;
        const top = anchor.getBoundingClientRect().top - wrapTop;
        const key = Math.round(top / (lineH / 2));
        if (!lines.has(key)) lines.set(key, { top, v, notes: [], anchors: [] });
        lines.get(key).notes.push(n);
        lines.get(key).anchors.push({ v, mark: n.mark, anchor: n.mark ? anchor : null });
      }
    }
    this.noteLinks = [];
    for (const line of lines.values()) {
      const many = line.notes.length > 1;
      const size = many ? 15 : 12;
      const sq = margin.createDiv({ cls: `lmp-margin-square${many ? ' is-many' : ''}`, attr: { 'aria-label': line.notes.map((n) => n.title).join(' · ') } });
      const colored = line.notes.find((n) => n.color);
      if (colored) sq.dataset.hl = colored.color;
      if (many) sq.setText(String(line.notes.length));
      // the line starts where the text starts: centred on the line height
      const glyph = parseFloat(getComputedStyle(wrap).fontSize) || 19;
      sq.style.top = `${line.top + (glyph * 1.15 - size) / 2}px`;
      sq.addEventListener('click', () => this.openNotesOf(line.v));
      const links = line.anchors.filter((a) => a.mark).map((a) => ({ ...a, sq }));
      this.noteLinks.push(...links);
      sq.addEventListener('mouseenter', () => this.showNoteLinks(links));
      sq.addEventListener('mouseleave', () => this.showSelectedNoteLinks());
    }
    this.showSelectedNoteLinks();
  }

  /**
   * Link between a highlight and its note in the pane: a light curved line
   * from the highlighted word to the note box (which must be visible).
   */
  showNoteLinks(links) {
    this.clearNoteLinks();
    for (const l of links) if (l.mark) this.drawNoteConnector(l.mark.id);
  }

  drawNoteConnector(mid, card) {
    if (!this.mainEl) return;
    const words = [...this.mainEl.querySelectorAll(`.lmp-w[data-mid="${mid}"]`)];
    if (!words.length) return;
    words.forEach((e) => e.addClass('is-linked'));
    this.mainEl.querySelectorAll(`.lmp-sp[data-mid="${mid}"]`).forEach((e) => e.addClass('is-linked'));
    card = card || (this.paneEl && this.paneEl.querySelector(`.lmp-note-card[data-mid="${mid}"]`));
    if (!card || !card.isConnected || !card.offsetParent) return;
    const root = this.contentEl.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const pane = this.paneEl.getBoundingClientRect();
    if (c.bottom < pane.top + 10 || c.top > pane.bottom - 10) return; // note outside the visible area of the pane
    const w = words[words.length - 1].getBoundingClientRect();
    const narrow = this.bodyEl.hasClass('is-narrow');
    // Side pane: from the end of the highlight to the left edge of the note. Bottom pane: towards the top edge.
    const x1 = (w.left + w.right) / 2 - root.left;
    const y1 = w.bottom - root.top;
    const x2 = narrow ? c.left + 24 - root.left : c.left - root.left;
    const y2 = narrow ? Math.max(c.top, pane.top) - root.top : Math.min(Math.max(c.top + 22, pane.top + 8), pane.bottom - 8) - root.top;
    if (!this.linkSvg || !this.linkSvg.isConnected) {
      this.linkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.linkSvg.setAttribute('class', 'lmp-link-svg');
      this.contentEl.appendChild(this.linkSvg);
    }
    const ns = 'http://www.w3.org/2000/svg';
    const path = document.createElementNS(ns, 'path');
    const mx = (x1 + x2) / 2;
    path.setAttribute('d', narrow ? `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}` : `M ${x1} ${y1} C ${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`);
    path.setAttribute('class', 'lmp-link-path');
    const mark = this.plugin.marks.find((m) => m.id === mid);
    if (mark) path.dataset.hl = mark.color;
    this.linkSvg.appendChild(path);
    for (const [x, y] of [[x1, y1], [x2, y2]]) {
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', y);
      dot.setAttribute('r', 2.5);
      dot.setAttribute('class', 'lmp-link-dot');
      if (mark) dot.dataset.hl = mark.color;
      this.linkSvg.appendChild(dot);
    }
    card.addClass('is-linked');
  }

  clearNoteLinks() {
    if (!this.mainEl) return;
    if (this.linkSvg) this.linkSvg.empty ? this.linkSvg.empty() : (this.linkSvg.innerHTML = '');
    this.mainEl.querySelectorAll('.is-linked').forEach((e) => e.removeClass('is-linked'));
    if (this.paneEl) this.paneEl.querySelectorAll('.is-linked').forEach((e) => e.removeClass('is-linked'));
  }

  /** Not on a phone with the pane at the bottom; an open Duo has it at the side, like a tablet. */
  canLinkLines() {
    return !Platform.isPhone || !this.bodyEl.hasClass('is-narrow');
  }

  /** Same switch in the ⋯ menu and in the Note section of the pane. */
  toggleLinkLines() {
    this.plugin.ui.autoLinks = this.plugin.ui.autoLinks === false;
    this.plugin.requestSave();
    const tg = this.paneEl.querySelector('.lmp-links-toggle');
    if (tg) this.paintLinkToggle(tg);
    this.showSelectedNoteLinks();
  }

  paintLinkToggle(tg) {
    const on = this.plugin.ui.autoLinks !== false;
    tg.toggleClass('is-active', on);
    tg.setAttr('aria-label', on ? t('Hide link lines') : t('Show link lines'));
    setIcon(tg, on ? 'spline' : 'unlink');
  }

  /**
   * Lines between the highlights and the notes open in the pane: they appear on their own
   * (they can be turned off with the button in the Note section); otherwise only on hover.
   */
  showSelectedNoteLinks() {
    this.clearNoteLinks();
    if (this.plugin.ui.autoLinks === false || !this.paneEl || !this.canLinkLines()) return;
    // only the visible notes (with tabs the Note section can be hidden)
    this.paneEl.querySelectorAll('.lmp-note-card[data-mid]').forEach((card) => card.offsetParent && this.drawNoteConnector(card.dataset.mid, card));
  }

  /** After a scroll the lines are redrawn when the text is still. */
  redrawLinksSoon() {
    // they are cleared once at the start of the scroll, not on every frame
    if (!this.linkRedrawTimer) this.clearNoteLinks();
    window.clearTimeout(this.linkRedrawTimer);
    this.linkRedrawTimer = window.setTimeout(() => {
      this.linkRedrawTimer = 0;
      this.showSelectedNoteLinks();
    }, 150);
  }

  applyTargetSelection(target) {
    if (target.verse && !target.noSelect) {
      const end = target.verseEnd && target.verseEnd > target.verse ? target.verseEnd : target.verse;
      const list = [];
      for (let v = target.verse; v <= end; v++) list.push(v);
      this.selectVerses(list, target.verse);
      this.scrollToVerse(target.verse, true);
    } else {
      if (target.verse) this.scrollToVerse(target.verse, false);
      else if (target.at > 1) this.scrollToVerse(target.at, false, 0, true);
      this.selected.clear();
      this.primary = null;
      this.decorateVerses();
      this.renderPane();
    }
  }

  /** atTop: the verse at the top (resume reading), otherwise only if it is not already visible. */
  scrollToVerse(v, flash, tries = 0, atTop = false) {
    const el = this.mainEl.querySelector(`.lmp-verse[data-v="${v}"]`);
    if (!el) return;
    // Box just created: not laid out yet, retry on the next frame.
    if (!this.mainEl.clientHeight && tries < 20) {
      window.requestAnimationFrame(() => this.scrollToVerse(v, flash, tries + 1, atTop));
      return;
    }
    if (this.pager.on) this.pager.layout(el);
    else if (atTop) {
      this.mainEl.scrollTop += el.getBoundingClientRect().top - this.mainEl.getBoundingClientRect().top - 16;
      this.lastScrollTop = this.mainEl.scrollTop;
    } else this.scrollIntoViewIfHidden(el);
    if (flash) {
      const els = this.mainEl.querySelectorAll(`.lmp-verse[data-v="${v}"]`);
      els.forEach((e) => e.addClass('is-flash'));
      window.setTimeout(() => els.forEach((e) => e.removeClass('is-flash')), 1200);
    }
  }

  /** Verse v at the top of the text visible above the sheet, if not there already (in the first third). */
  verseToTop(v) {
    const el = v != null && !this.pager.on && this.mainEl.querySelector(`.lmp-verse[data-v="${v}"]`);
    if (!el) return;
    const top = this.mainEl.getBoundingClientRect().top;
    const bottom = this.paneEl.getBoundingClientRect().top;
    const r = el.getBoundingClientRect();
    if (r.top >= top + 8 && r.top <= top + (bottom - top) / 3) return;
    this.mainEl.scrollTo({ top: this.mainEl.scrollTop + r.top - top - 12, behavior: 'smooth' });
    this.lastScrollTop = this.mainEl.scrollTop; // our own scroll: the bars don't hide
  }

  scrollIntoViewIfHidden(el) {
    const mainRect = this.mainEl.getBoundingClientRect();
    // In narrow panes the study pane covers the lower part of the text: only the visible part counts.
    let bottom = mainRect.bottom;
    if (this.bodyEl.hasClass('is-narrow') && this.bodyEl.hasClass('has-pane')) bottom = Math.min(bottom, this.paneEl.getBoundingClientRect().top);
    const r = el.getBoundingClientRect();
    if (r.top < mainRect.top + 40 || r.top > bottom - 60) {
      this.mainEl.scrollTop += r.top - mainRect.top - (bottom - mainRect.top) / 4;
      this.lastScrollTop = this.mainEl.scrollTop; // our own scroll: the bars don't hide
    }
  }

  decorateVerses() {
    const d = this.chapterData;
    if (!d || !this.mainEl) return;
    const b = d.book.num;
    const c = d.chapter;
    this.mainEl.querySelectorAll('.lmp-note-mark, .lmp-ref-mark:not(.lmp-ref-inline)').forEach((e) => e.remove());
    // Selection hidden (by tapping the verse again): normal text, but the pane stays on that verse.
    const shown = this.selHidden ? new Set() : this.selected;
    this.mainEl.toggleClass('has-selection', shown.size > 0);
    window.requestAnimationFrame(() => this.showSelectedNoteLinks());
    const lastSpan = new Map();
    this.mainEl.querySelectorAll('.lmp-verse').forEach((el) => {
      const v = +el.dataset.v;
      el.toggleClass('is-selected', shown.has(v));
      lastSpan.set(v, el);
    });
    this.applyMarks();
    this.markNames();

    const showStudy = this.plugin.settings.showStudyMarkers;
    const showCites = this.plugin.settings.showCiteMarkers;
    for (const [v, el] of lastSpan) {
      const num = this.mainEl.querySelector(`.lmp-verse[data-v="${v}"] .lmp-num`);
      if (num) num.toggleClass('has-cites', showCites && this.plugin.noteIndex.hasCites(b, c, v));
      if (num && showStudy) {
        num.toggleClass('has-study', this.bible.hasStudyCached(d.book, c, v));
      } else if (num) num.removeClass('has-study');

      const vNotes = (this.chapterNotes && this.chapterNotes.get(v)) || null;
      if (vNotes || this.plugin.verseNoteFile(d.book, c, v)) {
        // Note icon at the start of the verse, in the colour of the linked highlight.
        const n = vNotes ? vNotes.length : 0;
        const mark = createSpan({ cls: 'lmp-note-mark', attr: { 'aria-label': n ? (n === 1 ? t('1 note') : t('{n} notes', { n })) : t('Note on this verse') } });
        setIcon(mark, 'sticky-note');
        if (vNotes && vNotes[0].color) mark.dataset.hl = vNotes[0].color;
        if (n > 1) mark.createSpan({ cls: 'lmp-note-count', text: String(n) });
        mark.addEventListener('click', (evt) => {
          evt.stopPropagation();
          this.openNotesOf(v);
        });
        const first = this.mainEl.querySelector(`.lmp-verse[data-v="${v}"]`);
        const firstNum = first && first.querySelector('.lmp-num');
        if (firstNum) firstNum.after(mark);
        else if (first) first.prepend(mark);
      }
      // "+" at the end of the verse only if the export has no marks at the exact spot.
      const hasInline = !!this.mainEl.querySelector(`.lmp-verse[data-v="${v}"] .lmp-ref-inline`);
      if (!hasInline && this.plugin.settings.showRefMarkers && this.bible.verseHasSection(d.book, c, v, 'Riferimenti')) {
        el.createSpan({ cls: 'lmp-ref-mark', text: '+', attr: { 'data-v': String(v), 'aria-label': t('References') } });
      }
    }
  }

  /**
   * Test: names of map places underlined in the text (CSS Custom Highlight: the text doesn't change, so
   * highlights and selection stay as they are). onNameClick recognises the tap from its position.
   */
  async markNames() {
    const d = this.chapterData;
    const clear = () => {
      this.nameRanges = [];
      if (window.CSS && CSS.highlights) CSS.highlights.delete('lmp-names');
    };
    if (!this.plugin.ui.nameLinks || !d || !this.mainEl || !(window.CSS && CSS.highlights && window.Highlight)) return clear();
    if (this.nameRanges && this.nameRanges.length && this.nameRanges.chapter === d && this.nameRanges[0].range.startContainer.isConnected) return;
    const maps = await loadMaps(this.plugin).catch(() => []);
    if (d !== this.chapterData) return;
    if (!this.nameMatch || this.nameMatch.maps !== maps) this.nameMatch = Object.assign(nameMatcher(geoPlaces(maps, true)), { maps });
    const ranges = [];
    for (const el of this.mainEl.querySelectorAll('.lmp-verse[data-v]')) {
      // verse text without number, footnotes and reference marks; each piece knows which node it comes from
      const parts = [];
      let text = '';
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.lmp-num, .lmp-fn, .lmp-ref-mark, .lmp-note-mark') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        parts.push({ n, at: text.length });
        text += n.data;
      }
      const at = (i) => {
        let k = parts.length - 1;
        while (k > 0 && parts[k].at > i) k--;
        return [parts[k].n, i - parts[k].at];
      };
      for (const h of this.nameMatch(text)) {
        const r = document.createRange();
        r.setStart(...at(h.index));
        r.setEnd(...at(h.end - 1));
        r.setEnd(r.endContainer, r.endOffset + 1);
        ranges.push({ range: r, place: h.place, v: +el.dataset.v });
      }
    }
    this.nameRanges = Object.assign(ranges, { chapter: d });
    CSS.highlights.set('lmp-names', new Highlight(...ranges.map((x) => x.range)));
  }

  /** Tap on an underlined name: box for the place (and no verse selection). */
  onNameClick(evt) {
    if (!this.nameRanges || !this.nameRanges.length || evt.button) return;
    const pos = document.caretRangeFromPoint && document.caretRangeFromPoint(evt.clientX, evt.clientY);
    if (!pos) return;
    const hit = this.nameRanges.find((x) => x.range.isPointInRange(pos.startContainer, pos.startOffset) && !(pos.startContainer === x.range.endContainer && pos.startOffset === x.range.endOffset));
    if (!hit) return;
    evt.preventDefault();
    evt.stopPropagation();
    this.showPlacePopover(hit);
  }

  async showPlacePopover({ range, place: p, v }) {
    const d = this.chapterData;
    const pop = this.popoverEl;
    const label = p.name.replace(/\s*\([^)]*\)/g, '');
    pop.empty();
    pop.createDiv({ cls: 'lmp-pop-title', text: label });
    const body = pop.createDiv('lmp-place-pop');
    if (p.approx) body.createDiv({ cls: 'lmp-small lmp-muted', text: t('Approximate position, derived from the maps') });
    const def = body.createDiv({ cls: 'lmp-place-def', text: t('Loading…') });
    // Where one arrives from: the last place (city, with coordinates) named earlier in the chapter.
    const before = this.nameRanges.filter((x) => x.range.compareBoundaryPoints(Range.START_TO_START, range) < 0 && x.place !== p && x.place.lat != null && !x.place.region).pop();
    if (before && p.lat != null && !p.region) {
      const km = distanceKm(before.place, p);
      const sea = BY_SEA_RE.test(this.bible.verseText(d, v));
      const r = routeStats([{ km, sea }]);
      const x = { place: before.place.name.replace(/\s*\([^)]*\)/g, ''), v: before.v, km: Math.round(km), days: Math.max(1, Math.round(r.walk)), a: Math.max(1, Math.round(r.shipFast)), b: Math.max(1, Math.round(r.shipSlow)) };
      const ship = x.a === x.b ? t('From {place} (v. {v}): {km} km as the crow flies, {days} by ship.', { ...x, days: x.a === 1 ? t('1 day') : t('{n} days', { n: x.a }) }) : t('From {place} (v. {v}): {km} km as the crow flies, {a} to {b} days by ship.', x);
      body.createDiv({ cls: 'lmp-place-dist', text: sea ? ship : t('From {place} (v. {v}): {km} km as the crow flies, about {days} days on foot.', x) });
    }
    renderToday(body, p);
    if (p.maps && p.maps.length) body.createDiv({ cls: 'lmp-small lmp-muted', text: p.maps.length === 1 ? t('On 1 map') : t('On {n} maps', { n: p.maps.length }) });
    const bar = pop.createDiv('lmp-cite-pop-actions');
    if (p.lat != null)
      bar.createEl('button', { cls: 'mod-cta', text: t('Interactive map') }).addEventListener('click', () => {
        this.hidePopover();
        this.plugin.openScrabb({ tab: 'cartine', map: '#geo', geoPlace: p.name });
      });
    bar.createEl('button', { text: t('Study the word') }).addEventListener('click', () => {
      this.hidePopover();
      this.peek = false;
      this.paneVisible = true;
      this.selectVerses([v], v);
      this.paneStack.push({ word: label });
      this.renderPane();
      this.updateToolbar();
    });
    this.positionPopover(range, 380);
    const q = await quickDefinition(this.plugin, label).catch(() => null);
    if (!def.isConnected) return;
    if (q) def.setText(q.text);
    else def.remove();
    this.positionPopover(range, 380);
  }

  /** Colours the highlighted words (word ranges per verse, as in JW Library®). */
  applyMarks() {
    const d = this.chapterData;
    if (!d || !this.mainEl) return;
    this.mainEl.querySelectorAll('.lmp-w[data-hl], .lmp-sp[data-hl]').forEach((e) => {
      delete e.dataset.hl;
      delete e.dataset.mid;
    });
    const marks = this.plugin.marksFor(d.book.num, d.chapter);
    if (!marks.length) return;
    const cache = new Map();
    const elsOf = (v) => {
      if (!cache.has(v)) {
        const w = [];
        const sp = [];
        this.mainEl.querySelectorAll(`.lmp-verse[data-v="${v}"] .lmp-w, .lmp-verse[data-v="${v}"] .lmp-sp`).forEach((e) => (e.hasClass('lmp-w') ? w : sp).push(e));
        cache.set(v, { w, sp });
      }
      return cache.get(v);
    };
    for (const m of marks) {
      for (const r of m.ranges) {
        const { w, sp } = elsOf(r.v);
        const end = r.e < 0 ? Infinity : r.e;
        for (const e of w) {
          const t = +e.dataset.t;
          if (t >= r.s && t <= end) {
            e.dataset.hl = m.color;
            e.dataset.mid = m.id;
          }
        }
        for (const e of sp) {
          const a = +e.dataset.a;
          if (a >= r.s && a < end) {
            e.dataset.hl = m.color;
            e.dataset.mid = m.id;
          }
        }
      }
    }
  }

  /** Words selected with mouse or finger, grouped by verse. */
  selectionWords() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !this.chapterData || this.state.mode !== 'reader') return null;
    const range = sel.getRangeAt(0);
    if (!this.mainEl.contains(range.commonAncestorContainer)) return null;
    const byV = new Map();
    const words = [];
    this.mainEl.querySelectorAll('.lmp-w').forEach((el) => {
      if (!range.intersectsNode(el)) return;
      words.push(el);
      const v = +el.closest('.lmp-verse').dataset.v;
      const t = +el.dataset.t;
      const r = byV.get(v);
      if (!r) byV.set(v, { v, s: t, e: t });
      else {
        r.s = Math.min(r.s, t);
        r.e = Math.max(r.e, t);
      }
    });
    if (!byV.size) return null;
    return { ranges: [...byV.values()].sort((a, b) => a.v - b.v), rect: range.getBoundingClientRect(), text: sel.toString(), mark: selectedMark(this.mainEl, words) };
  }

  buildSelectionBar() {
    const bar = (this.selBar = this.contentEl.createDiv('lmp-selbar'));
    bar.hide();
    // mousedown: don't lose the selection when clicking on the bar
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
    const word = bar.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Study the word') } });
    setIcon(word, 'book-a');
    word.addEventListener('click', () => this.studyWord());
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
      this.bibleAi(evt, info.ranges.map((r) => r.v), info.text);
    });
    this.selDef = bar.createDiv('lmp-selbar-def');
    this.selDef.hide();
  }

  onSelectionChange() {
    const info = this.selectionWords();
    if (!info) {
      this.hideSelectionBar();
      return;
    }
    const same = this.selInfo && this.selInfo.text === info.text;
    this.selInfo = info;
    this.selBar.show();
    paintSelBar(this, this.plugin.marks.find((m) => m.id === info.mark), this.hasMarkNote(info.mark));
    if (!same) showDefinition(this, this.selDef, info.text, () => this.studyWord(), () => placeSelBar(this));
    placeSelBar(this);
  }

  hideSelectionBar() {
    if (this.selBar) this.selBar.hide();
    this.selInfo = null;
  }

  applySelection(color) {
    const info = this.selInfo;
    const d = this.chapterData;
    if (!info || !d) return;
    const mark = info.mark && this.plugin.marks.find((m) => m.id === info.mark);
    if (mark && color) this.plugin.recolorMark(mark, color);
    else {
      this.plugin.cutMarks(d.book.num, d.chapter, mark ? mark.ranges : info.ranges);
      if (color) this.plugin.addMark(d.book.num, d.chapter, color, info.ranges);
    }
    if (color) this.plugin.ui.lastColor = color;
    window.getSelection().removeAllRanges();
    this.hideSelectionBar();
    this.applyMarks();
    if (mark && this.hasMarkNote(mark.id)) this.notesChanged(); // the small square takes the new colour
    else this.renderPane();
  }

  hasMarkNote(mid) {
    return !!mid && [...(this.chapterNotes || new Map()).values()].flat().some((n) => n.mark && n.mark.id === mid);
  }

  /** As in JW Library®: highlights the selection and opens a note with the highlighted text as its title. */
  noteFromSelection() {
    const info = this.selInfo;
    const d = this.chapterData;
    if (!info || !d) return;
    // If the selection matches an existing highlight, the note is linked to that one.
    const same = info.mark && this.plugin.marks.find((m) => m.id === info.mark);
    let mark = same;
    if (!mark) {
      this.plugin.cutMarks(d.book.num, d.chapter, info.ranges);
      mark = this.plugin.addMark(d.book.num, d.chapter, this.plugin.ui.lastColor || 'yellow', info.ranges);
    }
    const title = info.text.replace(/\s+/g, ' ').trim();
    window.getSelection().removeAllRanges();
    this.hideSelectionBar();
    // The highlight already has a note: that one is opened
    if (same && this.hasMarkNote(same.id)) return this.openNotesOf(info.ranges[0].v);
    this.pendingNote = { title, mark: mark.id };
    this.paneVisible = true;
    this.selectVerses([info.ranges[0].v], info.ranges[0].v);
  }

  /** Highlighted text of a highlight (also across several verses). */
  markText(m) {
    const d = this.chapterData;
    if (!d) return '';
    return m.ranges
      .map((r) => jwTokenText(this.bible.verseText(d, r.v), r.s, r.e))
      .filter(Boolean)
      .join(' … ');
  }

  onMainClick(evt) {
    const target = evt.target;
    if (!(target instanceof HTMLElement)) return;
    const fn = target.closest('.lmp-fn');
    if (fn) {
      evt.stopPropagation();
      this.showFootnote(fn);
      return;
    }
    const plus = target.closest('.lmp-ref-mark');
    if (plus) {
      evt.stopPropagation();
      this.showRefs(plus);
      return;
    }
    this.hidePopover();
    const verseEl = target.closest('.lmp-verse');
    if (!verseEl && Platform.isMobile && this.state.mode === 'reader' && !target.closest('button, a, .lmp-margin-square, .lmp-print-refs')) {
      // Tap outside the text (margins, between paragraphs): clears the selection, or toggles full screen as in book readers.
      if (this.selected.size && !this.selHidden) this.hideSelection();
      else setBarsHidden(this, !this.barsHidden);
      return;
    }
    if (!verseEl || !this.chapterData) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;
    const v = +verseEl.dataset.v;
    const hl = !(evt.shiftKey || evt.metaKey || evt.ctrlKey) && target.closest('.lmp-w[data-mid]');
    if (hl) window.setTimeout(() => selectMark(this.mainEl, hl.dataset.mid), 0);
    const peek = this.peek;
    this.peek = false;
    // Double tap on the verse already in the pane (phone): closes it. A single tap never closes it.
    const last = this.lastVerseTap;
    this.lastVerseTap = { v, at: Date.now(), inPane: this.selected.has(v) };
    if (Platform.isMobile && last && last.v === v && last.inPane && Date.now() - last.at < 400) {
      this.lastVerseTap = null;
      this.clearSelection();
      return;
    }

    if (evt.shiftKey && this.anchor != null) {
      const a = Math.min(this.anchor, v);
      const b = Math.max(this.anchor, v);
      const list = [];
      for (let i = a; i <= b; i++) list.push(i);
      this.selectVerses(list, v, true);
    } else if (evt.metaKey || evt.ctrlKey) {
      const set = new Set(this.selected);
      if (set.has(v)) set.delete(v);
      else set.add(v);
      this.selectVerses([...set], set.has(v) ? v : [...set][0] ?? null);
    } else if (this.selected.size === 1 && this.selected.has(v) && !peek) {
      // Same verse: the colour is hidden or comes back, the pane is not redrawn (it stays where you were).
      this.selHidden = !this.selHidden;
      this.decorateVerses();
    } else {
      this.selectVerses([v], v);
    }
  }

  selectVerses(list, primary, keepAnchor) {
    this.selHidden = false;
    this.selected = new Set(list);
    this.primary = list.length ? primary ?? list[0] : null;
    if (this.player && this.player.audio && this.primary != null) this.player.seek(this.primary);
    if (!keepAnchor) this.anchor = this.primary;
    this.paneStack = [];
    this.decorateVerses();
    this.renderPane();
    this.app.workspace.requestSaveLayout();
  }

  /** Removes the selection colour and the dimming of the rest; the pane stays open (close it with ✕, Esc or double tap). */
  hideSelection() {
    this.hidePopover();
    this.selHidden = true;
    this.decorateVerses();
  }

  clearSelection() {
    this.hidePopover();
    if (!this.selected.size) {
      // Ideas on the chapter: the pane is open with no verses selected.
      if (this.paneStack.length) {
        this.paneStack = [];
        this.renderPane();
      }
      return;
    }
    this.selectVerses([], null);
  }

  showFootnote(fnEl) {
    const d = this.chapterData;
    const text = d && d.footnotes[fnEl.dataset.fn];
    if (!text) return;
    const pop = this.popoverEl;
    pop.empty();
    pop.createDiv({ cls: 'lmp-fn-popover-text', text });
    this.positionPopover(fnEl, 340);
  }

  /** Reference "+": list of the verse's references with their text. */
  async showRefs(plusEl) {
    const d = this.chapterData;
    const v = +plusEl.dataset.v;
    const details = await this.bible.getVerseDetails(d.book, d.chapter, v).catch(() => null);
    const sec = details && details.sections.find((x) => x.title === 'Riferimenti');
    if (!sec || this.chapterData !== d) return;
    let md = sec.body;
    const start = +plusEl.dataset.r || 0;
    if (start) {
      // Group of the mark: from its first reference up to the one before the next mark in the same verse.
      const marks = [...new Set([...this.mainEl.querySelectorAll(`.lmp-ref-inline[data-v="${v}"]`)].map((e) => +e.dataset.r))].sort((a, b) => a - b);
      const next = marks.find((n) => n > start) || Infinity;
      const items = md.split('\n').filter((l) => /^\s*-\s/.test(l));
      const group = items.slice(start - 1, next === Infinity ? undefined : next - 1);
      if (group.length) md = group.join('\n');
    }
    const pop = this.popoverEl;
    pop.empty();
    pop.createDiv({ cls: 'lmp-pop-title', text: `${paneLabel('Riferimenti')} · ${d.book.title} ${d.chapter}:${v}` });
    const body = pop.createDiv('lmp-pop-refs');
    const src = details.file ? details.file.path : '';
    body.dataset.sourcePath = src;
    this.renderReferences(body, md, src);
    this.positionPopover(plusEl, 400);
  }

  positionPopover(anchor, maxWidth) {
    const pop = this.popoverEl;
    pop.show();
    const rootRect = this.contentEl.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    const width = Math.min(maxWidth, rootRect.width - 24);
    pop.style.width = `${width}px`;
    let left = r.left - rootRect.left - width / 2;
    left = Math.max(12, Math.min(left, rootRect.width - width - 12));
    pop.style.left = `${left}px`;
    let top = r.bottom - rootRect.top + 6;
    const h = pop.offsetHeight;
    if (top + h > rootRect.height - 8 && r.top - rootRect.top - h - 6 > 8) top = r.top - rootRect.top - h - 6;
    pop.style.top = `${top}px`;
  }

  hidePopover() {
    if (this.popoverEl) this.popoverEl.hide();
  }

  /* ---------------- study pane ---------------- */

  selectionInfo() {
    const d = this.chapterData;
    const verses = [...this.selected].sort((a, b) => a - b);
    const label = `${d.book.title} ${d.chapter}:${compressVerses(verses)}`;
    const text = verses
      .map((v) => {
        const t = this.bible.verseText(d, v);
        return verses.length > 1 ? `${v} ${t}` : t;
      })
      .join(' ');
    const ref = { book: d.book.num, chapter: d.chapter, verse: verses[0] };
    if (verses.length > 1) ref.verseEnd = verses[verses.length - 1];
    const link = this.bible.formatLink(ref, compressVerses(verses));
    return { verses, label, text, link, ref };
  }

  async renderPane() {
    const token = ++this.paneToken;
    if (!this.paneEl) return;
    const show = this.paneVisible && !this.peek && this.state.mode === 'reader' && (this.primary != null || this.paneStack.length > 0) && !!this.chapterData;
    this.bodyEl.toggleClass('has-pane', show);
    if (!show) this.bodyEl.removeClass('pane-expanded');
    // Bottom sheet: the chosen verse moves up to the top of the part that stays visible (even the last one of the chapter: the
    // text has the sheet's space below it). Only when the verse changes, not on every redraw of the pane.
    if (!show || !this.bodyEl.hasClass('is-narrow')) this.paneTopV = null;
    else if (this.primary != null && this.primary !== this.paneTopV) {
      this.paneTopV = this.primary;
      window.requestAnimationFrame(() => this.verseToTop(this.primary));
    }
    if (this.paneComponent) {
      this.removeChild(this.paneComponent);
      this.paneComponent = null;
    }
    this.paneEl.empty();
    this.paneEl.removeClass('lmp-tabbed');
    if (!show) return;
    const comp = (this.paneComponent = this.addChild(new Component()));
    const top = this.paneStack[this.paneStack.length - 1];
    if (top && top.word) await this.renderPaneWord(top, comp, token);
    else if (top && top.ai) {
      this.paneHeader(top.title, { back: () => this.dropPaneAi(top.ai) });
      this.paneEl.createDiv('lmp-pane-content').appendChild(top.ai);
    } else if (top && top.outline) await this.renderPaneOutline(top, token);
    else if (top) await this.renderPaneDoc(top, comp, token);
    else await this.renderPaneVerse(comp, token);
  }

  paneHeader(title, { back, extra } = {}) {
    const handle = this.paneEl.createDiv({ cls: 'lmp-pane-handle', attr: { 'aria-label': t('Expand or shrink') } });
    handle.createDiv('lmp-pane-handle-bar');
    let startY = null;
    handle.addEventListener('click', () => this.bodyEl.toggleClass('pane-expanded', !this.bodyEl.hasClass('pane-expanded')));
    handle.addEventListener('touchstart', (e) => (startY = e.touches[0].clientY), { passive: true });
    handle.addEventListener('touchend', (e) => {
      if (startY == null) return;
      const dy = e.changedTouches[0].clientY - startY;
      startY = null;
      if (dy > 60) {
        if (this.bodyEl.hasClass('pane-expanded')) this.bodyEl.removeClass('pane-expanded');
        else this.clearSelection();
      } else if (dy < -60) this.bodyEl.addClass('pane-expanded');
    });
    const header = this.paneEl.createDiv('lmp-pane-header');
    const iconBtn = (icon, label, fn) => {
      const b = header.createEl('button', { cls: 'clickable-icon lmp-pane-btn', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
      return b;
    };
    if (back) iconBtn('arrow-left', t('Back'), back);
    header.createDiv({ cls: 'lmp-pane-title', text: title });
    if (extra) extra(iconBtn);
    iconBtn('x', t('Close'), () => this.clearSelection());
    return header;
  }

  /* ---------------- outline (Summary or Overview of the book) ---------------- */

  /** In the pane: the outline of the open chapter, or of the whole book (scope 'chapter' | 'book'). */
  async openOutline(scope = 'chapter') {
    if (this.state.mode !== 'reader' || !this.chapterData) return;
    const items = await this.bible.getOutline(this.chapterData.book);
    if (!items.length) return new Notice(t('This Bible has no book outlines.'));
    this.selected.clear();
    this.primary = null;
    this.decorateVerses();
    this.paneVisible = true;
    this.paneStack = [{ outline: scope }];
    this.renderPane();
  }

  async renderPaneOutline(entry, token) {
    const { book, chapter } = this.chapterData;
    const items = await this.bible.getOutline(book);
    if (token !== this.paneToken) return;
    const whole = entry.outline === 'book';
    const header = this.paneHeader(whole ? book.title : `${this.bible.bookName(book, true)} ${chapter}`);
    const seg = createDiv('lmp-outline-scope');
    header.insertBefore(seg, header.lastChild);
    for (const [scope, label] of [['chapter', t('Chapter')], ['book', t('Book')]]) {
      const b = seg.createEl('button', { text: label, cls: entry.outline === scope ? 'is-active' : '' });
      b.addEventListener('click', () => {
        entry.outline = scope;
        this.renderPane();
      });
    }
    const content = this.paneEl.createDiv('lmp-pane-content');
    const inChapter = (it) => it.chapter <= chapter && it.endChapter >= chapter;
    const list = whole ? items : items.filter((it) => inChapter(it) && it.label !== String(it.chapter));
    this.renderOutline(content, list, {
      book,
      current: whole ? inChapter : null,
      pick: async (it) => {
        if (it.chapter === chapter) return this.scrollToVerse(it.verse, true, 0, true);
        await this.navigate({ book: book.num, chapter: it.chapter, at: it.verse });
        this.openOutline(entry.outline);
      },
    });
    if (whole) content.querySelector(`.is-current[data-ch="${chapter}"]`)?.scrollIntoView({ block: 'center' });
  }

  /** Outline list: bare numbers (Summary) are the chapter titles. */
  renderOutline(el, items, { book, current, pick }) {
    const chName = (n) => (book.num === 19 ? `${book.chapterName || t('Psalm')} ${n}` : t('Chapter {n}', { n }));
    const list = el.createDiv('lmp-outline');
    for (const it of items) {
      const ch = it.label === String(it.chapter);
      const row = list.createDiv({ cls: `lmp-outline-item${ch ? ' is-chapter' : ''}`, text: ch ? chName(it.chapter) : it.label, attr: { role: 'button', tabindex: '0' } });
      row.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(it)));
      row.style.setProperty('--depth', String(ch ? 0 : it.depth));
      if (!ch && !it.depth) row.addClass('is-top');
      row.dataset.ch = String(it.chapter);
      if (current && current(it)) row.addClass('is-current');
      row.addEventListener('click', () => pick(it));
    }
  }

  async renderPaneVerse(comp, token) {
    const d = this.chapterData;
    const book = d.book;
    const c = d.chapter;
    const v = this.primary;
    const info = this.selectionInfo();
    const pane = this.paneEl;
    const wantNotes = this.scrollNotesOnRender || !!this.pendingNote;
    this.scrollNotesOnRender = false;

    this.paneHeader(info.label, {
      extra: (iconBtn) => {
        iconBtn('chevron-up', t('Previous verse (↑)'), () => this.stepVerse(-1));
        iconBtn('chevron-down', t('Next verse (↓)'), () => this.stepVerse(1));
      },
    });

    // Actions
    const actions = pane.createDiv('lmp-actions');
    const colors = actions.createDiv('lmp-colors');
    const current = this.plugin.markColorAt(book.num, c, v);
    for (const h of HIGHLIGHTS) {
      const dot = colors.createEl('button', { cls: `lmp-color-dot hl-${h.id}`, attr: { 'aria-label': t('Highlight: {color}', { color: tLabel(h.label) }) } });
      if (current === h.id) dot.addClass('is-active');
      dot.addEventListener('click', () => {
        if (current !== h.id) this.plugin.ui.lastColor = h.id;
        this.setHighlight(current === h.id ? null : h.id);
      });
    }
    const erase = colors.createEl('button', { cls: 'lmp-color-dot lmp-color-erase clickable-icon', attr: { 'aria-label': t('Remove highlight') } });
    setIcon(erase, 'eraser');
    erase.addEventListener('click', () => this.setHighlight(null));

    const tools = actions.createDiv('lmp-tools');
    const tool = (icon, label, fn, active) => {
      const b = tools.createEl('button', { cls: 'clickable-icon lmp-tool', attr: { 'aria-label': label } });
      setIcon(b, icon);
      if (active) b.addClass('is-active');
      b.addEventListener('click', fn);
      return b;
    };
    const bm = this.plugin.findBookmark({ book: book.num, chapter: c, verse: v });
    tool(bm ? 'bookmark-check' : 'bookmark', bm ? t('Remove bookmark') : t('Add bookmark'), () => {
      this.plugin.toggleBookmark({ book: book.num, chapter: c, verse: v });
      this.renderPane();
    }, !!bm);
    const plans = this.plugin.readingPlans;
    const upTo = { b: book.num, c, v: Math.max(...this.selected, v) };
    const inFree = plans.free().some((x) => unitAt(x.units, upTo) >= 0);
    if (inFree) {
      tool('book-open-check', t('I’ve read up to here'), () => {
        for (const { at } of plans.readTo(upTo, upTo.v >= this.chapterData.verseCount)) {
          new Notice(at ? t('Next time you continue from {place}', { place: this.bible.refLabel({ book: at.b, chapter: at.c, verse: at.v > 1 ? at.v : undefined }) }) : t('You’ve read it all.'));
        }
        if (this.reading) this.reading = plans.open(this.reading.b, this.reading.c);
      });
    }
    tool('copy', t('Copy text'), async () => {
      await navigator.clipboard.writeText(`${info.text} (${info.label})`);
      new Notice(t('Verse copied'));
    });
    tool('lightbulb', t('Ideas on these verses'), (evt) => this.bibleAi(evt, [...this.selected]));
    if (!inFree) tool('smartphone', t('Open in JW Library®'), () => this.plugin.openInJwLibrary(info.ref)); // with seven tools the last one is cut off
    tool('more-horizontal', t('More actions'), (evt) => {
      const menu = new Menu();
      if (inFree) menu.addItem((it) => it.setTitle(t('Open in JW Library®')).setIcon('smartphone').onClick(() => this.plugin.openInJwLibrary(info.ref)));
      menu.addItem((it) => it.setTitle(t('Copy link')).setIcon('link').onClick(async () => {
        await navigator.clipboard.writeText(info.link);
        new Notice(t('Link copied'));
      }));
      menu.addItem((it) => it.setTitle(t('Share…')).setIcon('share-2').onClick(() => new ShareModal(this.app, info.label, bibleUrl(this.plugin.settings, { book: book.num, chapter: c, verse: Math.min(...this.selected), to: Math.max(...this.selected) })).open()));
      menu.addItem((it) => it.setTitle(t('Insert into the open note')).setIcon('text-cursor-input').onClick(() => this.plugin.insertIntoNote(info)));
      if (this.plugin.scrabb && this.plugin.scrabb.ready)
        menu.addItem((it) => it.setTitle(t('Link to a SCRABB card…')).setIcon('waypoints').onClick(() => this.linkToScrabb(book, c, v)));
      menu.addSeparator();
      menu.addItem((it) => it.setTitle(t('Open the markdown file')).setIcon('file-text').onClick(() => {
        const f = this.bible.getFile(this.bible.chapterPath(book, c));
        if (f) this.plugin.openFileRaw(f, 'tab');
      }));
      menu.showAtMouseEvent(evt);
    });

    const content = pane.createDiv({ cls: 'lmp-pane-content', text: t('Loading…') });
    let details;
    try {
      details = await this.bible.getVerseDetails(book, c, v);
    } catch (e) {
      details = null;
    }
    if (token !== this.paneToken) return;
    content.empty();

    const noteFile = this.plugin.verseNoteFile(book, c, v);
    const parsedNote = noteFile ? parseNoteFile(await this.app.vault.cachedRead(noteFile)) : null;
    if (token !== this.paneToken) return;
    await this.renderNotesSection(content, { book, c, v, verseText: this.bible.verseText(d, v), file: noteFile, parsed: parsedNote }, comp);
    window.requestAnimationFrame(() => token === this.paneToken && this.showSelectedNoteLinks());

    const cites = this.plugin.noteIndex.cites(book.num, c, v).filter((e) => !noteFile || e.path !== noteFile.path);
    this.paneCiteCount = this.plugin.noteIndex.lookup(book.num, c, v).length;
    let citesDone = false;
    const renderMine = () => {
      if (citesDone) return;
      citesDone = true;
      if (cites.length) this.renderCitations(content, cites);
      else if (!this.plugin.noteIndex.ready) content.createDiv({ cls: 'lmp-empty lmp-small', text: t('Indexing notes…') });
    };

    // Order: your notes, study (study notes, footnotes, references), where you wrote about it, where it is cited, media.
    const sections = details && details.sections.length
      ? details.sections.slice().sort((a, b) => {
          const ia = SECTION_ORDER.indexOf(a.title);
          const ib = SECTION_ORDER.indexOf(b.title);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
      : [];
    const src = details && details.file ? details.file.path : '';
    // Bible with references (1987): after the references of the study Bible.
    let rbiDone = false;
    const renderRbi = async () => {
      if (rbiDone) return;
      rbiDone = true;
      // Neither data nor an extension that provides it: no section, so no empty tab either.
      if (!this.plugin.has('downloadReferenceBible') && (await this.plugin.rbi8Verse(book.num, c, v).catch(() => null)) === undefined) return;
      const refs = sections.find((x) => x.title === 'Riferimenti');
      const known = new Set(refs ? [...refs.body.matchAll(/bible=(\d{8})/g)].map((m) => m[1]) : []);
      this.renderRbi8(content, book, c, v, token, known).catch((e) => console.warn('[lampada] Bibbia con riferimenti', e));
    };
    const guide = await this.guideFor(book, c, v);
    if (token !== this.paneToken) return;
    for (const s of sections) {
      if (token !== this.paneToken) return;
      if (['Media', 'Citato in'].includes(s.title)) await renderRbi();
      if (s.title === 'Citato in' || s.title === 'Media') renderMine();
      const sec = this.section(content, s.title);
      sec.dataset.sourcePath = src;
      if (s.title === 'Approfondimenti') await this.renderStudyNotes(sec, s.body, src, comp, token);
      else if (s.title === 'Riferimenti') this.renderReferences(sec, s.body, src, this.verseMarks(book, c, v));
      else if (s.title === 'Media') this.renderMedia(sec, s.body, src, comp);
      else if (s.title === 'Citato in') await this.renderCitedIn(sec, s.body, src, comp, new Set(guide.map((x) => x.file)));
      else await renderMd(this.app, s.body, sec.createDiv('lmp-md'), src, comp);
      if (s.title === 'Note in calce') this.markFootnotes(sec, book, c, v);
      this.addSectionCount(sec, s.title);
      if (s.title === 'Riferimenti') await renderRbi();
    }
    if (token !== this.paneToken) return;
    await renderRbi();
    if (token !== this.paneToken) return;
    renderMine();
    this.renderVerseGuide(content, guide);
    this.renderTimeSection(content, book, c, v);
    this.renderScrabbSection(content, book, c, v);
    await this.renderPlacesSection(content, book, c, v, token);
    if (token !== this.paneToken) return;
    if (!sections.length && !guide.length && !(parsedNote && parsedNote.blocks.length) && !cites.length)
      content.createDiv({ cls: 'lmp-empty', text: t('No study material for this verse.') });

    this.buildPaneNav(content, wantNotes ? 'Note' : null);
  }

  /** Number of items in the header of the study sections (to see at once how much there is). */
  addSectionCount(body, title) {
    const sel = { Approfondimenti: '.lmp-study-card', Riferimenti: '.lmp-ref', 'Citato in': null, Media: '.lmp-figure', 'Note in calce': 'li, p' }[title];
    const summary = body.parentElement && body.parentElement.querySelector('summary');
    if ((!sel && title !== 'Citato in') || !summary || summary.querySelector('.lmp-badge')) return;
    const n = sel ? body.querySelectorAll(sel).length : [...body.querySelectorAll('.lmp-cite-cat-n')].reduce((t, x) => t + +x.textContent, 0);
    if (n) summary.createSpan({ cls: 'lmp-badge', text: String(n) });
  }

  /**
   * Verse tabs (as in JW Library®): one pill per section, with the number of items;
   * one or more tabs can be switched on and the choice stays for the following verses.
   */
  buildPaneNav(content, want) {
    const secs = [...content.querySelectorAll(':scope > .lmp-section')];
    this.paneEl.removeClass('lmp-tabbed');
    if (secs.length < 2) return;
    const nav = createDiv('lmp-pane-nav');
    content.before(nav);
    this.paneEl.addClass('lmp-tabbed');
    const tabs = secs.map((det) => {
      const summary = det.querySelector('summary');
      const title = det.dataset.title || '';
      const chip = nav.createEl('button', { cls: 'lmp-pane-chip' });
      chip.createSpan({ text: paneLabel(title) });
      const n = chip.createSpan({ cls: 'lmp-pane-chip-n' });
      // the number can arrive later (Bible with references, counts): it is copied when it appears
      const sync = () => n.setText(summary.querySelector('.lmp-badge')?.textContent || '');
      sync();
      new MutationObserver(sync).observe(summary, { childList: true, subtree: true, characterData: true });
      // the section stays open: no ▾ to tap, only the buttons in the header
      summary.addEventListener('click', (evt) => !evt.target.closest('button') && evt.preventDefault());
      chip.addEventListener('click', () => toggle(title));
      return { det, chip, title };
    });
    // Several tabs together: each pill switches on or off (at least one stays on); the choice also applies to later verses.
    const ui = this.plugin.ui;
    const saved = () => new Set(ui.paneTabs || (ui.paneTab ? [ui.paneTab] : []));
    const apply = () => {
      const want = saved();
      let on = tabs.filter((t) => want.has(t.title));
      if (!on.length) on = [tabs[0]];
      for (const t of tabs) {
        const yes = on.includes(t);
        t.det.toggleClass('is-current', yes);
        t.chip.toggleClass('is-active', yes);
        t.chip.setAttr('aria-pressed', String(yes));
        if (yes) t.det.open = true;
      }
      this.paneEl.toggleClass('is-multi', on.length > 1);
      this.showSelectedNoteLinks();
    };
    const toggle = (title) => {
      const set = saved();
      const shown = tabs.filter((t) => t.chip.hasClass('is-active')).map((t) => t.title);
      // start from what is visible (even if the verse doesn't have all the saved tabs)
      for (const t of shown) set.add(t);
      if (set.has(title) && shown.length > 1) set.delete(title);
      else set.add(title);
      ui.paneTabs = [...set];
      this.plugin.requestSave();
      apply();
    };
    const header = this.paneEl.querySelector('.lmp-pane-header');
    nav.style.top = `${header ? header.offsetTop + header.offsetHeight : 0}px`;
    if (this.paneSpy) this.paneEl.removeEventListener('scroll', this.paneSpy);
    this.paneSpy = null;
    if (want && !saved().has(want)) ui.paneTabs = [...saved(), want];
    apply();
  }

  /** The timeline of SCRABB around the verse (time-bar.js); no section when the cards have no date for it. */
  renderTimeSection(content, book, c, v) {
    const sc = this.plugin.scrabb;
    const d = this.chapterData;
    if (!sc || !sc.ready || !d) return;
    const cards = sc.all();
    const text = [...d.verseLines.keys()].map((n) => this.bible.verseText(d, n)).join(' ');
    const at = { book: book.num, chapter: c, verse: v, names: [book.title, this.bible.bookName(book, true)].filter(Boolean), text };
    const focus = focusOf(cards, at);
    if (!focus) return;
    renderTimeBar(this.section(content, 'Tempo').createDiv('lmp-tbar'), cards, {
      focus,
      inText: named(cards, at, focus),
      openCard: (path) => this.plugin.showInScrabb(path),
      openTimeline: async (path) => (await this.plugin.openScrabb({ tab: 'cronologia' }))?.select?.(path, true),
    });
  }

  /** SCRABB cards that cite the verse, and quick linking of the verse to a card. */
  renderScrabbSection(content, book, c, v) {
    const sc = this.plugin.scrabb;
    if (!sc || !sc.ready) return;
    const ents = sc.lookup(book.num, c, v);
    if (!ents.length) return;
    const sec = this.section(content, 'SCRABB', String(ents.length));
    const chips = sec.createDiv('scrabb-chips');
    for (const e of ents) {
      const chip = chips.createSpan({ cls: `scrabb-chip scrabb-t-${e.tipo}`, attr: { 'aria-label': tLabel(SCRABB_TYPES[e.tipo].label) } });
      chip.createSpan('scrabb-dot');
      chip.createSpan({ text: e.name });
      chip.addEventListener('click', () => this.plugin.showInScrabb(e.path));
    }
    const btn = sec.createEl('button', { cls: 'lmp-small-btn', text: t('+ Link to another card') });
    btn.addEventListener('click', () => this.linkToScrabb(book, c, v));
  }

  /**
   * Places in the chapter: the map places named in the chapter, in narrative order, on a small map
   * (if there are coordinates) and joined into a measured route, to open on the navigable map. A tapped name leaves
   * the route (or rejoins it): a place only mentioned, or a person with the same name; the choice stays for the chapter.
   */
  async renderPlacesSection(content, book, c, v, token) {
    const maps = await loadMaps(this.plugin).catch(() => []);
    if (token !== this.paneToken || !maps.length) return;
    const d = this.chapterData;
    const key = `${book.num}:${c}:${this.bible.prefix}`;
    if (!this.chapterPlaces || this.chapterPlaces.key !== key || this.chapterPlaces.maps !== maps) {
      const verses = [...d.verseLines.keys()].map((n) => [n, this.bible.verseText(d, n)]);
      this.chapterPlaces = { key, maps, ...placesInText(verses, geoPlaces(maps, true)) };
    }
    const { places, seq, seqVerses } = this.chapterPlaces;
    if (!places.length) return;
    const sec = this.section(content, 'Luoghi', String(places.length));
    const ui = this.plugin.ui;
    const offKey = `${book.num}:${c}`;
    const off = () => new Set((ui.placesOff || {})[offKey] || []);
    const geo = (p) => p.lat != null;
    const label = (p) => p.name.replace(/\s*\([^)]*\)/g, '');
    const openPlace = (p) => this.plugin.openScrabb(geo(p) ? { tab: 'cartine', map: '#geo', geoPlace: p.name } : { tab: 'cartine', map: p.maps[0].key });
    if (this.placesMap) this.placesMap.remove();
    this.placesMap = null;
    const draw = () => {
      sec.empty();
      if (this.placesMap) this.placesMap.remove();
      this.placesMap = null;
      const no = off();
      const onMap = [...new Set(seq.filter(geo))];
      // Stops: the cities, not the regions (Macedonia, Asia) nor the removed names. A route only if they are few: a list of
      // cities (Joshua 15, about a hundred) is not a journey.
      const keep = seq.map((p, i) => [p, seqVerses[i]]).filter(([p]) => geo(p) && !p.region && !no.has(p.name)).filter(([p], i, a) => !a[i - 1] || p !== a[i - 1][0]);
      const stops = keep.map(([p]) => p);
      // by ship: the verse where one arrives talks about sailing (Acts 16:11 «salpammo da Troas… verso Samotracia»)
      const sea = keep.slice(1).map(([, at]) => BY_SEA_RE.test(this.bible.verseText(d, at)));
      const route = stops.length > 1 && new Set(stops).size <= 25;
      const chips = sec.createDiv('lmp-word-chips');
      for (const { place: p, verses } of places) {
        const out = no.has(p.name);
        const tip = t('Verses: {v}', { v: compressVerses(verses) });
        const chip = chips.createEl('button', {
          cls: `lmp-word-chip${verses.includes(v) ? ' is-here' : ''}${out ? ' is-off' : ''}`,
          text: label(p),
          attr: { 'aria-label': geo(p) && !p.region ? `${tip} · ${out ? t('Tap to put it back in the route') : t('Tap to remove it from the route')}` : tip },
        });
        chip.addEventListener('click', () => {
          if (!geo(p) || p.region) return openPlace(p);
          const set = off();
          if (set.has(p.name)) set.delete(p.name);
          else set.add(p.name);
          ui.placesOff = { ...(ui.placesOff || {}), [offKey]: [...set] };
          if (!set.size) delete ui.placesOff[offKey];
          this.plugin.requestSave();
          draw();
        });
      }
      if (!onMap.length) {
        const b = sec.createEl('button', { cls: 'lmp-small-btn', text: t('Interactive map: add coordinates') });
        b.addEventListener('click', () => this.plugin.openScrabb({ tab: 'cartine', map: null }));
        return;
      }
      if (route) {
        const r = routeStats(stops.slice(1).map((b, i) => ({ km: distanceKm(stops[i], b), sea: sea[i] })));
        const n = { n: stops.length, km: Math.round(r.air), days: Math.max(1, Math.round(r.walk)) };
        const ship = { a: Math.max(1, Math.round(r.shipFast)), b: Math.max(1, Math.round(r.shipSlow)) };
        sec.createDiv({
          cls: 'lmp-places-sum',
          text: !r.sea ? t('In the account: {n} stops, {km} km as the crow flies; about {days} days on foot.', n)
            : !r.land ? t('In the account: {n} stops, {km} km as the crow flies; {a} to {b} days by ship.', { ...n, ...ship })
            : t('In the account: {n} stops, {km} km as the crow flies; about {days} days on foot, plus {a} to {b} days by ship.', { ...n, ...ship }),
        });
      }
      const box = sec.createDiv('lmp-places-map');
      const L = require('./vendor/leaflet.js');
      const map = (this.placesMap = L.map(box, { zoomControl: false, scrollWheelZoom: false, attributionControl: false }));
      const layer = GEO_LAYERS[(ui.scrabb || {}).geoLayer] || GEO_LAYERS.rilievo;
      L.tileLayer(layer[0], { maxNativeZoom: layer[1], maxZoom: 16 }).addTo(map);
      if (route) stops.slice(1).forEach((b, i) => L.polyline([[stops[i].lat, stops[i].lon], [b.lat, b.lon]], { className: `scrabb-geo-leg${sea[i] ? ' is-sea' : ''}`, interactive: false }).addTo(map));
      const named = new Set(stops.length <= 12 ? stops : []);
      for (const p of onMap) {
        const here = places.find((x) => x.place === p).verses.includes(v);
        const dim = p.approx || p.region || no.has(p.name);
        const dot = L.circleMarker([p.lat, p.lon], { radius: here ? 7 : 5, className: `scrabb-geo-dot${dim ? ' is-approx' : ''}${here ? ' has-card' : ''}` }).addTo(map);
        dot.bindTooltip(label(p), { permanent: named.has(p), direction: 'right', offset: [5, 0], className: 'scrabb-geo-label' });
        dot.on('click', () => openPlace(p));
      }
      // The section may be hidden (pill off): it is framed once it has a size.
      const fit = () => {
        if (!box.clientWidth) return;
        map.invalidateSize();
        map.fitBounds((stops.length ? stops : onMap).map((p) => [p.lat, p.lon]), { padding: [30, 30], maxZoom: 9 });
      };
      new ResizeObserver(fit).observe(box);
      if (route) {
        const b = sec.createEl('button', { cls: 'lmp-small-btn', text: t('Open on the interactive map') });
        b.addEventListener('click', () => this.plugin.openScrabb({ tab: 'cartine', map: '#geo', route: routeToList(stops.map((p) => p.name), sea) }));
      }
    };
    draw();
  }

  linkToScrabb(book, c, v) {
    linkVerseToScrabb(this.plugin, this.bible.refLabel({ book: book.num, chapter: c, verse: v }), () => this.renderPane());
  }

  renderCitations(content, cites) {
    const sec = this.section(content, 'Nelle mie note', String(new Set(cites.map((e) => e.path)).size));
    renderNoteCites(this.plugin, sec, cites, (file, line, evt) => (this.wantSplit() ? this.openInSplit({ file, line }) : this.plugin.openNoteAt(file, line, evt)));
  }

  /** Verse notes as in JW Library®: boxes with title, text and tags; adding and editing in the pane. */
  async renderNotesSection(content, ctx, comp) {
    const { file, parsed } = ctx;
    const blocks = parsed ? parsed.blocks : [];
    const sec = this.section(content, 'Note', blocks.length ? String(blocks.length) : '');
    sec.dataset.sourcePath = file ? file.path : '';
    const list = sec.createDiv('lmp-notes');
    for (const blk of blocks) await this.renderNoteCard(list, blk, ctx, comp);
    if (this.canLinkLines() && list.querySelector('.lmp-note-card[data-mid]')) {
      // Button in the section header: connecting lines always visible yes/no
      const summary = sec.parentElement.querySelector('summary');
      const tg = summary.createEl('button', { cls: 'clickable-icon lmp-links-toggle' });
      this.paintLinkToggle(tg);
      tg.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.toggleLinkLines();
      });
    }

    const free = parsed ? noteFreeText(parsed.rest) : '';
    if (free) {
      const card = list.createDiv('lmp-note-card lmp-note-free');
      card.createDiv({ cls: 'lmp-note-card-title', text: t('Notes##free') });
      await renderMd(this.app, free, card.createDiv('lmp-md'), file.path, comp);
    }

    const actions = sec.createDiv('lmp-note-actions');
    const add = actions.createEl('button', { cls: 'mod-cta lmp-add-note', text: t('+ Add note') });
    add.addEventListener('click', () => {
      actions.hide();
      this.noteForm(list, { tags: [] }, ctx, () => actions.show());
    });
    if (this.pendingNote) {
      const pending = this.pendingNote;
      this.pendingNote = null;
      actions.hide();
      await this.noteForm(list, { tags: [], title: pending.title, mark: pending.mark }, ctx, () => actions.show());
      sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    if (file) {
      const open = actions.createEl('button', { cls: 'lmp-small-btn', text: t('Open the file') });
      open.addEventListener('click', () => this.plugin.openNote(ctx.book, ctx.c, ctx.v, ctx.verseText));
    }
  }

  async renderNoteCard(list, blk, ctx, comp) {
    const card = list.createDiv('lmp-note-card');
    const linked = this.chapterData ? this.noteMark(blk, this.chapterData.book, this.chapterData.chapter, ctx.v, this.chapterData) : null;
    if (linked) {
      card.dataset.hl = linked.color;
      card.dataset.mid = linked.id;
      card.addEventListener('mouseenter', () => this.drawNoteConnector(linked.id, card));
      card.addEventListener('mouseleave', () => this.showSelectedNoteLinks());
      // phone: a tap on the box (not on the buttons) shows only its connection for a moment
      card.addEventListener('click', (evt) => {
        if (evt.target instanceof HTMLElement && evt.target.closest('button, a')) return;
        this.clearNoteLinks();
        this.drawNoteConnector(linked.id, card);
        window.clearTimeout(this.linkTimer);
        this.linkTimer = window.setTimeout(() => this.showSelectedNoteLinks(), 2500);
      });
      const quote = this.markText(linked);
      if (quote && quote !== blk.title) card.createDiv({ cls: 'lmp-note-quote', text: `«${quote}»` });
    }
    const head = card.createDiv('lmp-note-card-head');
    head.createDiv({ cls: 'lmp-note-card-title', text: blk.title && blk.title !== 'Nota' ? blk.title : t('Note') });
    const edit = head.createEl('button', { cls: 'clickable-icon lmp-note-edit', attr: { 'aria-label': t('Edit') } });
    setIcon(edit, 'pencil');
    if (blk.content) await renderMd(this.app, blk.content, card.createDiv('lmp-md lmp-note-card-body'), ctx.file ? ctx.file.path : '', comp);
    if (blk.tags.length || blk.date) {
      const foot = card.createDiv('lmp-tag-chips');
      for (const t of blk.tags) {
        const chip = foot.createSpan({ cls: 'lmp-tag-chip', text: this.plugin.tagLabel(t) });
        chip.addEventListener('click', () => this.navigate({ mode: 'tag', tag: t }));
      }
      if (blk.date) foot.createSpan({ cls: 'lmp-note-date', text: blk.date.replace(/\*/g, '') });
    }
    edit.addEventListener('click', () => {
      card.hide();
      this.noteForm(list, blk, ctx, () => card.show(), card);
    });
  }

  /** Form to write or edit a note on the verse (see noteForm in ui.js). */
  noteForm(container, initial, ctx, onCancel, before) {
    return noteForm(this.plugin, container, initial, {
      onCancel,
      before,
      onSave: async (note) => {
        await this.plugin.saveJwlNote(ctx, note);
        await this.notesChanged();
      },
      onDelete: async (note) => {
        if (ctx.file) await this.plugin.removeNoteBlock(ctx.file, note.guid);
        await this.notesChanged();
      },
    });
  }

  async notesChanged() {
    if (this.chapterData) this.chapterNotes = await this.loadChapterNotes(this.chapterData.book, this.chapterData.chapter);
    this.decorateVerses();
    this.layoutMarginNotes();
    this.renderPane();
  }

  /** "Bible with references" section of the verse (see renderRbi8Verse). */
  renderRbi8(content, book, c, v, token, known) {
    const sec = this.section(content, 'Bibbia con riferimenti');
    return renderRbi8Verse(this.plugin, sec, { book: book.num, chapter: c, verse: v }, {
      known,
      alive: () => token === this.paneToken && sec.isConnected,
      onRef: (link, ref) => this.showRefPopover(link, ref),
      refresh: () => this.renderPane(),
    });
  }

  section(parent, title, badge) {
    // In its place according to the chosen order (also sections that arrive later); those not in the list at the bottom.
    const order = paneOrder(this.plugin.settings);
    const rank = (t) => (order.includes(t) ? order.indexOf(t) : 99);
    const det = createEl('details', { cls: 'lmp-section', attr: { 'data-title': title } });
    const next = rank(title) < 99 && [...parent.children].find((e) => e.matches('.lmp-section') && rank(e.dataset.title) > rank(title));
    if (next) parent.insertBefore(det, next);
    else parent.appendChild(det);
    const collapsed = this.plugin.ui.collapsed || {};
    det.open = !collapsed[title];
    const summary = det.createEl('summary', { text: paneLabel(title) });
    if (badge) summary.createSpan({ cls: 'lmp-badge', text: badge });
    det.addEventListener('toggle', () => {
      this.plugin.ui.collapsed = { ...(this.plugin.ui.collapsed || {}), [title]: !det.open };
      this.plugin.requestSave();
    });
    const body = det.createDiv('lmp-section-body');
    return body;
  }

  async renderStudyNotes(el, md, sourcePath, comp, token) {
    const re = /!\[\[([^\]#|]+)#\^([^\]|]+)(?:\|[^\]]*)?\]\]/g;
    const embeds = [];
    let m;
    while ((m = re.exec(md))) embeds.push({ link: m[1], id: m[2] });
    if (!embeds.length) {
      await renderMd(this.app, md, el, sourcePath, comp);
      return;
    }
    const cards = embeds.map(() => el.createDiv('lmp-study-card'));
    const results = await Promise.all(embeds.map((e) => this.bible.getBlock(e.link, e.id, sourcePath).catch(() => null)));
    if (token !== this.paneToken) return;
    const docs = new Map();
    for (let i = 0; i < embeds.length; i++) {
      const r = results[i];
      const card = cards[i];
      if (!r) {
        card.remove();
        continue;
      }
      card.dataset.sourcePath = r.file.path;
      docs.set(r.file.path, { file: r.file, id: embeds[i].id });
      await renderMd(this.app, r.md, card, r.file.path, comp);
    }
    // Long study notes: the first lines are shown, the rest with "Read all".
    window.requestAnimationFrame(() => {
      for (const card of cards) {
        if (!card.isConnected || card.scrollHeight < 300) continue;
        card.addClass('is-clamped');
        const more = card.createEl('button', { cls: 'lmp-card-more', text: t('Read all') });
        const open = (evt) => {
          if (evt && evt.target instanceof HTMLElement && evt.target.closest('a')) return;
          card.removeClass('is-clamped');
          more.remove();
          card.removeEventListener('click', open);
        };
        card.addEventListener('click', open);
      }
    });
    for (const { file, id } of docs.values()) {
      const title = fileMeta(this.app, file)?.frontmatter?.title || file.basename;
      const a = el.createEl('button', { cls: 'lmp-small-btn', text: t('Open: {title}', { title: title }) });
      a.addEventListener('click', () => this.plugin.openFileRaw(file, 'tab', `#^${id}`));
    }
  }

  /** "Citato in" grouped by publication (Glossary, study Bible, Insight, Watchtower…). */
  /**
   * "Citato in" split by type of publication (Watchtower, Books, Videos…), like the library.
   * Each group opens and closes (and remembers it); periodicals from the most recent issue.
   */
  renderCitedIn(el, md, sourcePath, comp, inGuide) {
    return renderCitedIn(this.plugin, el, md, sourcePath, comp, inGuide);
  }

  /** Marks of the verse in the open chapter: cross-references `[{ start, l, w }]` (in order) and words of the notes; null if it is another chapter. */
  verseMarks(book, c, v) {
    const m = this.chapterMarks;
    if (!m || m.key !== `${book.num}:${c}`) return null;
    const refs = [...m.refs].filter(([k]) => k.startsWith(`${v}|`)).map(([k, x]) => ({ start: +k.split('|')[1], ...x }));
    return { refs: refs.sort((a, b) => a.start - b.start), fns: m.fns.get(v) || [] };
  }

  /** Footnotes in the pane: asterisk and the word of the text they refer to, as in the Bible with references. */
  markFootnotes(sec, book, c, v) {
    const words = (this.verseMarks(book, c, v) || {}).fns || [];
    sec.querySelectorAll('li').forEach((li, i) => {
      li.addClass('lmp-fn-item');
      const w = words[i];
      li.prepend(createSpan({ cls: 'lmp-rbi-letter', text: '*' }), ...(w ? [createSpan({ cls: 'lmp-rbi-word', text: `${w}: ` })] : []));
    });
  }

  renderReferences(el, md, sourcePath, marks) {
    const groups = (marks && marks.refs) || [];
    parseRefLinks(md).forEach((l, i) => {
      const item = el.createDiv('lmp-ref');
      // Letter of the cross-reference in the text (a, b…) on the first reference of its group, with the word
      const g = groups.find((x) => x.start === i + 1);
      if (g) {
        item.addClass('is-group');
        const head = item.createDiv('lmp-ref-group');
        head.createSpan({ cls: 'lmp-rbi-letter', text: g.l });
        if (g.w) head.createSpan({ cls: 'lmp-rbi-word', text: g.w });
      }
      item.createDiv({ cls: 'lmp-ref-label', text: l.label });
      const txt = item.createDiv({ cls: 'lmp-ref-text', text: '…' });
      let target = null;
      (l.ref ? this.bible.previewRef(l.ref, l.label) : this.bible.refPreview(l.link, l.label, sourcePath))
        .then((r) => {
          if (!r) {
            txt.setText('');
            return;
          }
          target = r.ref;
          fillVerses(this.plugin, txt, r.data, r.ref, r.verses);
        })
        .catch(() => txt.setText(''));
      item.addEventListener('click', (evt) => {
        if (target && !(evt.metaKey || evt.ctrlKey)) {
          if (this.wantSplit()) this.openInSplit({ ref: target });
          else this.navigate(target);
        } else if (l.ref) this.plugin.openInJwLibrary(l.ref);
        else this.openLink(l.link, sourcePath, evt);
      });
    });
  }

  renderMedia(el, md, sourcePath, comp) {
    const lines = md.split('\n');
    const grid = el.createDiv('lmp-media');
    let fallback = [];
    for (let i = 0; i < lines.length; i++) {
      const m = /^!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/.exec(lines[i].trim());
      if (!m) {
        if (lines[i].trim() && !/^\*.*\*$/.test(lines[i].trim())) fallback.push(lines[i]);
        continue;
      }
      const file = this.bible.resolveLink(m[1], sourcePath);
      let caption = '';
      const next = (lines[i + 1] || '').trim();
      if (/^\*.+\*$/.test(next)) {
        caption = next.slice(1, -1).trim();
        i++;
      }
      if (!file || !/^(png|jpe?g|gif|webp|svg|avif)$/i.test(file.extension)) {
        fallback.push(lines[i]);
        continue;
      }
      const fig = grid.createEl('figure', { cls: 'lmp-figure' });
      fig.createEl('img', { attr: { src: fileSrc(this.app, file), loading: 'lazy', alt: caption } });
      if (caption) fig.createEl('figcaption', { text: caption });
    }
    if (fallback.length) renderMd(this.app, fallback.join('\n'), el.createDiv('lmp-md'), sourcePath, comp);
  }

  /** The chapter's highlights in the Bible of another language (same verses): window with language and mode. */
  async copyMarksToLang() {
    const d = this.chapterData;
    if (!d) return;
    const [b, c] = [d.book.num, d.chapter];
    const marks = this.plugin.marksFor(b, c);
    if (!marks.length) return new Notice(t('There are no highlights in this chapter.'));
    const cur = pubLang(this.plugin.settings);
    const others = {};
    for (const [code] of pubLangs(this.plugin.settings)) {
      const o = code !== cur && (await this.bible.chapterInLang(code, b, c).catch(() => null));
      if (o) others[code] = o;
    }
    if (!Object.keys(others).length) return new Notice(t('There’s no Bible in another language: download one with “Download the Bible”.'));
    const parts = (data) => new Map([...data.verseLines.keys()].map((v) => [v, splitJwTokens(this.bible.verseText(data, v))]));
    new CopyMarksModal(this.plugin, { marks, where: { b, c }, label: t('in this chapter'), langs: Object.keys(others), source: async () => parts(d), target: async (code) => parts(others[code]) }).open();
  }

  /* ---------------- parallel accounts ---------------- */

  isGospel() {
    return this.state.mode === 'reader' && GOSPELS.includes(this.state.book);
  }

  toggleParallels() {
    this.plugin.ui.parallels = !this.plugin.ui.parallels;
    this.plugin.requestSave();
    this.decorateParallels();
    this.updateToolbar();
  }

  /** In the Gospels: above the first verse of each event, the title and the other Gospels that tell it. */
  async decorateParallels() {
    const d = this.chapterData;
    if (!d || !this.mainEl) return;
    this.mainEl.querySelectorAll('.lmp-par-mark').forEach((e) => e.remove());
    if (!this.plugin.ui.parallels || !GOSPELS.includes(d.book.num)) return;
    let byVerse;
    try {
      byVerse = await parallelsInChapter(this.plugin, d.book.num, d.chapter);
    } catch (e) {
      console.warn('[lampada] racconti paralleli', e);
      return;
    }
    if (this.chapterData !== d || !this.plugin.ui.parallels) return;
    this.mainEl.querySelectorAll('.lmp-par-mark').forEach((e) => e.remove());
    const abbr = (b) => (this.bible.byNum.get(b) || {}).abbr || '';
    for (const [v, events] of byVerse) {
      const first = this.mainEl.querySelector(`.lmp-verse[data-v="${v}"]`);
      if (!first) continue;
      for (const ev of events) {
        const mark = createSpan({ cls: 'lmp-par-mark', attr: { 'aria-label': t('Compare the parallel accounts') } });
        setIcon(mark.createSpan('lmp-par-icon'), 'columns-3');
        mark.createSpan({ cls: 'lmp-par-title', text: ev.title });
        const others = GOSPELS.filter((b, i) => b !== d.book.num && ev.refs[i].length).map(abbr);
        mark.createSpan({ cls: 'lmp-par-books', text: others.join(' · ') });
        mark.addEventListener('click', (evt) => {
          evt.stopPropagation();
          new ParallelModal(this.plugin, ev, d.book.num).open();
        });
        first.before(mark);
      }
    }
  }

  /* ---------------- AI ideas ---------------- */

  /** Ideas on some verses (without verses: on the whole chapter), in the study pane. */
  bibleAi(evt, verses, focus) {
    const d = this.chapterData;
    if (!d) return;
    const bible = this.bible;
    const ref = { book: d.book.num, chapter: d.chapter };
    const vs = verses && verses.length ? [...new Set(verses)].sort((a, b) => a - b) : null;
    const title = vs ? bible.refLabel(ref, compressVerses(vs)) : bible.refLabel(ref);
    aiMenu(this.plugin, evt, (preset) =>
      showAiSuggestions(this.plugin, preset, () => this.bibleAiCtx(d, vs, title, focus), {
        place: (box) => {
          this.paneStack.push({ ai: box, title: t('Ideas · {title}', { title: title }) });
          this.peek = false;
          this.paneVisible = true;
          this.renderPane();
          this.updateToolbar();
        },
        onSource: (t) => this.openAiSource(t),
        onClose: (box) => this.dropPaneAi(box),
      })
    );
  }

  /**
   * The model gets the whole chapter, your notes that cite the chosen verses and, for each one, study notes,
   * footnotes, all the "Citato in" and the marginal references.
   * ponytail: cap of 400,000 characters (~100k tokens); beyond it the marginal references drop first, then the "Citato in".
   */
  bibleAiCtx(d, vs, title, focus) {
    return verseAiCtx(this.plugin, d, vs, title, focus);
  }

  dropPaneAi(box) {
    const i = this.paneStack.findIndex((x) => x.ai === box);
    if (i < 0) return;
    this.paneStack.splice(i, 1);
    this.renderPane();
  }

  /** Source of an idea: a verse of the chapter is shown in the text, the others are opened; a publication in the pane. */
  openAiSource(t) {
    if (!t) return;
    const d = this.chapterData;
    if (t.verse && d && t.verse.book === d.book.num && t.verse.chapter === d.chapter) return this.scrollToVerse(t.verse.verse, true);
    if (t.verse) return this.navigate(t.verse);
    const note = t.note && this.bible.getFile(t.note);
    if (note) return this.plugin.openNoteAt(note, t.line);
    if (t.cite) this.openLink(t.par ? `${t.cite}#^p${t.par}` : t.cite, '');
  }

  /* ---------------- word study ---------------- */

  studyWord() {
    const info = this.selInfo;
    if (!info) return;
    const word = info.text.replace(/\s+/g, ' ').trim().slice(0, 60);
    const v = info.ranges[0].v;
    window.getSelection().removeAllRanges();
    this.hideSelectionBar();
    if (!word) return;
    this.peek = false;
    this.paneVisible = true;
    this.selectVerses([v], v);
    this.paneStack.push({ word });
    this.renderPane();
    this.updateToolbar();
  }

  /** One word: Glossary, study notes that explain it, Insight, where it occurs in the Bible. */
  async renderPaneWord(entry, comp, token) {
    this.paneHeader(`«${entry.word}»`, {
      back: () => {
        this.paneStack.pop();
        this.renderPane();
      },
    });
    const content = this.paneEl.createDiv({ cls: 'lmp-pane-content lmp-word', text: t('Looking up the word…') });
    let res;
    try {
      res = await wordStudy(this.plugin, entry.word);
    } catch (e) {
      console.warn('[lampada] studio della parola', e);
    }
    if (token !== this.paneToken) return;
    content.empty();
    if (!res) {
      content.createDiv({ cls: 'lmp-empty', text: t('Select a word in the verse.') });
      return;
    }
    const { key } = res;

    const glossSec = res.glossario.length ? this.section(content, 'Glossario', String(res.glossario.length)) : null;
    for (const g of res.glossario) {
      const sec = glossSec;
      const body = stripFrontmatter(await readFile(this.app, g.file)).replace(/^#\s+.*$/m, '').trim();
      if (token !== this.paneToken) return;
      const card = sec.createDiv('lmp-study-card');
      card.dataset.sourcePath = g.file.path;
      card.createDiv({ cls: 'lmp-word-card-title', text: g.title });
      await renderMd(this.app, body, card.createDiv(), g.file.path, comp);
    }

    if (res.notes.length) {
      const sec = this.section(content, 'Note di studio', String(res.notes.length));
      for (const n of res.notes.slice(0, 80)) {
        const item = sec.createDiv('lmp-word-note');
        const head = item.createDiv('lmp-word-note-head');
        head.createSpan({ cls: 'lmp-ref-label', text: this.bible.refLabel(n.ref) });
        this.appendHighlighted(head.createSpan('lmp-word-note-term'), key, n.head);
        let open = false;
        head.addEventListener('click', async () => {
          open = !open;
          item.toggleClass('is-open', open);
          if (!open || item.querySelector('.lmp-study-card')) return;
          const r = await this.bible.getBlock(n.file.basename, n.id, n.file.path).catch(() => null);
          if (!r) return;
          const card = item.createDiv('lmp-study-card');
          card.dataset.sourcePath = r.file.path;
          await renderMd(this.app, r.md, card, r.file.path, comp);
          const go = item.createEl('button', { cls: 'lmp-small-btn', text: t('Go to {ref}', { ref: this.bible.refLabel(n.ref) }) });
          go.addEventListener('click', () => this.navigate(n.ref));
        });
      }
      if (res.notes.length > 80) sec.createDiv({ cls: 'lmp-empty lmp-small', text: t('…and {n} more', { n: res.notes.length - 80 }) });
    }

    if (res.perspicacia.length) {
      const sec = this.section(content, 'Perspicacia', String(res.perspicacia.length));
      const chips = sec.createDiv('lmp-word-chips');
      for (const p of res.perspicacia) {
        const chip = chips.createEl('button', { cls: 'lmp-word-chip', text: p.title });
        chip.addEventListener('click', () => this.plugin.openPerspicacia({ perspicacia: p.file.basename, path: p.file.path }));
      }
    }

    if (res.guida.length) {
      await this.renderGuide(content, res.guida);
      if (token !== this.paneToken) return;
    }

    // A place: the maps where it appears and the navigable map (they open in SCRABB → Maps).
    const maps = await loadMaps(this.plugin).catch(() => []);
    if (token !== this.paneToken) return;
    const k = placeFold(entry.word);
    const isPlace = (p) => [p.name, ...p.aliases].some((n) => placeFold(n) === k);
    const onMaps = maps.filter((m) => m.places.some(isPlace));
    if (onMaps.length) {
      const sec = this.section(content, 'Cartine', String(onMaps.length));
      const row = (icon, title, sub, state) => {
        const r = sec.createDiv('scrabb-map-row');
        setIcon(r.createSpan(), icon);
        const txt = r.createSpan('scrabb-map-row-text');
        txt.createSpan({ text: title });
        txt.createSpan({ cls: 'scrabb-map-row-pub', text: sub });
        r.addEventListener('click', () => this.plugin.openScrabb({ tab: 'cartine', ...state }));
      };
      const geo = geoPlaces(maps).find(isPlace);
      if (geo) renderToday(sec, geo);
      if (geo) row('globe', t('Interactive map'), geo.approx ? t('Approximate position, derived from the maps') : `${geo.lat.toFixed(3)}, ${geo.lon.toFixed(3)}`, { map: '#geo', geoPlace: geo.name });
      for (const m of onMaps) row('map', m.title, m.pub, { map: m.key });
    }

    // Concordance: all the verses with the word (or a word with the same root), book by book.
    const sec = this.section(content, 'Nella Bibbia');
    const status = sec.createDiv({ cls: 'lmp-empty lmp-small', text: t('Searching the verses…') });
    const index = await this.bible.getSearchIndex((done, total) => status.setText(t('Searching the verses… {p}%', { p: Math.round((done / total) * 100) }))).catch(() => null);
    if (token !== this.paneToken) return;
    const hits = (index || []).filter((e) => {
      key.re.lastIndex = 0;
      return key.re.test(e.n.replace(/[’‘`]/g, "'"));
    });
    status.setText(hits.length ? (hits.length === 1 ? t('1 verse') : t('{n} verses', { n: hits.length.toLocaleString(lang()) })) : t('No verse with this word.'));
    const summary = sec.parentElement && sec.parentElement.querySelector('summary');
    if (summary && hits.length) summary.createSpan({ cls: 'lmp-badge', text: String(hits.length) });
    const byBook = new Map();
    for (const h of hits) {
      if (!byBook.has(h.book)) byBook.set(h.book, []);
      byBook.get(h.book).push(h);
    }
    for (const [b, list] of byBook) {
      const det = sec.createEl('details', { cls: 'lmp-word-book' });
      const sum = det.createEl('summary', { text: this.bible.byNum.get(b)?.title || String(b) });
      sum.createSpan({ cls: 'lmp-badge', text: String(list.length) });
      det.addEventListener('toggle', () => {
        if (!det.open || det.dataset.done) return;
        det.dataset.done = '1';
        for (const h of list) {
          const row = det.createDiv('lmp-word-verse');
          row.createSpan({ cls: 'lmp-ref-label', text: `${h.chapter}:${h.verse}` });
          this.appendHighlighted(row.createSpan(), key, h.text);
          row.addEventListener('click', () => this.navigate({ book: h.book, chapter: h.chapter, verse: h.verse }));
        }
      });
    }
  }

  /**
   * Research guide: the closest entry opened here, by topics; a tapped library reference shows its
   * paragraph (with «Open»), a Guide entry opens, a video goes to jw.org. The other entries as pills.
   */
  async renderGuide(content, entries) {
    const [main, ...rest] = entries;
    const lib = this.plugin.library;
    await lib.ensureLoaded().catch(() => null);
    const g = parseGuide(await readFile(this.app, main.file).catch(() => ''));
    const n = g.groups.reduce((s, x) => s + x.items.length, 0);
    const sec = this.section(content, 'Guida alle ricerche', n ? String(n) : '');
    const openEntry = (file) => this.plugin.openPerspicacia({ perspicacia: file, path: main.file.path });
    const head = sec.createDiv({ cls: 'lmp-guide-title', text: main.title, attr: { role: 'button', tabindex: '0', 'aria-label': t('Open the entry') } });
    head.addEventListener('click', () => openEntry(main.file.basename));
    for (const grp of g.groups) {
      const det = sec.createEl('details', { cls: 'lmp-word-book' });
      const sum = det.createEl('summary', { text: grp.title || main.title });
      sum.createSpan({ cls: 'lmp-badge', text: String(grp.items.length) });
      det.open = g.groups.length === 1;
      const fill = () => {
        if (det.dataset.done) return;
        det.dataset.done = '1';
        const list = det.createDiv('lmp-guide-list');
        for (const x of grp.items) this.guideItem(list, x, { openEntry });
      };
      if (det.open) fill();
      det.addEventListener('toggle', () => det.open && fill());
    }
    if (!g.groups.length) sec.createDiv({ cls: 'lmp-empty lmp-small', text: t('This entry has no references.') });
    if (rest.length) {
      const chips = sec.createDiv('lmp-word-chips lmp-guide-more');
      for (const p of rest) chips.createEl('button', { cls: 'lmp-word-chip', text: p.title }).addEventListener('click', () => openEntry(p.file.basename));
    }
  }

  /**
   * A reference of the Research Guide: title and source; tapping it shows the cited paragraphs below (tap one to open it there).
   * open = already shown; lead = the beginning of the first paragraph as a preview.
   */
  guideItem(list, x, { openEntry, open = false, lead = false } = {}) {
    const PARS = 3; // paragraphs shown before "Show all"
    const lib = this.plugin.library;
    const row = list.createDiv('lmp-guide-item');
    const top = row.createDiv('lmp-guide-item-head');
    top.createSpan({ cls: 'lmp-guide-item-title', text: x.title });
    if (x.cite) top.createSpan({ cls: 'lmp-guide-cite', text: x.cite });
    const d = x.file && lib.byFile && lib.byFile.get(x.file);
    // A whole article or chapter has no paragraph of its own: `whole` = then the first one.
    const pars = async (whole) => {
      const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
      const md = f ? await readFile(this.app, f).catch(() => '') : '';
      const list = guidePars(md, x.cite, x.par);
      return list.length || !whole ? list : bodyPars(md).slice(0, 1);
    };
    let run = null;
    if (x.file && x.file.startsWith('rsg_')) run = () => openEntry(x.file);
    else if (d) {
      let box = null;
      run = async (auto) => {
        if (box) return box.remove(), (box = null), row.removeClass('is-open');
        const at = (box = row.createDiv({ cls: 'lmp-guide-pars', text: t('Loading…') }));
        row.addClass('is-open');
        const found = await pars(auto);
        if (box !== at) return; // closed meanwhile
        if (!found.length) {
          // a whole article or chapter: no single paragraph to show, the document is opened
          at.remove();
          box = null;
          row.removeClass('is-open');
          return auto ? undefined : this.plugin.openLibraryDoc(d);
        }
        at.empty();
        const add = async (p) => {
          const par = at.createDiv({ cls: 'lmp-guide-par', attr: { role: 'button', tabindex: '0', 'aria-label': t('Open at paragraph {n}', { n: p }) } });
          par.addEventListener('click', () => this.plugin.openLibraryDoc(d, p));
          if (!(await fillPar(this.plugin, par, d, p))) par.setText(t('Paragraph text not found.'));
        };
        const few = found.length > PARS + 1 ? found.slice(0, PARS) : found;
        for (const p of few) await add(p);
        if (few.length < found.length) {
          const more = at.createEl('button', { cls: 'lmp-small-btn', text: t('Show all ({n})', { n: found.length }) });
          more.addEventListener('click', async () => {
            const end = more.nextSibling;
            more.remove();
            for (const p of found.slice(PARS)) await add(p);
            if (end) at.appendChild(end);
          });
        }
        at.createEl('button', { cls: 'lmp-small-btn', text: t('Open the publication') }).addEventListener('click', () => this.plugin.openLibraryDoc(d, found[0]));
      };
    } else if (x.url) run = () => window.open(x.url);
    if (!run) return row.addClass('is-missing'), row;
    top.setAttr('role', 'button');
    top.setAttr('tabindex', '0');
    top.addEventListener('click', () => run());
    top.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), run()));
    if (open && d) run(true);
    else if (lead && d)
      pars(true).then((l) => l.length && fillPar(this.plugin, top.createDiv('lmp-guide-lead'), d, l[0], { max: 170 })).catch(() => null);
    return row;
  }

  /** References of the Research Guide for the verse, if the Guide is in the library: [] otherwise. */
  async guideFor(book, c, v) {
    const lib = this.plugin.library;
    await lib.ensureLoaded().catch(() => null);
    const d = lib.byDocId && lib.byDocId.get(guideBookId(book.num));
    const f = d && fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    return f ? guideVerse(await readFile(this.app, f).catch(() => ''), verseCode(book.num, c, v)) : [];
  }

  /**
   * "Research Guide" of the verse. One or two references: their text is already open. Up to six: all of them.
   * More: a filter by type of publication, the widest studies first, then "Show all".
   */
  renderVerseGuide(content, refs) {
    if (!refs.length) return;
    const { docCats: cats, docDates: dates } = this.plugin.bible;
    const labels = new Map(CITE_CATEGORIES);
    const items = guideOrder(refs, (x) => cats?.get(x.file) || 'altre', (x) => dates?.get(x.file)?.key);
    const sec = this.section(content, 'Guida', String(items.length));
    const many = items.length > GUIDE_FEW;
    const bar = many && sec.createDiv('lmp-guide-types');
    const list = sec.createDiv('lmp-guide-cards');
    let cat = null;
    let all = false;
    const draw = () => {
      list.empty();
      const of = cat ? items.filter((x) => x.cat === cat) : items;
      const shown = all || cat || !many ? of : of.slice(0, GUIDE_FEW);
      for (const x of shown) {
        const row = this.guideItem(list, x, { openEntry: (file) => this.plugin.openPerspicacia({ perspicacia: file, path: '' }), open: items.length <= 2, lead: many && !all && !cat && x.broad });
        row.addClass(`lmp-guide-card`);
        row.dataset.cat = x.cat;
        row.toggleClass('is-broad', x.broad);
        row.prepend(createDiv({ cls: 'lmp-guide-cat', text: tLabel(labels.get(x.cat) || x.cat) }));
      }
      if (shown.length < of.length)
        list.createEl('button', { cls: 'lmp-small-btn', text: t('Show all ({n})', { n: of.length }) }).addEventListener('click', () => {
          all = true;
          draw();
        });
      bar && bar.querySelectorAll('button').forEach((b) => {
        b.toggleClass('is-active', b.dataset.cat === cat);
        b.setAttr('aria-pressed', String(b.dataset.cat === cat));
      });
    };
    if (bar)
      for (const k of [...labels.keys()].filter((k) => items.some((x) => x.cat === k))) {
        const b = bar.createEl('button', { cls: 'lmp-guide-type', attr: { 'data-cat': k } });
        b.createSpan({ text: tLabel(labels.get(k)) });
        b.createSpan({ cls: 'lmp-guide-type-n', text: String(items.filter((x) => x.cat === k).length) });
        b.addEventListener('click', () => {
          cat = cat === k ? null : k;
          draw();
        });
      }
    draw();
  }

  appendHighlighted(el, key, text) {
    for (const part of highlightParts(key, text)) {
      if (part.hit) el.createEl('mark', { cls: 'lmp-word-hit', text: part.s });
      else el.appendText(part.s);
    }
  }

  async renderPaneDoc(entry, comp, token) {
    const { file, subpath } = entry;
    if (file.disk) await readFile(this.app, file);
    const title = fileMeta(this.app, file)?.frontmatter?.title || file.basename;
    this.paneHeader(title, {
      back: () => {
        this.paneStack.pop();
        this.renderPane();
      },
      extra: (iconBtn) => iconBtn('external-link', t('Open in a tab'), () => this.plugin.openFileRaw(file, 'tab', subpath)),
    });
    const content = this.paneEl.createDiv({ cls: 'lmp-pane-content lmp-doc', text: t('Loading…') });
    content.dataset.sourcePath = file.path;
    const text = await this.bible.readDoc(file);
    if (token !== this.paneToken) return;
    content.empty();
    const blockId = subpath && subpath.startsWith('#^') ? subpath.slice(2) : null;
    if (blockId) {
      const md = extractBlock(text, blockId);
      if (md != null) {
        await renderMd(this.app, md, content.createDiv('lmp-study-card'), file.path, comp);
        const full = content.createEl('button', { cls: 'lmp-small-btn', text: t('Show the whole document') });
        full.addEventListener('click', () => {
          this.paneStack[this.paneStack.length - 1] = { file, subpath: '' };
          this.renderPane();
        });
        return;
      }
    }
    if (text.length > 250000) {
      content.createDiv({ cls: 'lmp-empty', text: t('Very long document: open it in a tab.') });
      const b = content.createEl('button', { cls: 'lmp-small-btn', text: t('Open in a tab') });
      b.addEventListener('click', () => this.plugin.openFileRaw(file, 'tab', subpath));
      return;
    }
    const body = stripFrontmatter(text).replace(/<!--[\s\S]*?-->/g, '');
    await renderMd(this.app, body, content.createDiv('lmp-md'), file.path, comp);
  }

  /* ---------------- links in the pane ---------------- */

  sourcePathFor(el) {
    const holder = el.closest('[data-source-path]');
    return holder ? holder.dataset.sourcePath : this.chapterData?.file.path || '';
  }

  onLinkClick(evt) {
    const target = evt.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.closest('a')) this.hidePopover();
    const jw = target.closest('a[href^="jwlibrary:"]');
    if (jw) {
      evt.preventDefault();
      evt.stopPropagation();
      const codes = codesFromJwUrl(jw.getAttribute('href'));
      if (!codes) return;
      const ref = refFromCodes(codes[0], codes[1]);
      if (evt.metaKey || evt.ctrlKey) this.plugin.openInJwLibrary(ref);
      else this.showRefPopover(jw, ref);
      return;
    }
    const a = target.closest('a.internal-link');
    if (!a) return;
    evt.preventDefault();
    evt.stopPropagation();
    const href = a.dataset.href || a.getAttribute('href');
    if (!href) return;
    const src = this.sourcePathFor(a);
    if (evt.metaKey || evt.ctrlKey) return this.openLink(href, src, evt);
    this.showCitePopover(a, href, src).then((ok) => ok || this.openLink(href, src, evt, a));
  }

  /**
   * Click on a cited publication ("Citato in", ¶N): the paragraph in a popup, with "Open" to enter the document.
   * On the title it shows all the ¶ of the same line. false = not a library document, it opens as before.
   */
  async showCitePopover(a, linktext, sourcePath) {
    const file = this.bible.resolveLink(linktext, sourcePath);
    if (!file || file.extension !== 'md' || this.bible.refFromFile(file)) return false;
    const lib = this.plugin.library;
    // Library not loaded yet: the link opens right away as before, the popup will be ready from the next click.
    if (!lib.byFile || !lib.byFile.size) {
      lib.ensureLoaded().catch(() => null);
      return false;
    }
    const d = lib.byFile.get(file.basename);
    if (!d) return false;
    const pars = citedPars(a, linktext);
    const token = (this.citePopToken = (this.citePopToken || 0) + 1);
    const open = (par) => {
      this.hidePopover();
      if (this.wantSplit()) this.openInSplit({ doc: d, par });
      else this.plugin.openLibraryDoc(d, par);
    };
    const tmp = createDiv();
    await fillCitePreview(tmp, this.plugin, d, pars, open, { close: () => this.hidePopover(), grown: () => this.positionPopover(a, 440) });
    if (token !== this.citePopToken) return true;
    const pop = this.popoverEl;
    pop.empty();
    pop.append(...tmp.childNodes);
    this.positionPopover(a, 440);
    return true;
  }

  /**
   * Reference tapped in the study text: the verse in a small box, without changing page.
   * "Open" opens it here (← to go back), "Side" in the pane next to it (not on the phone).
   */
  async showRefPopover(anchor, ref) {
    const token = (this.citePopToken = (this.citePopToken || 0) + 1);
    const data = await this.bible.getChapter(ref.book, ref.chapter).catch(() => null);
    if (token !== this.citePopToken) return;
    const first = ref.verse || 1;
    const last = ref.verse ? Math.max(first, ref.verseEnd || first) : Math.min(data ? data.verseCount : 1, 3);
    const verses = [];
    for (let v = first; v <= last; v++) verses.push(v);
    const open = (side) => {
      this.hidePopover();
      if (side) this.openInSplit({ ref });
      else this.navigate(ref);
    };
    const pop = this.popoverEl;
    pop.empty();
    pop.createDiv({ cls: 'lmp-pop-title', text: this.bible.refLabel(ref) });
    const txt = pop.createDiv('lmp-ref-pop-text');
    if (!fillVerses(this.plugin, txt, data, ref, verses)) txt.setText(t('Text not found.'));
    else if (!ref.verse) txt.appendText(' …');
    const bar = pop.createDiv('lmp-cite-pop-actions');
    if (!Platform.isPhone) bar.createEl('button', { text: t('Side') }).addEventListener('click', () => open(true));
    bar.createEl('button', { cls: 'mod-cta', text: t('Open') }).addEventListener('click', () => open(false));
    this.positionPopover(anchor, 420);
  }

  onLinkHover(evt) {
    const target = evt.target;
    if (!(target instanceof HTMLElement)) return;
    const a = target.closest('a.internal-link');
    if (!a) return;
    this.app.workspace.trigger('hover-link', {
      event: evt,
      source: VIEW_TYPE,
      hoverParent: this,
      targetEl: a,
      linktext: a.dataset.href || a.getAttribute('href'),
      sourcePath: this.sourcePathFor(a),
    });
  }

  /** anchor: the tapped link; if it is a verse its preview is shown first. */
  openLink(linktext, sourcePath, evt, anchor) {
    const file = this.bible.resolveLink(linktext, sourcePath);
    if (!file) {
      const ref = this.bible.refFromLinkpath(linktext);
      if (ref && ref.chapter) {
        if (anchor) this.showRefPopover(anchor, ref);
        else if (this.wantSplit()) this.openInSplit({ ref });
        else this.navigate(ref);
        return;
      }
      new Notice(t('Link not found: {link}', { link: linktext }));
      return;
    }
    const hash = linktext.indexOf('#');
    const subpath = hash >= 0 ? linktext.slice(hash) : '';
    if (evt && (evt.metaKey || evt.ctrlKey)) {
      this.plugin.openFileRaw(file, 'tab', subpath);
      return;
    }
    const ref = this.bible.refFromFile(file);
    if (ref) {
      if (anchor && ref.chapter) this.showRefPopover(anchor, ref);
      else if (this.wantSplit()) this.openInSplit({ ref });
      else this.navigate(ref);
      return;
    }
    if (file.extension !== 'md') {
      this.plugin.openFileRaw(file, 'tab', subpath);
      return;
    }
    if (this.wantSplit()) {
      this.openFileInSplit(file, subpath);
      return;
    }
    this.paneStack.push({ file, subpath });
    this.renderPane();
  }

  /** Pane colours: they highlight (or erase) the fully selected verses. */
  async setHighlight(color) {
    const d = this.chapterData;
    if (!d) return;
    const ranges = [...this.selected].sort((a, b) => a - b).map((v) => ({ v, s: 0, e: -1 }));
    this.plugin.cutMarks(d.book.num, d.chapter, ranges);
    if (color) this.plugin.addMark(d.book.num, d.chapter, color, ranges);
    this.decorateVerses();
    this.renderPane();
  }
}

export { BibleView };
