// Salvataggi: i dati utente (file condiviso da 3+ MB) si riscrivono solo quando cambiano davvero.
const assert = require('assert');
const { carica } = require('./obsidian-finto');
const exp = carica(process.argv[2]);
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
  // Impostazioni di lettura: quelle del dispositivo vincono su data.json (che arriva dagli altri dispositivi).
  pl.loadData = async () => ({ settings: { fontSize: 22, symbol: 'x' } });
  await pl.loadAll();
  assert.strictEqual(pl.settings.fontSize, 16, 'dimensione del testo di questo dispositivo');
  assert.strictEqual(pl.settings.symbol, 'x', 'le altre impostazioni arrivano da data.json');
  // In data.json non vanno le impostazioni del dispositivo (altrimenti è sempre diverso tra computer e telefono).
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
