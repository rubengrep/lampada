// Settings open without freezing (15/11/2026: a Setting returned in a Promise froze the phone).
const assert = require('assert');
const { loadPlugin, makeFake } = require('./fake-obsidian');
const { BibleSettingTab } = loadPlugin(process.argv[2])._test;

const plugin = {
  manifest: { version: '0.0.0' },
  downloadFormats: () => [{ id: 'epub', label: 'EPUB' }, { id: 'altro', label: 'Altro' }], downloadFormat: () => 'altro',
  settings: { fontSize: 19, lineHeight: 1.7, fontFamily: 'literata', suggestTrigger: '@', notesFolder: 'N' },
  ui: {}, marks: [], bookmarks: [], jwlBase: null, rbi8Dir: 'N/JW Library/Bibbia con riferimenti',
  noteIndex: { byFile: new Map(), byCode: new Map() },
  bible: { books: [{ versesFile: 'x.json' }] },
  views: () => [],
};
const app = { vault: { adapter: { exists: async () => true }, getAbstractFileByPath: () => null } };
const tab = new BibleSettingTab(app, plugin);
assert.doesNotThrow(() => tab.display());
// Quick prompts: the defaults appear in the list; a saved list takes their place.
const { parsePresets } = loadPlugin(process.argv[2])._test;
assert.strictEqual(parsePresets([{ name: 'Mio', prompt: '' }, { name: ' ', prompt: 'x' }]).length, 1);
assert.deepStrictEqual(parsePresets([{ name: 'Mio', prompt: '' }])[0], { name: 'Mio', prompt: 'Mio' });
assert.strictEqual(parsePresets([]).length, 5);
// If a Promise loops forever, this timer never fires and run-all.js reports the timeout.
setTimeout(() => console.log('OK impostazioni aperte'), 200);
