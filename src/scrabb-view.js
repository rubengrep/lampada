// SCRABB: the view, its tabs, the card on the right and the study lists. The other tabs are in scrabb-timeline.js, scrabb-maps.js, scrabb-geo.js and scrabb-graph.js.
import { debounce, ItemView, Menu, Notice, Platform, setIcon } from 'obsidian';
import { fileAt, readFile, renderMd } from './file.js';
import { compare, t, tLabel } from './i18n.js';
import { issueLabel } from './library-data.js';
import { routeFromList } from './maps-geo.js';
import { loadMaps } from './maps.js';
import { fillPar, fillVerses } from './quotes.js';
import { SCRABB_ALL_LISTS, SCRABB_BIBLE_LISTS, SCRABB_FIELD_FOR, SCRABB_INTRO, SCRABB_STUDY_LISTS, SCRABB_TEACHERS, SCRABB_TEACHINGS, SCRABB_TYPES, SCRABB_USABLE, SCRABB_VIEW_TYPE, scrabbBody, scrabbDate, scrabbFmtDate, scrabbFold, scrabbList, scrabbListOf, scrabbListTypes, scrabbUsageText, scrabbYear } from './scrabb-data.js';
import { GEO, geoMethods, renderToday, stopLabels } from './scrabb-geo.js';
import { graphMethods } from './scrabb-graph.js';
import { insightFor } from './scrabb-insight.js';
import { mapsMethods } from './scrabb-maps.js';
import { ScrabbEditModal, ScrabbNewModal, ScrabbPickModal } from './scrabb-modals.js';
import { timelineMethods } from './scrabb-timeline.js';
import { cleanSnippet } from './text.js';
import { focusOfCard, renderTimeBar } from './time-bar.js';
import { addGoToAction, addViewSwitch, autoHideBars, setBarsHidden } from './ui.js';

const SCRABB_BIBLE = ['persona', 'evento', 'periodo', 'luogo', 'libro'];
const TEACH_FEW = 6; // models shown before "Show all"

/** "746–716 a.E.V. · 29 anni di regno": the field "data" without the year already said. */
function cardDate(e) {
  const date = scrabbDate(e);
  const more = e.anno != null && e.data ? String(e.data).split(' · ').filter((x) => +(x.match(/\d+/) || [])[0] !== Math.abs(e.anno)).join(' · ') : '';
  return [date, more].filter(Boolean).join(' · ');
}

