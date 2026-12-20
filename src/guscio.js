import { ItemView, Menu, Platform, Scope, debounce, setIcon } from 'obsidian';
import { BibleView } from './bibbia-vista.js';
import { LibraryView } from './biblioteca-vista.js';
import { LibraryChatView } from './chat-biblioteca.js';
import { TodayView } from './oggi.js';
import { ScrabbView } from './scrabb-vista.js';
import { t } from './lingua.js';
import { AREAS, PlacesModal, nativeChrome, setBarsHidden } from './ui.js';

/* ------------------------------------------------------------------ */
/* Lampada: una vista sola con Bibbia, Biblioteca, SCRABB e Chiedi     */
/* ------------------------------------------------------------------ */

const APP_VIEW_TYPE = 'lampada-app';
const SECTIONS = { home: TodayView, bible: BibleView, lib: LibraryView, scrabb: ScrabbView, chat: LibraryChatView };
// Tasti delle sezioni (registrati con viewKeys): il guscio li passa a quella che si vede.
const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape'];

/**
 * Le sezioni sono le viste di sempre (BibleView, LibraryView…), create qui dentro e non come schede di Obsidian:
 * `view.inShell` è il guscio. Cronologia unica: prima di ogni cambio (dentro una sezione o tra sezioni) si mette da
 * parte dove si era ({ area, snap }); Indietro lo riprende, anche da una sezione all'altra.
 */
