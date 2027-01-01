import { contentLang, t } from './i18n.js';
import { mdText, terms, wordStart } from './search.js';
import { issueLabel } from './library-data.js';
import { norm, parseCode } from './text.js';

/* ------------------------------------------------------------------ */
/* Search in what you wrote: notes (text and tags) and answers          */
/* ------------------------------------------------------------------ */

/** Line under a note of a publication: title of the document and link to its paragraph (written by the import). */
const DOC_LINE = /^\*\*.*jwlibrary:\/\/\/finder\?docid=(\d+)(?:&par=(\d+))?.*$/m;

/**
 * A note → its parts, one per heading: { line, title, text, n (to search), code?, doc?, par? }. Properties: only the tags.
 * code = verse the file belongs to, doc and par = paragraph of a publication: the place the note is about.
 */
function noteParts(body, name) {
  const lines = String(body).split('\n');
  const out = [];
  let start = 0;
  let tags = '';
  let code = '';
  if (lines[0].trim() === '---') {
    const end = lines.findIndex((l, j) => j > 0 && l.trim() === '---');
    if (end > 0) {
      const head = lines.slice(1, end);
      code = /^codice:\s*["']?(\d{8})\b/m.exec(head.join('\n'))?.[1] || '';
      const at = head.findIndex((l) => /^tags\s*:/i.test(l));
      if (at >= 0) {
        let to = at + 1;
        while (to < head.length && /^\s*-\s/.test(head[to])) to++;
        tags = head.slice(at, to).join(' ').replace(/^tags\s*:/i, '');
      }
      start = end + 1;
    }
  }
  const add = (from, to) => {
    const h = /^#{1,6}\s+(.*)/.exec(lines[from] || '');
    const raw = lines.slice(h ? from + 1 : from, to).join('\n');
    const where = DOC_LINE.exec(raw);
    const text = mdText(raw.replace(DOC_LINE, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^>\s?(\[!\w+\]\S*)?/gm, '')).replace(/\s+/g, ' ').trim();
    const title = h ? mdText(h[1]).trim() : '';
    if (text || title || !out.length) out.push({ line: from, title, text, n: norm(`${name} ${title} ${where ? mdText(where[0]) : ''} ${text} ${tags}`), ...(where ? { doc: where[1], par: where[2] ? +where[2] : null } : code ? { code } : {}) });
  };
  let from = start;
  for (let i = start + 1; i < lines.length; i++) if (/^#{1,6}\s/.test(lines[i])) add(from, i), (from = i);
  add(from, lines.length);
  return out;
}

/** Roots of the words searched: all must be at the beginning of a word. → (text already normalized) => boolean */
function matcher(query, lang) {
  const q = norm(query).trim();
  const phrase = /^["“«](.+)["”»]$/.exec(q)?.[1];
  const roots = phrase ? [phrase] : q.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).flatMap((w) => terms(w, lang));
  const res = roots.map((r) => wordStart(r));
  return { res, test: (n) => res.length > 0 && res.every((r) => n.search(r) >= 0) };
}

/** Notes of the notes folder and answers written in the publications that have all the words: [{ title, sub, text, words, open }]. */
async function searchMine(plugin, query) {
  const { res, test } = matcher(query, contentLang(plugin.settings));
  if (!res.length) return [];
  const { vault } = plugin.app;
  const cache = (plugin.mySearch ||= new Map()); // path → { mtime, parts }
  const folder = String(plugin.settings.notesFolder || '').replace(/^\/+|\/+$/g, '');
  const files = folder ? vault.getMarkdownFiles().filter((f) => f.path.startsWith(`${folder}/`) && !f.path.includes('.sync-conflict-')) : [];
  const out = [];
  const lib = plugin.library;
  await lib.ensureLoaded().catch(() => null);
  const pubName = (d) => `${d.pub.title}${d.issue && d.issue !== 'altro' ? ` · ${issueLabel(d.issue)}` : ''}`;
  for (const f of files.sort((a, b) => b.stat.mtime - a.stat.mtime)) {
    let c = cache.get(f.path);
    if (!c || c.mtime !== f.stat.mtime) cache.set(f.path, (c = { mtime: f.stat.mtime, parts: noteParts(await vault.cachedRead(f), f.basename) }));
    for (const p of c.parts) {
      if (!test(p.n)) continue;
      const d = p.doc && lib.byDocId && lib.byDocId.get(p.doc);
      // the page the note is about, with the note beside; the file only when there is no such page
      const open = d ? () => plugin.openDocNote(d, p.par) : p.code ? () => plugin.openVerseNote(parseCode(p.code)) : () => plugin.openNoteAt(f, p.line);
      out.push({ title: p.title || (d ? d.title : f.basename), sub: d ? pubName(d) : p.title ? f.basename : '', text: around(p.text, res), words: res, open });
    }
  }
  for (const a of Object.values(plugin.answers || {})) {
    if (!a.v || !test(norm(a.v))) continue;
    const d = lib.byDocId && lib.byDocId.get(String(a.doc));
    if (!d) continue;
    out.push({
      title: d.title,
      sub: `${t('My answer')} · ${pubName(d)}`,
      text: around(a.v.replace(/\s+/g, ' '), res),
      words: res,
      open: async () => {
        const fields = (await plugin.docAnswerFields(d).catch(() => null)) || {};
        const pid = Object.keys(fields).find((k) => [].concat(fields[k]).includes(a.tag));
        plugin.openLibraryDoc(d, pid ? +pid : undefined);
      },
    });
  }
  return out;
}

/** The text from a little before the first word found. */
function around(text, res) {
  const n = norm(text);
  if (n.length !== text.length) return text; // accents written apart: the positions would not match
  const at = Math.min(...res.map((r) => n.search(r)).filter((i) => i >= 0), Infinity);
  if (!Number.isFinite(at) || at < 120) return text;
  return `…${text.slice(text.indexOf(' ', at - 80) + 1)}`;
}

export { matcher, noteParts, searchMine };
