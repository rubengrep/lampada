// Periodicals by year: downloaded and catalogue issues in a single list (issueYears, mergeIssues), jw.org links.
const assert = require('assert');
const { issueYears, mergeIssues, jwPubUrl } = require('./fake-obsidian').loadPlugin(process.argv[2])._test;
const w = { symbol: 'w', issues: [{ key: '202611', docs: [{}] }, { key: '202610', docs: [{ extract: true }] }, { key: '20250115', docs: [{}] }, { key: 'altro', docs: [{}] }] };
const wp = { symbol: 'wp', issues: [{ key: '202609', docs: [{}] }] };
const g26 = { title: 'La Torre di Guardia 2026' };
const y = issueYears([w, wp], [{ title: 'La Torre di Guardia 2027' }, g26]);
assert.deepStrictEqual(y.map((x) => [x.year, x.have.length, x.groups.length]), [['2027', 0, 1], ['2026', 3, 1], ['2025', 1, 0], ['', 1, 0]]);
const show = (l) => l.map((o) => (o.x ? `↓${o.x.symbol}${o.x.issue}` : o.p.symbol + o.iss.key));
const cat = [{ symbol: 'w', issue: '202612' }, { symbol: 'w', issue: '202611' }, { symbol: 'w', issue: '202610' }, { symbol: 'wp', issue: '202609' }];
assert.deepStrictEqual(show(mergeIssues(y[1].have, cat)), ['↓w202612', 'w202611', '↓w202610', 'wp202609'], 'solo estratti = da scaricare, nessun doppione');
assert.deepStrictEqual(show(mergeIssues(y[1].have, [])), ['w202611', 'w202610', 'wp202609'], 'senza catalogo: quelli del vault');
assert.strictEqual(jwPubUrl({}, 'w', '202609'), 'https://www.jw.org/finder?wtlocale=I&pub=w26&issue=2026-09&srcid=share');
assert.strictEqual(jwPubUrl({ bibleLang: 'E' }, 'g', '19700108'), 'https://www.jw.org/finder?wtlocale=E&pub=g70&issue=1970-01-08&srcid=share');
assert.strictEqual(jwPubUrl({}, 'lff'), 'https://www.jw.org/finder?wtlocale=I&pub=lff&srcid=share');
console.log('OK numeri');
