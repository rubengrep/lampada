// Compares every screen of the working version with a reference one: same content, two separate Obsidian windows.
// Use: npm run screens              main.js of now against that of the last commit
//      npm run screens -- 0.30.0    against a version (or any commit)
//      npm run screens -- HEAD it   only some languages (it,en,es)
// It must say "same" after a refactor; after a visible change, the listed lines must be only the wanted ones.
// Never touches the real vault: the test content (a Bible, two publications from jw.org and a few SCRABB cards) is in
// ~/.cache/lampada-screens, downloaded the first time by Lampada itself; delete the folder to redo it.
// The full list of what each version shows stays in ~/.cache/lampada-screens/{before,now}.json.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const cache = path.join(os.homedir(), '.cache', 'lampada-screens');
const base = path.join(cache, 'vault');
const APP = process.env.OBSIDIAN || '/Applications/Obsidian.app/Contents/MacOS/Obsidian';
const [ref = 'HEAD', langs = 'it,en,es'] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ponytail: a few cards, one or more for each type; add one when a screen needs a case that is not here.
const CARDS = {
  'Principi/Umiltà davanti a Dio': 'tipo: principio\ntemi: ["[[Umiltà]]"]\nversetti: ["Proverbi 11:2", "Giacomo 4:6"]\nordine: 1',
  'Principi/Perdonare': 'tipo: principio\ncategoria: Rapporti\nversetti: ["Colossesi 3:13"]',
  'Temi/Umiltà': 'tipo: qualità',
  'Temi/Regno': 'tipo: tema\nversetti: ["Daniele 2:44"]',
  'Modelli/Giuseppe perdona': 'tipo: modello\nprincipi: ["[[Perdonare]]"]\npersone: ["[[Giuseppe]]"]\nluoghi: ["[[Egitto]]"]\nversetti: ["Genesi 45:4-8"]',
  'Illustrazioni/La lampada': 'tipo: illustrazione\nprincipi: ["[[Umiltà davanti a Dio]]"]',
  'Esperienze/Un fratello': 'tipo: esperienza\nprincipi: ["[[Perdonare]]"]',
  'Situazioni/Un torto': 'tipo: situazione\nprincipi: ["[[Perdonare]]"]\ndomanda: Che cosa faccio?',
  'Persone/Giuseppe': 'tipo: persona\nanno: -1767\nanno_fine: -1657\ncorsia: Patriarchi\nluoghi: ["[[Egitto]]"]\nversetti: ["Genesi 39:2"]\naliases: ["Zafnat-Panea"]',
  'Persone/Paolo': 'tipo: persona\nanno: 5\nanno_fine: 65\napprossimata: true\ncorsia: Gesù e la congregazione',
  'Eventi/Viaggio a Roma': 'tipo: evento\nanno: 58\nanno_fine: 59\npersone: ["[[Paolo]]"]\npercorso: ["Betlemme", "Roma (nave)"]',
  'Eventi/Schiavitù': 'tipo: periodo\nanno: -1657\nanno_fine: -1513\nluoghi: ["[[Egitto]]"]\npercorso: ["Betlemme", "Egitto"]',
  'Luoghi/Egitto': 'tipo: luogo\ncoordinate: 29.87, 31.25',
  'Luoghi/Betlemme': 'tipo: luogo\ncoordinate: 31.7054, 35.2024\naliases: ["Efrata"]',
  'Luoghi/Roma': 'tipo: luogo\ncoordinate: 41.8919, 12.5113',
  'Libri/Genesi (scheda)': 'tipo: libro\npersone: ["[[Giuseppe]]"]',
};

/** An Obsidian of its own on that vault: { run(code), send(method, params), close() }. Used by readme-images.js too. */
async function obsidian(vault, main) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lampada-screens-'));
  const dir = path.join(vault, '.obsidian', 'plugins', 'lampada');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'main.js'), main);
  for (const f of ['manifest.json', 'styles.css']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  fs.writeFileSync(path.join(vault, '.obsidian', 'community-plugins.json'), '["lampada"]');
  fs.writeFileSync(path.join(profile, 'obsidian.json'), JSON.stringify({ vaults: { aaaaaaaaaaaaaaaa: { path: vault, ts: 1, open: true } } }));
  const child = spawn(APP, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'], { stdio: 'ignore' });
  const close = async () => {
    const gone = new Promise((r) => child.once('exit', r));
    if (child.exitCode === null) {
      child.kill();
      await Promise.race([gone, wait(5000)]);
    }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  };
  try {
    let page = null;
    for (let i = 0; !page && i < 120; i++) {
      await wait(250);
      try {
        const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
        page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page' && x.url.startsWith('app://obsidian'));
      } catch (e) { /* not ready yet */ }
    }
    if (!page) throw new Error('Obsidian did not start');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, no) => ((ws.onopen = r), (ws.onerror = no)));
    const waiting = new Map();
    let id = 0;
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (waiting.has(d.id)) waiting.get(d.id)(d); };
    const send = (method, params) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const run = async (code) => {
      const { result, error } = await send('Runtime.evaluate', { expression: `(async () => {${code}\n})()`, awaitPromise: true, returnByValue: true });
      if (error || result.exceptionDetails) throw new Error(error ? error.message : result.exceptionDetails.exception.description);
      return result.result.value;
    };
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const real = await run(`
      for (let i = 0; i < 80 && !(window.app && app.workspace && app.workspace.layoutReady); i++) await new Promise((r) => setTimeout(r, 250));
      const path = app.vault.adapter.basePath;
      if (path !== ${JSON.stringify(vault)}) return path;
      await app.plugins.setEnable(true);
      if (!app.plugins.plugins.lampada) await app.plugins.enablePluginAndSave('lampada');
      document.querySelectorAll('.modal-container .modal-close-button').forEach((b) => b.click());
      return path;`);
    if (real !== vault) throw new Error(`Wrong vault: ${real}`);
    return { run, send, close };
  } catch (e) {
    await close();
    throw e;
  }
}

