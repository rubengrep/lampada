import { Menu, Modal, Notice, requestUrl, setIcon } from 'obsidian';
import { fillVerses } from './citazioni.js';
import { fileMeta, mdFiles, readFile } from './file.js';
import { t } from './lingua.js';
import { BIBLE_LANGS } from './bibbia-epub.js';
import { PAR_ABBR } from './lingue-contenuti.js';
import { codesFromJwUrl, norm, parseRefLinks, refFromCodes, stripFrontmatter } from './testo.js';

/* ------------------------------------------------------------------ */
/* Studio di una parola, racconti paralleli, commenti con l'AI         */
/* ------------------------------------------------------------------ */

/** Minuscole senza accenti, apostrofo unico: un carattere resta un carattere (serve per evidenziare). */
const fold = (s) => [...String(s)].map((c) => norm(c).replace(/[’‘`]/g, "'")[0] || c).join('');

/** "peccati" → radice "peccat" (trova peccato, peccatore…); parole corte e frasi restano intere. */
function wordKey(word) {
  const w = fold(word).replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return null;
  const stem = !w.includes(' ') && w.length > 4 ? w.replace(/[aeiou]+$/, '') : w;
  const esc = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { word: w, re: new RegExp(`(^|[^a-z])(${esc}${stem === w ? '' : '[a-z]*'})(?![a-z])`, 'g') };
}

function matches(key, s) {
  key.re.lastIndex = 0;
  return key.re.test(fold(s));
}

/** Pezzi di testo con le parole trovate: [{ s, hit }]. */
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

/** Titoli di Glossario e Perspicacia. */
function titleIndex(plugin) {
  return memo(plugin, 'titles', async () => {
    const out = {};
    // Nelle cartelle nascoste il frontmatter non è in memoria: il titolo viene dall'indice della biblioteca.
    await plugin.library.ensureLoaded().catch(() => null);
    const byFile = plugin.library.byFile;
    for (const [k, folder] of [['glossario', 'nwtstg'], ['perspicacia', 'it'], ['guida', 'rsg']]) {
      out[k] = filesIn(plugin, folder).map((file) => ({ file, title: fileMeta(plugin.app, file)?.frontmatter?.title || byFile?.get(file.basename)?.title || file.basename }));
    }
    return out;
  });
}

/** Note di studio della Bibbia per lo studio: una voce per parola spiegata ("**spirito** O “forza attiva”…"). */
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

/** Prima il titolo identico, poi quelli che iniziano con la parola, poi gli altri. */
const titleRank = (key, t) => (fold(t) === key.word ? 0 : fold(t).startsWith(key.word.slice(0, 4)) ? 1 : 2);
const bestTitles = (key, list) =>
  list.filter((x) => matches(key, x.title)).sort((a, b) => titleRank(key, a.title) - titleRank(key, b.title) || a.title.length - b.title.length);

/** Prima riga di testo vera di un articolo, senza link e codici dei paragrafi. */
function leadText(md) {
  const lines = stripFrontmatter(md)
    .split('\n')
    .map((l) => l.replace(/\\([[\]()])/g, '$1').replace(/\s*\^[\w-]+\s*$/, '').replace(/!?\[\[[^\]|]*\|?([^\]]*)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').trim())
    .filter((l) => l && !/^(#|!|>|\||---)/.test(l));
  const t = lines.find((l) => l.length > 60) || lines[0] || '';
  return t.length > 240 ? `${t.slice(0, 240).replace(/\s+\S*$/, '')}…` : t;
}

/** Definizione breve per il tocco lungo su una parola: la voce del Glossario, altrimenti Perspicacia (solo titoli vicini). */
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
 * Voce della Guida alle ricerche → { groups: [{ title, items: [{ title, file, par, url, cite }] }] }.
 * Argomenti = righe in grassetto (quelle con ^pN stanno sotto l'ultimo senza: «Aiuto dagli altri · Anziani»);
 * «Vedi:» = gruppo dei rimandi ad altre voci. Riferimento = [[file#^pN|titolo]] o [titolo](url), poi _citazione_.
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

/**
 * Paragrafi (^pN) di un riferimento della Guida: i numeri della citazione («parr. 18-21», «par. 15», «parr. 4, 6»)
 * cercati nel documento (righe che iniziano con <sup>numero</sup>); se non ci sono, quello del link. Al massimo 8.
 */
function guidePars(md, cite, anchor) {
  const want = new Set();
  const m = new RegExp(`${PAR_ABBR}\\s*([\\d,\\s-]+)`).exec(cite || '');
  for (const part of m ? m[1].split(',') : []) {
    const [a, b] = part.split('-').map((x) => parseInt(x, 10));
    for (let n = a; n <= (b || a) && want.size < 8; n++) want.add(n);
  }
  const out = [];
  if (want.size)
    for (const l of String(md).split('\n')) {
      const p = /^(?:\*\*)?<sup>(\d+)<\/sup>.*\^p(\d+)\s*$/.exec(l);
      if (p && want.has(+p[1])) out.push(+p[2]);
    }
  if (!out.length && anchor) out.push(anchor);
  return out;
}

/* ---------------- racconti paralleli (appendice A7) ---------------- */

const GOSPELS = [40, 41, 42, 43];

/**
 * Eventi della vita di Gesù dalle tabelle A7 della Bibbia per lo studio: luogo, avvenimento e quattro celle
 * (Matteo, Marco, Luca, Giovanni). Le celle vuote sono righe con un solo spazio indivisibile.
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
          for (const m of t.matchAll(/\(jwlibrary:[^)]*bible=(\d+)(?:-(\d+))?\)/g)) refs.push(refFromCodes(m[1], m[2]));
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

/** Eventi che iniziano in questo capitolo del Vangelo: versetto → eventi. */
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
        const head = col.createEl('button', { cls: 'lmp-par-head', text: bible.refLabel(ref), attr: { 'aria-label': t('Apri nella Bibbia') } });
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
          .catch(() => body.setText(t('Testo non trovato.')));
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ---------------- AI (OpenRouter) ---------------- */

const AI_DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';

/** Codice breve e stabile di un testo (per tenere sullo stesso fornitore le richieste sullo stesso articolo). */
function textKey(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Una richiesta a OpenRouter con `body` (messages, tools…); il modello è quello delle impostazioni. → risposta JSON */
async function openRouter(plugin, body) {
  const key = (plugin.settings.openrouterKey || '').trim();
  if (!key) throw new Error(t('Manca la chiave OpenRouter: Impostazioni → Lampada → Intelligenza artificiale.'));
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
    /* risposta non JSON */
  }
  const msg = (json && json.error && json.error.message) || t('OpenRouter ha risposto {status}', { status: res.status });
  if (res.status === 401) throw new Error(t('Chiave OpenRouter non valida ({msg})', { msg }));
  if (res.status === 402) throw new Error(t('Credito OpenRouter esaurito ({msg})', { msg }));
  if (res.status >= 400 || !json) throw new Error(msg);
  const u = json.usage || {};
  const det = u.prompt_tokens_details || {};
  if (u.prompt_tokens) console.debug(`[lampada] AI: ${u.prompt_tokens} token in ingresso, ${det.cached_tokens || 0} letti dalla cache, ${det.cache_write_tokens || 0} scritti in cache`);
  return json;
}

/**
 * Una richiesta a OpenRouter (API compatibile OpenAI). requestUrl di Obsidian funziona anche su iPad e telefono,
 * dove fetch verso un altro dominio sarebbe bloccato.
 * `user` è un testo o una lista di parti { text, cache }: le parti con `cache` (l'articolo, uguale per tutte le domande)
 * restano in cache un'ora da Anthropic. Le domande dopo la prima rileggono l'articolo a circa il 5% del prezzo e
 * rispondono prima. `session_id` fa arrivare le richieste sullo stesso fornitore, dove la cache c'è.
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
  if (!text) throw new Error(t('Risposta vuota dal modello'));
  return text;
}

/** Istruzioni personali (Impostazioni → Intelligenza artificiale) in fondo al prompt di sistema. */
function withUserStyle(plugin, system) {
  const own = String(plugin.settings.aiInstructions || '').trim();
  return own ? `${system}\n\n${t('ISTRUZIONI DELL’UTENTE (valgono per lo stile, non cambiano il formato della risposta né l’uso delle fonti):')}\n${own}` : system;
}

/* ---------------- spunti per il commento ---------------- */

const DEFAULT_PRESETS = `Commento breve: un commento breve e diretto che risponde alla domanda.
Su una scrittura: un commento che mostra come una delle scritture citate risponde alla domanda.
Dettaglio in più: un commento con un dettaglio che arricchisce, preso dalle note di studio, dai riferimenti o dalle pubblicazioni che citano le scritture.
Applicazione pratica: un commento su come mettere in pratica il punto del paragrafo nella vita di tutti i giorni.
Esempio biblico: un commento con un esempio o un personaggio biblico che illustra il punto, preso dalle fonti.`;

/** Prompt rapidi: elenco [{ name, prompt }] dalle impostazioni, oppure testo "Nome: istruzione" per riga; vuoto = predefiniti. */
function parsePresets(text) {
  if (Array.isArray(text) && text.length) return text.map((p) => ({ name: String(p.name || '').trim(), prompt: String(p.prompt || '').trim() || String(p.name || '').trim() })).filter((p) => p.name);
  return ((typeof text === 'string' && text.trim()) || t(DEFAULT_PRESETS))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(':');
      return i > 0 ? { name: l.slice(0, i).trim(), prompt: l.slice(i + 1).trim() } : { name: l, prompt: l };
    });
}

/** Markdown delle pubblicazioni → testo semplice. */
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
 * Fonti numerate (F1, F2…) da dare al modello: testo, etichetta da mostrare e dove portarti se la tocchi.
 * ponytail: tetto di caratteri fisso; oltre si tralasciano le fonti meno vicine (prima cadono i "Citato in").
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

/** Parole (le prime 6 lettere di quelle lunghe almeno 5: «proteggerà» e «protezione» contano uguale). */
const stems = (s) => new Set((String(s).toLowerCase().match(/\p{L}{5,}/gu) || []).map((w) => w.slice(0, 6)));

/**
 * Le fonti più vicine a `about` (il paragrafo o i versetti di cui si parla) prima: quante parole hanno in comune.
 * Senza `about` restano nell'ordine in cui sono.
 * ponytail: parole in comune, niente embedding; basta a scartare i «Citato in» che col paragrafo non c'entrano.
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
 * Per le scritture citate: testo di ogni versetto, note di studio, note in calce, poi i riferimenti a margine (Bibbia per
 * lo studio e Bibbia con riferimenti, con il testo) e i paragrafi delle pubblicazioni in "Citato in": di questi due solo
 * i più vicini a `about` (al massimo `maxMargin` e `maxCites`). Mandarli tutti (centinaia) annegava il paragrafo: il
 * modello rispondeva quasi uguale per ogni paragrafo.
 * `citesFirst`: i "Citato in" prima dei riferimenti a margine (se le fonti superano il tetto cadono questi).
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

  // 1. versetti, note di studio, note in calce
  for (const d of details) {
    list.add(d.label, d.text, { verse: d.r });
    const study = sec(d, 'Approfondimenti');
    const embeds = [...study.matchAll(/!\[\[([^\]#|]+)#\^([^\]|]+)/g)];
    for (const m of embeds) {
      const b = await bible.getBlock(m[1], m[2], d.src).catch(() => null);
      if (b) list.add(t('Nota di studio a {ref}', { ref: d.label }), plain(b.md), { verse: d.r });
    }
    if (!embeds.length && study) list.add(t('Nota di studio a {ref}', { ref: d.label }), plain(study), { verse: d.r });
    const fn = sec(d, 'Note in calce');
    if (fn) list.add(t('Note in calce a {ref}', { ref: d.label }), plain(fn), { verse: d.r });
    // Didascalie delle immagini ("*…*" sotto ogni immagine)
    for (const m of sec(d, 'Media').matchAll(/^\s*\*(.+)\*\s*$/gm)) list.add(t('Immagine a {ref}', { ref: d.label }), plain(m[1]), { verse: d.r });
  }

  // 2. riferimenti a margine, con il loro testo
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
        if (p && p.text) found.push({ label: t('Riferimento a margine di {ref}: {to}', { ref: d.label, to: lbl }), text: p.text, target: { verse: r2 } });
      }
    }
    for (const x of byRelevance(about, found).slice(0, maxMargin)) list.add(x.label, x.text, x.target);
  };

  // 3. "Citato in": il paragrafo della pubblicazione che cita il versetto
  const citedIn = async () => {
    const pubs = await bible.docPublications().catch(() => new Map());
    const found = [];
    const seenCite = new Set();
    for (const d of details) {
      for (const line of sec(d, 'Citato in').split('\n')) {
        const head = /\[\[([^\]|#]+)(?:\|([^\]]*))?\]\]/.exec(line);
        if (!head) continue;
        const file = head[1].trim();
        // L'articolo stesso e l'Indice delle pubblicazioni (solo elenchi di rimandi) non servono.
        if (file === skipFile || /^dx/.test(file) || /^Indice/.test(pubs.get(file) || '')) continue;
        const title = (head[2] || file).trim();
        for (const m of line.matchAll(/#\^p(\d+)/g)) {
          const key = `${file}#${m[1]}`;
          if (seenCite.has(key)) continue;
          seenCite.add(key);
          const b = await bible.getBlock(file, `p${m[1]}`, '').catch(() => null);
          if (b) found.push({ label: `${pubs.get(file) ? `${pubs.get(file)}, ` : ''}«${title}» ¶${m[1]} ${t('(cita {ref})', { ref: d.label })}`, text: plain(b.md), target: { cite: file, par: +m[1] } });
        }
      }
    }
    for (const x of byRelevance(about, found).slice(0, maxCites)) list.add(x.label, x.text, x.target);
  };

  for (const step of citesFirst ? [citedIn, marginRefs] : [marginRefs, citedIn]) await step();
}

