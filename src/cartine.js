import { t } from './lingua.js';
import { dataDir } from './costanti.js';
import { folderFiles } from './file.js';
import { mapWords } from './lingue-contenuti.js';

/*
 * Cartine della biblioteca, per la scheda «Cartine» di SCRABB. Tre fonti, unite per luogo:
 * - l'«Indice delle cartine» di Perspicacia: luogo → articoli; negli articoli la cartina è l'immagine con «CARTINA: …»;
 * - l'«Indice dei nomi» di un atlante: luogo → pagina e quadrato della griglia («Abila **29** F5»);
 * - i documenti con un disegno SVG e l'elenco «Luoghi indicati sulla cartina» (appendici della Bibbia per lo studio).
 * Dove si trova un luogo sulla cartina: il punto segnato nella sua scheda (campo `posizioni`); se non c'è, quello trovato
 * da Lampada (centro del quadrato della griglia, o la scritta col suo nome nei testi letti sulle cartine,
 * `map-labels.json` nei dati ricavati: { maps: { immagine: [[testo, x, y, larghezza, altezza]] } } in % dell'immagine,
 * size: { immagine: [larghezza, altezza] } in pixel).
 * Coordinate geografiche dei luoghi (cartina navigabile): `places-geo.json` nei dati ricavati,
 * { places: { nome: [lat, lon, fonte] } }; fonte 'c' = ricavata dalle cartine, quindi approssimativa.
 */

const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Nell'indice il nome comune va dopo la virgola: «Carmelo, M.» → «Monte Carmelo», «Rosso, Mar» → «Mar Rosso».
// ponytail: solo le abbreviazioni dell'indice italiano e di quello spagnolo; nelle altre lingue il nome resta com'è scritto.
const EXPAND = {
  'M.': 'Monte', 'Mt.': 'Monte', 'M. dell’': 'Monte dell’', 'M. degli': 'Monte degli', 'Mti di': 'Monti di', 'Mti del': 'Monti del',
  'V. del t.': 'Valle del torrente', 'V. del t. di': 'Valle del torrente di', 'V. del t. d’': 'Valle del torrente d’', fiume: 'Fiume',
  'Mte.': 'Monte', 'Mte. de los': 'Monte de los', 'Mtes.': 'Montes', 'Mts.': 'Montes', 'Mts. de': 'Montes de', 'Mts. del': 'Montes del',
};
const GENERIC = /^(Monte|Monti|Monti della|Lago|Lago di|Mar|Mare di|Mar di|Golfo|Golfo di|Pianura di|Pianure di|Bassopiano di|Deserto|Deserto di|Deserto della|Deserto del|Regno di|Piscina di|Valle di|Valle del|Isola di|Giardino di|Pozzo di|Caverna di|Città di|Città del|Mercato|Golfo de|Isla|Isla de|Llanuras? de|Llanura baja de|Desierto de|Reino de|Estanque de|Valle de|Pozo de|Cueva de|Ciudad de|Fuente de|Casa de|Mar de)$/;

