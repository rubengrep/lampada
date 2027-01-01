// Takes the screenshots of the README again: npm run images [-- name…] (English only, for every README)
// Never touches the real vault: example notes and highlights, publications downloaded from jw.org by Lampada itself, in
// ~/.cache/lampada-screens/readme-<lang> (delete the folder to redo it). No covers or pictures of the publications in the shots.
// The coloured frames are HTML (readme-images.html) drawn by Chrome; output: docs/<lang>/*.webp (needs cwebp).
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');
const { obsidian, cache } = require('./screens.js');
const demo = require('./readme-demo.js');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HELPERS = `
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const p = app.plugins.plugins.lampada;
const closeAll = () => document.querySelectorAll('.modal-container').forEach((m) => (m.querySelector('.modal-close-button') || m.querySelector('.modal-bg'))?.click());
const words = (text) => String(text).match(/[\\p{L}\\p{M}\\p{N}\\u00ad]+(?:[:.\\-–’'][\\p{L}\\p{M}\\p{N}\\u00ad]+)*|[^\\s\\p{L}\\p{M}\\p{N}\\u00ad]/gu) || [];
const range = (text, phrase, v) => {
  const a = words(text), b = words(phrase);
  const s = a.findIndex((_, i) => b.every((w, j) => a[i + j] === w));
  if (s < 0) throw new Error('not in the text: ' + phrase + ' ← ' + text);
  return { v, s, e: s + b.length - 1 };
};
`;