// Prompt in italiano, tradotti quando servono con t(): restano identici tra le domande finché la lingua non cambia.
// Uguale per spunti e domande: così l'articolo in cache (subito dopo) serve a tutte e due.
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
 * Messaggio per il modello: titolo e fonti, poi `middle` (domanda, paragrafi, note…) e `tail` (richiesta e compito).
 * Con `ctx.shared` le prime fonti (articolo o capitolo) vanno in una parte a sé, prima di tutto il resto, che resta in
 * cache: deve essere identica, carattere per carattere, in ogni richiesta sullo stesso articolo.
 */
function aiMessage(ctx, middle, tail) {
  const line = (x) => `[${x.id}] (${x.label}) ${x.text}`;
  const items = ctx.sources.items;
  const shared = ctx.shared > 0 ? Math.min(ctx.shared, items.length) : 0;
  if (!shared) return [t('ARTICOLO: {title}', { title: ctx.title }), ...middle, `${t('FONTI:')}\n${items.map(line).join('\n')}`, ...tail].join('\n\n');
  const rest = shared < items.length ? [`${t('FONTI PER QUESTA RICHIESTA:')}\n${items.slice(shared).map(line).join('\n')}`] : [];
  return [
    { text: `${t('ARTICOLO: {title}', { title: ctx.title })}\n\n${t('FONTI DELL’ARTICOLO:')}\n${items.slice(0, shared).map(line).join('\n')}`, cache: true },
    { text: [...middle, ...rest, ...tail].join('\n\n') },
  ];
}

