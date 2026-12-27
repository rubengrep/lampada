/* ------------------------------------------------------------------ */
/* Interface and content language                                      */
/* ------------------------------------------------------------------ */
// Texts are written in English in the code, inside t(): t('Open') → 'Apri' in Italian. The key is the English text; a
// missing translation shows the English. For another language: a file in lang/ like es.js, then in DICTS and UI_LANGS.
// Extensions add their texts with addStrings(language, { english: translation }).
import * as obsidian from 'obsidian';
import es from './lang/es.js';
import it from './lang/it.js';

const DICTS = { en: {}, it, es };
// Interface languages: code → name (settings).
const UI_LANGS = { it: 'Italiano', en: 'English', es: 'Español' };
let cur = 'it';

/** Obsidian's language ("it", "en"…): getLanguage() from 1.8.7, before that localStorage (empty = English). */
function obsidianLang() {
  try {
    const l = obsidian.getLanguage();
    if (typeof l === 'string' && l) return l;
  } catch (e) { /* old Obsidian */ }
  try {
    return window.localStorage.getItem('language') || 'en';
  } catch (e) {
    return 'en';
  }
}

/** Chooses the language: 'auto' (or empty) = Obsidian's; a language without translations → English. */
function setLang(choice) {
  const l = String(!choice || choice === 'auto' ? obsidianLang() : choice).slice(0, 2).toLowerCase();
  cur = DICTS[l] ? l : 'en';
  return cur;
}

const lang = () => cur;
const addStrings = (l, d) => {
  Object.assign((DICTS[l] ??= {}), d);
  if (l === 'it') fromItalian = null;
};

/** Text in the chosen language; {name} is replaced with vars.name. */
function t(s, vars) {
  const r = DICTS[cur][s] ?? (s && s.replace(/##[a-z]+$/, ''));
  return vars ? r.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : r;
}

/** Like t(), for a word kept in Italian in the data or in a constant (section titles, categories, SCRABB types…). */
let fromItalian = null;
function tLabel(s, vars) {
  fromItalian ??= new Map(Object.entries(DICTS.it).map(([k, v]) => [v, k]));
  return t(fromItalian.get(s) ?? s, vars);
}

// Dates, numbers and comparisons in the chosen language. Creating them costs (~50 µs each, 30 times a comparison with a
// ready collator): in lists and sorts it adds up, so they are created once and reused.
const intlCache = new Map();
function intl(Kind, opts = {}) {
  const k = `${cur}|${Kind.name}|${JSON.stringify(opts)}`;
  let f = intlCache.get(k);
  if (!f) intlCache.set(k, (f = new Kind(cur, opts)));
  return f;
}
/** Comparison for sorting texts (case and accents don't matter). */
const compare = (a, b) => intl(Intl.Collator, { sensitivity: 'base' }).compare(a, b);
/** Date in the chosen language: formatDate(d, { month: 'long', year: 'numeric' }). */
const formatDate = (d, opts) => intl(Intl.DateTimeFormat, opts).format(d);

// Content language (downloaded Bible and publications): site code (settings.bibleLang) → ISO code.
const JW_LANGS = { I: 'it', E: 'en', F: 'fr', S: 'es', X: 'de', T: 'pt' };
const contentLang = (settings) => JW_LANGS[(settings && settings.bibleLang) || 'I'] || 'it';

export { UI_LANGS, JW_LANGS, addStrings, compare, contentLang, formatDate, intl, lang, setLang, t, tLabel };
