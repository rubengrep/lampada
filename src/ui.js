import { Menu, Modal, Notice, Scope, setIcon, Platform, normalizePath } from 'obsidian';
import { fillPar } from './citazioni.js';
import { jwlTag } from './jwl-formati.js';
import { newGuid } from './testo.js';
import { CITE_CATEGORIES, CITE_PERIODICALS, issueLabel, jwFinderUrl } from './biblioteca-dati.js';
import { renderMd } from './file.js';
import { JW_LANGS, compare, t } from './lingua.js';
import { BIBLE_LANGS } from './bibbia-epub.js';
import { langRoot } from './costanti.js';

/** Obsidian 1.16 sul telefono con l'interfaccia nativa: intestazione, barra e menu sono di iOS/Android (classe sul body). */
const nativeChrome = () => Platform.isPhone && document.body.hasClass('has-native-chrome');


/**
 * Pannello di studio affiancato: si allarga o si stringe trascinando il bordo (doppio tocco: misura di prima).
 * La larghezza vale per Bibbia e Biblioteca (settings.paneWidth, px).
 */
function paneResizer(view) {
  const { bodyEl, paneEl, plugin } = view;
  const apply = (w) => (w ? bodyEl.style.setProperty('--lmp-pane-w', `${w}px`) : bodyEl.style.removeProperty('--lmp-pane-w'));
  apply(plugin.settings.paneWidth);
  const grip = createDiv({ cls: 'lmp-pane-resizer', attr: { 'aria-label': t('Trascina per cambiare la larghezza') } });
  bodyEl.insertBefore(grip, paneEl);
  grip.dataset.ignoreSwipe = 'true';
  let w = 0;
  const move = (e) => {
    const r = bodyEl.getBoundingClientRect();
    w = Math.round(Math.max(260, Math.min(r.right - e.clientX, r.width - 320)));
    apply(w);
  };
  const up = () => {
    grip.removeClass('is-dragging');
    window.removeEventListener('pointermove', move);
    if (!w) return;
    plugin.settings.paneWidth = w;
    plugin.saveSettings();
  };
  view.registerDomEvent(grip, 'pointerdown', (e) => {
    e.preventDefault();
    w = 0;
    grip.addClass('is-dragging');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  });
  view.registerDomEvent(grip, 'dblclick', () => {
    delete plugin.settings.paneWidth;
    plugin.saveSettings();
    apply(null);
  });
}

/** C'è del testo selezionato (col dito o col mouse). */
const hasSelection = () => {
  const s = window.getSelection();
  return !!(s && !s.isCollapsed && s.toString().trim());
};

/**
 * Telefono e tablet: scorrendo in giù le barre si chiudono, in su (o in cima) tornano.
 * Si collega alle viste Bibbia, Biblioteca e SCRABB; scroller è l'elemento che scorre.
 */
function autoHideBars(view, scroller) {
  if (!Platform.isMobile) return;
  // Solo col dito sullo schermo: setBarsHidden corregge scrollTop, e su iOS farlo mentre la pagina scorre da sola la ferma.
  let touching = false;
  view.registerDomEvent(scroller, 'touchstart', () => (touching = true), { passive: true });
  for (const ev of ['touchend', 'touchcancel']) view.registerDomEvent(scroller, ev, () => (touching = false), { passive: true });
  view.registerDomEvent(scroller, 'scroll', () => {
    if (view.plugin.settings.autoHideBars === false) return setBarsHidden(view, false);
    const top = scroller.scrollTop;
    const delta = top - (view.lastScrollTop || 0);
    view.lastScrollTop = top;
    // In fondo iOS "rimbalza": quel piccolo ritorno in su non deve riaprire le barre.
    // Trascinando le maniglie della selezione iOS scorre da solo: le barre che si aprono e chiudono facevano saltare il testo.
    if (!touching || hasSelection() || Math.abs(delta) < 6 || top + scroller.clientHeight >= scroller.scrollHeight - 2) return;
    setBarsHidden(view, delta > 0 && top > 80);
  }, { passive: true });
  view.registerEvent(view.app.workspace.on('active-leaf-change', (leaf) => leaf !== view.leaf && setBarsHidden(view, false)));
}

