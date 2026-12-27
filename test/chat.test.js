// Ask the library: saved conversations (one file each), list from the most recent, groups by date,
// and a resumed conversation that sends the model the earlier questions and answers.
const assert = require('assert');
const { loadPlugin, obsidian } = require('./fake-obsidian');
const { _test } = loadPlugin();
const { saveChat, listChats, chatGroup, askLibrary } = _test;

const files = {};
const adapter = {
  exists: async (p) => p in files || Object.keys(files).some((f) => f.startsWith(p + '/')),
  read: async (p) => files[p],
  write: async (p, t) => { files[p] = t; },
  mkdir: async () => {},
  list: async (d) => ({ files: Object.keys(files).filter((f) => f.startsWith(d + '/')), folders: [] }),
};
const plugin = {
  app: { vault: { adapter } },
  settings: { notesFolder: 'N', openrouterKey: 'k' },
  readJson: async (p) => { try { return JSON.parse(files[p]); } catch (e) { return null; } },
};

(async () => {
  const src = { label: 'w24.01 p. 3', text: 'x'.repeat(1000), target: { cite: 'w24.01', par: 3 } };
  const chat = { turns: [{ q: 'Chi era  Melchisedec?', a: 'Un re e sacerdote [F1].', parts: [{ t: 'Un re e sacerdote ' }, { src }] }, { q: 'In attesa', status: '…' }] };
  await saveChat(plugin, chat);
  assert(chat.id, 'id dato al primo salvataggio');
  const saved = JSON.parse(files[`N/JW Library/chat/${chat.id}.json`]);
  assert.strictEqual(saved.title, 'Chi era Melchisedec?');
  assert.strictEqual(saved.turns.length, 1, 'solo le domande con risposta');
  assert.strictEqual(saved.turns[0].parts[1].src.text.length, 300, 'delle fonti solo l’inizio');
  // A conversation without answers creates no file.
  await saveChat(plugin, { turns: [{ q: 'niente' }] });
  assert.strictEqual(Object.keys(files).length, 1);

  files['N/JW Library/chat/vecchia.json'] = JSON.stringify({ id: 'vecchia', title: 'V', updated: 1, turns: [] });
  files['N/JW Library/chat/vecchia.sync-conflict-1-X.json'] = files['N/JW Library/chat/vecchia.json'];
  const list = await listChats(plugin);
  assert.deepStrictEqual(list.map((c) => c.id), [chat.id, 'vecchia'], 'dalla più recente, senza copie di conflitto');

  const now = new Date(2026, 11, 5, 10).getTime();
  const at = (d) => new Date(2026, 11, d, 23).getTime();
  assert.deepStrictEqual([at(5), at(4), at(1), new Date(2026, 10, 20).getTime(), new Date(2026, 9, 1).getTime()].map((x) => chatGroup(x, now)), ['Oggi', 'Ieri', 'Ultimi 7 giorni', 'Ultimi 30 giorni', 'Prima']);

  // Resumption: the model receives the earlier question and answer (without [F1]), then the new question.
  let sent = null;
  obsidian.requestUrl = async (o) => {
    sent = JSON.parse(o.body);
    return { status: 200, json: { choices: [{ message: { content: 'Sì [F1].' } }] } };
  };
  const resumed = { turns: [...list[0].turns, { q: 'Era un re?' }] };
  const r = await askLibrary(plugin, resumed, 'Era un re?', () => {});
  assert.strictEqual(r.testo, 'Sì [F1].');
  assert.deepStrictEqual(sent.messages.slice(1).map((m) => [m.role, m.content]), [
    ['user', 'Chi era  Melchisedec?'],
    ['assistant', 'Un re e sacerdote.'],
    ['user', 'Era un re?'],
  ]);
  console.log('OK tutte le verifiche');
})().catch((e) => { console.error('FALLITO', e.message); process.exit(1); });
