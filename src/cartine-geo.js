import { requestUrl } from 'obsidian';
import { dataDir } from './costanti.js';
import { readFile } from './file.js';
import { placeFold } from './cartine.js';
import { lang } from './lingua.js';

/*
 * Coordinate dei luoghi delle cartine, solo quando l'utente le chiede (pulsante nella scheda «Cartine»):
 * 1. scarica i luoghi di OpenBible.info (Bible Geocoding Data, CC BY 4.0): nome inglese, coordinate, versetti;
 * 2. abbina i luoghi delle cartine a quelli di OpenBible con i versetti: un nome della Bibbia in uso che compare negli
 *    stessi versetti (F = 2·comuni / (versetti di OpenBible + versetti col nome));
 * 3. per ogni cartina con abbastanza luoghi abbinati, la trasformazione affine coordinate → punto sulla cartina (RANSAC):
 *    conferma gli abbinamenti che cadono al loro posto e dà una posizione approssimativa agli altri luoghi della cartina.
 * Risultato in `places-geo.json` nei dati ricavati: { places: { nome: [lat, lon, fonte, 'r' se regione] } }, fonte 'o' = OpenBible
 * confermato dalle cartine, 'v' = OpenBible dai soli versetti, 'c' = ricavata dalle cartine.
 * In più `extra: { nome: { oggi, tipo, zona, paese, continente, quota, wiki } }`: paese e continente dalle coordinate
 * (confini di Natural Earth, pubblico dominio), il luogo di oggi da OpenBible (modern.jsonl) e, da Wikidata, zona
 * amministrativa, altitudine e voce di Wikipedia, solo se l'elemento di Wikidata è proprio il luogo.
 */

const URL = 'https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/data/ancient.jsonl';
const MODERN_URL = 'https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/data/modern.jsonl';
const WIKIDATA_URL = 'https://query.wikidata.org/sparql';
const COUNTRIES_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson';
const OSIS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
const TOL = 5; // % della cartina: la scritta sta accanto al punto del luogo, non sopra
const VERSE_RE = /\*\*\[\d+\]\(jwlibrary:\/\/\/finder\?bible=(\d{8})[^)]*\)\*\*/;

