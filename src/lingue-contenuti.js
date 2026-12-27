/* ------------------------------------------------------------------ */
/* Parole delle pubblicazioni, una scheda per lingua                   */
/* ------------------------------------------------------------------ */
// Tutto quello che Lampada riconosce nel testo delle pubblicazioni e che cambia con la lingua. Per una lingua nuova:
// una scheda qui (parole prese dalle pubblicazioni vere), il codice in JW_LANGS (lingua.js), BIBLE_LANGS
// (bibbia-epub.js) e MEPS (jwl-formati.js). Niente Obsidian e niente altri moduli qui: si prova in Node.
//
// months        mesi, minuscoli                      dates     ordine nelle sigle: 'dm' = w02 15/7, 'md' = w02 7/15
// contents      titolo dell'indice di un numero      study     inizio di "Articolo di studio 2-8 novembre 2026"
// answer        testo dei campi risposta             labels    parola nelle prime righe → tipo (in italiano, chiave)
// bookInfo      righe della nota di un libro         psalm     "Salmo 23" (il libro è "Salmi"), se la Bibbia non lo dice
// aliases       abbreviazioni dei libri scritte a mano, oltre a quelle della Bibbia (italiano: EXTRA_ALIASES)
// maps          titoli dell'indice delle cartine (Perspicacia), dei nomi (atlante), dell'elenco dei luoghi, e didascalia
const SHEETS = {
  it: {
    months: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
    dates: 'dm',
    contents: 'Indice',
    study: 'Articolo di studio',
    answer: ['la tua risposta', 'le tue risposte'],
    labels: { capitolo: 'capitolo', cantico: 'cantico', lezione: 'lezione', parte: 'parte', studio: 'studio', domanda: 'domanda', sezione: 'sezione', appendice: 'appendice' },
    bookInfo: { Scrittore: 'writer', Scrittori: 'writer', 'Pronunciati da': 'writer', 'Luogo in cui fu scritto': 'place', Completato: 'completed', 'Tempo a cui si riferisce': 'period' },
    psalm: 'Salmo',
    maps: { index: 'Indice delle cartine', names: 'Indice dei nomi', places: 'Luoghi indicati sulla cartina', caption: 'CARTINA:' },
  },
  en: {
    months: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
    dates: 'md',
    contents: 'Table of Contents',
    study: 'Study article for',
    answer: ['your answer', 'your answers'],
    labels: { chapter: 'capitolo', song: 'cantico', lesson: 'lezione', part: 'parte', study: 'studio', question: 'domanda', section: 'sezione', appendix: 'appendice' },
    bookInfo: { Writer: 'writer', Writers: 'writer', 'Place Written': 'place', 'Writing Completed': 'completed', 'Time Covered': 'period' },
    maps: { index: 'Index to Maps', names: 'Index of Names', places: 'Places on the map', caption: 'MAP:' },
    aliases: {
      gen: 1, ge: 1, ex: 2, exod: 2, lev: 3, le: 3, num: 4, nu: 4, deut: 5, de: 5, dt: 5, josh: 6, jos: 6, judg: 7, jg: 7, ru: 8,
      '1sam': 9, '2sam': 10, '1sa': 9, '2sa': 10, '1ki': 11, '2ki': 12, '1kgs': 11, '2kgs': 12,
      '1chron': 13, '2chron': 14, '1ch': 13, '2ch': 14, ezr: 15, neh: 16, ne: 16, esth: 17, es: 17,
      ps: 19, psa: 19, psalm: 19, prov: 20, pr: 20, eccl: 21, eccles: 21, ec: 21, song: 22, songofsol: 22, sos: 22, ca: 22,
      isa: 23, jer: 24, lam: 25, la: 25, ezek: 26, eze: 26, dan: 27, da: 27, hos: 28, ho: 28, joe: 29, am: 30, ob: 31, obad: 31,
      jon: 32, mic: 33, nah: 34, na: 34, hab: 35, zeph: 36, zep: 36, hag: 37, zech: 38, zec: 38, mal: 39,
      matt: 40, mt: 40, mr: 41, mk: 41, lu: 42, lk: 42, joh: 43, jn: 43, ac: 44, rom: 45, ro: 45,
      '1cor': 46, '2cor': 47, '1co': 46, '2co': 47, gal: 48, ga: 48, eph: 49, phil: 50, php: 50, col: 51,
      '1thess': 52, '2thess': 53, '1th': 52, '2th': 53, '1tim': 54, '2tim': 55, '1ti': 54, '2ti': 55, tit: 56, philem: 57, phm: 57,
      heb: 58, jas: 59, '1pet': 60, '2pet': 61, '1pe': 60, '2pe': 61, '1jo': 62, '2jo': 63, '3jo': 64, '1jn': 62, '2jn': 63, '3jn': 64,
      jude: 65, rev: 66, re: 66,
    },
  },
  es: {
    months: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    dates: 'dm',
    contents: 'Índice',
    study: 'Artículo de estudio',
    answer: ['respuesta', 'respuestas', 'su respuesta', 'sus respuestas'],
    labels: { 'capítulo': 'capitolo', 'canción': 'cantico', 'lección': 'lezione', parte: 'parte', estudio: 'studio', pregunta: 'domanda', 'sección': 'sezione', 'apéndice': 'appendice' },
    bookInfo: { Escritor: 'writer', Escritores: 'writer', 'Dónde se escribió': 'place', 'Cuándo se completó': 'completed', 'Tiempo que abarca': 'period' },
    maps: { index: 'Índice de mapas', names: 'Índice para los mapas', places: 'Lugares del mapa', caption: 'MAPA:' },
    psalm: 'Salmo',
    // Sigle della navigazione di WOL ("Gé", "Snt") e quelle comuni fuori dalle pubblicazioni ("Gn", "Stg").
    aliases: {
      ge: 1, gen: 1, gn: 1, ex: 2, exo: 2, le: 3, lev: 3, lv: 3, nu: 4, num: 4, nm: 4, deut: 5, dt: 5, jos: 6, jue: 7, juec: 7, jc: 7,
      '1sam': 9, '2sam': 10, '1sa': 9, '2sa': 10, '1rey': 11, '2rey': 12, '1re': 11, '2re': 12, '1cron': 13, '2cron': 14, '1cr': 13, '2cr': 14,
      esd: 15, neh: 16, ne: 16, est: 17, sal: 19, sl: 19, salmo: 19, prov: 20, pr: 20, ecl: 21, ec: 21, cant: 22, can: 22, cantar: 22, 'cantar de los cantares': 22,
      is: 23, isa: 23, jer: 24, jr: 24, lam: 25, eze: 26, ezeq: 26, ez: 26, dan: 27, da: 27, dn: 27, os: 28, joe: 29, jl: 29, am: 30, abd: 31, jon: 32,
      miq: 33, nah: 34, na: 34, hab: 35, sof: 36, ag: 37, zac: 38, mal: 39,
      mat: 40, mt: 40, mar: 41, mr: 41, mc: 41, luc: 42, lu: 42, lc: 42, jn: 43, hech: 44, hch: 44, rom: 45, ro: 45, rm: 45,
      '1cor': 46, '2cor': 47, '1co': 46, '2co': 47, gal: 48, ga: 48, efes: 49, ef: 49, filip: 50, flp: 50, col: 51,
      '1tes': 52, '2tes': 53, '1te': 52, '2te': 53, '1ts': 52, '2ts': 53, '1tim': 54, '2tim': 55, '1ti': 54, '2ti': 55, '1tm': 54, '2tm': 55,
      tit: 56, filem: 57, flm: 57, heb: 58, sant: 59, snt: 59, stg: 59, '1ped': 60, '2ped': 61, '1pe': 60, '2pe': 61, '1jn': 62, '2jn': 63, '3jn': 64,
      jud: 65, apoc: 66, ap: 66, rev: 66,
    },
  },
};