function setBarsHidden(view, hidden) {
  if (hidden === !!view.barsHidden) return;
  const sc = view.mainEl;
  const y0 = sc && sc.isConnected ? sc.getBoundingClientRect().top : null;
  view.barsHidden = hidden;
  view.containerEl.toggleClass('lmp-bars-hidden', hidden);
  const tabs = view.containerEl.closest('.workspace-tabs');
  if (tabs) tabs.toggleClass('lmp-bars-hidden', hidden);
  // anche la barra in basso di Obsidian sul telefono
  document.body.toggleClass('lmp-immersive', hidden);
  // Lettura concentrata: anche i pulsanti di Obsidian (barra in alto, schede, ricerca, "+") si nascondono come nelle note
  // quando si scorre. ponytail: API interna (app.mobileNavbar, la usa l'editor di Obsidian); se cambia nome, niente.
  const nav = view.app.mobileNavbar;
  try {
    if (nav && Platform.isPhone) hidden ? nav.hideNavigation() : nav.restoreNavigation();
  } catch (e) {
    /* versione di Obsidian senza queste funzioni */
  }
  // Le barre in alto si chiudono senza animazione e il testo resta fermo: l'area che scorre si allunga verso l'alto, si
  // toglie lo stesso tratto da scrollTop. Senza, il testo saltava su di colpo (sembrava scorrere più veloce del dito).
  if (y0 == null) return;
  const dy = y0 - sc.getBoundingClientRect().top;
  if (dy) {
    sc.scrollTop -= dy;
    view.lastScrollTop = sc.scrollTop;
  }
}

/** Chiave di un segnalibro: versetto della Bibbia o paragrafo di una pubblicazione. */
function bookmarkKey(b) {
  return b.doc ? `d:${b.doc}:${b.par || 0}` : `${b.book}:${b.chapter}:${b.verse}`;
}

/** Le aree del plugin, nello stesso ordine ovunque (con la vista unica sono le sezioni del guscio). Nomi in italiano: t(nome) dove si mostrano. */
const AREAS = [
  ['home', 'sun', 'Oggi', (p) => p.openToday()],
  ['bible', 'book-open', 'Bibbia', (p) => p.openReader()],
  ['lib', 'library-big', 'Biblioteca', (p) => p.openLibrary()],
  ['scrabb', 'waypoints', 'SCRABB', (p) => p.openScrabb()],
  ['chat', 'messages-square', 'Chiedi', (p) => p.openLibraryChat()],
];

/**
 * Tasti di una vista ([tasto, funzione]…). Da sola ha il suo Scope; dentro il guscio è il guscio a passarglieli
 * quando la sezione si vede.
 */
function viewKeys(view, keys) {
  view.keyHandlers = keys;
  if (view.inShell) return;
  view.scope = new Scope(view.app.scope);
  for (const [k, fn] of keys) view.scope.register([], k, fn);
}

/** Pulsante della modalità app (nasconde l'interfaccia di Obsidian intorno al guscio). */
function addAppToggle(parent, plugin, cls = 'lmp-tb-btn clickable-icon') {
  const b = parent.createEl('button', { cls: `${cls} lmp-app-toggle`, attr: { 'aria-label': t('Modalità app (nasconde Obsidian)') } });
  setIcon(b, plugin.ui.appMode ? 'minimize-2' : 'maximize-2');
  b.toggleClass('is-active', !!plugin.ui.appMode);
  b.addEventListener('click', () => plugin.toggleAppMode());
  return b;
}

/** Selettore "Bibbia | Biblioteca | SCRABB" nelle barre: un'altra voce apre quella vista, quella attiva torna alla sua home. */
function addViewSwitch(tb, plugin, current, goHome, shell) {
  // Sul tablet e sul telefono un tocco qui (vicino al bordo sinistro) apriva la barra laterale di Obsidian come uno swipe:
  // data-ignore-swipe è il segnale con cui Obsidian salta il gesto (lo usa anche lui per cursori e maniglie).
  tb.dataset.ignoreSwipe = 'true';
  const sw = tb.createDiv({ cls: 'lmp-switch', attr: { role: 'group', 'aria-label': t('Bibbia, Biblioteca o SCRABB') } });
  for (const [id, icon, name, open] of AREAS) {
    const text = t(name);
    const on = id === current;
    const b = sw.createEl('button', { cls: `lmp-switch-btn${on ? ' is-active' : ''}`, attr: { 'aria-pressed': String(on), 'aria-label': text } });
    setIcon(b.createSpan('lmp-switch-icon'), icon);
    b.createSpan({ cls: 'lmp-switch-label', text });
    b.addEventListener('click', on ? goHome : () => open(plugin));
  }
  // Con il guscio stretto lo stesso pulsante è nelle linguette in basso (il CSS nasconde questo).
  if (shell) addAppToggle(tb, plugin);
}