const words = (s) => placeFold(s).replace(/’/g, "'").match(/[\p{L}\p{N}]+/gu) || [];
// Lo stesso nome in lingue diverse: «Jerusalem» e «Gerusalemme», «Philippi» e «Filippi» hanno lo stesso inizio.
const skeleton = (s) => words(s.replace(/\s*\([^)]*\)|\s+\d+$/g, '')).join('').replace(/ph/g, 'f').replace(/j/g, 'g').replace(/k/g, 'c').replace(/y/g, 'i').replace(/h/g, '').replace(/(.)\1/g, '$1');
// Parole di un testo che cominciano con la maiuscola, scritte come quelle di words(): [parola, a inizio frase].
const capWords = (s) => {
  const t = String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'");
  return [...t.matchAll(/[\p{L}\p{N}]+/gu)].filter((m) => /^\p{Lu}/u.test(m[0])).map((m) => [m[0].toLowerCase(), /(^|[.!?“"«:—])\s*$/.test(t.slice(0, m.index))]);
};
const sameName = (names, en) => names.some((n) => skeleton(n).slice(0, 5) === skeleton(en).slice(0, 5));

/** Righe di ancient.jsonl → [{ en, verses: Set(codici), lat, lon, region, modern }] (solo i luoghi con le coordinate; region = regione, non città; modern = id del luogo di oggi). */
function parseOpenBible(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const p = JSON.parse(line);
    const votes = (i) => (i.score && i.score.vote_total) || 0;
    let ll = null;
    let modern = null;
    for (const i of [...(p.identifications || [])].sort((a, b) => votes(b) - votes(a))) {
      const r = (i.resolutions || []).find((x) => x.lonlat);
      if (r) {
        ll = r.lonlat;
        modern = r.modern_basis_id || null;
        break;
      }
    }
    if (!ll) continue;
    const [lon, lat] = ll.split(',').map(Number);
    const verses = new Set();
    for (const v of p.verses || []) {
      const [b, c, n] = v.osis.split('.');
      const book = OSIS.indexOf(b) + 1;
      if (book) verses.add(book * 1000000 + +c * 1000 + +n);
    }
    const types = p.types || [];
    out.push({ id: p.id, en: p.friendly_id, verses, lat, lon, region: types.includes('region') && !types.includes('settlement'), modern });
  }
  return out;
}

/**
 * Righe di modern.jsonl → Map(id → { name, q, tipo }). tipo: 'citta' (dentro un centro abitato di oggi), 'rovine'
 * (tell o resti visibili), 'presso' (posizione vicina), '' (monte, fiume, regione…). q = elemento di Wikidata.
 */
function parseModern(text) {
  const out = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    const src = m.coordinates_source || {};
    const prec = (m.precision || {}).type;
    const tipo = m.type !== 'settlement' ? '' : prec === 'settlement' ? 'citta' : prec === 'tel' || prec === 'visible' ? 'rovine' : 'presso';
    out.set(m.id, { name: m.friendly_id, q: src.type === 'wikidata' && /^Q\d+$/.test(src.id) ? src.id : null, tipo });
  }
  return out;
}

// Continente dal paese (codice ISO). Turchia ed Egitto stanno su due continenti: decide la posizione (Tracia, Sinai).
const CONTINENTS = {
  Europa: 'GR IT MT AL MK BG RS HR SI ME BA RO HU AT CH FR ES PT DE GB IE NL BE LU UA MD SK CZ PL',
  Asia: 'IL PS JO LB SY IQ IR SA YE OM AE QA BH KW CY AF PK IN TM UZ TJ KG KZ AZ AM GE',
  Africa: 'LY TN DZ MA SD SS ET ER DJ SO',
};
function continentOf(iso, lat, lon) {
  if (iso === 'TR') return lat > 40.6 && lon < 29.1 ? 'Europa' : 'Asia';
  if (iso === 'EG') return lon > 32.35 ? 'Asia' : 'Africa';
  return Object.keys(CONTINENTS).find((k) => CONTINENTS[k].split(' ').includes(iso)) || '';
}

/** Domanda a Wikidata per gli elementi qs: etichette nella lingua dell'interfaccia (poi inglese). */
// Solo i paesi di oggi (con il codice ISO): gli elementi archeologici hanno anche stati antichi («antica Roma»).
const wikidataQuery = (qs, l) => `SELECT ?item ?itemLabel ?countryLabel ?iso ?adminLabel ?elev ?article WHERE {
  VALUES ?item { ${qs.map((q) => `wd:${q}`).join(' ')} }
  OPTIONAL { ?item wdt:P17 ?country. ?country wdt:P297 ?iso }
  OPTIONAL { ?item wdt:P131 ?admin }
  OPTIONAL { ?item wdt:P2044 ?elev }
  OPTIONAL { ?article schema:about ?item; schema:isPartOf <https://${l}.wikipedia.org/> }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${l},en". }
}`;

/**
 * Righe della risposta di Wikidata → Map(q → { nome, zona, paese, iso, quota, wiki }). Più paesi (zone contese, confini)
 * restano tutti, separati da « / »; della zona e dell'altitudine il primo valore.
 */
function wikidataFacts(rows) {
  const out = new Map();
  const val = (r, k) => (r[k] ? r[k].value : '');
  for (const r of rows) {
    const q = val(r, 'item').split('/').pop();
    if (!out.has(q)) out.set(q, { nome: '', zona: '', paese: [], iso: '', quota: null, wiki: '' });
    const o = out.get(q);
    if (!o.nome && !/^Q\d+$/.test(val(r, 'itemLabel'))) o.nome = val(r, 'itemLabel');
    const paese = val(r, 'countryLabel');
    if (paese && !/^Q\d+$/.test(paese) && !o.paese.includes(paese)) o.paese.push(paese);
    if (!o.iso) o.iso = val(r, 'iso');
    if (!o.zona && !/^Q\d+$/.test(val(r, 'adminLabel'))) o.zona = val(r, 'adminLabel');
    if (o.quota == null && val(r, 'elev')) o.quota = Math.round(+val(r, 'elev'));
    if (!o.wiki) o.wiki = val(r, 'article');
  }
  for (const o of out.values()) o.paese = o.paese.join(' / ');
  return out;
}

/**
 * Paesi di Natural Earth (GeoJSON) → (lat, lon) → { paese, iso, continente } o null. Il nome nella lingua l
 * (NAME_IT…). Fuori da tutti i confini (un punto sulla costa, in mare): il paese più vicino entro circa 30 km.
 */
function countryFinder(geojson, l = 'en') {
  const CONT = { Europe: 'Europa', Asia: 'Asia', Africa: 'Africa' };
  const feats = (geojson.features || []).map((f) => {
    const p = f.properties || {};
    const polys = f.geometry ? (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []) : [];
    const pts = polys.flat(2);
    const box = [Math.min(...pts.map((x) => x[0])), Math.min(...pts.map((x) => x[1])), Math.max(...pts.map((x) => x[0])), Math.max(...pts.map((x) => x[1]))];
    const iso = p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.ISO_A2;
    return { polys, box, iso, name: p[`NAME_${l.toUpperCase()}`] || p.NAME_EN || p.NAME, cont: CONT[p.CONTINENT] || '' };
  });
  const inRing = (ring, x, y) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const inside = (f, x, y) => x >= f.box[0] && x <= f.box[2] && y >= f.box[1] && y <= f.box[3] && f.polys.some((rings) => inRing(rings[0], x, y) && !rings.slice(1).some((h) => inRing(h, x, y)));
  const out = (f, lat, lon) => ({ paese: f.name, iso: f.iso, continente: continentOf(f.iso, lat, lon) || f.cont });
  return (lat, lon) => {
    const f = feats.find((x) => inside(x, lon, lat));
    if (f) return out(f, lat, lon);
    let best = null;
    let dist = 0.3; // gradi
    for (const x of feats) {
      if (lon < x.box[0] - dist || lon > x.box[2] + dist || lat < x.box[1] - dist || lat > x.box[3] + dist) continue;
      for (const rings of x.polys)
        for (const [a, b] of rings[0]) {
          const d = Math.hypot(a - lon, b - lat);
          if (d < dist) [dist, best] = [d, x];
        }
    }
    return best ? out(best, lat, lon) : null;
  };
}

/**
 * Il luogo oggi, per ogni luogo con le coordinate: { nome: { oggi, tipo, zona, paese, continente, quota, wiki } }.
 * country(lat, lon) dà paese e continente. I dati di Wikidata valgono solo se l'elemento ha il nome del luogo: spesso è
 * solo la fonte delle coordinate (per Efeso il «Monumento dei Parti», che oggi è a Vienna).
 */
function modernExtra(coords, match, modern, facts, country = () => null) {
  const out = {};
  for (const [n, [lat, lon, src]] of Object.entries(coords)) {
    const a = match.get(n);
    const m = (src !== 'c' && a && a.o.modern && modern.get(a.o.modern)) || null;
    const names = [n, m && m.name].filter(Boolean);
    const f0 = (m && m.q && facts.get(m.q)) || {};
    const f = f0.nome && sameName(names, f0.nome) ? f0 : {};
    const title = f.wiki ? decodeURIComponent(f.wiki.split('/').pop()).replace(/_/g, ' ') : '';
    const c = country(lat, lon) || {};
    const x = {
      oggi: m ? m.name : '',
      tipo: m ? m.tipo : '',
      zona: f.zona || '',
      paese: c.paese || '',
      continente: c.continente || '',
      quota: f.quota ?? null,
      wiki: title && sameName(names, title) ? f.wiki : '',
    };
    for (const k of Object.keys(x)) if (x[k] === '' || x[k] == null) delete x[k];
    if (Object.keys(x).length) out[n] = x;
  }
  return out;
}

/** Testo di un capitolo → [[codice, testo]] dei versetti. */
function chapterVerses(md) {
  const parts = md.split(VERSE_RE);
  const out = [];
  for (let i = 1; i < parts.length; i += 2)
    out.push([+parts[i], parts[i + 1].replace(/\[\+\]\(#r\d+\)|\[\^\w+\]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')]);
  return out;
}

/**
 * Abbinamento con i versetti: luoghi [{ name, aliases }], versetti Map(codice → testo), luoghi di OpenBible →
 * Map(nome → { f, o, same }) col luogo di OpenBible che ha più versetti in comune (same: anche il nome è simile).
 * Omonimi: «Antiochia (Pisidia)» sceglie tra i luoghi i cui versetti (se nessuno, i 3 vicini) nominano Pisidia («giunsero ad
 * Antiochia di Pisidia», Atti 13:14), tra quelli con lo stesso nome; se nessuno la nomina, come gli altri.
 * hint: il nome tra parentesi è nello stesso versetto (vale quanto un abbinamento sicuro).
 */
function matchByVerses(places, verses, anc) {
  const inv = new Map();
  const caps = new Map(); // parola → versetti dove è scritta con la maiuscola
  const mid = new Map(); // … non a inizio frase
  const toks = new Map();
  for (const [c, text] of verses) {
    const w = words(text);
    toks.set(c, ` ${w.join(' ')} `);
    for (const x of new Set(w)) (inv.get(x) || inv.set(x, new Set()).get(x)).add(c);
    for (const [x, start] of capWords(text)) for (const m of start ? [caps] : [caps, mid]) (m.get(x) || m.set(x, new Set()).get(x)).add(c);
  }
  // Solo dove il nome ha la maiuscola: «Malta» l'isola, non la malta dei mattoni. Un nome di 3 lettere o meno non conta
  // a inizio frase: «No» (Tebe), non «No, signore».
  const occ = (name) => {
    const w = words(name.replace(/\s*\([^)]*\)/g, ''));
    if (!w.length) return [];
    let s = [...((w.join('').length <= 3 ? mid : caps).get(w[0]) || [])];
    for (const x of w.slice(1)) s = s.filter((c) => (inv.get(x) || new Set()).has(c));
    return w.length > 1 ? s.filter((c) => toks.get(c).includes(` ${w.join(' ')} `)) : s;
  };
  const byVerse = new Map();
  anc.forEach((a, j) => a.verses.forEach((c) => (byVerse.get(c) || byVerse.set(c, []).get(c)).push(j)));
  const out = new Map();
  for (const p of places) {
    const o = new Set([p.name, ...p.aliases].flatMap(occ));
    const count = new Map();
    for (const c of o) for (const j of byVerse.get(c) || []) count.set(j, (count.get(j) || 0) + 1);
    let best = null;
    const names = [p.name, ...p.aliases];
    const q = words(((/\(([^)]*)\)/.exec(p.name) || [])[1] || '')).filter((x) => x.length > 3);
    const near = (r) => (c) => q.some((x) => [...Array(2 * r + 1)].some((_, d) => (toks.get(c + d - r) || '').includes(` ${x} `)));
    const hint = (r) => (q.length ? [...count.keys()].filter((j) => sameName(names, anc[j].en) && [...anc[j].verses].some(near(r))) : []);
    let hinted = hint(0); // prima nello stesso versetto, poi nei vicini
    const strong = hinted.length > 0;
    if (!strong) hinted = hint(3);
    // Più omonimi col nome tra parentesi vicino: conta anche quanto spesso ce l'hanno accanto. «Rimmon (Beniamino)»: la rupe
    // dei Giudici 20–21, non il Rimmon di Simeone che Zaccaria 14:10 nomina accanto alla «Porta di Beniamino».
    const share = (j) => (hinted.length > 1 ? [...anc[j].verses].filter(near(3)).length / anc[j].verses.size : 1);
    for (const [j, k] of count) {
      if (hinted.length && !hinted.includes(j)) continue;
      const f = (2 * k) / (anc[j].verses.size + o.size);
      const same = sameName(names, anc[j].en);
      const h = f * share(j);
      // A parità di versetti («Anfipoli» e «Apollonia» sono solo in Atti 17:1) vince il nome uguale.
      const better = !best || h > best.h + 1e-9 || (Math.abs(h - best.h) < 1e-9 && (f > best.f + 1e-9 || (Math.abs(f - best.f) < 1e-9 && same && !best.same)));
      if (better) best = { f, o: anc[j], same, h, ...(strong ? { hint: true } : {}) };
    }
    if (best) out.set(p.name, best);
  }
  return out;
}

/** Trasformazione affine dai minimi quadrati: coppie [[lon, lat], [x, y]] → [[a, b, c], [d, e, f]] o null. */
function fitAffine(pairs) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const bx = [0, 0, 0];
  const by = [0, 0, 0];
  for (const [[lo, la], [x, y]] of pairs) {
    const v = [lo, la, 1];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i][j] += v[i] * v[j];
      bx[i] += v[i] * x;
      by[i] += v[i] * y;
    }
  }
  const solve = (b) => {
    const M = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < 3; i++) {
      let p = i;
      for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      if (Math.abs(M[p][i]) < 1e-12) return null;
      [M[i], M[p]] = [M[p], M[i]];
      for (let r = 0; r < 3; r++) if (r !== i) M[r] = M[r].map((x, k) => x - (M[r][i] / M[i][i]) * M[i][k]);
    }
    return M.map((r, i) => r[3] / r[i]);
  };
  const cx = solve(bx);
  const cy = solve(by);
  return cx && cy ? [cx, cy] : null;
}