class LampadaView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.sections = new Map();
    this.creating = new Map();
    this.area = null;
    this.stack = [];
    this.fwd = []; // Avanti: dove si era prima di Indietro
    this.saved = {};
    this.switching = false;
    // Le note aperte da qui vanno in un'altra scheda, non al posto del guscio. Sul telefono con Obsidian 1.16 invece no:
    // Obsidian mostra cerca, schede e + solo nelle viste "di navigazione" (prova: se non cambia nulla, tornare a false).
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
    // Telefono e tablet: un tocco che si sposta di poco (es. su un libro della colonna di sinistra) Obsidian lo prendeva per
    // uno swipe e apriva la sua barra laterale. Qui i gesti orizzontali sono di Lampada (capitolo, pagina): Obsidian li salta.
    root.dataset.ignoreSwipe = 'true';
    this.hostEl = root.createDiv('lmp-shell-host');
    // Linguette in basso: si vedono solo quando il guscio è stretto (telefono, Split View), lo decide il CSS.
    this.buildTabbar(root);
    this.scope = new Scope(this.app.scope);
    for (const key of KEYS) {
      this.scope.register([], key, (evt, ctx) => {
        const h = ((this.current() || {}).keyHandlers || []).find(([k]) => k === key);
        return h ? h[1](evt, ctx) : true;
      });
    }
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.plugin.applyAppMode()));
    this.registerEvent(this.app.workspace.on('resize', () => this.syncNative()));
    // Telefono con Obsidian 1.16 (Duo): aprendo l'app o il telefono Obsidian apre da sé la barra laterale sinistra.
    // Con Lampada davanti si richiude; aperta a mano resta (la misura della finestra non cambia).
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
    // setState arriva subito dopo onOpen con la sezione da mostrare: altrimenti l'ultima usata.
    window.setTimeout(() => {
      if (!this.area) this.show(this.pendingArea || this.plugin.ui.shellArea || 'home', { push: false });
    }, 0);
    this.plugin.applyAppMode();
    // Bibbia e Biblioteca si preparano subito dopo, nascoste: il primo passaggio non aspetta il caricamento.
    window.setTimeout(async () => {
      this.preloading = true; // le sezioni preparate non finiscono tra i recenti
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
    // Senza guscio la modalità app nasconderebbe Obsidian senza un modo per tornare.
    window.setTimeout(() => this.plugin.applyAppMode(), 0);
  }

  /** La sezione (creata la prima volta che serve, con lo stato salvato). */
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

  /** Mostra una sezione; prima mette da parte dove si era (salvo push: false). */
  async show(area, opts = {}) {
    if (!SECTIONS[area]) area = 'home';
    if (area === this.area && this.sections.has(area)) return this.current();
    const prev = this.current();
    if (opts.push !== false && prev) this.push(prev, prev.snapshot ? prev.snapshot() : {});
    // Schermo pieno (barre nascoste scorrendo) vale per la sezione che si lascia: altrimenti la pillola delle sezioni e le
    // barre di Obsidian restavano nascoste anche nella nuova, e non si sapeva più come uscire.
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
   * Va in una sezione e ci fa qualcosa (`fn(view)`: navigate, select…). Arrivando da un'altra sezione, il "dove eri"
   * l'ha già messo da parte show(): il passo dentro la nuova sezione non se ne aggiunge un altro.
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

  /** Una sezione sta per cambiare pagina: dove era, per Indietro. */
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

  /** Avanti: rifà il passo che Indietro ha disfatto (un passo nuovo lo cancella, come nel browser). */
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

  /** Tasto Indietro di ogni sezione e linguette in basso. */
  updateChrome() {
    for (const v of this.sections.values()) if (v.backBtn) v.backBtn.toggleClass('is-disabled', !this.stack.length);
    if (this.tabbarEl) this.tabbarEl.querySelectorAll('[data-area]').forEach((b) => b.toggleClass('is-active', b.dataset.area === this.area));
    if (this.syncLater) this.syncLater(); // Avanti compare o sparisce
  }

  /** Sezione già aperta toccata di nuovo: la sua pagina iniziale. */
  async home(area) {
    const v = await this.go(area);
    if (area === 'bible') await v.navigate({ mode: 'books' });
    else if (area === 'lib') await v.navigate({ mode: 'home' });
    else if (area === 'scrabb') v.goHome();
    else if (area === 'home') v.render();
  }

  /**
   * Interfaccia nativa (Obsidian 1.16 sul telefono): la barra della sezione si nasconde e i suoi pulsanti visibili
   * diventano azioni dell'intestazione nativa di Obsidian, nello stesso ordine. Quelli che non ci stanno vanno nel menu
   * "Altre opzioni" (onPaneMenu). La barra resta nella pagina, nascosta: un tocco sull'azione preme il suo pulsante,
   * e quando la sezione cambia i pulsanti (MutationObserver) le azioni si rifanno.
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
    // la pillola delle sezioni col vetro dei pulsanti di Obsidian (classe sua, segue il tema)
    this.tabbarEl?.toggleClass?.('mod-raised', on);
    this.menuActions = [];
    if (!on) {
      for (const el of this.actionEls || []) el.remove();
      this.actionEls = [];
      this.railSig = '';
      return;
    }
    const v = this.current();
    // Prima i pulsanti comuni a tutte le sezioni, sempre negli stessi posti (grigi quando non servono, mai tolti):
    // Indietro, il passaggio tra Bibbia e pubblicazioni, Cerca, Segnalibri e recenti.
    const items = [
      ['arrow-left', t('Indietro'), () => this.goBack(), this.stack.length > 0],
      this.area === 'bible' ? ['library-big', t('Vai alla Biblioteca'), () => this.go('lib')] : ['book-open', t('Vai alla Bibbia'), () => this.go('bible')],
      ['search', t('Cerca ovunque'), () => this.plugin.openSearch(this.area === 'bible' ? v : null)],
      ['bookmark', t('Segnalibri e recenti'), () => new PlacesModal(this.plugin, (v && v.herePlace && v.herePlace()) || null, '').open()],
    ];
    // Bibbia e Biblioteca: lingua delle pubblicazioni, traduzione e lingua affiancata in un solo menu
    if (v && v.langItems) items.push(['languages', t('Lingua'), (evt) => this.showLangMenu(v, evt)]);
    // azioni della sezione (Oggi: scarica e backup; Biblioteca: scarica)
    if (v && v.railActions) items.push(...v.railActions());
    // Avanti e Aspetto del testo stanno in Altre opzioni (onPaneMenu); segnalibri e recenti sono un pulsante solo
    const common = new Set(items.map((i) => i[0]).concat('arrow-left', 'history', 'type'));
    // Poi quelli della sezione; precedente e successivo nello stesso ordine in Bibbia e Biblioteca.
    const SLOTS = ['chevron-left', 'chevron-right'];
    const rank = (i) => (SLOTS.includes(i[0]) ? SLOTS.indexOf(i[0]) : SLOTS.length);
    const rest = [];
    // SCRABB e Chiedi non hanno la barra: restano i pulsanti comuni (Indietro, Bibbia/Biblioteca, Cerca, Segnalibri)
    for (const b of this.toolbarEl ? this.toolbarEl.querySelectorAll('button') : []) {
      if (b.closest('.lmp-switch') || b.hasClass('lmp-app-toggle') || b.hasClass('is-disabled') || b.disabled) continue;
      // il titolo (Libri e capitoli) sta in Altre opzioni (fillMenu della Bibbia)
      if ((v && b === v.backBtn) || b.hasClass('lmp-tb-title')) continue;
      if (getComputedStyle(b).display === 'none') continue;
      const icon = ((b.querySelector('svg')?.getAttribute('class') || '').match(/lucide-([\w-]+)/) || [])[1];
      // il menu ⋯ della sezione va già in "Altre opzioni" (lucide chiama more-vertical "ellipsis-vertical")
      if (!icon || common.has(icon) || /^(more-|ellipsis)/.test(icon)) continue;
      rest.push([icon, b.getAttribute('aria-label') || '', () => b.click()]);
    }
    items.push(...rest.sort((a, b) => rank(a) - rank(b)));
    // Duo (has-trailing-rail): le azioni vanno nella barra verticale di Obsidian, sotto le sue (barre laterali, "Altre
    // opzioni"); altrove nell'intestazione in alto, accanto al titolo. Quelle che non ci stanno vanno in "Altre opzioni".
    const fit = document.body.hasClass('has-trailing-rail')
      ? Math.max(6, Math.floor((window.innerHeight - 260) / 44))
      : Math.max(6, Math.floor((this.containerEl.clientWidth - 220) / 44));
    this.menuActions = items.slice(fit).filter((i) => i[3] !== false);
    const shown = items.slice(0, fit);
    this.railItems = shown;
    const sig = shown.map((i) => `${i[0]}|${i[1]}`).join('\n');
    // Stessi pulsanti: si aggiornano solo grigio/attivo, senza rifare la barra nativa (più veloce, niente sfarfallio)
    if (sig !== this.railSig) {
      for (const el of this.actionEls || []) el.remove();
      this.railSig = sig;
      // addAction mette ogni azione prima delle altre: si aggiungono dall'ultima; il tocco legge il pulsante di adesso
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

  /** "Altre opzioni" di Obsidian (interfaccia nativa): i pulsanti che non stanno in alto e il menu ⋯ della sezione. */
  onPaneMenu(menu, source) {
    super.onPaneMenu(menu, source);
    if (!nativeChrome()) return;
    if (this.fwd.length) {
      menu.addSeparator();
      menu.addItem((i) => i.setTitle(t('Avanti')).setIcon('arrow-right').onClick(() => this.goForward()));
    }
    if ((this.menuActions || []).length) menu.addSeparator();
    for (const [icon, label, run] of this.menuActions || []) menu.addItem((i) => i.setTitle(label).setIcon(icon).onClick(run));
    const v = this.current();
    if (v && v.fillMenu) {
      menu.addSeparator();
      v.fillMenu(menu);
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t('Nuova scheda di Lampada')).setIcon('plus').onClick(() => this.plugin.openShellTab(this.getState())));
  }

  /** Guscio stretto: le sezioni in basso, come in un'app. */
  buildTabbar(root) {
    const bar = (this.tabbarEl = root.createDiv('lmp-tabbar'));
    bar.dataset.ignoreSwipe = 'true'; // come la barra in alto (addViewSwitch): niente barra laterale per un tocco
    for (const [id, icon, text] of AREAS) {
      const b = bar.createEl('button', { cls: 'lmp-tab', attr: { 'data-area': id, 'aria-label': t(text) } });
      setIcon(b.createSpan('lmp-tab-icon'), icon);
      b.createSpan({ cls: 'lmp-tab-label', text: t(text) });
      b.addEventListener('click', () => (id === this.area ? this.home(id) : this.go(id)));
    }
    if (Platform.isMobile) return this.buildMenuTab(bar);
    const app = bar.createEl('button', { cls: 'lmp-tab lmp-app-toggle', attr: { 'aria-label': t('Modalità app (nasconde Obsidian)') } });
    setIcon(app.createSpan('lmp-tab-icon'), 'maximize-2');
    app.createSpan({ cls: 'lmp-tab-label', text: t('App') });
    app.addEventListener('click', () => this.plugin.toggleAppMode());
  }

  /**
   * Telefono e tablet: l'ultima linguetta apre un menu con quello che la modalità app nasconde (barra laterale, schede)
   * e l'interruttore della modalità app. Così si arriva a Obsidian anche senza la sua barra in basso.
   */
  buildMenuTab(bar) {
    const b = bar.createEl('button', { cls: 'lmp-tab lmp-tab-menu', attr: { 'aria-label': t('Menu'), 'aria-haspopup': 'menu' } });
    setIcon(b.createSpan('lmp-tab-icon'), 'menu');
    b.createSpan({ cls: 'lmp-tab-label', text: t('Menu') });
    const run = (id) => this.app.commands.executeCommandById(id);
    b.addEventListener('click', (evt) => {
      const m = new Menu();
      m.addItem((i) => i.setTitle(t('Barra laterale sinistra')).setIcon('panel-left').onClick(() => run('app:toggle-left-sidebar')));
      m.addItem((i) => i.setTitle(t('Schede aperte')).setIcon('copy').onClick(() => run('app:show-tab-switcher')));
      m.addItem((i) => i.setTitle(t('Nuova scheda di Lampada')).setIcon('plus').onClick(() => this.plugin.openShellTab(this.getState())));
      m.addSeparator();
      m.addItem((i) => i.setTitle(t('Modalità app')).setIcon('maximize-2').setChecked(!!this.plugin.ui.appMode).onClick(() => this.plugin.toggleAppMode()));
      m.showAtMouseEvent(evt);
    });
  }
}

export { APP_VIEW_TYPE, LampadaView };