/** The first time: cards, notes, Bible and publications in the two languages. */
async function prepare(lang) {
  const d = demo[lang];
  const vault = path.join(cache, `readme-${lang}`);
  for (const [name, text] of Object.entries(d.files)) {
    const f = path.join(vault, `${name}.md`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
  if (fs.existsSync(path.join(vault, 'ready'))) return vault;
  console.log(`${lang}: downloading from jw.org…`);
  const o = await obsidian(vault, main);
  try {
    const got = await o.run(`${HELPERS}
      Object.assign(p.settings, { uiLang: '${lang}', bibleLang: '${d.codes[0]}', baseLang: '${d.codes[0]}', seenVersion: p.manifest.version, scrabbFolder: 'SCRABB', symbol: 'nwt', symbols: { E: 'nwt', S: 'nwt' } });
      await p.saveSettings();
      await app.plugins.disablePlugin('lampada'); await app.plugins.enablePlugin('lampada'); await wait(1000);
      const l = app.plugins.plugins.lampada;
      l.checkNewIssues = async () => [];
      const yes = setInterval(() => [...document.querySelectorAll('.modal button')].find((b) => /^(Scarica|Download) \\(/.test(b.textContent.trim()) && !b.disabled)?.click(), 300);
      const out = [];
      for (const code of ${JSON.stringify(d.codes)}) {
        const has = () => app.vault.adapter.exists(code === '${d.codes[0]}' ? '.lampada/markdown/index/nwt.json' : '.lampada/' + code + '/markdown/index/nwt.json');
        await l.setPubLang(code).catch(() => null); await l.bible.ensureLoaded().catch(() => null);
        if (!(await has())) {
          app.commands.executeCommandById('lampada:download-bible');
          let sel = null;
          for (let i = 0; i < 40 && !(sel = document.querySelector('.modal .lmp-bible-dl-lang')); i++) await wait(250);
          if (!sel) throw new Error('no Bible window for ' + code);
          sel.value = code; sel.dispatchEvent(new Event('change')); await wait(1200);
          document.querySelector('.modal .lmp-bible-dl button.mod-cta')?.click();
          for (let i = 0; i < 240 && !(await has()); i++) await wait(500);
          await wait(1500); closeAll();
        }
        await l.library.ensureLoaded();
        for (const [s, i] of ${JSON.stringify(demo.pubs)}) {
          const have = l.library.bySym.get(s);
          if (have && (!i || (have.issues || []).some((y) => y.key === i))) continue;
          const x = await l.downloadPub(s, i, () => {}).catch((e) => ({ title: 'ERR ' + e.message }));
          out.push(code + ' ' + s + (i || '') + ': ' + (x && x.title));
        }
      }
      clearInterval(yes);
      await l.setPubLang('${d.codes[0]}'); await l.refresh(); await l.library.ensureLoaded(); await wait(2000);
      await l.saveAll();
      return out;`);
    console.log(got.join('\n'));
  } finally {
    await o.close();
  }
  fs.writeFileSync(path.join(vault, 'ready'), '');
  return vault;
}

/**
 * Study Bible, encyclopaedia and places: from the library of the vault this plugin is in (only read, only
 * publications: no notes). Without them the panel has fewer sections and the shots that need them stay emptier.
 */
function addStudy(lang, vault) {
  const own = path.join(root, '..', '..', '..', '.lampada', ...(lang === 'it' ? [] : ['E']));
  const copy = (rel) => {
    const [a, b] = [path.join(own, rel), path.join(vault, '.lampada', rel)];
    if (fs.existsSync(a) && !fs.existsSync(b)) fs.cpSync(a, b, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
  };
  for (const s of ['nwtsty', 'nwtstg', 'it']) [`markdown/${s}`, `markdown/index/${s}.json`, `markdown/_media/${s}`].forEach(copy);
  ['data/reference-bible', 'data/map-labels.json', 'data/places-geo.json'].forEach(copy);
}

async function shots(lang, only) {
  const vault = await prepare(lang);
  addStudy(lang, vault);
  const raw = path.join(cache, `readme-shots-${lang}`);
  fs.mkdirSync(raw, { recursive: true });
  // Notes and highlights of the previous run (example ones, written again below).
  fs.rmSync(path.join(vault, 'Note Bibbia'), { recursive: true, force: true });
  fs.rmSync(path.join(vault, '.obsidian', 'plugins', 'lampada', 'stato-desktop.json'), { force: true });
  const [title, kind, body] = demo[lang].sheet;
  const page = path.join(raw, 'sheet.html');
  fs.writeFileSync(page, `<meta charset="utf-8"><title>${title}</title><style>@page { size: A5; margin: 15mm } body { font: 11pt/1.5 Georgia, serif; color: #222 } h1 { font-size: 21pt; margin: 0 } h2 { font-size: 12.5pt; color: #7a5236; margin: 1.1em 0 .2em } p, ol { margin: .2em 0 } table { border-collapse: collapse; width: 100%; margin-top: .4em } td, th { border: 1px solid #ccc; padding: 3px 7px; text-align: left }</style><small>${kind}</small><h1>${title}</h1>${body}`);
  await run(CHROME, ['--headless=new', `--user-data-dir=${path.join(raw, 'chrome')}`, '--no-pdf-header-footer', `--print-to-pdf=${path.join(vault, `${title}.pdf`)}`, `file://${encodeURI(page)}`]);
  const o = await obsidian(vault, main);
  try {
    const errors = await o.run(`${HELPERS}
      const D = ${JSON.stringify(demo[lang])};
      app.vault.setConfig('nativeMenus', false);
      app.vault.setConfig('accentColor', '#3b63a8');
      app.updateAccentColor?.();
      document.head.createEl('style', { text: '::-webkit-scrollbar { display: none } .status-bar { display: none !important }' });
      // Always the same day (week of the downloaded issues), so a shot taken again is the same.
      const RealDate = Date;
      const start = RealDate.now();
      const now = () => new RealDate(${demo.day}).getTime() + RealDate.now() - start; // it moves: Leaflet's fades need it
      window.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } };
      p.settings.seenVersion = p.manifest.version;
      p.checkNewIssues = async () => [];
      p.library.pubCover = () => null; // no covers of the publications in the shots
      await p.library.ensureLoaded(); await p.bible.ensureLoaded();
      if (p.bible.bibles.length > 1 && p.library.bySym.get('nwtsty')) await p.setBible('nwtsty').catch(() => null);
      const errors = [];
      p.marks.length = 0;
      for (const x of D.marks) try {
        if (x.doc) {
          const d = p.library.byDocId.get(x.doc);
          p.addDocMark(x.doc, x.color, [range(await p.library.paragraphText(d, x.v, true), x.text, x.v)]);
          continue;
        }
        const data = await p.bible.getChapter(x.b, x.c);
        const r = range(p.bible.verseText(data, x.v), x.text, x.v);
        const m = p.addMark(x.b, x.c, x.color, [r]);
        if (x.note) await p.saveJwlNote({ book: p.bible.byNum.get(x.b), c: x.c, v: x.v, verseText: p.bible.verseText(data, x.v) }, { guid: crypto.randomUUID(), mark: m.id, title: x.title || x.text, content: x.note, tags: [], date: '' });
      } catch (e) { errors.push(e.message); }
      const fields = await p.docAnswerFields(p.library.byDocId.get(D.doc));
      for (const [pid, text] of Object.entries(D.answers)) for (const tag of (fields || {})[pid] || []) p.setAnswer(D.doc, tag, text);
      await p.saveAll();
      await p.librarySearch.build(() => {}); // index of Ask: paragraphs in the search
      await wait(1500); closeAll();
      return errors;`);
    if (errors.length) console.log(errors.join('\n'));
    await o.send('Emulation.setLocaleOverride', { locale: lang === 'it' ? 'it-IT' : 'en-US' }); // numbers as on a computer in that language
    for (const [name, s] of Object.entries(demo.shots)) {
      if (only.length && !only.includes(name)) continue;
      const [width, height] = s.size;
      await o.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
      await o.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: height - 2 });
      const info = await o.run(`${HELPERS}
        const D = ${JSON.stringify(demo[lang])};
        closeAll();
        document.querySelectorAll('.menu').forEach((m) => m.remove());
        // Panes left open by another shot, also in a previous run.
        [...['markdown', 'pdf'].flatMap((x) => app.workspace.getLeavesOfType(x)), ...app.workspace.getLeavesOfType('lampada-app').slice(1)].forEach((l) => l.detach());
        app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse();
        app.changeTheme('${s.dark ? 'obsidian' : 'moonstone'}');
        Object.assign(p.settings, { readingTheme: 'auto', pageMode: 'scroll', fontFamily: 'literata', fontSize: 19 }, ${JSON.stringify(s.settings || {})});
        p.ui.libPar2 = null;
        p.ui.autoLinks = true;
        p.hideHover(true); // verse preview left by another shot
        await p.toggleAppMode(${s.app !== false});
        try { ${s.run} } catch (e) { return 'ERROR ' + e.stack; }
        p.restyle();
        await wait(${s.wait || 1500});
        document.activeElement?.blur?.();
        ${/openSearch/.test(s.run) ? '' : 'closeAll();'}
        document.querySelectorAll('.notice').forEach((n) => n.remove());
        ${s.after || ''}
        await wait(300);`);
      if (info) console.log(lang, name, info);
      const { result } = await o.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(raw, `${name}.png`), Buffer.from(result.data, 'base64'));
    }
  } finally {
    await o.close();
  }
  return raw;
}

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PLATES = { hero: 690, bible: 560, verse: 976, refs: 800, word: 800, journey: 611, climb: 784, parallels: 678, ask: 670, 'tool-colours': 660, 'tool-preview': 660, 'tool-text': 660, 'tool-lines': 660, 'tool-refs': 660, 'tool-card': 660, notes: 560, windows: 660, meetings: 580, languages: 560, search: 800, scrabb: 580, places: 580, devices: 600, duo: 600 }; // heights in readme-images.html
const run = promisify(execFile);