/** Righe dell'indice: «Afec (Efraim): [[it_…|1:737]], [[it_…]]» → [{ raw, files }]. */
function parseMapIndex(md) {
  const out = [];
  for (const line of String(md).split('\n')) {
    const m = /^([^[\]:]+?):\s*(\[\[.*)$/.exec(line.trim());
    if (!m) continue;
    const files = [...new Set([...m[2].matchAll(/\[\[([^\]|#]+)/g)].map((x) => x[1].trim()))];
    if (files.length) out.push({ raw: m[1].trim(), files });
  }
  return out;
}

/** Nome e altri nomi di una riga: «Dibon, Dibon-Gad» → Dibon (anche Dibon-Gad); «Ulivi, M. degli» → Monte degli Ulivi. */
function splitName(raw) {
  const c = /^(.+?), (.+)$/.exec(raw);
  if (!c) return [raw];
  const [, a, b] = c;
  const join = (x, y) => `${x}${x.endsWith('’') ? '' : ' '}${y}`;
  if (EXPAND[b]) return [join(EXPAND[b], a)];
  if (GENERIC.test(b)) return [join(b, a)];
  if (/^[a-zà-ù]/.test(b)) return [`${a} ${b}`]; // «Casa per legare, dei pastori»
  return raw.split(', ');
}

/**
 * Luoghi dell'indice, uno per riga: { name, aliases, files }. Tra parentesi c'è di solito la zona che distingue due luoghi
 * con lo stesso nome («Afec (Efraim)», «Afec (Aser)»): resta nel nome. Se il nome è uno solo, la parentesi va tra gli altri
 * nomi («Asia (romana)» → Asia). Due righe con un nome in comune sono lo stesso luogo («Tebe, No, No-Amon» e
 * «No, No-Amon, Tebez»): diventano una, chiamata col nome che non è mai un altro nome (Tebe). Un nome che ha una riga
 * tutta sua è un luogo diverso (Tebez): non diventa un altro nome di nessuno.
 */
function placeEntries(rows) {
  const parsed = rows.map((r) => ({ names: splitName(r.raw), files: r.files }));
  const bases = new Map();
  for (const p of parsed) {
    const base = fold(p.names[0].replace(/\s*\(.*\)$/, ''));
    bases.set(base, (bases.get(base) || 0) + 1);
  }
  for (const p of parsed) {
    const paren = /^(.+?) \((.+)\)$/.exec(p.names[0]);
    if (paren && bases.get(fold(paren[1])) === 1) p.names.unshift(paren[1]);
  }
  const alone = new Set(parsed.filter((p) => p.names.length === 1).map((p) => fold(p.names[0])));
  for (const p of parsed) if (p.names.length > 1) p.names = [p.names[0], ...p.names.slice(1).filter((n) => !alone.has(fold(n)))];
  const isAlias = new Set(parsed.flatMap((p) => p.names.slice(1).map(fold)));
  const groups = [];
  const byName = new Map();
  for (const p of parsed) {
    const g = p.names.map((n) => byName.get(fold(n))).find(Boolean) || (groups.push({ names: [], files: [] }), groups[groups.length - 1]);
    for (const n of p.names) if (!g.names.some((x) => fold(x) === fold(n))) g.names.push(n);
    for (const f of p.files) if (!g.files.includes(f)) g.files.push(f);
    for (const n of p.names) byName.set(fold(n), g);
  }
  return groups.map((g) => {
    const name = g.names.find((n) => !isAlias.has(fold(n))) || g.names[0];
    return { name, aliases: g.names.filter((n) => n !== name), files: g.files };
  });
}

/** Le cartine di un articolo: ![[immagine]] seguita dalla didascalia «CARTINA: titolo». */
function mapImages(md) {
  const lines = String(md).split('\n');
  const heads = mapWords('caption').map(fold);
  const out = [];
  lines.forEach((l, i) => {
    const img = /^!\[\[([^\]|]+\.(?:jpe?g|png|webp|gif))/i.exec(l.trim());
    if (!img) return;
    for (const c of lines.slice(i + 1, i + 4)) {
      const plain = c.replace(/\*\*/g, '').replace(/\s*\^p\d+\s*$/, '').trim();
      if (!plain) continue;
      const head = heads.find((h) => fold(plain).startsWith(h));
      if (head) out.push({ img: img[1].trim(), title: plain.slice(head.length).trim() });
      break;
    }
  });
  return out;
}

/** Immagini di un documento, nell'ordine: ![[nome.ext]]. */
const embeds = (md) => [...String(md).matchAll(/^!\[\[([^\]|]+\.(?:jpe?g|png|webp|gif|svg))/gim)].map((m) => m[1].trim());

/** «MAR GRANDE» → «Mar Grande» (solo i nomi tutti maiuscoli). */
function nice(s) {
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s(’'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/ (Di|De|Del|Dei|Della|Degli|D’|E|Al|La) /g, (m) => m.toLowerCase());
}

/**
 * Nome di un elenco: «Tadmor (Palmira)» → [Tadmor, Palmira]; «MAR GRANDE, MARE DEI FILISTEI» → [Mar Grande, Mare dei Filistei];
 * «Betania al di là del Giordano (?)» → [Betania al di là del Giordano]. Tra parentesi c'è un altro nome, non la zona.
 */
function listNames(raw) {
  let s = raw.replace(/[_*]/g, '').replace(/\s*\(\?\)/g, '').trim();
  const alts = [];
  for (let m; (m = /\s*\(([^()]+)\)\s*$/.exec(s)); s = s.slice(0, m.index).trim()) alts.unshift(...m[1].split(/,\s*/));
  // «M. Carmelo» → «Monte Carmelo»; un nome minuscolo è una voce della legenda («rame»), non un luogo.
  // ponytail: abbreviazioni italiane, come EXPAND.
  return [...s.split(/,\s*/), ...alts].map((n) => nice(n.trim()).replace(/^M\.\s/, 'Monte ').replace(/^Mti\s/, 'Monti ')).filter((n) => /^\p{Lu}/u.test(n));
}

/** L'elenco «Luoghi indicati sulla cartina» di un documento: un nome (con gli altri nomi) per riga. */
function placeList(md) {
  const lines = String(md).split('\n');
  const heads = mapWords('places').map(fold);
  const at = lines.findIndex((l) => heads.includes(fold(l.replace(/[-*#_\s]+/g, ' ')).replace(/\s*\^p\d+$/, '').trim()));
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) {
    if (!l.trim()) continue;
    const m = /^-\s+(.+?)\s*(?:\^p\d+)?$/.exec(l.trim());
    if (!m || /^\*\*/.test(m[1])) break; // fine dell'elenco: un altro titolo («Nella cronologia») o del testo
    const names = listNames(m[1]);
    if (names.length) out.push(names);
  }
  return out;
}

/**
 * «Indice dei nomi» di un atlante: «Afec (Antipatride) [Efraim] **11** E6; **17** D8» →
 * { names: ['Afec (Efraim)', 'Antipatride'], refs: [{ page: 11, cells: [[4, 5]] }, …] } (colonna e riga da 0);
 * «Acmeta (Vedi Ecbatana)» → { names: ['Ecbatana', 'Acmeta'], refs: [] }. Tra quadre la zona, tra tonde gli altri nomi.
 */
function parseNameIndex(md) {
  const see = fold(t('Vedi'));
  const out = [];
  for (const line of String(md).split('\n')) {
    const l = line.replace(/\s*\^p\d+\s*$/, '').replace(/\\([[\]()])/g, '$1').trim();
    const star = l.indexOf('**');
    let s = (star < 0 ? l : l.slice(0, star)).trim();
    const refs = star < 0 ? [] : [...l.slice(star).matchAll(/\*\*(\d+)\*\*([^*]*)/g)].map((m) => ({
      page: +m[1],
      cells: [...m[2].matchAll(/\b([A-Z])(\d{1,2})\b/g)].map((c) => [c[1].charCodeAt(0) - 65, +c[2] - 1]),
    }));
    let zone = '';
    const q = /\s*\[([^\]]+)\]/.exec(s);
    if (q) [zone, s] = [q[1], (s.slice(0, q.index) + s.slice(q.index + q[0].length)).trim()];
    let target = '';
    const alts = [];
    const p = /\s*\(([^()]+)\)$/.exec(s);
    if (p) {
      s = s.slice(0, p.index).trim();
      if (fold(p[1]).startsWith(`${see} `)) target = p[1].slice(see.length + 1).trim();
      else if (p[1] !== '?') alts.push(...p[1].split(/,\s*/));
    }
    if (!s || (!refs.length && !target) || s.length > 60) continue;
    const base = splitName(s);
    const main = zone ? `${base[0]} (${zone})` : base[0];
    out.push({ names: target ? [target, main] : [main, ...base.slice(1), ...alts], refs });
  }
  return out;
}

/**
 * Griglia di una cartina: quadrati uguali a partire dall'angolo in alto a sinistra, con le lettere ai bordi in alto e in
 * basso e i numeri a sinistra e a destra, ognuna al centro del suo quadrato. Basta leggerne due: ognuna dice quanto è
 * grande un quadrato (in pixel, size = [larghezza, altezza]); vale la media delle stime vicine alla mediana.
 * → { cw, ch (lato del quadrato in % di larghezza e altezza), cols, rows } o null.
 */
function gridOf(labels, size) {
  if (!size) return null;
  const [W, H] = size;
  const est = [];
  for (const [s, x, y] of labels || []) {
    const v = String(s).trim();
    if (/^[A-N]$/.test(v) && (y < 4 || y > 96)) est.push((x * W) / 100 / (v.charCodeAt(0) - 64.5));
    else if (/^\d{1,2}$/.test(v) && (x < 4 || x > 96)) est.push((y * H) / 100 / (+v - 0.5));
  }
  if (!est.length) return null;
  const mid = [...est].sort((a, b) => a - b)[Math.floor(est.length / 2)];
  const ok = est.filter((e) => Math.abs(e - mid) < mid * 0.08);
  const side = ok.reduce((a, b) => a + b, 0) / ok.length;
  // Una stima sola vale se l'immagine contiene un numero intero di quadrati in tutte e due le direzioni.
  const whole = (n) => Math.abs(n - Math.round(n)) < 0.12;
  if (ok.length < 2 && !(whole(W / side) && whole(H / side))) return null;
  return { cw: (side / W) * 100, ch: (side / H) * 100, cols: Math.round(W / side), rows: Math.round(H / side) };
}

const inGrid = (g, [c, r]) => c < g.cols && r < g.rows;
const cellAt = (g, [c, r]) => ({ x: (c + 0.5) * g.cw, y: (r + 0.5) * g.ch });

/**
 * Griglia di una cartina dell'atlante senza le scritte lette, dall'«Indice dei nomi»: quadrati uguali dall'angolo in alto
 * a sinistra, tante colonne quanto l'ultima lettera citata (se le righe non bastano, comandano le righe citate).
 * `pages`: [{ page, c, r }] = ultima colonna e riga citate per pagina di un documento; `images`: [[immagine, W, H]].
 * Le pagine con la stessa ultima colonna sono la stessa cartina su due pagine; a ogni gruppo va l'immagine con le
 * proporzioni più vicine, una diversa per gruppo. → Map(pagina → { img, grid }).
 * ponytail: tarata sull'atlante italiano (13 cartine su 14 uguali a quelle dalle scritte); è una stima.
 */
function guessGrids(pages, images) {
  const groups = new Map();
  for (const p of pages) {
    const g = groups.get(p.c) || groups.set(p.c, { c: p.c, r: 0, pages: [] }).get(p.c);
    g.r = Math.max(g.r, p.r);
    g.pages.push(p.page);
  }
  const cost = (g, [, W, H]) => {
    const rows = (H * g.c) / W;
    return rows >= g.r - 0.5 ? Math.abs(rows - g.r) : 1 + Math.abs((W * g.r) / H - g.c);
  };
  const pairs = [...groups.values()].flatMap((g) => images.map((im) => ({ g, im, d: cost(g, im) }))).sort((a, b) => a.d - b.d);
  const out = new Map();
  const used = new Set();
  const done = new Set();
  for (const { g, im } of pairs) {
    if (done.has(g) || (used.has(im) && images.length >= groups.size)) continue;
    const [img, W, H] = im;
    let side = W / g.c;
    if (Math.round(H / side) < g.r) side = H / g.r;
    const grid = { cw: (side / W) * 100, ch: (side / H) * 100, cols: Math.round(W / side), rows: Math.round(H / side) };
    for (const page of g.pages) out.set(page, { img, grid });
    done.add(g);
    used.add(im);
  }
  return out;
}

/** Testo per il confronto con le scritte delle cartine: «M. Ermon» = «Monte Ermon», solo lettere e cifre. */
const loose = (s) => fold(s).replace(/\bm\.\s*/g, 'monte ').replace(/\bmti\.?\s+/g, 'monti ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Scritte di una cartina da confrontare: ognuna, i suoi pezzi («GIUDEA •Efraim») e quella con la riga sotto («Cesarea di» «Filippo»). */
function labelTexts(labels) {
  const out = [];
  const list = (labels || []).map(([s, x, y, w, h]) => ({ s: String(s), x, y, w, h }));
  for (const l of list) {
    const parts = l.s.split(/\s*[•·+®°*|]\s*/).filter((p) => /\p{L}{2}/u.test(p));
    let from = 0;
    for (const p of parts) {
      const i = l.s.indexOf(p, from);
      from = i + p.length;
      out.push({ s: loose(p), x: parts.length > 1 ? l.x - l.w / 2 + (l.w * (i + p.length / 2)) / l.s.length : l.x, y: l.y });
    }
    const below = list.find((o) => o !== l && o.y > l.y && o.y - l.y < 2.4 * Math.max(l.h, o.h) && Math.abs(o.x - l.x) < (l.w + o.w) / 4);
    if (below) out.push({ s: loose(`${l.s} ${below.s}`), x: (l.x + below.x) / 2, y: (l.y + below.y) / 2, two: true });
  }
  return out.filter((o) => o.s.length > 1);
}

/** Distanza di modifica (Levenshtein), fermandosi oltre max. */
function edits(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Dove sta scritto uno dei nomi sulla cartina: { x, y } in %, o null. Tollera gli errori dell'OCR (una lettera dai 5
 * caratteri, due dai 9; vicino al quadrato della griglia una anche dai 4). Con near (centro del quadrato) vince la
 * scritta più vicina, entro tol. Senza: lo stesso nome scritto due volte (cartina e riquadro ingrandito) dà il primo;
 * due scritte solo somiglianti in punti diversi non danno nessun punto.
 */
function findLabel(texts, names, near = null, tol = Infinity) {
  const keys = [...new Set(names.map((n) => loose(n.replace(/\s*\([^)]*\)/g, ''))))].filter((k) => k.length > 1);
  let best = null;
  let tie = false;
  for (const c of texts)
    for (const k of keys) {
      const max = k.length >= 9 ? 2 : k.length >= 5 || (near && k.length >= 4) ? 1 : 0;
      const d = c.s === k ? 0 : !c.two && k.length >= 4 && ` ${c.s} `.includes(` ${k} `) ? 0.5 : edits(c.s, k, max);
      if (d > max) continue;
      const far = near ? Math.hypot(c.x - near.x, c.y - near.y) : 0;
      if (far > tol) continue;
      const score = d + (near ? far / tol : 0);
      if (!best || score < best.score - 1e-9) [best, tie] = [{ score, x: c.x, y: c.y }, false];
      else if (score > 0 && Math.abs(score - best.score) < 1e-9 && Math.hypot(c.x - best.x, c.y - best.y) > 3) tie = true;
    }
  return best && !tie ? { x: best.x, y: best.y } : null;
}

/**
 * Luoghi di tutte le fonti: righe { names, at: [{ key, x?, y? }] } → gruppi con un nome in comune. Un nome senza zona che
 * ha più luoghi con la zona («Afec»: Afec (Aser), Afec (Efraim)) non unisce niente. Nome del gruppo: il primo della prima
 * riga (le fonti vanno in ordine: Perspicacia, atlante, elenchi).
 */
function groupPlaces(rows) {
  const zoned = new Map();
  for (const r of rows)
    for (const n of r.names) {
      const m = /^(.+?) \(([^)]+)\)$/.exec(n);
      if (m) zoned.set(fold(m[1]), (zoned.get(fold(m[1])) || new Set()).add(fold(n)));
    }
  const ambiguous = (n) => (zoned.get(fold(n)) || new Set()).size > 1;
  const parent = rows.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const byName = new Map();
  rows.forEach((r, i) => {
    for (const n of r.names) {
      if (ambiguous(n)) continue;
      const k = fold(n);
      if (byName.has(k)) parent[root(i)] = root(byName.get(k));
      else byName.set(k, i);
    }
  });
  const groups = new Map();
  rows.forEach((r, i) => {
    const k = root(i);
    if (!groups.has(k)) groups.set(k, { names: [], at: [] });
    const g = groups.get(k);
    for (const n of r.names) if (!g.names.some((x) => fold(x) === fold(n))) g.names.push(n);
    g.at.push(...r.at);
  });
  return [...groups.values()].map((g) => ({ name: g.names[0], aliases: g.names.slice(1), at: g.at }));
}

/** Campo `posizioni` di una scheda: «1200004129_I_cnt_1.jpg 51.2 33.4» → { img, x, y } (in % dell'immagine). */
function parsePositions(list) {
  const out = [];
  for (const s of list) {
    const m = /^(\S+)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/.exec(String(s).trim());
    if (m) out.push({ img: m[1], x: +m[2], y: +m[3] });
  }
  return out;
}

const positionText = (img, x, y) => `${img} ${x.toFixed(1)} ${y.toFixed(1)}`;

/**
 * Tutte le cartine: [{ key (nome dell'immagine), title, pub (titolo della pubblicazione), doc, src,
 * places: [{ name, aliases, x?, y? }] }], per pubblicazione e titolo. x e y: dove l'ha trovato Lampada.
 * Ricalcolate a ogni caricamento della biblioteca (in memoria finché la biblioteca non cambia).
 */
async function loadMaps(plugin) {
  const lib = plugin.library;
  await lib.ensureLoaded();
  if (lib.maps && lib.maps.pubs === lib.pubs) return lib.maps.list;
  const app = plugin.app;
  const a = app.vault.adapter;
  const read = (d) => a.read(`${d.pub.prefix}${d.rel}`).catch(() => '');
  const known = (await plugin.readJson(`${dataDir(plugin.settings)}/map-labels.json`).catch(() => null)) || {};
  const labels = known.maps || {};
  const sizes = known.size || {};
  const texts = new Map();
  const textsOf = (img) => texts.get(img) || (texts.set(img, labelTexts(labels[img])), texts.get(img));
  const auto = (img, names) => findLabel(textsOf(img), names) || {};
  const srcs = new Map();
  const paths = new Map(); // immagine → percorso nel vault (per leggerne le scritte)
  const srcOf = async (pub, img) => {
    if (!srcs.has(img)) {
      let path = null;
      for (const m of new Set([pub.symbol, pub.folder])) if (!path && (await a.exists(`${pub.prefix}_media/${m}/${img}`))) path = `${pub.prefix}_media/${m}/${img}`;
      srcs.set(img, path && a.getResourcePath(path));
      if (path) paths.set(img, path);
    }
    return srcs.get(img);
  };
  const maps = new Map();
  const rows = [];
  const add = (key, props) => {
    if (!maps.has(key)) maps.set(key, { key, places: [], ...props });
    return maps.get(key);
  };

  // 1. Perspicacia: «Indice delle cartine» → articoli con la cartina.
  const want = mapWords('index').map(fold);
  for (const pub of lib.pubs)
    for (const d of pub.docs) {
      if (!want.includes(fold(d.title))) continue;
      const places = placeEntries(parseMapIndex(await read(d)));
      const seen = new Map();
      for (const file of new Set(places.flatMap((p) => p.files))) {
        const doc = lib.byFile.get(file);
        if (!doc) continue;
        const found = [];
        for (const m of mapImages(await read(doc))) {
          const src = await srcOf(doc.pub, m.img);
          if (!src) continue;
          add(m.img, { title: m.title || doc.title, pub: pub.title, doc, src });
          found.push(m.img);
        }
        seen.set(file, found);
      }
      for (const p of places) {
        const names = [p.name, ...p.aliases];
        rows.push({ names, at: p.files.flatMap((f) => seen.get(f) || []).map((key) => ({ key, ...auto(key, names) })) });
      }
    }

  // 2. Atlante: «Indice dei nomi» con pagina e quadrato della griglia.
  const wantNames = mapWords('names').map(fold);
  for (const pub of lib.pubs)
    for (const d of pub.docs) {
      if (!wantNames.includes(fold(d.title))) continue;
      const entries = parseNameIndex(await read(d));
      const pageDocs = new Map();
      // Il primo documento è il frontespizio: la sua immagine a tutta pagina (la copertina) non è una cartina da elencare.
      for (const doc of pub.docs.slice(1)) for (const [, page] of doc.pages || []) (pageDocs.get(page) || pageDocs.set(page, []).get(page)).push(doc);
      const images = new Map();
      for (const doc of new Set([...pageDocs.values()].flat())) {
        const list = [];
        for (const img of embeds(await read(doc))) if (await srcOf(pub, img)) list.push(img);
        images.set(doc, list);
      }
      const grids = new Map();
      const gridAt = (img) => (grids.has(img) ? grids.get(img) : (grids.set(img, gridOf(labels[img], sizes[img])), grids.get(img)));
      // Cartine senza le scritte lette (sul telefono): griglia stimata dall'indice, con la misura dell'immagine.
      const guess = new Map(); // pagina → { img, grid }
      const cited = new Map(); // documento → Map(pagina → { page, c, r })
      for (const e of entries)
        for (const ref of e.refs)
          for (const [c, r] of ref.cells)
            for (const doc of pageDocs.get(ref.page) || []) {
              const m = cited.get(doc) || cited.set(doc, new Map()).get(doc);
              const p = m.get(ref.page) || m.set(ref.page, { page: ref.page, c: 0, r: 0 }).get(ref.page);
              p.c = Math.max(p.c, c + 1);
              p.r = Math.max(p.r, r + 1);
            }
      for (const [doc, pages] of cited) {
        const list = images.get(doc) || [];
        if (!list.length || list.some((img) => labels[img])) continue;
        const dims = [];
        for (const img of list) {
          const s = sizes[img] || (await loadImg(srcs.get(img)).then((i) => [i.naturalWidth, i.naturalHeight], () => null));
          if (s) dims.push([img, ...s]);
        }
        for (const [page, g] of guessGrids([...pages.values()], dims)) guess.set(page, g);
      }
      const gridFor = (page, img) => gridAt(img) || (guess.get(page) && guess.get(page).img === img ? guess.get(page).grid : null);
      const mapOf = (doc, img) => add(img, { title: doc.title, pub: pub.title, doc, src: srcs.get(img), order: images.get(doc).indexOf(img) });
      // Con la griglia: la cartina dove il nome è scritto vicino al suo quadrato; se l'OCR non lo trova, quella che vale
      // per gli altri nomi della stessa pagina (due cartine nello stesso documento).
      const tries = entries.map((e) =>
        e.refs.map((ref) => {
          const cands = (pageDocs.get(ref.page) || []).flatMap((doc) => images.get(doc).map((img) => ({ doc, img })));
          if (!ref.cells.length) return { ref, cands };
          const fit = cands.map((x) => ({ ...x, g: gridFor(ref.page, x.img) })).filter((x) => x.g && inGrid(x.g, ref.cells[0]));
          const hits = fit.map((x) => ({ ...x, ocr: findLabel(textsOf(x.img), e.names, cellAt(x.g, ref.cells[0]), 1.5 * Math.max(x.g.cw, x.g.ch)) }));
          return { ref, fit, hit: hits.find((h) => h.ocr) };
        })
      );
      const votes = new Map();
      for (const list of tries) for (const x of list) if (x.hit) votes.set(`${x.ref.page}|${x.hit.img}`, (votes.get(`${x.ref.page}|${x.hit.img}`) || 0) + 1);
      const vote = (page, x) => votes.get(`${page}|${x.img}`) || 0;
      entries.forEach((e, i) => {
        const at = [];
        for (const x of tries[i]) {
          if (x.ref.cells.length) {
            const c = x.hit || [...x.fit].sort((p, q) => vote(x.ref.page, q) - vote(x.ref.page, p))[0];
            if (!c) continue;
            mapOf(c.doc, c.img);
            at.push({ key: c.img, ...(c.ocr || cellAt(c.g, x.ref.cells[0])) });
          } else {
            // Solo la pagina: una cartina senza griglia (un riquadro) dove c'è scritto il nome.
            for (const c of x.cands.filter((y) => !gridFor(x.ref.page, y.img))) {
              const ocr = findLabel(textsOf(c.img), e.names);
              if (!ocr) continue;
              mapOf(c.doc, c.img);
              at.push({ key: c.img, ...ocr });
            }
          }
        }
        rows.push({ names: e.names, at });
      });
    }

  // 3. Disegni SVG con l'elenco «Luoghi indicati sulla cartina».
  for (const pub of lib.pubs)
    for (const f of folderFiles(app, `${pub.prefix}_media/${pub.symbol}`)) {
      if (!/\.svg$/i.test(f.name)) continue;
      const doc = lib.byDocId.get(f.name.split('_')[0]);
      if (!doc || doc.pub !== pub) continue;
      const list = placeList(await read(doc));
      if (!list.length) continue;
      paths.set(f.name, f.path);
      add(f.name, { title: doc.title, pub: pub.title, doc, src: a.getResourcePath(f.path) });
      for (const names of list) rows.push({ names, at: [{ key: f.name, ...auto(f.name, names) }] });
    }

  const geo = new Map();
  const geoData = await plugin.readJson(`${dataDir(plugin.settings)}/places-geo.json`).catch(() => null);
  const extra = (geoData && geoData.extra) || {};
  for (const [n, [lat, lon, k, r]] of Object.entries((geoData && geoData.places) || {})) geo.set(fold(n), { lat, lon, approx: k === 'c', src: k, ...(r === 'r' ? { region: true } : {}), ...(extra[n] ? { today: extra[n] } : {}) });
  const geoOf = (p) => [p.name, ...p.aliases].map((n) => geo.get(fold(n))).find(Boolean) || {};
  for (const p of groupPlaces(rows))
    for (const at of p.at) {
      const m = maps.get(at.key);
      if (!m) continue;
      const have = m.places.find((x) => x.name === p.name);
      if (have) {
        if (have.x == null && at.x != null) Object.assign(have, { x: at.x, y: at.y });
      } else m.places.push({ name: p.name, aliases: p.aliases, ...(at.x != null ? { x: at.x, y: at.y } : {}), ...geoOf(p) });
    }
  // Più cartine nello stesso documento: «Titolo (1)», «Titolo (2)», nell'ordine del testo.
  const byDoc = new Map();
  for (const m of maps.values()) if (m.order != null && m.places.length) (byDoc.get(m.doc) || byDoc.set(m.doc, []).get(m.doc)).push(m);
  for (const list of byDoc.values()) if (list.length > 1) list.sort((x, y) => x.order - y.order).forEach((m, i) => (m.title = `${m.doc.title} (${i + 1})`));
  const order = new Map(lib.pubs.map((p, i) => [p.title, i]));
  const list = [...maps.values()].filter((m) => m.places.length && m.src).sort((x, y) => (x.pub === y.pub ? x.title.localeCompare(y.title) : (order.get(x.pub) ?? 0) - (order.get(y.pub) ?? 0)));
  // images: tutte le immagini che possono essere cartine, anche quelle dove non si è trovato niente (senza le scritte
  // l'atlante non sa dove sono i luoghi): sono quelle da leggere.
  lib.maps = { pubs: lib.pubs, list, images: [...paths].map(([key, path]) => ({ key, path })) };
  return list;
}

/** I luoghi con le coordinate, una volta sola: [{ name, aliases, lat, lon, approx, maps: [cartine dove compare] }]. */
function geoPlaces(maps, all = false) {
  const out = new Map();
  for (const m of maps)
    for (const p of m.places) {
      if (p.lat == null && !all) continue;
      if (!out.has(p.name)) out.set(p.name, { name: p.name, aliases: p.aliases, lat: p.lat, lon: p.lon, approx: !!p.approx, src: p.src || '', region: !!p.region, today: p.today || null, maps: [] });
      out.get(p.name).maps.push(m);
    }
  return [...out.values()];
}

/*
 * Scritte sulle cartine lette dal Mac (riconoscimento del testo di Apple Vision, con osascript: niente da installare).
 * Uso: osascript -l JavaScript ocr.js lingue immagine… (lingue: «it-IT,en-US») → JSON, una lista per immagine: [[testo, x, y, larghezza, altezza]] in %.
 */
const OCR_JXA = `ObjC.import('Vision');
function run(argv) {
  const langs = argv.shift().split(',');
  return JSON.stringify(argv.map((path) => {
    const req = $.VNRecognizeTextRequest.alloc.init;
    req.recognitionLevel = 0;
    req.usesLanguageCorrection = false;
    req.minimumTextHeight = 0.004;
    req.recognitionLanguages = $(langs);
    $.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(path), $.NSDictionary.dictionary).performRequestsError($([req]), null);
    const rows = [];
    const res = req.results;
    const r = (v) => Math.round(v * 1000) / 10;
    for (let i = 0; res && i < res.count; i++) {
      const o = res.objectAtIndex(i);
      const c = o.topCandidates(1).firstObject;
      if (!c || c.isNil()) continue;
      const b = o.boundingBox;
      rows.push([c.string.js, r(b.origin.x + b.size.width / 2), r(1 - b.origin.y - b.size.height / 2), r(b.size.width), r(b.size.height)]);
    }
    return rows;
  }));
}`;

/** Immagini delle cartine di cui `map-labels.json` non ha ancora le scritte: [{ key, path }]. */
async function unreadMaps(plugin) {
  await loadMaps(plugin);
  const known = (await plugin.readJson(`${dataDir(plugin.settings)}/map-labels.json`).catch(() => null)) || {};
  return plugin.library.maps.images.filter((m) => !(known.maps || {})[m.key]);
}

const loadImg = (src) => new Promise((ok, ko) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => ko(new Error(t('Immagine non letta: {file}', { file: src })));
  img.src = src;
});

/**
 * Legge le scritte delle cartine che non le hanno ancora e le aggiunge a `map-labels.json` (salvato a ogni gruppo:
 * se si interrompe, il lavoro fatto resta). I disegni SVG diventano prima un'immagine (lato lungo 3200 px).
 * progress(fatte, totale). → numero di cartine lette.
 */
async function readMapLabels(plugin, progress = () => {}) {
  const req = window.require; // moduli di Node: ci sono solo nell'app del computer
  const fs = req('fs');
  const os = req('os');
  const path = req('path');
  const { execFile } = req('child_process');
  const a = plugin.app.vault.adapter;
  const file = `${dataDir(plugin.settings)}/map-labels.json`;
  const known = (await plugin.readJson(file).catch(() => null)) || {};
  const data = { v: 1, maps: known.maps || {}, size: known.size || {} };
  const todo = await unreadMaps(plugin);
  if (!todo.length) return 0;
  // Lingua delle pubblicazioni (codice del sito) → lingua del riconoscimento; l'inglese sempre, per i nomi stranieri.
  const langs = [...new Set([{ I: 'it-IT', E: 'en-US', S: 'es-ES', F: 'fr-FR', X: 'de-DE', T: 'pt-BR', O: 'nl-NL', P: 'pl-PL' }[plugin.settings.bibleLang || 'I'] || 'it-IT', 'en-US'])].join(',');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lampada-ocr-'));
  try {
    const script = path.join(dir, 'ocr.js');
    fs.writeFileSync(script, OCR_JXA);
    for (let i = 0; i < todo.length; i += 8) {
      progress(i, todo.length);
      const batch = todo.slice(i, i + 8);
      const files = [];
      for (const m of batch) {
        if (/\.svg$/i.test(m.key)) {
          const url = URL.createObjectURL(new Blob([await a.read(m.path)], { type: 'image/svg+xml' }));
          try {
            const img = await loadImg(url);
            const k = 3200 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
            const [w, h] = [Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k)];
            const c = document.createElement('canvas');
            Object.assign(c, { width: w, height: h });
            const g = c.getContext('2d');
            g.fillStyle = '#fff';
            g.fillRect(0, 0, w, h);
            g.drawImage(img, 0, 0, w, h);
            const png = path.join(dir, `${files.length}.png`);
            fs.writeFileSync(png, Buffer.from(c.toDataURL('image/png').split(',')[1], 'base64'));
            files.push(png);
            data.size[m.key] = [w, h];
          } finally {
            URL.revokeObjectURL(url);
          }
        } else {
          const img = await loadImg(a.getResourcePath(m.path));
          files.push(a.getFullPath(m.path));
          data.size[m.key] = [img.naturalWidth, img.naturalHeight];
        }
      }
      const out = await new Promise((ok, ko) =>
        execFile('osascript', ['-l', 'JavaScript', script, langs, ...files], { maxBuffer: 64 << 20 }, (e, so) => (e ? ko(e) : ok(so))),
      );
      JSON.parse(out).forEach((rows, j) => (data.maps[batch[j].key] = rows));
      await a.write(file, JSON.stringify(data));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  plugin.library.maps = null; // loadMaps ricalcola i punti con le scritte nuove
  return todo.length;
}

/*
 * Voce di Perspicacia per un luogo: titolo uguale al nome (o a un altro nome), poi la parte prima della virgola
 * («Creta, Cretesi»), «Arnon, Valle del torrente» = «Valle del torrente Arnon»; ma non «Giuda, II» (due voci con lo stesso
 * nome). Togliendo «Monte», «Valle di»… solo se il resto non è a sua volta un luogo: «Mar Nero» non è Nerone.
 * ponytail: parole italiane; nelle altre lingue trova solo i titoli uguali al nome.
 */
const GEN_HEAD = /^(Monte|Monti|Mar|Mare|Lago|Fiume|Valle|Golfo|Giardino|Pianura|Pianure|Bassopiano|Deserto|Regno|Piscina|Isola|Pozzo|Caverna|Città|Mercato|Montes|Río|Isla|Llanuras?|Desierto|Reino|Estanque|Pozo|Cueva|Ciudad|Fuente)\b/;
function perspicaciaFinder(docs, places) {
  const exact = new Map();
  const head = new Map();
  for (const d of docs) if (!exact.has(fold(d.title))) exact.set(fold(d.title), d);
  for (const d of docs) {
    const [a, ...r] = d.title.split(', ');
    const rest = r.join(', ');
    if (!rest || /^[IVX]+$/.test(rest)) continue;
    if (GEN_HEAD.test(rest)) {
      const k = fold(`${rest}${rest.endsWith('’') ? '' : ' '}${a}`);
      if (!exact.has(k)) exact.set(k, d);
    } else if (r.every((x) => /^[\p{Lu}ʽ][\p{L}’'-]*$/u.test(x)) && !head.has(fold(a))) head.set(fold(a), d);
  }
  const placeNames = new Set(places.flatMap((p) => [p.name, ...p.aliases]).map(fold));
  return (p) => {
    const base = p.name.replace(/\s*\(.*\)$/, '');
    const names = [p.name, ...p.aliases, base];
    let d = names.map((n) => exact.get(fold(n))).find(Boolean) || names.map((n) => head.get(fold(n))).find(Boolean);
    if (!d) {
      const m = /^(Monte|Monti|Valle del torrente|Valle|Golfo|Giardino|Pianura|Pianure|Bassopiano|Deserto|Regno|Piscina|Isola|Pozzo|Caverna|Città|Mercato)( (?:di|del|della|degli)\b| dell’| d’)?\s*(.+)$/.exec(base);
      if (m && !placeNames.has(fold(m[3]))) d = exact.get(fold(m[3])) || head.get(fold(m[3]));
    }
    return d || null;
  };
}

export { unreadMaps, readMapLabels, perspicaciaFinder, fold as placeFold, geoPlaces, parseMapIndex, placeEntries, mapImages, placeList, listNames, parseNameIndex, gridOf, labelTexts, findLabel, guessGrids, groupPlaces, parsePositions, positionText, loadMaps };