/** Sul telefono (barra nascosta): una sola azione "Vai a…" con lo stesso elenco del selettore. */
function addGoToAction(view, current, goHome) {
  view.addAction('compass', t('Vai a…'), (evt) => {
    const menu = new Menu();
    for (const [id, icon, name, open] of AREAS) {
      const text = t(name);
      menu.addItem((it) => it.setTitle(id === current ? `${text} · ${t('inizio')}` : text).setIcon(icon).setChecked(id === current)
        .onClick(id === current ? goHome : () => open(view.plugin)));
    }
    menu.showAtMouseEvent(evt);
  });
}

/** Finestra dei segnalibri (con il segnalibro dove sei) o dei recenti; kind: 'bookmarks' | 'recent' | '' (tutti e due). */
class PlacesModal extends Modal {
  constructor(plugin, here, kind = '') {
    super(plugin.app);
    this.plugin = plugin;
    this.here = here;
    this.kind = kind;
  }

  onOpen() {
    this.titleEl.setText(t({ bookmarks: 'Segnalibri', recent: 'Aperti di recente' }[this.kind] || 'Segnalibri e recenti'));
    if (this.here && this.kind !== 'recent') {
      const has = this.plugin.findBookmark(this.here.place);
      const b = this.contentEl.createEl('button', { cls: has ? 'lmp-place-here' : 'lmp-place-here mod-cta', text: `${has ? t('Rimuovi il segnalibro') : t('Aggiungi segnalibro')}: ${this.here.label}` });
      setIcon(b.createSpan({ cls: 'lmp-place-here-icon', prepend: true }), has ? 'bookmark-minus' : 'bookmark-plus');
      b.addEventListener('click', () => {
        this.plugin.toggleBookmark(this.here.place);
        this.close();
      });
    }
    const list = this.contentEl.createDiv();
    this.plugin.renderPlaces(list, () => this.close(), false, this.kind).then(() => {
      if (!list.childElementCount) list.createDiv({ cls: 'lmp-empty', text: this.kind === 'recent' ? t('Ancora niente.') : t('Nessun segnalibro.') });
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** "Citato in": le pubblicazioni che citano il versetto, raggruppate per tipo (Bibbia e biblioteca). */
async function renderCitedIn(plugin, el, md, sourcePath, comp) {
  const app = plugin.app;
  const pubs = await plugin.bible.docPublications();
  const cats = plugin.bible.docCats || new Map();
  const dates = plugin.bible.docDates || new Map();
  const groups = new Map();
  for (const line of md.split('\n')) {
    if (!/^\s*-\s/.test(line)) continue;
    const m = /\[\[([^\]|#]+)/.exec(line);
    const file = m ? m[1].trim() : '';
    const cat = cats.get(file) || 'altre';
    if (!groups.has(cat)) groups.set(cat, []);
    const dt = dates.get(file);
    groups.get(cat).push({ line, file, pub: dt ? dt.label : pubs.get(file) || '', key: dt ? dt.key : '' });
  }
  if (!groups.size) {
    await renderMd(app, md, el.createDiv('lmp-md'), sourcePath, comp);
    return;
  }
  const order = CITE_CATEGORIES.map(([id]) => id);
  const keys = [...groups.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const labels = new Map(CITE_CATEGORIES);
  const open = plugin.ui.citeOpen || {};
  const SHOW = 10;
  for (const cat of keys) {
    const items = groups.get(cat);
    if (CITE_PERIODICALS.has(cat)) items.sort((a, b) => b.key.localeCompare(a.key) || b.file.localeCompare(a.file));
    const det = el.createEl('details', { cls: 'lmp-cite-cat' });
    det.open = keys.length === 1 || !!open[cat];
    const sum = det.createEl('summary');
    sum.createSpan({ cls: 'lmp-cite-cat-name', text: t(labels.get(cat) || cat) });
    sum.createSpan({ cls: 'lmp-cite-cat-n', text: String(items.length) });
    const body = det.createDiv('lmp-md lmp-cite-pub-list');
    let rendered = false;
    const render = async () => {
      if (rendered) return;
      rendered = true;
      await renderMd(app, items.map((x) => x.line).join('\n'), body, sourcePath, comp);
      const lis = [...body.querySelectorAll(':scope > ul > li')];
      // Da quale pubblicazione viene (se nel gruppo ce n'è più d'una): "Torre di Guardia · 1° marzo 2010", "Gesù: la via…"
      const many = new Set(items.map((x) => x.pub)).size > 1;
      if (many) lis.forEach((li, i) => items[i] && items[i].pub && li.prepend(createDiv({ cls: 'lmp-cite-src', text: items[i].pub })));
      if (lis.length > SHOW + 3) {
        lis.slice(SHOW).forEach((li) => li.hide());
        const b = body.createEl('button', { cls: 'lmp-small-btn lmp-show-more', text: t('Mostra tutti ({n})', { n: lis.length }) });
        b.addEventListener('click', () => {
          lis.forEach((li) => li.show());
          b.remove();
        });
      }
    };
    if (det.open) await render();
    det.addEventListener('toggle', () => {
      if (det.open) render();
      plugin.ui.citeOpen = { ...(plugin.ui.citeOpen || {}), [cat]: det.open };
      plugin.requestSave();
    });
  }
}

/**
 * "Nelle mie note": una riga per nota (le più recenti prima, 3 e poi "Mostra tutte") con le righe che citano il versetto.
 * cites = voci di noteIndex.lookup ({ path, line, snippet }); openAt(file, line, evt). Usata da Bibbia e Biblioteca.
 */
function renderNoteCites(plugin, sec, cites, openAt) {
  const byPath = new Map();
  for (const e of cites) {
    if (!byPath.has(e.path)) byPath.set(e.path, []);
    if (!byPath.get(e.path).some((x) => x.line === e.line)) byPath.get(e.path).push(e);
  }
  const files = [...byPath.keys()].map((p) => plugin.bible.getFile(p)).filter(Boolean).sort((a, b) => b.stat.mtime - a.stat.mtime);
  const more = [];
  files.forEach((file, i) => {
    const box = sec.createDiv('lmp-cite');
    if (i >= 3) {
      box.hide();
      more.push(box);
    }
    const head = box.createDiv('lmp-cite-head');
    setIcon(head.createSpan('lmp-cite-icon'), 'file-text');
    head.createSpan({ cls: 'lmp-cite-name', text: file.basename });
    const folder = file.parent && file.parent.path !== '/' ? file.parent.path : '';
    if (folder) head.createSpan({ cls: 'lmp-cite-folder', text: folder.split('/').pop() });
    const list = byPath.get(file.path);
    head.addEventListener('click', (evt) => openAt(file, list[0].line, evt));
    for (const e of list.slice(0, 6)) box.createDiv({ cls: 'lmp-cite-snippet', text: e.snippet || '…' }).addEventListener('click', (evt) => openAt(file, e.line, evt));
  });
  if (more.length) {
    const b = sec.createEl('button', { cls: 'lmp-small-btn lmp-show-more', text: t('Mostra tutte ({n})', { n: files.length }) });
    b.addEventListener('click', () => {
      more.forEach((x) => x.show());
      b.remove();
    });
  }
}

/** Paragrafi citati da un link (#^pN); senza ¶ nel link, tutti quelli della stessa riga dell'elenco. */
function citedPars(a, linktext) {
  const parOf = (s) => +((/#\^p(\d+)$/.exec(s || '') || [])[1] || 0);
  const one = parOf(linktext);
  if (one) return [one];
  const li = a.closest('li');
  return li ? [...li.querySelectorAll('a.internal-link')].map((x) => parOf(x.dataset.href || x.getAttribute('href'))).filter(Boolean) : [];
}

/**
 * Anteprima di una pubblicazione citata: titolo, i paragrafi citati (senza, l'inizio), «Continua a leggere» per i successivi
 * e i pulsanti per aprirla qui o in una nuova scheda di Lampada. Toccando un paragrafo si apre lì. Scrive in el; open(par) la
 * apre qui, close() chiude il popup, grown() dopo che si è allungato. Popup della Bibbia e finestra della Biblioteca.
 */
async function fillCitePreview(el, plugin, d, pars, open, { label = '', close = () => {}, grown = () => {} } = {}) {
  const STEP = 5;
  const cited = await plugin.library.citedIn(d, pars, label);
  el.createDiv({ cls: 'lmp-pop-title', text: `${d.pub.title}${d.issue && d.issue !== 'altro' ? ` · ${issueLabel(d.issue)}` : ''}` });
  el.createDiv({ cls: 'lmp-cite-pop-doc', text: d.title });
  if (cited.missing) {
    el.createDiv({ cls: 'lmp-cite-pop-par', text: t('Nella biblioteca c’è solo un estratto di questo documento, senza il punto citato.') });
    const url = jwFinderUrl(plugin.settings, d.id, pars[0]);
    el.createDiv('lmp-cite-pop-actions').createEl('button', { cls: 'mod-cta', text: t('Apri su jw.org') }).addEventListener('click', () => window.open(url));
    return;
  }
  if (cited.pars.length) pars = cited.pars;
  const all = await plugin.library.docPars(d);
  // prima i citati, poi il documento da lì in avanti
  const queue = [...pars, ...all.slice(all.indexOf(pars[pars.length - 1]) + 1).filter((p) => !pars.includes(p))];
  const list = el.createDiv('lmp-cite-pop-list');
  const row = async (p) => {
    const b = list.createDiv({ cls: 'lmp-cite-pop-par', attr: { role: 'button', tabindex: '0', 'aria-label': t('Apri al paragrafo {n}', { n: p }) } });
    b.createSpan({ cls: 'lmp-cite-pop-n', text: `¶${p} ` });
    const txt = b.createSpan();
    if (!(await fillPar(plugin, txt, d, p))) {
      if (!pars.includes(p)) return b.remove(), false;
      txt.setText(t('Testo del paragrafo non trovato.'));
    }
    b.addEventListener('click', () => open(p));
    b.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(p)));
    return true;
  };
  const more = async (n) => {
    while (n > 0 && queue.length) if (await row(queue.shift())) n--;
  };
  await more(pars.length ? Math.min(pars.length, STEP) : STEP);
  if (!list.childElementCount) list.createDiv({ cls: 'lmp-empty', text: t('Testo non trovato.') });
  if (queue.length) {
    const b = el.createEl('button', { cls: 'lmp-small-btn lmp-cite-pop-next', text: t('Continua a leggere') });
    b.addEventListener('click', async () => {
      b.disabled = true;
      await more(STEP);
      b.disabled = false;
      if (!queue.length) b.remove();
      grown();
    });
  }
  const bar = el.createDiv('lmp-cite-pop-actions');
  bar.createEl('button', { text: t('Nuova scheda di Lampada') }).addEventListener('click', () => {
    close();
    plugin.openLibraryDocInNewTab(d, pars[0]);
  });
  bar.createEl('button', { cls: 'mod-cta', text: t('Apri qui') }).addEventListener('click', () => open(pars[0]));
}

/** La stessa anteprima in una finestra (Biblioteca, dove non c'è il popup della Bibbia). */
class CitePreviewModal extends Modal {
  constructor(plugin, d, pars, open, label = '') {
    super(plugin.app);
    Object.assign(this, { plugin, d, pars, go: open, label });
  }
  onOpen() {
    this.modalEl.addClass('lmp-cite-modal');
    const open = (p) => {
      this.close();
      this.go(p);
    };
    fillCitePreview(this.contentEl, this.plugin, this.d, this.pars, open, { label: this.label, close: () => this.close() });
  }
  onClose() {
    this.contentEl.empty();
  }
}

/** In quella lingua c'è già il file indice (index/<nome>.json) di una di queste pubblicazioni? */
async function hasInLang(plugin, code, names) {
  const root = normalizePath(langRoot(plugin.settings, code));
  const pre = root && root !== '/' ? `${root}/index/` : 'index/';
  const a = plugin.app.vault.adapter;
  return (await Promise.all(names.map((n) => a.exists(`${pre}${n}.json`)))).some(Boolean);
}
const hasBibleIn = (plugin, code) => hasInLang(plugin, code, ['nwtsty', 'nwt']);
const langName = (code) => (BIBLE_LANGS.find(([c]) => c === code) || [code, code])[1];

/**
 * Lingua delle pubblicazioni: un pulsantino "IT" che apre un menu con le lingue. Ogni lingua è una biblioteca a parte
 * (plugin.setPubLang); quella senza Bibbia si apre sul pannello per scaricarla. onClick: un menu diverso (es. della pubblicazione).
 */
function pubLangButton(plugin, parent, onClick) {
  const cur = plugin.settings.bibleLang || 'I';
  const b = parent.createEl('button', { cls: 'lmp-lang-btn', attr: { 'aria-label': t('Lingua delle pubblicazioni: {lingua}', { lingua: langName(cur) }) } });
  setIcon(b.createSpan('lmp-lang-btn-icon'), 'languages');
  b.createSpan({ text: (JW_LANGS[cur] || cur).toUpperCase() });
  if (onClick) {
    b.addEventListener('click', onClick);
    return b;
  }
  b.addEventListener('click', async (evt) => {
    const menu = new Menu();
    await pubLangItems(plugin, menu);
    menu.showAtMouseEvent(evt);
  });
  return b;
}

/** Voci del menu per cambiare la lingua delle pubblicazioni (quelle senza Bibbia: "da scaricare"). */
async function pubLangItems(plugin, menu) {
  const cur = plugin.settings.bibleLang || 'I';
  const ready = await Promise.all(BIBLE_LANGS.map(([code]) => (code === cur ? true : hasBibleIn(plugin, code))));
  BIBLE_LANGS.forEach(([code, name], i) =>
    menu.addItem((it) => it.setTitle(ready[i] ? name : t('{lingua} · da scaricare', { lingua: name })).setChecked(code === cur).onClick(() => plugin.setPubLang(code)))
  );
}

/** Immagini dei contenuti di Lampada (studio, documenti, programma, schede): un tocco le apre a tutto schermo. */
const ZOOMABLE = '.lmp-figure, .lmp-week-figure, .lmp-md, .lmp-lib-doc-body, .scrabb-md';
function zoomableImage(target) {
  const img = target instanceof HTMLImageElement ? target : null;
  if (!img || !img.closest(ZOOMABLE) || img.closest('a, button')) return null;
  return img.closest('.lmp-shell, .workspace-leaf-content[data-type^="lampada"], .lmp-hover-card, .modal') ? img : null;
}

/**
 * Didascalia (quella stampata: figcaption o .lmp-img-caption) e descrizione (testo alternativo: .lmp-img-alt o alt)
 * di un'immagine nella pagina. Il nome del file che Obsidian mette come alt non conta.
 */
function imageTexts(img) {
  let caption = '', alt = '';
  const fig = img.closest('figure');
  if (fig) {
    caption = fig.querySelector('figcaption')?.textContent.trim() || '';
    alt = fig.querySelector('.lmp-img-alt')?.textContent.trim() || '';
  } else {
    let el = (img.closest('p') || img.closest('.internal-embed') || img).nextElementSibling;
    for (let i = 0; el && i < 2; i++, el = el.nextElementSibling) {
      if (!caption && el.matches('.lmp-img-caption')) caption = el.textContent.trim();
      else if (!alt && el.matches('.lmp-img-alt')) alt = el.textContent.trim();
    }
  }
  const own = (img.getAttribute('alt') || '').trim();
  if (!alt && own && own !== caption && !/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(own)) alt = own;
  return { caption, alt };
}

/**
 * Immagine a tutto schermo. Ingrandire: pizzico, doppio tocco (o doppio clic), rotella; trascinare: spostare.
 * Chiudere: ✕, Esc, tocco fuori dall'immagine quando non è ingrandita.
 */
function openImageViewer(app, src, { caption = '', alt = '' } = {}) {
  const bg = document.body.createDiv('lmp-imgview');
  const img = bg.createEl('img', { attr: { src, alt: alt || caption, draggable: 'false' } });
  if (caption || alt) {
    const texts = bg.createDiv('lmp-imgview-cap');
    if (caption) texts.createDiv({ cls: 'lmp-imgview-caption', text: caption });
    if (alt) texts.createDiv({ cls: 'lmp-imgview-alt', text: alt, attr: { 'data-label': t("Descrizione dell'immagine") } });
  }
  const closeBtn = bg.createEl('button', { cls: 'lmp-imgview-close clickable-icon', attr: { 'aria-label': t('Chiudi') } });
  setIcon(closeBtn, 'x');
  let s = 1, x = 0, y = 0;
  const apply = () => {
    img.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    bg.toggleClass('is-zoomed', s > 1);
  };
  // Ingrandisce di f tenendo fermo il punto (cx, cy) dello schermo.
  const zoomAt = (f, cx, cy) => {
    const r = bg.getBoundingClientRect();
    const ox = cx - r.left - r.width / 2, oy = cy - r.top - r.height / 2;
    const ns = Math.min(8, Math.max(1, s * f));
    x = ox - ((ox - x) * ns) / s;
    y = oy - ((oy - y) * ns) / s;
    s = ns;
    if (s === 1) x = y = 0;
    apply();
  };
  const scope = new Scope(app.scope);
  const close = () => {
    app.keymap.popScope(scope);
    bg.remove();
  };
  scope.register([], 'Escape', () => (close(), false));
  app.keymap.pushScope(scope);
  closeBtn.addEventListener('click', close);
  bg.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
  }, { passive: false });

  const pts = new Map();
  let pinch = null, moved = false, lastTap = 0, downAt = 0, onImg = false;
  const two = () => {
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  };
  bg.addEventListener('pointerdown', (e) => {
    if (e.target === closeBtn || closeBtn.contains(e.target)) return;
    try { bg.setPointerCapture(e.pointerId); } catch { /* puntatore già sparito */ }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { moved = false; downAt = Date.now(); onImg = e.target === img; }
    if (pts.size === 2) pinch = two();
  });
  bg.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size === 2 && pinch) {
      const now = two();
      zoomAt(now.d / (pinch.d || 1), now.cx, now.cy);
      x += now.cx - pinch.cx;
      y += now.cy - pinch.cy;
      if (s === 1) x = y = 0;
      apply();
      pinch = now;
    } else if (pts.size === 1 && s > 1) {
      x += dx;
      y += dy;
      apply();
    }
  });
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size < 2) pinch = null;
    if (pts.size || moved || Date.now() - downAt > 400) return;
    const now = Date.now();
    if (now - lastTap < 300) {
      lastTap = 0;
      if (s > 1) { s = 1; x = y = 0; apply(); } else zoomAt(2.5, e.clientX, e.clientY);
    } else {
      lastTap = now;
      // Tocco singolo fuori dall'immagine, non ingrandita: chiude (dopo l'attesa del doppio tocco).
      if (!onImg && s === 1) window.setTimeout(() => lastTap === now && close(), 300);
    }
  };
  bg.addEventListener('pointerup', up);
  bg.addEventListener('pointercancel', up);
  return close;
}


/**
 * Modulo per scrivere o modificare una nota come in JW Library® (titolo, testo, etichette), per i versetti e per i
 * paragrafi delle pubblicazioni. L'evidenziazione collegata è initial.mark (si sceglie toccandola nel testo).
 * onSave(nota) la scrive; un errore lascia il modulo aperto.
 */
async function noteForm(plugin, container, initial, { onSave, onCancel, onDelete, before }) {
  await plugin.loadTagNames();
  const form = createDiv('lmp-note-form');
  if (before) container.insertBefore(form, before);
  else container.appendChild(form);
  const title = form.createEl('input', { type: 'text', cls: 'lmp-note-title-input', attr: { placeholder: t('Titolo') } });
  title.value = initial.title && initial.title !== 'Nota' ? initial.title : '';
  const body = form.createEl('textarea', { cls: 'lmp-note-body-input', attr: { placeholder: t('Scrivi la nota…'), rows: '5' } });
  body.value = initial.content || '';
  const grow = () => {
    body.style.height = 'auto';
    body.style.height = `${Math.min(body.scrollHeight + 2, 420)}px`;
  };
  body.addEventListener('input', grow);

  const tags = [...(initial.tags || [])];
  const tagsRow = form.createDiv('lmp-note-tags');
  const chips = tagsRow.createDiv('lmp-tag-chips');
  const listId = `lmp-tags-${Date.now()}`;
  const tagInput = tagsRow.createEl('input', { type: 'text', cls: 'lmp-note-tag-input', attr: { placeholder: t('+ Etichetta'), list: listId } });
  const datalist = tagsRow.createEl('datalist', { attr: { id: listId } });
  for (const label of [...new Set(Object.values(plugin.tagNames || {}))].sort((a, b) => compare(a, b))) datalist.createEl('option', { attr: { value: label } });
  const drawChips = () => {
    chips.empty();
    for (const t of tags) {
      const chip = chips.createSpan({ cls: 'lmp-tag-chip', text: `${plugin.tagLabel(t)} ×` });
      chip.addEventListener('click', () => {
        tags.splice(tags.indexOf(t), 1);
        drawChips();
      });
    }
  };
  const addTag = () => {
    const label = tagInput.value.trim();
    if (!label) return;
    const key = jwlTag(label);
    if (key && !tags.includes(key)) {
      tags.push(key);
      if (!plugin.tagNames) plugin.tagNames = {};
      if (!plugin.tagNames[key]) plugin.tagNames[key] = label;
    }
    tagInput.value = '';
    drawChips();
  };
  tagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag();
    }
  });
  tagInput.addEventListener('change', addTag);
  drawChips();

  const buttons = form.createDiv('lmp-note-form-buttons');
  // Nota già salvata: Elimina, con un secondo tocco di conferma (niente finestra: va bene anche sul telefono)
  if (initial.guid && onDelete) {
    const del = buttons.createEl('button', { cls: 'mod-warning lmp-note-delete', text: t('Elimina') });
    let armed = 0;
    del.addEventListener('click', async () => {
      if (!armed) {
        del.setText(t('Tocca di nuovo per eliminare'));
        armed = window.setTimeout(() => {
          armed = 0;
          del.setText(t('Elimina'));
        }, 3000);
        return;
      }
      window.clearTimeout(armed);
      del.disabled = true;
      try {
        await onDelete(initial);
      } catch (e) {
        console.error('[lampada] eliminazione della nota non riuscita', e);
        new Notice(t('Nota non eliminata: {errore}', { errore: e.message }));
        del.disabled = false;
      }
    });
  }
  const cancel = buttons.createEl('button', { text: t('Annulla') });
  const save = buttons.createEl('button', { cls: 'mod-cta', text: t('Salva') });
  cancel.addEventListener('click', () => {
    form.remove();
    onCancel && onCancel();
  });
  save.addEventListener('click', async () => {
    addTag();
    if (!title.value.trim() && !body.value.trim()) {
      new Notice(t('Scrivi un titolo o un testo'));
      return;
    }
    save.disabled = true;
    try {
      await onSave({
        ...initial,
        guid: initial.guid || newGuid(),
        title: title.value.trim(),
        content: body.value.replace(/\r\n/g, '\n').trim(),
        tags,
      });
    } catch (e) {
      console.error('[lampada] salvataggio della nota non riuscito', e);
      new Notice(t('Nota non salvata: {errore}', { errore: e.message }));
      save.disabled = false;
    }
  });
  (initial.guid ? body : title).focus();
  grow();
}

export { nativeChrome, pubLangItems, noteForm, imageTexts, openImageViewer, zoomableImage, AREAS, hasBibleIn, hasInLang, langName, pubLangButton, citedPars, fillCitePreview, CitePreviewModal, addAppToggle, viewKeys, renderCitedIn, renderNoteCites, autoHideBars, hasSelection, paneResizer, setBarsHidden, bookmarkKey, addViewSwitch, addGoToAction, PlacesModal };
