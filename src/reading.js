import { Modal, Platform, debounce } from 'obsidian';
import { FONT_CHOICES } from './constants.js';
import { lookUp } from './dictionary.js';
import { contentLang, t, tLabel } from './i18n.js';
import { quickDefinition } from './study.js';
import { hasSelection, setBarsHidden } from './ui.js';

/* ------------------------------------------------------------------ */
/* Reading "like a Kindle": pages, footer, text appearance             */
/* ------------------------------------------------------------------ */

// ponytail: fixed reading speed for the minutes left; a setting if ever needed
const WPM = 200;
/** Maximum text width for the three margins (px, like the old max-width of 720). */
const MEASURES = { narrow: 860, normal: 720, wide: 600 };
const READING_THEMES = ['paper', 'sepia', 'night'];

/**
 * Screen fold (iPhone Duo opened like a book, other foldables): where it falls in the box and how wide it is.
 * First the viewport segments (exact position), then the "folded" posture (fold at the center of the screen).
 */
function foldIn(el) {
  const r = el.getBoundingClientRect();
  if (!r.width) return null;
  const segs = window.viewport && window.viewport.segments;
  if (segs && segs.length === 2 && segs[0].y === segs[1].y) {
    const a = segs[0].x + segs[0].width;
    const b = segs[1].x;
    if (a > r.left && b < r.right) return { at: (a + b) / 2 - r.left, width: Math.max(0, b - a) };
  }
  const posture = navigator.devicePosture;
  if (posture && posture.type === 'folded' && window.innerWidth > window.innerHeight) {
    const at = window.innerWidth / 2 - r.left;
    if (at > 0 && at < r.width) return { at, width: 0 };
  }
  return null;
}

/**
 * Book pages and footer for the Bible reader and for library documents.
 * In "Pages" mode the text goes into CSS columns as tall as the box; you turn the page by moving scrollLeft.
 * o.content(): the text block (null outside reading); o.label(): name in the footer;
 * o.edge(delta): past the last or first page (adjacent chapter/document); o.settle(): reading still, save the position;
 * o.anchor(): the chosen element (verse or paragraph with the panel open) to keep in view when repaginating.
 */
class Pager {
  constructor(view, scroller, footParent, o) {
    this.view = view;
    this.el = scroller;
    this.o = o;
    this.W = 1;
    this.pad = 0;
    this.words = 0;
    this.endEl = createDiv('lmp-page-end');
    this.foot = footParent.createDiv('lmp-foot');
    this.foot.hide();
    view.registerDomEvent(this.foot, 'click', () => setBarsHidden(view, !view.barsHidden));
    view.registerDomEvent(scroller, 'click', (e) => this.onTap(e), { capture: true });
    view.registerDomEvent(scroller, 'wheel', (e) => this.onWheel(e), { passive: false });
    let touch = null;
    view.registerDomEvent(scroller, 'touchstart', (e) => {
      touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    }, { passive: true });
    view.registerDomEvent(scroller, 'touchend', (e) => {
      if (!touch || !this.on) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      touch = null;
      if (Math.abs(dx) > 50 && Math.abs(dy) < 60 && !hasSelection()) this.turn(dx < 0 ? 1 : -1);
    }, { passive: true });
    let frame = 0;
    const settle = debounce(() => this.o.content() && this.o.settle(), 1500, true);
    view.registerDomEvent(scroller, 'scroll', () => {
      if (!frame) frame = window.requestAnimationFrame(() => ((frame = 0), this.updateFoot()));
      settle();
    }, { passive: true });
    const relayout = debounce(() => this.layout(), 150, true);
    const ro = new ResizeObserver(() => relayout());
    ro.observe(scroller);
    view.register(() => ro.disconnect());
    // Folding or opening the phone does not always change the dimensions: we listen to the fold itself.
    const targets = [navigator.devicePosture, window.matchMedia('(horizontal-viewport-segments: 2)')].filter(Boolean);
    for (const t of targets) t.addEventListener('change', relayout);
    view.register(() => targets.forEach((t) => t.removeEventListener('change', relayout)));
  }

  /** Paged: chosen in the Aa panel, or always (two pages side by side) with the screen folded like a book. */
  get on() {
    const mode = this.view.plugin.settings.pageMode;
    return !!this.o.content() && (mode === 'pages' || mode === 'spread' || !!foldIn(this.el));
  }

