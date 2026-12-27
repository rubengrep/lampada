/* Extra data from imported EPUBs: "La tua risposta" fields, image texts, meeting programme.
   Never overwrites data already present (it comes from more complete sources). No network. */
import { monthStart, parseMeetingHtml, weekFromNumbers, weekStartFromLabel } from './library-data.js';

async function saveJson(plugin, path, data) {
  const a = plugin.app.vault.adapter;
  const dir = path.split('/').slice(0, -1).join('/');
  if (dir && !(await a.exists(dir))) await a.mkdir(dir);
  await a.write(path, JSON.stringify(data));
}

/** files: { 'name.xhtml': text } of the EPUB; issue 'AAAAMM' or null. */
export async function epubExtras(plugin, { symbol, issue, files }) {
  const byName = Object.fromEntries(Object.entries(files).map(([k, v]) => [k.split('/').pop(), v]));
  // Documents: the file name is the docId.
  const docs = Object.entries(byName)
    .filter(([n]) => /^\d+\.xhtml$/.test(n))
    .map(([n, html]) => [n.slice(0, -6), html, new DOMParser().parseFromString(html, 'text/html')]);

  // 1. Answer fields: { docId: { pid: [tt…] } }
  const af = (await plugin.readJson(plugin.answerFieldsPath)) || {};
  af.docs = af.docs || {};
  let changed = false;
  for (const [id, , doc] of docs) {
    if (af.docs[id]) continue;
    const f = {};
    for (const t of doc.querySelectorAll('textarea')) {
      const pid = /^tt\d+$/.test(t.id) && t.closest('[data-pid]');
      if (pid) (f[pid.getAttribute('data-pid')] = f[pid.getAttribute('data-pid')] || []).push(t.id);
    }
    if (Object.keys(f).length) (af.docs[id] = f), (changed = true);
  }
  if (changed) await saveJson(plugin, plugin.answerFieldsPath, af);

  // 2. Alternative texts: { alts: { file: text } }
  const ia = (await plugin.readJson(plugin.imageAltsPath)) || {};
  ia.alts = ia.alts || {};
  changed = false;
  for (const [, , doc] of docs)
    for (const img of doc.querySelectorAll('img')) {
      const file = (img.getAttribute('src') || '').split('/').pop();
      const alt = (img.getAttribute('alt') || '').trim();
      if (file && alt && !ia.alts[file]) (ia.alts[file] = alt), (changed = true);
    }
  if (changed) await saveJson(plugin, plugin.imageAltsPath, ia);

  // 3. Meeting programme: only the missing weeks, if the issue comes from a better source.
  if (symbol !== 'mwb' || !issue) return;
  let mt = await plugin.readJson(plugin.meetingsPath);
  if (!mt || mt.v !== 3) mt = { v: 3, pubs: {}, docs: {}, weeks: {} };
  const key = `mwb|${issue}`;
  const prev = mt.pubs[key];
  // This issue's data is ours (EPUB) only if pubs says so: then it can be updated.
  const ours = prev && prev.src === 'epub';
  await plugin.bible.ensureLoaded().catch(() => {});
  const epub = { bible: plugin.bible, files: byName };
  changed = false;
  for (const [id, html] of docs) {
    const items = parseMeetingHtml(html, epub);
    const h1 = items.find((x) => x.k === 'h1');
    const label = h1 && h1.x.filter((t) => typeof t === 'string').join('');
    const k = h1 && (weekStartFromLabel(label, issue) || weekFromNumbers(label, monthStart(issue)));
    if (!k) continue;
    const mine = ours && (!mt.weeks[k] || mt.weeks[k] === id);
    if (!mine && (mt.weeks[k] || mt.docs[id])) continue;
    mt.weeks[k] = id;
    mt.docs[id] = items;
    changed = true;
  }
  if (prev == null || ours) (mt.pubs[key] = { t: Date.now(), src: 'epub' }), (changed = true);
  if (changed) await saveJson(plugin, plugin.meetingsPath, mt);
}