/** The first time: SCRABB cards, Bible and publications (jw.org's download window is confirmed as a user would). */
async function prepare(main) {
  if (fs.existsSync(path.join(cache, 'ready'))) return;
  console.log('First time: downloading the Bible and two publications from jw.org…');
  fs.rmSync(base, { recursive: true, force: true });
  for (const [name, fm] of Object.entries(CARDS)) {
    const f = path.join(base, 'SCRABB', `${name}.md`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `---\n${fm}\n---\n## Appunti\n\nTesto di prova su [[Perdonare]].\n`);
  }
  fs.writeFileSync(path.join(base, 'Discorso.md'), '---\ndata: 2026-01-10\n---\nHo usato [[La lampada]] e Gv 3:16.\n');
  const o = await obsidian(base, main);
  try {
    const n = await o.run(`
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const p = app.plugins.plugins.lampada;
      Object.assign(p.settings, { uiLang: 'it', bibleLang: 'I' });
      await p.saveSettings();
      await app.plugins.disablePlugin('lampada'); await app.plugins.enablePlugin('lampada'); await wait(1000);
      const l = app.plugins.plugins.lampada;
      const yes = setInterval(() => [...document.querySelectorAll('.modal button')].find((b) => /^Scarica \\(/.test(b.textContent.trim()) && !b.disabled)?.click(), 300);
      app.commands.executeCommandById('lampada:download-bible'); await wait(1500);
      [...document.querySelectorAll('.modal button')].find((b) => /jw\\.org/.test(b.textContent))?.click();
      for (let i = 0; i < 120 && !(l.bible.books && l.bible.books.length); i++) await wait(1000);
      for (const [s, i] of [['w', '202601'], ['mwb', '202601']]) await l.downloadPub(s, i, () => {});
      clearInterval(yes); await l.refresh(); await l.library.ensureLoaded(); await wait(2000);
      return [l.bible.books.length, l.library.byDocId.size, l.scrabb.all().length];`);
    if (n[0] !== 66 || !n[1] || n[2] !== Object.keys(CARDS).length) throw new Error(`Test content not complete: ${n}`);
  } finally {
    await o.close();
  }
  fs.writeFileSync(path.join(cache, 'ready'), '');
}

/** What a version shows. Works on a copy of the test vault. */
async function capture(main, lang) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lampada-vault-')));
  let o = null;
  try {
    const vault = path.join(tmp, 'vault');
    fs.cpSync(base, vault, { recursive: true });
    fs.rmSync(path.join(vault, '.obsidian', 'workspace.json'), { force: true }); // no tabs left open
    o = await obsidian(vault, main);
    return await o.run(`const LANGS = ${JSON.stringify([lang])};\n${fs.readFileSync(path.join(__dirname, 'screens-page.js'), 'utf8')}`);
  } finally {
    if (o) await o.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

/** Lines only in a, taking repeated ones into account. */
function only(a, b) {
  const left = new Map();
  for (const x of b) left.set(x, (left.get(x) || 0) + 1);
  return a.filter((x) => (left.get(x) ? (left.set(x, left.get(x) - 1), false) : true));
}

if (require.main !== module) module.exports = { obsidian, cache };
else (async () => {
  const now = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const before = execFileSync('git', ['show', `${ref}:main.js`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  await prepare(before);
  // One Obsidian for each version and language; all together only on a computer with room for six.
  const jobs = langs.split(',').map((l) => () => Promise.all([capture(before, l), capture(now, l)]));
  const roomy = os.cpus().length >= 8 && os.totalmem() >= 16e9;
  const done = [];
  if (roomy) done.push(...(await Promise.all(jobs.map((j) => j()))));
  else for (const j of jobs) done.push(await j());
  const [a, b] = [0, 1].map((i) => ({ screens: Object.assign({}, ...done.map((d) => d[i].screens)), errors: done.flatMap((d) => d[i].errors) }));
  fs.writeFileSync(path.join(cache, 'before.json'), JSON.stringify(a, null, 1));
  fs.writeFileSync(path.join(cache, 'now.json'), JSON.stringify(b, null, 1));
  let bad = 0;
  const names = [...new Set([...Object.keys(a.screens), ...Object.keys(b.screens)])];
  for (const n of names) {
    const x = a.screens[n] || [];
    const y = b.screens[n] || [];
    if (x.join('\n') === y.join('\n') && !/^ERROR/.test(y[0])) continue;
    bad++;
    const gone = only(x, y);
    const added = only(y, x);
    console.log(`✗ ${n}${gone.length + added.length ? '' : /^ERROR/.test(y[0]) ? ` ${y[0]}` : ' (same lines, other order)'}`);
    for (const [s, l] of [['-', gone], ['+', added]]) {
      for (const t of l.slice(0, 6)) console.log(`   ${s} ${t.trim().slice(0, 200)}`);
      if (l.length > 6) console.log(`   ${s} … ${l.length - 6} more`);
    }
  }
  const known = new Set(a.errors.map((e) => e.split('\n')[0]));
  const errors = [...new Set(b.errors)].filter((e) => !known.has(e.split('\n')[0])); // only the new ones
  for (const e of errors) console.log(`✗ error in the console: ${e}`);
  console.log(`${names.length - bad} of ${names.length} screens same as ${ref}`);
  if (bad || errors.length) process.exit(1);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
