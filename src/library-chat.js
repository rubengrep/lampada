import { ItemView, Notice, Platform, TFile, normalizePath, setIcon } from 'obsidian';
import { dataDir } from './constants.js';
import { fileAt, readFile } from './file.js';
import { contentLang, lang, t, tLabel } from './i18n.js';
import { CONTENTS_TITLES } from './content-languages.js';
import { IndexBuilder, IndexReader, citedCodes, closeness, notePars } from './search.js';
import { SourceList, addScriptureSources, openRouter, plain, renderAskBox, withUserStyle } from './study.js';
import { extractBlock, norm, sleep, stripFrontmatter } from './text.js';
import { addViewSwitch } from './ui.js';

/* ------------------------------------------------------------------ */
/* Ask the library: the AI searches the paragraphs and answers with sources */
/* ------------------------------------------------------------------ */

const CHAT_VIEW_TYPE = 'lampada-chat';

/** Word index in .lampada/data/search/ (the computer creates it, it reaches the phone through sync). */
class LibrarySearch {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.reader = null;
    this.mtime = 0;
  }

  get folder() {
    return `${dataDir(this.plugin.settings)}/search`;
  }

  /** Documents to index: the whole library except the indexes (only lists of cross-references). */
  async docs() {
    const lib = this.plugin.library;
    await lib.ensureLoaded();
    return lib.pubs.filter((p) => !/^dx/.test(p.symbol)).flatMap((p) => p.docs.filter((d) => d.file && !CONTENTS_TITLES.has(d.title)));
  }

  /** Note folders to search too (Settings → AI), one per line. */
  folders() {
    return String(this.plugin.settings.chatFolders || '')
      .split('\n')
      .map((f) => f.trim().replace(/^\/+|\/+$/g, ''))
      .filter(Boolean);
  }

  /** Notes of those folders (with subfolders), except the publications, which are already there. */
  async notes() {
    const fs = this.folders();
    if (!fs.length) return [];
    const lib = this.plugin.library;
    await lib.ensureLoaded();
    return this.app.vault.getMarkdownFiles().filter((f) => fs.some((x) => f.path.startsWith(`${x}/`)) && !(lib.byFile && lib.byFile.has(f.basename)));
  }

  /** The index as it is now on disk (reloaded if it changed, e.g. arrived from the computer). → reader or null */
  async open() {
    const a = this.app.vault.adapter;
    const st = await a.stat(`${this.folder}/meta.json`).catch(() => null);
    if (!st) return (this.reader = null);
    if (this.reader && st.mtime === this.mtime) return this.reader;
    const meta = JSON.parse(await a.read(`${this.folder}/meta.json`));
    const pars = await a.readBinary(`${this.folder}/pars.bin`);
    this.reader = new IndexReader(meta, pars, (k) => a.readBinary(`${this.folder}/s-${k}.bin`).catch(() => null), () => a.read(`${this.folder}/words.json`).then(JSON.parse, () => null));
    this.mtime = st.mtime;
    return this.reader;
  }

  /** Reads all documents and rewrites the index (about 70 MB of memory for 23 thousand documents: fine on the phone too). */
  async build(progress = () => {}) {
    const docs = await this.docs();
    // Stop words and roots of the content language; kept in meta.lang (it changes → the index must be rebuilt).
    const b = new IndexBuilder(contentLang(this.plugin.settings));
    const cited = {}; // verse code → how many documents cite it ("Most cited" in the search)
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      const f = fileAt(this.app, `${d.pub.prefix}${d.rel}`);
      if (f) {
        const body = stripFrontmatter(await readFile(this.app, f));
        b.addDoc(d.file, body);
        for (const c of citedCodes(body)) cited[c] = (cited[c] || 0) + 1;
      }
      if (i % 300 === 0) {
        progress(t('Reading the publications: {i}/{n}…', { i, n: docs.length }));
        await sleep(0);
      }
    }
    // Your notes: the key is the path (with "/"), that of publications is the file name.
    const notes = await this.notes();
    for (let i = 0; i < notes.length; i++) {
      b.addDoc(notes[i].path, await this.app.vault.cachedRead(notes[i]), { plain: true });
      if (i % 300 === 0) {
        progress(t('Reading the notes: {i}/{n}…', { i, n: notes.length }));
        await sleep(0);
      }
    }
    progress(t('Writing the index…'));
    const out = b.finish({ built: Date.now(), docTotal: docs.length, folders: this.folders(), noteTotal: notes.length });
    const a = this.app.vault.adapter;
    if (await a.exists(this.folder)) await a.rmdir(this.folder, true);
    await a.mkdir(this.folder);
    for (const [k, buf] of out.shards) await a.writeBinary(`${this.folder}/s-${k}.bin`, buf);
    await a.writeBinary(`${this.folder}/pars.bin`, out.pars);
    await a.write(`${this.folder}/words.json`, JSON.stringify(out.vocab));
    await a.write(`${this.folder}/cited.json`, JSON.stringify(cited));
    // meta.json last: as long as it is missing, there is no index.
    await a.write(`${this.folder}/meta.json`, JSON.stringify(out.meta));
    this.reader = null;
    return out.meta;
  }

  /** How many documents cite each verse: { code: n }; null with an index made before this file existed. */
  async cited() {
    if (!(await this.open())) return null;
    if (this.citedAt !== this.mtime) {
      this.citedMap = await this.app.vault.adapter.read(`${this.folder}/cited.json`).then(JSON.parse, () => null);
      this.citedAt = this.mtime;
    }
    return this.citedMap;
  }

  /**
   * Paragraphs that contain the words, closest first: [{ d (library document, or null for a note), file,
   * pid, text, pub, title, target (to open) }]. `symbol` limits to one publication (w, g, it…; "note" = only your
   * notes), `newest` = the most recent first, "in quotes" = exactly those words. Without index → null.
   * The array has `fixed` = [[typed, used instead]] if a word was corrected, `more` if there are others.
   */
  async find(words, { symbol, limit = 6, newest = false } = {}) {
    const reader = await this.open();
    if (!reader) return null;
    const lib = this.plugin.library;
    await lib.ensureLoaded();
    const sym = String(symbol || '').trim().toLowerCase();
    const isNote = (key) => key.includes('/');
    const docFilter = !sym ? null : sym === 'note' ? isNote : (key) => (lib.byFile.get(key)?.pub.symbol || '').toLowerCase() === sym;
    const phrase = /^\s*["“«](.+)["”»]\s*$/.exec(words)?.[1];
    // The index doesn't know where the words are: the best ones are read and put in order again.
    const hits = await reader.search(words, { limit: Math.max(limit * 2, phrase || newest ? 80 : 30), docFilter });
    const pubs = await this.plugin.bible.docPublications().catch(() => new Map());
    const bodies = new Map();
    const read = async (d, key) => {
      if (!bodies.has(key)) {
        const f = fileAt(this.app, d ? `${d.pub.prefix}${d.rel}` : key);
        bodies.set(key, f ? { f, body: await readFile(this.app, f) } : null);
      }
      return bodies.get(key);
    };
    const squash = (s) => norm(s).replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
    const out = [];
    for (const h of hits) {
      const d = isNote(h.doc) ? null : lib.byFile.get(h.doc);
      const got = await read(d, h.doc);
      if (!got) continue;
      const md = d ? extractBlock(got.body, `p${h.pid}`) : notePars(got.body).find((x) => x.pid === h.pid)?.md;
      if (!md) continue;
      const text = plain(md);
      if (phrase && !squash(text).includes(squash(phrase))) continue;
      // Lines of an index or lists of references: many links and little text.
      const links = [...md.matchAll(/\[\[[^\]|]*\|?([^\]]*)\]\]|\[([^\]]*)\]\(/g)].reduce((n, m) => n + (m[1] || m[2] || '').length, 0);
      // Headings and captions say less than a paragraph (titles have their own group).
      const score = h.score * (1 + closeness(text, hits.words, reader.meta.lang)) * (links > text.length / 2 ? 0.5 : 1) * (text.length < 90 ? 0.6 : 1);
      const x = { file: got.f, pid: h.pid, text, score };
      if (d) Object.assign(x, { d, pub: pubs.get(d.file) || d.pub.title, title: d.title, date: this.plugin.bible.docDates?.get(d.file)?.key || String(d.pub.year || ''), target: { cite: d.file, par: h.pid } });
      else Object.assign(x, { d: null, pub: t('My note'), title: got.f.basename, date: '', target: { note: got.f.path, line: h.pid } });
      out.push(x);
    }
    out.sort((a, b) => b.score - a.score);
    const best = out.slice(0, newest ? Math.max(limit, 40) : limit);
    if (newest) best.sort((a, b) => b.date.localeCompare(a.date));
    return Object.assign(best.slice(0, limit), { more: out.length > limit, ...(hits.fixed && { fixed: hits.fixed }) });
  }

  /** Like find, but the paragraphs become sources of `list` (for the AI). → source identifiers. */
  async search(list, words, opts) {
    const found = await this.find(words, opts);
    if (!found) throw new Error(t('The library index is missing: create it from Ask the library → Create the index.'));
    return found.map((x) => list.add(sourceLabel(x), `(${x.pub}) ${x.text.slice(0, 1200)}`, x.target)).filter(Boolean);
  }
}