/** Risposta JSON del modello → oggetto (anche se c'è del testo intorno). */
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
 * Il testo dei paragrafi (o versetti) della richiesta, ripetuto accanto alla domanda: con solo il numero [F12] il modello
 * guarda tutto l'articolo e dà quasi la stessa risposta per ogni paragrafo. Vuoto se è troppo lungo (es. un capitolo intero).
 * ponytail: tetto fisso di 8000 caratteri; oltre si torna ai soli numeri.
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
    // Un paragrafo scelto: i commenti parlano di quello, non della domanda (che copre anche i paragrafi vicini).
    middle.push(`${t('PARAGRAFO SCELTO (i commenti parlano di questo, non degli altri paragrafi della domanda):')}\n${focus}`);
    if (ctx.question) middle.push(t('DOMANDA STAMPATA, SOLO PER CONTESTO: {q}', { q: ctx.question }));
  } else {
    // Senza domanda (un paragrafo qualsiasi, una parte del programma): si commenta il punto principale.
    middle.push(t('DOMANDA DA COMMENTARE: {q}', { q: ctx.question || t('nessuna domanda stampata: commenta il punto principale dei paragrafi indicati') }));
    middle.push(
      t('PARAGRAFI DELLA DOMANDA: {p}', {
        p: ctx.review ? t('domanda di ripasso: la risposta riassume il punto dell’articolo che la riguarda, cercalo nei paragrafi') : focus ? `\n${focus}` : src(ctx.paragraphIds) || t('(vedi articolo)'),
      })
    );
  }
  if (ctx.focus) middle.push(t('TESTO SELEZIONATO (i commenti partono da qui): «{focus}»', { focus: ctx.focus }));
  if (ctx.notes && ctx.notes.length) middle.push(`${t('MIE NOTE SU QUESTI PARAGRAFI:')}\n${ctx.notes.join('\n')}`);
  const text = await aiChat(plugin, t(AI_SYSTEM), aiMessage(ctx, middle, [t('RICHIESTA: {p}', { p: preset.prompt }), `${t('COMPITO:')}\n${t(COMMENT_TASK)}`]));
  const json = aiJson(text);
  const list = json && json.commenti;
  if (!Array.isArray(list) || !list.length) throw new Error(t('Il modello non ha restituito commenti leggibili'));
  return list.filter((c) => c && c.testo).map((c) => ({ testo: String(c.testo).trim(), fonti: sourcesOf(ctx, c.fonti) }));
}