const project = (m, lo, la) => [m[0][0] * lo + m[0][1] * la + m[0][2], m[1][0] * lo + m[1][1] * la + m[1][2]];
function unproject(m, x, y) {
  const [[a, b, c], [d, e, f]] = m;
  const det = a * e - b * d;
  if (Math.abs(det) < 1e-12) return null;
  return [(e * (x - c) - b * (y - f)) / det, (-d * (x - c) + a * (y - f)) / det];
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/**
 * Coordinate dei luoghi: cartine [{ places: [{ name, x?, y? }] }], abbinamenti di matchByVerses →
 * { nome: [lat, lon, fonte] }. Il caso dei campioni è fisso: a parità di dati, stesso risultato.
 */
function georeference(maps, match) {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const yes = new Map();
  const no = new Map();
  const est = new Map();
  const add = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const map of maps) {
    const at = map.places.filter((p) => p.x != null);
    const cand = at.filter((p) => (match.get(p.name) || {}).f >= 0.3).map((p) => ({ p, o: match.get(p.name).o }));
    if (cand.length < 5) continue;
    const pair = (c) => [[c.o.lon, c.o.lat], [c.p.x, c.p.y]];
    const off = (m, c) => {
      const [x, y] = project(m, c.o.lon, c.o.lat);
      return Math.abs(x - c.p.x) + Math.abs(y - c.p.y);
    };
    const ransac = (pool) => {
      let best = [];
      for (let i = 0; i < 600; i++) {
        const s = [0, 1, 2].map(() => pool[Math.floor(rand() * pool.length)]);
        if (new Set(s).size < 3) continue;
        const m = fitAffine(s.map(pair));
        if (!m) continue;
        const inl = pool.filter((c) => off(m, c) < TOL);
        if (inl.length > best.length) best = inl;
      }
      return best;
    };
    // La cartina grande e, dentro, i riquadri ingranditi («Gerusalemme» in «Regni di Davide e di Salomone»): un riquadro
    // ha la sua trasformazione, con una scala diversa, e occupa un rettangolo dove la cartina grande non ha luoghi.
    const main = ransac(cand);
    if (main.length < Math.max(5, 0.35 * cand.length)) continue;
    const mm = fitAffine(main.map(pair));
    if (!mm) continue;
    const scale = (m) => Math.sqrt(Math.abs(m[0][0] * m[1][1] - m[0][1] * m[1][0]));
    const insets = [];
    let pool = cand.filter((c) => !main.includes(c));
    while (insets.length < 2 && pool.length >= 6) {
      const inl = ransac(pool);
      const m = inl.length >= 6 && fitAffine(inl.map(pair));
      if (!m) break;
      const xs = inl.map((c) => c.p.x);
      const ys = inl.map((c) => c.p.y);
      const box = [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3];
      const inBox = (p) => p.x >= box[0] && p.x <= box[2] && p.y >= box[1] && p.y <= box[3];
      const r = scale(m) / scale(mm);
      if ((r > 1.5 || r < 1 / 1.5) && (box[2] - box[0]) * (box[3] - box[1]) < 3500 && main.filter((c) => inBox(c.p)).length <= 2) insets.push({ m, inBox });
      pool = pool.filter((c) => !inl.includes(c));
    }
    const modelAt = (p) => (insets.find((x) => x.inBox(p)) || { m: mm }).m;
    for (const c of cand) {
      const d = off(modelAt(c.p), c);
      if (d < TOL) add(yes, c.p.name);
      else if (d > 3 * TOL) add(no, c.p.name);
    }
    for (const p of at) {
      const g = unproject(modelAt(p), p.x, p.y);
      if (g) (est.get(p.name) || est.set(p.name, []).get(p.name)).push(g);
    }
  }
  const out = {};
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const names = new Set([...match.keys(), ...est.keys()]);
  for (const n of names) {
    const a = match.get(n);
    const ok = a && a.f >= 0.3;
    // Versetti e nome d'accordo valgono anche contro una cartina (la scritta letta può essere di un omonimo).
    // quarto valore 'r': una regione (Macedonia, Asia), che non è una tappa di un viaggio
    const ob = (k) => [r4(a.o.lat), r4(a.o.lon), k, ...(a.o.region ? ['r'] : [])];
    const sure = a && a.same && (a.f >= 0.6 || a.hint);
    if (ok && ((yes.get(n) || 0) > (no.get(n) || 0) || sure)) out[n] = ob(yes.get(n) ? 'o' : 'v');
    else if (est.has(n) && !(ok && yes.get(n))) out[n] = [r4(median(est.get(n).map((g) => g[1]))), r4(median(est.get(n).map((g) => g[0]))), 'c'];
    else if (a && (a.f >= 0.6 || sure) && !no.has(n)) out[n] = ob('v');
  }
  return out;
}

