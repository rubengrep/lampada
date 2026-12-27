// SCRABB: the maps of the publications, with the pins of the places.
import { Notice, Platform, setIcon } from 'obsidian';
import { compare, t } from './i18n.js';
import { enrichWithOpenBible } from './maps-geo.js';
import { geoPlaces, loadMaps, placeFold, positionText, readMapLabels, unreadMaps } from './maps.js';
import { scrabbList } from './scrabb-data.js';
import { GEO } from './scrabb-geo.js';
import { PlaceCardsModal, ScrabbNewModal } from './scrabb-modals.js';

/** Methods of ScrabbView (scrabb-view.js). */
const mapsMethods = {
  /** The place is on this map: it has a marked point, or one of its names is among the map's places. */
  placeOnMap(e, m) {
    if (e.posizioni.some((p) => p.img === m.key)) return true;
    const names = new Set([e.name, ...e.aliases].map(placeFold));
    return m.places.some((p) => [p.name, ...p.aliases].some((n) => names.has(placeFold(n))));
  },

  /** The Insight maps: the list, or the open map with the marked points and its places. */
  async renderMaps(el) {
    const token = (this.mapsToken = (this.mapsToken || 0) + 1);
    el.createDiv({ cls: 'scrabb-empty', text: t('Loading maps…') });
    const maps = await loadMaps(this.plugin).catch(() => []);
    if (token !== this.mapsToken || this.state.tab !== 'cartine') return;
    el.empty();
    const world = this.withMine(geoPlaces(maps));
    if (this.state.map === GEO && (world.length || this.geoMarking)) return this.renderGeo(el, world, maps);
    const m = maps.find((x) => x.key === this.state.map);
    if (m) return this.renderMap(el, m);
    if (!maps.length) {
      el.createDiv({ cls: 'scrabb-intro', text: t('No maps. Maps come from “Insight on the Scriptures” (with its “Index to Maps”), from “See the Good Land” and from the appendices of the study Bible: when they are in the Library, they show up here.') });
      return;
    }
    el.createDiv({ cls: 'scrabb-map-intro', text: t('The maps in your library with the places they show. Lampada finds the points where it can; you can mark or move them: the point stays in the place\'s card.') });
    const filter = el.createEl('input', { cls: 'scrabb-filter scrabb-map-filter', attr: { type: 'search', placeholder: t('Search a map or a place…') } });
    filter.value = this.state.mapFilter || '';
    const list = el.createDiv('scrabb-map-list');
    const draw = () => {
      list.empty();
      const q = placeFold(filter.value);
      const hit = (x) => !q || placeFold(x.title).includes(q) || x.places.some((p) => [p.name, ...p.aliases].some((n) => placeFold(n).includes(q)));
      let pub = null;
      let n = 0;
      const wq = world.filter((p) => !q || [p.name, ...p.aliases].some((x) => placeFold(x).includes(q)));
      if (world.length && wq.length) {
        const b = list.createEl('button', { cls: 'scrabb-map-item scrabb-map-geo' });
        setIcon(b.createSpan(), 'globe');
        b.createSpan({ cls: 'scrabb-map-item-title', text: t('Interactive map') });
        b.createSpan({ cls: 'scrabb-map-item-n', text: t('{n} places', { n: world.length }) });
        const p = q && (wq.find((x) => [x.name, ...x.aliases].some((y) => placeFold(y) === q)) || wq[0]);
        const e = p && this.placeCard(p);
        b.addEventListener('click', () => {
          this.geoFocus = p || null;
          this.openMap(GEO, e ? e.path : null);
        });
        n++;
      } else if (!world.length && !q) {
        // The coordinates are missing: they are computed only if the user asks (downloads the OpenBible.info data).
        const b = list.createEl('button', { cls: 'scrabb-map-item scrabb-map-geo' });
        setIcon(b.createSpan(), 'globe');
        const txt = b.createSpan('scrabb-map-row-text');
        txt.createSpan({ cls: 'scrabb-map-item-title', text: t('Interactive map: add coordinates') });
        const note = txt.createSpan({ cls: 'scrabb-map-row-pub' });
        const text = (x) => note.setText(x || t('From OpenBible.info open data (about 12 MB to download), checked against the Bible and these maps.'));
        text();
        b.addEventListener('click', () => this.enrichGeo(maps, text));
      }
      if (!q) this.mapTools(list.createDiv(), maps);
      for (const x of maps.filter(hit)) {
        if (x.pub !== pub) list.createDiv({ cls: 'scrabb-map-pub', text: (pub = x.pub) });
        const b = list.createEl('button', { cls: 'scrabb-map-item' });
        setIcon(b.createSpan(), 'map');
        b.createSpan({ cls: 'scrabb-map-item-title', text: x.title });
        b.createSpan({ cls: 'scrabb-map-item-n', text: x.places.length === 1 ? t('1 place') : t('{n} places', { n: x.places.length }) });
        b.addEventListener('click', () => this.openMap(x.key, q ? this.placePathOn(x, q) : null));
        n++;
      }
      if (!n) list.createDiv({ cls: 'scrabb-empty', text: t('No map with “{text}”.', { text: filter.value.trim() }) });
    };
    filter.addEventListener('input', () => {
      this.state.mapFilter = filter.value;
      this.saveState();
      draw();
    });
    draw();
  },

  /** Card of the place searched on this map (to highlight it when opening it), or null. */
  placePathOn(m, q) {
    const p = m.places.find((x) => [x.name, ...x.aliases].some((n) => placeFold(n) === q)) || m.places.find((x) => [x.name, ...x.aliases].some((n) => placeFold(n).includes(q)));
    const e = p && this.placeCard(p);
    return e ? e.path : null;
  },

  /** Card of a map place, by name or other name. */
  placeCard(p) {
    if (!this.placeNames || this.placeNames.index !== this.index || this.placeNames.n !== this.index.all(['luogo']).length) {
      const names = new Map();
      for (const e of this.index.all(['luogo'])) for (const n of [e.name, ...e.aliases]) if (!names.has(placeFold(n))) names.set(placeFold(n), e);
      this.placeNames = { index: this.index, n: this.index.all(['luogo']).length, names };
    }
    return [p.name, ...p.aliases].map((n) => this.placeNames.names.get(placeFold(n))).find(Boolean) || null;
  },

  /** The places marked by you (card's `coordinate` field): in place of the computed point, or in addition. */
  withMine(world) {
    const left = new Set(this.index.all(['luogo']).filter((e) => e.coordinate));
    if (!left.size) return world;
    for (const p of world) {
      const e = this.placeCard(p);
      if (e && left.has(e)) {
        Object.assign(p, e.coordinate, { approx: false, mine: true });
        left.delete(e);
      }
    }
    for (const e of left) world.push({ name: e.name, aliases: e.aliases, ...e.coordinate, approx: false, mine: true, src: '', region: false, today: null, maps: [] });
    return world;
  },

  openMap(key, path) {
    if (this.inShell) this.inShell.push(this, this.snapshot());
    Object.assign(this.state, { tab: 'cartine', map: key, sel: path || this.state.sel });
    this.marking = null;
    this.mapScroll = null;
    this.saveState();
    this.render();
    if (path) this.revealPin = path;
  },

  renderMap(el, m) {
    const bar = el.createDiv('scrabb-map-bar');
    const btn = (icon, label, fn) => {
      const b = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
      return b;
    };
    btn('arrow-left', t('All maps'), () => {
      this.state.map = null;
      this.marking = null;
      this.saveState();
      this.render();
    });
    bar.createDiv({ cls: 'scrabb-map-title', text: m.title });
    const zoom = (z) => {
      const sc = this.mapScrollEl;
      const cx = sc ? (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth : 0.5;
      const cy = sc ? (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight : 0.5;
      this.state.mapZoom = Math.max(1, Math.min(8, z));
      this.saveState();
      stage.style.width = `${this.state.mapZoom * 100}%`;
      sc.scrollLeft = cx * sc.scrollWidth - sc.clientWidth / 2;
      sc.scrollTop = cy * sc.scrollHeight - sc.clientHeight / 2;
    };
    btn('zoom-out', t('Zoom out'), () => zoom(this.state.mapZoom / 1.5));
    btn('zoom-in', t('Zoom in'), () => zoom(this.state.mapZoom * 1.5));
    btn('file-text', t('Open the article'), () => this.plugin.openLibraryDoc(m.doc));

    if (this.marking) {
      const e = this.index.get(this.marking);
      const hint = el.createDiv('scrabb-map-hint');
      hint.createSpan({ text: t('Tap the map where “{name}” is.', { name: e ? e.name : '' }) });
      if (this.markShow) window.requestAnimationFrame(() => hint.scrollIntoView({ block: 'start', behavior: 'smooth' }));
      this.markShow = false;
      const no = hint.createEl('button', { text: t('Cancel') });
      no.addEventListener('click', () => {
        this.marking = null;
        this.render();
      });
    }

    const scroll = (this.mapScrollEl = el.createDiv('scrabb-map-scroll'));
    scroll.toggleClass('is-marking', !!this.marking);
    const stage = scroll.createDiv('scrabb-map-stage');
    stage.style.width = `${this.state.mapZoom * 100}%`;
    const img = stage.createEl('img', { attr: { src: m.src, alt: m.title, draggable: 'false' } });
    const reveal = this.revealPin;
    this.revealPin = null;
    let revealEl = null;
    const manual = new Set();
    const pins = new Map(); // card → point on the map
    const pinAt = (x, y, name, e, cls) => {
      const pin = stage.createDiv({ cls: `scrabb-map-pin ${cls}`, attr: { 'aria-label': name, ...(e ? { 'data-path': e.path } : {}) } });
      if (e) pins.set(e.path, pin);
      pin.style.left = `${x}%`;
      pin.style.top = `${y}%`;
      pin.createSpan({ cls: 'scrabb-map-pin-label', text: name });
      if (e && e.path === this.state.sel) pin.addClass('is-selected');
      if (e && e.path === reveal) revealEl = pin;
      pin.addEventListener('click', (evt) => {
        evt.stopPropagation();
        if (e) this.select(e.path);
        else new ScrabbNewModal(this.plugin, { name, tipo: 'luogo' }, (f) => this.selectWhenIndexed(f.path)).open();
      });
    };
    for (const e of this.index.all(['luogo']))
      for (const p of e.posizioni) {
        if (p.img !== m.key) continue;
        manual.add(e.path);
        pinAt(p.x, p.y, e.name, e, 'is-manual');
      }
    // Points found by Lampada: only where the card does not have its own; the name shows on the map, the label only if chosen.
    for (const p of m.places) {
      if (p.x == null) continue;
      const e = this.placeCard(p);
      if (e && manual.has(e.path)) continue;
      pinAt(p.x, p.y, e ? e.name : p.name, e, 'is-auto');
    }
    stage.addEventListener('click', (evt) => {
      if (!this.marking) return;
      const r = img.getBoundingClientRect();
      const x = ((evt.clientX - r.left) / r.width) * 100;
      const y = ((evt.clientY - r.top) / r.height) * 100;
      if (x >= 0 && x <= 100 && y >= 0 && y <= 100) this.placePin(this.marking, m.key, x, y);
    });
    // After marking a point the view redraws: you stay where you were on the map.
    const keep = this.mapScroll && this.mapScroll.key === m.key ? this.mapScroll : null;
    img.addEventListener('load', () => {
      if (revealEl) revealEl.scrollIntoView({ block: 'center', inline: 'center' });
      else if (keep) scroll.scrollTo(keep.left, keep.top);
    });
    scroll.addEventListener('scroll', () => (this.mapScroll = { key: m.key, left: scroll.scrollLeft, top: scroll.scrollTop }), { passive: true });

    const sec = this.sec(el, t('Places on this map'), m.places.length);
    const chips = sec.createDiv('scrabb-chips');
    for (const p of [...m.places].sort((a, b) => compare(a.name, b.name))) {
      const e = this.placeCard(p);
      if (!e) {
        const c = chips.createSpan({ cls: 'scrabb-chip scrabb-chip-missing', text: `+ ${p.name}` });
        c.addEventListener('click', () => new ScrabbNewModal(this.plugin, { name: p.name, tipo: 'luogo' }, (f) => this.selectWhenIndexed(f.path)).open());
        continue;
      }
      // One tap shows the place on the map (on the phone the card would cover it); the second opens the card.
      const c = this.chip(chips, e, { static: true });
      const pin = pins.get(e.path);
      if (pin) c.addClass('has-pin');
      c.addEventListener('click', () => {
        if (!pin) return this.startMarking(e.path, true);
        if (pin.hasClass('is-shown')) return this.select(e.path);
        stage.querySelectorAll('.is-shown').forEach((x) => x.removeClass('is-shown'));
        chips.querySelectorAll('.is-shown').forEach((x) => x.removeClass('is-shown'));
        pin.addClass('is-shown');
        c.addClass('is-shown');
        pin.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      });
    }
  },

  /** Navigable map: the places with coordinates on a tiled background; a tap opens the card and the maps where it appears. */
  /** Computes the coordinates of the places (maps-geo.js) and opens the navigable map. text(text) shows the progress. */
  /** In the map list: read the lettering (only on the Mac) and create the cards of the missing places. */
  async mapTools(el, maps) {
    const row = (icon, title, sub, run) => {
      const b = el.createEl('button', { cls: 'scrabb-map-item scrabb-map-geo' });
      setIcon(b.createSpan(), icon);
      const txt = b.createSpan('scrabb-map-row-text');
      txt.createSpan({ cls: 'scrabb-map-item-title', text: title });
      const note = txt.createSpan({ cls: 'scrabb-map-row-pub', text: sub });
      b.addEventListener('click', () => run((x) => note.setText(x || sub)));
    };
    if (Platform.isDesktopApp && Platform.isMacOS) {
      const todo = await unreadMaps(this.plugin).catch(() => []);
      if (todo.length)
        row('scan-text', t('Read the names on the maps'), todo.length === 1 ? t('1 map to read, with the Mac\'s text recognition: it finds where the places are.') : t('{n} maps to read, with the Mac\'s text recognition: it finds where the places are.', { n: todo.length }), (text) => this.readLabels(text, geoPlaces(maps).length > 0));
    }
    // "Ermon" on the atlas, "Monte Ermon" in Insight: the card already exists.
    // ponytail: Italian words; in other languages only the identical name counts.
    const missing = geoPlaces(maps, true).filter((p) => !this.placeCard(p) && !['Monte', 'Monti', 'Montes', 'Fiume', 'Río', 'Mar', 'Lago'].some((g) => this.placeCard({ name: `${g} ${p.name}`, aliases: [] })));
    if (missing.length)
      row('file-plus', t('Create the place cards'), missing.length === 1 ? t('1 place on the maps has no card yet.') : t('{n} places on the maps have no card yet.', { n: missing.length }), () => new PlaceCardsModal(this, missing).open());
  },

  async readLabels(text, hasGeo) {
    if (this.reading) return;
    this.reading = true;
    try {
      const n = await readMapLabels(this.plugin, (i, tot) => text(t('Reading the maps… {n} of {total}', { n: i, total: tot })));
      const done = n === 1 ? t('Read 1 map.') : t('Read {n} maps.', { n });
      new Notice(hasGeo ? `${done} ${t('Recalculate the coordinates to use them on the interactive map too.')}` : done);
      this.render();
    } catch (e) {
      console.error('[lampada] scritte delle cartine', e);
      new Notice(t('Maps not read: {error}', { error: e.message || String(e) }));
      text(null);
    } finally {
      this.reading = false;
    }
  },

  async enrichGeo(maps, text) {
    if (this.enriching) return;
    this.enriching = true;
    const steps = { download: t('Downloading places from OpenBible.info…'), bible: t('Reading the Bible…'), match: t('Checking places against the maps…'), modern: t('Looking up today’s places (OpenBible.info, Wikidata)…') };
    try {
      const n = await enrichWithOpenBible(this.plugin, maps, (s) => text(steps[s]));
      new Notice(t('Coordinates for {n} places.', { n }));
      this.geoView = null;
      this.state.map = GEO;
      this.saveState();
      this.render();
    } catch (e) {
      console.error('[lampada] coordinate da OpenBible.info', e);
      new Notice(t('Coordinates not added: {error}', { error: e.message || String(e) }));
      text(null);
    } finally {
      this.enriching = false;
    }
  },

  /** Marking by hand where a place is; `show`: brings the map into view (from the list below the map). */
  startMarking(path, show = false) {
    this.marking = path;
    this.markShow = show;
    this.render();
  },

  /** Point of the place on a map, in % of the image: one per map, in the card's `posizioni` field. */
  async placePin(path, img, x, y) {
    const e = this.index.get(path);
    this.marking = null;
    if (!e) return this.render();
    await this.app.fileManager.processFrontMatter(e.file, (fm) => {
      fm.posizioni = [...scrabbList(fm.posizioni).map(String).filter((s) => !s.startsWith(`${img} `)), positionText(img, x, y)];
    });
    new Notice(t('“{name}” pinned on the map', { name: e.name }));
  },

  async removePin(e, img) {
    await this.app.fileManager.processFrontMatter(e.file, (fm) => {
      const list = scrabbList(fm.posizioni).map(String).filter((s) => !s.startsWith(`${img} `));
      if (list.length) fm.posizioni = list;
      else delete fm.posizioni;
    });
  },
};

export { mapsMethods };