  /** The first visible verse or paragraph: at the top when scrolling, on the open page when paged. */
  anchorEl() {
    const c = this.o.content();
    if (!c) return null;
    const r = this.el.getBoundingClientRect();
    const paged = this.el.hasClass('is-paged');
    for (const x of c.querySelectorAll('.lmp-verse, [data-pid]')) {
      const b = x.getClientRects()[0];
      if (b && (paged ? b.left >= r.left - 2 && b.left < r.right - 2 : b.bottom > r.top + 4)) return x;
    }
    return null;
  }

  /** Number of pages. A placeholder after the last one makes even a half-empty page open whole. */
  pages() {
    const c = this.o.content();
    const n = c && this.on ? Math.max(1, Math.ceil((c.scrollWidth - 4) / this.W)) : 1;
    if (this.on) {
      if (this.endEl.parentElement !== this.el) this.el.appendChild(this.endEl);
      this.endEl.style.left = `${n * this.W - 1}px`;
    } else this.endEl.remove();
    return n;
  }

  pageOf(el) {
    const b = el.getClientRects()[0] || el.getBoundingClientRect();
    return Math.floor((b.left - this.el.getBoundingClientRect().left + this.el.scrollLeft + 2) / this.W);
  }

  get page() {
    return Math.round(this.el.scrollLeft / this.W);
  }

  goTo(p) {
    this.el.scrollLeft = Math.max(0, Math.min(p, this.pages() - 1)) * this.W;
    this.updateFoot();
  }

  turn(delta) {
    if (!this.on) return;
    const p = this.page + delta;
    if (p >= 0 && p < this.pages()) return this.goTo(p);
    // Previous chapter: you arrive on its last page.
    this.landing = delta < 0 ? Date.now() : 0;
    this.o.edge(delta);
  }

  /** Paginates (or goes back to scrolling) keeping the reading point fixed. */
  layout(anchor) {
    const c = this.o.content();
    const paged = this.on;
    const was = this.el.hasClass('is-paged');
    if (anchor === undefined) anchor = c && (paged || was) ? (this.o.anchor && this.o.anchor()) || this.anchorEl() : null;
    this.el.toggleClass('is-paged', paged);
    if (paged) {
      const s = this.view.plugin.settings;
      const cs = getComputedStyle(this.el);
      const W = this.el.clientWidth || 1;
      const H = this.el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const fold = foldIn(this.el);
      // Two pages: wide screen, fold detected, or chosen by hand ("Two pages": folded iPhone Duo, where the fold cannot be read).
      const n = fold || s.pageMode === 'spread' || W >= 1000 ? 2 : 1;
      // Side margin: at least a little (30 with two pages: the central space clears the fold), more if the line would get too long.
      const pad = Math.max(Platform.isPhone && n === 1 ? 20 : 30, Math.round((W / n - (MEASURES[s.margins] || 720) + 52) / 2));
      // Columns are W/n apart: the space between the two pages (gap) is centered on the fold, wide enough to clear it.
      // ponytail: CSS columns are equally wide; with a fold far from the center of the box a wide margin remains on one side.
      let gap = 2 * pad;
      let left = pad;
      if (fold) {
        gap = Math.max(gap, fold.width + 2 * pad, 2 * Math.abs(fold.at - W / 2) + 2 * pad);
        left = fold.at - W / 2 + gap / 2;
      }
      this.W = W;
      this.pad = Math.min(left, gap - left);
      this.el.toggleClass('is-folded', !!fold);
      this.el.toggleClass('is-spread', n === 2);
      const st = this.el.style;
      st.setProperty('--lmp-page-w', `${W}px`);
      st.setProperty('--lmp-page-h', `${Math.max(200, H)}px`);
      st.setProperty('--lmp-cols', String(n));
      st.setProperty('--lmp-gap', `${gap}px`);
      st.setProperty('--lmp-fold', `${fold ? fold.at : W / 2}px`);
      st.setProperty('--lmp-pad-l', `${left}px`);
      st.setProperty('--lmp-pad-r', `${gap - left}px`);
      if (anchor) this.goTo(this.pageOf(anchor));
      else this.goTo(this.page);
    } else {
      this.endEl.remove();
      this.el.removeClass('is-folded');
      this.el.removeClass('is-spread');
      if (was && anchor) anchor.scrollIntoView({ block: 'start' });
    }
    // Footer only when paged ("Page 3 of 7"); when scrolling that line goes to the text.
    this.foot.toggle(!!c && paged);
    this.updateFoot();
  }

