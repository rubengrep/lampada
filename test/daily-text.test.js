// Daily text: a month of «Esaminiamo le Scritture» split into parts in the EPUB (-splitN) becomes a single
// document, and dayTextIn finds the right day (1 is not 10, 11, 21 or 31).
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { convertPubEpub, zipFiles, dayTextIn } = loadPlugin(process.argv[2])._test;

const page = (id, title, body) =>
  `<?xml version="1.0" encoding="utf-8" ?><html><head><title>${title}</title></head><body class="jwac docClass-39 pub-es docId-${id}">${body}</body></html>`;
const day = (pid, title, theme, text) =>
  `<header><h2 id="p${pid}" data-pid="${pid}">${title}</h2></header><p id="p${pid + 1}" data-pid="${pid + 1}" class="themeScrp"><em>${theme}</em></p>` +
  `<div class="bodyTxt"><p id="p${pid + 2}" data-pid="${pid + 2}" class="sb">${text}<a href="#footnote1">*</a></p></div>` +
  `<div class="groupFootnote"><div id="footnote1"><p data-pid="${pid + 3}"><a href="#x">*</a> Nota ${pid}</p></div></div>`;
const epub = {
  'OEBPS/content.opf': `<package><metadata><dc:title>Esaminiamo le Scritture ogni giorno del 2026</dc:title></metadata><manifest>
<item id="toc" href="toc.xhtml" /><item id="c1" href="1102026211.xhtml" /><item id="c2" href="1102026211-split2.xhtml" /><item id="c3" href="1102026211-split3.xhtml" />
</manifest><spine><itemref idref="toc" linear="no" /><itemref idref="c1" /><itemref idref="c2" /><itemref idref="c3" /></spine></package>`,
  'OEBPS/toc.xhtml': page('', 'Indice', '<a href="1102026211.xhtml">Dicembre</a>'),
  'OEBPS/1102026211.xhtml': page('1102026211', 'Martedì 1º dicembre', day(1, 'Martedì 1º dicembre', 'Primo giorno', 'Commento uno.')),
  'OEBPS/1102026211-split2.xhtml': page('1102026211', 'Giovedì 10 dicembre', day(5, 'Giovedì 10 dicembre', 'Non sono più due', 'Commento dieci.')),
  'OEBPS/1102026211-split3.xhtml': page('1102026211', 'Venerdì 11 dicembre', day(9, 'Venerdì 11 dicembre', 'Perdonerà', 'Commento undici.')),
};

(async () => {
  const enc = new TextEncoder();
  const zip = await zipFiles(Object.entries(epub).map(([name, s]) => ({ name, data: enc.encode(s) })));
  const res = await convertPubEpub(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength), { symbol: 'es26' });
  assert.strictEqual(res.docs.length, 1, 'le parti -splitN non sono documenti a parte');
  const d = res.docs[0];
  assert.strictEqual(d.title, 'Dicembre', 'titolo dall’indice, non dal primo giorno');
  for (const g of ['1º dicembre', '10 dicembre', '11 dicembre']) assert.ok(d.md.includes(g), `c’è il ${g}`);
  assert.ok(d.anchors.includes(6) && d.anchors.includes(10), 'paragrafi delle parti dopo la prima');
  assert.ok(d.md.includes('[^2-1]') && d.md.includes('[^3-1]'), 'note in calce delle parti rinumerate');

  const ten = dayTextIn(d.md, 10, 'dicembre');
  assert.strictEqual(ten.title, 'Giovedì 10 dicembre');
  assert.strictEqual(ten.theme, 'Non sono più due');
  assert.strictEqual(ten.text, 'Commento dieci.', 'senza il segno della nota in calce');
  assert.strictEqual(ten.pid, 6);
  assert.strictEqual(dayTextIn(d.md, 1, 'dicembre').theme, 'Primo giorno', '1º');
  assert.strictEqual(dayTextIn(d.md, 11, 'dicembre').theme, 'Perdonerà');
  assert.strictEqual(dayTextIn(d.md, 2, 'dicembre'), null, 'giorno che non c’è');
  assert.strictEqual(dayTextIn(d.md, 10, 'novembre'), null, 'altro mese');
  // English: "Thursday, December 10"
  assert.strictEqual(dayTextIn('## Thursday, December 10\n\n_Theme_ ^p2\n\nText.', 10, 'december').theme, 'Theme');
  assert.strictEqual(dayTextIn('## 9 dicembre\n\n_T_ ^p2\n\nNon \\[completato\\] il giro [Matt. 10:23](x). ^p3', 9, 'dicembre').text, 'Non [completato] il giro Matt. 10:23.', 'parentesi del testo');
  console.log('OK scrittura del giorno');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