// Le parole di tutte le lingue insieme: il testo si riconosce qualunque sia la lingua scelta.
const all = Object.values(SHEETS);
const alt = (words) => words.sort((a, b) => b.length - a.length).join('|');

/** Scheda di una lingua (codice ISO), vuota se non c'è. */
const sheet = (lang) => SHEETS[lang] || {};
const MONTH_NAMES = all.flatMap((s) => s.months);
/** Nome di un mese in una delle lingue (maiuscole o no) → 0-11, -1 se non lo è. */
const monthIndex = (s) => {
  const i = MONTH_NAMES.indexOf(String(s).toLowerCase());
  return i < 0 ? -1 : i % 12;
};
const LABEL_KIND = Object.assign({}, ...all.map((s) => s.labels));
const LABEL_WORDS = alt(Object.keys(LABEL_KIND));
const CONTENTS_TITLES = new Set(all.map((s) => s.contents));
const STUDY_RE = new RegExp(`^#+\\s*(?:${alt(all.map((s) => s.study))})\\s+(.+)$`, 'i');
const ANSWER_RE = new RegExp(`^(?:${alt(all.flatMap((s) => s.answer))})$`, 'i');
const BOOK_INFO = Object.assign({}, ...all.map((s) => s.bookInfo));
// "par.", "parr.", "pars.", "párr.", "párrs."
const PAR_ABBR = '\\bp(?:arr?|ars|árrs?)\\.';

/** Titoli delle cartine in ogni lingua: mapWords('index') → ['Indice delle cartine', 'Index to Maps', …]. */
const mapWords = (k) => all.map((s) => s.maps[k]);

export { ANSWER_RE, BOOK_INFO, CONTENTS_TITLES, LABEL_KIND, LABEL_WORDS, MONTH_NAMES, PAR_ABBR, SHEETS, STUDY_RE, mapWords, monthIndex, sheet };
