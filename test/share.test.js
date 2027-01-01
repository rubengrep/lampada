// Share, dictionary, pronunciation.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const x = loadPlugin(process.argv[2])._test;

(async () => {
  // QR: size grows with the text, finder patterns in the corners (decoding was checked with a camera decoder)
  const qr = x.qrMatrix('https://www.jw.org/finder?srcid=share');
  assert.strictEqual((qr.length - 17) % 4, 0);
  assert.ok([0, 6].every((i) => qr[i].slice(0, 7).every(Boolean)) && !qr[1][1] && qr[3][3]);
  assert.match(x.bibleUrl({ bibleLang: 'I' }, { book: 43, chapter: 3, verse: 16, to: 17 }), /wtlocale=I&.*bible=43003016-43003017/);
  assert.match(x.bibleUrl({ bibleLang: 'I' }, { book: 43, chapter: 3, verse: 16, to: 16 }), /bible=43003016&/);

  // Dictionary
  assert.strictEqual(x.meanings('== Italiano ==\n=== Sostantivo ===\npace f\n(politica) assenza di guerra\n=== Etimologia ===\ndal latino pax\n== Latino ==\naltro testo'), 'pace f\n(politica) assenza di guerra');
  assert.strictEqual(x.meanings('== Haus ==\nWorttrennung:\nHaus\nBedeutungen:\n[1] Gebäude\n[2] Familie'), '[1] Gebäude\n[2] Familie');

  // Pronunciation
  assert.deepStrictEqual(x.readingsOf('<ruby>神<rt>かみ</rt></ruby>は<ruby>天<rp>(</rp><rt>てん</rt><rp>)</rp></ruby>'), ['神', 'かみ', '天', 'てん']);
  assert.deepStrictEqual(x.placeReadings('神は天と地。神', ['神', 'かみ', '海', 'うみ', '天', 'てん', '神', 'かみ']), [[0, 1, 'かみ'], [2, 3, 'てん'], [6, 7, 'かみ']]);
  console.log('OK share');
})().catch((e) => (console.error(e), process.exit(1)));
