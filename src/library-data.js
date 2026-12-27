import { INDEX_MIRROR, dataDir } from './constants.js';
import { compare, formatDate, intl, lang, t } from './i18n.js';
import { ANSWER_RE, CONTENTS_TITLES, LABEL_KIND, LABEL_WORDS, PAR_ABBR, SHEETS, STUDY_RE, monthIndex } from './content-languages.js';
import { fileAt, folderFiles, readFile, scanHidden, setTemp, subfolders } from './file.js';
import { cleanSnippet, stripFrontmatter, verseCode } from './text.js';

/* ------------------------------------------------------------------ */
/* Biblioteca: tutte le pubblicazioni di JWSTUDY, in stile JW Library  */
/* ------------------------------------------------------------------ */

const LIB_VIEW_TYPE = 'lampada-biblioteca';

const LIB_CATEGORIES = [
  ['bibbie', 'Bibbie'],
  ['libri', 'Libri'],
  ['opuscoli', 'Opuscoli e brochure'],
  ['torre-di-guardia', 'La Torre di Guardia'],
  ['svegliatevi', 'Svegliatevi!'],
  ['guida-per-ladunanza', 'Guida per l’adunanza'],
  ['ministero-del-regno', 'Ministero del Regno'],
  ['perspicacia', 'Perspicacia'],
  ['glossario', 'Glossario'],
  ['indice', 'Indici e guide alle ricerche'],
  ['articoli', 'Articoli'],
  ['volantini', 'Volantini e inviti'],
  ['manuali-e-istruzioni', 'Istruzioni'],
  ['scuole', 'Materiale per le scuole', true],
  ['schemi', 'Schemi'],
  ['annuari', 'Annuari'],
  ['altre', 'Altre pubblicazioni'],
];

// Gruppi di "Citato in" nel pannello di studio, in quest'ordine.
const CITE_CATEGORIES = [
  ['torre-di-guardia', 'La Torre di Guardia'],
  ['svegliatevi', 'Svegliatevi!'],
  ['libri', 'Libri'],
  ['perspicacia', 'Perspicacia'],
  ['opuscoli', 'Opuscoli e brochure'],
  ['guida-per-ladunanza', 'Guida per l’adunanza'],
  ['ministero-del-regno', 'Ministero del Regno'],
  ['articoli', 'Articoli di jw.org'],
  ['video', 'Video'],
  ['annuari', 'Annuari'],
  ['glossario', 'Glossario'],
  ['indice', 'Indici e guide alle ricerche'],
  ['bibbie', 'Bibbie'],
  ['volantini', 'Volantini e inviti'],
  ['manuali-e-istruzioni', 'Istruzioni'],
  ['scuole', 'Materiale per le scuole'],
  ['schemi', 'Schemi'],
  ['altre', 'Altre pubblicazioni'],
];
const CITE_PERIODICALS = new Set(['torre-di-guardia', 'svegliatevi', 'guida-per-ladunanza', 'ministero-del-regno', 'annuari']);

// "**CAPITOLO 23**", "**CANTICO 4**", "**LEZIONE 05**"… nelle prime righe del documento (parole di ogni lingua: content-languages.js)
const DOC_LABEL_RE = new RegExp(`^\\s*(?:\\*\\*|#+\\s*)?(${LABEL_WORDS})[\\s\\u00a0]+(\\d{1,3}|[A-Z])(?:\\*\\*)?\\s*(?:\\^[\\w-]+)?\\s*$`, 'i');

function findDocLabel(body) {
  const lines = body.split('\n');
  let seen = 0;
  for (let i = 0; i < lines.length && seen < 4; i++) {
    if (!lines[i].trim()) continue;
    seen++;
    const m = DOC_LABEL_RE.exec(lines[i]);
    const k = m && LABEL_KIND[m[1].toLowerCase()]; // in italiano (chiave), si traduce dove si mostra
    if (m && !/^\d+$/.test(m[2]) && k !== 'appendice') continue; // lettere solo per le appendici
    if (m) {
      return { kind: k.charAt(0).toUpperCase() + k.slice(1), num: /^\d+$/.test(m[2]) ? +m[2] : m[2].toUpperCase(), line: i }; // «Appendice A»
    }
  }
  return null;
}

/**
 * Sigla della pubblicazione come nei rimandi tra le pubblicazioni: "w23.01" (mensile), "w12 1/3" (quindicinale; in inglese "w12 3/1"),
 * per i libri solo la sigla ("lfb"). Vuota per i video.
 */
function pubRef(symbol, issue, dates) {
  if (!symbol || symbol === 'video') return '';
  const m = /^(\d{2})(\d{2})(\d{2})(\d{2})?$/.exec(issue || '');
  if (!m) return symbol;
  if (!m[4] || m[4] === '00') return `${symbol}${m[2]}.${m[3]}`;
  const [mm, dd] = [+m[3], +m[4]];
  return `${symbol}${m[2]} ${dates === 'md' ? `${mm}/${dd}` : `${dd}/${mm}`}`;
}

