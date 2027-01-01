import { ItemView, Menu, Platform, Scope, debounce, setIcon } from 'obsidian';
import { BibleView } from './bible-view.js';
import { LibraryView } from './library-view.js';
import { LibraryChatView } from './library-chat.js';
import { TodayView } from './today.js';
import { ScrabbView } from './scrabb-view.js';
import { t, tLabel } from './i18n.js';
import { AREAS, PlacesModal, keyOf, nativeChrome, setBarsHidden } from './ui.js';

/* ------------------------------------------------------------------ */
/* Lampada: a single view with Bible, Library, SCRABB and Ask          */
/* ------------------------------------------------------------------ */

const APP_VIEW_TYPE = 'lampada-app';
const SECTIONS = { home: TodayView, bible: BibleView, lib: LibraryView, scrabb: ScrabbView, chat: LibraryChatView };
// Section keys (registered with viewKeys): the shell passes them to the visible one.
const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'Mod+F'];

/**
 * The sections are the usual views (BibleView, LibraryView…), created in here and not as Obsidian tabs:
 * `view.inShell` is the shell. Single history: before every change (inside a section or between sections) where you
 * were is set aside ({ area, snap }); Back restores it, even from one section to another.
 */
class LampadaView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.sections = new Map();
    this.creating = new Map();
    this.area = null;
    this.stack = [];
    this.fwd = []; // Forward: where you were before Back
    this.saved = {};
    this.switching = false;
    // Notes opened from here go in another tab, not in place of the shell. On the phone with Obsidian 1.16 they do not:
    // Obsidian shows search, tabs and + only in "navigation" views (trial: if nothing changes, go back to false).
    this.navigation = nativeChrome();
  }

  getViewType() {
    return APP_VIEW_TYPE;
  }

  getIcon() {
    return (AREAS.find((a) => a[0] === this.area) || [null, 'lamp'])[1];
  }

  getDisplayText() {
    const v = this.current();
    return v ? v.getDisplayText() : 'Lampada';
  }

  current() {
    return this.sections.get(this.area) || null;
  }

  getState() {
    const st = { ...this.saved, area: this.area || undefined };
    for (const [a, v] of this.sections) st[a] = v.getState();
    return st;
  }

  async setState(state, result) {
    await super.setState(state, result);
    if (!state) return;
    for (const a of Object.keys(SECTIONS)) {
      if (!state[a]) continue;
      if (this.sections.has(a)) await this.sections.get(a).setState(state[a], { history: false });
      else this.saved[a] = state[a];
    }
    if (this.hostEl) await this.show(state.area || this.area || 'home', { push: false });
    else this.pendingArea = state.area;
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass('lmp-shell');
    // Phone and tablet: a tap that moves slightly (e.g. on a book of the left column) was taken by Obsidian for
    // a swipe and it opened its sidebar. Here horizontal gestures belong to Lampada (chapter, page): Obsidian skips them.
    root.dataset.ignoreSwipe = 'true';
    this.hostEl = root.createDiv('lmp-shell-host');
    // Tabs at the bottom: visible only when the shell is narrow (phone, Split View), the CSS decides.
    this.buildTabbar(root);
    this.scope = new Scope(this.app.scope);
    for (const key of KEYS) {
      this.scope.register(...keyOf(key), (evt, ctx) => {
        const h = ((this.current() || {}).keyHandlers || []).find(([k]) => k === key);
        return h ? h[1](evt, ctx) : true;
      });
    }
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.plugin.applyAppMode()));
    this.registerEvent(this.app.workspace.on('resize', () => this.syncNative()));
    // Phone with Obsidian 1.16 (Duo): opening the app or the phone, Obsidian opens the left sidebar by itself.
    // With Lampada in front it is closed again; opened by hand it stays (the window size does not change).
    if (nativeChrome()) {
      let width = window.innerWidth;
      const closeLeft = () => {
        if (this.app.workspace.getActiveViewOfType(LampadaView) !== this) return;
        for (const ms of [300, 900]) window.setTimeout(() => this.app.workspace.leftSplit?.collapse?.(), ms);
      };
      this.registerEvent(this.app.workspace.on('resize', () => {
        if (window.innerWidth === width) return;
        width = window.innerWidth;
        closeLeft();
      }));
      this.app.workspace.onLayoutReady(closeLeft);
    }
    // setState arrives right after onOpen with the section to show: otherwise the last used one.
    window.setTimeout(() => {
      if (!this.area) this.show(this.pendingArea || this.plugin.ui.shellArea || 'home', { push: false });
    }, 0);
    this.plugin.applyAppMode();
    // Bible and Library are prepared right after, hidden: the first switch does not wait for loading.
    window.setTimeout(async () => {
      this.preloading = true; // the prepared sections do not end up among the recents
      for (const a of ['bible', 'lib']) await this.section(a).catch(() => null);
      this.preloading = false;
    }, 1500);
  }

  async onClose() {
    if (this.toolbarObserver) this.toolbarObserver.disconnect();
    for (const v of this.sections.values()) {
      try {
        await v.onClose();
      } catch (e) {
        console.warn('[lampada] chiusura della sezione', e);
      }
    }
    this.sections.clear();
    this.contentEl.empty();
    // Without a shell app mode would hide Obsidian with no way to go back.
    window.setTimeout(() => this.plugin.applyAppMode(), 0);
  }

  /** The section (created the first time it is needed, with the saved state). */
  section(area) {
    if (this.sections.has(area)) return Promise.resolve(this.sections.get(area));
    if (!this.creating.has(area)) {
      this.creating.set(
        area,
        (async () => {
          const v = new SECTIONS[area](this.leaf, this.plugin);
          v.inShell = this;
          v.shellArea = area;
          const el = v.containerEl instanceof HTMLElement ? v.containerEl : createDiv();
          if (!(v.contentEl instanceof HTMLElement)) v.contentEl = el.createDiv('view-content');
          v.containerEl = el;
          el.addClass('lmp-area');
          el.dataset.area = area;
          el.hide();
          this.hostEl.appendChild(el);
          this.addChild(v);
          await v.onOpen();
          const saved = this.saved[area] || (area === 'bible' && this.plugin.last ? { ...this.plugin.last } : null);
          if (saved) await v.setState(saved, { history: false });
          delete this.saved[area];
          this.sections.set(area, v);
          this.creating.delete(area);
          return v;
        })()
      );
    }
    return this.creating.get(area);
  }

  /** Shows a section; first sets aside where you were (unless push: false). */
  async show(area, opts = {}) {
    if (!SECTIONS[area]) area = 'home';
    if (area === this.area && this.sections.has(area)) return this.current();
    const prev = this.current();
    if (opts.push !== false && prev) this.push(prev, prev.snapshot ? prev.snapshot() : {});
    // Full screen (bars hidden while scrolling) applies to the section being left: otherwise the section pill and the
    // Obsidian bars stayed hidden in the new one too, and you no longer knew how to get out.
    if (prev && prev.barsHidden) setBarsHidden(prev, false);
    const v = await this.section(area);
    this.area = area;
    for (const [a, s] of this.sections) s.containerEl.toggle(a === area);
    this.plugin.ui.shellArea = area;
    this.plugin.requestSave();
    this.updateChrome();
    this.watchToolbar(v);
    if (v.applyTypography) v.applyTypography();
    if (v.onShown) v.onShown();
    this.leaf.updateHeader?.();
    this.app.workspace.requestSaveLayout();
    return v;
  }

  /**
   * Goes to a section and does something there (`fn(view)`: navigate, select…). Coming from another section, show() has
   * already set aside the "where you were": the step inside the new section does not add another one.
   */
  async go(area, fn) {
    const from = this.area;
    const v = await this.show(area);
    if (fn) {
      this.switching = from !== null && from !== area;
      try {
        await fn(v);
      } finally {
        this.switching = false;
      }
    }
    return v;
  }

  /** A section is about to change page: where it was, for Back. */
  push(view, snap) {
    if (this.switching || !view || view.shellArea !== this.area) return;
    this.stack.push({ area: view.shellArea, snap });
    if (this.stack.length > 100) this.stack.shift();
    this.fwd = [];
    this.updateChrome();
  }

  async goBack() {
    const e = this.stack.pop();
    if (!e) return;
    this.fwd.push(this.here());
    const v = await this.show(e.area, { push: false });
    if (v.restore) await v.restore(e.snap);
    this.updateChrome();
  }

  /** Forward: redoes the step that Back undid (a new step clears it, as in the browser). */
  async goForward() {
    const e = this.fwd.pop();
    if (!e) return;
    this.stack.push(this.here());
    const v = await this.show(e.area, { push: false });
    if (v.restore) await v.restore(e.snap);
    this.updateChrome();
  }

  here() {
    const cur = this.current();
    return { area: this.area, snap: cur && cur.snapshot ? cur.snapshot() : {} };
  }

  /** Back button of every section and tabs at the bottom. */
  updateChrome() {
    for (const v of this.sections.values()) if (v.backBtn) v.backBtn.toggleClass('is-disabled', !this.stack.length);
    if (this.tabbarEl) this.tabbarEl.querySelectorAll('[data-area]').forEach((b) => b.toggleClass('is-active', b.dataset.area === this.area));
    if (this.syncLater) this.syncLater(); // Forward appears or disappears
  }

  /** Section already open tapped again: its initial page. */
  async home(area) {
    const v = await this.go(area);
    if (area === 'bible') await v.navigate({ mode: 'books' });
    else if (area === 'lib') await v.navigate({ mode: 'home' });
    else if (area === 'scrabb') v.goHome();
    else if (area === 'home') v.render();
  }

  /**
   * Native interface (Obsidian 1.16 on phones): the section's bar is hidden and its visible buttons
   * become actions of Obsidian's native header, in the same order. Those that don't fit go into the
   * "More options" menu (onPaneMenu). The bar stays in the page, hidden: a tap on the action presses its button,
   * and when the section changes the buttons (MutationObserver) the actions are rebuilt.
   */
  watchToolbar(v) {
    if (this.toolbarObserver) this.toolbarObserver.disconnect();
    const tb = v && v.contentEl && v.contentEl.querySelector(':scope > .lmp-toolbar:not(.scrabb-header)');
    this.toolbarEl = tb || null;
    if (tb) {
      if (!this.syncLater) this.syncLater = debounce(() => this.syncNative(), 100, true);
      this.toolbarObserver = new MutationObserver(this.syncLater);
      this.toolbarObserver.observe(tb, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'aria-label', 'disabled'] });
    }
    this.syncNative();
  }

  syncNative() {
    const on = nativeChrome();
    this.containerEl?.toggleClass?.('lmp-native-shell', on);
    // the sections pill with the glass of Obsidian's buttons (its own class, follows the theme)
    this.tabbarEl?.toggleClass?.('mod-raised', on);
    this.menuActions = [];
    if (!on) {
      for (const el of this.actionEls || []) el.remove();
      this.actionEls = [];
      this.railSig = '';
      return;
    }
    const v = this.current();
    // First the buttons common to all sections, always in the same places (greyed when not needed, never removed):
    // Back, switching between Bible and publications, Search, Bookmarks and recent.
    const items = [
      ['arrow-left', t('Back'), () => this.goBack(), this.stack.length > 0],
      this.area === 'bible' ? ['library-big', t('Go to Library'), () => this.go('lib')] : ['book-open', t('Go to Bible'), () => this.go('bible')],
      ['search', t('Search everywhere'), () => this.plugin.openSearch(this.area === 'bible' ? v : null)],
      ['bookmark', t('Bookmarks and recent'), () => new PlacesModal(this.plugin, (v && v.herePlace && v.herePlace()) || null, '').open()],
    ];
    // Bible and Library: publication language, translation and side-by-side language in a single menu
    if (v && v.langItems) items.push(['languages', t('Language'), (evt) => this.showLangMenu(v, evt)]);
    // section actions (Today: download and backup; Library: download)
    if (v && v.railActions) items.push(...v.railActions());
    // Forward and Text appearance are in More options (onPaneMenu); bookmarks and recent are a single button
    const common = new Set(items.map((i) => i[0]).concat('arrow-left', 'history', 'type'));
    // Then those of the section; previous and next in the same order in Bible and Library.
    const SLOTS = ['chevron-left', 'chevron-right'];
    const rank = (i) => (SLOTS.includes(i[0]) ? SLOTS.indexOf(i[0]) : SLOTS.length);
    const rest = [];
    // SCRABB and Ask have no bar: the common buttons remain (Back, Bible/Library, Search, Bookmarks)
    for (const b of this.toolbarEl ? this.toolbarEl.querySelectorAll('button') : []) {
      if (b.closest('.lmp-switch') || b.hasClass('lmp-app-toggle') || b.hasClass('is-disabled') || b.disabled) continue;
      // the title (Books and chapters) is in More options (the Bible's fillMenu)
      if ((v && b === v.backBtn) || b.hasClass('lmp-tb-title')) continue;
      if (getComputedStyle(b).display === 'none') continue;
      const icon = ((b.querySelector('svg')?.getAttribute('class') || '').match(/lucide-([\w-]+)/) || [])[1];
      // the section's ⋯ menu already goes into "More options" (lucide calls more-vertical "ellipsis-vertical")
      if (!icon || common.has(icon) || /^(more-|ellipsis)/.test(icon)) continue;
      rest.push([icon, b.getAttribute('aria-label') || '', () => b.click()]);
    }
    items.push(...rest.sort((a, b) => rank(a) - rank(b)));
    // Duo (has-trailing-rail): the actions go into Obsidian's vertical bar, below its own (sidebars, "More
    // options"); elsewhere into the header at the top, next to the title. Those that don't fit go into "More options".
    const fit = document.body.hasClass('has-trailing-rail')
      ? Math.max(6, Math.floor((window.innerHeight - 260) / 44))
      : Math.max(6, Math.floor((this.containerEl.clientWidth - 220) / 44));
    this.menuActions = items.slice(fit).filter((i) => i[3] !== false);
    const shown = items.slice(0, fit);
    this.railItems = shown;
    const sig = shown.map((i) => `${i[0]}|${i[1]}`).join('\n');
    // Same buttons: only grey/active is updated, without rebuilding the native bar (faster, no flicker)
    if (sig !== this.railSig) {
      for (const el of this.actionEls || []) el.remove();
      this.railSig = sig;
      // addAction puts each action before the others: they are added from the last one; the tap reads the current button
      this.actionEls = [];
      for (let n = shown.length - 1; n >= 0; n--) {
        this.actionEls[n] = this.addAction(shown[n][0], shown[n][1], (evt) => {
          const it = this.railItems[n];
          if (it && it[3] !== false) it[2](evt);
        });
      }
    }
    this.actionEls.forEach((el, n) => {
      const off = shown[n][3] === false;
      el.toggleClass('is-disabled', off);
      el.setAttribute('aria-disabled', String(off));
    });
  }

  async showLangMenu(v, evt) {
    const menu = new Menu();
    await v.langItems(menu);
    if (evt && (evt.clientX || evt.clientY)) menu.showAtMouseEvent(evt);
    else menu.showAtPosition({ x: window.innerWidth - 120, y: 80 });
  }

  /** Obsidian's "More options" (native interface): the buttons that aren't at the top and the section's ⋯ menu. */
  onPaneMenu(menu, source) {
    super.onPaneMenu(menu, source);
    if (!nativeChrome()) return;
    if (this.fwd.length) {
      menu.addSeparator();
      menu.addItem((i) => i.setTitle(t('Forward')).setIcon('arrow-right').onClick(() => this.goForward()));
    }
    if ((this.menuActions || []).length) menu.addSeparator();
    for (const [icon, label, run] of this.menuActions || []) menu.addItem((i) => i.setTitle(label).setIcon(icon).onClick(run));
    const v = this.current();
    if (v && v.fillMenu) {
      menu.addSeparator();
      v.fillMenu(menu);
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t('New Lampada tab')).setIcon('plus').onClick(() => this.plugin.openShellTab(this.getState())));
  }

  /** Narrow shell: the sections at the bottom, as in an app. */
  buildTabbar(root) {
    const bar = (this.tabbarEl = root.createDiv('lmp-tabbar'));
    bar.dataset.ignoreSwipe = 'true'; // like the top bar (addViewSwitch): no sidebar on a tap
    for (const [id, icon, text] of AREAS) {
      const b = bar.createEl('button', { cls: 'lmp-tab', attr: { 'data-area': id, 'aria-label': tLabel(text) } });
      setIcon(b.createSpan('lmp-tab-icon'), icon);
      b.createSpan({ cls: 'lmp-tab-label', text: tLabel(text) });
      b.addEventListener('click', () => (id === this.area ? this.home(id) : this.go(id)));
    }
    if (Platform.isMobile) return this.buildMenuTab(bar);
    const app = bar.createEl('button', { cls: 'lmp-tab lmp-app-toggle', attr: { 'aria-label': t('App mode (hides Obsidian)') } });
    setIcon(app.createSpan('lmp-tab-icon'), 'maximize-2');
    app.createSpan({ cls: 'lmp-tab-label', text: t('App') });
    app.addEventListener('click', () => this.plugin.toggleAppMode());
  }

  /**
   * Phone and tablet: the last tab opens a menu with what app mode hides (sidebar, tabs)
   * and the app mode switch. This way you can reach Obsidian even without its bottom bar.
   */
  buildMenuTab(bar) {
    const b = bar.createEl('button', { cls: 'lmp-tab lmp-tab-menu', attr: { 'aria-label': t('Menu'), 'aria-haspopup': 'menu' } });
    setIcon(b.createSpan('lmp-tab-icon'), 'menu');
    b.createSpan({ cls: 'lmp-tab-label', text: t('Menu') });
    const run = (id) => this.app.commands.executeCommandById(id);
    b.addEventListener('click', (evt) => {
      const m = new Menu();
      m.addItem((i) => i.setTitle(t('Left sidebar')).setIcon('panel-left').onClick(() => run('app:toggle-left-sidebar')));
      m.addItem((i) => i.setTitle(t('Open tabs')).setIcon('copy').onClick(() => run('app:show-tab-switcher')));
      m.addItem((i) => i.setTitle(t('New Lampada tab')).setIcon('plus').onClick(() => this.plugin.openShellTab(this.getState())));
      m.addSeparator();
      m.addItem((i) => i.setTitle(t('App mode')).setIcon('maximize-2').setChecked(!!this.plugin.ui.appMode).onClick(() => this.plugin.toggleAppMode()));
      m.showAtMouseEvent(evt);
    });
  }
}

export { APP_VIEW_TYPE, LampadaView };
