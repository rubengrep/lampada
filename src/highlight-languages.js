import { Modal, Notice, Setting } from 'obsidian';
import { baseLang } from './constants.js';
import { langName } from './ui.js';
import { t } from './i18n.js';
import { openRouter } from './study.js';
import { alignSentences, newGuid } from './text.js';

/*
 * Copies the highlights of a chapter or an article into another language. Verse and paragraph are the same in all
 * languages (^pN as in JW Library®); the words change. Two ways to find them:
 * - fast: matched sentences (alignSentences) and, within the sentence, anchor points equal in the two languages (names, numbers, quotation marks)
 *   with the words in proportion between one and the next;
 * - with AI: one request for the whole chapter or article; the text it answers with is searched word by word in the text
 *   of the other language (if it isn't there, the fast way is used: an AI mistake never reaches the highlights).
 * Texts: for each verse or paragraph the parts [{ w, s }] counted as in the reader (w = word, the rest is space or punctuation).
 */

const wordsOf = (parts) => parts.filter((p) => p.w).map((p) => p.s);
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const END = /^[.?!…]$/;
const CLOSE = /^[”’»)\]"']$/;
// Marks that count as anchor points when there is only one in the sentence.
const MARKS = /^[“”«»():;]$/;

/** Sentences of a list of words: [[start, end)…]. */
function sentences(words) {
  const out = [];
  let a = 0;
  for (let i = 0; i < words.length; i++) {
    if (!END.test(words[i])) continue;
    let j = i + 1;
    while (j < words.length && CLOSE.test(words[j])) j++;
    // The reference after the full stop («… repurchaser.” (Ruth 3:9)», as English writes it) stays with its sentence.
    const k = words[j] === '(' ? words.indexOf(')', j) : -1;
    if (k > j && k - j <= 12 && words.slice(j, k).some((x) => /\d/.test(x))) j = k + 1;
    out.push([a, j]);
    a = j;
    i = j - 1;
  }
  if (a < words.length) out.push([a, words.length]);
  return out;
}

/** Matched stretches: [[from, to) here, [from, to) there]…], sentence by sentence; a single stretch if the sentences don't match up. */
function spans(src, dst) {
  const A = sentences(src);
  const B = sentences(dst);
  const len = (w, [a, b]) => w.slice(a, b).join(' ').length;
  const beads = A.length && B.length && alignSentences(A.map((x) => len(src, x)), B.map((x) => len(dst, x)));
  if (!beads) return [[[0, src.length], [0, dst.length]]];
  return beads.map(([a0, a1, b0, b1]) => [[A[a0][0], A[a1 - 1][1]], [B[b0][0], B[b1 - 1][1]]]);
}

/** Anchor points of a stretch: boundaries (here, there) of the equal words that appear only once on both sides. */
function anchors(src, dst, [sa, sb], [da, db]) {
  const once = (w, a, b) => {
    const n = new Map();
    for (let i = a; i < b; i++) {
      const k = fold(w[i]);
      if (k.length >= 3 || /\d/.test(k) || MARKS.test(k)) n.set(k, n.has(k) ? -1 : i);
    }
    return n;
  };
  const x = once(src, sa, sb);
  const y = once(dst, da, db);
  const pairs = [...x].filter(([k, i]) => i >= 0 && y.get(k) >= 0).map(([k, i]) => [i, y.get(k)]).sort((p, q) => p[0] - q[0]);
  const out = [[sa, da]];
  for (const [i, j] of pairs) if (j >= out[out.length - 1][1] && i >= out[out.length - 1][0]) out.push([i, j], [i + 1, j + 1]);
  out.push([sb, db]);
  return out;
}

/**
 * Word ranges { s, e } (e = -1: to the end) of a text → the same ranges in the translation, the fast way.
 * src, dst: the words. Returns { s, e } or null if there is no text on the other side.
 */
function mapRange(src, dst, { s, e }) {
  if (!src.length || !dst.length) return null;
  const sp = spans(src, dst);
  const at = (pos) => {
    const bead = sp.find(([[a, b]]) => pos >= a && pos <= b) || sp[sp.length - 1];
    const pts = anchors(src, dst, bead[0], bead[1]);
    let k = 0;
    while (k < pts.length - 2 && pts[k + 1][0] <= pos) k++;
    const [[x0, y0], [x1, y1]] = [pts[k], pts[k + 1]];
    return x1 === x0 ? y0 : y0 + ((pos - x0) * (y1 - y0)) / (x1 - x0);
  };
  const last = dst.length - 1;
  const ns = Math.min(last, Math.max(0, Math.round(at(s))));
  if (e < 0) return { s: ns, e: -1 };
  const ne = Math.min(last, Math.max(ns, Math.round(at(Math.min(e, src.length - 1) + 1)) - 1));
  return { s: ns, e: ne };
}

