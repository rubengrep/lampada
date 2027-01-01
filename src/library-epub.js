import { Modal, Notice, Platform, setIcon } from 'obsidian';
import { decode, epubInfo, jwLink, mb, noRuby, q, slugify } from './bible-epub.js';
import { jwDownload, rangeSource } from './jw-download.js';
import { hasOwnDocs, issueLabel, LIB_CATEGORIES, studyWeeks } from './library-data.js';
import { MONTH_NAMES, monthIndex } from './content-languages.js';
import { t } from './i18n.js';
import { epubExtras } from './epub-extra.js';
import { fileSrc, writeBinary } from './file.js';
import { unzipEntries } from './jwl-formats.js';
import { nameKey, norm, plainText, verseCode } from './text.js';

/* ------------------------------------------------------------------ */
/* Publications from the site's EPUBs: from a file, by symbol, new issues */
/* ------------------------------------------------------------------ */

const CATEGORY = { w: 'torre-di-guardia', wp: 'torre-di-guardia', ws: 'torre-di-guardia', g: 'svegliatevi', mwb: 'guida-per-ladunanza', km: 'ministero-del-regno' };
const attr = (tag, name) => (new RegExp(`\\b${name}="([^"]*)"`).exec(tag) || [])[1];

/** "w26.01", "w 202601", "mwb26.01", "g25.3", "lff" → { pub, issue }; null if it doesn't look like a symbol. */
function parseSymbol(s) {
  s = String(s).trim().toLowerCase();
  let m = /^([a-z][a-z0-9-]*?)\s*(\d{2})\.(\d{1,2})$/.exec(s);
  if (m && +m[3] >= 1 && +m[3] <= 12) return { pub: m[1], issue: `20${m[2]}${m[3].padStart(2, '0')}` };
  m = /^([a-z][a-z-]*?)\s*(\d{6}|\d{8})$/.exec(s);
  if (m) return { pub: m[1], issue: m[2] };
  return /^[a-z][a-z0-9-]*$/.test(s) ? { pub: s, issue: '' } : null;
}

/**
 * Text of a cross-reference ("(Matt. 15:21-28)", "Riv. 21:3, 4", "Ebr. 5:14–6:1", "Isa 17-20", "Giuda 3") → [start, end] in
 * LLCCCVVV codes (end '' if it is a single verse), with parseReference of the loaded Bible; null if it is not a verse.
 */
function refRange(bible, text) {
  const s = plainText(text).replace(/[()（）]/g, '').replace(/[\s;,.]+$/, '').trim();
  // The name of the book ends before the first number, or later if it has one inside (Korean «요한 1서 4:8»).
  let m = /^(.*?[^\d\s])\s*(\d+)(?::(\d+))?([\s\S]*)$/.exec(s);
  if (!m) return null;
  for (const x of s.matchAll(/(?<=[^\d\s])\s*(\d+)(?::(\d+))?/g)) {
    const name = s.slice(0, x.index);
    if (name.length > m[1].length && bible.names?.has(nameKey(name))) m = [s, name, x[1], x[2], s.slice(x.index + x[0].length)];
  }
  const ref = `${m[1]} ${m[2]}${m[3] ? `:${m[3]}` : ''}`;
  const r = bible.parseReference(ref) || bible.guessReference?.(m[1], +m[2], +m[3] || 1);
  if (!r || r.invalid || !r.chapter) return null;
  const last = (c) => {
    let v = 1;
    while (bible.validCodes && bible.validCodes.has(verseCode(r.book, c, v + 1))) v++;
    return v;
  };
  const start = verseCode(r.book, r.chapter, r.verse || 1);
  const x = /(\d+)(?::(\d+))?\s*$/.exec(m[4]);
  let end = '';
  if (x && r.verse && x[2]) end = verseCode(r.book, +x[1], +x[2]);
  else if (x && r.verse) end = verseCode(r.book, r.chapter, +x[1]);
  else if (x && !m[3]) end = verseCode(r.book, +x[1], last(+x[1]));
  else if (!r.verse) end = verseCode(r.book, r.chapter, last(r.chapter));
  return [start, end > start ? end : ''];
}

