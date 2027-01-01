// "Download all" of a year: one confirmation, a failed issue doesn't stop the others, what is already there is skipped.
const assert = require('assert');
const { downloadList } = require('./fake-obsidian').loadPlugin(process.argv[2])._test;
const list = ['202001', '202002', '202003', '202004'].map((issue) => ({ symbol: 'w', issue, title: issue }));
const plugin = (answer) => {
  const calls = [];
  return { calls, library: { ensureLoaded: async () => {}, pubs: [{ symbol: 'w', docs: [], issues: [{ key: '202001', docs: [{ id: 1 }] }, { key: '202002', docs: [{ id: 2, extract: true }] }] }] },
    downloadPub: async (s, issue, say, cat, auto) => (calls.push([issue, auto]), answer(issue)) };
};
(async () => {
  let p = plugin((i) => { if (i === '202003') throw new Error('no'); return {}; });
  const warn = console.warn;
  console.warn = () => {};
  let r = await downloadList(p, list);
  console.warn = warn;
  assert.deepStrictEqual(p.calls, [['202002', false], ['202003', true], ['202004', true]], 'only excerpts = to download; confirmation only for the first');
  assert.strictEqual(r.done, 2);
  assert.deepStrictEqual(r.failed.map((f) => f.title), ['202003']);
  p = plugin(() => { throw Object.assign(new Error('x'), { cancelled: true }); });
  r = await downloadList(p, list);
  assert.ok(r.cancelled && p.calls.length === 1 && !r.failed.length, 'cancelled: stops there');
  p = plugin(() => null);
  let n = 0;
  r = await downloadList(p, list, () => {}, () => n++ >= 2);
  assert.strictEqual(p.calls.length, 1, 'stopped');
  assert.strictEqual(r.failed.length, 1);
  console.log('✓ download-list');
})().catch((e) => (console.error(e), process.exit(1)));