class ScrabbView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.index = plugin.scrabb;
    const saved = plugin.ui.scrabb || {};
    this.state = { tab: saved.tab || 'principi', list: saved.list || 'principio', sel: saved.sel || null, focus: saved.focus || null, study: saved.study || null, depth: saved.depth || 1, ppy: saved.ppy || 0, hidden: saved.hidden || [], map: saved.map || null, mapZoom: saved.mapZoom || 1, geoLayer: saved.geoLayer || 'rilievo' };
    this.cardToken = 0;
  }

  getViewType() {
    return SCRABB_VIEW_TYPE;
  }

  getDisplayText() {
    return 'SCRABB';
  }

  getIcon() {
    return 'waypoints';
  }

  getState() {
    return { ...this.state };
  }

  async setState(state, result) {
    // route to show on the navigable map (from the verse panel): only once, it does not stay in the state
    if (state && state.route) {
      this.pendingRoute = routeFromList(state.route);
      state = { ...state };
      delete state.route;
    }
    if (state) Object.assign(this.state, state);
    if (this.rootEl) this.render();
    return super.setState(state, result);
  }

  saveState() {
    const { tab, list, sel, focus, study, depth, ppy, hidden, map, mapZoom, geoLayer } = this.state;
    this.plugin.ui.scrabb = { tab, list, sel, focus, study, depth, ppy, hidden, map, mapZoom, geoLayer };
    this.plugin.requestSave();
  }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass('scrabb-view');
    this.rootEl = this.contentEl;
    const head = this.contentEl.createDiv('scrabb-header lmp-toolbar');
    const home = () => {
      this.state.tab = 'principi';
      this.saveState();
      this.render();
    };
    this.goHome = home;
    // In the single view: Back (shell history) before the selector, as in the other sections.
    if (this.inShell) {
      this.backBtn = head.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': t('Back') } });
      setIcon(this.backBtn, 'arrow-left');
      this.backBtn.addEventListener('click', () => this.inShell.goBack());
    }
    addViewSwitch(head, this.plugin, 'scrabb', home, this.inShell);
    if (Platform.isPhone && this.addAction && !this.inShell) addGoToAction(this, 'scrabb', home);
    this.tabsEl = head.createDiv('scrabb-tabs');
    for (const [id, label, icon] of [['principi', t('Cards'), 'gem'], ['cronologia', t('Timeline'), 'calendar-range'], ['mappa', t('Map'), 'waypoints'], ['cartine', t('Maps'), 'map']]) {
      const b = this.tabsEl.createEl('button', { cls: 'scrabb-tab', attr: { 'data-tab': id } });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.addEventListener('click', () => {
        if (this.state.tab === id) return;
        if (this.inShell) this.inShell.push(this, this.snapshot());
        this.state.tab = id;
        this.saveState();
        this.render();
      });
    }
    const tools = head.createDiv('scrabb-head-tools');
    const search = tools.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': t('Search everywhere') } });
    setIcon(search, 'search');
    search.addEventListener('click', () => this.plugin.openSearch());
    const plus = tools.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': t('New card') } });
    setIcon(plus, 'plus');
    plus.addEventListener('click', () => {
      const tipo = this.state.tab === 'principi' && SCRABB_TYPES[this.state.list] ? this.state.list : 'persona';
      new ScrabbNewModal(this.plugin, { tipo }, (f) => this.selectWhenIndexed(f.path)).open();
    });
    const body = this.contentEl.createDiv('scrabb-body');
    this.mainEl = body.createDiv('scrabb-main');
    autoHideBars(this, this.mainEl);
    this.cardEl = body.createDiv('scrabb-card');
    this.mainEl.setText(t('Loading cards…'));
    this.registerEvent(this.app.workspace.on('lampada:scrabb-changed', () => this.requestRender()));
    // Dragging the timeline with the mouse (a single listener for the whole life of the view).
    this.registerDomEvent(window, 'pointermove', (evt) => {
      const d = this.tlDrag;
      if (!d) return;
      d.el.scrollLeft = d.l - (evt.clientX - d.x);
      d.el.scrollTop = d.t - (evt.clientY - d.y);
    });
    this.registerDomEvent(window, 'pointerup', () => {
      if (this.tlDrag) this.tlDrag.el.removeClass('is-dragging');
      this.tlDrag = null;
    });
    this.requestRender = debounce(() => this.render(), 250, true);
    await this.index.ensure();
    this.render();
  }

  async onClose() {
    setBarsHidden(this, false);
    if (this.sim) cancelAnimationFrame(this.sim);
  }

  render() {
    if (!this.mainEl || !this.index.ready) return;
    this.tabsEl.querySelectorAll('.scrabb-tab').forEach((b) => b.toggleClass('is-active', b.dataset.tab === this.state.tab));
    if (this.sim) cancelAnimationFrame(this.sim);
    this.sim = null;
    this.mainEl.empty();
    this.mainEl.dataset.tab = this.state.tab;
    if (this.state.tab === 'cronologia') this.renderTimeline(this.mainEl);
    else if (this.state.tab === 'mappa') this.renderGraph(this.mainEl);
    else if (this.state.tab === 'cartine') this.renderMaps(this.mainEl);
    else this.renderStudy(this.mainEl);
    this.renderCard();
  }

  /** Selects a card: the box on the right opens (and, if needed, it is shown in the active tab). */
  /** For the shell history: how the view is now, and how to put it back that way. */
  snapshot() {
    return { ...this.state, hidden: [...(this.state.hidden || [])] };
  }

  async restore(snap) {
    Object.assign(this.state, snap);
    this.saveState();
    this.render();
  }

  select(path, reveal) {
    if (this.inShell && path !== this.state.sel) this.inShell.push(this, this.snapshot());
    this.state.sel = path;
    const e = this.index.get(path);
    if (reveal && e) {
      if (this.state.tab === 'mappa') this.state.focus = path;
      if (this.state.tab === 'principi' && SCRABB_ALL_LISTS.includes(scrabbListOf(e.tipo))) {
        this.state.list = scrabbListOf(e.tipo);
        this.state.study = path;
      }
      if (this.state.tab === 'cronologia' && e.anno == null) new Notice(t('This card has no date yet: tap it and choose “Edit”.'));
      this.saveState();
      this.render();
      if (this.state.tab === 'cronologia') this.scrollTimelineTo(e);
      return;
    }
    this.saveState();
    this.mainEl.querySelectorAll('[data-path]').forEach((el) => el.toggleClass('is-selected', el.dataset.path === path));
    this.renderCard();
  }

  selectWhenIndexed(path) {
    let tries = 0;
    const tick = () => {
      if (this.index.get(path)) this.select(path, true);
      else if (tries++ < 20) window.setTimeout(tick, 300);
    };
    tick();
  }

  openTab(tab, path) {
    this.state.tab = tab;
    if (tab === 'mappa') this.state.focus = path;
    this.state.sel = path;
    this.saveState();
    this.render();
    const e = this.index.get(path);
    if (tab === 'cronologia' && e) this.scrollTimelineTo(e);
  }

  async openFile(e, evt) {
    const ws = this.app.workspace;
    const existing = ws.getLeavesOfType('markdown').find((l) => l.view.file && l.view.file.path === e.path);
    if (existing && !(evt && (evt.metaKey || evt.ctrlKey))) return ws.setActiveLeaf(existing, { focus: true });
    await this.plugin.mainAreaLeaf().openFile(e.file, { active: true });
  }

  chip(parent, e, opts = {}) {
    const c = parent.createSpan({ cls: `scrabb-chip scrabb-t-${e.tipo}`, attr: { 'data-path': e.path, 'aria-label': [tLabel(SCRABB_TYPES[e.tipo].label), scrabbDate(e)].filter(Boolean).join(' · ') } });
    c.createSpan('scrabb-dot');
    c.createSpan({ text: e.name });
    if (!opts.static) c.addEventListener('click', (evt) => (evt.metaKey || evt.ctrlKey ? this.openFile(e, evt) : this.select(e.path, opts.reveal)));
    return c;
  }

  /* ---------- card box ---------- */

  async renderCard() {
    const el = this.cardEl;
    const token = ++this.cardToken;
    el.empty();
    let e = this.state.sel && this.index.get(this.state.sel);
    // In "Cards" the card open in the center is not repeated in the box on the right.
    if (e && this.state.tab === 'principi' && this.state.sel === this.state.study) e = null;
    this.contentEl.toggleClass('has-card', !!e);
    if (!e) return;
    const head = el.createDiv(`scrabb-card-head scrabb-t-${e.tipo}`);
    const close = head.createEl('button', { cls: 'clickable-icon scrabb-card-close', attr: { 'aria-label': t('Close') } });
    setIcon(close, 'x');
    close.addEventListener('click', () => this.select(null));
    const type = head.createDiv('scrabb-card-type');
    setIcon(type.createSpan(), SCRABB_TYPES[e.tipo].icon);
    type.createSpan({ text: [tLabel(SCRABB_TYPES[e.tipo].label), e.corsia ? tLabel(e.corsia) : e.categoria].filter(Boolean).join(' · ') });
    head.createDiv({ cls: 'scrabb-card-title', text: e.name });
    const date = cardDate(e);
    if (date) head.createDiv({ cls: 'scrabb-card-date', text: date });

    const acts = el.createDiv('scrabb-card-actions');
    const act = (icon, label, fn) => {
      const b = acts.createEl('button', { cls: 'scrabb-btn', attr: { 'aria-label': label } });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.addEventListener('click', fn);
    };
    act('file-text', t('Open note'), (evt) => this.openFile(e, evt));
    if (this.state.tab !== 'mappa') act('waypoints', t('Map'), () => this.openTab('mappa', e.path));
    if (e.anno != null && this.state.tab !== 'cronologia') act('calendar-range', t('Timeline'), () => this.openTab('cronologia', e.path));
    act('pencil', t('Edit'), () => new ScrabbEditModal(this.plugin, e).open());
    if (e.perspicacia) {
      act('library-big', t('Insight'), () => this.plugin.openPerspicacia(e));
    }
    const map = e.tipo === 'luogo' && this.state.tab === 'cartine' && this.state.map !== GEO && this.state.map;
    if (map) {
      const pinned = e.posizioni.some((p) => p.img === map);
      act('map-pin', pinned ? t('Move the pin') : t('Pin on the map'), () => this.startMarking(e.path));
      if (pinned) act('map-pin-off', t('Remove the pin'), () => this.removePin(e, map));
    }
    act('link', t('Link'), () =>
      new ScrabbPickModal(this.plugin, { placeholder: t('Link “{name}” to…', { name: e.name }), allowCreate: true }, async (x) => {
        if (x.create) {
          new ScrabbNewModal(this.plugin, { name: x.name, tipo: 'persona', links: [e.name] }).open();
          return;
        }
        await this.index.addToField(e, SCRABB_FIELD_FOR[x.tipo], `[[${x.name}]]`);
        new Notice(t('Linked to {name}', { name: x.name }));
      }).open()
    );

    const scroll = el.createDiv('scrabb-card-scroll');
    await this.renderEntityBody(scroll, e, token, { compact: true });
  }

  /** Content of a card: text, verses, models and illustrations, links, where it appears. */
  async renderEntityBody(el, e, token, opts = {}) {
    const isCurrent = () => token === this.cardToken || opts.token === 'study';
    const text = await this.app.vault.cachedRead(e.file);
    if (!isCurrent()) return;
    const body = scrabbBody(text);
    if (body) {
      const md = el.createDiv('scrabb-md markdown-rendered');
      await renderMd(this.app, body, md, e.path, this);
    }
    const insight = await this.renderInsight(el, e, isCurrent);
    if (!isCurrent()) return;
    if (!body && !insight && !opts.hideEmpty) el.createDiv({ cls: 'scrabb-empty', text: t('This card is still empty. Open the note to add your notes.') });
    this.renderCardTime(el, e);

    if (e.tipo === 'luogo') {
      const maps = (await loadMaps(this.plugin).catch(() => [])).filter((m) => this.placeOnMap(e, m));
      if (!isCurrent()) return;
      const found = maps.flatMap((m) => m.places).find((p) => p.lat != null && this.placeCard(p) === e);
      const geo = e.coordinate ? { ...e.coordinate, mine: true } : found;
      const today = maps.flatMap((m) => m.places).find((p) => p.today && this.placeCard(p) === e) || (found && found.src ? found : null);
      if (today) renderToday(this.sec(el, t('Today')), today);
      {
        const sec = this.sec(el, t('Maps'), maps.length);
        if (geo) {
          const row = sec.createDiv('scrabb-map-row');
          setIcon(row.createSpan(), 'globe');
          const txt = row.createSpan('scrabb-map-row-text');
          txt.createSpan({ text: t('Interactive map') });
          const where = `${geo.lat.toFixed(3)}, ${geo.lon.toFixed(3)}`;
          txt.createSpan({ cls: 'scrabb-map-row-pub', text: geo.mine ? `${where} · ${t('marked by you')}` : geo.approx ? t('Approximate position, derived from the maps') : where });
          row.addEventListener('click', () => this.openMap(GEO, e.path));
        }
        if (!geo || geo.approx) {
          const row = sec.createDiv('scrabb-map-row');
          setIcon(row.createSpan(), 'map-pin');
          row.createSpan({ cls: 'scrabb-map-row-text', text: t('Mark it on the interactive map') });
          row.addEventListener('click', () => this.startGeoMark(e.path, e.name));
        }
        for (const m of maps) {
          const row = sec.createDiv('scrabb-map-row');
          const auto = m.places.find((p) => p.x != null && this.placeCard(p) === e);
          setIcon(row.createSpan(), auto || e.posizioni.some((p) => p.img === m.key) ? 'map-pin' : 'map');
          const txt = row.createSpan('scrabb-map-row-text');
          txt.createSpan({ text: m.title });
          txt.createSpan({ cls: 'scrabb-map-row-pub', text: m.pub });
          row.addEventListener('click', () => this.openMap(m.key, e.path));
        }
      }
    }

    const saved = scrabbList((this.app.metadataCache.getFileCache(e.file) || {}).frontmatter?.percorso).map(String);
    if (saved.length > 1) {
      const { names, sea } = routeFromList(saved);
      const sec = this.sec(el, t('Route'), names.length);
      sec.createDiv({ cls: 'scrabb-route-line', text: stopLabels(names).map((n, i) => (i ? `${sea[i - 1] ? ' ⇢ ' : ' → '}${n}` : n)).join('') });
      const row = sec.createDiv('scrabb-map-row');
      setIcon(row.createSpan(), 'globe');
      row.createSpan({ cls: 'scrabb-map-row-text', text: t('Open on the interactive map') });
      row.addEventListener('click', () => {
        this.pendingRoute = { names, sea };
        this.openMap(GEO, e.path);
      });
    }

    if (e.refs.length) {
      const sec = this.sec(el, t('Verses'), e.refs.length);
      for (const r of e.refs) await this.renderVerse(sec, r);
    } else if (e.versetti.length) {
      const sec = this.sec(el, t('Verses'), e.versetti.length);
      for (const v of e.versetti) sec.createDiv({ cls: 'scrabb-verse-label', text: v });
    }
    if (!isCurrent()) return;
    if (e.fonti.length) {
      const sec = this.sec(el, t('Sources'), e.fonti.length);
      await this.plugin.library.ensureLoaded().catch(() => null);
      for (const f of e.fonti) {
        const d = this.plugin.library.byFile && this.plugin.library.byFile.get(f.file);
        const box = sec.createDiv('scrabb-verse scrabb-fonte');
        box.createDiv({ cls: 'scrabb-verse-label', text: f.label || (d ? d.title : f.file) });
        if (d) box.createDiv({ cls: 'scrabb-fonte-pub', text: `${d.pub.title}${d.issue && d.issue !== 'altro' ? ` · ${issueLabel(d.issue)}` : ''}` });
        if (d && f.par) {
          const txt = box.createDiv('scrabb-verse-text');
          if (!(await fillPar(this.plugin, txt, d, f.par, { max: 320 }))) txt.remove();
          if (!isCurrent()) return;
        }
        if (d) box.addEventListener('click', () => this.plugin.openLibraryDoc(d, f.par));
      }
    }

    const related = this.index.related(e.path);
    const isTeacher = SCRABB_TEACHERS.includes(e.tipo);
    const usage = this.index.usageMap();
    if (!isTeacher) {
      for (const tp of SCRABB_TEACHERS) {
        const list = related.filter((r) => r.tipo === tp);
        if (!list.length) continue;
        const sec = this.sec(el, tLabel(SCRABB_TYPES[tp].plural), list.length);
        const few = list.length > TEACH_FEW + 2 ? list.slice(0, TEACH_FEW) : list;
        for (const x of few) await this.renderTeachCard(sec, x, usage, e);
        if (few.length < list.length) {
          const more = sec.createEl('button', { cls: 'lmp-small-btn', text: t('Show all ({n})', { n: list.length }) });
          more.addEventListener('click', async () => {
            more.remove();
            for (const x of list.slice(TEACH_FEW)) await this.renderTeachCard(sec, x, usage, e);
          });
        }
      }
    } else {
      const teachings = related.filter((r) => SCRABB_TEACHINGS.includes(r.tipo));
      if (teachings.length) {
        const sec = this.sec(el, e.tipo === 'illustrazione' ? t('Helps explain') : t('Teaches'), teachings.length);
        const chips = sec.createDiv('scrabb-chips');
        for (const p of teachings) this.chip(chips, p, { reveal: true });
      }
    }
    const groups = new Map();
    for (const r of related) {
      if (!isTeacher && SCRABB_TEACHERS.includes(r.tipo)) continue;
      if (isTeacher && SCRABB_TEACHINGS.includes(r.tipo)) continue;
      const key = r.tipo === 'periodo' ? 'evento' : r.tipo;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    for (const tipo of Object.keys(SCRABB_TYPES)) {
      const list = groups.get(tipo);
      if (!list) continue;
      const sec = this.sec(el, tLabel(SCRABB_TYPES[tipo].plural), list.length);
      const chips = sec.createDiv('scrabb-chips');
      for (const r of list.sort((a, b) => (a.anno ?? 1e9) - (b.anno ?? 1e9) || compare(a.name, b.name))) this.chip(chips, r);
    }
    if (e.missing.length) {
      const sec = this.sec(el, t('Cards to create'), e.missing.length);
      const chips = sec.createDiv('scrabb-chips');
      for (const m of e.missing) {
        const c = chips.createSpan({ cls: 'scrabb-chip scrabb-chip-missing', text: `+ ${m.name}` });
        const tipo = Object.keys(SCRABB_FIELD_FOR).find((k) => SCRABB_FIELD_FOR[k] === m.field) || 'tema';
        c.addEventListener('click', () => new ScrabbNewModal(this.plugin, { name: m.name, tipo, links: [e.name] }).open());
      }
    }

    // Illustrations: where they were used (talks, parts), most recent first. Other cards: notes that cite them.
    const usable = SCRABB_USABLE.includes(e.tipo);
    const occ = usable ? usage.get(e.path) || [] : this.index.occurrences(e.path);
    if (occ.length || usable) {
      const sec = this.sec(el, usable ? t('Heard / used in') : t('In my notes'), occ.length);
      if (!occ.length) sec.createDiv({ cls: 'scrabb-empty', text: t('Never used. Insert it in a talk with “SCRABB: insert an illustration…”.') });
      for (const o of occ.slice(0, 30)) {
        const lines = (await this.app.vault.cachedRead(o.file)).split('\n');
        if (!isCurrent()) return;
        const box = sec.createDiv('scrabb-occ');
        const h = box.createDiv('scrabb-occ-head');
        setIcon(h.createSpan(), o.source ? 'quote' : 'file-text');
        if (o.date) h.createSpan({ cls: 'scrabb-occ-date', text: scrabbFmtDate(o.date) });
        h.createSpan({ cls: 'scrabb-occ-name', text: o.file.basename });
        if (o.source) h.createSpan({ cls: 'scrabb-occ-folder', text: t('source') });
        else if (o.file.parent && o.file.parent.path !== '/') h.createSpan({ cls: 'scrabb-occ-folder', text: o.file.parent.name });
        h.addEventListener('click', (evt) => this.plugin.openNoteAt(o.file, o.lines[0] || 0, evt));
        for (const ln of o.lines.slice(0, 3)) {
          const s = box.createDiv({ cls: 'scrabb-occ-snippet', text: cleanSnippet(lines[ln] || '').slice(0, 220) || '…' });
          s.addEventListener('click', (evt) => this.plugin.openNoteAt(o.file, ln, evt));
        }
      }
    }
  }

  /** From Insight, for the card of a person, place or event: how the article begins and its topics. true = shown. */
  async renderInsight(el, e, isCurrent) {
    if (!e.perspicacia || !SCRABB_BIBLE.includes(e.tipo)) return false;
    const box = el.createDiv(); // keeps the place while the article is read
    const d = await this.plugin.insightDoc(e);
    const f = d && fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    const found = f && insightFor(await readFile(this.app, f).catch(() => ''), e);
    if (!found || !isCurrent()) return false;
    const sec = this.sec(box, t('Insight'));
    if (found.meaning) sec.createDiv({ cls: 'scrabb-insight-meaning', text: found.meaning });
    const open = (el, par) => {
      el.setAttrs({ role: 'button', tabindex: '0' });
      el.addEventListener('click', () => this.plugin.openLibraryDoc(d, par));
      el.addEventListener('keydown', (evt) => evt.key === 'Enter' && this.plugin.openLibraryDoc(d, par));
    };
    const intro = sec.createDiv('scrabb-insight-text');
    await fillPar(this.plugin, intro, d, found.par, { max: 480 });
    open(intro, found.par);
    if (found.topics.length) {
      const list = sec.createDiv('scrabb-insight-topics');
      for (const x of found.topics) open(list.createDiv({ cls: 'scrabb-insight-topic', text: x.title }), x.par);
    }
    return true;
  }

  /** Timeline around the card, or around the dated card linked to it (a model, a place). Not beside the whole timeline. */
  renderCardTime(el, e) {
    if (this.state.tab === 'cronologia' || !(SCRABB_BIBLE.includes(e.tipo) || ['modello', 'esperienza'].includes(e.tipo))) return;
    const linked = this.index.related(e.path).filter((x) => this.index.isStrong(e.path, x.path));
    const focus = focusOfCard(e, linked);
    if (!focus) return;
    renderTimeBar(this.sec(el, t('Timeline##bar')).createDiv('lmp-tbar'), this.index.all(), {
      focus,
      inText: new Set([e, ...linked].map((x) => x.path)),
      openCard: (path) => path !== e.path && this.select(path, true),
      openTimeline: (path) => this.openTab('cronologia', path),
    });
  }

  sec(parent, title, count) {
    const s = parent.createDiv('scrabb-sec');
    const h = s.createDiv('scrabb-sec-title');
    h.createSpan({ text: title });
    if (count) h.createSpan({ cls: 'scrabb-count', text: String(count) });
    return s.createDiv('scrabb-sec-body');
  }

  async renderVerse(parent, r) {
    const box = parent.createDiv('scrabb-verse');
    const label = box.createEl('a', { cls: 'scrabb-verse-label', text: r.label });
    label.addEventListener('click', () => this.plugin.openReader(r.ref));
    const textEl = box.createDiv('scrabb-verse-text');
    try {
      const data = await this.plugin.bible.getChapter(r.ref.book, r.ref.chapter);
      fillVerses(this.plugin, textEl, data, r.ref, r.verses, { max: 320 });
    } catch (err) {
      textEl.remove();
    }
  }

  /** "To imitate" or "To avoid", if the model says it. */
  outcome(parent, x) {
    const good = x.esito === 'da imitare';
    if (good || x.esito === 'da evitare') parent.createSpan({ cls: `scrabb-outcome${good ? ' is-good' : ''}`, text: good ? t('To imitate') : t('To avoid') });
  }

  /** Box of a model or an illustration under a principle. */
  async renderTeachCard(parent, x, usage, from) {
    const card = parent.createDiv({ cls: `scrabb-example scrabb-t-${x.tipo}`, attr: { 'data-path': x.path } });
    if (x.path === this.state.sel) card.addClass('is-selected');
    const h = card.createDiv('scrabb-example-head');
    setIcon(h.createSpan('scrabb-example-icon'), SCRABB_TYPES[x.tipo].icon);
    h.createSpan({ cls: 'scrabb-example-title', text: x.name });
    this.outcome(h, x);
    if (SCRABB_USABLE.includes(x.tipo)) {
      const used = (usage || this.index.usageMap()).get(x.path) || [];
      h.createSpan({ cls: 'scrabb-usage', text: scrabbUsageText(used) });
    }
    const people = this.index.related(x.path, ['persona', 'luogo', 'evento', 'periodo']).filter((p) => p !== from);
    if (people.length || x.refs.length) {
      const meta = card.createDiv('scrabb-example-meta');
      for (const p of people.slice(0, 5)) this.chip(meta, p);
      for (const r of x.refs.slice(0, 3)) {
        const a = meta.createEl('a', { cls: 'scrabb-ref', text: r.label });
        a.addEventListener('click', (evt) => {
          evt.stopPropagation();
          this.plugin.openReader(r.ref);
        });
      }
    }
    const body = scrabbBody(await this.app.vault.cachedRead(x.file));
    const first = body.split('\n').find((l) => l.trim() && !/^#{1,6} /.test(l));
    if (first) card.createDiv({ cls: 'scrabb-example-text', text: cleanSnippet(first.replace(/^>\s?/, '')).slice(0, 260) });
    card.addEventListener('click', (evt) => {
      if (evt.target.closest('.scrabb-chip')) return;
      if (evt.metaKey || evt.ctrlKey) this.openFile(x, evt);
      else this.select(x.path);
    });
  }

  /* ---------- Principles, models and illustrations ---------- */

  /** Group of a principle in the list: the subject (theme) it belongs to, otherwise the category. */
  principleGroup(e) {
    const g = this.index.related(e.path, ['tema', 'qualità']).find((x) => this.index.isStrong(e.path, x.path));
    return (g && g.name) || e.categoria || t('No topic');
  }

  renderStudy(el) {
    const wrap = el.createDiv('scrabb-study');
    const side = wrap.createDiv('scrabb-study-side');
    for (const [rowLabel, lists] of [[t('Study'), SCRABB_STUDY_LISTS], [t('Bible'), SCRABB_BIBLE_LISTS]]) {
    side.createDiv({ cls: 'scrabb-seg-label', text: rowLabel });
    const seg = side.createDiv('scrabb-seg');
    for (const tp of lists) {
      const n = this.index.all(scrabbListTypes(tp)).length;
      const b = seg.createEl('button', { text: tLabel(SCRABB_TYPES[tp].plural) });
      if (n) b.createSpan({ cls: 'scrabb-count', text: String(n) });
      b.toggleClass('is-active', this.state.list === tp);
      b.addEventListener('click', () => {
        this.state.list = tp;
        this.state.study = null;
        this.saveState();
        this.render();
      });
    }
    }
    const filter = side.createEl('input', { cls: 'scrabb-filter', attr: { type: 'search', placeholder: t('Filter…') } });
    const listEl = side.createDiv('scrabb-list');
    const list = SCRABB_TYPES[this.state.list] ? scrabbListOf(this.state.list) : 'principio';
    const items = this.index.all(scrabbListTypes(list));
    const byYear = list === 'persona' || list === 'evento';
    const usage = this.index.usageMap();
    const teachCount = (e) => this.index.related(e.path, SCRABB_TEACHERS).length;
    const drawList = () => {
      listEl.empty();
      const q = scrabbFold(filter.value);
      const groups = new Map();
      for (const e of items) {
        if (q && !scrabbFold(e.name).includes(q)) continue;
        let g = e.categoria || '';
        if (byYear) g = e.corsia ? tLabel(e.corsia) : e.anno == null ? t('No date') : '';
        if (list === 'principio') g = this.principleGroup(e);
        if (SCRABB_TEACHERS.includes(list)) g = (this.index.related(e.path, SCRABB_TEACHINGS)[0] || {}).name || t('To link to a principle');
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(e);
      }
      for (const g of [...groups.keys()].sort((a, b) => compare(a, b))) {
        const many = items.length > 80 && !q;
        const open = !many || (this.state.openGroups || []).includes(g) || groups.get(g).some((e) => e.path === this.state.study);
        if (g && groups.size > 1) {
          const gh = listEl.createDiv({ cls: 'scrabb-list-group' + (many ? ' is-toggle' : '') });
          if (many) setIcon(gh.createSpan('scrabb-group-caret'), open ? 'chevron-down' : 'chevron-right');
          gh.createSpan({ text: g });
          if (many) {
            gh.createSpan({ cls: 'scrabb-count', text: String(groups.get(g).length) });
            gh.addEventListener('click', () => {
              const set = new Set(this.state.openGroups || []);
              if (set.has(g)) set.delete(g);
              else set.add(g);
              this.state.openGroups = [...set];
              drawList();
            });
          }
        }
        if (!open) continue;
        const sorter = byYear
          ? (a, b) => (a.anno ?? 1e9) - (b.anno ?? 1e9) || compare(a.name, b.name)
          : (a, b) => (a.ordine ?? 1e9) - (b.ordine ?? 1e9) || compare(a.name, b.name);
        for (const e of groups.get(g).sort(sorter)) {
          const row = listEl.createDiv({ cls: `scrabb-list-item scrabb-t-${e.tipo}`, attr: { 'data-study': e.path } });
          row.toggleClass('is-active', e.path === this.state.study);
          row.createSpan('scrabb-dot');
          row.createSpan({ cls: 'scrabb-list-name', text: e.name });
          if (byYear && e.anno != null) row.createSpan({ cls: 'scrabb-usage', text: scrabbYear(e.anno) });
          else if (SCRABB_USABLE.includes(list)) {
            const used = usage.get(e.path) || [];
            row.createSpan({ cls: 'scrabb-usage', text: used.length ? scrabbFmtDate(used[0].date) || `${used.length}×` : t('new') });
          } else if (list === 'situazione') {
            const n = this.index.related(e.path, ['principio']).length;
            if (n) row.createSpan({ cls: 'scrabb-count', text: String(n) });
          } else if (list !== 'modello') {
            const n = teachCount(e);
            if (n) row.createSpan({ cls: 'scrabb-count', text: String(n) });
          }
          row.addEventListener('click', () => {
            this.state.study = e.path;
            this.saveState();
            this.render();
          });
        }
      }
      if (!listEl.childElementCount) listEl.createDiv({ cls: 'scrabb-empty', text: t('No cards.') });
    };
    filter.addEventListener('input', drawList);
    drawList();
    const add = side.createEl('button', { cls: 'scrabb-btn scrabb-add', text: `+ ${tLabel(SCRABB_TYPES[list].label)}` });
    add.addEventListener('click', () => new ScrabbNewModal(this.plugin, { tipo: list }, (f) => this.selectWhenIndexed(f.path)).open());

    const detail = wrap.createDiv('scrabb-study-detail');
    const e = this.state.study && this.index.get(this.state.study);
    if (!e) {
      const intro = detail.createDiv('scrabb-intro');
      intro.createEl('h2', { text: tLabel(SCRABB_TYPES[list].plural) });
      intro.createEl('p', { text: tLabel(SCRABB_INTRO[list] || SCRABB_INTRO.principio) });
      return;
    }
    // On a narrow screen the open card takes the place of the list; this button goes back to it.
    wrap.addClass('has-study');
    const back = detail.createEl('button', { cls: 'scrabb-btn scrabb-study-back' });
    setIcon(back.createSpan(), 'chevron-left');
    back.createSpan({ text: tLabel(SCRABB_TYPES[list].plural) });
    back.addEventListener('click', () => {
      this.state.study = null;
      this.saveState();
      this.render();
    });
    this.renderStudyDetail(detail, e);
  }

  async renderStudyDetail(el, e) {
    const head = el.createDiv(`scrabb-study-head scrabb-t-${e.tipo}`);
    const type = head.createDiv('scrabb-card-type');
    setIcon(type.createSpan(), SCRABB_TYPES[e.tipo].icon);
    type.createSpan({ text: [tLabel(SCRABB_TYPES[e.tipo].label), e.corsia ? tLabel(e.corsia) : e.categoria].filter(Boolean).join(' · ') });
    this.outcome(type, e);
    const title = head.createEl('h2', { text: e.name });
    title.addEventListener('click', (evt) => this.openFile(e, evt));
    const date = cardDate(e);
    if (date) head.createDiv({ cls: 'scrabb-card-date', text: date });
    if (e.domanda) head.createDiv({ cls: 'scrabb-domanda', text: e.domanda });
    const acts = head.createDiv('scrabb-card-actions');
    const btn = (icon, label, fn, cta) => {
      const b = acts.createEl('button', { cls: `scrabb-btn${cta ? ' mod-cta' : ''}` });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.addEventListener('click', fn);
    };
    const isTeacher = SCRABB_TEACHERS.includes(e.tipo) || e.tipo === 'situazione';
    const adds = [['modello', t('Add example')], ['illustrazione', t('Add illustration')], ['esperienza', t('Add experience')]];
    const add = (tipo) => new ScrabbNewModal(this.plugin, { tipo, links: [e.name] }, (f) => this.select(f.path)).open();
    if (SCRABB_BIBLE.includes(e.tipo)) {
      // People, places, events: they are mostly read; one button for the three things to add.
      btn('plus', t('Add…'), (evt) => {
        const menu = new Menu();
        for (const [tipo, label] of adds) menu.addItem((i) => i.setTitle(label).setIcon(SCRABB_TYPES[tipo].icon).onClick(() => add(tipo)));
        menu.showAtMouseEvent(evt);
      }, true);
    } else if (!isTeacher) for (const [tipo, label] of adds) btn(SCRABB_TYPES[tipo].icon, label, () => add(tipo), tipo !== 'esperienza');
    btn('file-text', t('Open note'), (evt) => this.openFile(e, evt));
    btn('waypoints', t('Map'), () => this.openTab('mappa', e.path));
    if (e.anno != null) btn('calendar-range', t('Timeline'), () => this.openTab('cronologia', e.path));
    btn('pencil', t('Edit'), () => new ScrabbEditModal(this.plugin, e).open());
    if (e.perspicacia) btn('library-big', t('Insight'), () => this.plugin.openPerspicacia(e));
    const body = el.createDiv('scrabb-study-body');
    await this.renderEntityBody(body, e, null, { token: 'study' });
    if (!isTeacher && !SCRABB_BIBLE.includes(e.tipo) && !this.index.related(e.path, SCRABB_TEACHERS).length) {
      body.createDiv({ cls: 'scrabb-empty', text: t('No examples or illustrations yet. Add a Bible account to imitate, or a comparison that helps explain the idea.') });
    }
  }
}

Object.assign(ScrabbView.prototype, timelineMethods, mapsMethods, geoMethods, graphMethods);

export { ScrabbView };