/* ---------------- the AI with tools ---------------- */

// Prompts are translated when needed (t() in askLibrary): they stay the same between questions as long as the language doesn't change.
const CHAT_SYSTEM = `Aiuti un Testimone di Geova a studiare la Bibbia e le pubblicazioni della sua biblioteca (La Torre di Guardia, Svegliatevi!, libri, opuscoli, Perspicacia nello studio delle Scritture, Bibbia per lo studio con note, Guida per l'adunanza…).
Trovi le informazioni con gli strumenti:
- cerca: ricerca per PAROLE (non per significato) nei paragrafi delle pubblicazioni. Usa 2-4 parole importanti per volta, senza articoli né frasi intere. Fai più ricerche con sinonimi e forme diverse (es. "ansia", poi "preoccupazioni angoscia"). Una parola che finisce con * trova tutte quelle che iniziano così (es. "perdon*").
- versetto: un versetto della Bibbia con le note di studio, i riferimenti a margine e i paragrafi delle pubblicazioni che lo citano.
Fai almeno 2 ricerche prima di rispondere (al massimo 6). Se i risultati sono fuori tema, cambia parole.
Poi rispondi in italiano semplice e chiaro, in testo normale (niente titoli, grassetto o altra formattazione; un trattino all'inizio della riga solo per un elenco).
- Usa SOLO quello che dicono le fonti trovate; non aggiungere informazioni tue.
- Dopo ogni affermazione metti la fonte tra parentesi quadre: [F3] oppure [F3, F7].
- Se le fonti non bastano per rispondere, dillo chiaramente.`;