/** Tutto il lavoro: scarica, abbina, scrive `places-geo.json`. progress(testo) dice a che punto è. → numero di luoghi. */
async function enrichWithOpenBible(plugin, maps, progress = () => {}) {
  progress('download');
  const text = (await requestUrl({ url: URL })).text;
  const anc = parseOpenBible(text);
  progress('bible');
  const bible = plugin.bible;
  await bible.ensureLoaded();
  const verses = new Map();
  for (const b of bible.books)
    for (const ch of b.chapters) {
      const f = bible.getFile(bible.chapterPath(b, ch));
      if (f) for (const [c, v] of chapterVerses(await readFile(plugin.app, f))) verses.set(c, v);
    }
  progress('match');
  const places = new Map();
  for (const m of maps) for (const p of m.places) if (!places.has(p.name)) places.set(p.name, p);
  const match = matchByVerses([...places.values()], verses, anc);
  const coords = georeference(maps, match);
  // Il luogo di oggi: confini dei paesi, OpenBible, Wikidata (200 elementi per domanda). Se la rete manca restano le coordinate.
  progress('modern');
  let extra = {};
  try {
    const l = lang().slice(0, 2) || 'en';
    const country = countryFinder((await requestUrl({ url: COUNTRIES_URL })).json, l);
    // Un luogo ricavato dalle cartine che cade in mare aperto è sbagliato (scritta lontana dal punto, cartina deformata),
    // a meno che sia proprio un mare.
    // ponytail: i nomi dei mari solo in italiano, inglese e spagnolo.
    for (const [n, [lat, lon, src]] of Object.entries(coords))
      if (src === 'c' && !/^(mar|mare|oceano|golfo|lago|stretto|estrecho|sea|ocean|gulf|lake)\b/.test(placeFold(n)) && !country(lat, lon)) delete coords[n];
    const modern = parseModern((await requestUrl({ url: MODERN_URL })).text);
    const qs = [...new Set(Object.keys(coords).map((n) => match.get(n) && match.get(n).o.modern && (modern.get(match.get(n).o.modern) || {}).q).filter(Boolean))];
    const rows = [];
    for (let i = 0; i < qs.length; i += 200) {
      const r = await requestUrl({ url: WIKIDATA_URL, method: 'POST', contentType: 'application/x-www-form-urlencoded', headers: { Accept: 'application/sparql-results+json' }, body: `query=${encodeURIComponent(wikidataQuery(qs.slice(i, i + 200), l))}` });
      rows.push(...r.json.results.bindings);
    }
    extra = modernExtra(coords, match, modern, wikidataFacts(rows), country);
  } catch (e) {
    console.warn('[lampada] luoghi di oggi', e);
  }
  await plugin.ensureDataDir();
  const data = { v: 1, source: 'OpenBible.info Bible Geocoding Data (CC BY 4.0); Wikidata (CC0); Natural Earth', at: new Date().toISOString().slice(0, 10), places: coords, extra };
  await plugin.app.vault.adapter.write(`${dataDir(plugin.settings)}/places-geo.json`, JSON.stringify(data));
  plugin.library.maps = null; // loadMaps rilegge le coordinate
  return Object.keys(coords).length;
}

