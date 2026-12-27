// Saves: user data (shared file of 3+ MB) is rewritten only when it really changes.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const exp = loadPlugin(process.argv[2]);
const Plugin = exp.default || exp;

(async () => {
  let dataJson = 0;
  let userData = 0;
  let written = null;
  const locale = new Map();
  const pl = Object.create(Plugin.prototype);
  Object.assign(pl, {
    settings: { fontSize: 16 }, last: null, ui: {},
    manifest: { dir: '.obsidian/plugins/lampada' },
    app: { loadLocalStorage: (k) => locale.get(k), saveLocalStorage: (k, v) => locale.set(k, v), vault: { adapter: { stat: async () => null } } },
    saveData: async (d) => ((written = d), dataJson++),
    saveUserData: async () => userData++,
  });
  await pl.saveAll(false);
  assert.deepStrictEqual([dataJson, userData], [1, 0], 'solo interfaccia: niente dati utente');
  pl.userDataDirty = true;
  await pl.saveAll(false);
  assert.deepStrictEqual([dataJson, userData], [2, 1], 'dati utente cambiati: salvati');
  assert.strictEqual(pl.userDataDirty, false);
  await pl.saveAll();
  assert.deepStrictEqual([dataJson, userData], [3, 2], 'saveAll() completo salva sempre tutto');
  pl.userDataDirty = true;
  pl.onunload();
  assert.strictEqual(userData, 3, 'alla chiusura salva le modifiche rimaste');
  // Reading settings: the device's ones win over data.json (which arrives from the other devices).
  pl.loadData = async () => ({ settings: { fontSize: 22, symbol: 'x' } });
  await pl.loadAll();
  assert.strictEqual(pl.settings.fontSize, 16, 'dimensione del testo di questo dispositivo');
  assert.strictEqual(pl.settings.symbol, 'x', 'le altre impostazioni arrivano da data.json');
  // The device settings do not go into data.json (otherwise it always differs between computer and phone).
  pl.ui.appMode = true;
  await pl.saveAll(false);
  assert.ok(!('fontSize' in written.settings) && written.settings.symbol === 'x', 'data.json senza fontSize');
  assert.ok(!('appMode' in written.ui), 'data.json senza la modalità app');
  assert.strictEqual(locale.get('lampada-ui-dispositivo').appMode, true, 'la modalità app resta sul dispositivo');
  console.log('OK salvataggi');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
