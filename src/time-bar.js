// Time bar (study pane of the Bible, SCRABB cards): the piece of the SCRABB timeline around a chapter or a card. Only the dates of the
// cards count: a line for a single year, a band for a range. Nothing to link by hand.
import { setIcon } from 'obsidian';
import { t, tLabel } from './i18n.js';
import { SCRABB_LANES, scrabbDate, scrabbFold } from './scrabb-data.js';

const end = (e) => e.fine ?? e.anno;
const span = (e) => end(e) - e.anno;
const byYear = (a, b) => a.anno - b.anno || end(a) - end(b);
const laneOf = (e) => e.corsia || (e.tipo === 'persona' ? 'Personaggi' : 'Eventi');
const onTimeline = (e) => e.anno != null && ['persona', 'evento', 'periodo'].includes(e.tipo);
const cites = (e, { book, chapter }) => e.refs.some((r) => r.ref.book === book && r.ref.chapter === chapter);
// Without "(re di Giuda)", "II" and the h: "Oshea" on the card is "Osea" in the text.
const plainName = (e) => scrabbFold(e.name.replace(/\s*\([^)]*\)/g, '').replace(/\s+[IVX]+$/, '')).replace(/h/g, '');
const NEAR = 20; // years: a namesake further than this from the time of the chapter is somebody else

// "Time covered" of the historical books, as the study edition of the Bible gives it (Ruth: the time of the judges).
// Only a limit: the king Manasseh cannot be the Manasseh of Judges. Christian Scriptures: the first century.
const COVERED = {
  1: [-4026, -1657], 2: [-1657, -1512], 3: [-1512, -1512], 4: [-1512, -1473], 5: [-1473, -1473], 6: [-1473, -1450], 7: [-1450, -1120], 8: [-1450, -1120],
  9: [-1180, -1078], 10: [-1077, -1040], 11: [-1040, -911], 12: [-920, -580], 13: [-1077, -1037], 14: [-1037, -537], 15: [-537, -467], 16: [-456, -443], 17: [-493, -475],
};
const covered = (book) => COVERED[book] || (book >= 40 ? [-2, 100] : [-Infinity, Infinity]);