/**
 * Una domanda libera su un paragrafo (o sui versetti scelti), con le domande e risposte precedenti della stessa
 * conversazione. Stesso contesto (e stessa cache) degli spunti. → { testo, fonti }
 */
async function askAboutSources(plugin, ctx, question, history = []) {
  const src = (ids) => ids.map((id) => `[${id}]`).join(' ');
  const middle = [];
  const focus = focusText(ctx);
  if (ctx.paragraphIds && ctx.paragraphIds.length) middle.push(t('PARAGRAFI DI CUI SI PARLA: {p}', { p: focus ? `\n${focus}` : src(ctx.paragraphIds) }));
  if (ctx.question) middle.push(t('DOMANDA STAMPATA PER QUESTI PARAGRAFI: {q}', { q: ctx.question }));
  if (ctx.focus) middle.push(t('TESTO SELEZIONATO: «{focus}»', { focus: ctx.focus }));
  if (ctx.notes && ctx.notes.length) middle.push(`${t('MIE NOTE SU QUESTI PARAGRAFI:')}\n${ctx.notes.join('\n')}`);
  if (history.length) middle.push(`${t('DOMANDE E RISPOSTE PRECEDENTI:')}\n${history.slice(-6).map((h) => t('D: {q}\nR: {a}', { q: h.q, a: h.a })).join('\n')}`);
  const text = await aiChat(plugin, t(AI_SYSTEM), aiMessage(ctx, middle, [t('DOMANDA: {q}', { q: String(question).trim() }), `${t('COMPITO:')}\n${t(ASK_TASK)}`]));
  const json = aiJson(text);
  if (!json || !json.risposta) throw new Error(t('Il modello non ha restituito una risposta leggibile'));
  return { testo: String(json.risposta).trim(), fonti: sourcesOf(ctx, json.fonti) };
}

