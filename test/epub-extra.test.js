// Extra data from the EPUBs: answer fields, image texts, meeting program and source rule.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
global.DOMParser = require('./fake-dom').DOMParser;
const { epubExtras, weekStartFromLabel } = loadPlugin(process.argv[2])._test;

const doc = (id, body) => `<?xml version="1.0" encoding="utf-8" ?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body class="pub-mwb docId-${id}">${body}</body></html>`;
const weekHtml = (id, daysHtml) =>
  doc(
    id,
    `<header><h1 id="p1" data-pid="1">${daysHtml} NOVEMBRE</h1>
<h2 id="p2" data-pid="2"><strong><a epub:type="noteref" href="#citation1">GEREMIA 49-50</a></strong></h2></header>
<div class="du-color--teal-700"><h2 class="du-color--teal-700" id="p4" data-pid="4"><strong>TESORI</strong></h2></div>
<div id="f1"><figure><img src="images/${id}_univ_cnt_1.jpg" alt="Una sorella studia la Bibbia." /></figure></div>
<p id="p7" data-pid="7">Geova condannò Babilonia (<a epub:type="noteref" href="#citation2">Ger 50:14,</a><a epub:type="noteref" href="#citation3"> 29</a>; <a href="${id}-extracted.xhtml#pcitation1"><em>it</em> “Presunzione” par. 10</a>)</p>
<div class="gen-field" id="p13" data-pid="13"><label for="tt20">La tua risposta</label><textarea id="tt20"></textarea></div>
<aside epub:type="footnote"><div epub:type="footnote" class="extScrpCite" id="citation1"><p><a href="#citationsource1">^ <strong>(Ger. 49:1-50:46)</strong></a> Contro gli ammoniti.</p></div></aside>
<aside epub:type="footnote"><div epub:type="footnote" class="extScrpCite" id="citation2"><p><a href="#citationsource2">^ <strong>(Ger. 50:14)</strong></a> Venite contro Babilonia.</p></div></aside>
<aside epub:type="footnote"><div epub:type="footnote" class="extScrpCite" id="citation3"><p><a href="#citationsource3">^ <strong>(Ger. 50:29, 30)</strong></a> Convocate.</p></div></aside>`
  );
const extractHtml = (id) =>
  doc(
    id,
    `<div class="groupExt"><div class="groupExtPubRef"><div class="extPubRef"><p><a href="${id}.xhtml#pcitationsource1">^ <span id="pcitation1"></span><strong>***it-2 “Presunzione” par. 10***</strong></a></p>
<p class="p11"><span class="parNum" data-pnum="10"></span><strong>Fine della presunzione.</strong> L’antica Babilonia &amp; altro.</p>
<div class="groupExt"><aside epub:type="footnote"><div epub:type="footnote" class="extScrpCite" id="citation15"><p>Nota da saltare</p></div></aside></div>
</div></div></div>`
  );
const files = {
  '202026401.xhtml': weekHtml('202026401', '2-8'),
  '202026401-extracted.xhtml': extractHtml('202026401'),
  '202026402.xhtml': weekHtml('202026402', '9-15'),
  '202026402-extracted.xhtml': extractHtml('202026402'),
  'toc.xhtml': doc('', '<p data-pid="1">Indice</p>'),
};

function makeFake(initialFiles) {
  const mem = Object.fromEntries(Object.entries(initialFiles).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    mem,
    answerFieldsPath: 'd/af.json',
    imageAltsPath: 'd/ia.json',
    meetingsPath: 'd/mt.json',
    readJson: async (p) => (p in mem ? JSON.parse(mem[p]) : null),
    app: { vault: { adapter: { exists: async (p) => p === 'd' || p in mem, mkdir: async () => {}, write: async (p, s) => (mem[p] = s) } } },
    bible: {
      ensureLoaded: async () => {},
      parseReference: (s) => {
        const m = /^Ger\. (\d+):(\d+)$/.exec(s);
        return m && { book: 24, chapter: +m[1], verse: +m[2] };
      },
    },
  };
}
const readMem = (pl, p) => JSON.parse(pl.mem[p]);

