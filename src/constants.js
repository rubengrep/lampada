
import { t, tLabel } from './i18n.js';

const VIEW_TYPE = 'lampada';
// Publication indexes in the open format (<folder>/index/<symbol>.json; formerly "Indici", still read).
const INDEX_MIRROR = 'index';
// Data the plugin derives on its own (answer fields, meetings, covers, Ask index…): hidden, regenerated.
const DATA_DIR = '.lampada/data';
// One library per publication language (settings.bibleLang, site code: I, E…). Italian stays where it was
// (rootFolder and DATA_DIR); the other languages in .lampada/<code>/markdown and .lampada/<code>/data, each with its own
// Bible, indexes, covers, meetings and Ask index.
const pubLang = (s) => (s && s.bibleLang) || 'I';
// Language of the main folder (rootFolder and DATA_DIR): Italian, or that of the Bible already downloaded there by the
// versions before per-language libraries (plugin.js, detectBaseLang). The other languages in .lampada/<language>/.
const baseLang = (s) => (s && s.baseLang) || 'I';
const langRoot = (s, l = pubLang(s)) => (l === baseLang(s) ? (s && s.rootFolder) || '' : `.lampada/${l}/markdown`);
const dataDir = (s, l = pubLang(s)) => (l === baseLang(s) ? DATA_DIR : `.lampada/${l}/data`);

const DEFAULT_SETTINGS = {
  // Publications in the open format (Markdown and Indici/*.json): hidden folder, Obsidian doesn't index them.
  rootFolder: '.lampada/markdown',
  symbol: 'nwtsty',
  // Language of the Bible downloaded from the EPUB (site code: I, E…).
  bibleLang: 'I',
  favLangs: [], // starred publication languages (site codes), first in every menu
  moreLangs: [], // other publication languages chosen by the user (site codes), after the main ones
  // Interface language: 'auto' = that of Obsidian (see i18n.js).
  uiLang: 'auto',
  fontSize: 19,
  lineHeight: 1.75,
  fontFamily: 'atkinson',
  showStudyMarkers: true,
  showRefMarkers: true,
  notesFolder: 'Note Bibbia',
  insertTemplate: '> [!quote] {{link}}\n> {{text}}\n',
  readerLocation: 'tab',
  leftTab: true,
  clickAction: 'reader',
  hoverPreview: true,
  expandBookName: true,
  suggestTrigger: '@',
  openAfterCite: false,
  autoHideBars: true,
  detectPlainRefs: true,
  showCiteMarkers: true,
  scrabbFolder: 'SCRABB',
  scrabbTrigger: '++',
  openrouterKey: '',
  aiModel: '',
  // Quick prompts: [{ name, prompt }]; empty = the predefined ones.
  aiPresets: '',
  aiInstructions: '',
  // Note folders that Ask also searches, one per line.
  chatFolders: '',
  pageMode: 'scroll',
  readingTheme: 'auto',
  margins: 'normal',
  justify: false,
  // Single view (shell): Bible, Library, SCRABB and Ask in a single tab.
  appShell: true,
  // Lampada web (web.js): Lampada.html in the vault, updated at each version; webVersion = the downloaded one.
  webViewer: false,
  webVersion: '',
};

// Abbreviations used in JW Library® (Italian), indexed by book number - 1.
const BOOK_ABBR = [
  'Ge', 'Eso', 'Le', 'Nu', 'De', 'Gsè', 'Gdc', 'Ru', '1Sa', '2Sa', '1Re', '2Re', '1Cr', '2Cr',
  'Esd', 'Ne', 'Est', 'Gb', 'Sl', 'Pr', 'Ec', 'Ca', 'Isa', 'Ger', 'La', 'Ez', 'Da', 'Os', 'Gle',
  'Am', 'Abd', 'Gna', 'Mic', 'Na', 'Aba', 'Sof', 'Ag', 'Zac', 'Mal',
  'Mt', 'Mr', 'Lu', 'Gv', 'At', 'Ro', '1Co', '2Co', 'Gal', 'Ef', 'Flp', 'Col', '1Ts', '2Ts',
  '1Tm', '2Tm', 'Tit', 'Flm', 'Eb', 'Gc', '1Pt', '2Pt', '1Gv', '2Gv', '3Gv', 'Gda', 'Ri',
];

