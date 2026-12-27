// SCRABB: the interactive map (Leaflet) with places, measured routes and saved ones; "the place today".
import { Menu, Notice, Platform, setIcon } from 'obsidian';
import { compare, t, tLabel } from './i18n.js';
import { climb, distanceKm, fetchElevations, parsePoint, pointName, routeFromList, routePoints, routeStats, routeToList } from './maps-geo.js';
import { placeFold } from './maps.js';
import { scrabbDate } from './scrabb-data.js';
import { ScrabbNewModal, ScrabbPickModal } from './scrabb-modals.js';

// Navigable map: key in place of the image; backgrounds: name → [tiles, server maximum zoom, attribution].
const GEO = '#geo';

/** Names of the stops to show: arbitrary points (saved with coordinates) become "Point 1", "Point 2"… */
const stopLabels = (names) => {
  let n = 0;
  return names.map((x) => (parsePoint(x) ? t('Point {n}', { n: ++n }) : x));
};

const GEO_LAYERS = {
  rilievo: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}', 13, 'Tiles © Esri'],
  antico: ['https://dh.gu.se/tiles/imperium/{z}/{x}/{y}.png', 11, '<a href="https://imperium.ahlfeldt.se">DARE</a> (CC BY 4.0)'],
  osm: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', 19, '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'],
};

/**
 * The place today (p.today): city or ruins, area, country, continent, altitude, Wikipedia; below, where each
 * piece of data comes from (the position too, p.src). Used by the card, the navigable map and the Bible.
 */
function renderToday(el, p) {
  if (!p || (!p.today && !p.src)) return null;
  const x = p.today || {};
  const wrap = el.createDiv('lmp-placenow-wrap');
  const box = wrap.createDiv('lmp-placenow');
  const row = (label, value) => {
    if (!value) return;
    box.createSpan({ cls: 'lmp-placenow-k', text: label });
    box.createSpan({ cls: 'lmp-placenow-v', text: value });
  };
  const oggi = { citta: t('Modern town'), rovine: t('Ruins'), presso: t('Near') }[x.tipo] || t('Today');
  row(oggi, x.oggi);
  row(t('Area'), x.zona);
  row(t('Country'), x.paese);
  row(t('Continent'), x.continente && tLabel(x.continente));
  row(t('Elevation'), x.quota != null ? `${x.quota.toLocaleString()} m` : '');
  if (x.wiki) {
    box.createSpan({ cls: 'lmp-placenow-k', text: 'Wikipedia' });
    box.createSpan('lmp-placenow-v').createEl('a', { text: decodeURIComponent(x.wiki.split('/').pop()).replace(/_/g, ' '), href: x.wiki, cls: 'external-link' });
  }
  if (!box.childElementCount) box.remove();
  // Sources: one line each, only for the data that exists.
  const src = wrap.createDiv('lmp-placenow-src');
  src.createDiv({ cls: 'lmp-placenow-src-title', text: t('Sources') });
  const line = (what, name, url, note) => {
    const d = src.createDiv();
    d.appendText(`${what}: `);
    d.createEl('a', { text: name, href: url, cls: 'external-link' });
    if (note) d.appendText(` ${note}`);
  };
  const OB = ['OpenBible.info', 'https://www.openbible.info/geo/'];
  if (p.src === 'o') line(t('Position'), ...OB, t('(confirmed by the maps)'));
  else if (p.src === 'v') line(t('Position'), ...OB, t('(from the verses where the name appears)'));
  else if (p.src === 'c') src.createDiv({ text: t('Position: derived from the maps in the publications (approximate)') });
  if (x.oggi) line(t('Place today'), ...OB);
  if (x.paese) line(t('Country and continent'), 'Natural Earth', 'https://www.naturalearthdata.com', t('(current de facto borders)'));
  const wd = [x.zona && t('area'), x.quota != null && t('elevation'), x.wiki && 'Wikipedia'].filter(Boolean);
  if (wd.length) line(wd.join(', ').replace(/^./, (c) => c.toUpperCase()), 'Wikidata', 'https://www.wikidata.org');
  return wrap;
}

