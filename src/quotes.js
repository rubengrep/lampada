/* Text of a quoted verse or paragraph (popups, panels, previews) with the user's highlights and, if there
 * are notes, an icon that shows them right below. The text of the open page does not go through here (applyMarks, applyDocMarks). */
import { setIcon } from 'obsidian';
import { t } from './i18n.js';
import { noteFreeText, parseNoteFile, splitJwTokens } from './text.js';

/**
 * Text split into pieces { s, c } (c = color or ''): words counted as in JW Library®, marks = highlights with
 * ranges { v, s, e } (e < 0: to the end); where they overlap the last one wins, as on the page.
 */
function markedParts(text, marks, v) {
  const ranges = marks.flatMap((m) => m.ranges.filter((r) => r.v === v).map((r) => ({ s: r.s, e: r.e < 0 ? Infinity : r.e, c: m.color })));
  const out = [];
  let n = 0;
  for (const p of splitJwTokens(text)) {
    let c = '';
    // space: colored only between two words of the same highlight
    for (const r of ranges) if (p.w ? n >= r.s && n <= r.e : n - 1 >= r.s && n - 1 < r.e) c = r.c;
    if (p.w) n++;
    const last = out[out.length - 1];
    if (last && last.c === c) last.s += p.s;
    else out.push({ s: p.s, c });
  }
  return out;
}

/** Writes the pieces into el, at most room characters (then "…"); returns how many are left. */
function appendParts(el, parts, room) {
  for (const { s, c } of parts) {
    if (room <= 0) break;
    const text = s.length > room ? `${s.slice(0, room).trimEnd()}…` : s;
    if (c) el.createSpan({ cls: 'lmp-hl', text, attr: { 'data-hl': c } });
    else el.appendText(text);
    room -= s.length;
  }
  return room;
}

/** Notes icon inside root: tapping it, their text opens at the bottom of root, without leaving the page. */
function noteButton(root, at, notes) {
  if (!notes.length) return;
  const b = createEl('button', {
    cls: 'clickable-icon lmp-cite-note',
    attr: { 'aria-expanded': 'false', 'aria-label': notes.length === 1 ? t('1 note') : t('{n} notes', { n: notes.length }) },
  });
  const color = (notes.find((n) => n.color) || {}).color;
  if (color) b.dataset.hl = color;
  setIcon(b, 'sticky-note');
  at.after(b);
  let box = null;
  b.addEventListener('keydown', (e) => e.stopPropagation()); // the surrounding box is often a button
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    b.setAttr('aria-expanded', String(!box));
    if (box) return box.remove(), (box = null);
    box = root.createDiv('lmp-cite-notes');
    box.addEventListener('click', (evt) => evt.stopPropagation());
    for (const n of notes) {
      const one = box.createDiv('lmp-cite-note-one');
      if (n.color) one.dataset.hl = n.color;
      if (n.title) one.createDiv({ cls: 'lmp-cite-note-title', text: n.title });
      if (n.text) one.createDiv({ cls: 'lmp-cite-note-text', text: n.text });
    }
  });
}

/** Color of the highlights on v, if there is only one: for notes imported without the link to theirs. */
function onlyColor(marks, v) {
  const colors = new Set(marks.filter((m) => m.ranges.some((r) => r.v === v)).map((m) => m.color));
  return colors.size === 1 ? [...colors][0] : '';
}

const asNote = (plugin, b, fallback) => ({
  title: b.title && b.title !== 'Nota' ? b.title : '',
  text: b.content || '',
  color: (b.mark && (plugin.marks.find((m) => m.id === b.mark) || {}).color) || fallback,
});

async function verseNotes(plugin, book, chapter, v) {
  const b = plugin.bible.byNum.get(book);
  const f = b && plugin.verseNoteFile(b, chapter, v);
  if (!f) return [];
  const { blocks, rest } = parseNoteFile(await plugin.app.vault.cachedRead(f));
  const free = noteFreeText(rest);
  return [...blocks.map((x) => asNote(plugin, x, onlyColor(plugin.marksFor(book, chapter), v))), ...(free ? [{ title: t('Notes##free'), text: free, color: '' }] : [])];
}

async function parNotes(plugin, doc, par) {
  const parOf = (n) => n.par || (n.mark && ((plugin.marks.find((m) => m.id === n.mark) || {}).ranges || [])[0]?.v) || null;
  return (await plugin.pubNotesFor(doc)).filter((n) => parOf(n) === par).map((n) => asNote(plugin, n, onlyColor(plugin.marksForDoc(doc), par)));
}

/**
 * Verses of an already read chapter (data) into el. max: characters (0 = all); notes: false = no icon (the notes are
 * already visible nearby). Returns false if there is no text.
 */
function fillVerses(plugin, el, data, { book, chapter }, verses, { max = 0, notes = true } = {}) {
  el.empty();
  const root = el.createSpan('lmp-cite-text');
  const marks = plugin.marksFor(book, chapter);
  let room = max || Infinity;
  let any = false;
  for (const v of verses) {
    const text = data ? plugin.bible.verseText(data, v) : '';
    if (!text || room <= 0) continue;
    if (any) root.appendText(' ');
    any = true;
    const one = root.createSpan();
    if (verses.length > 1) one.appendText(`${v} `);
    room = appendParts(one, markedParts(text, marks, v), room);
    if (notes) verseNotes(plugin, book, chapter, v).then((list) => noteButton(root, one, list)).catch(() => null);
  }
  return any;
}

/** Paragraph par of library document d into el (see fillVerses). Returns the whole text, '' if missing. */
async function fillPar(plugin, el, d, par, { max = 0 } = {}) {
  const text = (await plugin.library.paragraphText(d, par, true).catch(() => '')).replace(/`/g, ''); // video minutes are `00:14`
  if (!text) return '';
  el.empty();
  const root = el.createSpan('lmp-cite-text');
  const one = root.createSpan();
  appendParts(one, markedParts(text, plugin.marksForDoc(d.id), par), max || Infinity);
  parNotes(plugin, d.id, par).then((list) => noteButton(root, one, list)).catch(() => null);
  return text;
}

export { fillPar, fillVerses, markedParts };
