import { Menu, Modal, Notice, Scope, setIcon, Platform, normalizePath } from 'obsidian';
import { fillPar } from './quotes.js';
import { jwlTag } from './jwl-formats.js';
import { newGuid } from './text.js';
import { CITE_CATEGORIES, CITE_PERIODICALS, issueLabel, jwFinderUrl } from './library-data.js';
import { renderMd } from './file.js';
import { JW_LANGS, compare, langName, pubLangs, t, tLabel } from './i18n.js';
import { LanguageModal } from './bible-epub.js';
import { langRoot } from './constants.js';

/** Obsidian 1.16 on phones with the native interface: header, bar and menu belong to iOS/Android (class on the body). */
const nativeChrome = () => Platform.isPhone && document.body.hasClass('has-native-chrome');
/** A section whose buttons are in Obsidian's native bar. `ownBar` on the shell: an extension draws the bar itself, so nothing is there. */
const nativeShell = (v) => !!v.inShell && !v.inShell.ownBar && nativeChrome();


/**
 * Side-by-side study panel: it is widened or narrowed by dragging the edge (double tap: previous size).
 * The width applies to Bible and Library (settings.paneWidth, px).
 */
function paneResizer(view) {
  const { bodyEl, paneEl, plugin } = view;
  const apply = (w) => (w ? bodyEl.style.setProperty('--lmp-pane-w', `${w}px`) : bodyEl.style.removeProperty('--lmp-pane-w'));
  apply(plugin.settings.paneWidth);
  const grip = createDiv({ cls: 'lmp-pane-resizer', attr: { 'aria-label': t('Drag to change the width') } });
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

/** There is selected text (with a finger or with the mouse). */
const hasSelection = () => {
  const s = window.getSelection();
  return !!(s && !s.isCollapsed && s.toString().trim());
};

/**
 * Phone and tablet: scrolling down the bars close, scrolling up (or at the top) they come back.
 * It attaches to the Bible, Library and SCRABB views; scroller is the element that scrolls.
 */
function autoHideBars(view, scroller) {
  if (!Platform.isMobile) return;
  // Only with a finger on the screen: setBarsHidden corrects scrollTop, and on iOS doing it while the page scrolls by itself stops it.
  let touching = false;
  view.registerDomEvent(scroller, 'touchstart', () => (touching = true), { passive: true });
  for (const ev of ['touchend', 'touchcancel']) view.registerDomEvent(scroller, ev, () => (touching = false), { passive: true });
  view.registerDomEvent(scroller, 'scroll', () => {
    if (view.plugin.settings.autoHideBars === false) return setBarsHidden(view, false);
    const top = scroller.scrollTop;
    const delta = top - (view.lastScrollTop || 0);
    view.lastScrollTop = top;
    // At the bottom iOS "bounces": that small return upwards must not reopen the bars.
    // Dragging the selection handles iOS scrolls by itself: the bars opening and closing made the text jump.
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
  // also Obsidian's bottom bar on phones
  document.body.toggleClass('lmp-immersive', hidden);
  // Focused reading: Obsidian's buttons too (top bar, tabs, search, "+") hide as in notes
  // when you scroll. ponytail: internal API (app.mobileNavbar, used by Obsidian's editor); if it is renamed, nothing.
  const nav = view.app.mobileNavbar;
  try {
    if (nav && Platform.isPhone) hidden ? nav.hideNavigation() : nav.restoreNavigation();
  } catch (e) {
    /* version of Obsidian without these functions */
  }
  // The top bars close without animation and the text stays still: the scrolling area stretches upwards, the
  // same stretch is removed from scrollTop. Without this, the text suddenly jumped up (it seemed to scroll faster than the finger).
  if (y0 == null) return;
  const dy = y0 - sc.getBoundingClientRect().top;
  if (dy) {
    sc.scrollTop -= dy;
    view.lastScrollTop = sc.scrollTop;
  }
}

/** Key of a bookmark: Bible verse or paragraph of a publication. */
function bookmarkKey(b) {
  return b.doc ? `d:${b.doc}:${b.par || 0}` : `${b.book}:${b.chapter}:${b.verse}`;
}

/** The areas of the plugin, in the same order everywhere (with the single view they are the sections of the shell). Names in Italian: t(name) where shown. */
const AREAS = [
  ['home', 'sun', 'Oggi', (p) => p.openToday()],
  ['bible', 'book-open', 'Bibbia', (p) => p.openReader()],
  ['lib', 'library-big', 'Biblioteca', (p) => p.openLibrary()],
  ['scrabb', 'waypoints', 'SCRABB', (p) => p.openScrabb()],
  ['chat', 'messages-square', 'Chiedi', (p) => p.openLibraryChat()],
];

/** 'Mod+F' → [['Mod'], 'F'], as Obsidian's Scope wants it. */
const keyOf = (k) => [k.split('+').slice(0, -1), k.split('+').pop()];

/**
 * Keys of a view ([key, function]…). On its own it has its own Scope; inside the shell it is the shell that passes them to it
 * when the section is visible.
 */
function viewKeys(view, keys) {
  view.keyHandlers = keys;
  if (view.inShell) return;
  view.scope = new Scope(view.app.scope);
  for (const [k, fn] of keys) view.scope.register(...keyOf(k), fn);
}

/** App mode button (hides Obsidian's interface around the shell). */
function addAppToggle(parent, plugin, cls = 'lmp-tb-btn clickable-icon') {
  const b = parent.createEl('button', { cls: `${cls} lmp-app-toggle`, attr: { 'aria-label': t('App mode (hides Obsidian)') } });
  setIcon(b, plugin.ui.appMode ? 'minimize-2' : 'maximize-2');
  b.toggleClass('is-active', !!plugin.ui.appMode);
  b.addEventListener('click', () => plugin.toggleAppMode());
  return b;
}

/** "Bible | Library | SCRABB" selector in the bars: another item opens that view, the active one goes back to its home. */
function addViewSwitch(tb, plugin, current, goHome, shell) {
  // On tablet and phone a tap here (near the left edge) opened Obsidian's sidebar like a swipe:
  // data-ignore-swipe is the signal with which Obsidian skips the gesture (it uses it too for sliders and handles).
  tb.dataset.ignoreSwipe = 'true';
  const sw = tb.createDiv({ cls: 'lmp-switch', attr: { role: 'group', 'aria-label': t('Bible, Library or SCRABB') } });
  for (const [id, icon, name, open] of AREAS) {
    const text = tLabel(name);
    const on = id === current;
    const b = sw.createEl('button', { cls: `lmp-switch-btn${on ? ' is-active' : ''}`, attr: { 'aria-pressed': String(on), 'aria-label': text } });
    setIcon(b.createSpan('lmp-switch-icon'), icon);
    b.createSpan({ cls: 'lmp-switch-label', text });
    b.addEventListener('click', on ? goHome : () => open(plugin));
  }
  // With the narrow shell the same button is in the bottom tabs (the CSS hides this one).
  if (shell) addAppToggle(tb, plugin);
}

/** On phones (bar hidden): a single "Go to…" action with the same list as the selector. */
function addGoToAction(view, current, goHome) {
  view.addAction('compass', t('Go to…'), (evt) => {
    const menu = new Menu();
    for (const [id, icon, name, open] of AREAS) {
      const text = tLabel(name);
      menu.addItem((it) => it.setTitle(id === current ? `${text} · ${t('start')}` : text).setIcon(icon).setChecked(id === current)
        .onClick(id === current ? goHome : () => open(view.plugin)));
    }
    menu.showAtMouseEvent(evt);
  });
}

/** Bookmarks window (with the bookmark where you are) or recent window; kind: 'bookmarks' | 'recent' | '' (both). */
class PlacesModal extends Modal {
  constructor(plugin, here, kind = '') {
    super(plugin.app);
    this.plugin = plugin;
    this.here = here;
    this.kind = kind;
  }

  onOpen() {
    this.titleEl.setText(tLabel({ bookmarks: 'Segnalibri', recent: 'Aperti di recente' }[this.kind] || 'Segnalibri e recenti'));
    if (this.here && this.kind !== 'recent') {
      const has = this.plugin.findBookmark(this.here.place);
      const b = this.contentEl.createEl('button', { cls: has ? 'lmp-place-here' : 'lmp-place-here mod-cta', text: `${has ? t('Remove the bookmark') : t('Add bookmark')}: ${this.here.label}` });
      setIcon(b.createSpan({ cls: 'lmp-place-here-icon', prepend: true }), has ? 'bookmark-minus' : 'bookmark-plus');
      b.addEventListener('click', () => {
        this.plugin.toggleBookmark(this.here.place);
        this.close();
      });
    }
    const list = this.contentEl.createDiv();
    this.plugin.renderPlaces(list, () => this.close(), false, this.kind).then(() => {
      if (!list.childElementCount) list.createDiv({ cls: 'lmp-empty', text: this.kind === 'recent' ? t('Nothing yet.') : t('No bookmarks.') });
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** "Citato in": the publications that cite the verse, grouped by type (Bible and library). */
async function renderCitedIn(plugin, el, md, sourcePath, comp, inGuide = new Set()) {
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
    sum.createSpan({ cls: 'lmp-cite-cat-name', text: tLabel(labels.get(cat) || cat) });
    sum.createSpan({ cls: 'lmp-cite-cat-n', text: String(items.length) });
    const body = det.createDiv('lmp-md lmp-cite-pub-list');
    let rendered = false;
    const render = async () => {
      if (rendered) return;
      rendered = true;
      await renderMd(app, items.map((x) => x.line).join('\n'), body, sourcePath, comp);
      const lis = [...body.querySelectorAll(':scope > ul > li')];
      // Which publication it comes from (if the group has more than one): "Torre di Guardia · 1° marzo 2010", "Gesù: la via…"
      const many = new Set(items.map((x) => x.pub)).size > 1;
      if (many) lis.forEach((li, i) => items[i] && items[i].pub && li.prepend(createDiv({ cls: 'lmp-cite-src', text: items[i].pub })));
      lis.forEach((li, i) => {
        if (!items[i] || !inGuide.has(items[i].file)) return;
        const mark = li.createSpan({ cls: 'lmp-in-guide', attr: { 'aria-label': t('Also in the Research Guide') } });
        setIcon(mark, 'compass');
      });
      if (lis.length > SHOW + 3) {
        lis.slice(SHOW).forEach((li) => li.hide());
        const b = body.createEl('button', { cls: 'lmp-small-btn lmp-show-more', text: t('Show all ({n})', { n: lis.length }) });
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
 * "In my notes": one row per note (most recent first, 3 and then "Show all") with the lines that cite the verse.
 * cites = entries of noteIndex.lookup ({ path, line, snippet }); openAt(file, line, evt). Used by Bible and Library.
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
    const b = sec.createEl('button', { cls: 'lmp-small-btn lmp-show-more', text: t('Show all ({n})##f', { n: files.length }) });
    b.addEventListener('click', () => {
      more.forEach((x) => x.show());
      b.remove();
    });
  }
}

/** Paragraphs cited by a link (#^pN); without ¶ in the link, all those on the same line of the list. */
function citedPars(a, linktext) {
  const parOf = (s) => +((/#\^p(\d+)$/.exec(s || '') || [])[1] || 0);
  const one = parOf(linktext);
  if (one) return [one];
  const li = a.closest('li');
  return li ? [...li.querySelectorAll('a.internal-link')].map((x) => parOf(x.dataset.href || x.getAttribute('href'))).filter(Boolean) : [];
}

/**
 * Preview of a cited publication: title, the cited paragraphs (without them, the beginning), «Continue reading» for the following ones
 * and the buttons to open it here or in a new Lampada tab. Tapping a paragraph opens it there. Writes into el; open(par)
 * opens it here, close() closes the popup, grown() after it has got longer. Bible popup and Library window.
 */
async function fillCitePreview(el, plugin, d, pars, open, { label = '', close = () => {}, grown = () => {} } = {}) {
  const STEP = 5;
  const cited = await plugin.library.citedIn(d, pars, label);
  el.createDiv({ cls: 'lmp-pop-title', text: `${d.pub.title}${d.issue && d.issue !== 'altro' ? ` · ${issueLabel(d.issue)}` : ''}` });
  el.createDiv({ cls: 'lmp-cite-pop-doc', text: d.title });
  if (cited.missing) {
    el.createDiv({ cls: 'lmp-cite-pop-par', text: t('The library only has an excerpt of this document, without the cited part.') });
    const url = jwFinderUrl(plugin.settings, d.id, pars[0]);
    el.createDiv('lmp-cite-pop-actions').createEl('button', { cls: 'mod-cta', text: t('Open on jw.org') }).addEventListener('click', () => window.open(url));
    return;
  }
  if (cited.pars.length) pars = cited.pars;
  const all = await plugin.library.docPars(d);
  // first the cited ones, then the document from there onwards
  const queue = [...pars, ...all.slice(all.indexOf(pars[pars.length - 1]) + 1).filter((p) => !pars.includes(p))];
  const list = el.createDiv('lmp-cite-pop-list');
  const row = async (p) => {
    const b = list.createDiv({ cls: 'lmp-cite-pop-par', attr: { role: 'button', tabindex: '0', 'aria-label': t('Open at paragraph {n}', { n: p }) } });
    b.createSpan({ cls: 'lmp-cite-pop-n', text: `¶${p} ` });
    const txt = b.createSpan();
    if (!(await fillPar(plugin, txt, d, p))) {
      if (!pars.includes(p)) return b.remove(), false;
      txt.setText(t('Paragraph text not found.'));
    }
    b.addEventListener('click', () => open(p));
    b.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(p)));
    return true;
  };
  const more = async (n) => {
    while (n > 0 && queue.length) if (await row(queue.shift())) n--;
  };
  await more(pars.length ? Math.min(pars.length, STEP) : STEP);
  if (!list.childElementCount) list.createDiv({ cls: 'lmp-empty', text: t('Text not found.') });
  if (queue.length) {
    const b = el.createEl('button', { cls: 'lmp-small-btn lmp-cite-pop-next', text: t('Continue reading') });
    b.addEventListener('click', async () => {
      b.disabled = true;
      await more(STEP);
      b.disabled = false;
      if (!queue.length) b.remove();
      grown();
    });
  }
  const bar = el.createDiv('lmp-cite-pop-actions');
  bar.createEl('button', { text: t('New Lampada tab') }).addEventListener('click', () => {
    close();
    plugin.openLibraryDocInNewTab(d, pars[0]);
  });
  bar.createEl('button', { cls: 'mod-cta', text: t('Open here') }).addEventListener('click', () => open(pars[0]));
}

/** The same preview in a window (Library, where there is no Bible popup). */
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

/** In that language, is there already the index file (index/<nome>.json) of one of these publications? */
async function hasInLang(plugin, code, names) {
  const root = normalizePath(langRoot(plugin.settings, code));
  const pre = root && root !== '/' ? `${root}/index/` : 'index/';
  const a = plugin.app.vault.adapter;
  return (await Promise.all(names.map((n) => a.exists(`${pre}${n}.json`)))).some(Boolean);
}
const hasBibleIn = (plugin, code) => hasInLang(plugin, code, ['nwtsty', 'nwt']);
/** "Other languages…" item: choose(code). */
const moreLangsItem = (plugin, menu, choose) => {
  menu.addSeparator();
  menu.addItem((it) => it.setTitle(t('Other languages and favorites…')).setIcon('languages').onClick(() => new LanguageModal(plugin, choose).open()));
};

/** Line between the starred languages, which come first, and the others. */
const afterFavs = (plugin, menu, i) => i && i === (plugin.settings.favLangs || []).length && menu.addSeparator();

/**
 * Publication language: a small "IT" button that opens a menu with the languages. Each language is a separate library
 * (plugin.setPubLang); one without a Bible opens on the panel to download it. onClick: a different menu (e.g. of the publication).
 */
function pubLangButton(plugin, parent, onClick) {
  const cur = plugin.settings.bibleLang || 'I';
  const b = parent.createEl('button', { cls: 'lmp-lang-btn', attr: { 'aria-label': t('Publication language: {language}', { language: langName(cur) }) } });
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

/** Menu items to change the publication language (those without a Bible: "not downloaded"). */
async function pubLangItems(plugin, menu) {
  const cur = plugin.settings.bibleLang || 'I';
  const langs = pubLangs(plugin.settings);
  const ready = await Promise.all(langs.map(([code]) => (code === cur ? true : hasBibleIn(plugin, code))));
  langs.forEach(([code, name], i) => {
    afterFavs(plugin, menu, i);
    menu.addItem((it) => it.setTitle(ready[i] ? name : t('{language} · not downloaded', { language: name })).setChecked(code === cur).onClick(() => plugin.setPubLang(code)));
  });
  moreLangsItem(plugin, menu, (code) => plugin.setPubLang(code));
}

/** Images of Lampada's content (study, documents, program, cards): a tap opens them full screen. */
const ZOOMABLE = '.lmp-figure, .lmp-week-figure, .lmp-md, .lmp-lib-doc-body, .scrabb-md';
function zoomableImage(target) {
  const img = target instanceof HTMLImageElement ? target : null;
  if (!img || !img.closest(ZOOMABLE) || img.closest('a, button')) return null;
  return img.closest('.lmp-shell, .workspace-leaf-content[data-type^="lampada"], .lmp-hover-card, .modal') ? img : null;
}

/**
 * Caption (the printed one: figcaption or .lmp-img-caption) and description (alternative text: .lmp-img-alt or alt)
 * of an image in the page. The file name that Obsidian puts as alt does not count.
 */
function imageTexts(img) {
  if (img.closest('.lmp-print')) return { caption: '', alt: '' }; // a page of the printed edition: nothing to describe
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
 * Full-screen image. Zoom in: pinch, double tap (or double click), wheel; drag: move.
 * Close: ✕, Esc, tap outside the image when not zoomed.
 */
function openImageViewer(app, src, { caption = '', alt = '' } = {}) {
  const bg = document.body.createDiv('lmp-imgview');
  const img = bg.createEl('img', { attr: { src, alt: alt || caption, draggable: 'false' } });
  if (caption || alt) {
    const texts = bg.createDiv('lmp-imgview-cap');
    if (caption) texts.createDiv({ cls: 'lmp-imgview-caption', text: caption });
    if (alt) texts.createDiv({ cls: 'lmp-imgview-alt', text: alt, attr: { 'data-label': t('Image description') } });
  }
  const closeBtn = bg.createEl('button', { cls: 'lmp-imgview-close clickable-icon', attr: { 'aria-label': t('Close') } });
  setIcon(closeBtn, 'x');
  let s = 1, x = 0, y = 0;
  const apply = () => {
    img.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    bg.toggleClass('is-zoomed', s > 1);
  };
  // Zooms by f keeping the screen point (cx, cy) fixed.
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
    try { bg.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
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
      // Single tap outside the image, not zoomed: closes (after waiting for a double tap).
      if (!onImg && s === 1) window.setTimeout(() => lastTap === now && close(), 300);
    }
  };
  bg.addEventListener('pointerup', up);
  bg.addEventListener('pointercancel', up);
  return close;
}


/**
 * Form to write or edit a note as in JW Library® (title, text, tags), for verses and for
 * paragraphs of the publications. The linked highlight is initial.mark (chosen by tapping it in the text).
 * onSave(note) writes it; an error leaves the form open.
 */
async function noteForm(plugin, container, initial, { onSave, onCancel, onDelete, before }) {
  await plugin.loadTagNames();
  const form = createDiv('lmp-note-form');
  if (before) container.insertBefore(form, before);
  else container.appendChild(form);
  const title = form.createEl('input', { type: 'text', cls: 'lmp-note-title-input', attr: { placeholder: t('Title') } });
  title.value = initial.title && initial.title !== 'Nota' ? initial.title : '';
  const body = form.createEl('textarea', { cls: 'lmp-note-body-input', attr: { placeholder: t('Write the note…'), rows: '5' } });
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
  const tagInput = tagsRow.createEl('input', { type: 'text', cls: 'lmp-note-tag-input', attr: { placeholder: t('+ Tag'), list: listId } });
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
  // Note already saved: Delete, with a second confirmation tap (no window: fine on phones too)
  if (initial.guid && onDelete) {
    const del = buttons.createEl('button', { cls: 'mod-warning lmp-note-delete', text: t('Delete') });
    let armed = 0;
    del.addEventListener('click', async () => {
      if (!armed) {
        del.setText(t('Tap again to delete'));
        armed = window.setTimeout(() => {
          armed = 0;
          del.setText(t('Delete'));
        }, 3000);
        return;
      }
      window.clearTimeout(armed);
      del.disabled = true;
      try {
        await onDelete(initial);
      } catch (e) {
        console.error('[lampada] eliminazione della nota non riuscita', e);
        new Notice(t('Note not deleted: {error}', { error: e.message }));
        del.disabled = false;
      }
    });
  }
  const cancel = buttons.createEl('button', { text: t('Cancel') });
  const save = buttons.createEl('button', { cls: 'mod-cta', text: t('Save') });
  cancel.addEventListener('click', () => {
    form.remove();
    onCancel && onCancel();
  });
  save.addEventListener('click', async () => {
    addTag();
    if (!title.value.trim() && !body.value.trim()) {
      new Notice(t('Write a title or some text'));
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
      new Notice(t('Note not saved: {error}', { error: e.message }));
      save.disabled = false;
    }
  });
  (initial.guid ? body : title).focus();
  grow();
}

export { nativeChrome, nativeShell, pubLangItems, noteForm, imageTexts, openImageViewer, zoomableImage, AREAS, hasBibleIn, hasInLang, langName, afterFavs, moreLangsItem, pubLangButton, citedPars, fillCitePreview, CitePreviewModal, addAppToggle, keyOf, viewKeys, renderCitedIn, renderNoteCites, autoHideBars, hasSelection, paneResizer, setBarsHidden, bookmarkKey, addViewSwitch, addGoToAction, PlacesModal };