// With the note folders in the index (Settings → AI).
const NOTES_HINT = `
La ricerca trova anche paragrafi delle note personali dell'utente (fonti «…» senza ¶, con "(Mia nota)"): usale se servono, ma dì quando una cosa viene dalle sue note e non da una pubblicazione.`;

/** Name of a source. A title of one word ("April" in the daily text, "Introduction") says nothing on its own: the publication goes first. */
const sourceLabel = (x) => (x.d ? `${/\s/.test(x.title.trim()) ? '' : `${x.pub}, `}«${x.title}» ¶${x.pid}` : `«${x.title}»`);

const chatTools = () => [
  {
    type: 'function',
    function: {
      name: 'cerca',
      description: t('Searches by words in the paragraphs of the publications. Returns the most relevant paragraphs as sources [F…].'),
      parameters: {
        type: 'object',
        properties: {
          parole: { type: 'string', description: t('Words to search for, separated by spaces (e.g. "forgiv* offense resentment").') },
          pubblicazione: { type: 'string', description: t('Optional, symbol of a single publication: w = The Watchtower, g = Awake!, it = Insight, nwtsty = Study Bible, mwb = Meeting Workbook; note = personal notes only.') },
        },
        required: ['parole'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'versetto',
      description: t('A Bible verse (or a few verses) with study notes, references and the paragraphs of publications that cite it.'),
      parameters: { type: 'object', properties: { riferimento: { type: 'string', description: t('E.g. "John 3:16" or "Psalm 23:1-4".') } }, required: ['riferimento'] },
    },
  },
];

const MAX_ROUNDS = 8;

function sourceLines(list, ids) {
  const byId = new Map(list.items.map((x) => [x.id, x]));
  return ids.map((id) => byId.get(id)).filter(Boolean).map((x) => `[${x.id}] ${x.label} ${x.text}`).join('\n');
}

async function runTool(plugin, list, name, args) {
  if (name === 'cerca') {
    const ids = await plugin.librarySearch.search(list, String(args.parole || ''), { symbol: args.pubblicazione });
    return ids.length ? sourceLines(list, ids) : t('No paragraphs found: try other words.');
  }
  if (name === 'versetto') {
    const bible = plugin.bible;
    await bible.ensureLoaded();
    const ref = bible.parseReference(String(args.riferimento || ''));
    if (!ref || ref.invalid || !ref.chapter || !ref.verse) return t('Reference not recognized: write it like "John 3:16".');
    // ponytail: per-call cap by raising the list's one, so the F numbers stay unique across the whole conversation.
    const start = list.items.length;
    const budget = list.budget;
    list.budget = Math.min(budget, list.chars + 15000);
    try {
      await addScriptureSources(plugin, [ref], list, '', { maxVerses: 5, citesFirst: true });
    } finally {
      list.budget = budget;
    }
    const ids = list.items.slice(start).map((x) => x.id);
    return ids.length ? sourceLines(list, ids) : t('Nothing new on this verse (it may already be among the sources).');
  }
  return t('Unknown tool: {name}', { name });
}

/**
 * A question in the chat: the AI does its searches (says where it is with `status`) and answers with the sources [F…].
 * The conversation (messages and sources) stays in chat.ctx until "New conversation".
 */
const stripCites = (s) => String(s).replace(/\s*\[F\d+(?:\s*,\s*F\d+)*\]/g, '');

/* ---------------- saved conversations ---------------- */

// One file per conversation, with the user's data: it reaches the other devices and two conversations don't clash.
const chatDir = (plugin) => normalizePath(`${plugin.settings.notesFolder}/JW Library/chat`);

/** Saved conversations, most recent first. */
async function listChats(plugin) {
  const list = await plugin.app.vault.adapter.list(chatDir(plugin)).catch(() => null);
  const out = [];
  for (const f of list ? list.files : []) {
    if (!f.endsWith('.json') || f.includes('.sync-conflict-')) continue;
    const c = await plugin.readJson(f);
    if (c && c.id && Array.isArray(c.turns)) out.push(c);
  }
  return out.sort((x, y) => (y.updated || 0) - (x.updated || 0));
}

/** Saves the conversation (only answered questions; of the sources the start of the text, for the tooltip). */
async function saveChat(plugin, chat) {
  const turns = chat.turns
    .filter((x) => x.a)
    .map((x) => ({ q: x.q, a: x.a, parts: (x.parts || []).map((p) => (p.src ? { src: { label: p.src.label, text: p.src.text.slice(0, 300), target: p.src.target } } : p)) }));
  if (!turns.length) return;
  chat.id = chat.id || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  chat.created = chat.created || Date.now();
  chat.title = chat.title || turns[0].q.replace(/\s+/g, ' ').slice(0, 80);
  const a = plugin.app.vault.adapter;
  const dir = chatDir(plugin);
  if (!(await a.exists(dir))) await a.mkdir(dir);
  await a.write(`${dir}/${chat.id}.json`, JSON.stringify({ id: chat.id, title: chat.title, created: chat.created, updated: Date.now(), turns }));
}

/** Date group in the list, like «Today», «Yesterday»… */
function chatGroup(time, now = Date.now()) {
  const day = (x) => new Date(x).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(time)) / 86400000);
  return days <= 0 ? 'Oggi' : days === 1 ? 'Ieri' : days < 7 ? 'Ultimi 7 giorni' : days < 30 ? 'Ultimi 30 giorni' : 'Prima';
}

