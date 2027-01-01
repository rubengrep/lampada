/* ------------------------------------------------------------------ */
/* Publication words, one card per language                            */
/* ------------------------------------------------------------------ */
// Everything Lampada recognises in publication text that changes with the language. For a new language:
// one card here (words taken from real publications). A language without a card works too: weeks, days and answer
// fields are recognised from the structure (library-data.js). No Obsidian and no other modules here: it is tested in Node.
//
// months        months, lowercase                    dates     order in the codes: 'dm' = w02 15/7, 'md' = w02 7/15
// contents      title of an issue's table of contents study    start of "Articolo di studio 2-8 novembre 2026"
// answer        text of the answer fields            labels    word in the first lines → type (in Italian, key)
// bookInfo      lines of a book's note               psalm     "Salmo 23" (the book is "Salmi"), if the Bible doesn't say it
// aliases       book abbreviations written by hand, besides those of the Bible (Italian: EXTRA_ALIASES)
// maps          titles of the map index (Insight), of the names (atlas), of the list of places, caption, and "See" in the names
// insight       words an Insight article begins with when it is about a prophet or a place (several people and places share a name)
// Without `study` the weeks come from the numbers in the headings (studyWeeks), as in the languages without a card.
const SHEETS = {
  it: {
    insight: { prophet: 'profeta', place: 'città cittadina villaggio località luogo monte regione valle fiume torrente paese territorio deserto isola bassopiano pianura porto distretto provincia impero capitale accampamento sorgente' },
    months: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
    dates: 'dm',
    contents: 'Indice',
    study: 'Articolo di studio',
    answer: ['la tua risposta', 'le tue risposte'],
    labels: { capitolo: 'capitolo', cantico: 'cantico', lezione: 'lezione', parte: 'parte', studio: 'studio', domanda: 'domanda', sezione: 'sezione', appendice: 'appendice' },
    bookInfo: { Scrittore: 'writer', Scrittori: 'writer', 'Pronunciati da': 'writer', 'Luogo in cui fu scritto': 'place', Completato: 'completed', 'Tempo a cui si riferisce': 'period' },
    psalm: 'Salmo',
    maps: { index: 'Indice delle cartine', names: 'Indice dei nomi', places: 'Luoghi indicati sulla cartina', caption: 'CARTINA:', see: 'Vedi' },
  },
  en: {
    insight: { prophet: 'prophet', place: 'city town village site location place mountain region valley river land territory wilderness island plain port district province empire capital encampment spring country' },
    months: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
    dates: 'md',
    contents: 'Table of Contents',
    study: 'Study article for',
    answer: ['your answer', 'your answers'],
    labels: { chapter: 'capitolo', song: 'cantico', lesson: 'lezione', part: 'parte', study: 'studio', question: 'domanda', section: 'sezione', appendix: 'appendice' },
    bookInfo: { Writer: 'writer', Writers: 'writer', 'Place Written': 'place', 'Writing Completed': 'completed', 'Time Covered': 'period' },
    maps: { index: 'Index to Maps', names: 'Index of Names', places: 'Places on the map', caption: 'MAP:', see: 'See' },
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
    insight: { prophet: 'profeta', place: 'ciudad pueblo aldea localidad lugar monte montaña región valle río país territorio desierto isla llanura puerto distrito provincia imperio capital manantial' },
    months: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    dates: 'dm',
    contents: 'Índice',
    study: 'Artículo de estudio',
    answer: ['respuesta', 'respuestas', 'su respuesta', 'sus respuestas'],
    labels: { 'capítulo': 'capitolo', 'canción': 'cantico', 'lección': 'lezione', parte: 'parte', estudio: 'studio', pregunta: 'domanda', 'sección': 'sezione', 'apéndice': 'appendice' },
    bookInfo: { Escritor: 'writer', Escritores: 'writer', 'Dónde se escribió': 'place', 'Cuándo se completó': 'completed', 'Tiempo que abarca': 'period' },
    maps: { index: 'Índice de mapas', names: 'Índice para los mapas', places: 'Lugares del mapa', caption: 'MAPA:', see: 'Ver' },
    psalm: 'Salmo',
    // Navigation abbreviations ("Gé", "Snt") and the common ones outside publications ("Gn", "Stg").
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
  fr: {
    insight: { prophet: 'prophète', place: 'ville village localité lieu mont montagne région vallée fleuve pays territoire désert île plaine port district province empire capitale source' },
    months: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
    dates: 'dm',
    contents: 'Sommaire',
    answer: ['ta réponse', 'tes réponses'],
    labels: { chapitre: 'capitolo', cantique: 'cantico', 'leçon': 'lezione', partie: 'parte', question: 'domanda', appendice: 'appendice' },
    bookInfo: { 'Rédacteur': 'writer', 'Rédacteurs': 'writer', 'Lieu de rédaction': 'place', 'Fin du travail de rédaction': 'completed', 'Période que couvre le texte': 'period' },
    psalm: 'Psaume',
    maps: { index: 'Index des cartes', names: 'Index pour les cartes', places: ['Lieux sur la carte', 'Lieux indiqués sur la carte'], caption: 'CARTE :', see: 'Voir' },
    aliases: {
      gn: 1, gen: 1, ex: 2, lv: 3, lev: 3, nb: 4, nomb: 4, dt: 5, deut: 5, jos: 6, jg: 7, ru: 8, '1s': 9, '1sam': 9, '2s': 10,
      '2sam': 10, '1r': 11, '2r': 12, '1ch': 13, '1chron': 13, '2ch': 14, '2chron': 14, esd: 15, ne: 16, neh: 16, est: 17, jb: 18,
      ps: 19, pr: 20, prov: 20, ec: 21, eccl: 21, ct: 22, salomon: 22, is: 23, jr: 24, jer: 24, lm: 25, lam: 25, ez: 26, ezech: 26,
      dn: 27, dan: 27, os: 28, jl: 29, am: 30, ab: 31, abd: 31, jon: 32, mi: 33, mich: 33, na: 34, nah: 34, hab: 35, sph: 36, soph: 36,
      ag: 37, agg: 37, za: 38, zach: 38, ml: 39, mal: 39, mt: 40, mat: 40, mc: 41, lc: 42, jn: 43, ac: 44, rm: 45, rom: 45, '1co': 46,
      '1cor': 46, '2co': 47, '2cor': 47, ga: 48, gal: 48, eph: 49, php: 50, phil: 50, col: 51, '1th': 52, '1thess': 52, '2th': 53,
      '2thess': 53, '1tm': 54, '1tim': 54, '2tm': 55, '2tim': 55, tt: 56, phm: 57, philem: 57, he: 58, heb: 58, jc: 59, jacq: 59,
      '1p': 60, '2p': 61, '1j': 62, '2j': 63, '3j': 64, re: 66, rev: 66, apocalypse: 66, apoc: 66, ap: 66,
    },
  },
  pt: {
    insight: { prophet: 'profeta', place: 'cidade povoado aldeia localidade lugar monte região vale rio país território deserto ilha planície porto distrito província império capital' },
    months: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
    dates: 'dm',
    contents: 'Artigos',
    answer: ['sua resposta', 'suas respostas'],
    labels: { 'capítulo': 'capitolo', 'cântico': 'cantico', 'lição': 'lezione', parte: 'parte', estudo: 'studio', pergunta: 'domanda', 'seção': 'sezione', 'secção': 'sezione', 'apêndice': 'appendice' },
    bookInfo: { Escritor: 'writer', Escritores: 'writer', 'Lugar em que foi escrito': 'place', 'Quando foi terminado': 'completed', 'Período descrito': 'period' },
    psalm: 'Salmo',
    maps: { index: 'Índice de Mapas', names: 'Índice remissivo dos mapas', places: ['Lugares no mapa', 'Informações no mapa'], caption: 'MAPA:', see: 'Veja' },
    aliases: {
      gen: 1, gn: 1, ex: 2, exo: 2, le: 3, lev: 3, num: 4, de: 5, deut: 5, jos: 6, jz: 7, jui: 7, ru: 8, '1sa': 9, '1sam': 9, '2sa': 10,
      '2sam': 10, '1rs': 11, '2rs': 12, '1cr': 13, '1cro': 13, '2cr': 14, '2cro': 14, esd: 15, ne: 16, nee: 16, est: 17, sal: 19,
      sl: 19, pr: 20, pro: 20, ec: 21, ecl: 21, can: 22, salomao: 22, canticos: 22, is: 23, isa: 23, je: 24, jer: 24, la: 25, lam: 25,
      ez: 26, eze: 26, da: 27, dan: 27, os: 28, ose: 28, jl: 29, am: 30, ob: 31, obd: 31, jon: 32, miq: 33, na: 34, hab: 35, sof: 36,
      ag: 37, za: 38, zac: 38, mal: 39, mt: 40, mat: 40, mr: 41, mar: 41, lu: 42, luc: 42, lc: 42, jn: 43, at: 44, ro: 45, rom: 45,
      '1co': 46, '1cor': 46, '2co': 47, '2cor': 47, gal: 48, ef: 49, efe: 49, fil: 50, col: 51, '1te': 52, '1tes': 52, '2te': 53,
      '2tes': 53, '1ti': 54, '1tim': 54, '2ti': 55, '2tim': 55, tit: 56, flm: 57, filem: 57, he: 58, heb: 58, tg: 59, tia: 59,
      '1pe': 60, '1ped': 60, '2pe': 61, '2ped': 61, '1jo': 62, '2jo': 63, '3jo': 64, ju: 65, ap: 66, apo: 66, apoc: 66, apocalipse: 66,
    },
  },
  de: {
    insight: { prophet: 'prophet', place: 'stadt ort dorf berg gebiet tal fluss land wüste insel ebene hafen provinz reich hauptstadt lagerplatz quelle' },
    months: ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'],
    dates: 'dm',
    contents: 'Inhaltsverzeichnis',
    answer: ['deine antwort', 'deine antworten'],
    labels: { kapitel: 'capitolo', lied: 'cantico', lektion: 'lezione', teil: 'parte', frage: 'domanda', anhang: 'appendice' },
    bookInfo: { Schreiber: 'writer', 'Wo geschrieben': 'place', 'Wann fertig': 'completed', Zeitspanne: 'period' },
    psalm: 'Psalm',
    maps: { index: 'Kartenindex', names: 'Kartenindex', places: ['Örtlichkeiten auf der Karte', 'Orte auf der Karte'], caption: 'KARTE:', see: 'Siehe' },
    aliases: {
      '1mo': 1, gen: 1, genesis: 1, '2mo': 2, exodus: 2, '3mo': 3, levitikus: 3, '4mo': 4, numeri: 4, '5mo': 5, deuteronomium: 5,
      jos: 6, ri: 7, ru: 8, '1sa': 9, '1sam': 9, '2sa': 10, '2sam': 10, '1ch': 13, '1chr': 13, '2ch': 14, '2chr': 14, esr: 15, ne: 16,
      neh: 16, est: 17, esth: 17, hi: 18, ps: 19, spr: 20, pr: 21, pred: 21, hoh: 22, lied: 22, hohelied: 22, jes: 23, jer: 24, klg: 25,
      klag: 25, hes: 26, da: 27, dan: 27, hos: 28, am: 30, ob: 31, jon: 32, mi: 33, nah: 34, hab: 35, ze: 36, zeph: 36, hag: 37,
      sach: 38, mal: 39, mat: 40, mar: 41, luk: 42, joh: 43, jh: 43, apg: 44, ro: 45, rom: 45, '1kor': 46, '2kor': 47, gal: 48, eph: 49,
      php: 50, phil: 50, kol: 51, '1th': 52, '1thes': 52, '2th': 53, '2thes': 53, '1ti': 54, '1tim': 54, '2ti': 55, '2tim': 55, tit: 56,
      phm: 57, philem: 57, heb: 58, jak: 59, '1pe': 60, '1pet': 60, '2pe': 61, '2pet': 61, '1jo': 62, '1joh': 62, '2jo': 63, '2joh': 63,
      '3jo': 64, '3joh': 64, jud: 65, off: 66, offb: 66,
    },
  },
};

// The words of all languages together: the text is recognised whatever language is chosen.
const all = Object.values(SHEETS);
const alt = (words) => words.sort((a, b) => b.length - a.length).join('|');

/** Card of a language (ISO code), empty if there is none. */
const sheet = (lang) => SHEETS[lang] || SHEETS[String(lang).split('-')[0]] || {};
/** Without accents: "MÄRZ", "fevrier". */
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const MONTH_NAMES = all.flatMap((s) => s.months);
/** Name of a month in one of the languages (capitalised or not) → 0-11, -1 if it isn't one. */
const monthIndex = (s) => {
  const i = MONTH_NAMES.map(plain).indexOf(plain(String(s)));
  return i < 0 ? -1 : i % 12;
};
const LABEL_KIND = Object.assign({}, ...all.map((s) => s.labels));
const LABEL_WORDS = alt(Object.keys(LABEL_KIND));
const CONTENTS_TITLES = new Set(all.map((s) => s.contents));
const STUDY_RE = new RegExp(`^#+\\s*(?:${alt(all.map((s) => s.study).filter(Boolean))})\\s+(.+)$`, 'i');
const ANSWER_WORDS = new Set(all.flatMap((s) => s.answer));
/** Text of an empty answer field ("Your answer"): the words of the cards, plus those learned from the imported publications. */
const isAnswer = (text) => ANSWER_WORDS.has(text.toLowerCase());
const learnAnswers = (words) => (words || []).forEach((w) => ANSWER_WORDS.add(w.toLowerCase()));
const BOOK_INFO = Object.assign({}, ...all.map((s) => s.bookInfo));
// "par.", "parr.", "pars.", "párr.", "párrs.", "Abs.", "§", "§§"
const INSIGHT_PROPHETS = [...new Set(all.map((s) => s.insight.prophet))];
const INSIGHT_PLACES = [...new Set(all.flatMap((s) => s.insight.place.split(' ')))];
const PAR_ABBR = '(?:\\bp(?:arr?|ars|árrs?)\\.|\\bAbs\\.|§§?)';

/** Map titles in every language: mapWords('index') → ['Indice delle cartine', 'Index to Maps', …]. */
const mapWords = (k) => all.flatMap((s) => s.maps[k]);

export { BOOK_INFO, CONTENTS_TITLES, INSIGHT_PLACES, INSIGHT_PROPHETS, LABEL_KIND, LABEL_WORDS, MONTH_NAMES, PAR_ABBR, SHEETS, STUDY_RE, isAnswer, learnAnswers, mapWords, monthIndex, sheet };