/** Testo della risposta → pezzi di testo e fonti citate ("… [F3] …"), per mostrare le fonti dentro il testo. */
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

/** Testo dell'AI con i riferimenti biblici («Giovanni 3:16», «Gv 3:16») toccabili: il popup col versetto, come nei documenti. */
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
 * Domande libere all'AI su un paragrafo: le domande fatte, le risposte con le fonti toccabili e il campo per chiedere.
 * `chat` ({ turns: [] }) lo tiene chi chiama, così la conversazione resta quando il pannello si ridisegna.
 * Restituisce il riquadro (da mettere nel pannello).
 */
function renderAskBox(plugin, getCtx, chat, onSource, placeholder = t('Chiedi qualcosa su questo paragrafo…'), { ask: askFn, onDone, onClear, scroll } = {}) {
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
        const retry = el.createEl('button', { cls: 'lmp-small-btn lmp-ai-ask-copy', text: t('Riprova') });
        retry.addEventListener('click', () => {
          chat.turns.pop();
          input.value = turn.q;
          ask();
        });
      }
    } else if (!turn.a) {
      a.addClass('is-loading');
      a.setText(turn.status || t('Sto cercando nelle fonti…'));
    } else {
      for (const p of turn.parts) {
        if (p.t) appendWithRefs(plugin, a, p.t);
        else {
          const chip = a.createEl('button', { cls: 'lmp-ai-src lmp-ai-src-inline', text: p.src.label, attr: { 'aria-label': p.src.text.slice(0, 300) } });
          chip.addEventListener('click', () => onSource(p.src.target, turn.ctx));
        }
      }
      const copy = el.createEl('button', { cls: 'lmp-small-btn lmp-ai-ask-copy', text: t('Copia') });
      copy.addEventListener('click', async () => {
        await navigator.clipboard.writeText(turn.a.replace(/\s*\[F\d+(?:\s*,\s*F\d+)*\]/g, ''));
        new Notice(t('Risposta copiata'));
      });
    }
    return el;
  };
  const draw = () => {
    list.empty();
    for (const turn of chat.turns) list.appendChild(turnEl(turn));
    clear.toggleClass('is-hidden', !chat.turns.length);
    input.setAttr('placeholder', chat.turns.length ? t('Un’altra domanda…') : placeholder);
    if (scroll) list.scrollTop = list.scrollHeight;
  };
  const form = box.createDiv('lmp-ai-ask-form');
  const input = form.createEl('textarea', { cls: 'lmp-ai-ask-input', attr: { rows: '1', 'aria-label': placeholder } });
  // Il campo cresce con il testo (fino al massimo del CSS).
  const fit = () => {
    input.style.height = 'auto';
    if (input.value) input.style.height = `${input.scrollHeight}px`;
  };
  input.addEventListener('input', fit);
  const send = form.createEl('button', { cls: 'clickable-icon lmp-ai-ask-send', attr: { 'aria-label': t('Chiedi') } });
  setIcon(send, 'send');
  const clear = form.createEl('button', { cls: 'clickable-icon lmp-ai-ask-clear', attr: { 'aria-label': t('Nuova conversazione') } });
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
        // Altro modo di rispondere (chat sulla biblioteca): tiene da sé il contesto in chat.ctx e dice a che punto è.
        r = await askFn(q, chat, (status) => {
          turn.status = status;
          chat.redraw();
        });
      } else {
        // Il contesto si prepara una volta per conversazione (l'articolo resta anche in cache da OpenRouter).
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
  // Il pannello può essere ridisegnato mentre si aspetta la risposta: aggiorna l'ultimo riquadro disegnato.
  chat.redraw = draw;
  draw();
  return box;
}