/** What the dots of the map mean. */
function drawLegend(d) {
  const item = (cls, text) => {
    const r = d.createDiv('scrabb-geo-legend-row');
    r.createSpan(`scrabb-geo-legend-dot ${cls}`);
    r.createSpan({ text });
  };
  item('', t('Place without a card'));
  item('has-card', t('Place with your card'));
  item('is-mine', t('Point marked by you'));
  item('is-approx', t('Approximate position, derived from the maps'));
  item('is-major', t('Bigger: on 6 or more maps'));
}

/** Finds the place of a saved route by name, or by the names on its card. */
function placeFinder(world, cards) {
  const byName = new Map();
  for (const p of world) for (const n of [p.name, ...p.aliases]) if (!byName.has(placeFold(n))) byName.set(placeFold(n), p);
  const card = (n) => cards.find((e) => placeFold(e.name) === placeFold(n));
  return (n) => parsePoint(n) || byName.get(placeFold(n)) || (card(n) && [card(n).name, ...card(n).aliases].map((x) => byName.get(placeFold(x))).find(Boolean));
}

/** Route saved in a card → its places; `missing`: the names without coordinates, skipped. */
function routeStops({ names, sea }, find) {
  const stops = [];
  const legSea = [];
  const missing = [];
  names.forEach((n, i) => {
    const p = find(n);
    if (!p) return missing.push(n);
    if (stops.length) legSea.push(!!sea[i - 1]);
    stops.push(p);
  });
  return { stops, sea: legSea, missing };
}

const days = (d) => (d < 0.75 ? t('less than a day') : d < 1.5 ? t('1 day') : t('{n} days', { n: Math.round(d) }));

/** Length of the route and days of travel with the means of the time (`r` from routeStats). */
function drawEstimates(sum, r) {
  sum.createDiv({ text: t('{km} km as the crow flies', { km: Math.round(r.air) }) });
  if (r.land) {
    sum.createDiv({ text: t('On foot: {days} (about {km} km of travel, 30 a day)', { days: days(r.walk), km: Math.round(r.land) }) });
    sum.createDiv({ text: t('With a caravan or a family: {days} (20 km a day)', { days: days(r.caravan) }) });
    sum.createDiv({ text: t('With donkeys or other pack animals: {days} (25 km a day)', { days: days(r.donkey) }) });
    sum.createDiv({ text: t('With camels: {days} (40 km a day)', { days: days(r.camel) }) });
  }
  if (r.sea) {
    const a = Math.max(1, Math.round(r.shipFast));
    const b = Math.max(1, Math.round(r.shipSlow));
    sum.createDiv({ text: a === b ? t('By ship: {days}', { days: days(r.shipSlow) }) : t('By ship: {a} to {b} days, depending on the wind', { a, b }) });
  }
}

/** Shows the names that fit without overlapping, in the order given: [[place, dot]]. */
function freeLabels(map, order) {
  const taken = [];
  const size = map.getSize();
  for (const [p, dot] of order) {
    const tip = dot.getTooltip().getElement();
    if (!tip) continue;
    const at = map.latLngToContainerPoint(dot.getLatLng());
    const w = tip.textContent.length * 7 + 6;
    const r = [at.x, at.y - 9, at.x + w, at.y + 9];
    const show = at.x > -w && at.x < size.x && at.y > 0 && at.y < size.y && !taken.some((o) => r[0] < o[2] && o[0] < r[2] && r[1] < o[3] && o[1] < r[3]);
    tip.style.display = show ? '' : 'none';
    if (show) taken.push(r);
  }
}

