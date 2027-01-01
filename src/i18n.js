/* ------------------------------------------------------------------ */
/* Interface and content language                                      */
/* ------------------------------------------------------------------ */
// Texts are written in English in the code, inside t(): t('Open') → 'Apri' in Italian. The key is the English text; a
// missing translation shows the English. For another language: a file in lang/ like es.js, then in DICTS and UI_LANGS.
// Extensions add their texts with addStrings(language, { english: translation }).
import * as obsidian from 'obsidian';
import de from './lang/de.js';
import es from './lang/es.js';
import fr from './lang/fr.js';
import it from './lang/it.js';
import pt from './lang/pt.js';
import { LANGUAGES } from './jw-languages.js';

const DICTS = { en: {}, it, es, fr, pt, de };
// Interface languages: code → name (settings).
const UI_LANGS = { it: 'Italiano', en: 'English', es: 'Español', fr: 'Français', pt: 'Português', de: 'Deutsch' };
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
const JW_LANGS = Object.fromEntries(LANGUAGES.map(([code, iso]) => [code, iso]));
const BY_CODE = new Map(LANGUAGES.map((l) => [l[0], l]));
// Always in the menus; any other one is added when it is chosen (settings.moreLangs).
const MAIN_LANGS = ['I', 'E', 'S', 'F', 'T', 'X'];
/** Publication languages for the menus, the starred ones first: [[code, name]]. */
const pubLangs = (settings) => [...new Set([...((settings && settings.favLangs) || []), ...MAIN_LANGS, ...((settings && settings.moreLangs) || []), (settings && settings.bibleLang) || 'I'])].map((c) => [c, langName(c)]);
/** Name of a publication language, in that language: "Français". */
const langName = (code) => {
  const n = BY_CODE.get(code)?.[2] || code;
  return n[0].toUpperCase() + n.slice(1);
};
/** Publications written from right to left (Hebrew…). */
const isRtl = (code) => !!BY_CODE.get(code)?.[5];
/** Name of a publication language in the interface language: "French", or as jw.org writes it in English. */
function langNameHere(code) {
  const [, iso, , english] = BY_CODE.get(code) || [code, code, code, code];
  try {
    const n = new Intl.DisplayNames([cur], { type: 'language', fallback: 'none' }).of(iso);
    if (n) return n[0].toUpperCase() + n.slice(1);
  } catch (e) { /* code unknown to the device */ }
  return english;
}
const contentLang = (settings) => JW_LANGS[(settings && settings.bibleLang) || 'I'] || 'it';

export { LANGUAGES, MAIN_LANGS, UI_LANGS, JW_LANGS, isRtl, langName, langNameHere, pubLangs, addStrings, compare, contentLang, formatDate, intl, lang, setLang, t, tLabel };