/**
 * Pagina stampata del paragrafo pid: pages = [[pid, pagina], ...] (solo i cambi), order = i pid nell'ordine del testo
 * (non sempre crescenti: le didascalie hanno numeri più alti). Prima del primo cambio (es. «ARTICOLO DI STUDIO», messo
 * in cima): la prima pagina. null se non si sa.
 */
function pageAt(pages, pid, order) {
  if (!pages || !pages.length) return null;
  const at = new Map(pages);
  let page = pages[0][1];
  for (const p of order) {
    if (at.has(p)) page = at.get(p);
    if (p === pid) return page;
  }
  return null;
}

const MONTHS = SHEETS.it.months;
/** "19540801" → "1° agosto 1954", "201808" → "agosto 2018" (in inglese "August 1, 1954", "August 2018") */
function issueLabel(key) {
  const m = /^(\d{4})(\d{2})(\d{2})?$/.exec(key || '');
  if (!m) return key;
  const day = m[3] && m[3] !== '00' ? +m[3] : 0;
  if (lang() !== 'it' && +m[2] >= 1 && +m[2] <= 12) {
    const d = new Date(+m[1], +m[2] - 1, day || 1);
    return formatDate(d, day ? { day: 'numeric', month: 'long', year: 'numeric' } : { month: 'long', year: 'numeric' });
  }
  const month = MONTHS[+m[2] - 1] || m[2];
  if (!m[3] || m[3] === '00') return `${month} ${m[1]}`;
  return `${+m[3] === 1 ? '1°' : +m[3]} ${month} ${m[1]}`;
}

/**
 * Scrittura del giorno nel testo di un mese di «Esaminiamo le Scritture ogni giorno»: un titolo "## …" per giorno
 * (es. "## Giovedì 10 dicembre", "## Thursday, December 10"), poi la scrittura e il commento.
 * day: numero del giorno; month: nome del mese, minuscolo, nella lingua della pubblicazione.
 * → { title, theme, codes, text, pid } (codes: codici LLCCCVVV del versetto della scrittura) o null.
 */
function dayTextIn(md, day, month) {
  const lines = md.split('\n');
  const num = new RegExp(`(^|\\D)${day}(\\D|$)`);
  const i = lines.findIndex((l) => /^##\s/.test(l) && l.toLowerCase().includes(month) && num.test(l.slice(3)));
  if (i < 0) return null;
  let end = lines.findIndex((l, j) => j > i && /^#{1,2}\s/.test(l));
  if (end < 0) end = lines.length;
  const block = lines.slice(i + 1, end).map((l) => l.trim()).filter((l) => l && !/^\[\^[^\]]+\]:/.test(l));
  if (!block.length) return null;
  const clean = (l) => cleanSnippet(l.replace(/\s*\^p\d+$/, '').replace(/\[\^[^\]]+\]/g, ''));
  const codes = /bible=(\d{8})(?:-(\d{8}))?/.exec(block[0]);
  return {
    title: lines[i].slice(3).trim(),
    theme: clean(block[0]),
    codes: codes ? [codes[1], codes[2] || ''] : null,
    text: block.slice(1).map(clean).filter(Boolean).join('\n\n'),
    pid: +((/\^p(\d+)$/.exec(block[0]) || [])[1] || 0) || null,
  };
}

/** C'è la pubblicazione (o il numero) vera, non solo paragrafi citati da altre (extract: true). */
const hasOwnDocs = (docs) => docs.some((d) => !d.extract);

const issueOf = (d) => {
  const parts = d.rel.split('/');
  return parts.length >= 4 && /^\d{6,8}$/.test(parts[parts.length - 2]) ? parts[parts.length - 2] : '';
};

class LibraryData {
  /**
   * Scrittura del giorno dalla pubblicazione dell'anno (es26…). undefined = l'opuscolo dell'anno non c'è;
   * null = c'è ma non trovo il giorno. locale: lingua delle pubblicazioni (contentLang), per il nome del mese.
   */
  async dailyText(date, locale) {
    await this.ensureLoaded();
    // Dall'EPUB il simbolo ha l'anno (es26); da altre fonti può essere solo "es": allora l'anno è nel titolo.
    const year = String(date.getFullYear());
    const pub = this.bySym.get(`es${year.slice(2)}`) || [...this.bySym.values()].find((p) => /^es\d*$/i.test(p.symbol) && String(p.title).includes(year));
    if (!pub) return undefined;
    const month = new Intl.DateTimeFormat(locale, { month: 'long' }).format(date).toLowerCase();
    // Prima il documento del mese (titolo "Dicembre"), poi gli altri.
    const docs = [...pub.docs].sort((a, b) => (b.title.toLowerCase() === month) - (a.title.toLowerCase() === month));
    for (const d of docs) {
      const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
      const r = f && dayTextIn(await readFile(this.app, f), date.getDate(), month);
      if (r) return { ...r, d };
    }
    return null;
  }

