import { Modal, Notice, Setting } from 'obsidian';
import { baseLang } from './costanti.js';
import { langName } from './ui.js';
import { t } from './lingua.js';
import { openRouter } from './studio.js';
import { alignSentences, newGuid } from './testo.js';

/*
 * Copia le evidenziazioni di un capitolo o di un articolo in un'altra lingua. Versetto e paragrafo sono gli stessi in tutte
 * le lingue (^pN come in JW Library®); cambiano le parole. Due modi di trovarle:
 * - veloce: frasi abbinate (alignSentences) e, dentro la frase, punti fermi uguali nelle due lingue (nomi, numeri, virgolette)
 *   con le parole in proporzione tra l'uno e l'altro;
 * - con l'AI: una richiesta per tutto il capitolo o l'articolo; il testo che risponde si cerca parola per parola nel testo
 *   dell'altra lingua (se non c'è, si usa il modo veloce: un errore dell'AI non arriva mai alle evidenziazioni).
 * Testi: per ogni versetto o paragrafo le parti [{ w, s }] contate come nel lettore (w = parola, il resto è spazio o segno).
 */

const wordsOf = (parts) => parts.filter((p) => p.w).map((p) => p.s);
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const END = /^[.?!…]$/;
const CLOSE = /^[”’»)\]"']$/;
// Segni che valgono come punti fermi quando ce n'è uno solo nella frase.
const MARKS = /^[“”«»():;]$/;

/** Frasi di una lista di parole: [[inizio, fine)…]. */
function sentences(words) {
  const out = [];
  let a = 0;
  for (let i = 0; i < words.length; i++) {
    if (!END.test(words[i])) continue;
    let j = i + 1;
    while (j < words.length && CLOSE.test(words[j])) j++;
    // Il riferimento dopo il punto («… repurchaser.” (Ruth 3:9)», come scrive l'inglese) resta con la sua frase.
    const k = words[j] === '(' ? words.indexOf(')', j) : -1;
    if (k > j && k - j <= 12 && words.slice(j, k).some((x) => /\d/.test(x))) j = k + 1;
    out.push([a, j]);
    a = j;
    i = j - 1;
  }
  if (a < words.length) out.push([a, words.length]);
  return out;
}

/** Tratti abbinati: [[da, a) di qua, [da, a) di là]…], frase per frase; un tratto solo se le frasi non si abbinano. */
function spans(src, dst) {
  const A = sentences(src);
  const B = sentences(dst);
  const len = (w, [a, b]) => w.slice(a, b).join(' ').length;
  const beads = A.length && B.length && alignSentences(A.map((x) => len(src, x)), B.map((x) => len(dst, x)));
  if (!beads) return [[[0, src.length], [0, dst.length]]];
  return beads.map(([a0, a1, b0, b1]) => [[A[a0][0], A[a1 - 1][1]], [B[b0][0], B[b1 - 1][1]]]);
}

/** Punti fermi di un tratto: confini (di qua, di là) delle parole uguali che compaiono una volta sola da tutte e due le parti. */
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
 * Intervalli di parole { s, e } (e = -1: fino in fondo) di un testo → stessi intervalli nella traduzione, col modo veloce.
 * src, dst: le parole. Restituisce { s, e } o null se dall'altra parte non c'è testo.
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

/** Dove sono le parole di `quote` tra `words` (senza badare a maiuscole e accenti): { s, e }, la più vicina a `near`. */
function findWords(words, quote, near) {
  const q = quote.map(fold);
  const w = words.map(fold);
  let best = null;
  for (let i = 0; i + q.length <= w.length; i++)
    if (q.every((x, k) => w[i + k] === x) && (!best || Math.abs(i - near) < Math.abs(best.s - near))) best = { s: i, e: i + q.length - 1 };
  return q.length ? best : null;
}

/** Testo con le parti evidenziate segnate ⟦n⟧…⟦/n⟧, per l'AI. */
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