/** Where the words of `quote` are among `words` (ignoring case and accents): { s, e }, the closest to `near`. */
function findWords(words, quote, near) {
  const q = quote.map(fold);
  const w = words.map(fold);
  let best = null;
  for (let i = 0; i + q.length <= w.length; i++)
    if (q.every((x, k) => w[i + k] === x) && (!best || Math.abs(i - near) < Math.abs(best.s - near))) best = { s: i, e: i + q.length - 1 };
  return q.length ? best : null;
}

/** Text with the highlighted parts marked ⟦n⟧…⟦/n⟧, for the AI. */
function marked(parts, items) {
  const last = wordsOf(parts).length - 1;
  let n = 0;
  let out = '';
  for (const p of parts) {
    if (p.w) for (const it of items) if (it.r.s === n) out += `⟦${it.id}⟧`;
    out += p.s;
    if (p.w) {
      for (const it of items) if (it.r.e === n || (it.r.e < 0 && n === last)) out += `⟦/${it.id}⟧`;
      n++;
    }
  }
  return out;
}

const AI_SYSTEM = `Allinei due traduzioni dello stesso testo. Nel TESTO DI PARTENZA alcune parti sono tra ⟦n⟧ e ⟦/n⟧. Per ognuna trova nel TESTO DI ARRIVO le parole che la traducono.
Rispondi solo con un oggetto JSON: { "n": "parole copiate dal testo di arrivo, identiche, senza cambiare niente" }. Se una parte non ha corrispondenza, null.`;