/** Closing of an EPUB link: verse, note, cross-reference to another publication, document of the same EPUB, website. */
function linkMd(link, st) {
  let [, pre, txt, post] = /^(\s*)([\s\S]*?)(\s*)$/.exec(link.text);
  const label = () => txt.replace(/\|/g, '');
  let m;
  if ((m = /^#citation(\d+)$/.exec(link.href))) {
    // Punctuation outside the link: "([Sal. 34:7](…); [Isa. 54:17](…))".
    const p = /^([\s\S]*?)([;,.]*)$/.exec(txt);
    txt = p[1];
    post = p[2] + post;
    const r = st.bible && refRange(st.bible, st.cite.get(m[1]) || txt);
    if (!r) return pre + txt + post;
    if (st.pid) st.cites.push([st.pid, r[0], r[1] || r[0]]);
    st.refs.add(r[0]);
    return `${pre}[${txt}](${jwLink(r[0], r[1])})${post}`;
  }
  if ((m = /^#footnote(\d+)$/.exec(link.href))) return `[^${m[1]}]`;
  if ((m = /-extracted\d*\.xhtml#pcitation(\d+)$/.exec(link.href))) {
    const pc = st.pcite.get(m[1]);
    const file = pc && st.findRef(pc.ref);
    if (!file) return pre + txt + post;
    const par = pc.par && /\bpar\./.test(`${pc.ref} ${txt}`) ? `#^p${pc.par}` : '';
    return `${pre}[[${file}${par}|${label()}]]${post}`;
  }
  if ((m = /^(\d+)(?:-split\d+)?\.xhtml(?:#p(\d+))?$/.exec(link.href)) && st.fileOf.has(m[1])) return `${pre}[[${st.fileOf.get(m[1])}${m[2] ? `#^p${m[2]}` : ''}|${label()}]]${post}`;
  if (/^https?:/.test(link.href)) return `${pre}[${txt}](${link.href})${post}`;
  return link.text;
}

/** Inline HTML → Markdown, like the exported notes: bold **, italics _, <sup>, links (only the text, without styles). */
function inlineMd(html, st) {
  html = noRuby(html);
  html = html.replace(/<strong>(<a [^>]*>[\s\S]*?<\/a>)<\/strong>/g, '$1');
  let out = '';
  let link = null;
  for (const [tok] of html.matchAll(/<[^>]*>|[^<]+/g)) {
    if (tok[0] !== '<') {
      // Only normal spaces: the non-breaking one stays.
      const t = decode(tok.replace(/[ \t\r\n]+/g, ' ')).replace(/([[\]*_])/g, '\\$1');
      if (link) link.text += t;
      else out += t;
      continue;
    }
    let m;
    if (link) {
      if (tok === '</a>') (out += linkMd(link, st)), (link = null);
    } else if ((m = /^<a\b[^>]*\bhref="([^"]*)"/.exec(tok))) link = { href: decode(m[1]), text: '' };
    else if (/^<\/?strong\b/.test(tok)) out += '**';
    else if (/^<\/?em\b/.test(tok)) out += '_';
    else if ((m = /^<(\/?)(sup|sub)\b/.exec(tok))) out += `<${m[1]}${m[2]}>`;
    else if (/^<br\b/.test(tok)) out += ' ';
  }
  return out.replace(/\*\*\*\*/g, '');
}

const trimSp = (s) => s.replace(/^[ \t\n]+|[ \t\n]+$/g, '');
const BLOCK_RE =
  /<(p|h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>|<div class="gen-field"[^>]*data-pid="(\d+)"[^>]*>\s*<label[^>]*>([^<]*)<\/label>|<div [^>]*data-pid="(\d+)"[^>]*class="boxTtl[^"]*">([\s\S]*?)<\/div>\s*<\/div>|<img [^>]*src="([^"]+)"|<hr\b|<(\/?)(?:ul|ol)\b|<li\b/g;

/**
 * An EPUB document → Markdown body in the publication format (^pN = data-pid, questions with the pid of the
 * paragraph that follows them, "La tua risposta ^pN", images ![[name]], footnotes). ctx: { bible, fileOf, extracted, findRef, images, dir }.
 */
function docMd(html, ctx) {
  const st = { ...ctx, pid: 0, cites: [], refs: new Set() };
  // Cited verses: id="citationN" → "(Matt. 5:3)" (in French without brackets), the full reference even when the link says "vv. 15 e 16".
  st.cite = new Map([...html.matchAll(/id="citation(\d+)"[^>]*>(?:(?!<\/div>)[\s\S])*?<strong>([^<]*)<\/strong>/g)].map((m) => [m[1], decode(m[2])]));
  // Other publications: header of the extracted text ("***w18 giugno p. 7 Titolo***") and first paragraph (class pN).
  st.pcite = new Map();
  for (const m of (ctx.extracted || '').matchAll(/<span id="pcitation(\d+)"><\/span>([\s\S]*?)<\/a><\/p>([\s\S]*?)(?=<div class="extPubRef">|$)/g))
    st.pcite.set(m[1], { ref: decode(m[2].replace(/<[^>]*>/g, '')).replace(/\*/g, '').trim(), par: (/<p class="p(\d+)\b/.exec(m[3]) || [])[1] });

  const from = Math.max(0, html.search(/<body\b/));
  const to = html.slice(from).search(/<div class="(groupFootnote|groupExt)">/);
  const body = html.slice(from, to < 0 ? undefined : from + to);
  const blocks = [];
  const anchors = [];
  let depth = 0;
  let liNew = false;
  const push = (t) => {
    blocks.push({ t: depth ? `${liNew ? '-   ' : '    '}${t}` : t, li: depth > 0 });
    liNew = false;
  };
  for (const m of body.matchAll(BLOCK_RE)) {
    if (m[1]) {
      const head = m[1][0] === 'h';
      let id = attr(m[2], 'data-pid');
      // Question (p.qu, without data-pid): the pid is in the data-rel-pid of the following paragraph.
      if (!id && /\bqu\b/.test(attr(m[2], 'class') || '')) id = (/data-rel-pid="\[(\d+)/.exec(body.slice(m.index + m[0].length)) || [])[1];
      st.pid = +id || 0;
      let t = trimSp(inlineMd(m[3], st));
      if (head) {
        t = t.replace(/\*\*/g, '').trim();
        if (t) push(`${'#'.repeat(+m[1][1])} ${t.replace(/^(\d+)\./, '$1\\.')}`);
        continue;
      }
      t = t.replace(/^(\d+)\.(\s)/, '$1\\.$2');
      if (!t && !id) continue;
      push(id ? `${t} ^p${id}` : t);
      if (id) anchors.push(+id);
    } else if (m[4]) {
      // Simplified Chinese has the pinyin inside the label: «你Nǐ的de回答huídá».
      const label = noRuby(decode(m[5])).replace(/(\p{sc=Han})[\p{sc=Latin}\p{M}]+/gu, '$1').trim();
      if (label) ctx.answers?.add(label);
      push(`${label || 'La tua risposta'} ^p${m[4]}`);
      anchors.push(+m[4]);
    } else if (m[6]) {
      push(`## ${inlineMd(m[7], { ...st, pid: 0 }).replace(/\*\*/g, '').trim()}`);
      push(` ^p${m[6]}`);
      anchors.push(+m[6]);
    } else if (m[8]) {
      ctx.images.add(ctx.dir + decode(m[8]).replace(/^\.\//, ''));
      push(`![[${decode(m[8]).split('/').pop()}]]`);
    } else if (m[0] === '<hr') push('* * *');
    else if (m[0] === '<li') liNew = true;
    else depth = Math.max(0, depth + (m[9] ? -1 : 1));
  }
  // Lists as in the exported notes: indented blank lines between the blocks of the same list.
  let out = '';
  blocks.forEach((b, i) => {
    if (i) out += blocks[i - 1].li ? (b.li ? '\n    \n' : '\n    \n\n') : '\n\n';
    out += b.t;
  });
  if (blocks.length && blocks[blocks.length - 1].li) out += '\n    \n';
  // Footnotes at the bottom, one per line: their pid goes into anchors and cites, but not into the text (as in the exported notes).
  const notes = [];
  for (const m of html.matchAll(/<div id="footnote(\d+)">\s*<p([^>]*)>\s*<a [^>]*>[^<]*<\/a>([\s\S]*?)<\/p>/g)) {
    st.pid = +attr(m[2], 'data-pid') || 0;
    if (st.pid) anchors.push(st.pid);
    notes.push(`[^${m[1]}]: ${trimSp(inlineMd(m[3], st))}`);
  }
  if (notes.length) out += `\n\n${notes.join('\n')}`;
  return { body: out, anchors, cites: st.cites, refs: [...st.refs] };
}

/** "La Torre di Guardia, gennaio 2026" or "The Watchtower, January 2026" → "202601" (EPUB title, when the file name has no issue). */
function issueFromTitle(title) {
  const m = new RegExp(`\\b(${MONTH_NAMES.map(norm).join('|')})\\b[^\\d]*(\\d{4})`).exec(norm(title));
  return m ? `${m[2]}${String(monthIndex(m[1]) + 1).padStart(2, '0')}` : '';
}

/**
 * EPUB of a publication (ArrayBuffer or { size, read }) → Markdown documents in the .lampada/markdown/ format.
 * opts: { symbol, issue, title, fileName, bible, findRef(crossReference) → file name or null }.
 * Returns { symbol, issue, title, docs: [{ id, title, file, rel, md, anchors, cites }], pubFile: [rel, md], images, files }.
 */
async function convertPubEpub(src, opts = {}) {
  const td = new TextDecoder();
  const texts = {};
  for (const [n, d] of Object.entries(await unzipEntries(src, (n) => /\.(xhtml|opf)$/i.test(n)))) texts[n] = td.decode(d);
  const opfName = Object.keys(texts).find((n) => n.endsWith('.opf'));
  if (!opfName) throw new Error(t('The file isn’t an EPUB.'));
  const opf = texts[opfName];
  const dir = opfName.replace(/[^/]*$/, '');
  // Documents in reading order: the xhtml files named after the docId. A long document (e.g. a month of
  // «Esaminiamo le Scritture») continues in <docId>-splitN.xhtml: the parts are converted one by one and joined.
  const hrefOf = new Map([...opf.matchAll(/<item\b[^>]*>/g)].map(([t]) => [attr(t, 'id'), attr(t, 'href')]));
  const partsOf = new Map();
  for (const m of opf.matchAll(/<itemref\b[^>]*\bidref="([^"]+)"/g)) {
    const h = hrefOf.get(m[1]);
    const p = h && texts[dir + h] && /^(\d+)(?:-split(\d+))?\.xhtml$/.exec(h);
    if (!p || (p[2] && !partsOf.has(p[1]))) continue;
    if (!partsOf.has(p[1])) partsOf.set(p[1], []);
    partsOf.get(p[1]).push({ html: texts[dir + h], n: p[2] || '' });
  }
  // Title of a split document: that of the table of contents (e.g. «Dicembre»), not that of the first part (1 December).
  const toc = Object.entries(texts).find(([n]) => /(^|\/)toc\.xhtml$/.test(n));
  const tocTitle = new Map(toc ? [...toc[1].matchAll(/<a\b[^>]*href="(\d+)\.xhtml"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], decode(m[2].replace(/<[^>]*>/g, '')).trim()]) : []);
  const docs = [...partsOf].map(([id, parts]) => {
    const html = parts[0].html;
    const own = decode((/<title>([^<]*)<\/title>/.exec(html) || [])[1] || id).trim();
    // Without the invisible marks (Japanese): the title is searched as it is typed.
    return { id, parts, title: ((parts.length > 1 && tocTitle.get(id)) || own).replace(/\p{Cf}/gu, ''), cls: (/<body\b[^>]*class="([^"]*)"/.exec(html) || [])[1] || '' };
  });
  if (!docs.length) throw new Error(t('The EPUB has no documents to import.'));
  const fromName = /^([a-z0-9-]+)_[a-z]+(?:_(\d{6,8}))?\.epub$/i.exec(opts.fileName || '') || [];
  // Symbol from the site as it writes it (T-31, like the publisher files); derived from the file: lowercase.
  const symbol = opts.symbol || ((/\bpub-(\S+)/.exec(docs[0].cls) || [])[1] || fromName[1] || '').toLowerCase();
  if (!symbol) throw new Error(t('Can’t find the publication symbol.'));
  const dcTitle = decode((/<dc:title[^>]*>([^<]*)</.exec(opf) || [])[1] || '').trim();
  const issue = opts.issue || fromName[2] || (CATEGORY[symbol] ? issueFromTitle(dcTitle) : '');
  const title = opts.title || dcTitle.replace(/,[^,]*\d{4}\s*$/, '').trim() || symbol;

  const year = issue.slice(0, 4);
  const base = issue ? `${symbol}/${year}/${issue}/` : `${symbol}/`;
  const code = symbol + issue;
  const pubTitle = issue ? `${title} ${year}` : title;
  for (const d of docs) {
    d.file = `${code}_${slugify(d.title) || 'documento'}_${d.id}`;
    d.rel = `${base}${d.file}.md`;
  }
  const images = new Set();
  const answers = new Set();
  const ctx = { answers, bible: opts.bible, fileOf: new Map(docs.map((d) => [d.id, d.file])), findRef: opts.findRef || (() => null), images, dir };
  for (const d of docs) {
    const r = { body: '', anchors: [], cites: [], refs: [] };
    for (const [i, part] of d.parts.entries()) {
      const x = docMd(part.html, { ...ctx, extracted: texts[`${dir}${d.id}-extracted${part.n}.xhtml`] });
      // Footnotes restart from 1 in each part: [^N] becomes [^part-N] after the first.
      r.body += (i ? '\n\n' : '') + (i ? x.body.replace(/\[\^(\d+)\]/g, `[^${i + 1}-$1]`) : x.body);
      r.anchors.push(...x.anchors);
      r.cites.push(...x.cites);
      r.refs.push(...x.refs.filter((c) => !r.refs.includes(c)));
    }
    const docClass = (/\bdocClass-(\d+)/.exec(d.cls) || [])[1];
    const fm = ['---', `title: ${q(d.title)}`, 'aliases:', `  - ${q(d.title)}`, `  - ${q(d.id)}`, 'type: "document"', `book_code: ${q(code)}`, issue && `issue: ${q(issue)}`, `publication: ${q(pubTitle)}`, docClass && `doc_class: ${q(docClass)}`, `id: ${q(d.id)}`];
    if (r.refs.length) fm.push('bible_refs:', ...r.refs.map((c) => `  - ${q(c)}`));
    d.md = `${fm.filter(Boolean).join('\n')}\n---\n\n${r.body}\n`;
    d.anchors = r.anchors;
    d.cites = r.cites;
    delete d.parts;
  }
  const pubMd = ['---', `title: ${q(pubTitle)}`, 'aliases:', `  - ${q(pubTitle)}`, `  - ${q(code)}`, 'type: "publication"', `book_code: ${q(code)}`, '---', '', `# ${pubTitle}`, '', '## Documenti', '', ...docs.map((d) => `- [[${d.file}|${d.title}]]`), ''];
  const files = Object.fromEntries(Object.entries(texts).filter(([n]) => n.endsWith('.xhtml')));
  return { symbol, issue, title, docs, pubFile: [`${base}${code}.md`, pubMd.join('\n')], images: [...images], files, answers: [...answers] };
}

/** Cross-references to other publications ("w18 giugno p. 7 Titolo", "sjj cantico 97 Titolo") → file name in the library. */
function refFinder(lib) {
  return (ref) => {
    const tok = ref.split(/\s/)[0].toLowerCase();
    let pub = lib.bySym.get(tok);
    let yy = '';
    if (!pub && /\d{2}$/.test(tok)) (pub = lib.bySym.get(tok.slice(0, -2))), (yy = tok.slice(-2));
    if (!pub) return null;
    const key = nameKey(ref.slice(tok.length));
    let hits = pub.docs.filter((d) => {
      const k = nameKey(d.title);
      return k.length > 3 && key.endsWith(k);
    });
    // ponytail: same titles in different years → that of the citation's year (w18 → 2018), otherwise the first.
    if (hits.length > 1 && yy) hits = hits.filter((d) => (d.issue || '').slice(2, 4) === yy).concat(hits);
    return hits.length ? hits[0].file : null;
  };
}

/**
 * Writes the converted publication into .lampada/markdown/ (same paths at every import: no duplicates).
 * An index written by another source (without source: "epub") is not touched: if it already has these documents nothing
 * is imported ({ skipped: true }), otherwise the new documents go into index/<symbol>.epub.json, which the library merges.
 */
async function saveEpub(plugin, res, src, progress) {
  const a = plugin.app.vault.adapter;
  const prefix = plugin.bible.prefix;
  const readIdx = (p) => a.read(prefix + p).then(JSON.parse).catch(() => null);
  let idxPath = `index/${res.symbol}.json`;
  let idx = await readIdx(idxPath);
  if (idx && idx.source !== 'epub') {
    if (res.docs.some((d) => idx.docs && idx.docs[d.id])) return { skipped: true };
    const other = idx;
    idxPath = `index/${res.symbol}.epub.json`;
    idx = (await readIdx(idxPath)) || { title: other.title, category: other.category };
  }
  idx = { symbol: res.symbol, title: res.title, folder: res.symbol, category: res.category, ...idx, source: 'epub', lang: res.lang, docs: (idx && idx.docs) || {}, verses: {}, books: {} };
  // Text of the answer fields in this language: LibraryData recognises them with it.
  if (res.answers.length) idx.answer = [...new Set([...(idx.answer || []), ...res.answers])];
  const enc = new TextEncoder();
  const put = (p, text) => writeBinary(plugin.app, prefix + p, enc.encode(text).buffer);
  // Table of contents of a study issue: recognised here from the order of the documents, in any language.
  const contents = res.symbol === 'w' && res.docs.slice(0, 3).find((d) => studyWeeks(d.md, res.issue).length);
  let i = 0;
  for (const d of res.docs) {
    const old = idx.docs[d.id];
    if (old && old.rel !== d.rel) await a.remove(prefix + old.rel).catch(() => null);
    await put(d.rel, d.md);
    idx.docs[d.id] = { file: d.file, rel: d.rel, title: d.title, anchors: d.anchors, cites: d.cites, ...(contents === d && { contents: true }) };
    progress(t('Saving… {n}%', { n: Math.round((++i * 100) / res.docs.length) }));
  }
  await put(...res.pubFile);
  if (res.images.length) {
    progress(t('Saving images…'));
    const want = new Set(res.images);
    for (const [n, data] of Object.entries(await unzipEntries(src, (n) => want.has(n)))) await writeBinary(plugin.app, `${prefix}_media/${res.symbol}/${n.split('/').pop()}`, data.buffer);
  }
  // The index last: if writing is interrupted, the library does not see a half-written publication.
  await put(idxPath, JSON.stringify(idx));
  try {
    await epubExtras(plugin, { symbol: res.symbol, issue: res.issue || null, files: res.files });
  } catch (e) {
    console.warn('[lampada] dati in più dall’EPUB', e);
  }
  return { skipped: false };
}

/** EPUB (ArrayBuffer or { size, read }) → publication in the vault. meta: { symbol, issue, title, fileName }. */
async function importEpub(plugin, src, meta = {}, progress = () => {}) {
  progress(t('Converting…'));
  const bible = await plugin.bible.ensureLoaded().then(() => plugin.bible, () => null);
  const lib = await plugin.library.ensureLoaded().then(() => plugin.library, () => null);
  const res = await convertPubEpub(src, { ...meta, bible, findRef: lib ? refFinder(lib) : null });
  res.lang = plugin.settings.bibleLang || 'I';
  // ponytail: a new publication that is not a known periodical goes among the books (or in the category given by the caller).
  const asked = LIB_CATEGORIES.some(([id]) => id === meta.category) && meta.category;
  res.category = (lib && lib.bySym.get(res.symbol)?.category) || CATEGORY[res.symbol] || asked || 'libri';
  return { ...res, ...(await saveEpub(plugin, res, src, progress)) };
}

/**
 * Downloads the EPUBs found with the API (one "Download from jw.org" confirmation for all) and imports them.
 * On the phone, above 40 MB, it reads only the entries it needs.
 */
async function importInfos(plugin, infos, progress, auto = false) {
  const out = [];
  await jwDownload(plugin.app, infos, async (info, buf, say) => {
    const p = (t) => (say(t), progress(t));
    const src = buf || rangeSource(info.url, info.size);
    out.push(await importEpub(plugin, src, { symbol: info.pub, issue: /^\d{6,8}$/.test(info.issue || '') ? info.issue : '', title: info.title, category: info.category }, p));
  }, { auto });
  return out;
}

const importInfo = async (plugin, info, progress, auto) => (await importInfos(plugin, [info], progress, auto))[0];

const siteLang = (plugin) => plugin.settings.bibleLang || 'I';

/**
 * New issues of the periodicals already there, without downloading them: for each periodical with an issue in the last year it tries the
 * ones after the latest, with the step of the issues there are (monthly, bimonthly…); 404 = not out yet, it
 * stops there. [{ symbol, issue, title, info }]: only API requests, no files.
 */
async function findNewIssues(plugin, progress = () => {}) {
  await plugin.library.ensureLoaded();
  const months = (k) => +k.slice(0, 4) * 12 + +k.slice(4, 6) - 1;
  const key = (n) => `${Math.floor(n / 12)}${String((n % 12) + 1).padStart(2, '0')}`;
  const now = new Date();
  const out = [];
  for (const p of plugin.library.pubs) {
    const keys = [...new Set((p.issues || []).map((i) => i.key).filter((k) => /^\d{6}$/.test(k)))].map(months).sort((x, y) => x - y);
    if (!keys.length || keys[keys.length - 1] < now.getFullYear() * 12 + now.getMonth() - 12) continue;
    const gaps = keys.slice(-5).map((k, i, l) => k - l[i - 1]).slice(1);
    const step = gaps.length ? Math.min(...gaps) : 1;
    for (let n = keys[keys.length - 1] + step; ; n += step) {
      progress(t('{title}, {issue}: searching…', { title: p.title, issue: issueLabel(key(n)) }));
      const info = await epubInfo(siteLang(plugin), p.symbol, key(n));
      if (!info) break;
      out.push({ symbol: p.symbol, issue: key(n), title: `${p.title}, ${issueLabel(key(n))}`, info });
    }
  }
  return out;
}

/** Searches for and downloads the new issues, in the preferred format (EPUB: a single confirmation for all). */
async function newIssues(plugin, progress = () => {}) {
  const list = await findNewIssues(plugin, progress);
  if (!list.length) return [];
  if (plugin.downloadFormat() !== 'epub') {
    const out = [];
    for (const x of list) {
      const r = await plugin.downloadPub(x.symbol, x.issue, progress);
      if (r && !r.skipped) out.push(r);
    }
    return out;
  }
  return (await importInfos(plugin, list.map((x) => ({ ...x.info, label: x.title })), progress)).filter((r) => !r.skipped);
}

/**
 * Several issues one after the other (a whole year): only the first asks for confirmation, one that fails doesn't stop the
 * others. list: [{ symbol, issue, title }]; stopped() is read before each one. → { done, failed: [{ title, why }], cancelled }
 */
async function downloadList(plugin, list, say = () => {}, stopped = () => false) {
  const out = { done: 0, failed: [], cancelled: false };
  for (const [i, x] of list.entries()) {
    if (stopped()) break;
    const head = t('{n} of {total}: {title}', { n: i + 1, total: list.length, title: x.title });
    say(head);
    try {
      await plugin.library.ensureLoaded();
      // downloaded meanwhile (another tab, another device)
      const p = plugin.library.pubs.find((q) => q.symbol.toLowerCase() === x.symbol.toLowerCase());
      const docs = x.issue ? p?.issues?.find((k) => String(k.key).startsWith(x.issue))?.docs : p?.docs;
      if (docs && hasOwnDocs(docs)) continue;
      if (await plugin.downloadPub(x.symbol, x.issue || '', (m) => say(`${head}\n${m}`), '', out.done > 0)) out.done++;
      else out.failed.push({ title: x.title, why: t('not available') });
    } catch (e) {
      if (e && e.cancelled) {
        out.cancelled = true;
        break;
      }
      console.warn('[lampada] download', x.symbol, x.issue, e);
      out.failed.push({ title: x.title, why: (e && e.message) || String(e) });
    }
  }
  return out;
}

let queue = Promise.resolve(); // one list at a time: a second year waits for the first

/** downloadList with a notice that stays (progress, Stop) and the outcome at the end; onDone after the last one. */
function runDownloadList(plugin, title, list, onDone = () => {}) {
  let stop = false;
  const n = new Notice('', 0);
  const el = n.noticeEl;
  el.empty();
  const text = el.createDiv({ cls: 'lmp-dl-list', text: t('{title}: waiting…', { title }) });
  const btn = el.createEl('button', { text: t('Stop') });
  btn.addEventListener('click', (e) => {
    e.stopPropagation(); // a tap on the notice would close it
    stop = true;
    btn.disabled = true;
    btn.setText(t('Stopping after this one…'));
  });
  queue = queue.then(async () => {
    const r = await downloadList(plugin, list, (m) => text.setText(`${title}\n${m}`), () => stop);
    n.hide();
    if (r.done || !r.cancelled) {
      const bad = r.failed.length ? `\n${t('Not downloaded')}: ${r.failed.map((f) => `${f.title} (${f.why})`).join(', ')}` : '';
      new Notice(`${title}: ${r.done === 1 ? t('1 downloaded') : t('{n} downloaded', { n: r.done })}${bad}`, bad ? 15000 : 6000);
    }
    await onDone(r);
  }).catch((e) => {
    n.hide();
    new Notice(errText(e));
  });
  return queue;
}

/** After an import: reloads and opens the publication (the issue, for periodicals). */
async function openImported(plugin, r) {
  await plugin.refresh();
  await plugin.openLibraryAt(r.issue ? { mode: 'issue', sym: r.symbol, issue: r.issue } : { mode: 'pub', sym: r.symbol });
}

const skippedText = (r) => t('“{title}” is already here, from a more complete source: I won’t replace it.', { title: `${r.title}${r.issue ? ` ${issueLabel(r.issue)}` : ''}` });
const errText = (e) => t('Failed: {why}', { why: (e && e.message) || e });
const addedText = (list) => t('Added: {list}', { list: list.map((r) => `${r.symbol} ${issueLabel(r.issue)}`).join(', ') });

/** "Check for new issues" command: progress in a notice. */
async function runNewIssues(plugin) {
  const n = new Notice(t('Looking for new issues…'), 0);
  try {
    const found = await newIssues(plugin, (t) => n.setMessage(t));
    n.hide();
    if (!found.length) return new Notice(t('No new issues.'));
    new Notice(addedText(found));
    await openImported(plugin, found[found.length - 1]);
  } catch (e) {
    n.hide();
    if (e && e.cancelled) return;
    console.warn('[lampada] nuovi numeri', e);
    new Notice(errText(e));
  }
}

/**
 * "Download publications" window: the only place to download from. The format (EPUB, or those of the extensions), the new
 * issues already searched for, by symbol, from an EPUB file, then the actions and pages of the extensions.
 */
class EpubImportModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.say = (t, err = false) => {
      this.status.setText(t);
      this.status.toggleClass('mod-error', err);
    };
  }

  onOpen() {
    const el = this.contentEl;
    const plugin = this.plugin;
    this.modalEl.addClass('lmp-dl-modal');
    this.titleEl.setText(t('Download publications'));
    this.status = createDiv({ cls: 'lmp-bible-dl-status', attr: { 'aria-live': 'polite' } });
    // List grouped as in iOS settings: small heading, card with the rows, note below.
    const group = (title, tail) => {
      const head = el.createDiv('lmp-dl-head');
      head.createSpan({ text: title });
      if (tail) head.appendChild(tail);
      return el.createDiv('lmp-dl-card');
    };
    const iconBtn = (parent, icon, label, cls = '') => {
      const b = parent.createEl('button', { cls: `lmp-dl-icon ${cls}`, attr: { 'aria-label': label } });
      setIcon(b, icon);
      return b;
    };

    // By symbol
    const symCard = el.createDiv('lmp-dl-card');
    const row = symCard.createDiv('lmp-dl-row lmp-dl-sym');
    // With an extension that downloads from links (downloadLink hook) the same field also accepts a link
    const links = plugin.has('downloadLink');
    const sym = row.createEl('input', { type: 'text', cls: 'lmp-epub-sym', attr: { placeholder: links ? t('w26.01, lff… or a link') : 'w26.01, mwb26.01, lff…', 'aria-label': links ? t('Symbol or link') : t('Symbol'), autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go' } });
    const get = row.createEl('button', { cls: 'mod-cta', text: t('Download') });
    el.createDiv({ cls: 'lmp-dl-foot', text: links ? t('The symbol as in citations (year and month for issues), or the link to an article.') : t('As in citations: symbol, then year and month of the issue.') });
    const go = () => {
      const text = sym.value.trim();
      if (links && /^https?:\/\//i.test(text))
        return this.run(async () => {
          this.say(t('Searching…'));
          const r = await plugin.ask('downloadLink', text, this.say);
          if (!r) throw new Error(t('I don’t know what to download from this link.'));
          return r;
        });
      const s = parseSymbol(sym.value);
      if (!s) return this.say(t('Type a symbol, for example w26.01 or lff.'), true);
      this.run(async () => {
        this.say(t('Searching…'));
        return (await plugin.downloadPub(s.pub, s.issue, this.say)) || this.missing(sym.value.trim());
      });
    };
    get.addEventListener('click', go);
    sym.addEventListener('keydown', (e) => e.key === 'Enter' && go());

    // New issues: today's list (searched for automatically once a day); ↻ searches again
    const again = createEl('button', { cls: 'lmp-dl-icon lmp-dl-again', attr: { 'aria-label': t('Check again') } });
    setIcon(again, 'refresh-cw');
    const news = group(t('New issues'), again);
    const drawNews = (list) => {
      news.empty();
      if (!list.length) news.createDiv({ cls: 'lmp-dl-row is-empty', text: t('No new issues.') });
      for (const x of list) {
        const p = plugin.library.bySym && plugin.library.bySym.get(x.symbol);
        const row = news.createDiv('lmp-dl-row');
        const art = row.createDiv('lmp-dl-cover');
        const cover = p && plugin.library.pubCover(p);
        if (cover) art.createEl('img', { attr: { src: fileSrc(this.app, cover), alt: '', loading: 'lazy' } });
        const txt = row.createDiv('lmp-dl-text');
        txt.createDiv({ cls: 'lmp-dl-title', text: p ? p.title.replace(/\s*\(\d{4}\)$/, '') : x.title });
        if (p && x.issue) txt.createDiv({ cls: 'lmp-dl-sub', text: issueLabel(x.issue) });
        iconBtn(row, 'download', t('Download {title}', { title: x.title }), 'is-accent').addEventListener('click', () =>
          this.run(() => plugin.downloadPub(x.symbol, x.issue, this.say).then((r) => r || this.missing(x.title))),
        );
      }
    };
    again.addEventListener('click', async () => {
      again.addClass('is-busy');
      this.say(t('Looking for new issues…'));
      try {
        await plugin.checkNewIssues(true);
        this.say('');
      } catch (e) {
        this.say(errText(e), true);
      }
      again.removeClass('is-busy');
      drawNews(plugin.pendingIssues());
    });
    drawNews(plugin.pendingIssues());
    if (!plugin.ui.newIssues || plugin.ui.newIssues.day !== new Date().toDateString())
      plugin.checkNewIssues().then(() => el.isConnected && drawNews(plugin.pendingIssues()), () => null);

    // File from the device: EPUB, plus the extensions' types (importFile hook). With other types no accept: on the
    // phone an extension iOS doesn't know would make the file unselectable; the choice is made from the name's extension.
    const types = [{ ext: 'epub', label: 'EPUB', run: (f, say) => importEpub(plugin, { size: f.size, read: async (s, e) => new Uint8Array(await f.slice(s, e).arrayBuffer()) }, { fileName: f.name }, say) }];
    for (const p of plugin.providers) {
      const x = typeof p.importFile === 'function' && p.importFile();
      if (x && x.ext && typeof x.run === 'function') types.push(x);
    }
    const input = el.createEl('input', { type: 'file', attr: types.length > 1 ? { style: 'display:none' } : { accept: '.epub,application/epub+zip', style: 'display:none' } });
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      const type = types.find((x) => f.name.toLowerCase().endsWith(`.${x.ext}`));
      if (!type) return this.say(t('This file can’t be imported: choose a {types} file.', { types: types.map((x) => x.label).join(', ') }), true);
      this.run(() => type.run(f, this.say));
    });
    const bottom = el.createDiv('lmp-dl-card lmp-dl-more');
    const link = (icon, text, fn) => {
      const r = bottom.createEl('button', { cls: 'lmp-dl-row lmp-dl-link' });
      setIcon(r.createSpan('lmp-dl-link-icon'), icon);
      r.createSpan({ cls: 'lmp-dl-title', text });
      setIcon(r.createSpan('lmp-dl-chev'), 'chevron-right');
      r.addEventListener('click', fn);
      return r;
    };
    link('file-up', t('From a file ({types})…', { types: types.map((x) => x.label).join(', ') }), () => input.click());

    // Extension actions (libraryActions hook): one row each, below the file
    for (const p of plugin.providers)
      if (typeof p.libraryActions === 'function') for (const a of p.libraryActions() || []) link(a.icon || 'download', a.text, () => (this.close(), a.run()));
    el.appendChild(this.status);
  }

  missing(what) {
    throw new Error(t('“{sym}” isn’t available: check the symbol, or the issue isn’t out yet.', { sym: what }));
  }

  async run(fn) {
    const ctrls = [...this.contentEl.querySelectorAll('button, input')];
    ctrls.forEach((c) => (c.disabled = true));
    try {
      const r = await fn();
      if (r.skipped) return this.say(skippedText(r));
      new Notice(r.list ? addedText(r.list) : t('Imported: {title}', { title: r.title || r.symbol }));
      this.close();
      if (r.open) await this.plugin.openLibraryAt(r.open);
      else if (r.symbol) await openImported(this.plugin, r);
      else await this.plugin.refresh(); // an extension's file: the symbol is not always known
    } catch (e) {
      if (e && e.cancelled) return this.say('');
      console.warn('[lampada] importazione EPUB', e);
      this.say(errText(e), true);
    } finally {
      ctrls.forEach((c) => (c.disabled = false));
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { EpubImportModal, convertPubEpub, downloadList, runDownloadList, findNewIssues, importEpub, importInfo, newIssues, parseSymbol, refRange, runNewIssues };