/** Dated people with a name that is in the text (only words with a capital letter), by name: [[cards, times]]. */
function namesakes(cards, { text }) {
  const words = new Map();
  for (const [w] of text.matchAll(/\p{Lu}[\p{L}’'-]*/gu)) {
    const k = scrabbFold(w).replace(/h/g, '');
    words.set(k, (words.get(k) || 0) + 1);
  }
  const by = new Map();
  for (const e of cards) {
    const k = plainName(e);
    if (e.tipo === 'persona' && onTimeline(e) && words.has(k)) by.set(k, [...(by.get(k) || []), e]);
  }
  return [...by].map(([k, list]) => [list, words.get(k)]);
}

/** "Acazia (re di Giuda)": the text says "Acazìa … re di Giuda", in the same sentence and close by. */
function qualified(e, text) {
  const q = (e.name.match(/\(([^)]+)\)/) || [])[1];
  if (!q) return false;
  const near = scrabbFold(text).replace(/h/g, '').split(plainName(e)).slice(1).map((x) => x.split(/[.;]/)[0].slice(0, 40));
  return near.some((x) => x.includes(scrabbFold(q).replace(/h/g, '')));
}

/**
 * Paths of the people named in the chapter and of the events with its verses. Of several with the same name: the one of the band, those whose verses are
 * in the chapter or who are called as on the card; otherwise those of that time (in the historical books not the prophets:
 * there the name is nearly always the king's).
 */
function named(cards, at, focus) {
  const near = (e) => focus && !(COVERED[at.book] && e.corsia === 'Profeti') && e.anno <= end(focus) + NEAR && end(e) >= focus.anno - NEAR;
  const until = covered(at.book)[1];
  const events = cards.filter((e) => onTimeline(e) && e.tipo !== 'persona' && cites(e, at));
  return new Set(namesakes(cards, at).flatMap(([list]) => {
    if (list.length === 1) return list.filter((e) => e === focus || e.anno <= until);
    const sure = list.filter((e) => e === focus || cites(e, at) || qualified(e, at.text));
    if (sure.length) return sure;
    return list.filter(near);
  }).concat(events).map((e) => e.path));
}

/**
 * The card that gives the time of a chapter: the prophet of the book, or an event or a person whose verses are in the
 * chapter (the shortest is the most precise), or the person of the time of the book who is named most.
 * null = the cards have no date for it.
 */
function focusOf(cards, at) {
  // The powers are the background, centuries long; their rulers give the time only when nobody else does (Esther: Ahasuerus).
  const dated = cards.filter((e) => onTimeline(e) && e.corsia !== 'Potenze mondiali');
  return pickFocus(dated.filter((e) => e.corsia !== 'Sovrani delle potenze'), at) || pickFocus(dated, at);
}

function pickFocus(dated, at) {
  const wanted = at.names.map(scrabbFold);
  const prophet = dated.find((e) => e.corsia === 'Profeti' && wanted.includes(scrabbFold(e.name)));
  if (prophet) return prophet;
  // With a verse, the cards of that verse come first.
  const exact = (e) => +e.refs.some((r) => cites({ refs: [r] }, at) && (r.verses || []).includes(at.verse));
  const here = dated.filter((e) => cites(e, at)).sort((a, b) => exact(b) - exact(a) || span(a) - span(b) || a.anno - b.anno);
  const best = here.filter((e) => exact(e) === exact(here[0]));
  const cited = best.find((e) => e.tipo !== 'persona') || best[0];
  if (cited) return cited;
  if (at.book === 13 && at.chapter < 10) return null; // genealogies: names of every age
  const [from, to] = covered(at.book);
  const then = namesakes(dated.filter((e) => end(e) >= from && e.anno <= to), at);
  // Of two namesakes: the one called as on the card, or (Chronicles follows the kings of Judah) the one of Judah.
  const pick = (list) => list.find((e) => qualified(e, at.text)) || (at.book === 14 && list.find((e) => e.corsia === 'Re di Giuda')) || list[0];
  const most = then.sort(([a, n], [b, m]) => m - n || span(pick(a)) - span(pick(b)))[0];
  return most ? pick(most[0]) : null;
}

/** Row of each item [left, right] so that none overlap; those on screen (`view`) come first and take the top rows. */
function packRows(items, view) {
  const on = ([a, b]) => b > view[0] && a < view[1];
  const rows = [];
  const out = [];
  for (const i of items.map((_, n) => n).sort((a, b) => on(items[b]) - on(items[a]) || a - b)) {
    const [a, b] = items[i];
    let r = rows.findIndex((row) => row.every(([c, d]) => b <= c || a >= d));
    if (r < 0) r = rows.push([]) - 1;
    rows[r].push(items[i]);
    out[i] = r;
  }
  return out;
}

/** Draws the bar; `openCard(path)`, `openTimeline(path)`. Tapping a card moves the band onto it. */
const watched = new WeakMap();
function renderTimeBar(el, cards, opts) {
  const { focus, inText, openCard, openTimeline } = opts;
  el.empty();
  // Drawn before the page has its width, or the window changes: again with the right zoom, on the same card.
  watched.get(el)?.disconnect();
  const drawn = el.clientWidth;
  const ro = new ResizeObserver(() => el.clientWidth && Math.abs(el.clientWidth - drawn) > 20 && renderTimeBar(el, cards, opts));
  ro.observe(el);
  watched.set(el, ro);
  const head = el.createDiv('lmp-tbar-head');
  const icon = (name, label, fn) => {
    const b = head.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
    setIcon(b, name);
    b.addEventListener('click', fn);
  };
  const from = focus.anno;
  const to = end(focus);
  head.createSpan({ cls: 'lmp-tbar-when', text: scrabbDate(focus) });
  head.createEl('button', { cls: 'lmp-tbar-name', text: focus.name, attr: { 'aria-label': t('Open the card') } }).addEventListener('click', () => openCard(focus.path));
  icon('calendar-range', t('Open the whole timeline'), () => openTimeline(focus.path));

  const box = el.createDiv('lmp-tbar-box');
  const wide = Math.max(box.clientWidth - 76, 200);
  // The range takes a bit less than half of the bar; a single year shows about a century.
  const ppy = Math.min(12, Math.max(1.2, to > from ? (wide * 0.42) / (to - from) : wide / 100));
  const pad = Math.max((wide / ppy) * 1.5, 60);
  const min = from - pad;
  const max = to + pad;
  const x = (y) => (y - min) * ppy;
  const near = (e) => end(e) >= from - wide / ppy / 3 && e.anno <= to + wide / ppy / 3;
  const all = cards.filter((e) => onTimeline(e) && end(e) >= min && e.anno <= max).sort(byYear);
  const rank = (l) => SCRABB_LANES.indexOf(l) + 1 || 99;
  const lanes = [...new Set(all.filter(near).map(laneOf))].sort((a, b) => rank(a) - rank(b));

  const canvas = box.createDiv('lmp-tbar-canvas');
  canvas.style.width = `${(max - min) * ppy + 76}px`;
  const axis = canvas.createDiv('lmp-tbar-axis');
  const step = [5, 10, 20, 50, 100, 200, 500].find((s) => s * ppy >= 56) || 1000;
  for (let y = Math.ceil(min / step) * step; y <= max; y += step) {
    const n = axis.createSpan({ text: y < 0 ? String(-y) : y ? t('{n} C.E.', { n: y }) : '' });
    n.style.left = `${76 + x(y)}px`;
  }
  const band = canvas.createDiv(`lmp-tbar-band${from === to ? ' is-year' : ''}`);
  band.style.left = `${76 + x(from)}px`;
  band.style.width = from === to ? '' : `${(to - from) * ppy}px`;

  const ROW = 21;
  const SLIVER = 16; // px on screen under which an item does not count
  const start = x((from + to) / 2) - wide / 2;
  const fits = []; // each lane is as tall as the items on screen: no empty rows for those further away
  for (const lane of lanes) {
    const row = canvas.createDiv('lmp-tbar-lane');
    row.createDiv({ cls: 'lmp-tbar-label', text: tLabel(lane) });
    const area = row.createDiv('lmp-tbar-items');
    const items = all.filter((c) => laneOf(c) === lane).map((e) => {
      const left = x(Math.max(e.anno, min));
      const width = Math.max((Math.min(end(e), max) - Math.max(e.anno, min)) * ppy, 0);
      const label = e.name.replace(/\s*\([^)]*\)/g, '');
      const inside = width >= label.length * 6.4 + 10;
      return { e, left, width, label, inside, right: left + (inside ? width + 1 : Math.max(width, 8) + label.length * 6.4 + 12) };
    });
    const rows = packRows(items.map((i) => [i.left, i.right]), [start + SLIVER, start + wide - SLIVER]);
    items.forEach(({ e, left, width, label, inside }, i) => {
      const b = area.createEl('button', { cls: `lmp-tbar-item scrabb-t-${e.tipo}${inside ? ' is-inside' : ''}`, attr: { 'aria-label': `${e.name}, ${scrabbDate(e)}` } });
      b.toggleClass('is-focus', e === focus);
      b.toggleClass('is-named', inText.has(e.path));
      // A date that is not certain ("after 732"): the bar fades out there.
      b.toggleClass('is-soft-start', !!e.approx?.start);
      b.toggleClass('is-soft-end', !!e.approx?.end);
      b.style.left = `${left}px`;
      if (inside) b.style.width = `${width}px`;
      b.style.top = `${rows[i] * ROW}px`;
      const mark = b.createSpan(width ? 'lmp-tbar-fill' : 'lmp-tbar-dot');
      if (width) mark.style.width = `${Math.max(width - 1, 3)}px`;
      b.createSpan({ cls: 'lmp-tbar-text', text: label });
      b.addEventListener('click', () => (e === focus ? openCard(e.path) : renderTimeBar(el, cards, { ...opts, focus: e })));
    });
    fits.push((at) => {
      const seen = rows.filter((_, i) => items[i].right > at + SLIVER && items[i].left < at + wide - SLIVER);
      area.style.height = `${(Math.max(0, ...seen) + 1) * ROW}px`;
    });
  }
  const fit = () => fits.forEach((f) => f(box.scrollLeft));
  box.scrollLeft = start;
  fit();
  box.addEventListener('scroll', fit, { passive: true });
}

/** The dated card that gives the time of a SCRABB card: itself, or one linked to it (with its name, then events, then the shortest). */
function focusOfCard(e, linked) {
  if (onTimeline(e)) return e;
  const about = (x) => +scrabbFold(x.name).includes(scrabbFold(e.name));
  return linked.filter(onTimeline).sort((a, b) => about(b) - about(a) || (a.tipo === 'persona') - (b.tipo === 'persona') || span(a) - span(b) || a.anno - b.anno)[0] || null;
}

export { focusOf, focusOfCard, named, packRows, renderTimeBar };