  /** After drawing a new chapter or document. */
  refresh() {
    const c = this.o.content();
    this.words = c ? (c.textContent.match(/\S+/g) || []).length : 0;
    const land = Date.now() - (this.landing || 0) < 4000;
    this.landing = 0;
    this.el.scrollLeft = 0;
    this.layout(null);
    if (!this.on) return;
    if (land) this.goTo(this.pages() - 1);
    // Paged mode reads full screen: the bars come back by tapping at the top or on the footer.
    if (Platform.isMobile && this.view.plugin.settings.autoHideBars !== false) setBarsHidden(this.view, true);
  }

  /** Brings an element into view: its page, or (when scrolling) at the top or center. */
  reveal(el, block = 'start') {
    // Inside a closed section (Research guide): first it opens, then we go there.
    let opened = false;
    for (let d = el.closest('details:not([open])'); d; d = d.parentElement && d.parentElement.closest('details:not([open])')) opened = d.open = true;
    if (opened && this.on) this.layout(null);
    if (this.on) return this.goTo(this.pageOf(el));
    el.scrollIntoView({ block });
  }

  /** Brings a piece of text into view (find in page): its page, or the middle of the screen if it is not visible. */
  revealRange(r) {
    if (this.on) return this.goTo(this.pageOf(r));
    const b = r.getBoundingClientRect();
    const v = this.el.getBoundingClientRect();
    if (b.top < v.top + 60 || b.bottom > v.bottom - 60) this.el.scrollTop += b.top - v.top - v.height / 3;
  }

  updateFoot() {
    if (!this.foot.isShown()) return;
    const el = this.el;
    let p;
    let where;
    if (this.on) {
      const n = this.pages();
      const i = this.page;
      p = n > 1 ? i / (n - 1) : 1;
      where = t('Page {i} of {n}', { i: i + 1, n });
    } else {
      p = el.scrollHeight > el.clientHeight + 4 ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 1;
      where = `${Math.round(Math.min(1, p) * 100)}%`;
    }
    p = Math.min(1, Math.max(0, p));
    const min = Math.ceil((this.words * (1 - p)) / WPM);
    this.foot.empty();
    this.foot.createSpan({ cls: 'lmp-foot-label', text: this.o.label() });
    this.foot.createSpan({ text: `${where} · ${p > 0.99 ? t('end') : min <= 1 ? t('less than 1 min') : `${min} min`}` });
  }

  /** Paged: tap on the sides to turn, at the top (phone and tablet) for the bars. */
  onTap(e) {
    if (!this.on || e.button) return;
    const t = e.target;
    if (!(t instanceof Element) || t.closest('a, button, input, textarea, select, .lmp-fn, .lmp-ref-mark, .lmp-par-mark, .lmp-ai-box') || hasSelection()) return;
    const r = this.el.getBoundingClientRect();
    const zone = Platform.isMobile ? r.width * 0.2 : Math.max(this.pad, 40);
    let d = 0;
    if (e.clientX < r.left + zone) d = -1;
    else if (e.clientX > r.right - zone) d = 1;
    else if (Platform.isMobile && e.clientY < r.top + r.height * 0.12) {
      e.stopImmediatePropagation();
      setBarsHidden(this.view, !this.view.barsHidden);
      return;
    }
    if (!d) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.turn(d);
  }

  /** Wheel and trackpad: one gesture, one page. */
  onWheel(e) {
    if (!this.on || e.ctrlKey) return;
    e.preventDefault();
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(d) < 4) return;
    const now = Date.now();
    const fresh = now - (this.wheelAt || 0) > 300;
    this.wheelAt = now;
    if (fresh) this.turn(d > 0 ? 1 : -1);
  }
}

/** ← → arrows when paged (not while typing in a field). */
function pageKey(pager, delta) {
  const a = document.activeElement;
  if (!pager.on || a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement) return true;
  pager.turn(delta);
  return false;
}

