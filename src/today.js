import { ItemView, Notice, setIcon } from 'obsidian';
import { renderBibleDownload } from './bible-epub.js';
import { renderWeekCard } from './library-view.js';
import { contentLang, formatDate, t } from './i18n.js';
import { renderReadingPlans } from './reading-plans-view.js';
import { fileSrc } from './file.js';
import { categoryOf, refFromCodes } from './text.js';
import { addViewSwitch, pubLangButton } from './ui.js';

/* ------------------------------------------------------------------ */
/* Today: where you start from (week, resume, bookmarks, search)     */
/* ------------------------------------------------------------------ */

const TODAY_VIEW_TYPE = 'lampada-oggi';

class TodayView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() {
    return TODAY_VIEW_TYPE;
  }

  getIcon() {
    return 'sun';
  }

  getDisplayText() {
    return t('Today');
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass('lmp-today-view');
    const tb = root.createDiv('lmp-toolbar');
    this.backBtn = tb.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': t('Back') } });
    setIcon(this.backBtn, 'arrow-left');
    this.backBtn.addEventListener('click', () => this.inShell && this.inShell.goBack());
    this.backBtn.toggle(!!this.inShell);
    addViewSwitch(tb, this.plugin, 'home', () => this.render(), this.inShell);
    this.bodyEl = root.createDiv('lmp-today-body');
    this.render();
  }

  /** Lampada commands (before, only in the settings or in the commands). */
  run(id) {
    this.app.commands.executeCommandById(`${this.plugin.manifest.id}:${id}`);
  }

  /** Obsidian's vertical bar with the native interface (shell.js): download and backup within reach. */
  railActions() {
    return [
      ['archive-restore', t('Import JW Library® backup…'), () => this.run('import-jwlibrary')],
      ['archive', t('Export JW Library® backup…'), () => this.run('export-jwlibrary')],
      ['download', t('Download publications…'), () => this.run('import-epub')],
    ];
  }

  /** "More options" with the native interface: the rest. */
  fillMenu(menu) {
    menu.addItem((i) => i.setTitle(t('Download the Bible')).setIcon('download').onClick(() => this.run('download-bible')));
    menu.addItem((i) => i.setTitle(t('What\'s new in Lampada')).setIcon('sparkles').onClick(() => this.run('news')));
    menu.addItem((i) => i.setTitle(t('Open settings')).setIcon('settings').onClick(() => {
      this.app.setting.open();
      this.app.setting.openTabById(this.plugin.manifest.id);
    }));
  }

  /** The shell shows it again: week, recent and "resume" may have changed. */
  onShown() {
    this.render();
  }

  snapshot() {
    return {};
  }

  render() {
    const p = this.plugin;
    const el = this.bodyEl;
    if (!el) return;
    el.empty();
    const wrap = el.createDiv('lmp-today');
    // Space for the extensions, above everything (hidden while empty).
    const top = wrap.createDiv('lmp-today-top');
    if (p.has('homeTop')) p.ask('homeTop', top).catch((e) => console.error('[lampada] homeTop', e));
    const now = new Date();
    const day = formatDate(now, { weekday: 'long', day: 'numeric', month: 'long' });
    // The date and, on the same line, the publication language (as in the Bible and Library home pages).
    const head = wrap.createDiv('lmp-today-head');
    head.createDiv({ cls: 'lmp-today-date', text: day.charAt(0).toUpperCase() + day.slice(1) });
    // Search or ask: the same window as "Search everywhere", which also offers to ask the library.
    const search = head.createEl('button', { cls: 'lmp-today-search' });
    setIcon(search.createSpan('lmp-today-search-icon'), 'search');
    search.createSpan({ text: t('Search or ask: a verse, a title, a topic, a question…') });
    search.addEventListener('click', () => p.openSearch());
    pubLangButton(p, head);
    // On first launch there is no Bible: the panel to download it, at the top.
    const dl = wrap.createDiv();
    p.bible.ensureLoaded().catch((e) => {
      if (!e || !e.noBible || !dl.isConnected) return;
      renderBibleDownload(p, dl, { onDone: () => p.openReader({ book: 1, chapter: 1 }) });
    });

    // Two columns when there is room (Duo open, computer): on the left the daily text and Resume, on the right the
    // week, the reading programs, bookmarks and recent. When narrow, one column, in the same order: first what is used most.
    const cols = wrap.createDiv('lmp-today-cols');
    const colA = cols.createDiv('lmp-today-col');
    const colB = cols.createDiv('lmp-today-col');

    this.renderDayText(colA.createDiv());

    // Resume: where you had got to in the Bible and in the last publication.
    const cont = [];
    const last = p.last;
    if (last && last.book && p.bible.byNum && p.bible.byNum.get(last.book)) {
      const b = p.bible.byNum.get(last.book);
      cont.push({ cls: `cat-${categoryOf(last.book)}`, abbr: b.abbr, kind: t('Bible'), title: p.bible.refLabel({ book: last.book, chapter: last.chapter }), open: () => p.openReader({ book: last.book, chapter: last.chapter, verse: last.verse }) });
    }
    const ll = p.ui.libLast;
    const d = ll && ll.mode === 'doc' && p.library.byDocId && p.library.byDocId.get(String(ll.doc));
    if (d) cont.push({ cls: `cat-lib-${d.pub.category}`, cover: p.library.pubCover(d.pub), kind: d.pub.title, title: d.title, open: () => p.openLibraryDoc(d) });
    if (cont.length) {
      colA.createEl('h4', { cls: 'lmp-section-title', text: t('Resume') });
      const row = colA.createDiv('lmp-today-continue');
      for (const c of cont) {
        const b = row.createEl('button', { cls: `lmp-today-card ${c.cls}` });
        // a small book: the abbreviation in the color of its group, or the cover
        const art = b.createSpan('lmp-today-card-icon');
        if (c.abbr) art.setText(c.abbr);
        else if (c.cover) art.createEl('img', { attr: { src: fileSrc(this.app, c.cover), alt: '' } });
        else setIcon(art, 'library-big');
        const tx = b.createSpan('lmp-today-card-text');
        tx.createSpan({ cls: 'lmp-today-card-kind', text: c.kind });
        tx.createSpan({ cls: 'lmp-today-card-title', text: c.title });
        b.addEventListener('click', c.open);
      }
    }
    renderWeekCard(p, colB, (st) => p.openLibraryAt(st));
    renderReadingPlans(p, colB.createDiv()).catch((e) => console.error('[lampada] reading programs', e));

    p.renderPlaces(colB.createDiv(), null, true);
    // At startup Bible and library load later: on the first pass book names, «Resume», the Watchtower are missing.
    // When they are ready it is redrawn, only once (if they were already ready, before it is seen).
    if (!this.loadWaited) {
      this.loadWaited = true;
      Promise.all([p.bible.ensureLoaded(), p.library.ensureLoaded()]).catch(() => null).then(() => el.isConnected && this.render());
    }
  }

  /**
   * Daily text, one day at a time as in JW Library®: ‹ › (or a swipe) for the other days, «Today»
   * to go back. The comment opens in the card; the icon opens it in the Library (highlights, notes).
   * If that year's booklet is missing, the button to download it.
   */
  async renderDayText(el) {
    const p = this.plugin;
    const today = new Date();
    const date = this.dayDate || today;
    const isToday = date.toDateString() === today.toDateString();
    const r = await p.library.dailyText(date, contentLang(p.settings)).catch(() => null);
    if (!el.isConnected) return;
    el.empty();
    const card = el.createDiv('lmp-week-card lmp-daytext');
    card.dataset.ignoreSwipe = 'true'; // the scroll changes day, it does not open the sidebar
    const go = (days) => {
      const d = new Date(date);
      d.setDate(d.getDate() + days);
      this.dayDate = days ? d : null;
      this.dayOpen = false;
      this.renderDayText(el);
    };
    const head = card.createDiv('lmp-daytext-head');
    head.createEl('h3', { text: t('Daily text') });
    if (!isToday) head.createEl('button', { cls: 'lmp-daytext-today', text: t('Today') }).addEventListener('click', () => go(0));
    const nav = (icon, label, days) => {
      const b = head.createEl('button', { cls: 'clickable-icon lmp-daytext-nav', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', () => go(days));
    };
    nav('chevron-left', t('Previous day'), -1);
    nav('chevron-right', t('Next day'), 1);
    let x0 = null;
    card.addEventListener('touchstart', (e) => (x0 = e.touches[0].clientX), { passive: true });
    card.addEventListener('touchend', (e) => {
      const dx = x0 == null ? 0 : e.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 60) go(dx > 0 ? -1 : 1);
    });
    const label = formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
    card.createDiv({ cls: 'lmp-daytext-date', text: r ? r.title : label.charAt(0).toUpperCase() + label.slice(1) });

    if (r === undefined) {
      const year = date.getFullYear();
      card.createDiv({ cls: 'lmp-daytext-text', text: t('To read it here you need the {year} booklet (about 3 MB, from jw.org).', { year: year }) });
      const b = card.createEl('button', { cls: 'mod-cta lmp-daytext-dl', text: t('Download') });
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          if (!(await p.downloadPub(`es${String(year).slice(2)}`))) new Notice(t('The {year} booklet isn’t on jw.org yet.', { year: year }));
        } catch (e) {
          if (!e.cancelled) new Notice(t('Failed: {why}', { why: e.message || e }));
        } finally {
          if (el.isConnected) this.renderDayText(el);
        }
      });
      return;
    }
    if (r === null) {
      card.createDiv({ cls: 'lmp-daytext-text', text: t('No text for this day.') });
      return;
    }
    const ref = r.codes && refFromCodes(r.codes[0], r.codes[1]);
    card.createDiv({ cls: 'lmp-daytext-theme', text: r.theme });
    const body = card.createDiv({ cls: `lmp-daytext-text${this.dayOpen ? '' : ' is-clamped'}` });
    for (const par of r.text.split('\n\n')) body.createEl('p', { text: par });
    if (!this.dayOpen) body.addEventListener('click', () => ((this.dayOpen = true), this.renderDayText(el)));
    const acts = card.createDiv('lmp-daytext-actions');
    if (ref) acts.createEl('button', { cls: 'lmp-week-chip', text: p.bible.refLabel(ref) || r.theme }).addEventListener('click', () => p.openReader(ref));
    acts.createEl('button', { cls: 'lmp-week-chip', text: this.dayOpen ? t('Show less') : t('Read all') }).addEventListener('click', () => {
      this.dayOpen = !this.dayOpen;
      this.renderDayText(el);
    });
    const lib = acts.createEl('button', { cls: 'clickable-icon lmp-daytext-nav', attr: { 'aria-label': t('Open in the Library') } });
    setIcon(lib, 'library-big');
    lib.addEventListener('click', () => p.openLibraryDoc(r.d, r.pid ?? undefined));
  }
}

export { TODAY_VIEW_TYPE, TodayView };