/** Con l'AI: { id: [parole] } per gli item { id, v, r }. src, dst: Map(v → parti). */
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
 * Copia: per ogni evidenziazione di `marks`, una nuova nella lingua `to`, con lo stesso colore. Salta le parti dove in
 * quella lingua c'è già un'evidenziazione. → { added, skipped, approx }.
 * where: { b, c } o { doc }; source(): Map(v → parti) di qua; target(to): Map(v → parti) di là, o null.
 */
async function copyMarks(plugin, { marks, where, source, target }, to, useAi) {
  const [src, dst] = await Promise.all([source(), target(to)]);
  if (!dst) throw new Error(t('Questo testo non c’è in {lingua}.', { lingua: langName(to) }));
  const base = baseLang(plugin.settings);
  const here = (m) => (m.lang || base) === to && (where.doc ? m.doc === where.doc : m.b === where.b && m.c === where.c);
  const have = plugin.marks.filter(here);
  const busy = (v, r) => have.some((m) => m.ranges.some((x) => x.v === v && (x.e < 0 || r.s <= x.e) && (r.e < 0 || x.s <= r.e)));
  const items = [];
  for (const m of marks) for (const r of m.ranges) if (src.get(r.v) && dst.get(r.v) && wordsOf(dst.get(r.v)).length) items.push({ id: String(items.length + 1), m, v: r.v, r });
  // L'altra lingua ha solo una parte del testo (un estratto): niente da copiare, e lo si dice.
  if (!items.length) throw new Error(t('In {lingua} qui c’è solo una parte del testo, senza i punti che hai evidenziato.', { lingua: langName(to) }));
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

/** La finestra: lingua e modo. ctx: { marks, where, source, target, langs, label }. */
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
    this.titleEl.setText(t('Copia le evidenziazioni in un’altra lingua'));
    el.createEl('p', { text: t('{n} evidenziazioni {dove}. Nell’altra lingua le trovi con lo stesso colore, anche nel backup per JW Library®.', { n: ctx.marks.length, dove: ctx.label }) });
    let to = ctx.langs[0];
    new Setting(el).setName(t('Lingua')).addDropdown((d) => {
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
    mode(false, t('Veloce'), t('Allineamento statistico frase per frase (metodo di Gale e Church) con ancore lessicali comuni alle due lingue (nomi, numeri, citazioni) e interpolazione delle parole tra un’ancora e l’altra. Sul dispositivo, istantaneo, senza rete.'), false);
    mode(true, t('Precisa, con l’AI'), hasAi ? t('Allineamento semantico con un modello linguistico: abbina le parole per significato anche quando la traduzione cambia ordine e struttura. Ogni risultato è verificato sul testo di arrivo; se non combacia, si usa l’allineamento statistico. Una sola richiesta per tutto il testo, col modello scelto nelle impostazioni.') : t('Serve la chiave di OpenRouter: Impostazioni → Lampada → Intelligenza artificiale.'), !hasAi);
    const btns = el.createDiv('modal-button-container');
    btns.createEl('button', { text: t('Annulla') }).addEventListener('click', () => this.close());
    const go = btns.createEl('button', { cls: 'mod-cta', text: t('Copia') });
    go.addEventListener('click', async () => {
      go.disabled = true;
      go.setText(ai ? t('L’AI sta abbinando le parole…') : t('Copio…'));
      try {
        const r = await copyMarks(plugin, ctx, to, ai);
        const parts = [t('Copiate {n} evidenziazioni in {lingua}.', { n: r.added, lingua: langName(to) })];
        if (r.skipped) parts.push(t('{n} c’erano già.', { n: r.skipped }));
        if (r.approx) parts.push(t('{n} approssimate (l’AI non ha trovato le parole).', { n: r.approx }));
        new Notice(parts.join(' '), 6000);
        this.close();
      } catch (e) {
        new Notice(e.message || String(e));
        go.disabled = false;
        go.setText(t('Copia'));
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { CopyMarksModal, copyMarks, findWords, mapRange, sentences };