/** Long press on a word: above the selection bar, the short definition (Glossary or Insight). */
function showDefinition(view, el, text, open, placed) {
  const word = String(text || '').trim();
  const token = (view.defToken = (view.defToken || 0) + 1);
  el.empty();
  el.hide();
  view.selBar.removeClass('has-def');
  if (!/^[\p{L}\p{M}'’-]{1,40}$/u.test(word)) return;
  quickDefinition(view.plugin, word)
    .then((def) => {
      if (token !== view.defToken || !view.selInfo) return;
      if (!def) return offerDictionary(view, el, word, token, placed);
      el.createDiv({ cls: 'lmp-selbar-def-title', text: `${def.title} · ${tLabel(def.source)}` });
      if (def.text) el.createDiv({ cls: 'lmp-selbar-def-text', text: def.text });
      el.onclick = () => open(def);
      el.show();
      view.selBar.addClass('has-def');
      placed();
    })
    .catch(() => null);
}

/** Word of which the publications have no entry: the dictionary of Wiktionary, asked only with a tap (the word is sent there). */
function offerDictionary(view, el, word, token, placed) {
  const show = () => {
    el.show();
    view.selBar.addClass('has-def');
    placed();
  };
  const title = el.createDiv({ cls: 'lmp-selbar-def-title', text: t('Look up “{word}” in the dictionary', { word }) });
  el.onclick = async () => {
    el.onclick = null;
    title.setText(t('Searching…'));
    const r = await lookUp(word, contentLang(view.plugin.settings)).catch((e) => ({ error: e.message || String(e) }));
    if (token !== view.defToken || !view.selInfo) return;
    title.setText(r ? r.error || `${r.title} · Wiktionary` : t('No results'));
    if (r?.text) el.createDiv({ cls: 'lmp-selbar-def-text is-dictionary', text: r.text });
    if (r?.url) el.onclick = () => window.open(r.url);
    placed();
  };
  show();
}

/** Selection bar: below the chosen text; on touch, away from the iOS menu (at the bottom, or in a side column if wide). */
function placeSelBar(view) {
  const info = view.selInfo;
  const bar = view.selBar;
  if (!info || !bar) return;
  const root = view.contentEl.getBoundingClientRect();
  // Wide touch screen (open iPhone Duo, tablet): column on the text edge, at mid height, within thumb reach
  // and away from the iOS menu. On the side of the control column (left if the system strip is on the left).
  const main = view.mainEl && view.mainEl.getBoundingClientRect();
  const side = Platform.isMobile && !!main && main.width >= 600;
  bar.toggleClass('is-side', side);
  if (side) {
    const sw = bar.offsetWidth || 52;
    const sh = bar.offsetHeight || 400;
    const atLeft = document.body.hasClass('lmp-rail-left');
    bar.toggleClass('def-right', atLeft);
    bar.style.left = `${(atLeft ? main.left - root.left + 10 : main.right - root.left - sw - 14)}px`;
    bar.style.top = `${Math.max(4, main.top - root.top + (main.height - sh) / 2)}px`;
    return;
  }
  const w = bar.offsetWidth || 300;
  const h = bar.offsetHeight || 44;
  let left = info.rect.left - root.left + info.rect.width / 2 - w / 2;
  left = Math.max(8, Math.min(left, root.width - w - 8));
  let top;
  if (Platform.isMobile) {
    // Phone and tablet (open iPhone Duo too): the iOS menu (Copy, Look Up…) goes above the selection, or below if there is no room above, and covers
    // anything nearby. The bar stays at the bottom, above the footer; at the top if the selection reaches that far.
    left = (root.width - w) / 2;
    const foot = view.contentEl.querySelector('.lmp-foot');
    const fr = foot && foot.offsetParent ? foot.getBoundingClientRect() : null;
    const bottom = (fr && fr.height ? fr.top : root.bottom) - root.top;
    top = bottom - h - 10;
    if (info.rect.bottom - root.top > top - 8) top = 56;
  } else {
    // Below the selection (above if there is no room at the bottom).
    top = info.rect.bottom - root.top + 10;
    if (top + h + 6 > root.height) top = info.rect.top - root.top - h - 10;
  }
  bar.style.left = `${left}px`;
  bar.style.top = `${Math.max(4, top)}px`;
}

/** Tap on a highlight: its text becomes the selection, with the bar (colors, remove, note…) as in JW Library®. */
function selectMark(root, mid) {
  const words = root.querySelectorAll(`.lmp-w[data-mid="${CSS.escape(mid)}"]`);
  if (!words.length) return;
  const range = document.createRange();
  range.setStartBefore(words[0]);
  range.setEndAfter(words[words.length - 1]);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

/** Id of the highlight that matches the selected words (els, in text order), or ''. */
function selectedMark(root, els) {
  const mid = els.length ? els[0].dataset.mid : '';
  if (!mid || els[els.length - 1].dataset.mid !== mid) return '';
  return els.filter((e) => e.dataset.mid === mid).length === root.querySelectorAll(`.lmp-w[data-mid="${CSS.escape(mid)}"]`).length ? mid : '';
}

/** Selection bar on a highlight: marks its color; the note button opens the one that already exists. */
function paintSelBar(view, mark, hasNote) {
  view.selBar.querySelectorAll('[data-color]').forEach((b) => {
    b.toggleClass('is-active', !!mark && b.dataset.color === mark.color);
    b.setAttr('aria-pressed', String(!!mark && b.dataset.color === mark.color));
  });
  view.selNote.toggleClass('has-note', hasNote);
  view.selNote.setAttr('aria-label', hasNote ? t('Open the note') : t('Note on the selected text'));
}

/** "Aa" panel: font, size, line spacing, margins, alignment, theme and pages, with live preview. */
class ReadingModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
  }

  onOpen() {
    this.containerEl.addClass('lmp-aa-container');
    this.modalEl.addClass('lmp-aa-modal');
    this.titleEl.setText(t('Text appearance'));
    this.draw();
  }

  draw() {
    const s = this.plugin.settings;
    const el = this.contentEl;
    el.empty();
    const row = (label) => {
      const r = el.createDiv('lmp-aa-row');
      r.createDiv({ cls: 'lmp-aa-label', text: tLabel(label) });
      return r.createDiv('lmp-aa-seg');
    };
    const choice = (label, key, opts) => {
      const g = row(label);
      for (const [v, text, cls] of opts) {
        const b = g.createEl('button', { cls: `lmp-aa-opt${s[key] === v ? ' is-active' : ''}${cls ? ` ${cls}` : ''}`, text: tLabel(text) });
        b.addEventListener('click', async () => {
          s[key] = v;
          this.draw();
          await this.plugin.settingsChanged();
        });
      }
    };
    choice('Carattere', 'fontFamily', FONT_CHOICES.map(([id, label]) => [id, tLabel(label).replace(/\s*\(.*\)$/, ''), `lmp-aa-font-${id}`]));
    const size = row('Dimensione');
    for (const [d, text] of [[-1, 'A−'], [0, `${s.fontSize}`], [1, 'A+']]) {
      const b = size.createEl('button', { cls: d ? 'lmp-aa-opt' : 'lmp-aa-opt lmp-aa-val', text });
      if (!d) continue;
      b.addEventListener('click', () => {
        this.plugin.changeFontSize(d);
        this.draw();
      });
    }
    choice('Interlinea', 'lineHeight', [[1.5, 'Compatta'], [1.75, 'Normale'], [2, 'Ariosa']]);
    choice('Margini', 'margins', [['narrow', 'Stretti'], ['normal', 'Normali'], ['wide', 'Larghi']]);
    choice('Allineamento', 'justify', [[false, 'A sinistra'], [true, 'Giustificato']]);
    choice('Tema', 'readingTheme', [['auto', 'Come Obsidian'], ['paper', 'Carta', 'lmp-aa-sw-paper'], ['sepia', 'Seppia', 'lmp-aa-sw-sepia'], ['night', 'Notte', 'lmp-aa-sw-night']]);
    choice('Lettura', 'pageMode', [['scroll', 'Scorrimento'], ['pages', 'Pagine'], ['spread', 'Due pagine']]);
    // Ways of viewing the Bible (they used to be in More options): turned on and off with one tap
    const ui = this.plugin.ui;
    const views = () => this.plugin.views();
    const toggles = [
      ['Segna i versetti più citati', () => ui.citeHeat !== false, () => {
        ui.citeHeat = ui.citeHeat === false;
        for (const v of views()) v.layoutCiteHeat();
      }],
      ['Nomi dei luoghi toccabili (prova)', () => !!ui.nameLinks, () => {
        ui.nameLinks = !ui.nameLinks;
        for (const v of views()) v.markNames();
      }],
    ];
    if (!Platform.isPhone) toggles.push(['Apri i riferimenti in un riquadro a parte', () => !!ui.splitRefs, () => (ui.splitRefs = !ui.splitRefs)]);
    const bible = row('Nella Bibbia');
    for (const [label, on, flip] of toggles) {
      const b = bible.createEl('button', { cls: `lmp-aa-opt${on() ? ' is-active' : ''}`, text: tLabel(label) });
      b.addEventListener('click', () => {
        flip();
        this.plugin.requestSave();
        this.draw();
      });
    }
  }
}

export { MEASURES, Pager, READING_THEMES, ReadingModal, pageKey, paintSelBar, placeSelBar, selectMark, selectedMark, showDefinition };
