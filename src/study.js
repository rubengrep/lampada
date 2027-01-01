import { Menu, Modal, Notice, requestUrl, setIcon } from 'obsidian';
import { fillVerses } from './quotes.js';
import { fileMeta, mdFiles, readFile } from './file.js';
import { pubLangs, t, tLabel } from './i18n.js';
import { PAR_ABBR } from './content-languages.js';
import { codesFromJwUrl, norm, parseRefLinks, refFromCodes, stripFrontmatter } from './text.js';

/* ------------------------------------------------------------------ */
/* Study of a word, parallel accounts, comments with AI         */
/* ------------------------------------------------------------------ */

/** Lowercase without accents, a single apostrophe: one character stays one character (needed for highlighting). */
const fold = (s) => [...String(s)].map((c) => norm(c).replace(/[’‘`]/g, "'")[0] || c).join('');

/** "peccati" → stem "peccat" (finds peccato, peccatore…); short words and phrases stay whole. */
function wordKey(word) {
  const w = fold(String(word).replace(/[·ʹ]/g, '')).replace(/[^\p{L}\p{M}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return null;
  const stem = !w.includes(' ') && w.length > 4 ? w.replace(/[aeiou]+$/, '') : w;
  // The English Bible writes names with pronunciation marks ("Sa·marʹi·a"): they can be after any letter.
  const esc = [...stem].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[·ʹ]*');
  return { word: w, re: new RegExp(`(^|[^\\p{L}\\p{M}·])(${esc}${stem === w ? 'ʹ?' : '[\\p{L}\\p{M}·]*'})(?![\\p{L}\\p{M}·])`, 'gu') };
}

function matches(key, s) {
  key.re.lastIndex = 0;
  return key.re.test(fold(s));
}

/** Pieces of text with the words found: [{ s, hit }]. */
function highlightParts(key, text) {
  const f = fold(text);
  const out = [];
  let last = 0;
  key.re.lastIndex = 0;
  let m;
  while ((m = key.re.exec(f))) {
    const start = m.index + m[1].length;
    if (start > last) out.push({ s: text.slice(last, start) });
    out.push({ s: text.slice(start, start + m[2].length), hit: true });
    last = start + m[2].length;
  }
  if (last < text.length) out.push({ s: text.slice(last) });
  return out;
}

const cache = new WeakMap();
function memo(plugin, name, fn) {
  let c = cache.get(plugin);
  if (!c) cache.set(plugin, (c = {}));
  if (!c[name]) c[name] = fn().catch((e) => {
    delete c[name];
    throw e;
  });
  return c[name];
}

function filesIn(plugin, folder) {
  const prefix = `${plugin.bible.prefix}${folder}/`;
  return mdFiles(plugin.app, prefix);
}

/** Titles of the Glossary and Insight. */
function titleIndex(plugin) {
  return memo(plugin, 'titles', async () => {
    const out = {};
    // In hidden folders the frontmatter is not in memory: the title comes from the library index.
    await plugin.library.ensureLoaded().catch(() => null);
    const byFile = plugin.library.byFile;
    for (const [k, folder] of [['glossario', 'nwtstg'], ['perspicacia', 'it'], ['guida', 'rsg']]) {
      out[k] = filesIn(plugin, folder).map((file) => ({ file, title: fileMeta(plugin.app, file)?.frontmatter?.title || byFile?.get(file.basename)?.title || file.basename }));
    }
    return out;
  });
}

/** Bible study notes for the study: one entry per explained word ("**spirito** O “forza attiva”…"). */
function studyNoteIndex(plugin) {
  return memo(plugin, 'notes', async () => {
    const out = [];
    for (const file of filesIn(plugin, 'nwtsty/Approfondimenti')) {
      let code = null;
      for (const line of stripFrontmatter(await readFile(plugin.app, file)).split('\n')) {
        const v = /^\[[\d:,\s-]+\]\((jwlibrary:[^)]+)\)\s*\^p\d+\s*$/.exec(line);
        if (v) {
          code = codesFromJwUrl(v[1]);
          continue;
        }
        const n = /^\*\*(.+?)\*\*.*\^(p\d+)\s*$/.exec(line);
        if (n && code) out.push({ head: n[1].replace(/\\/g, ''), ref: refFromCodes(code[0]), file, id: n[2] });
      }
    }
    return out;
  });
}

/** First the identical title, then those starting with the word, then the others. */
const titleRank = (key, t) => (fold(t) === key.word ? 0 : fold(t).startsWith(key.word.slice(0, 4)) ? 1 : 2);
const bestTitles = (key, list) =>
  list.filter((x) => matches(key, x.title)).sort((a, b) => titleRank(key, a.title) - titleRank(key, b.title) || a.title.length - b.title.length);

/** First real line of text of an article, without links and paragraph codes. */
function leadText(md) {
  const lines = stripFrontmatter(md)
    .split('\n')
    .map((l) => l.replace(/\\([[\]()])/g, '$1').replace(/\s*\^[\w-]+\s*$/, '').replace(/!?\[\[[^\]|]*\|?([^\]]*)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').trim())
    .filter((l) => l && !/^(#|!|>|\||---)/.test(l));
  const t = lines.find((l) => l.length > 60) || lines[0] || '';
  return t.length > 240 ? `${t.slice(0, 240).replace(/\s+\S*$/, '')}…` : t;
}

/** Short definition for a long press on a word: the Glossary entry, otherwise Insight (close titles only). */
async function quickDefinition(plugin, word) {
  const key = wordKey(word);
  if (!key || key.word.includes(' ') || key.word.length < 3) return null;
  const titles = await titleIndex(plugin);
  for (const [k, source] of [['glossario', 'Glossario'], ['perspicacia', 'Perspicacia']]) {
    const hit = bestTitles(key, titles[k]).find((x) => titleRank(key, x.title) < 2);
    if (hit) return { title: hit.title, source, file: hit.file, text: leadText(await readFile(plugin.app, hit.file)) };
  }
  return null;
}

async function wordStudy(plugin, word) {
  const key = wordKey(word);
  if (!key) return null;
  const [titles, notes] = await Promise.all([titleIndex(plugin), studyNoteIndex(plugin)]);
  const byTitle = (list, max) => bestTitles(key, list).slice(0, max);
  return {
    key,
    glossario: byTitle(titles.glossario, 4),
    perspicacia: byTitle(titles.perspicacia, 12),
    guida: byTitle(titles.guida || [], 6),
    notes: notes.filter((n) => matches(key, n.head)).sort((a, b) => a.ref.book - b.ref.book || a.ref.chapter - b.ref.chapter || (a.ref.verse || 0) - (b.ref.verse || 0)),
  };
}

/**
 * Research Guide entry → { groups: [{ title, items: [{ title, file, par, url, cite }] }] }.
 * Topics = lines in bold (those with ^pN go under the last one without: «Aiuto dagli altri · Anziani»);
 * «Vedi:» = group of the cross-references to other entries. Reference = [[file#^pN|title]] or [title](url), then _quotation_.
 */
function parseGuide(md) {
  const groups = [];
  let top = '';
  let group = null;
  let last = null;
  for (const raw of stripFrontmatter(md).split('\n')) {
    const line = raw.replace(/\s*\^p\d+\s*$/, '').trim();
    if (!line || line.startsWith('# ')) continue;
    const head = /^\*\*(.+)\*\*$/.exec(line);
    if (head || /^Vedi( anche)?:$/i.test(line)) {
      const title = head ? head[1] : line.replace(/:$/, '');
      if (head && !/\^p\d+\s*$/.test(raw)) top = title;
      group = { title: head && top && top !== title ? `${top} · ${title}` : title, items: [] };
      groups.push(group);
      last = null;
      continue;
    }
    const cite = /^_(.+)_$/.exec(line);
    if (cite && last) {
      last.cite = cite[1];
      continue;
    }
    const wiki = /^\[\[([^\]|#]+)(?:#\^p(\d+))?(?:\|([^\]]*))?\]\]$/.exec(line);
    const ext = !wiki && /^\[([^\]]+)\]\((https?:[^)]+)\)$/.exec(line);
    if (!wiki && !ext) continue;
    if (!group) groups.push((group = { title: '', items: [] }));
    last = wiki ? { title: wiki[3] || wiki[1], file: wiki[1].trim(), par: wiki[2] ? +wiki[2] : 0 } : { title: ext[1], url: ext[2] };
    group.items.push(last);
  }
  return { groups: groups.filter((g) => g.items.length) };
}

/** Numbers of the paragraphs of real text: no titles, pictures, captions or short lines. */
const bodyPars = (md) => [...stripFrontmatter(String(md)).matchAll(/^(?![#!>|]).{60,}\s\^p(\d+)\s*$/gm)].map((m) => +m[1]);

/**
 * Paragraphs (^pN) of a Research Guide reference: the numbers of the citation («parr. 18-21», «par. 15», «parr. 4, 6»)
 * searched in the document (lines starting with <sup>number</sup>). Insight has no numbers: as many paragraphs from the one in
 * the link (from the first, without a link, if the citation starts at 1). Otherwise only the one in the link. At most 40.
 */
function guidePars(md, cite, anchor) {
  const want = new Set();
  const m = new RegExp(`${PAR_ABBR}\\s*([\\d,\\s-]+)`).exec(cite || '');
  for (const part of m ? m[1].split(',') : []) {
    const [a, b] = part.split('-').map((x) => parseInt(x, 10));
    for (let n = a; n <= (b || a) && want.size < 40; n++) want.add(n);
  }
  const out = [];
  if (want.size)
    for (const l of String(md).split('\n')) {
      const p = /^(?:\*\*)?<sup>(\d+)<\/sup>.*\^p(\d+)\s*$/.exec(l);
      if (p && want.has(+p[1])) out.push(+p[2]);
    }
  if (!out.length && want.size && (anchor || want.has(1))) {
    const body = bodyPars(md);
    const at = anchor ? body.indexOf(anchor) : 0;
    const first = Math.min(...want);
    let n = 0;
    while (want.has(first + n)) n++;
    if (at >= 0) out.push(...body.slice(at, at + n));
  }
  if (!out.length && anchor) out.push(anchor);
  return out;
}

/**
 * Research Guide page of a Bible book → references of a verse, in the order of the Guide: [{ title, file, par, url, cite }].
 * Each verse is a line with only its link; the references follow. code = "01003015".
 */
function guideVerse(md, code) {
  const out = [];
  let on = false;
  let lines = [];
  const close = () => {
    if (on) out.push(...parseGuide(lines.join('\n')).groups.flatMap((g) => g.items));
    lines = [];
  };
  for (const line of stripFrontmatter(md).split('\n')) {
    const head = /^\[[^\]]+\]\((jwlibrary:[^)]+)\)\s*\^p\d+\s*$/.exec(line);
    if (!head) {
      if (on) lines.push(line);
      continue;
    }
    close();
    const [a, b] = codesFromJwUrl(head[1]) || [];
    on = +code >= +a && +code <= +(b || a);
  }
  close();
  return out;
}

/** The Guide has one page per Bible book, with the same document number in every language: Genesis 1200029010 … Revelation 1200029075. */
const guideBookId = (book) => String(1200029009 + book);

/** How much text a reference covers, about in paragraphs: "parr. 6-33" = 28; "pp. 14-19" = 6 pages; a whole article or chapter = 20. */
function guideSize({ cite, par }) {
  const span = (list) => list.split(',').reduce((n, x) => {
    const [a, b] = x.split('-').map((y) => parseInt(y, 10));
    return n + (a ? Math.max((b || a) - a, 0) + 1 : 0);
  }, 0);
  const pars = new RegExp(`${PAR_ABBR}\\s*([\\d,\\s-]+)`).exec(cite || '');
  if (pars) return span(pars[1]);
  const pages = /(\d+-\d+)$/.exec(cite || '');
  return pages ? span(pages[1]) * 5 : par ? 4 : 20;
}

const GUIDE_BROAD = 12; // paragraphs from which a reference is a study of its own
const GUIDE_FEW = 6;
const GUIDE_FIRST = ['perspicacia', 'torre-di-guardia', 'libri', 'opuscoli'];

/**
 * References of a verse → the same with `cat`, `broad`, in the order to show. Up to six: the order of the Guide. More: the
 * first six are the widest studies, taken in turn from each type of publication; then the others by type. Periodicals from the latest.
 */
function guideOrder(items, catOf, dateOf) {
  const all = items.map((x) => ({ ...x, cat: catOf(x), size: guideSize(x) })).map((x) => ({ ...x, broad: x.size >= GUIDE_BROAD }));
  if (all.length <= GUIDE_FEW) return all;
  const rank = (c) => GUIDE_FIRST.indexOf(c) + 1 || 99;
  const cats = [...new Set(all.map((x) => x.cat))].sort((a, b) => rank(a) - rank(b));
  const by = cats.map((c) => all.filter((x) => x.cat === c).sort((a, b) => b.broad - a.broad || String(dateOf(b) || '').localeCompare(String(dateOf(a) || '')) || b.size - a.size));
  const top = [];
  for (const broad of [true, false])
    for (let i = 0; top.length < GUIDE_FEW && i < all.length; i++)
      for (const l of by) {
        const x = l.filter((y) => y.broad === broad)[i];
        if (x && top.length < GUIDE_FEW) top.push(x);
      }
  return [...top, ...by.flat().filter((x) => !top.includes(x))];
}

/* ---------------- parallel accounts (appendix A7) ---------------- */

const GOSPELS = [40, 41, 42, 43];

/**
 * Events of Jesus' life from the A7 tables of the study Bible: place, event and four cells
 * (Matthew, Mark, Luke, John; `last` = last verse, also when it is in another chapter). Empty cells are lines with a single non-breaking space.
 */
function parallelEvents(plugin) {
  return memo(plugin, 'parallels', async () => {
    const files = filesIn(plugin, 'nwtsty/Appendici')
      .filter((f) => /^nwtsty_a7-/.test(f.basename))
      .sort((a, b) => a.basename.localeCompare(b.basename));
    const events = [];
    for (const file of files) {
      const items = [];
      for (const raw of stripFrontmatter(await readFile(plugin.app, file)).split('\n')) {
        const t = raw.replace(/\s*\^p\d+\s*$/, '');
        if (/^ \s*$/.test(t)) items.push({ cell: [] });
        else if (/^\[.*bible=/.test(t.trim())) {
          const refs = [];
          for (const m of t.matchAll(/\(jwlibrary:[^)]*bible=(\d+)(?:-(\d+))?\)/g)) refs.push({ ...refFromCodes(m[1], m[2]), last: +(m[2] || m[1]).slice(5) });
          items.push({ cell: refs });
        } else if (t.trim()) items.push({ text: t.trim() });
      }
      let place = '';
      for (let i = 0; i < items.length; i++) {
        const x = items[i];
        if (!x.text) continue;
        const cells = items.slice(i + 1, i + 5);
        if (cells.length === 4 && cells.every((c) => c.cell)) {
          const prev = items[i - 1];
          if (prev && prev.text && !/^\*\*/.test(prev.text)) place = prev.text;
          events.push({ title: x.text, place, refs: cells.map((c) => c.cell) });
          i += 4;
        }
      }
    }
    return events;
  });
}

/** Events that begin in this chapter of the Gospel: verse → events. */
async function parallelsInChapter(plugin, book, chapter) {
  const col = GOSPELS.indexOf(book);
  if (col < 0) return new Map();
  const out = new Map();
  for (const e of await parallelEvents(plugin)) {
    const others = e.refs.filter((r, i) => i !== col && r.length).length;
    if (!others) continue;
    for (const r of e.refs[col]) {
      if (r.chapter !== chapter) continue;
      const v = r.verse || 1;
      if (!out.has(v)) out.set(v, []);
      out.get(v).push(e);
    }
  }
  return out;
}

class ParallelModal extends Modal {
  constructor(plugin, event, currentBook) {
    super(plugin.app);
    this.plugin = plugin;
    this.event = event;
    this.currentBook = currentBook;
  }

  async onOpen() {
    const { contentEl, modalEl } = this;
    const bible = this.plugin.bible;
    modalEl.addClass('lmp-par-modal');
    this.titleEl.setText(this.event.title);
    if (this.event.place) contentEl.createDiv({ cls: 'lmp-par-place', text: this.event.place });
    const grid = contentEl.createDiv('lmp-par-grid');
    this.event.refs.forEach((refs, i) => {
      if (!refs.length) return;
      const col = grid.createDiv('lmp-par-col');
      if (GOSPELS[i] === this.currentBook) col.addClass('is-current');
      for (const ref of refs) {
        const head = col.createEl('button', { cls: 'lmp-par-head', text: bible.refLabel(ref), attr: { 'aria-label': t('Open in the Bible') } });
        head.addEventListener('click', () => {
          this.close();
          this.plugin.openReader(ref);
        });
        const body = col.createDiv('lmp-par-text');
        bible
          .getChapter(ref.book, ref.chapter)
          .then((data) => {
            const list = ref.verse ? bible.versesOf(ref) : [...data.verseLines.keys()];
            for (const v of list) {
              const p = body.createDiv('lmp-par-verse');
              p.createSpan({ cls: 'lmp-par-vnum', text: String(v) });
              p.appendText(' ');
              fillVerses(this.plugin, p.createSpan(), data, ref, [v]);
            }
          })
          .catch(() => body.setText(t('Text not found.')));
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ---------------- AI (OpenRouter) ---------------- */

const AI_DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';

/** Short, stable code of a text (to keep requests about the same article on the same provider). */
function textKey(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** A request to OpenRouter with `body` (messages, tools…); the model is the one in the settings. → JSON response */
async function openRouter(plugin, body) {
  const key = (plugin.settings.openrouterKey || '').trim();
  if (!key) throw new Error(t('The OpenRouter key is missing: Settings → Lampada → AI.'));
  const res = await requestUrl({
    url: 'https://openrouter.ai/api/v1/chat/completions',
    method: 'POST',
    contentType: 'application/json',
    throw: false,
    headers: { Authorization: `Bearer ${key}`, 'X-Title': 'Lampada' },
    body: JSON.stringify({ model: (plugin.settings.aiModel || '').trim() || AI_DEFAULT_MODEL, ...body }),
  });
  let json = null;
  try {
    json = res.json;
  } catch (e) {
    /* non-JSON response */
  }
  const msg = (json && json.error && json.error.message) || t('OpenRouter replied {status}', { status: res.status });
  if (res.status === 401) throw new Error(t('Invalid OpenRouter key ({msg})', { msg }));
  if (res.status === 402) throw new Error(t('OpenRouter credit used up ({msg})', { msg }));
  if (res.status >= 400 || !json) throw new Error(msg);
  const u = json.usage || {};
  const det = u.prompt_tokens_details || {};
  if (u.prompt_tokens) console.debug(`[lampada] AI: ${u.prompt_tokens} token in ingresso, ${det.cached_tokens || 0} letti dalla cache, ${det.cache_write_tokens || 0} scritti in cache`);
  return json;
}

/**
 * A request to OpenRouter (OpenAI-compatible API). Obsidian's requestUrl also works on iPad and phone,
 * where fetch to another domain would be blocked.
 * `user` is a text or a list of parts { text, cache }: the parts with `cache` (the article, the same for all questions)
 * stay cached for one hour by Anthropic. Questions after the first reread the article at about 5% of the price and
 * answer sooner. `session_id` makes the requests reach the same provider, where the cache is.
 */
async function aiChat(plugin, system, user) {
  const json = await openRouter(plugin, {
    messages: [
      { role: 'system', content: withUserStyle(plugin, system) },
      {
        role: 'user',
        content: Array.isArray(user)
          ? user.map((p) => (p.cache ? { type: 'text', text: p.text, cache_control: { type: 'ephemeral', ttl: '1h' } } : { type: 'text', text: p.text }))
          : user,
      },
    ],
    ...(Array.isArray(user) && user.some((p) => p.cache) ? { session_id: `lmp-${textKey(user.filter((p) => p.cache).map((p) => p.text).join(''))}` } : {}),
  });
  const text = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
  if (!text) throw new Error(t('Empty reply from the model'));
  return text;
}

/** Personal instructions (Settings → AI) at the end of the system prompt. */
function withUserStyle(plugin, system) {
  const own = String(plugin.settings.aiInstructions || '').trim();
  return own ? `${system}\n\n${t('USER’S INSTRUCTIONS (they apply to the style; they don’t change the reply format or how sources are used):')}\n${own}` : system;
}

/* ---------------- ideas for the comment ---------------- */

const DEFAULT_PRESETS = `Commento breve: un commento breve e diretto che risponde alla domanda.
Su una scrittura: un commento che mostra come una delle scritture citate risponde alla domanda.
Dettaglio in più: un commento con un dettaglio che arricchisce, preso dalle note di studio, dai riferimenti o dalle pubblicazioni che citano le scritture.
Applicazione pratica: un commento su come mettere in pratica il punto del paragrafo nella vita di tutti i giorni.
Esempio biblico: un commento con un esempio o un personaggio biblico che illustra il punto, preso dalle fonti.`;

/** Quick prompts: list [{ name, prompt }] from the settings, or text "Name: instruction" per line; empty = defaults. */
function parsePresets(text) {
  if (Array.isArray(text) && text.length) return text.map((p) => ({ name: String(p.name || '').trim(), prompt: String(p.prompt || '').trim() || String(p.name || '').trim() })).filter((p) => p.name);
  return ((typeof text === 'string' && text.trim()) || tLabel(DEFAULT_PRESETS))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(':');
      return i > 0 ? { name: l.slice(0, i).trim(), prompt: l.slice(i + 1).trim() } : { name: l, prompt: l };
    });
}

/** Markdown of the publications → plain text. */
function plain(md) {
  return String(md || '')
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s*\^p\d+[ \t]*$/gm, '')
    .replace(/\\([\\`*_\[\]().!-])/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/^\s*(?:#+|[-*])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Numbered sources (F1, F2…) to give to the model: text, label to show and where to take you if you tap it.
 * ponytail: fixed character cap; beyond it the less close sources are left out (the "Citato in" ones drop first).
 */
class SourceList {
  constructor(budget = 60000) {
    this.items = [];
    this.chars = 0;
    this.budget = budget;
    this.skipped = 0;
    this.seen = new Map();
  }

  add(label, text, target) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    const key = `${label}\n${text}`;
    if (this.seen.has(key)) return this.seen.get(key);
    if (this.chars + text.length > this.budget) {
      this.skipped++;
      return null;
    }
    this.chars += text.length;
    const id = `F${this.items.length + 1}`;
    this.items.push({ id, label, text, target });
    this.seen.set(key, id);
    return id;
  }
}

/** Words (the first 6 letters of those at least 5 long: «proteggerà» and «protezione» count as the same). */
const stems = (s) => new Set((String(s).toLowerCase().match(/\p{L}{5,}/gu) || []).map((w) => w.slice(0, 6)));

/**
 * The sources closest to `about` (the paragraph or verses being discussed) first: how many words they share.
 * Without `about` they stay in the order they are in.
 * ponytail: shared words, no embeddings; enough to discard the «Citato in» ones unrelated to the paragraph.
 */
function byRelevance(about, items) {
  if (!about) return items;
  const want = stems(about);
  const score = (x) => {
    const w = stems(x.text);
    let n = 0;
    for (const k of w) if (want.has(k)) n++;
    return n / Math.sqrt(w.size || 1);
  };
  return items.map((x) => [score(x), x]).sort((a, b) => b[0] - a[0]).map((p) => p[1]);
}

/**
 * For the cited scriptures: text of each verse, study notes, footnotes, then the marginal references (study
 * Bible and Reference Bible, with the text) and the paragraphs of the publications in "Citato in": of these two only
 * those closest to `about` (at most `maxMargin` and `maxCites`). Sending them all (hundreds) drowned the paragraph: the
 * model answered almost the same for every paragraph.
 * `citesFirst`: the "Citato in" ones before the marginal references (if the sources exceed the cap, the latter drop).
 */
async function addScriptureSources(plugin, refs, list, skipFile, { maxVerses = 40, citesFirst = false, about = '', maxMargin = 12, maxCites = 8 } = {}) {
  const bible = plugin.bible;
  const verses = [];
  for (const ref of refs)
    for (const v of bible.versesOf(ref))
      if (verses.length < maxVerses && !verses.some((x) => x.book === ref.book && x.chapter === ref.chapter && x.verse === v)) verses.push({ book: ref.book, chapter: ref.chapter, verse: v });
  const details = await Promise.all(
    verses.map(async (r) => {
      const book = bible.byNum.get(r.book);
      const [data, det, rbi] = await Promise.all([
        bible.getChapter(r.book, r.chapter).catch(() => null),
        book ? bible.getVerseDetails(book, r.chapter, r.verse).catch(() => null) : null,
        plugin.rbi8Verse ? plugin.rbi8Verse(r.book, r.chapter, r.verse).catch(() => null) : null,
      ]);
      return { r, label: bible.refLabel(r), text: data ? bible.verseText(data, r.verse) : '', sections: (det && det.sections) || [], src: det && det.file ? det.file.path : '', rbi };
    })
  );
  const sec = (d, t) => (d.sections.find((s) => s.title === t) || {}).body || '';

  // 1. verses, study notes, footnotes
  for (const d of details) {
    list.add(d.label, d.text, { verse: d.r });
    const study = sec(d, 'Approfondimenti');
    const embeds = [...study.matchAll(/!\[\[([^\]#|]+)#\^([^\]|]+)/g)];
    for (const m of embeds) {
      const b = await bible.getBlock(m[1], m[2], d.src).catch(() => null);
      if (b) list.add(t('Study note on {ref}', { ref: d.label }), plain(b.md), { verse: d.r });
    }
    if (!embeds.length && study) list.add(t('Study note on {ref}', { ref: d.label }), plain(study), { verse: d.r });
    const fn = sec(d, 'Note in calce');
    if (fn) list.add(t('Footnotes on {ref}', { ref: d.label }), plain(fn), { verse: d.r });
    // Image captions ("*…*" under each image)
    for (const m of sec(d, 'Media').matchAll(/^\s*\*(.+)\*\s*$/gm)) list.add(t('Image on {ref}', { ref: d.label }), plain(m[1]), { verse: d.r });
  }

  // 2. marginal references, with their text
  const marginRefs = async () => {
    const found = [];
    const seen = new Set(details.map((d) => d.label));
    for (const d of details) {
      const more = parseRefLinks(sec(d, 'Riferimenti')).map((x) => x.ref || bible.refFromLinkpath(x.link));
      for (const [, , rr] of (d.rbi && d.rbi.r) || []) for (const [a, b] of rr) more.push(refFromCodes(a, b || undefined));
      for (const r2 of more) {
        if (!r2 || !r2.chapter || !r2.verse) continue;
        const lbl = bible.refLabel(r2);
        if (seen.has(lbl)) continue;
        seen.add(lbl);
        const p = await bible.previewRef(r2, lbl).catch(() => null);
        if (p && p.text) found.push({ label: t('Marginal reference of {ref}: {to}', { ref: d.label, to: lbl }), text: p.text, target: { verse: r2 } });
      }
    }
    for (const x of byRelevance(about, found).slice(0, maxMargin)) list.add(x.label, x.text, x.target);
  };

  // 3. "Citato in": the paragraph of the publication that cites the verse
  const citedIn = async () => {
    const pubs = await bible.docPublications().catch(() => new Map());
    const found = [];
    const seenCite = new Set();
    for (const d of details) {
      for (const line of sec(d, 'Citato in').split('\n')) {
        const head = /\[\[([^\]|#]+)(?:\|([^\]]*))?\]\]/.exec(line);
        if (!head) continue;
        const file = head[1].trim();
        // The article itself and the Publications Index (only lists of cross-references) are not needed.
        if (file === skipFile || /^dx/.test(file) || /^Indice/.test(pubs.get(file) || '')) continue;
        const title = (head[2] || file).trim();
        for (const m of line.matchAll(/#\^p(\d+)/g)) {
          const key = `${file}#${m[1]}`;
          if (seenCite.has(key)) continue;
          seenCite.add(key);
          const b = await bible.getBlock(file, `p${m[1]}`, '').catch(() => null);
          if (b) found.push({ label: `${pubs.get(file) ? `${pubs.get(file)}, ` : ''}«${title}» ¶${m[1]} ${t('(cites {ref})', { ref: d.label })}`, text: plain(b.md), target: { cite: file, par: +m[1] } });
        }
      }
    }
    for (const x of byRelevance(about, found).slice(0, maxCites)) list.add(x.label, x.text, x.target);
  };

  for (const step of citesFirst ? [citedIn, marginRefs] : [marginRefs, citedIn]) await step();
}

// Prompts in Italian, translated when needed with t(): they stay identical across questions until the language changes.
// Same for ideas and questions: so the cached article (right after) serves both.
const AI_SYSTEM = `Aiuti un Testimone di Geova a prepararsi alle adunanze e a studiare la Bibbia e le pubblicazioni.
Ricevi i paragrafi (o i versetti) di cui si parla, a volte con l'articolo intero o il capitolo della Bibbia, e fonti numerate [F1], [F2]…: paragrafi, versetti, note di studio, note in calce, riferimenti a margine, paragrafi di pubblicazioni che citano le scritture, note personali. Le fonti possono essere in due elenchi (quelle dell'articolo e quelle per questa richiesta), con la stessa numerazione.
Usa SOLO le fonti fornite. Non aggiungere informazioni, interpretazioni o spiegazioni che non ci sono.
Il COMPITO alla fine del messaggio dice cosa fare e in che formato rispondere.`;

const COMMENT_TASK = `Proponi 3 commenti diversi tra loro, secondo la RICHIESTA.
- Ogni commento risponde alla domanda (se c'è un PARAGRAFO SCELTO: dice quello che insegna quel paragrafo), in prima persona, con parole semplici e naturali, come si parla in sala: 1-3 frasi, al massimo 50 parole (circa 30 secondi), salvo richiesta diversa.
- Prendi i commenti dal testo dei paragrafi (o dei versetti) riportati qui sopra e dalle scritture che citano. Se c'è il resto dell'articolo, serve solo a capire il contesto: non riassumerlo e non prendere da lì esempi o dettagli.
- Almeno 2 commenti su 3 entrano nel dettaglio di una di quelle scritture con quello che le fonti dicono di lei: nota di studio, nota in calce, riferimento a margine o una pubblicazione che la cita. Di' da dove viene (es. «la nota di studio a Matteo 5:28 spiega che…»). Usa il dettaglio solo se si collega al punto dei paragrafi o si può applicare a quello; se non c'entra, lascialo.
- Non ripetere il paragrafo parola per parola: riformula. Fai cominciare ogni commento in modo diverso.
- Per ogni commento indica in "fonti" gli identificativi delle fonti che hai usato (es. "F3"), dalla più importante.
Rispondi solo con JSON, senza altro testo: {"commenti":[{"testo":"...","fonti":["F3","F12"]}]}`;

const ASK_TASK = `Rispondi alla DOMANDA in italiano semplice e chiaro, in 2-6 frasi.
- Dopo ogni affermazione metti tra parentesi quadre la fonte da cui la prendi (es. [F3]).
- Se le fonti non bastano per rispondere, dillo chiaramente invece di indovinare.
Rispondi solo con JSON, senza altro testo: {"risposta":"...","fonti":["F3","F12"]}`;

/**
 * Message for the model: title and sources, then `middle` (question, paragraphs, notes…) and `tail` (request and task).
 * With `ctx.shared` the first sources (article or chapter) go in a separate part, before everything else, which stays
 * cached: it must be identical, character for character, in every request about the same article.
 */
function aiMessage(ctx, middle, tail) {
  const line = (x) => `[${x.id}] (${x.label}) ${x.text}`;
  const items = ctx.sources.items;
  const shared = ctx.shared > 0 ? Math.min(ctx.shared, items.length) : 0;
  if (!shared) return [t('ARTICLE: {title}', { title: ctx.title }), ...middle, `${t('SOURCES:')}\n${items.map(line).join('\n')}`, ...tail].join('\n\n');
  const rest = shared < items.length ? [`${t('SOURCES FOR THIS REQUEST:')}\n${items.slice(shared).map(line).join('\n')}`] : [];
  return [
    { text: `${t('ARTICLE: {title}', { title: ctx.title })}\n\n${t('ARTICLE SOURCES:')}\n${items.slice(0, shared).map(line).join('\n')}`, cache: true },
    { text: [...middle, ...rest, ...tail].join('\n\n') },
  ];
}

/** The model's JSON response → object (even if there is text around it). */
function aiJson(text) {
  const m = /\{[\s\S]*\}/.exec(text);
  try {
    return m ? JSON.parse(m[0]) : null;
  } catch (e) {
    return null;
  }
}

const sourcesOf = (ctx, ids) => {
  const byId = new Map(ctx.sources.items.map((x) => [x.id, x]));
  return (Array.isArray(ids) ? ids : []).map((id) => byId.get(String(id).replace(/[[\]\s]/g, ''))).filter(Boolean);
};

/**
 * The text of the paragraphs (or verses) of the request, repeated next to the question: with only the number [F12] the model
 * looks at the whole article and gives almost the same answer for every paragraph. Empty if too long (e.g. a whole chapter).
 * ponytail: fixed cap of 8000 characters; beyond it, back to the numbers only.
 */
function focusText(ctx) {
  const byId = new Map(ctx.sources.items.map((x) => [x.id, x]));
  const text = (ctx.paragraphIds || []).map((id) => byId.get(id)).filter(Boolean).map((x) => `[${x.id}] (${x.label}) ${x.text}`).join('\n');
  return text.length <= 8000 ? text : '';
}

async function suggestComments(plugin, ctx, preset) {
  const src = (ids) => ids.map((id) => `[${id}]`).join(' ');
  const middle = [];
  const focus = focusText(ctx);
  if (ctx.chosen && focus) {
    // One chosen paragraph: the comments talk about that one, not about the question (which also covers nearby paragraphs).
    middle.push(`${t('CHOSEN PARAGRAPH (the comments are about this one, not the other paragraphs of the question):')}\n${focus}`);
    if (ctx.question) middle.push(t('PRINTED QUESTION, CONTEXT ONLY: {q}', { q: ctx.question }));
  } else {
    // Without a question (any paragraph, a part of the program): comment on the main point.
    middle.push(t('QUESTION TO COMMENT ON: {q}', { q: ctx.question || t('no printed question: comment on the main point of the given paragraphs') }));
    middle.push(
      t('PARAGRAPHS FOR THE QUESTION: {p}', {
        p: ctx.review ? t('review question: the answer sums up the point of the article it’s about; look for it in the paragraphs') : focus ? `\n${focus}` : src(ctx.paragraphIds) || t('(see article)'),
      })
    );
  }
  if (ctx.focus) middle.push(t('SELECTED TEXT (the comments start from here): «{focus}»', { focus: ctx.focus }));
  if (ctx.notes && ctx.notes.length) middle.push(`${t('MY NOTES ON THESE PARAGRAPHS:')}\n${ctx.notes.join('\n')}`);
  const text = await aiChat(plugin, tLabel(AI_SYSTEM), aiMessage(ctx, middle, [t('REQUEST: {p}', { p: preset.prompt }), `${t('TASK:')}\n${tLabel(COMMENT_TASK)}`]));
  const json = aiJson(text);
  const list = json && json.commenti;
  if (!Array.isArray(list) || !list.length) throw new Error(t('The model didn’t return readable comments'));
  return list.filter((c) => c && c.testo).map((c) => ({ testo: String(c.testo).trim(), fonti: sourcesOf(ctx, c.fonti) }));
}

/**
 * A free question about a paragraph (or about the chosen verses), with the previous questions and answers of the same
 * conversation. Same context (and same cache) as the ideas. → { testo, fonti }
 */
async function askAboutSources(plugin, ctx, question, history = []) {
  const src = (ids) => ids.map((id) => `[${id}]`).join(' ');
  const middle = [];
  const focus = focusText(ctx);
  if (ctx.paragraphIds && ctx.paragraphIds.length) middle.push(t('PARAGRAPHS BEING DISCUSSED: {p}', { p: focus ? `\n${focus}` : src(ctx.paragraphIds) }));
  if (ctx.question) middle.push(t('PRINTED QUESTION FOR THESE PARAGRAPHS: {q}', { q: ctx.question }));
  if (ctx.focus) middle.push(t('SELECTED TEXT: «{focus}»', { focus: ctx.focus }));
  if (ctx.notes && ctx.notes.length) middle.push(`${t('MY NOTES ON THESE PARAGRAPHS:')}\n${ctx.notes.join('\n')}`);
  if (history.length) middle.push(`${t('PREVIOUS QUESTIONS AND ANSWERS:')}\n${history.slice(-6).map((h) => t('Q: {q}\nA: {a}', { q: h.q, a: h.a })).join('\n')}`);
  const text = await aiChat(plugin, tLabel(AI_SYSTEM), aiMessage(ctx, middle, [t('QUESTION: {q}', { q: String(question).trim() }), `${t('TASK:')}\n${tLabel(ASK_TASK)}`]));
  const json = aiJson(text);
  if (!json || !json.risposta) throw new Error(t('The model didn’t return a readable answer'));
  return { testo: String(json.risposta).trim(), fonti: sourcesOf(ctx, json.fonti) };
}

/** Answer text → pieces of text and cited sources ("… [F3] …"), to show the sources inside the text. */
function splitCited(text, ctx) {
  const byId = new Map(ctx.sources.items.map((x) => [x.id, x]));
  const out = [];
  for (const piece of String(text).split(/(\[F\d+(?:\s*,\s*F\d+)*\])/)) {
    const ids = /^\[(F\d+(?:\s*,\s*F\d+)*)\]$/.exec(piece);
    if (!ids) {
      if (piece) out.push({ t: piece });
      continue;
    }
    for (const id of ids[1].split(/\s*,\s*/)) if (byId.has(id)) out.push({ src: byId.get(id) });
  }
  return out;
}

/** AI text with tappable Bible references («Giovanni 3:16», «Gv 3:16»): the popup with the verse, as in documents. */
function appendWithRefs(plugin, el, text) {
  const bible = plugin.bible;
  for (const [i, line] of String(text).split('\n').entries()) {
    if (i) el.appendText('\n');
    const hits = bible && bible.plainRe ? bible.scanLine(line, true).filter((h) => h.kind === 'plain') : [];
    let at = 0;
    for (const h of hits) {
      if (h.start > at) el.appendText(line.slice(at, h.start));
      const a = el.createEl('a', { cls: 'lmp-ai-ref', text: line.slice(h.start, h.end), href: '#' });
      a.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        plugin.showHover({ kind: 'jw', ref: h.ref, el: a, pinned: true });
      });
      at = h.end;
    }
    if (at < line.length) el.appendText(line.slice(at));
  }
}

/**
 * Free questions to the AI about a paragraph: the questions asked, the answers with tappable sources and the field to ask.
 * `chat` ({ turns: [] }) is held by the caller, so the conversation remains when the panel is redrawn.
 * Returns the box (to put in the panel).
 */
function renderAskBox(plugin, getCtx, chat, onSource, placeholder = t('Ask something about this paragraph…'), { ask: askFn, onDone, onClear, scroll } = {}) {
  const box = createDiv('lmp-ai-ask');
  const list = box.createDiv('lmp-ai-ask-list');
  const turnEl = (turn) => {
    const el = createDiv('lmp-ai-ask-turn');
    el.createDiv({ cls: 'lmp-ai-ask-q', text: turn.q });
    const a = el.createDiv('lmp-ai-ask-a');
    if (turn.error) {
      a.addClass('is-error');
      a.setText(turn.error);
      if (turn === chat.turns[chat.turns.length - 1]) {
        const retry = el.createEl('button', { cls: 'lmp-small-btn lmp-ai-ask-copy', text: t('Try again') });
        retry.addEventListener('click', () => {
          chat.turns.pop();
          input.value = turn.q;
          ask();
        });
      }
    } else if (!turn.a) {
      a.addClass('is-loading');
      a.setText(turn.status || t('Searching the sources…'));
    } else {
      for (const p of turn.parts) {
        if (p.t) appendWithRefs(plugin, a, p.t);
        else {
          const chip = a.createEl('button', { cls: 'lmp-ai-src lmp-ai-src-inline', text: p.src.label, attr: { 'aria-label': p.src.text.slice(0, 300) } });
          chip.addEventListener('click', () => onSource(p.src.target, turn.ctx));
        }
      }
      const copy = el.createEl('button', { cls: 'lmp-small-btn lmp-ai-ask-copy', text: t('Copy') });
      copy.addEventListener('click', async () => {
        await navigator.clipboard.writeText(turn.a.replace(/\s*\[F\d+(?:\s*,\s*F\d+)*\]/g, ''));
        new Notice(t('Answer copied'));
      });
    }
    return el;
  };
  const draw = () => {
    list.empty();
    for (const turn of chat.turns) list.appendChild(turnEl(turn));
    clear.toggleClass('is-hidden', !chat.turns.length);
    input.setAttr('placeholder', chat.turns.length ? t('Another question…') : placeholder);
    if (scroll) list.scrollTop = list.scrollHeight;
  };
  const form = box.createDiv('lmp-ai-ask-form');
  const input = form.createEl('textarea', { cls: 'lmp-ai-ask-input', attr: { rows: '1', 'aria-label': placeholder } });
  // The field grows with the text (up to the CSS maximum).
  const fit = () => {
    input.style.height = 'auto';
    if (input.value) input.style.height = `${input.scrollHeight}px`;
  };
  input.addEventListener('input', fit);
  const send = form.createEl('button', { cls: 'clickable-icon lmp-ai-ask-send', attr: { 'aria-label': t('Ask') } });
  setIcon(send, 'send');
  const clear = form.createEl('button', { cls: 'clickable-icon lmp-ai-ask-clear', attr: { 'aria-label': t('New conversation') } });
  setIcon(clear, 'rotate-ccw');
  clear.addEventListener('click', () => {
    if (chat.busy) return;
    if (onClear) return onClear();
    chat.turns = [];
    chat.ctx = null;
    draw();
  });
  const ask = async () => {
    const q = input.value.trim();
    if (!q || chat.busy) return;
    input.value = '';
    fit();
    chat.busy = true;
    const turn = { q };
    const history = chat.turns.filter((x) => x.a).map((x) => ({ q: x.q, a: x.a }));
    chat.turns.push(turn);
    chat.redraw();
    try {
      let r;
      if (askFn) {
        // Another way of answering (chat over the library): it keeps the context in chat.ctx itself and says how far it has got.
        r = await askFn(q, chat, (status) => {
          turn.status = status;
          chat.redraw();
        });
      } else {
        // The context is prepared once per conversation (the article also stays cached by OpenRouter).
        const ctx = await (chat.ctx = chat.ctx || getCtx());
        r = { ...(await askAboutSources(plugin, ctx, q, history)), ctx };
      }
      Object.assign(turn, { a: r.testo, parts: splitCited(r.testo, r.ctx), ctx: r.ctx });
    } catch (e) {
      chat.ctx = null;
      turn.error = e.message || String(e);
    }
    chat.busy = false;
    chat.redraw();
    if (onDone) onDone(chat);
  };
  send.addEventListener('click', ask);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      ask();
    }
  });
  // The panel may be redrawn while waiting for the answer: update the last box drawn.
  chat.redraw = draw;
  draw();
  return box;
}

/**
 * Lightbulb menu: the quick prompts, then the free request. answer (in the "Your answer" fields):
 * { text(), run(job) } — if the field has text, at the top "On your answer": translate it into a library language
 * and the prompts containing {risposta}, which work on the written text and not on the article.
 */
function aiMenu(plugin, evt, run, answer) {
  const menu = new Menu();
  const presets = parsePresets(plugin.settings.aiPresets);
  const onAnswer = (p) => /\{risposta\}/i.test(p.prompt);
  const mine = answer && answer.text();
  if (mine) {
    menu.addItem((i) => i.setTitle(t('On your answer')).setIsLabel(true));
    for (const [code, name] of pubLangs(plugin.settings))
      menu.addItem((i) => i.setTitle(t('Translate into {language}', { language: name })).setIcon('languages').onClick(() => answer.run({ name: t('Translation into {language}', { language: name }), translate: code, langName: name })));
    for (const p of presets.filter(onAnswer)) menu.addItem((i) => i.setTitle(p.name).setIcon('pencil-line').onClick(() => answer.run(p)));
    menu.addSeparator();
  }
  for (const preset of presets.filter((p) => !answer || !onAnswer(p))) menu.addItem((i) => i.setTitle(preset.name).onClick(() => run(preset)));
  menu.addSeparator();
  const free = (p) => {
    if (!answer || !onAnswer(p)) return run(p);
    if (!answer.text()) return new Notice(t('Write your answer in the field first.'));
    answer.run(p);
  };
  menu.addItem((i) => i.setTitle(t('Write your own request…')).setIcon('pencil').onClick(() => new FreePromptModal(plugin, free).open()));
  menu.showAtMouseEvent(evt);
}

const ANSWER_SYSTEM = `Lavori sul testo che una persona ha scritto per commentare a un'adunanza (campo «La tua risposta»). Esegui la richiesta solo su quel testo, senza aggiungere idee che non ci sono. Rispondi solo con il testo risultante: niente introduzioni, niente virgolette intorno, niente spiegazioni.`;

/**
 * The written answer, reworked: job = { translate, langName } (translation) or a prompt with {risposta}.
 * reference(code): the question and paragraphs in the given language, or null. → text
 */
async function reworkAnswer(plugin, job, text, reference) {
  let user;
  if (job.translate) {
    const ref = await reference(job.translate);
    user = [
      `Traduci la risposta in ${job.langName}. Tieni il senso e il tono: frasi naturali, da dire a voce.`,
      ref ? `Per nomi, termini e citazioni bibliche usa le parole del TESTO DI RIFERIMENTO, che è la stessa domanda con i suoi paragrafi in ${job.langName}.` : '',
      ref ? `TESTO DI RIFERIMENTO:\n${ref}` : '',
      `RISPOSTA:\n${text}`,
    ];
  } else {
    const ref = await reference(null);
    user = [
      `RICHIESTA: ${job.prompt.replace(/\{risposta\}/gi, 'la risposta')}`,
      ref ? `CONTESTO (la domanda e i suoi paragrafi):\n${ref}` : '',
      `RISPOSTA:\n${text}`,
    ];
  }
  const json = await openRouter(plugin, { messages: [{ role: 'system', content: ANSWER_SYSTEM }, { role: 'user', content: user.filter(Boolean).join('\n\n') }] });
  const out = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
  if (!out || !out.trim()) throw new Error(t('Empty reply from the model'));
  return out.trim().replace(/^["«“](.*)["»”]$/s, '$1');
}

/** The result under the field: «Replace», «Add below» (the two versions in the same field), «Copy». */
async function showAnswerRework(plugin, job, { btn, ta, place, reference }) {
  if (btn && btn.disabled) return;
  if (btn) {
    btn.disabled = true;
    btn.addClass('is-loading');
  }
  const box = createDiv('lmp-ai-box');
  const head = box.createDiv('lmp-ai-head');
  const note = head.createDiv({ cls: 'lmp-ai-note', text: `${job.name} · ${t('writing…')}` });
  const close = head.createEl('button', { cls: 'clickable-icon lmp-ai-close', attr: { 'aria-label': t('Close') } });
  setIcon(close, 'x');
  close.addEventListener('click', () => box.remove());
  place(box);
  try {
    const before = ta.value.trim();
    const out = await reworkAnswer(plugin, job, before, reference || (async () => null));
    note.setText(job.name);
    const card = box.createDiv('lmp-ai-card');
    card.createDiv({ cls: 'lmp-ai-text', text: out });
    const acts = card.createDiv('lmp-ai-actions');
    const put = (value) => {
      ta.value = value;
      ta.dispatchEvent(new Event('input'));
      box.remove();
    };
    acts.createEl('button', { cls: 'lmp-small-btn', text: t('Replace') }).addEventListener('click', () => put(out));
    acts.createEl('button', { cls: 'lmp-small-btn', text: t('Add below') }).addEventListener('click', () => put(`${ta.value.trim()}\n\n${out}`));
    acts.createEl('button', { cls: 'lmp-small-btn', text: t('Copy') }).addEventListener('click', async () => {
      await navigator.clipboard.writeText(out);
      new Notice(t('Copied'));
    });
  } catch (e) {
    note.setText(e.message || String(e));
    note.addClass('is-error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.removeClass('is-loading');
    }
  }
}

/** Free request for ideas: the last one stays written, to correct it and try again. */
class FreePromptModal extends Modal {
  constructor(plugin, run) {
    super(plugin.app);
    this.plugin = plugin;
    this.run = run;
  }

  onOpen() {
    this.titleEl.setText(t('What do you want in the suggestions?'));
    const ta = this.contentEl.createEl('textarea', { cls: 'lmp-free-prompt', attr: { rows: 3, placeholder: t('E.g. a comment that starts from the picture, for a child') } });
    ta.value = this.plugin.lastFreePrompt || '';
    const go = () => {
      const prompt = ta.value.trim();
      if (!prompt) return ta.focus();
      this.plugin.lastFreePrompt = prompt;
      this.close();
      this.run({ name: t('Free request'), prompt });
    };
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        go();
      }
    });
    const bar = this.contentEl.createDiv({ cls: 'modal-button-container' });
    bar.createEl('button', { cls: 'mod-cta', text: t('Ask') }).addEventListener('click', go);
    window.setTimeout(() => ta.focus(), 50);
  }

  onClose() {
    this.contentEl.empty();
  }
}

/**
 * Asks for the ideas and shows them in the box (at once, with "Searching…"): each idea with the sources used, which you
 * tap to open them (onSource), "Use" if there is an answer field `ta`, and "Copy". `place(box)` puts it on the page.
 */
async function showAiSuggestions(plugin, preset, getCtx, { btn, ta, place, onSource, onClose }) {
  if (btn && btn.disabled) return;
  if (btn) {
    btn.disabled = true;
    btn.addClass('is-loading');
  }
  const box = createDiv('lmp-ai-box');
  const head = box.createDiv('lmp-ai-head');
  const note = head.createDiv({ cls: 'lmp-ai-note', text: `${preset.name} · ${t('searching the sources…')}` });
  const close = head.createEl('button', { cls: 'clickable-icon lmp-ai-close', attr: { 'aria-label': t('Close the suggestions') } });
  setIcon(close, 'x');
  const drop = () => {
    box.remove();
    if (onClose) onClose(box);
  };
  close.addEventListener('click', drop);
  place(box);
  try {
    const ctx = await getCtx();
    const list = await suggestComments(plugin, ctx, preset);
    const skipped = ctx.sources && ctx.sources.skipped;
    note.setText(`${preset.name} · ${t('pick one and say it in your own words')}${skipped ? ` · ${t('{n} sources left out because too long', { n: skipped })}` : ''}`);
    for (const c of list) {
      const card = box.createDiv('lmp-ai-card');
      appendWithRefs(plugin, card.createDiv('lmp-ai-text'), c.testo);
      if (c.fonti.length) {
        const fonti = card.createDiv('lmp-ai-sources');
        for (const f of c.fonti) {
          const chip = fonti.createEl('button', { cls: 'lmp-ai-src', text: f.label, attr: { 'aria-label': f.text.slice(0, 300) } });
          chip.addEventListener('click', () => onSource(f.target, ctx));
        }
      }
      const acts = card.createDiv('lmp-ai-actions');
      if (ta) {
        const use = acts.createEl('button', { cls: 'lmp-small-btn', text: t('Use in the answer') });
        use.addEventListener('click', () => {
          ta.value = ta.value.trim() ? `${ta.value.trim()}\n${c.testo}` : c.testo;
          ta.dispatchEvent(new Event('input'));
          drop();
        });
      }
      const copy = acts.createEl('button', { cls: 'lmp-small-btn', text: t('Copy') });
      copy.addEventListener('click', async () => {
        await navigator.clipboard.writeText(c.testo);
        new Notice(t('Suggestion copied'));
      });
    }
  } catch (e) {
    note.setText(e.message || String(e));
    note.addClass('is-error');
  }
  if (btn) {
    btn.disabled = false;
    btn.removeClass('is-loading');
  }
}

/**
 * Context for the AI about some verses of a chapter (`d` = bible.getChapter; without verses: the whole chapter):
 * the chapter, your notes that cite the verses and, for each one, study notes, footnotes, "Citato in" and references.
 * Of the marginal references and "Citato in" only those closest to the chosen verses (see addScriptureSources).
 */
async function verseAiCtx(plugin, d, vs, title, focus) {
  const bible = plugin.bible;
  const at = (v) => ({ book: d.book.num, chapter: d.chapter, verse: v });
  const all = [...d.verseLines.keys()].sort((a, b) => a - b);
  const chosen = vs || all;
  const sources = new SourceList(400000);
  const ids = new Map(all.map((v) => [v, sources.add(bible.refLabel(at(v)), bible.verseText(d, v), { verse: at(v) })]));
  // The chapter is the same for all requests about this chapter: it stays cached (see aiChat).
  const shared = sources.items.length;
  const seen = new Set();
  for (const v of chosen)
    for (const e of plugin.noteIndex.lookup(d.book.num, d.chapter, v)) {
      const key = `${e.path}:${e.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.add(t('My note “{name}” (cites {ref})', { name: e.path.split('/').pop().replace(/\.md$/, ''), ref: bible.refLabel(at(v)) }), e.snippet, { note: e.path, line: e.line });
    }
  const about = vs ? [focus, ...vs.map((v) => bible.verseText(d, v))].filter(Boolean).join(' ') : '';
  await addScriptureSources(plugin, chosen.map(at), sources, '', { maxVerses: Infinity, citesFirst: true, about, ...(vs ? {} : { maxMargin: 30, maxCites: 30 }) });
  return {
    title: t('Bible, {ref}', { ref: bible.refLabel({ book: d.book.num, chapter: d.chapter }) }),
    question: t('What do we learn from {ref}?', { ref: title }),
    paragraphIds: chosen.map((v) => ids.get(v)).filter(Boolean),
    focus: focus ? focus.replace(/\s+/g, ' ').trim().slice(0, 1500) : '',
    sources,
    shared,
    notes: [],
  };
}

/** "Reference Bible" of a verse, inside `sec`: text of the 1987 edition, marginal references and notes, with the letter and word. */
async function renderRbi8Verse(plugin, sec, ref, { alive, onRef, refresh, known }) {
  const e = await plugin.rbi8Verse(ref.book, ref.chapter, ref.verse).catch(() => null);
  if (!alive()) return;
  if (e === undefined) {
    // Data not downloaded: without an extension that provides it, the section does not appear.
    if (!plugin.has('downloadReferenceBible')) return (sec.closest('details') || sec).remove();
    sec.createDiv({ cls: 'lmp-rbi-intro', text: t('Text of the New World Translation with References (1984 edition), with marginal references and footnotes, to compare with the Study Bible.') });
    const b = sec.createEl('button', { cls: 'mod-cta lmp-rbi-get', text: t('Download (26 MB, only once)') });
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await plugin.ask('downloadReferenceBible', (t) => b.isConnected && b.setText(t));
        new Notice(t('Reference Bible ready'));
        refresh();
      } catch (err) {
        b.disabled = false;
        if (err.cancelled) return b.setText(t('Download (26 MB, only once)'));
        b.setText(t('Try downloading again'));
        new Notice(t('Reference Bible: {e}', { e: err.message }));
      }
    });
    return;
  }
  if (!e) {
    sec.createDiv({ cls: 'lmp-empty lmp-small', text: t('This verse isn’t in the Reference Bible.') });
    return;
  }
  sec.createDiv({ cls: 'lmp-rbi-text', text: e.t });
  // References already in the "Riferimenti" section (study Bible): they can be hidden, choice remembered
  const isDup = ([a]) => !!known && known.has(String(a).padStart(8, '0'));
  const dups = (e.r || []).reduce((n, x) => n + x[2].filter(isDup).length, 0);
  const box = sec.createDiv();
  const row = (letter, word) => {
    const r = box.createDiv('lmp-rbi-row');
    r.createSpan({ cls: 'lmp-rbi-letter', text: letter });
    if (word) r.createSpan({ cls: 'lmp-rbi-word', text: `${word}: ` });
    return r;
  };
  const draw = () => {
    box.empty();
    const hide = dups > 0 && !!plugin.ui.rbiHideDup;
    if (dups) {
      const b = box.createEl('button', { cls: 'lmp-rbi-dup', text: hide ? t('Show the {n} already in References', { n: dups }) : t('Hide the {n} already in References', { n: dups }) });
      b.addEventListener('click', () => {
        plugin.ui.rbiHideDup = !hide;
        plugin.requestSave();
        draw();
      });
    }
    for (const [letter, word, all] of e.r || []) {
      const refs = hide ? all.filter((x) => !isDup(x)) : all;
      if (!refs.length) continue;
      const r = row(letter, word);
      refs.forEach(([a, b], i) => {
        const to = refFromCodes(a, b || undefined);
        const link = r.createEl('a', { cls: 'lmp-rbi-ref', text: plugin.bible.refLabel(to), href: '#' });
        link.addEventListener('click', (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          onRef(link, to);
        });
        if (i < refs.length - 1) r.appendText('; ');
      });
    }
    if (e.f && e.f.length) {
      box.createDiv({ cls: 'lmp-rbi-sub', text: t('Notes') });
      for (const [letter, word, text] of e.f) row(`*${letter}`, word).appendText(text);
    }
  };
  draw();
}

export { wordKey, showAnswerRework, reworkAnswer, GUIDE_FEW, bodyPars, guideBookId, guideOrder, guidePars, guideVerse, parseGuide, AI_DEFAULT_MODEL, openRouter, withUserStyle, DEFAULT_PRESETS, aiMenu, askAboutSources, renderAskBox, splitCited, showAiSuggestions, GOSPELS, ParallelModal, SourceList, addScriptureSources, highlightParts, leadText, parallelEvents, parallelsInChapter, parsePresets, plain, quickDefinition, renderRbi8Verse, suggestComments, verseAiCtx, wordStudy };