// Additional aliases accepted in "Go to…" (keys already normalised, without spaces/accents).
const EXTRA_ALIASES = {
  ge: 1, gen: 1, es: 2, eso: 2, lev: 3, num: 4, deut: 5, dt: 5, gs: 6, gios: 6, giud: 7,
  sal: 19, salmo: 19, prov: 20, eccl: 21, qo: 21, cant: 22, is: 23, lam: 25, dan: 27,
  mc: 41, lc: 42, ac: 44, at: 44, ap: 66, apoc: 66, apocalisse: 66, riv: 66,
  levit: 3, giob: 18, ecc: 21, ezec: 26, nee: 16, abac: 35, matt: 40, mar: 41, giov: 43,
  rom: 45, efes: 49, filip: 50, ebr: 58, giac: 59,
  '1sam': 9, '2sam': 10, '1cron': 13, '2cron': 14, '1cor': 46, '2cor': 47, '1tess': 52, '2tess': 53,
  '1tim': 54, '2tim': 55, '1piet': 60, '2piet': 61, '1pie': 60, '2pie': 61, '1giov': 62, '2giov': 63, '3giov': 64,
  '1gio': 62, '2gio': 63, '3gio': 64, gio: 43,
};

const CATEGORIES = [
  { from: 1, to: 5, id: 'pent', label: 'Pentateuco' },
  { from: 6, to: 17, id: 'hist', label: 'Libri storici' },
  { from: 18, to: 22, id: 'poet', label: 'Libri poetici' },
  { from: 23, to: 39, id: 'proph', label: 'Libri profetici' },
  { from: 40, to: 44, id: 'gosp', label: 'Vangeli e Atti' },
  { from: 45, to: 65, id: 'lett', label: 'Lettere' },
  { from: 66, to: 66, id: 'rev', label: 'Profezia' },
];

const HIGHLIGHTS = [
  { id: 'yellow', label: 'Giallo' },
  { id: 'green', label: 'Verde' },
  { id: 'blue', label: 'Blu' },
  { id: 'pink', label: 'Rosa' },
  { id: 'orange', label: 'Arancione' },
  { id: 'purple', label: 'Viola' },
];

const FONT_CHOICES = [
  ['atkinson', 'Atkinson Hyperlegible (massima leggibilità)'],
  ['noto', 'Noto (Serif per la Bibbia, Sans per le pubblicazioni)'],
  ['merriweather', 'Merriweather (serif da schermo)'],
  ['literata', 'Literata (serif da libro)'],
  ['serif', 'Serif di sistema'],
  ['sans', 'Sans-serif'],
  ['theme', 'Carattere del tema'],
];

const SECTION_ORDER = ['Approfondimenti', 'Note in calce', 'Riferimenti', 'Media', 'Citato in'];
// Sections of the verse pane (key → displayed name, the same everywhere), in the default order; the user changes it
// (settings.paneOrder). The keys stay the old ones: paneOrder, ui.collapsed and ui.paneTabs use them.
const PANE_SECTIONS = [
  ['Note', 'Note JW Library®'],
  ['Approfondimenti', 'Approfondimenti'],
  ['Note in calce', 'Note in calce'],
  ['Riferimenti', 'Riferimenti'],
  ['Bibbia con riferimenti', 'Rbi8'],
  ['Tempo', 'Linea del tempo'],
  ['Nelle mie note', 'Nelle mie note'],
  ['Media', 'Media'],
  ['Guida', 'Guida alle ricerche'],
  ['Citato in', 'Citato in'],
  ['Luoghi', 'Luoghi del capitolo'],
  ['SCRABB', 'SCRABB'],
];
const PANE_LABELS = new Map(PANE_SECTIONS);
/** Displayed name of a pane section (key of PANE_SECTIONS, or the title as it is). */
const paneLabel = (title) => tLabel(PANE_LABELS.get(title) || title);
/** Order of the pane sections: the chosen one (settings.paneOrder), missing sections at the bottom. */
function paneOrder(settings) {
  const all = PANE_SECTIONS.map(([t]) => t);
  const saved = ((settings && settings.paneOrder) || []).filter((t) => all.includes(t));
  return [...saved, ...all.filter((t) => !saved.includes(t))];
}

export { VIEW_TYPE, INDEX_MIRROR, DATA_DIR, baseLang, pubLang, langRoot, dataDir, DEFAULT_SETTINGS, BOOK_ABBR, EXTRA_ALIASES, CATEGORIES, HIGHLIGHTS, FONT_CHOICES, SECTION_ORDER, PANE_SECTIONS, paneOrder, paneLabel };