/** With AI: { id: [words] } for the items { id, v, r }. src, dst: Map(v → parts). */
async function aiQuotes(plugin, items, src, dst, toName) {
  const byV = new Map();
  for (const it of items) (byV.get(it.v) || byV.set(it.v, []).get(it.v)).push(it);
  const user = [...byV].map(([v, its]) => `### ${v}\nTESTO DI PARTENZA: ${marked(src.get(v), its)}\nTESTO DI ARRIVO (${toName}): ${dst.get(v).map((p) => p.s).join('')}`).join('\n\n');
  const json = await openRouter(plugin, { messages: [{ role: 'system', content: AI_SYSTEM }, { role: 'user', content: user }] });
  const text = (json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || '';
  const m = /\{[\s\S]*\}/.exec(text);
  const out = {};
  if (!m) return out;
  let obj = {};
  try {
    obj = JSON.parse(m[0]);
  } catch (e) {
    return out;
  }
  for (const [id, q] of Object.entries(obj)) if (typeof q === 'string') out[id] = q.match(/[\p{L}\p{N}]+(?:[:.\-–’'][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu) || [];
  return out;
}

/**
 * Copy: for each highlight in `marks`, a new one in language `to`, with the same colour. Skips the parts where in
 * that language there is already a highlight. → { added, skipped, approx }.
 * where: { b, c } or { doc }; source(): Map(v → parts) here; target(to): Map(v → parts) there, or null.
 */
async function copyMarks(plugin, { marks, where, source, target }, to, useAi) {
  const [src, dst] = await Promise.all([source(), target(to)]);
  if (!dst) throw new Error(t('This text isn’t available in {language}.', { language: langName(to) }));
  const base = baseLang(plugin.settings);
  const here = (m) => (m.lang || base) === to && (where.doc ? m.doc === where.doc : m.b === where.b && m.c === where.c);
  const have = plugin.marks.filter(here);
  const busy = (v, r) => have.some((m) => m.ranges.some((x) => x.v === v && (x.e < 0 || r.s <= x.e) && (r.e < 0 || x.s <= r.e)));
  const items = [];
  for (const m of marks) for (const r of m.ranges) if (src.get(r.v) && dst.get(r.v) && wordsOf(dst.get(r.v)).length) items.push({ id: String(items.length + 1), m, v: r.v, r });
  // The other language has only a part of the text (an extract): nothing to copy, and we say so.
  if (!items.length) throw new Error(t('In {language} only part of this text is here, without the parts you highlighted.', { language: langName(to) }));
  const quotes = useAi && items.length ? await aiQuotes(plugin, items, src, dst, langName(to)) : {};
  let skipped = 0;
  let approx = 0;
  const out = new Map();
  for (const it of items) {
    const a = wordsOf(src.get(it.v));
    const b = wordsOf(dst.get(it.v));
    const fast = mapRange(a, b, it.r);
    const exact = quotes[it.id] && findWords(b, quotes[it.id], fast.s);
    if (useAi && !exact) approx++;
    const r = { v: it.v, ...(exact || fast) };
    if (busy(it.v, r)) {
      skipped++;
      continue;
    }
    (out.get(it.m) || out.set(it.m, []).get(it.m)).push(r);
  }
  for (const [m, ranges] of out)
    plugin.marks.push({ id: newGuid(), ...where, ...(to === base ? {} : { lang: to }), color: m.color, ranges, src: 'local', mod: true, t: Date.now() });
  if (out.size) {
    plugin.rebuildMarkIndex();
    plugin.requestSave(true);
  }
  return { added: out.size, skipped, approx };
}

/** The window: language and mode. ctx: { marks, where, source, target, langs, label }. */
class CopyMarksModal extends Modal {
  constructor(plugin, ctx) {
    super(plugin.app);
    this.plugin = plugin;
    this.ctx = ctx;
  }

  onOpen() {
    const { plugin, ctx } = this;
    const el = this.contentEl;
    el.addClass('lmp-copy-marks');
    this.titleEl.setText(t('Copy highlights to another language'));
    el.createEl('p', { text: t('{n} highlights {where}. In the other language you’ll find them with the same color, also in the JW Library® backup.', { n: ctx.marks.length, where: ctx.label }) });
    let to = ctx.langs[0];
    new Setting(el).setName(t('Language')).addDropdown((d) => {
      for (const code of ctx.langs) d.addOption(code, langName(code));
      d.setValue(to).onChange((v) => (to = v));
    });
    const hasAi = !!(plugin.settings.openrouterKey || '').trim();
    let ai = false;
    const box = el.createDiv('lmp-copy-modes');
    const mode = (value, title, desc, disabled) => {
      const row = box.createEl('label', { cls: `lmp-copy-mode${disabled ? ' is-disabled' : ''}` });
      const input = row.createEl('input', { attr: { type: 'radio', name: 'lmp-copy-mode' } });
      input.checked = value === ai;
      input.disabled = disabled;
      input.addEventListener('change', () => (ai = value));
      const txt = row.createDiv();
      txt.createDiv({ cls: 'lmp-copy-mode-title', text: title });
      txt.createDiv({ cls: 'lmp-copy-mode-desc', text: desc });
    };
    mode(false, t('Fast'), t('Statistical sentence-by-sentence alignment (Gale–Church) with lexical anchors shared by both languages (names, numbers, quotes) and word interpolation between anchors. On-device, instant, offline.'), false);
    mode(true, t('Precise, with AI'), hasAi ? t('Semantic alignment with a language model: matches words by meaning even when the translation changes order and structure. Every result is verified against the target text; if it doesn’t match, statistical alignment is used. A single request for the whole text, with the model chosen in settings.') : t('Needs an OpenRouter key: Settings → Lampada → Artificial intelligence.'), !hasAi);
    const btns = el.createDiv('modal-button-container');
    btns.createEl('button', { text: t('Cancel') }).addEventListener('click', () => this.close());
    const go = btns.createEl('button', { cls: 'mod-cta', text: t('Copy') });
    go.addEventListener('click', async () => {
      go.disabled = true;
      go.setText(ai ? t('The AI is matching the words…') : t('Copying…'));
      try {
        const r = await copyMarks(plugin, ctx, to, ai);
        const parts = [t('Copied {n} highlights to {language}.', { n: r.added, language: langName(to) })];
        if (r.skipped) parts.push(t('{n} were already there.', { n: r.skipped }));
        if (r.approx) parts.push(t('{n} approximate (the AI didn’t find the words).', { n: r.approx }));
        new Notice(parts.join(' '), 6000);
        this.close();
      } catch (e) {
        new Notice(e.message || String(e));
        go.disabled = false;
        go.setText(t('Copy'));
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { CopyMarksModal, copyMarks, findWords, mapRange, sentences };