  /** Articolo di studio della Torre di Guardia per settimana: lunedì → documento della biblioteca. */
  async studyArticles() {
    if (this.weeks) return this.weeks;
    await this.ensureLoaded(); // prima del caricamento non ci sono numeri: niente elenco vuoto tenuto per sempre
    if (this.weeks) return this.weeks;
    const weeks = new Map();
    // Dall'indice di ogni numero: "### Articolo di studio 2-8 novembre 2026" (in inglese "### Study article for
    // November 2-8, 2026", nel documento "Table of Contents") e il link subito sotto.
    for (const d of this.bySym.get('w')?.docs || []) {
      if (!CONTENTS_TITLES.has(d.title)) continue;
      const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
      if (!f) continue;
      const lines = (await readFile(this.app, f)).split('\n');
      lines.forEach((l, i) => {
        const h = STUDY_RE.exec(l);
        const k = h && weekStartFromLabel(h[1], d.issue);
        const link = k && /\[\[([^\]|#]+)/.exec(lines.slice(i + 1, i + 4).join('\n'));
        const art = link && this.byFile.get(link[1].trim());
        if (art) weeks.set(k, art);
      });
    }
    this.weeks = weeks;
    return weeks;
  }

  /** Paragrafi del rimando che ci sono davvero nel documento d (vedi citedParsIn). */
  async citedIn(d, pars, label) {
    const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    return citedParsIn(f ? await readFile(this.app, f) : '', pars, label);
  }

  /** Paragrafi (^pN) del documento, nell'ordine del testo, senza i campi delle risposte. */
  async docPars(d) {
    const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    return docParList(f ? await readFile(this.app, f).catch(() => '') : '');
  }

  /** exact: vedi docParagraphText. */
  async paragraphText(d, par, exact) {
    const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    if (!f) return '';
    return docParagraphText(await readFile(this.app, f), par, exact);
  }

  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.bible = plugin.bible;
    this.pubs = [];
    this.bySym = new Map();
    this.byDocId = new Map();
    this.byFile = new Map();
    this.covers = new Map();
    this.loadPromise = null;
  }

  ensureLoaded() {
    if (!this.loadPromise) this.loadPromise = this.load().catch((e) => ((this.loadPromise = null), Promise.reject(e)));
    return this.loadPromise;
  }

  reset() {
    this.loadPromise = null;
  }

  async load() {
    await this.bible.ensureLoaded();
    const a = this.app.vault.adapter;
    const prefix = this.bible.prefix;
    const pubs = [];
    for (const f of await this.bible.indexFiles()) {
      const name = f.split('/').pop();
      if (!name.endsWith('.json') || name.startsWith('_')) continue;
      let idx;
      try {
        idx = JSON.parse(await a.read(f));
      } catch (e) {
        continue;
      }
      if (!idx || !idx.docs) continue;
      const symbol = idx.symbol || name.replace(/\.json$/, '');
      const docs = Object.entries(idx.docs)
        .filter(([, d]) => d && d.rel && d.title)
        .map(([id, d]) => ({ id: String(id), file: d.file, rel: d.rel, title: d.title, ...(idx.source === 'epub' && { epub: true }), ...(d.extractedFrom && { extract: true }), ...(Array.isArray(d.pages) && d.pages.length && { pages: d.pages }) }));
      // Indici con lo stesso simbolo (w.json dell'esportatore e w.wol.json dei documenti scaricati): una sola
      // pubblicazione; se un documento è in tutti e due vale quello dell'esportatore.
      const same = pubs.find((p) => p.symbol === symbol);
      if (same) {
        const fromWol = name.endsWith('.wol.json'); // documenti scaricati
        const ids = new Set((fromWol ? same.docs : docs).map((d) => d.id));
        if (fromWol) same.docs.push(...docs.filter((d) => !ids.has(d.id)));
        else same.docs = [...docs, ...same.docs.filter((d) => !ids.has(d.id))];
        if (!fromWol) Object.assign(same, { title: (idx.title || symbol).replace(/\s*\(\d{4}\)\s*$/, ''), category: idx.category || same.category, folder: idx.folder || same.folder, year: idx.year || same.year, toc: idx.toc || same.toc });
        continue;
      }
      pubs.push({ symbol, title: (idx.title || symbol).replace(/\s*\(\d{4}\)\s*$/, ''), category: /^yb\d*$/.test(symbol) && (idx.category || 'altre') === 'altre' ? 'annuari' : idx.category || 'altre', folder: idx.folder || symbol, year: idx.year, toc: idx.toc, docs, prefix });
    }
    // Periodici: documenti raggruppati per numero (cartella …/AAAAMMGG/)
    const byDocId = new Map();
    const byFile = new Map();
    for (const pub of pubs) {
      const docs = pub.docs;
      if (docs.filter(issueOf).length > docs.length / 2) {
        const groups = new Map();
        for (const d of docs) {
          const k = issueOf(d) || 'altro';
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(d);
          d.issue = k;
        }
        pub.issues = [...groups.entries()].sort((x, y) => y[0].localeCompare(x[0])).map(([key, list]) => ({ key, docs: list }));
      }
      for (const d of docs) {
        d.pub = pub;
        byDocId.set(d.id, d);
        if (d.file) byFile.set(d.file, d);
      }
    }
    // Stesso titolo (es. due edizioni di Pascete): si distinguono con l'anno, se è diverso, se no col simbolo.
    const sameTitle = new Map();
    for (const p of pubs) sameTitle.set(p.title, [...(sameTitle.get(p.title) || []), p]);
    for (const list of sameTitle.values()) {
      if (list.length < 2) continue;
      const years = new Set(list.map((p) => p.year).filter(Boolean));
      for (const p of list) p.title += ` (${years.size === list.length ? p.year : p.symbol})`;
    }
    pubs.sort((x, y) => compare(x.title, y.title));
    // Mappe nuove a ogni caricamento: cambiando lingua non restano i documenti dell'altra.
    this.byDocId = byDocId;
    this.byFile = byFile;
    this.pubs = pubs;
    this.weeks = null;
    this.bySym = new Map(pubs.map((p) => [p.symbol, p]));
    if (this.temp && this.temp.prefix !== prefix) this.closeTemp(); // un'altra lingua

    // Copertine delle pubblicazioni: .lampada/data/covers/<simbolo>.jpg
    this.symCovers = new Map();
    await scanHidden(this.app, this.coversFolder);
    for (const file of folderFiles(this.app, this.coversFolder)) if (/\.(jpe?g|png|webp)$/i.test(file.name || '')) this.symCovers.set(file.name.replace(/\.[^.]+$/, ''), file);
    // Copertine dei documenti esportati: _media/<simbolo>/<docId>_..._cvr.jpg
    this.covers = new Map();
    for (const dir of subfolders(this.app, `${prefix}_media`)) {
      for (const file of folderFiles(this.app, dir)) {
        const m = /^(\d+)_.*cvr\.(jpe?g|png|webp)$/i.exec(file.name);
        if (m) this.covers.set(m[1], file);
      }
    }
    this.linkTemp();
  }

  /**
   * Apre una pubblicazione senza salvarla (hook readPub): { symbol, title, category, toc, docs, others, files, cover }.
   * docs come in un indice ({ id: { file, rel, title, pages } }); others: documenti di altre pubblicazioni che cita
   * ({ simbolo: { title, category, docs } }); files: [[percorso relativo, Uint8Array]]; cover: Uint8Array.
   * Non entra in this.pubs: niente ricerca, elenchi, numeri nuovi. Si trova con pubOf e dagli id dei documenti.
   * ponytail: una alla volta, la prossima prende il suo posto; se ne servono di più, una Map con un limite di memoria.
   */
  async openTemp(r) {
    await this.ensureLoaded();
    this.closeTemp();
    const prefix = this.bible.prefix;
    const own = (docs, pub) => Object.entries(docs || {}).map(([id, d]) => ({ id: String(id), file: d.file, rel: d.rel, title: d.title, pub, ...(Array.isArray(d.pages) && d.pages.length && { pages: d.pages }) }));
    const pub = { symbol: r.symbol, title: r.title || r.symbol, category: r.category || 'altre', folder: r.symbol, toc: r.toc, prefix, temp: true };
    pub.docs = own(r.docs, pub);
    const key = pub.docs.length ? issueOf(pub.docs[0]) : '';
    if (key) {
      pub.title = pub.title.replace(/\s*\(?\d{4}\)?$/, ''); // l'anno del titolo è quello di un altro numero
      for (const d of pub.docs) d.issue = key;
      pub.issues = [{ key, docs: pub.docs }];
    }
    const extracts = [];
    for (const [symbol, o] of Object.entries(r.others || {})) {
      const p = this.bySym.get(symbol) || { symbol, title: o.title || symbol, category: o.category || 'altre', folder: symbol, docs: [], prefix };
      for (const d of own(o.docs, p)) extracts.push({ ...d, extract: true, ...(issueOf(d) && { issue: issueOf(d) }) });
    }
    setTemp([...r.files.map(([rel, data]) => [prefix + rel, data]), ...(r.cover ? [[`${prefix}_media/${r.symbol}/lampada-cover.jpg`, r.cover]] : [])]);
    pub.cover = r.cover ? fileAt(this.app, `${prefix}_media/${r.symbol}/lampada-cover.jpg`) : null;
    this.temp = pub;
    this.tempExtracts = extracts;
    this.linkTemp();
    return pub;
  }

  /** Mette i documenti della pubblicazione temporanea nelle mappe (di nuovo dopo ogni load). */
  linkTemp() {
    this.tempOver = [];
    if (!this.temp) return;
    const put = (d) => {
      this.tempOver.push([d, this.byDocId.get(d.id), this.byFile.get(d.file)]);
      this.byDocId.set(d.id, d);
      if (d.file) this.byFile.set(d.file, d);
    };
    for (const d of this.tempExtracts) if (!this.byDocId.has(d.id)) put(d);
    for (const d of this.temp.docs) put(d);
  }

  closeTemp() {
    if (!this.temp) return;
    // Al contrario: torna quello che c'era prima (es. l'estratto del vault)
    for (const [d, byId, byFile] of (this.tempOver || []).reverse()) {
      if (this.byDocId.get(d.id) === d) byId ? this.byDocId.set(d.id, byId) : this.byDocId.delete(d.id);
      if (this.byFile.get(d.file) === d) byFile ? this.byFile.set(d.file, byFile) : this.byFile.delete(d.file);
    }
    this.temp = null;
    this.tempExtracts = this.tempOver = [];
    setTemp();
  }

  /** Pubblicazione col simbolo (e numero, se c'è): quella aperta senza salvarla, o quella della biblioteca. */
  pubOf(symbol, issue = '') {
    const p = this.temp;
    return p && p.symbol === symbol && (!p.issues || p.issues[0].key === issue) ? p : this.bySym.get(symbol);
  }

  get coversFolder() {
    return `${dataDir(this.plugin.settings)}/covers`;
  }

  /**
   * Toglie dal vault una pubblicazione, o un solo numero (issue): note, immagini, voci degli indici e di
   * index/_sources.json (così si può scaricare di nuovo). La Bibbia in uso non si toglie. Poi ricarica tutto.
   */
  async remove(symbol, issue = '') {
    const pub = this.bySym.get(symbol);
    if (!pub) return;
    if (symbol === this.bible.symbol) throw new Error(t('This is the Bible you’re using: choose another one before removing it.'));
    const a = this.app.vault.adapter;
    const prefix = this.bible.prefix;
    const docs = issue ? pub.issues?.find((i) => i.key === issue)?.docs || [] : pub.docs;
    const ids = new Set(docs.map((d) => d.id));
    const files = new Set(docs.map((d) => d.rel));
    // Cartelle tutte di questa pubblicazione: un nome semplice, non usato da altre né dalla Bibbia in uso
    const own = (f) => f && !/[\\/]|^\.|^_/.test(f) && f !== INDEX_MIRROR && f !== this.bible.folder && !this.pubs.some((q) => q !== pub && q.folder === f);
    for (const f of await this.bible.indexFiles()) {
      let idx;
      try {
        idx = JSON.parse(await a.read(f));
      } catch (e) {
        continue;
      }
      if (!idx?.docs || (idx.symbol || f.split('/').pop().replace(/\.json$/, '')) !== symbol) continue;
      for (const id of ids) delete idx.docs[id];
      if (issue && Object.keys(idx.docs).length) {
        await a.write(f, JSON.stringify(idx));
        continue;
      }
      for (const d of Object.values(idx.docs)) if (d?.rel) files.add(d.rel);
      for (const b of Object.values(idx.books || {})) for (const r of [b.rel, b.versesFile]) if (r) files.add(r);
      for (const v of Object.values(idx.verses || {})) if (v?.chapter) files.add(v.chapter);
      const extra = idx.files || [];
      for (const r of Array.isArray(extra) ? extra : Object.values(extra).flat()) if (typeof r === 'string') files.add(r);
      await a.remove(f).catch(() => null);
    }
    const media = [...new Set([symbol, pub.folder])].map((m) => `${prefix}_media/${m}`);
    if (!issue) {
      for (const dir of [...new Set([pub.folder, symbol])].filter(own)) if (await a.exists(prefix + dir)) await a.rmdir(prefix + dir, true);
      for (const dir of media) if (await a.exists(dir)) await a.rmdir(dir, true);
      const cover = this.symCovers.get(symbol);
      if (cover) await a.remove(cover.path).catch(() => null);
    } else {
      for (const dir of media) {
        const list = (await a.exists(dir)) ? (await a.list(dir)).files : [];
        for (const f of list) if (ids.has(f.split('/').pop().split('_')[0])) await a.remove(f).catch(() => null);
      }
    }
    for (const r of files) if (await a.exists(prefix + r)) await a.remove(prefix + r).catch(() => null);
    const sp = `${prefix}${INDEX_MIRROR}/_sources.json`;
    if (await a.exists(sp)) {
      const src = JSON.parse(await a.read(sp));
      const low = symbol.toLowerCase();
      for (const [k, r] of Object.entries(src)) if (String(r?.pub || '').toLowerCase() === low && (!issue || (r.issue && issue.startsWith(String(r.issue))))) delete src[k];
      await a.write(sp, JSON.stringify(src, null, 2));
    }
    await this.plugin.refresh();
  }

  pubCover(p) {
    return this.symCovers.get(p.symbol) || this.coverOf(p.issues ? p.issues[0].docs : p.docs);
  }

  /** Numero di capitolo/cantico/lezione del documento (letto dalle sue prime righe, poi ricordato). */
  async docLabel(d) {
    if (d.label !== undefined) return d.label;
    const file = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
    d.label = null;
    if (file) {
      try {
        d.label = findDocLabel(stripFrontmatter(await readFile(this.app, file)));
      } catch (e) {
        /* file illeggibile */
      }
    }
    return d.label;
  }

  coverOf(docs) {
    for (const d of docs) if (this.covers.has(d.id)) return this.covers.get(d.id);
    return null;
  }

  /** Categorie con le loro pubblicazioni; all = anche quelle vuote (c'è un catalogo da cui scaricare). */
  categories(all = false) {
    const known = new Map(LIB_CATEGORIES);
    const out = [];
    // local = solo nel vault (materiale che non è in nessun catalogo): vuota non si mostra.
    for (const [id, label, local] of LIB_CATEGORIES) {
      const list = this.pubs.filter((p) => p.category === id);
      if (list.length || (all && !local)) out.push({ id, label, pubs: list });
    }
    const others = this.pubs.filter((p) => !known.has(p.category));
    // label in italiano come quelle di LIB_CATEGORIES: si traduce dove si mostra.
    if (others.length) out.push({ id: 'varie', label: 'Varie', pubs: others });
    return out;
  }
}

const docParList = (md) =>
  [...md.matchAll(/^(.*?)[ \t]+\^p(\d+)[ \t]*$/gm)].filter((m) => !ANSWER_RE.test(m[1].trim())).map((m) => +m[2]);

const LIST_MARK_RE = /^\s*(?:#+|[-*]|\d+\.)\s+/;
/**
 * Testo semplice di un paragrafo (^pN) di un documento della biblioteca. exact: con il numero delle domande («4. …»), cioè
 * con le stesse parole della pagina aperta, contate per le evidenziazioni (vedi wrapDocWords).
 */
function docParagraphText(md, par, exact = false) {
  const m = new RegExp(`^(.*?)[ \\t]+\\^p${par}[ \\t]*$`, 'm').exec(md);
  if (!m) return '';
  const text = m[1]
    .replace(/<sup>\d+<\/sup>/g, '')
    .replace(LIST_MARK_RE, '')
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[\^[^\]\s]+\]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\*\*|__/g, '')
    .replace(/(^|[^\\*])\*([^*\s](?:[^*]*[^*\s\\])?)\*/g, '$1$2') // corsivo
    .replace(/_+/g, (u, at, all) => (u.length > 1 || all[at - 1] === '\\' || (/[\p{L}\p{N}]/u.test(all[at - 1] || '') && /[\p{L}\p{N}]/u.test(all[at + 1] || '')) ? u : ''))
    .replace(/\\([\\`*_\[\]().!-])/g, '$1');
  return (exact ? text : text.replace(LIST_MARK_RE, '')).trim();
}

const CITED_PARS_RE = new RegExp(`${PAR_ABBR}\\s*(\\d+)(?:\\s*[-–]\\s*(\\d+)(?!\\d)(?!\\s*${PAR_ABBR}))?`);

/**
 * Molti documenti della biblioteca sono estratti: solo la parte che un'altra pubblicazione cita. Un rimando può quindi
 * portare a un paragrafo che nel file non c'è. pars: paragrafi del link (^pN); senza, i numeri stampati dell'etichetta
 * («parr. 7-8», cercati tra i <sup>N</sup>; il primo paragrafo non ha il numero). → { pars: quelli che ci sono,
 * missing: il punto citato non c'è }. Un documento senza numeri stampati (es. le voci di Perspicacia) non si giudica.
 */
function citedParsIn(md, pars, label) {
  const have = [...md.matchAll(/\^p(\d+)[ \t]*$/gm)].map((m) => +m[1]);
  if (pars && pars.length) {
    const ok = pars.filter((p) => have.includes(p));
    return { pars: ok, missing: !ok.length };
  }
  const m = CITED_PARS_RE.exec(label || '');
  const byNum = new Map([...md.matchAll(/^\s*(?:\*\*)?<sup>(\d+)<\/sup>.*\^p(\d+)[ \t]*$/gm)].map((x) => [+x[1], +x[2]]));
  if (!m || !byNum.size) return { pars: [], missing: false };
  const out = [];
  for (let n = +m[1]; n <= +(m[2] || m[1]); n++) {
    let p = byNum.get(n);
    if (p == null && n === 1 && byNum.has(2)) p = have.filter((x) => x < byNum.get(2)).pop();
    if (p != null) out.push(p);
  }
  return { pars: out, missing: !out.length };
}

/** Il documento su jw.org (anche nell'app, se c'è), al paragrafo par se si sa. */
function jwFinderUrl(settings, docid, par) {
  return `https://www.jw.org/finder?wtlocale=${settings.bibleLang || 'I'}&docid=${docid}${par ? `&par=${par}` : ''}`;
}

/** La pagina di jw.org di una pubblicazione o di un numero ("w", "202609" → pub=w26&issue=2026-09); quelle solo online vanno lì. */
function jwPubUrl(settings, symbol, issue = '') {
  const m = /^(\d{2})(\d{2})(\d{2})(\d{2})?$/.exec(issue || '');
  const pub = m ? `${symbol}${m[2]}&issue=${m[1]}${m[2]}-${m[3]}${m[4] ? `-${m[4]}` : ''}` : encodeURIComponent(symbol);
  return `https://www.jw.org/finder?wtlocale=${settings.bibleLang || 'I'}&pub=${pub}&srcid=share`;
}

/**
 * Periodici per anno, dal più recente: numeri della biblioteca (pubs con issues) e gruppi del catalogo che finiscono con
 * l'anno ("Svegliatevi! 2026"), insieme. [{ year, have: [{ p, iss }], groups }]; year '' = numeri senza data, in fondo.
 */
function issueYears(pubs, groups = []) {
  const years = new Map();
  const at = (y) => years.get(y) || years.set(y, { year: y, have: [], groups: [] }).get(y);
  for (const p of pubs) for (const iss of p.issues || []) at((/^\d{4}/.exec(iss.key) || [''])[0]).have.push({ p, iss });
  for (const g of groups) at(yearOfGroup(g)).groups.push(g);
  return [...years.values()].sort((a, b) => b.year.localeCompare(a.year));
}
const yearOfGroup = (g) => (/\b(\d{4})\s*$/.exec(g.title || '') || ['', ''])[1];

/**
 * Numeri di un anno, scaricati ({ p, iss }) e solo nel catalogo ({ x }), in un elenco solo dal più recente. Un numero di
 * cui ci sono solo paragrafi citati da altre pubblicazioni conta come da scaricare.
 */
function mergeIssues(have, list) {
  const same = (h, x) => h.p.symbol.toLowerCase() === x.symbol.toLowerCase() && (h.iss.key.startsWith(x.issue) || x.issue.startsWith(h.iss.key));
  const out = new Map(have.map((h) => [`${h.p.symbol}|${h.iss.key}`, h]));
  for (const x of list) {
    if (!x || !x.symbol || !x.issue) continue;
    const h = have.find((y) => same(y, x));
    if (h && hasOwnDocs(h.iss.docs)) continue;
    if (h) out.delete(`${h.p.symbol}|${h.iss.key}`);
    out.set(`${x.symbol}|${x.issue}`, { x });
  }
  const key = (o) => (o.x ? o.x.issue : o.iss.key).padEnd(8, '0');
  return [...out.values()].sort((a, b) => key(b).localeCompare(key(a)));
}

/* ---------------- settimana delle adunanze ---------------- */

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Lunedì della settimana di una data, "2026-11-02". */
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoDate(d);
}

/**
 * "2-8 novembre", "26 gennaio–1° febbraio", "30 novembre 2026 – 6 dicembre 2026", "28 (5-11 settembre 2022)"
 * → lunedì di quella settimana. Anche in inglese, col mese prima: "NOVEMBER 3-9", "JANUARY 26–FEBRUARY 1",
 * "DECEMBER 29, 2025–JANUARY 4, 2026", e in spagnolo: "26 DE ENERO A 1 DE FEBRERO", "del 2 al 8 de marzo de 2026". Senza anno vale quello del numero (AAAAMM), +1 se il mese è già dell'anno dopo.
 */
function weekStartFromLabel(text, issue) {
  const clean = String(text || '').replace(/<sup>o<\/sup>|\.?[°º]|\\/g, '');
  let m = /^\s*(?:\d+\s*\(\s*)?(?:para la semana\s+)?(?:del\s+)?(\d{1,2})(?:\s*(?:[-–]|al?\s)\s*\d{1,2})?\s+(?:de\s+)?([a-z]+)(?:\s+(?:del?\s+)?(\d{4}))?/i.exec(clean);
  let day = m && m[1];
  let mon = m && m[2];
  let yr = m && m[3];
  if (!m && (m = /^\s*(?:\d+\s*\(\s*)?([a-z]+)\s+(\d{1,2})(?:\s*[-–]\s*\d{1,2}(?!\d))?(?:\s*,\s*(\d{4}))?/i.exec(clean))) [, mon, day, yr] = m;
  const month = m ? monthIndex(mon) : -1;
  if (month < 0) return null;
  let year = yr ? +yr : +String(issue || '').slice(0, 4);
  if (!yr && +String(issue).slice(4, 6) - 1 - month > 6) year++;
  return year ? mondayOf(new Date(year, month, +day)) : null;
}

/** "2026-11-02" → "2–8 novembre 2026", "30 novembre – 6 dicembre 2026"; nella lingua dell'interfaccia ("November 2 – 8, 2026"). */
function weekLabel(iso) {
  const a = new Date(`${iso}T12:00:00`);
  const b = new Date(a);
  b.setDate(a.getDate() + 6);
  if (lang() !== 'it') return intl(Intl.DateTimeFormat, { day: 'numeric', month: 'long', year: 'numeric' }).formatRange(a, b);
  const day = (d) => (d.getDate() === 1 ? '1°' : String(d.getDate()));
  if (a.getMonth() === b.getMonth()) return `${day(a)}–${day(b)} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  const ya = a.getFullYear() !== b.getFullYear() ? ` ${a.getFullYear()}` : '';
  return `${day(a)} ${MONTHS[a.getMonth()]}${ya} – ${day(b)} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
}

/**
 * HTML di un documento della Guida per l'adunanza (.jwpub) → elenco di blocchi:
 * { k: 'h1'|'h2'|'h3'|'p'|'f', s: 'teal'|'gold'|'maroon', song, x: [segmento…], f: [tt…] } e le immagini
 * { k: 'img', file, alt, cap } (file nel .jwpub, testo alternativo, didascalia).
 * Segmenti: testo | [testo, codice, codiceFine] (Bibbia) | { t, doc, a, b } (pubblicazione, paragrafi a-b) | { t, url }
 * Con epub = { bible, files } legge l'HTML di un EPUB: versetti dalle note "#citationN", rimandi
 * { t, ex: [paragrafo…] } col testo citato nei file "-extracted.xhtml" (files: nome → testo).
 */
function parseMeetingHtml(html, epub) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  for (const el of doc.querySelectorAll('[data-pid], figure img')) {
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') || '';
      const file = (/^jwpub-media:\/\/(.+)$/.exec(src) || [])[1] || (epub && /^images\//.test(src) && src.split('/').pop());
      const cap = el.closest('figure').querySelector('figcaption');
      if (file) out.push({ k: 'img', file, alt: (el.getAttribute('alt') || '').trim(), cap: cap ? cap.textContent.replace(/\s+/g, ' ').trim() : '' });
      continue;
    }
    if ((el.parentElement && el.parentElement.closest('[data-pid]')) || el.closest('figcaption')) continue;
    const cls = el.getAttribute('class') || '';
    const item = { k: /\bgen-field\b/.test(cls) ? 'f' : el.tagName.toLowerCase() };
    const sec = /du-color--(teal|gold|maroon)/.exec(cls);
    if (sec) item.s = sec[1];
    if (/dc-icon--music/.test(cls)) item.song = 1;
    if (item.k === 'f') {
      item.f = [...el.querySelectorAll('textarea')].map((t) => t.id).filter(Boolean);
      if (item.f.length) out.push(item);
      continue;
    }
    const x = [];
    const add = (t) => (typeof x[x.length - 1] === 'string' ? (x[x.length - 1] += t) : x.push(t));
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) add(c.textContent);
        else if (c.nodeType === 1 && c.tagName !== 'TEXTAREA') {
          const b = c.tagName === 'A' && /^jwpub:\/\/b\/[^/]+\/(\d+):(\d+):(\d+)(?:-(\d+):(\d+):(\d+))?/.exec(c.getAttribute('href') || '');
          const pub = !b && c.tagName === 'A' && /^jwpub:\/\/p\/[A-Z]+:(\d+)\/(?:(\d+)(?:-(\d+))?)?/.exec(c.getAttribute('href') || '');
          const url = !b && !pub && c.tagName === 'A' && /^https?:\/\//.test(c.getAttribute('href') || '') && c.getAttribute('href');
          const ev = epub && !b && !pub && !url && c.tagName === 'A' && epubLink(epub, doc, c);
          if (b) x.push([c.textContent, verseCode(b[1], b[2], b[3]), b[4] ? verseCode(b[4], b[5], b[6]) : '']);
          else if (pub) x.push({ t: c.textContent, doc: pub[1], a: +pub[2] || 0, b: +pub[3] || +pub[2] || 0 });
          else if (url) x.push({ t: c.textContent, url });
          else if (ev) x.push(ev);
          else walk(c);
        }
      }
    };
    walk(el);
    if (typeof x[0] === 'string') x[0] = x[0].replace(/^\s+/, '');
    if (typeof x[x.length - 1] === 'string') x[x.length - 1] = x[x.length - 1].replace(/\s+$/, '');
    item.x = x.filter((t) => t !== '');
    if (item.x.length) out.push(item);
  }
  return out;
}

/**
 * Link dell'EPUB → segmento: "#citationN" → [testo, codice, codiceFine] dal riferimento della nota, es. "(Ger. 49:1-50:46)";
 * "NNN-extracted.xhtml#pcitationN" → { t, ex } con i paragrafi del testo citato (al massimo ~3000 caratteri). Altrimenti null.
 */
function epubLink(epub, doc, link) {
  const href = link.getAttribute('href') || '';
  if (/^#citation\d+$/.test(href)) {
    const note = doc.getElementById(href.slice(1));
    const m = /^\((.+?)(?:\s*[-–,]\s*(?:(\d+):)?(\d+))?\)$/.exec(((note && note.querySelector('strong')) || {}).textContent || '');
    const r = m && epub.bible.parseReference(m[1]);
    if (!r || !r.verse) return null;
    const a = verseCode(r.book, r.chapter, r.verse);
    return [link.textContent, a, m[3] ? verseCode(r.book, m[2] || r.chapter, m[3]) : a];
  }
  const p = /^([^#]+-extracted\.xhtml)#(pcitation\d+)$/.exec(href);
  const html = p && epub.files[p[1]];
  if (!html) return null;
  const cache = (epub.parsed = epub.parsed || {});
  const ext = (cache[p[1]] = cache[p[1]] || new DOMParser().parseFromString(html, 'text/html'));
  const mark = ext.getElementById(p[2]);
  const box = mark && mark.closest('.extPubRef');
  if (!box) return null;
  const out = [];
  let n = 0;
  for (const el of box.querySelectorAll('p')) {
    if (n > 3000 || el.closest('.extScrpCite') || el === mark.closest('p')) continue;
    const t = el.textContent.replace(/[ \t\r\n]+/g, ' ').trim();
    if (t) out.push(t), (n += t.length);
  }
  return out.length ? { t: link.textContent, ex: out } : null;
}

export { dayTextIn, LIB_VIEW_TYPE, LIB_CATEGORIES, CITE_CATEGORIES, CITE_PERIODICALS, DOC_LABEL_RE, findDocLabel, MONTHS, issueLabel, pageAt, pubRef, LibraryData, hasOwnDocs, docParagraphText, docParList, citedParsIn, jwFinderUrl, jwPubUrl, issueYears, mergeIssues, yearOfGroup, isoDate, mondayOf, weekStartFromLabel, weekLabel, parseMeetingHtml };
