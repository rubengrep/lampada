// Runs inside the test Obsidian (scripts/screens.js): opens every screen in every language and returns what it shows.
// Globals from the script: LANGS. Returns { screens: { 'it · today': [lines] }, errors: [] }.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const screens = {};
const errors = [];
const note = (e) => errors.push(String((e && e.stack) || e).slice(0, 400));
window.addEventListener('error', (e) => note(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => note(e.reason));
const consoleError = console.error;
console.error = (...a) => { a.forEach(note); consoleError(...a); };

const root = () => document.querySelector('.workspace-split.mod-root');
const plugin = () => app.plugins.plugins.lampada;
/** Waits until nothing is added or changed for a moment (attributes don't count: the graph animates them). */
async function settle(quiet = 450, max = 6000) {
  let last = performance.now();
  const start = last;
  const o = new MutationObserver(() => (last = performance.now()));
  o.observe(document.body, { childList: true, subtree: true, characterData: true });
  while (performance.now() - last < quiet && performance.now() - start < max) await wait(40);
  o.disconnect();
}
/** One line per element: depth, tag, classes, labels, own text. The map tiles depend on the network: skipped. */
function dump(el, depth = 0, out = []) {
  if (!el || el.matches('.leaflet-tile-pane, style, script')) return out;
  const cls = [...el.classList].filter((c) => c !== 'is-flash').sort().join('.');
  const attrs = ['aria-label', 'placeholder', 'title', 'type', 'data-icon'].filter((a) => el.hasAttribute(a)).map((a) => `[${a}=${el.getAttribute(a)}]`).join('');
  const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join(' | ');
  const value = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? ` =${el.type === 'checkbox' ? el.checked : el.value}` : '';
  out.push(`${' '.repeat(depth)}${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${attrs}${value}${text ? ' ' + text : ''}`);
  if (el.tagName.toLowerCase() === 'svg' && !el.classList.contains('scrabb-graph')) return out; // icons
  const kids = [...el.children].map((c) => dump(c, depth + 1));
  return out.concat(...kids);
}
const closeModals = () => document.querySelectorAll('.modal-container').forEach((m) => (m.querySelector('.modal-close-button') || m.querySelector('.modal-bg'))?.click());
const click = (sel, text) => {
  const b = [...root().querySelectorAll(sel)].filter((x) => x.offsetParent !== null || x.ownerSVGElement).find((x) => !text || text.test(x.textContent));
  if (!b) throw new Error(`nothing to click: ${sel} ${text || ''}`);
  b.click();
};
const scrabb = (state) => plugin().openScrabb({ focus: null, sel: null, study: null, map: null, ...state });

// Obsidian lists the files in a different order at every start: always by path here.
const files = app.vault.getMarkdownFiles.bind(app.vault);
app.vault.getMarkdownFiles = () => files().sort((a, b) => (a.path < b.path ? -1 : 1));
window.addEventListener('blur', (e) => e.stopImmediatePropagation(), true); // another test window takes the focus: menus would close
app.vault.setConfig('nativeMenus', false); // the system's menus can't be read
Element.prototype.setPointerCapture = () => {}; // refuses the simulated pointer
await settle(800);

for (const lang of LANGS) {
  let p = plugin();
  p.settings.uiLang = lang;
  p.settings.seenVersion = p.manifest.version; // no "What's new" window by itself
  await p.saveSettings();
  await app.plugins.disablePlugin('lampada');
  await app.plugins.enablePlugin('lampada');
  plugin().checkNewIssues = async () => []; // asks jw.org in the background: the list would change halfway
  await settle();
  p = plugin();
  closeModals();
  await p.library.ensureLoaded();
  const shot = async (name, open, from = root, quiet = 450) => {
    try {
      await open();
      await wait(60);
      await settle(quiet);
      screens[`${lang} · ${name}`] = dump(await from());
    } catch (e) {
      screens[`${lang} · ${name}`] = [`ERROR ${e.message}`];
    }
  };
  const modal = () => [...document.querySelectorAll('.modal-container')].pop();
  const shotModal = async (name, open) => {
    await shot(name, open, () => modal() || Promise.reject(new Error('no window')));
    closeModals();
    await settle(100);
  };
  const menu = () => document.querySelector('.menu') || Promise.reject(new Error('no menu'));
  const drag = (el, dx = 0) => {
    const { x, y } = el.getBoundingClientRect();
    const at = (type, d) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x + 3 + d, clientY: y + 3 }));
    at('pointerdown', 0);
    if (dx) at('pointermove', dx);
    at('pointerup', dx);
  };
  const node = (name) => [...root().querySelectorAll('.scrabb-node')].find((n) => n.querySelector('text').textContent === name);
  const command = (id) => () => app.commands.executeCommandById(`lampada:${id}`) || Promise.reject(new Error(`no command ${id}`));

  screens[`${lang} · commands`] = Object.values(app.commands.commands).filter((c) => c.id.startsWith('lampada:')).map((c) => `${c.id} ${c.name}`).sort();
  await shot('today', () => p.openToday());
  await shot('Bible chapter', () => p.openReader(p.bible.parseReference('Gv 3:16')), root, 1500); // the first one also loads the indexes
  await shot('Bible other chapter', () => p.openReader(p.bible.parseReference('Gen 39:2')));
  await shot('library', () => p.openLibraryAt({ mode: 'home' }));
  await shot('library category', () => click('.lmp-lib-cat', /Torre|Watchtower|Atalaya/));
  await shot('meetings of the week', () => p.openLibraryAt({ mode: 'week', week: '2026-01-05' }));
  const docs = [...p.library.byDocId.values()].sort((a, b) => a.rel.localeCompare(b.rel));
  for (const [name, d] of [['study article', docs.find((x) => /^w\//.test(x.rel) && /studio|articolo/i.test(x.title + x.rel)) || docs.find((x) => /^w\//.test(x.rel))], ['meeting workbook', docs.find((x) => /^mwb\//.test(x.rel))]])
    await shot(name, () => p.openLibraryDoc(d));
  await shot('ask', () => p.openLibraryChat());

  // SCRABB: every list, a card of each type, timeline, map, geographic map.
  for (const list of ['principio', 'qualità', 'tema', 'modello', 'illustrazione', 'esperienza', 'situazione', 'persona', 'evento', 'luogo', 'libro'])
    await shot(`SCRABB list ${list}`, () => scrabb({ tab: 'principi', list }));
  for (const [list, name] of [['principio', 'Umiltà davanti a Dio'], ['modello', 'Giuseppe perdona'], ['illustrazione', 'La lampada'], ['situazione', 'Un torto'], ['persona', 'Giuseppe'], ['luogo', 'Egitto']])
    await shot(`SCRABB card ${name}`, () => scrabb({ tab: 'principi', list, study: p.scrabb.byName(name).path }));
  await shot('SCRABB timeline', () => scrabb({ tab: 'cronologia' }));
  await shot('SCRABB timeline card', () => scrabb({ tab: 'cronologia', sel: p.scrabb.byName('Giuseppe').path }));
  await shot('SCRABB timeline lane off', () => click('.scrabb-lane-toggle'));
  await shot('SCRABB timeline lane on', () => click('.scrabb-lane-toggle'));
  await shot('SCRABB graph near', () => scrabb({ tab: 'mappa', depth: 1, focus: p.scrabb.byName('Giuseppe').path }));
  await shot('SCRABB graph all', () => scrabb({ tab: 'mappa', depth: 9, focus: p.scrabb.byName('Giuseppe').path, sel: p.scrabb.byName('Egitto').path }));
  await shot('SCRABB maps', () => scrabb({ tab: 'cartine' }));
  await shot('SCRABB geo map', () => scrabb({ tab: 'cartine', map: '#geo' }));
  await shot('SCRABB geo legend', () => click('.scrabb-geo-icons button:nth-last-child(2)'));
  await shot('SCRABB geo places hidden', () => click('.scrabb-geo-icons button:last-child'));
  await shot('SCRABB geo places shown', () => click('.scrabb-geo-icons button:last-child'));
  await shot('SCRABB geo search', () => {
    const f = root().querySelector('.scrabb-geo-search input');
    f.value = 'Betlemme';
    f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  });
  await shot('SCRABB geo search nothing', () => {
    const f = root().querySelector('.scrabb-geo-search input');
    f.value = 'Atlantide';
    f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  });
  await shot('SCRABB geo route', () => scrabb({ tab: 'cartine', map: '#geo', route: ['Betlemme', 'Egitto', 'Roma (nave)', 'Posto ignoto'] }));
  await shot('SCRABB geo route by ship', () => click('.scrabb-geo-leg-row button'));
  await shot('SCRABB geo route shorter', () => click('.scrabb-geo-route-head button'));
  await shot('SCRABB geo base maps', () => click('.scrabb-geo-icons button:first-child'), menu);
  await shot('SCRABB geo other base map', () => menu().querySelectorAll('.menu-item')[1].click());
  await shot('SCRABB geo saved routes', () => click('.scrabb-geo-icons button:nth-child(2)'), menu);
  await shot('SCRABB geo all routes', () => menu().querySelector('.menu-item').click());
  await shot('SCRABB geo tap a route', () => root().querySelector('.scrabb-geo-trip').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await shot('SCRABB graph again', () => scrabb({ tab: 'mappa', depth: 2, focus: p.scrabb.byName('Perdonare').path }));
  await shot('SCRABB graph tap a card', () => drag(node('Giuseppe')));
  await shot('SCRABB graph drag a card', () => drag(node('Giuseppe'), 40));
  await shot('SCRABB graph type off', () => click('.scrabb-graph-types button'));
  await shot('SCRABB graph type on', () => click('.scrabb-graph-types button'));
  await shotModal('SCRABB choose a card', () => click('.scrabb-graph-focus .scrabb-chip'));
  await shot('SCRABB back to the cards', () => scrabb({ tab: 'principi', list: 'persona', study: p.scrabb.byName('Giuseppe').path }));
  await shotModal('SCRABB new card', () => click('.scrabb-add'));
  await shotModal('SCRABB edit a card', () => click('button', /^(Modifica|Edit|Editar)$/));

  for (const id of ['search', 'goto', 'import-epub', 'download-bible', 'import-jwlibrary', 'export-jwlibrary', 'news']) await shotModal(`window ${id}`, command(id));
  app.setting.open();
  await shot('settings', () => app.setting.openTabById('lampada'), () => app.setting.activeTab.containerEl);
  app.setting.close();
  await settle(100);
}
console.error = consoleError;
return { screens, errors };