async function askLibrary(plugin, chat, question, status) {
  // Resumed conversation (saved, or after an error): the earlier questions and answers, without the [F…] sources of then.
  const history = () => (chat.turns || []).filter((x) => x.a).slice(-10).flatMap((x) => [{ role: 'user', content: x.q }, { role: 'assistant', content: stripCites(x.a) }]);
  const st = chat.ctx || (chat.ctx = { sources: new SourceList(400000), messages: history() });
  const meta = plugin.librarySearch && plugin.librarySearch.reader && plugin.librarySearch.reader.meta;
  const system = withUserStyle(plugin, tLabel(CHAT_SYSTEM) + (meta && meta.noteTotal ? tLabel(NOTES_HINT) : ''));
  st.messages.push({ role: 'user', content: question });
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const json = await openRouter(plugin, {
      messages: [{ role: 'system', content: system }, ...st.messages],
      tools: chatTools(),
      // On the last round it must answer with what it has found.
      ...(round === MAX_ROUNDS - 1 ? { tool_choice: 'none' } : {}),
    });
    const msg = json.choices && json.choices[0] && json.choices[0].message;
    if (!msg) throw new Error(t('Empty reply from the model'));
    const calls = msg.tool_calls || [];
    st.messages.push({ role: 'assistant', content: msg.content || null, ...(calls.length ? { tool_calls: calls } : {}) });
    if (!calls.length) {
      if (!msg.content) throw new Error(t('Empty reply from the model'));
      return { testo: String(msg.content).trim(), ctx: st };
    }
    for (const call of calls) {
      let args = {};
      try {
        args = JSON.parse((call.function && call.function.arguments) || '{}');
      } catch (e) {
        /* unreadable arguments: the tool answers that they are missing */
      }
      const name = call.function && call.function.name;
      status(name === 'versetto' ? t('Reading {ref}…', { ref: args.riferimento || t('the verse') }) : t('Searching: {w}', { w: args.parole || '…' }) + (args.pubblicazione ? ` (${args.pubblicazione})` : ''));
      let out;
      try {
        out = await runTool(plugin, st.sources, name, args);
      } catch (e) {
        out = t('Error: {e}', { e: e.message || e });
      }
      st.messages.push({ role: 'tool', tool_call_id: call.id, content: out });
    }
  }
  throw new Error(t('The model didn’t give an answer'));
}