/** Methods of ScrabbView (scrabb-view.js). */
const geoMethods = {
  /** Marking a place on the navigable map: the next tap on the map is its point. */
  startGeoMark(path, name) {
    this.geoMarking = { path, name };
    if (this.state.tab === 'cartine' && this.state.map === GEO) this.render();
    else this.openMap(GEO, path);
  },

  async setCoord({ path }, { lat, lng }) {
    this.geoMarking = null;
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file) return this.render();
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm.coordinate = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    });
    // We stay on the map, centered on the point just marked.
    this.geoView = { center: { lat, lng }, zoom: Math.max(this.geoView ? this.geoView.zoom : 0, 9) };
    new Notice(t('“{name}” pinned on the map', { name: file.basename }));
    this.render();
  },

  renderGeo(el, world, maps) {
    const bar = el.createDiv('scrabb-map-bar');
    const back = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': t('All maps') } });
    setIcon(back, 'arrow-left');
    back.addEventListener('click', () => {
      this.state.map = null;
      this.geoHideDots = false;
      this.saveState();
      this.render();
    });
    bar.createDiv({ cls: 'scrabb-map-title', text: t('Interactive map') });
    const again = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': t('Recalculate coordinates from OpenBible.info') } });
    setIcon(again, 'refresh-cw');
    again.addEventListener('click', () => this.enrichGeo(maps, (x) => x && new Notice(x, 2000)));
    // Routes saved in event and period cards, in date order: one, or all together (color = era).
    const trips = this.index.all(['evento', 'periodo']).filter((e) => e.percorso.length > 1)
      .sort((a, b) => (a.anno ?? Infinity) - (b.anno ?? Infinity) || compare(a.name, b.name));
    const box = el.createDiv('scrabb-geo');

    const L = require('./vendor/leaflet.js'); // on first use: Leaflet touches the DOM as soon as it is loaded
    if (this.geoMap) this.geoMap.remove();
    const map = (this.geoMap = L.map(box, { worldCopyJump: true, zoomSnap: 0.5, zoomControl: false }));
    map.attributionControl.setPrefix(`<a href="https://leafletjs.com">Leaflet</a> · ${t('Places')}: <a href="https://www.openbible.info/geo/">OpenBible.info</a> (CC BY 4.0)`);
    L.control.zoom({ position: 'bottomright', zoomInTitle: t('Zoom in'), zoomOutTitle: t('Zoom out') }).addTo(map);
    let tiles = null;
    const layer = (k) => {
      const [url, max, attribution] = GEO_LAYERS[k];
      if (tiles) tiles.remove();
      tiles = L.tileLayer(url, { maxNativeZoom: max, maxZoom: 16, attribution }).addTo(map);
    };
    if (!GEO_LAYERS[this.state.geoLayer]) this.state.geoLayer = 'rilievo';
    layer(this.state.geoLayer);

    // On the map (visible and reachable on the phone too): top left the search, top right
    // "Measure" and below, icons only, map background, saved routes, places yes/no.
    const control = (position, cls, fill) => {
      const c = L.control({ position });
      c.onAdd = () => {
        const d = L.DomUtil.create('div', cls);
        L.DomEvent.disableClickPropagation(d);
        L.DomEvent.disableScrollPropagation(d);
        fill(d);
        return d;
      };
      c.addTo(map);
    };
    let find = null;
    control('topleft', 'scrabb-geo-search', (d) => {
      setIcon(d.createSpan('scrabb-geo-search-icon'), 'search');
      find = d.createEl('input', { attr: { type: 'search', placeholder: t('Search for a place…'), enterkeyhint: 'search' } });
    });
    // Place that does not exist: the card is created (or the existing one is used) and marked by tapping the map.
    let miss = null;
    control('topleft', 'scrabb-geo-miss', (d) => (miss = d));
    const marking = this.geoMarking;
    if (marking)
      control('topleft', 'scrabb-geo-mark', (d) => {
        d.createSpan({ text: t('Tap the map where “{name}” is.', { name: marking.name }) });
        d.createEl('button', { text: t('Cancel') }).addEventListener('click', () => {
          this.geoMarking = null;
          this.render();
        });
      });
    box.toggleClass('is-marking', !!marking);
    let legend = null;
    control('bottomleft', 'scrabb-geo-legend', (d) => {
      legend = d;
      d.toggleClass('is-hidden', !this.geoLegend);
      drawLegend(d);
    });
    let ruler = null;
    let dotsBtn = null;
    let tipEl = null;
    control('topright', 'scrabb-geo-tools', (d) => {
      ruler = d.createEl('button', { cls: 'scrabb-geo-tool', attr: { 'aria-label': t('Measure a route: tap places or any point') } });
      setIcon(ruler.createSpan(), 'ruler');
      ruler.createSpan({ text: t('Measure') });
      const group = d.createDiv('scrabb-geo-icons');
      const icon = (name, label, fn) => {
        const b = group.createEl('button', { attr: { 'aria-label': label } });
        setIcon(b, name);
        b.addEventListener('click', fn);
        return b;
      };
      icon('layers', t('Base map'), (evt) => this.layerMenu(evt, layer));
      if (trips.length)
        icon('route', t('Saved routes'), (evt) => this.tripsMenu(evt, trips));
      icon('info', t('Legend'), () => {
        this.geoLegend = !this.geoLegend;
        legend.toggleClass('is-hidden', !this.geoLegend);
      });
      dotsBtn = icon('eye-off', '', () => {
        this.geoHideDots = !this.geoHideDots;
        showDots();
      });
      tipEl = d.createDiv({ cls: 'scrabb-geo-tip', text: t('Tap a place or any point.') });
    });

    // Measured route: stops (places) and, for each leg, whether it is done by ship. Stays while the view is open.
    const findPlace = placeFinder(world, this.index.all(['luogo']));
    if (this.pendingRoute) {
      // Route saved in a card: places by name; those without coordinates are skipped (and we say which).
      const { stops, sea, missing } = routeStops(this.pendingRoute, findPlace);
      this.pendingRoute = null;
      if (missing.length) new Notice(t('No coordinates: {names}', { names: missing.join(', ') }));
      this.geoRoute = { stops, sea };
      this.measuring = true;
      this.geoFitRoute = stops.length > 1;
    }
    const route = (this.geoRoute = this.geoRoute || { stops: [], sea: [] });
    const routeLayer = L.layerGroup().addTo(map);
    const panel = el.createDiv('scrabb-geo-route');
    const nameOf = (p) => (p.free ? p : this.placeCard(p) || p).name;
    const drawRoute = () => {
      routeLayer.clearLayers();
      panel.empty();
      box.toggleClass('is-measuring', !!this.measuring);
      ruler.toggleClass('is-active', !!this.measuring);
      tipEl.toggle(!!this.measuring && route.stops.length < 2);
      if (!this.measuring && !route.stops.length) return;
      const head = panel.createDiv('scrabb-geo-route-head');
      head.createSpan({ cls: 'scrabb-geo-route-title', text: route.stops.length < 2 ? t('Tap the places on the route, or any point on the map, one after another.') : t('Route') });
      const btn = (text, fn) => head.createEl('button', { text }).addEventListener('click', fn);
      if (route.stops.length) {
        btn(t('Remove last stop'), () => {
          route.stops.pop();
          route.sea.length = Math.max(0, route.stops.length - 1);
          drawRoute();
        });
        btn(t('Clear'), () => {
          Object.assign(route, { stops: [], sea: [] });
          drawRoute();
        });
      }
      if (route.stops.length > 1) btn(t('Save to card…'), () => this.saveRoute(routeToList(route.stops.map(nameOf), route.sea)));
      const legs = [];
      const shown = stopLabels(route.stops.map(nameOf));
      route.stops.slice(1).forEach((b, i) => {
        const a = route.stops[i];
        const sea = !!route.sea[i];
        const km = distanceKm(a, b);
        legs.push({ km, sea });
        L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { className: `scrabb-geo-leg${sea ? ' is-sea' : ''}`, interactive: false }).addTo(routeLayer);
        const row = panel.createDiv('scrabb-geo-leg-row');
        row.createSpan({ cls: 'scrabb-geo-leg-name', text: `${shown[i]} → ${shown[i + 1]}` });
        row.createSpan({ cls: 'scrabb-geo-leg-km', text: `${Math.round(km)} km` });
        const how = row.createEl('button', { text: sea ? t('by ship') : t('on foot'), attr: { 'aria-label': t('Switch: on foot or by ship') } });
        how.addEventListener('click', () => {
          route.sea[i] = !sea;
          drawRoute();
        });
      });
      for (const p of route.stops) L.circleMarker([p.lat, p.lon], { radius: 8, className: 'scrabb-geo-stop', interactive: false }).addTo(routeLayer);
      if (!legs.length) return;
      drawEstimates(panel.createDiv('scrabb-geo-route-sum'), routeStats(legs));
      this.drawClimb(panel.createDiv('scrabb-geo-climb'), route);
      panel.createDiv({ cls: 'scrabb-geo-route-note', text: t('Estimates using average speeds of the time: about 30 km a day on foot; loaded donkeys 24–30; camels 38–48; sailing ships 4–6 knots with a favourable wind, 2–2.5 against. The actual way is longer than a straight line (a quarter more over land). Ships usually did not sail from mid-November to mid-March.') });
    };
    const measure = (p) => {
      this.measuring = true;
      map.closePopup();
      if (p && route.stops[route.stops.length - 1] !== p) route.stops.push(p);
      drawRoute();
    };
    ruler.addEventListener('click', () => {
      this.measuring = !this.measuring;
      drawRoute();
    });

    const dots = new Map();
    const dotLayer = L.layerGroup().addTo(map);
    // Places hidden: only the map is visible; when measuring, every tap is an arbitrary point.
    const showDots = () => {
      const hide = !!this.geoHideDots;
      if (hide) dotLayer.remove();
      else dotLayer.addTo(map);
      setIcon(dotsBtn, hide ? 'eye' : 'eye-off');
      dotsBtn.setAttr('aria-label', hide ? t('Show places') : t('Hide places'));
      dotsBtn.toggleClass('is-active', hide);
      if (!hide) labels();
    };
    const open = (p) => {
      const e = this.placeCard(p);
      L.popup({ maxWidth: 280, offset: [0, -4] }).setLatLng([p.lat, p.lon]).setContent(this.geoPopup(p, e, () => measure(p))).openOn(map);
      if (e) this.select(e.path);
    };
    for (const p of world) {
      const e = this.placeCard(p);
      const major = p.maps.length >= 6;
      const dot = L.circleMarker([p.lat, p.lon], { radius: major ? 6 : 4.5, bubblingMouseEvents: false, className: `scrabb-geo-dot${p.approx ? ' is-approx' : ''}${e ? ' has-card' : ''}${p.mine ? ' is-mine' : ''}` }).addTo(dotLayer);
      dot.bindTooltip(e ? e.name : p.name, { permanent: true, direction: 'right', offset: [5, 0], className: 'scrabb-geo-label' });
      dot.on('click', (ev) => (marking ? this.setCoord(marking, ev.latlng.wrap()) : this.measuring ? measure(p) : open(p)));
      dots.set(p, dot);
    }
    // Names without overlaps: first the places marked by you, then those appearing on more maps, then the others where there is room.
    const order = [...dots].sort((a, b) => !!b[0].mine - !!a[0].mine || b[0].maps.length - a[0].maps.length);
    const labels = () => freeLabels(map, order);
    map.on('zoomend moveend', labels);
    // Tap outside the dots (small for a finger): the nearest place within a few pixels; if none, when measuring,
    // a stop at the tapped point.
    map.on('click', (ev) => {
      if (marking) return this.setCoord(marking, ev.latlng.wrap());
      const tol = Platform.isMobile ? 22 : 10;
      let best = null;
      let bd = tol;
      if (!this.geoHideDots) for (const [p, dot] of dots) {
        const d = map.latLngToContainerPoint(dot.getLatLng()).distanceTo(ev.containerPoint);
        if (d < bd) [best, bd] = [p, d];
      }
      if (best) return this.measuring ? measure(best) : open(best);
      if (!this.measuring) return;
      const { lat, lng } = ev.latlng.wrap();
      measure(parsePoint(pointName(lat, lng)));
    });
    map.on('moveend', () => (this.geoView = { center: map.getCenter(), zoom: map.getZoom() }));

    const sel = this.state.sel && this.index.get(this.state.sel);
    // Opened from elsewhere (the study of a word) on a place: state.geoPlace, only once.
    const want = this.state.geoPlace && world.find((p) => [p.name, ...p.aliases].some((n) => placeFold(n) === placeFold(this.state.geoPlace)));
    this.state.geoPlace = null;
    const focus = this.geoFocus || want || (sel && world.find((p) => this.placeCard(p) === sel));
    this.geoFocus = null;
    if (focus) map.setView([focus.lat, focus.lon], 10);
    else if (this.geoView) map.setView(this.geoView.center, this.geoView.zoom);
    else map.setView([31.8, 35.3], 7.5);
    showDots();
    labels();
    drawRoute();
    if (this.geoTrips) this.drawTrips(L, map, trips, findPlace, panel);
    if (this.geoFitRoute) map.fitBounds(route.stops.map((p) => [p.lat, p.lon]), { padding: [40, 40] });
    this.geoFitRoute = false;
    if (focus && !route.stops.length) open(focus);

    find.addEventListener('keydown', (evt) => {
      if (evt.key !== 'Enter') return;
      const q = placeFold(find.value);
      if (!q) return;
      const names = (p) => [p.name, ...p.aliases].map(placeFold);
      const p = world.find((x) => names(x).includes(q)) || world.find((x) => names(x).some((n) => n.includes(q)));
      if (!p) {
        this.offerPlace(miss, find.value.trim());
        return;
      }
      miss.empty();
      map.setView([p.lat, p.lon], Math.max(map.getZoom(), 10));
      if (this.measuring) measure(p);
      else open(p);
    });
    find.addEventListener('input', () => miss.empty());
    // The card on the right changes the width: Leaflet must re-measure.
    const resized = new ResizeObserver(() => map.invalidateSize());
    resized.observe(box);
    map.on('unload', () => resized.disconnect()); // a removed map can't be measured
  },

  /** Map background; `layer(name)` shows it. */
  layerMenu(evt, layer) {
    const menu = new Menu();
    for (const [k, label] of [['rilievo', t('Relief')], ['antico', t('Roman world')], ['osm', 'OpenStreetMap']])
      menu.addItem((it) => it.setTitle(label).setChecked(this.state.geoLayer === k).onClick(() => {
        this.state.geoLayer = k;
        this.saveState();
        layer(k);
      }));
    menu.showAtMouseEvent(evt);
  },

  /** Saved routes: one, or all together. */
  tripsMenu(evt, trips) {
    const go = (fn) => () => {
      fn();
      this.geoRoute = null;
      this.render();
    };
    const menu = new Menu();
    menu.addItem((it) => it.setTitle(t('All, by date')).setChecked(!!this.geoTrips).onClick(go(() => (this.geoTrips = !this.geoTrips))));
    menu.addSeparator();
    for (const e of trips)
      menu.addItem((it) => it.setTitle(scrabbDate(e) ? `${e.name} (${scrabbDate(e)})` : e.name).onClick(go(() => {
        this.geoTrips = false;
        this.pendingRoute = routeFromList(e.percorso);
        this.state.sel = e.path;
      })));
    menu.showAtMouseEvent(evt);
  },

  /** All routes: from the oldest (purple) to the most recent (orange); tap one to measure it. */
  drawTrips(L, map, trips, findPlace, panel) {
    const pts = [];
    const tripLayer = L.layerGroup().addTo(map);
    trips.forEach((e, i) => {
      const { names, sea } = routeFromList(e.percorso);
      const ll = names.map(findPlace).map((p) => p && [p.lat, p.lon]);
      const hue = trips.length > 1 ? 270 - (i / (trips.length - 1)) * 240 : 30;
      names.slice(1).forEach((_, j) => {
        if (!ll[j] || !ll[j + 1]) return;
        pts.push(ll[j], ll[j + 1]);
        const line = L.polyline([ll[j], ll[j + 1]], { bubblingMouseEvents: false, className: `scrabb-geo-trip${sea[j] ? ' is-sea' : ''}`, color: `hsl(${hue} 75% 50%)`, weight: 4 }).addTo(tripLayer);
        line.bindTooltip(scrabbDate(e) ? `${e.name} (${scrabbDate(e)})` : e.name, { sticky: true });
        line.on('click', () => {
          this.geoTrips = false;
          this.pendingRoute = routeFromList(e.percorso);
          this.state.sel = e.path;
          this.geoRoute = null;
          this.render();
        });
      });
    });
    if (pts.length) map.fitBounds(pts, { padding: [40, 40] });
    panel.createDiv({ cls: 'scrabb-geo-route-note', text: t('Colours from the oldest (purple) to the most recent (orange). Tap a route to measure it.') });
  },

  /** Name not on the map: mark the existing card, or create the place and mark it. */
  offerPlace(miss, name) {
    const q = placeFold(name);
    const e = this.index.all(['luogo']).find((x) => [x.name, ...x.aliases].some((n) => placeFold(n) === q));
    miss.empty();
    miss.createDiv({ text: e ? t('«{name}» has no point on the map yet.', { name: e.name }) : t('No place matching “{text}”.', { text: name }) });
    miss.createEl('button', { cls: 'mod-cta', text: e ? t('Mark it on the map') : t('Create the place and mark it') }).addEventListener('click', () => {
      if (e) return this.startGeoMark(e.path, e.name);
      new ScrabbNewModal(this.plugin, { name, tipo: 'luogo' }, (f) => this.startGeoMark(f.path, f.basename)).open();
    });
  },

  /** Route elevation change: requested from the network only with the button; the result stays until the route changes. */
  drawClimb(el, route) {
    const key = route.stops.map((p, i) => `${p.lat},${p.lon},${i ? +!!route.sea[i - 1] : ''}`).join('|');
    const show = (points) => {
      el.empty();
      const c = climb(points);
      const m = (x) => Math.round(x).toLocaleString();
      el.createDiv({ text: t('Climb {up} m, descent {down} m: from {da} m to {a} m (highest point {max} m, lowest {min} m).', { up: m(c.up), down: m(c.down), da: m(c.from), a: m(c.to), max: m(c.max), min: m(c.min) }) });
      const W = 600;
      const H = 90;
      const total = points[points.length - 1].km || 1;
      const span = c.max - c.min || 1;
      const xy = points.map((p) => `${((p.km / total) * W).toFixed(1)},${(H - ((p.m - c.min) / span) * (H - 6) - 3).toFixed(1)}`);
      const svg = el.createSvg('svg', { cls: 'scrabb-geo-profile', attr: { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' } });
      svg.createSvg('polygon', { attr: { points: `0,${H} ${xy.join(' ')} ${W},${H}` } });
      svg.createSvg('polyline', { attr: { points: xy.join(' ') } });
      el.createDiv({ cls: 'scrabb-geo-route-note', text: t('Elevations: Open-Meteo (Copernicus terrain model). Short climbs are missed on long routes.') });
    };
    if (this.geoClimb && this.geoClimb.key === key) return show(this.geoClimb.points);
    const b = el.createEl('button', { text: t('Show elevation') });
    b.addEventListener('click', async () => {
      b.disabled = true;
      b.setText(t('Looking up elevations…'));
      try {
        const points = await fetchElevations(routePoints(route.stops, route.sea));
        this.geoClimb = { key, points };
        if (el.isConnected) show(points);
      } catch (e) {
        console.error('[lampada] altitudini', e);
        new Notice(t('Elevations not available: {error}', { error: e.message || String(e) }));
        b.disabled = false;
        b.setText(t('Show elevation'));
      }
    });
  },

  /** Saves the route (`percorso` field) in an event card, chosen or new. */
  saveRoute(list) {
    const save = async (file, name) => {
      await this.app.fileManager.processFrontMatter(file, (fm) => {
        fm.percorso = list;
      });
      new Notice(t('Route saved to “{name}”.', { name: name }));
    };
    new ScrabbPickModal(this.plugin, { placeholder: t('Save the route to an event card…'), types: ['evento', 'periodo'], allowCreate: true }, (x) => {
      if (x.create) new ScrabbNewModal(this.plugin, { name: x.name, tipo: 'evento' }, (f) => save(f, x.name)).open();
      else save(x.file, x.name);
    }).open();
  },

  /** Box of a place on the navigable map: name, the maps where it appears, the card to create if missing. */
  geoPopup(p, e, onMeasure) {
    const el = createDiv('scrabb-geo-popup');
    el.createDiv({ cls: 'scrabb-geo-popup-name', text: e ? e.name : p.name });
    if (p.approx) el.createDiv({ cls: 'scrabb-geo-popup-note', text: t('Approximate position, derived from the maps') });
    renderToday(el, p);
    for (const m of p.maps) {
      const row = el.createDiv('scrabb-map-row');
      setIcon(row.createSpan(), 'map');
      const txt = row.createSpan('scrabb-map-row-text');
      txt.createSpan({ text: m.title });
      txt.createSpan({ cls: 'scrabb-map-row-pub', text: m.pub });
      row.addEventListener('click', () => this.openMap(m.key, e ? e.path : null));
    }
    const from = el.createEl('button', { text: t('Measure from here') });
    from.addEventListener('click', onMeasure);
    if (e) el.createEl('button', { text: t('Move the pin') }).addEventListener('click', () => this.startGeoMark(e.path, e.name));
    if (!e) {
      const b = el.createEl('button', { text: t('Create the card') });
      b.addEventListener('click', () => new ScrabbNewModal(this.plugin, { name: p.name, tipo: 'luogo' }, (f) => this.selectWhenIndexed(f.path)).open());
    }
    return el;
  },
};

export { GEO, GEO_LAYERS, geoMethods, renderToday, routeStops, stopLabels };