/**
 * Menu della lampadina: i prompt rapidi, poi la richiesta libera. answer (nei campi «La tua risposta»):
 * { text(), run(job) } — se il campo ha del testo, in cima «Sulla tua risposta»: tradurla in una lingua della biblioteca
 * e i prompt che contengono {risposta}, che lavorano sul testo scritto e non sull'articolo.
 */
function aiMenu(plugin, evt, run, answer) {
  const menu = new Menu();
  const presets = parsePresets(plugin.settings.aiPresets);
  const onAnswer = (p) => /\{risposta\}/i.test(p.prompt);
  const mine = answer && answer.text();
  if (mine) {
    menu.addItem((i) => i.setTitle(t('Sulla tua risposta')).setIsLabel(true));
    for (const [code, name] of BIBLE_LANGS)
      menu.addItem((i) => i.setTitle(t('Traduci in {lingua}', { lingua: name })).setIcon('languages').onClick(() => answer.run({ name: t('Traduzione in {lingua}', { lingua: name }), translate: code, langName: name })));
    for (const p of presets.filter(onAnswer)) menu.addItem((i) => i.setTitle(p.name).setIcon('pencil-line').onClick(() => answer.run(p)));
    menu.addSeparator();
  }
  for (const preset of presets.filter((p) => !answer || !onAnswer(p))) menu.addItem((i) => i.setTitle(preset.name).onClick(() => run(preset)));
  menu.addSeparator();
  const free = (p) => {
    if (!answer || !onAnswer(p)) return run(p);
    if (!answer.text()) return new Notice(t('Scrivi prima la tua risposta nel campo.'));
    answer.run(p);
  };
  menu.addItem((i) => i.setTitle(t('Scrivi tu la richiesta…')).setIcon('pencil').onClick(() => new FreePromptModal(plugin, free).open()));
  menu.showAtMouseEvent(evt);
}

const ANSWER_SYSTEM = `Lavori sul testo che una persona ha scritto per commentare a un'adunanza (campo «La tua risposta»). Esegui la richiesta solo su quel testo, senza aggiungere idee che non ci sono. Rispondi solo con il testo risultante: niente introduzioni, niente virgolette intorno, niente spiegazioni.`;