(async () => {
  // Without data: everything from the EPUB.
  let pl = makeFake({ 'd/af.json': { pubs: {}, docs: { 202026402: { 5: ['tt1'] } } }, 'd/ia.json': { alts: { '202026402_univ_cnt_1.jpg': 'già noto' }, altro: 1 } });
  await epubExtras(pl, { symbol: 'mwb', issue: '202611', files });
  const af = readMem(pl, 'd/af.json');
  assert.deepStrictEqual(af.docs['202026401'], { 13: ['tt20'] }, 'campi risposta: pid → [tt]');
  assert.deepStrictEqual(af.docs['202026402'], { 5: ['tt1'] }, 'campi già noti: non si toccano');
  assert.deepStrictEqual(af.pubs, {});
  const ia = readMem(pl, 'd/ia.json');
  assert.strictEqual(ia.alts['202026401_univ_cnt_1.jpg'], 'Una sorella studia la Bibbia.');
  assert.strictEqual(ia.alts['202026402_univ_cnt_1.jpg'], 'già noto', 'testi già noti: non si toccano');
  assert.strictEqual(ia.altro, 1, 'le altre chiavi restano');

  let mt = readMem(pl, 'd/mt.json');
  assert.strictEqual(mt.v, 3);
  assert.deepStrictEqual(mt.weeks, { '2026-11-02': '202026401', '2026-11-09': '202026402' });
  assert.strictEqual(mt.pubs['mwb|202611'].src, 'epub');
  const items = mt.docs['202026401'];
  assert.deepStrictEqual(items[0], { k: 'h1', x: ['2-8 NOVEMBRE'] });
  assert.deepStrictEqual(items[1], { k: 'h2', x: [['GEREMIA 49-50', '24049001', '24050046']] }, 'lettura: da capitolo a capitolo');
  assert.deepStrictEqual(items[2], { k: 'h2', s: 'teal', x: ['TESORI'] });
  assert.deepStrictEqual(items[3], { k: 'img', file: '202026401_univ_cnt_1.jpg', alt: 'Una sorella studia la Bibbia.', cap: '' }, 'immagine: nome del file');
  assert.deepStrictEqual(items[4].x, [
    'Geova condannò Babilonia (',
    ['Ger 50:14,', '24050014', '24050014'],
    [' 29', '24050029', '24050030'],
    '; ',
    { t: 'it “Presunzione” par. 10', ex: ['Fine della presunzione. L’antica Babilonia & altro.'] },
    ')',
  ]);
  assert.deepStrictEqual(items[5], { k: 'f', f: ['tt20'] });
  assert.strictEqual(items.length, 6, 'le note in calce non sono parti del programma');

  // Better source (numeric value or different src): only the missing weeks, pubs stays as it is.
  for (const better of [123, { t: 1, src: 'altro' }]) {
    pl = makeFake({ 'd/mt.json': { v: 3, pubs: { 'mwb|202611': better }, docs: { X: ['suo'] }, weeks: { '2026-11-02': 'X' } } });
    await epubExtras(pl, { symbol: 'mwb', issue: '202611', files });
    mt = readMem(pl, 'd/mt.json');
    assert.deepStrictEqual(mt.pubs['mwb|202611'], better);
    assert.strictEqual(mt.weeks['2026-11-02'], 'X', 'la settimana della fonte migliore resta');
    assert.deepStrictEqual(mt.docs.X, ['suo']);
    assert.strictEqual(mt.docs['202026401'], undefined);
    assert.strictEqual(mt.weeks['2026-11-09'], '202026402', 'la settimana che mancava viene dall’EPUB');
  }

  // Data already from the EPUB: a new import updates it, but does not touch others' weeks.
  pl = makeFake({ 'd/mt.json': { v: 3, pubs: { 'mwb|202611': { t: 1, src: 'epub' } }, docs: { 202026401: ['vecchio'], Y: ['suo'] }, weeks: { '2026-11-02': '202026401', '2026-11-09': 'Y' } } });
  await epubExtras(pl, { symbol: 'mwb', issue: '202611', files });
  mt = readMem(pl, 'd/mt.json');
  assert.strictEqual(mt.docs['202026401'].length, 6, 'i propri dati si aggiornano');
  assert.strictEqual(mt.weeks['2026-11-09'], 'Y');
  assert.ok(mt.pubs['mwb|202611'].t > 1);

  // Other publications: no program.
  pl = makeFake({});
  await epubExtras(pl, { symbol: 'w', issue: '202601', files });
  assert.strictEqual(pl.mem['d/mt.json'], undefined);
  assert.ok(pl.mem['d/af.json']);

  // Week dates in Italian and English (month before the day, also across the year).
  assert.strictEqual(weekStartFromLabel('3-9 NOVEMBRE', '202511'), '2025-11-03');
  assert.strictEqual(weekStartFromLabel('NOVEMBER 3-9', '202511'), '2025-11-03');
  assert.strictEqual(weekStartFromLabel('JANUARY 26–FEBRUARY 1', '202601'), '2026-01-26');
  assert.strictEqual(weekStartFromLabel('JANUARY 5-11', '202511'), '2026-01-05', 'gennaio nel numero di novembre: anno dopo');
  assert.strictEqual(weekStartFromLabel('March 30, 2026–April 5, 2026', '202601'), '2026-03-30');
  assert.strictEqual(weekStartFromLabel('Our Christian Life and Ministry—Meeting Workbook, November-December 2025', '202511'), null);

  // English workbook (like the site's EPUB, mwb_E_202511): program with the right weeks.
  const weekHtmlEn = (id, h1) =>
    doc(
      id,
      `<header><h1 class="du-fontSize--basePlus2" id="p1" data-pid="1"><span id="page2" class="pageNum" aria-hidden="true" data-no="2"></span>${h1}</h1></header>
<p id="p7" data-pid="7" class="p7">The Bible compares mankind to a volatile sea (<span id="citationsource1"></span><a epub:type="noteref" href="#citation1">Isa 17:12</a>)</p>
<div class="gen-field" id="p13" data-pid="13"><label for="tt20" class="dc-screenReaderText">Your answer</label><textarea id="tt20"></textarea></div>
<aside epub:type="footnote"><div epub:type="footnote" class="extScrpCite" id="citation1"><p class="extScrpCiteTxt"><a href="#citationsource1">^ <strong>(Isa. 17:12)</strong></a> Listen!</p></div></aside>`
    );
  pl = makeFake({});
  pl.bible.parseReference = (s) => {
    const m = /^Isa\. (\d+):(\d+)$/.exec(s);
    return m && { book: 23, chapter: +m[1], verse: +m[2] };
  };
  await epubExtras(pl, { symbol: 'mwb', issue: '202511', files: { '202025404.xhtml': weekHtmlEn('202025404', 'NOVEMBER 24–30'), '202025409.xhtml': weekHtmlEn('202025409', 'DECEMBER 29, 2025–JANUARY 4, 2026') } });
  mt = readMem(pl, 'd/mt.json');
  assert.deepStrictEqual(mt.weeks, { '2025-11-24': '202025404', '2025-12-29': '202025409' });
  assert.deepStrictEqual(mt.docs['202025404'][0], { k: 'h1', x: ['NOVEMBER 24–30'] });
  assert.deepStrictEqual(mt.docs['202025404'][1].x, ['The Bible compares mankind to a volatile sea (', ['Isa 17:12', '23017012', '23017012'], ')']);
  assert.deepStrictEqual(readMem(pl, 'd/af.json').docs['202025404'], { 13: ['tt20'] });
  console.log('OK epub-extra');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