/* ---------------- the view ---------------- */

class LibraryChatView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.chat = { turns: [] };
    this.chats = [];
    this.building = false;
  }

  getViewType() {
    return CHAT_VIEW_TYPE;
  }

  getIcon() {
    return 'messages-square';
  }

  getDisplayText() {
    return t('Ask the library');
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass('lmp-chat-view');
    // Same bar as the other sections: Back, selector, title; then conversations and new chat.
    const tb = root.createDiv('lmp-toolbar');
    this.backBtn = tb.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': t('Back') } });
    setIcon(this.backBtn, 'arrow-left');
    this.backBtn.addEventListener('click', () => this.inShell && this.inShell.goBack());
    this.backBtn.toggle(!!this.inShell);
    addViewSwitch(tb, this.plugin, 'chat', () => {}, this.inShell);
    tb.createDiv({ cls: 'lmp-tb-title', text: Platform.isPhone ? t('Ask') : t('Ask the library') });
    const side = tb.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': t('Conversations') } });
    setIcon(side, 'panel-left');
    side.addEventListener('click', () => this.toggleSide());
    const add = tb.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': t('New chat') } });
    setIcon(add, 'square-pen');
    add.addEventListener('click', () => this.openChat(null));
    const wrap = root.createDiv('lmp-chat');
    this.sideEl = wrap.createDiv('lmp-chat-side');
    wrap.createDiv('lmp-chat-backdrop').addEventListener('click', () => root.removeClass('side-shown'));
    this.bodyEl = wrap.createDiv('lmp-chat-main');
    await (this.rendering = Promise.all([this.render(), this.renderSide()]));
  }

  snapshot() {
    return {};
  }

  /** Narrow (phone): the list opens over the chat. Wide: it sits on the left and can be hidden. */
  toggleSide() {
    const root = this.contentEl;
    if (root.clientWidth < 700) {
      root.removeClass('side-hidden');
      root.toggleClass('side-shown', !root.hasClass('side-shown'));
    } else root.toggleClass('side-hidden', !root.hasClass('side-hidden'));
  }

  async renderSide() {
    const chats = await listChats(this.plugin);
    const el = this.sideEl;
    el.empty();
    this.chats = chats;
    const add = el.createEl('button', { cls: 'lmp-chat-new' });
    setIcon(add.createSpan(), 'square-pen');
    add.createSpan({ text: t('New chat') });
    add.addEventListener('click', () => this.openChat(null));
    if (!chats.length) el.createDiv({ cls: 'lmp-chat-side-empty', text: t('Your conversations stay here, on your other devices too.') });
    let group = '';
    for (const c of chats) {
      const g = chatGroup(c.updated || c.created);
      if (g !== group) el.createDiv({ cls: 'lmp-chat-group', text: tLabel((group = g)) });
      const row = el.createDiv({ cls: 'lmp-chat-item' });
      row.toggleClass('is-active', c.id === this.chat.id);
      const open = row.createEl('button', { cls: 'lmp-chat-item-title', text: c.title || t('Conversation'), attr: { title: c.title || '' } });
      open.addEventListener('click', () => this.openChat(c));
      const del = row.createEl('button', { cls: 'clickable-icon lmp-chat-item-del', attr: { 'aria-label': t('Delete conversation') } });
      setIcon(del, 'trash-2');
      del.addEventListener('click', () => this.deleteChat(c));
    }
  }

  /** c: a saved conversation, null = new. */
  openChat(c) {
    this.chat = c ? { id: c.id, title: c.title, created: c.created, turns: c.turns.map((x) => ({ ...x })) } : { turns: [] };
    this.contentEl.removeClass('side-shown');
    for (const row of this.sideEl.querySelectorAll('.lmp-chat-item')) row.removeClass('is-active');
    this.renderSide();
    return (this.rendering = this.render());
  }

  /** Deleted right away; for a few seconds «Cancel» puts it back as it was. */
  async deleteChat(c) {
    const a = this.app.vault.adapter;
    const path = `${chatDir(this.plugin)}/${c.id}.json`;
    const raw = await a.read(path).catch(() => null);
    await a.remove(path).catch(() => null);
    if (this.chat.id === c.id) this.openChat(null);
    else this.renderSide();
    if (!raw) return;
    const notice = new Notice(
      createFragment((f) => {
        f.appendText(`${t('Conversation deleted.')} `);
        const undo = f.createEl('a', { text: t('Cancel'), href: '#' });
        undo.addEventListener('click', async (e) => {
          e.preventDefault();
          notice.hide();
          await a.write(path, raw);
          this.renderSide();
        });
      }),
      8000,
    );
  }

  async render() {
    const el = this.bodyEl;
    el.empty();
    this.canAsk = false;
    const empty = el.createDiv('lmp-chat-empty');
    empty.createEl('h2', { text: t('Ask the library') });
    const info = empty.createDiv('lmp-chat-info');
    const search = this.plugin.librarySearch;
    let reader = null;
    try {
      reader = await search.open();
    } catch (e) {
      console.warn('[lampada] indice della chat non leggibile', e);
    }
    if (reader) {
      const m = reader.meta;
      const docs = await search.docs().catch(() => []);
      const fresh = docs.length - (m.docTotal || 0);
      const folders = search.folders();
      const moved = folders.join('\n') !== (m.folders || []).join('\n');
      // Index made with the words of another language (without lang = Italian, earlier indexes).
      const otherLang = (m.lang || 'it') !== contentLang(this.plugin.settings);
      const n = (x) => x.toLocaleString(lang());
      const parts = [
        t('Searching {n} paragraphs in {docs} documents', { n: n(m.count), docs: n((m.docs || []).length) }) + (m.noteTotal ? ` ${t('({n} are your notes)', { n: n(m.noteTotal) })}` : ''),
        t('index from {date}', { date: new Date(m.built).toLocaleDateString(lang()) }),
      ];
      if (fresh > 0) parts.push(t('{n} new documents to add', { n: fresh }));
      if (moved) parts.push(t('the note folders have changed: update the index'));
      if (otherLang) parts.push(t('the content language has changed: update the index'));
      info.createSpan({ text: parts.join(' · ') });
    } else info.createSpan({ text: t('To search the publications you need the word index (about 30 MB, {time}). Made on one device, it reaches the others through sync.', { time: Platform.isMobile ? t('a few minutes on the phone') : t('a few seconds') }) });
    const btn = info.createEl('button', { cls: 'lmp-small-btn', text: this.building ? t('Creating the index…') : reader ? t('Update the index') : t('Create the index') });
    btn.disabled = this.building;
    btn.addEventListener('click', () => this.buildIndex());
    if (!reader) return;
    const chat = this.chat;
    el.appendChild(
      renderAskBox(this.plugin, null, chat, (x) => this.openSource(x), t('Ask the publications something…'), {
        ask: (q, c, status) => askLibrary(this.plugin, c, q, status),
        onDone: () => saveChat(this.plugin, chat).then(() => this.renderSide(), (e) => new Notice(t('Conversation not saved: {e}', { e: e.message || e }))),
        onClear: () => this.openChat(null),
        scroll: true,
      }),
    );
    this.canAsk = true;
    const sugg = empty.createDiv('lmp-chat-sugg');
    for (const q of [t('What does the Bible teach about the resurrection?'), t('How can I overcome anxiety?'), t('Who was Melchizedek?')]) {
      sugg.createEl('button', { text: q }).addEventListener('click', () => this.askNow(q, false));
    }
    const input = el.querySelector('textarea');
    if (input && !Platform.isMobile) input.focus();
  }

  /** Asks a question right away (from "Search or ask": in a new chat): like typing it in the field and pressing enter. */
  async askNow(q, fresh = true) {
    if (fresh && this.chat.turns.length) await this.openChat(null);
    await this.rendering;
    const input = this.bodyEl.querySelector('.lmp-ai-ask-input');
    const send = this.bodyEl.querySelector('.lmp-ai-ask-send');
    if (!this.canAsk || !input || !send) return;
    input.value = q;
    send.click();
  }

  async buildIndex() {
    if (this.building) return;
    this.building = true;
    await this.render();
    const notice = new Notice(t('Creating the index…'), 0);
    try {
      const t0 = Date.now();
      const meta = await this.plugin.librarySearch.build((s) => notice.setMessage(s));
      notice.setMessage(t('Index ready: {n} paragraphs in {s} s', { n: meta.count.toLocaleString(lang()), s: Math.round((Date.now() - t0) / 1000) }));
    } catch (e) {
      console.error('[lampada] indice della chat', e);
      notice.setMessage(t('Index not created: {e}', { e: e.message || e }));
    }
    setTimeout(() => notice.hide(), 5000);
    this.building = false;
    await this.render();
  }

  /** Tapped source: paragraph in the library, verse in the Bible, note at its line. */
  async openSource(t) {
    if (!t) return;
    if (t.verse) return this.plugin.openReader(t.verse);
    if (t.note) {
      const f = this.app.vault.getAbstractFileByPath(t.note);
      return f instanceof TFile ? this.plugin.openNoteAt(f, t.line) : this.app.workspace.openLinkText(t.note, '', true);
    }
    const lib = this.plugin.library;
    await lib.ensureLoaded();
    const d = t.cite && lib.byFile.get(t.cite);
    if (d) return this.plugin.openLibraryDoc(d, t.par);
    if (t.cite) this.app.workspace.openLinkText(t.par ? `${t.cite}#^p${t.par}` : t.cite, '', true);
  }
}

export { CHAT_VIEW_TYPE, LibraryChatView, LibrarySearch, askLibrary, chatGroup, listChats, saveChat, sourceLabel };