/**
 * La risposta scritta, rielaborata: job = { translate, langName } (traduzione) o un prompt con {risposta}.
 * reference(codice): la domanda e i paragrafi nella lingua indicata, o null. → testo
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
  if (!out || !out.trim()) throw new Error(t('Risposta vuota dal modello'));
  return out.trim().replace(/^["«“](.*)["»”]$/s, '$1');
}

/** Il risultato sotto il campo: «Sostituisci», «Aggiungi sotto» (le due versioni nello stesso campo), «Copia». */
async function showAnswerRework(plugin, job, { btn, ta, place, reference }) {
  if (btn && btn.disabled) return;
  if (btn) {
    btn.disabled = true;
    btn.addClass('is-loading');
  }
  const box = createDiv('lmp-ai-box');
  const head = box.createDiv('lmp-ai-head');
  const note = head.createDiv({ cls: 'lmp-ai-note', text: `${job.name} · ${t('sto scrivendo…')}` });
  const close = head.createEl('button', { cls: 'clickable-icon lmp-ai-close', attr: { 'aria-label': t('Chiudi') } });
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
    acts.createEl('button', { cls: 'lmp-small-btn', text: t('Sostituisci') }).addEventListener('click', () => put(out));
    acts.createEl('button', { cls: 'lmp-small-btn', text: t('Aggiungi sotto') }).addEventListener('click', () => put(`${ta.value.trim()}\n\n${out}`));
    acts.createEl('button', { cls: 'lmp-small-btn', text: t('Copia') }).addEventListener('click', async () => {
      await navigator.clipboard.writeText(out);
      new Notice(t('Copiato'));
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

/** Richiesta libera per gli spunti: l'ultima resta scritta, per correggerla e riprovare. */
class FreePromptModal extends Modal {
  constructor(plugin, run) {
    super(plugin.app);
    this.plugin = plugin;
    this.run = run;
  }

  onOpen() {
    this.titleEl.setText(t('Cosa vuoi negli spunti?'));
    const ta = this.contentEl.createEl('textarea', { cls: 'lmp-free-prompt', attr: { rows: 3, placeholder: t('Es. un commento che parte dall’immagine, per un bambino') } });
    ta.value = this.plugin.lastFreePrompt || '';
    const go = () => {
      const prompt = ta.value.trim();
      if (!prompt) return ta.focus();
      this.plugin.lastFreePrompt = prompt;
      this.close();
      this.run({ name: t('Richiesta libera'), prompt });
    };
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        go();
      }
    });
    const bar = this.contentEl.createDiv({ cls: 'modal-button-container' });
    bar.createEl('button', { cls: 'mod-cta', text: t('Chiedi') }).addEventListener('click', go);
    window.setTimeout(() => ta.focus(), 50);
  }

  onClose() {
    this.contentEl.empty();
  }
}

/**
 * Chiede gli spunti e li mostra nel riquadro (subito, con "Sto cercando…"): ogni spunto con le fonti usate, che si
 * toccano per aprirle (onSource), "Usa" se c'è un campo di risposta `ta` e "Copia". `place(box)` lo mette in pagina.
 */