/*
 * Viaggi dell'epoca, per lo strumento «Misura un percorso». Il cammino è più lungo della linea d'aria (strade, rilievi,
 * coste): un quarto in più per terra, un decimo per mare. Km al giorno: a piedi 30 (ORBIS, Stanford), carovane e
 * famiglie 20, asini e animali da soma 25 (24–30 con 80–100 kg), cammelli 40 (38–48; Cotterell e Kamminga);
 * navi a vela, giorno e notte, 4–6 nodi col vento a favore (~200 km), 2–2,5 contro (~100 km).
 */
const TRAVEL = { land: 1.25, sea: 1.1, walk: 30, caravan: 20, donkey: 25, camel: 40, shipFast: 200, shipSlow: 100 };

/** Distanza in linea d'aria tra due luoghi { lat, lon }, in km. */
function distanceKm(a, b) {
  const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Tappe [{ km, sea }] → km in linea d'aria, km di cammino per terra e per mare, giorni a piedi, in carovana, con asini, con cammelli, in nave. */
function routeStats(legs) {
  let air = 0;
  let land = 0;
  let sea = 0;
  for (const l of legs) {
    air += l.km;
    if (l.sea) sea += l.km * TRAVEL.sea;
    else land += l.km * TRAVEL.land;
  }
  return { air, land, sea, walk: land / TRAVEL.walk, caravan: land / TRAVEL.caravan, donkey: land / TRAVEL.donkey, camel: land / TRAVEL.camel, shipFast: sea / TRAVEL.shipFast, shipSlow: sea / TRAVEL.shipSlow };
}

/*
 * Dislivello: punti ogni pochi km lungo le linee del percorso (al massimo ~200), altitudini da Open-Meteo
 * (modello del terreno Copernicus, 90 m; 100 punti per richiesta); per mare 0. Su percorsi lunghi i punti sono
 * radi: salite e discese brevi sfuggono, quindi i metri sono per difetto.
 */
const ELEVATION_URL = 'https://api.open-meteo.com/v1/elevation';

/** Tappe [{ lat, lon }] e tratti per mare (sea[i]) → punti [{ lat, lon, km (dall'inizio), sea }]. */
function routePoints(stops, sea, max = 200) {
  const legs = stops.slice(1).map((b, i) => ({ a: stops[i], b, km: distanceKm(stops[i], b), sea: !!sea[i] }));
  const step = Math.max(0.5, legs.reduce((n, l) => n + l.km, 0) / max);
  const pts = [];
  let done = 0;
  for (const l of legs) {
    const n = Math.max(1, Math.ceil(l.km / step));
    for (let j = pts.length ? 1 : 0; j <= n; j++) {
      const f = j / n;
      pts.push({ lat: l.a.lat + (l.b.lat - l.a.lat) * f, lon: l.a.lon + (l.b.lon - l.a.lon) * f, km: done + l.km * f, sea: l.sea && f > 0 && f < 1 });
    }
    done += l.km;
  }
  return pts;
}

/** Altitudine (m) di ogni punto, in p.m. */
async function fetchElevations(points) {
  const land = points.filter((p) => !p.sea);
  for (let i = 0; i < land.length; i += 100) {
    const part = land.slice(i, i + 100);
    const q = (k) => part.map((p) => p[k].toFixed(4)).join(',');
    const r = await requestUrl({ url: `${ELEVATION_URL}?latitude=${q('lat')}&longitude=${q('lon')}` });
    r.json.elevation.forEach((m, j) => (part[j].m = m));
  }
  for (const p of points) if (p.sea) p.m = 0;
  return points;
}

/** Punti con l'altitudine → metri di salita e di discesa, altitudine più bassa e più alta, all'inizio e alla fine. */
function climb(points) {
  let up = 0;
  let down = 0;
  for (let i = 1; i < points.length; i++) {
    const d = points[i].m - points[i - 1].m;
    if (d > 0) up += d;
    else down -= d;
  }
  const ms = points.map((p) => p.m);
  return { up, down, min: Math.min(...ms), max: Math.max(...ms), from: ms[0], to: ms[ms.length - 1] };
}

/*
 * Percorso salvato in una scheda (campo `percorso`, si rilegge: resta in italiano): un luogo per riga, «(in nave)»
 * dopo quelli a cui si arriva per mare. ["Troas", "Neapoli (in nave)", "Filippi"].
 */
const BY_SEA = ' (in nave)';
const routeToList = (names, sea) => names.map((n, i) => (i && sea[i - 1] ? `${n}${BY_SEA}` : n));
/** Tappa che non è un luogo: un punto qualsiasi della cartina, salvato come «31.7683, 35.2137». */
const pointName = (lat, lon) => `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
function parsePoint(s) {
  const m = /^(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(String(s).trim());
  if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return null;
  return { name: pointName(+m[1], +m[2]), aliases: [], lat: +m[1], lon: +m[2], free: true };
}
function routeFromList(list) {
  const names = [];
  const sea = [];
  list.map(String).forEach((s, i) => {
    const by = s.endsWith(BY_SEA);
    names.push(by ? s.slice(0, -BY_SEA.length).trim() : s.trim());
    if (i) sea.push(by);
  });
  return { names, sea };
}

/*
 * Luoghi nominati in un capitolo, nell'ordine del racconto. verses = [[versetto, testo]…], places = luoghi delle cartine.
 * Del nome conta la parte prima di «(» e di «,» («Afec (Aser)» → Afec, «Carmelo, M.» → Carmelo); stesso nome per più
 * luoghi: quello su più cartine. Nel testo: parola con la maiuscola (i nomi lunghi prima); un nome di 3 lettere o meno
 * a inizio frase non conta («Ai» città / «Ai suoi…»). Restituisce { places: [{ place, verses }], seq, seqVerses } (seq = le
 * tappe, senza ripetere lo stesso luogo di seguito; seqVerses = il versetto di ogni tappa).
 */
const baseName = (n) => words(String(n).replace(/\s*\([^)]*\)/g, '').replace(/,.*$/, ''));
/** Riconoscitore dei nomi dei luoghi: text → [{ index, end, place }] (posizioni nel testo), con le regole qui sopra. */
function nameMatcher(places) {
  const heads = new Map(); // prima parola → [[parole], luogo], i nomi più lunghi prima
  for (const p of places)
    for (const n of [p.name, ...(p.aliases || [])]) {
      const w = baseName(n);
      if (!w.length) continue;
      if (!heads.has(w[0])) heads.set(w[0], []);
      const list = heads.get(w[0]);
      const same = list.find((x) => x[0].join(' ') === w.join(' '));
      if (!same) list.push([w, p]);
      else if ((p.maps || []).length > (same[1].maps || []).length) same[1] = p;
    }
  for (const list of heads.values()) list.sort((a, b) => b[0].length - a[0].length);
  return (text, prefix = '') => {
    const out = [];
    const toks = [...String(text).matchAll(/[\p{L}\p{N}]+/gu)];
    const f = toks.map((m) => placeFold(m[0]));
    for (let i = 0; i < toks.length; i++) {
      const m = toks[i];
      if (!/^\p{Lu}/u.test(m[0])) continue;
      const hit = (heads.get(f[i]) || []).find(([w]) => w.every((x, j) => f[i + j] === x));
      if (!hit) continue;
      const start = /(^|[.!?“"«:]|\*\*)\s*$/.test(prefix + text.slice(0, m.index));
      if (start && hit[0].join('').length <= 3) continue;
      const last = toks[i + hit[0].length - 1];
      out.push({ index: m.index, end: last.index + last[0].length, place: hit[1] });
      i += hit[0].length - 1;
    }
    return out;
  };
}
function placesInText(verses, places) {
  const match = nameMatcher(places);
  const found = new Map();
  const seq = [];
  const seqVerses = [];
  for (const [v, text] of verses)
    for (const { place: p } of match(text)) {
      if (!found.has(p)) found.set(p, []);
      if (!found.get(p).includes(v)) found.get(p).push(v);
      if (seq[seq.length - 1] !== p) {
        seq.push(p);
        seqVerses.push(v);
      }
    }
  return { places: [...found].map(([place, vs]) => ({ place, verses: vs })), seq, seqVerses };
}
/** Il versetto dice che si va per mare (salpare, navigare, nave, imbarcarsi): il tratto verso il luogo è in nave. */
const BY_SEA_RE = /\b(salp|navig|nav[ei]\b|imbarc|approd|sailed|sailing|ship|boat|embark)/i;

export { parseModern, continentOf, countryFinder, wikidataFacts, modernExtra, BY_SEA_RE, nameMatcher, placesInText, distanceKm, routeStats, routePoints, fetchElevations, climb, routeToList, routeFromList, pointName, parsePoint, parseOpenBible, chapterVerses, matchByVerses, fitAffine, georeference, enrichWithOpenBible };