/** The coloured frames with the shots inside → docs/<lang>/<name>.webp. */
async function frames(lang) {
  const raw = path.join(cache, `readme-shots-${lang}`);
  const out = path.join(root, 'docs', lang);
  fs.mkdirSync(out, { recursive: true });
  const profile = path.join(raw, 'chrome');
  for (const [name, h] of Object.entries(PLATES)) {
    const png = path.join(raw, `_${name}.png`);
    const url = `file://${encodeURI(path.join(__dirname, 'readme-images.html'))}?plate=${name}&lang=${lang}&shots=${encodeURIComponent(raw)}`;
    await run(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=1000,${h}`, '--virtual-time-budget=3000', `--screenshot=${png}`, url]);
    await run('cwebp', ['-quiet', '-q', '84', png, '-o', path.join(out, `${name}.webp`)]);
  }
}

(async () => {
  const args = process.argv.slice(2);
  const langs = args.filter((a) => /^(it|en)$/.test(a));
  const only = args.filter((a) => !langs.includes(a));
  const frameOnly = only.includes('frames'); // only the frames, with the shots already taken
  // allSettled: an error in one language must not leave the other's Obsidian open.
  const done = await Promise.allSettled((langs.length ? langs : ['en']).map(async (l) => {
    if (!frameOnly) await shots(l, only);
    await frames(l);
  }));
  for (const d of done) if (d.reason) throw d.reason;
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