async function showAiSuggestions(plugin, preset, getCtx, { btn, ta, place, onSource, onClose }) {
  if (btn && btn.disabled) return;
  if (btn) {
    btn.disabled = true;
    btn.addClass('is-loading');
  }
  const box = createDiv('lmp-ai-box');
  const head = box.createDiv('lmp-ai-head');
  const note = head.createDiv({ cls: 'lmp-ai-note', text: `${preset.name} · ${t('sto cercando nelle fonti…')}` });
  const close = head.createEl('button', { cls: 'clickable-icon lmp-ai-close', attr: { 'aria-label': t('Chiudi gli spunti') } });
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
    note.setText(`${preset.name} · ${t('scegline uno e dillo con parole tue')}${skipped ? ` · ${t('{n} fonti escluse perché troppo lunghe', { n: skipped })}` : ''}`);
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
        const use = acts.createEl('button', { cls: 'lmp-small-btn', text: t('Usa nella risposta') });
        use.addEventListener('click', () => {
          ta.value = ta.value.trim() ? `${ta.value.trim()}\n${c.testo}` : c.testo;
          ta.dispatchEvent(new Event('input'));
          drop();
        });
      }
      const copy = acts.createEl('button', { cls: 'lmp-small-btn', text: t('Copia') });
      copy.addEventListener('click', async () => {
        await navigator.clipboard.writeText(c.testo);
        new Notice(t('Spunto copiato'));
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
 * Contesto per l'AI su alcuni versetti di un capitolo (`d` = bible.getChapter; senza versetti: il capitolo intero):
 * il capitolo, le tue note che citano i versetti e, per ognuno, note di studio, note in calce, "Citato in" e riferimenti.
 * Dei riferimenti a margine e dei "Citato in" solo i più vicini ai versetti scelti (vedi addScriptureSources).
 */
async function verseAiCtx(plugin, d, vs, title, focus) {
  const bible = plugin.bible;
  const at = (v) => ({ book: d.book.num, chapter: d.chapter, verse: v });
  const all = [...d.verseLines.keys()].sort((a, b) => a - b);
  const chosen = vs || all;
  const sources = new SourceList(400000);
  const ids = new Map(all.map((v) => [v, sources.add(bible.refLabel(at(v)), bible.verseText(d, v), { verse: at(v) })]));
  // Il capitolo è uguale per tutte le richieste su questo capitolo: resta in cache (vedi aiChat).
  const shared = sources.items.length;
  const seen = new Set();
  for (const v of chosen)
    for (const e of plugin.noteIndex.lookup(d.book.num, d.chapter, v)) {
      const key = `${e.path}:${e.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.add(t('Mia nota «{name}» (cita {ref})', { name: e.path.split('/').pop().replace(/\.md$/, ''), ref: bible.refLabel(at(v)) }), e.snippet, { note: e.path, line: e.line });
    }
  const about = vs ? [focus, ...vs.map((v) => bible.verseText(d, v))].filter(Boolean).join(' ') : '';
  await addScriptureSources(plugin, chosen.map(at), sources, '', { maxVerses: Infinity, citesFirst: true, about, ...(vs ? {} : { maxMargin: 30, maxCites: 30 }) });
  return {
    title: t('Bibbia, {ref}', { ref: bible.refLabel({ book: d.book.num, chapter: d.chapter }) }),
    question: t('Che cosa impariamo da {ref}?', { ref: title }),
    paragraphIds: chosen.map((v) => ids.get(v)).filter(Boolean),
    focus: focus ? focus.replace(/\s+/g, ' ').trim().slice(0, 1500) : '',
    sources,
    shared,
    notes: [],
  };
}

/** "Bibbia con riferimenti" di un versetto, dentro `sec`: testo dell'edizione 1987, riferimenti a margine e note, con la lettera e la parola. */
async function renderRbi8Verse(plugin, sec, ref, { alive, onRef, refresh, known }) {
  const e = await plugin.rbi8Verse(ref.book, ref.chapter, ref.verse).catch(() => null);
  if (!alive()) return;
  if (e === undefined) {
    // Dati non scaricati: senza un'estensione che li fornisca la sezione non compare.
    if (!plugin.has('downloadReferenceBible')) return (sec.closest('details') || sec).remove();
    sec.createDiv({ cls: 'lmp-rbi-intro', text: t('Testo della Traduzione del Nuovo Mondo con riferimenti (1987), con i riferimenti a margine e le note, da confrontare con la Bibbia per lo studio.') });
    const b = sec.createEl('button', { cls: 'mod-cta lmp-rbi-get', text: t('Scarica (26 MB, una volta sola)') });
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await plugin.ask('downloadReferenceBible', (t) => b.isConnected && b.setText(t));
        new Notice(t('Rbi8 pronta'));
        refresh();
      } catch (err) {
        b.disabled = false;
        if (err.cancelled) return b.setText(t('Scarica (26 MB, una volta sola)'));
        b.setText(t('Riprova a scaricare'));
        new Notice(t('Rbi8: {e}', { e: err.message }));
      }
    });
    return;
  }
  if (!e) {
    sec.createDiv({ cls: 'lmp-empty lmp-small', text: t('Questo versetto non c’è nell’edizione con riferimenti.') });
    return;
  }
  sec.createDiv({ cls: 'lmp-rbi-text', text: e.t });
  // Riferimenti già nella sezione "Riferimenti" (Bibbia per lo studio): si possono nascondere, scelta ricordata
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
      const b = box.createEl('button', { cls: 'lmp-rbi-dup', text: hide ? t('Mostra i {n} già in Riferimenti', { n: dups }) : t('Nascondi i {n} già in Riferimenti', { n: dups }) });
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
      box.createDiv({ cls: 'lmp-rbi-sub', text: t('Note') });
      for (const [letter, word, text] of e.f) row(`*${letter}`, word).appendText(text);
    }
  };
  draw();
}

export { showAnswerRework, reworkAnswer, guidePars, parseGuide, AI_DEFAULT_MODEL, openRouter, withUserStyle, DEFAULT_PRESETS, aiMenu, askAboutSources, renderAskBox, splitCited, showAiSuggestions, GOSPELS, ParallelModal, SourceList, addScriptureSources, highlightParts, leadText, parallelsInChapter, parsePresets, plain, quickDefinition, renderRbi8Verse, suggestComments, verseAiCtx, wordStudy };
