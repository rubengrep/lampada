// Bible reading programs: jw.org schedule, today's portion, passages typed by the user, merge between devices.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { ReadingPlans, freePlace, moveOn, setPlace, chapterUnits, endsOn, memorialCodes, mergePlans, parseGospelTables, parseOfficial, parseWhat, planToday, rtfText, withKeys } = loadPlugin(process.argv[2])._test;

// Schedule made up here (the real one is not in the repo): one line per book, with the odd lines of the real one.
const NAMES = 66;
const CH = [50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22];
const lines = ['My schedule', `Long instructions that mention the mark (x) ${'and go on '.repeat(10)}`, 'First part', 'Chapters'];
for (let b = 1; b <= NAMES; b++) {
  if (b === 6) lines.push('Second part');
  if (b === 31) (lines.push('Book A/Book B [whole books]'), b++); // Obadiah and Jonah
  else if (b === 63) (lines.push('2 and 3 Book/Book [whole books]'), (b = 65));
  else if (b === 19) lines.push('Songs', 'Psalms', '1 to 115', '116-119: 63', '119: 64-176', '120-150');
  else if (b === 46) lines.push('1 Book', '1-16'); // the number of the book is not a chapter
  else if (CH[b - 1] === 1) lines.push('Book 1');
  else lines.push(`${b === 2 ? '(x) ' : b === 41 ? '(y)' : ''}Book 1-${CH[b - 1]}`);
}
const off = parseOfficial(lines.join('\n'));
assert.ok(off, 'the whole Bible comes out');
assert.deepStrictEqual(off.sections, ['First part', 'Second part', 'Songs']);
assert.deepStrictEqual(off.units.filter((u) => u.m).map((u) => [u.m, u.refs[0].b]), [[1, 2], [2, 41]]);
assert.deepStrictEqual(off.units.filter((u) => u.refs[0].v).map((u) => u.refs[0]), [{ b: 19, c: 116, v: 1, e: 119, w: 63 }, { b: 19, c: 119, v: 64, e: 119, w: 176 }]);
assert.strictEqual(off.units.find((u) => u.refs[0].b === 63).refs.length, 3);
assert.strictEqual(parseOfficial(lines.slice(0, 20).join('\n')), null);

assert.strictEqual(rtfText(Buffer.from("{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}{\\*\\x no}Mos\\'e8\\par 1 \\u8211? 3\\par [x]\\~4}", 'latin1')), 'Mosè\n1 – 3\n[x]\u00a04');

// Passages typed by the user.
const BOOKS = { genesis: 1, psalms: 19, matthew: 40, john: 43, jude: 65 };
const parse = (q) => {
  const m = /^([a-z]+)\s*(\d+)?(?::(\d+)(?:-(\d+))?)?$/i.exec(q.trim());
  const book = m && BOOKS[m[1].toLowerCase()];
  if (!book) return null;
  const r = { book };
  if (m[2]) r.chapter = +m[2];
  if (m[3]) r.verse = +m[3];
  if (m[4]) r.verseEnd = +m[4];
  return r.chapter > CH[book - 1] && book !== 65 ? { book, invalid: true } : r;
};
const w = parseWhat('Genesis 1-3; Jude\nPsalms 1, 3-4; Matthew - John; John 13:1-17:26; John 3:16, 18', parse);
assert.deepStrictEqual(w.bad, []);
assert.deepStrictEqual(w.what, [{ b: 1, c: 1, e: 3 }, { b: 65, c: 1, e: 1 }, { b: 19, c: 1, e: 1 }, { b: 19, c: 3, e: 4 },
  { b: 40, c: 1, e: 28 }, { b: 41, c: 1, e: 16 }, { b: 42, c: 1, e: 24 }, { b: 43, c: 1, e: 21 },
  { b: 43, c: 13, v: 1, e: 17, w: 26 }, { b: 43, c: 3, v: 16, e: 3, w: 16 }, { b: 43, c: 3, v: 18, e: 3, w: 18 }]);
assert.deepStrictEqual(parseWhat('Genesis 40-60; Nonsense; Psalms 5-2', parse), { what: [], bad: ['Genesis 40-60', 'Nonsense', 'Psalms 5-2'] });

// Today's portion.
const units = withKeys(chapterUnits([{ b: 1, c: 1, e: 10 }, { b: 1, c: 1, e: 1 }]));
assert.strictEqual(new Set(units.map((u) => u.key)).size, 11);
const now = new Date(2026, 11, 30, 9); // Wednesday
const at = (d) => new Date(2026, 11, d, 8).getTime();
const today = (plan, extra) => planToday(plan, units, now, extra);
const chapters = (st) => st.today.map((u) => `${u.refs[0].c}${u.read ? '✓' : ''}`).join(' ');
assert.strictEqual(chapters(today({ per: 2 })), '1 2');
// Days skipped: no backlog. Read today: it stays, with its tick.
assert.strictEqual(chapters(today({ per: 2, done: { [units[0].key]: at(20), [units[1].key]: at(30) } })), '2✓ 3');
assert.strictEqual(chapters(today({ per: 1, done: { [units[0].key]: at(30) } })), '1✓');
assert.strictEqual(chapters(today({ per: 1, done: { [units[0].key]: at(30) } }, 1)), '1✓ 2');
// "Already read before" is not today's reading; a tick taken away is not read.
assert.strictEqual(chapters(today({ per: 1, done: { [units[0].key]: at(30) + 0.5, [units[1].key]: -at(30) } })), '2');
// By a date: 11 units in 3 days → 4; the ones read today count.
assert.strictEqual(today({ until: '2027-01-01' }).today.length, 4);
assert.strictEqual(chapters(today({ until: '2027-01-01', done: { [units[0].key]: at(30) } })), '1✓ 2 3 4');
assert.strictEqual(today({ until: '2027-01-01', days: [3] }).today.length, 11);
assert.strictEqual(today({ until: '2026-12-01', per: 1 }).late, true);
assert.strictEqual(today({ per: 1, days: [1] }).free, true);
assert.strictEqual(today({ per: 1, days: [1] }, 1).today.length, 1);
assert.strictEqual(today({ per: 1, done: Object.fromEntries(units.map((u) => [u.key, at(2)])) }).over, true);
assert.strictEqual(endsOn({ per: 5 }, 11, now), '2027-01-01');
assert.strictEqual(today({ per: 1, done: { [units[0].key]: at(30) } }).pending, 11);
assert.strictEqual(endsOn({ per: 1, days: [1] }, 2, now), '2027-01-11');
const dated = planToday({}, [{ key: 'a', date: '2026-12-30', refs: [] }, { key: 'b', date: '2027-01-02', refs: [] }], now);
assert.deepStrictEqual([dated.today.length, dated.next], [1, '2027-01-02']);

// Without a daily amount: only the place, also halfway through a chapter.
const what = [{ b: 1, c: 1, e: 3 }, { b: 43, c: 13, v: 1, e: 14, w: 10 }];
const fu = withKeys(chapterUnits(what));
const fp = { id: 'f', free: true, what, done: {} };
const place = () => { const x = freePlace(fp, fu); return x && `${x.b} ${x.c}:${x.v}`; };
assert.strictEqual(place(), '1 1:1');
assert.strictEqual(moveOn(fp, fu, 11, false, 100), true);
assert.strictEqual(place(), '1 1:11');
assert.strictEqual(moveOn(fp, fu, 5, false, 101), false, 'going back up does not lose the place');
moveOn(fp, fu, 0, true, 102);
assert.strictEqual(place(), '1 2:1');
assert.strictEqual(setPlace(fp, fu, { b: 43, c: 13, v: 20 }, true, 103), true);
assert.strictEqual(place(), '43 13:20');
moveOn(fp, fu, 0, true, 104);
assert.strictEqual(place(), '43 14:1', 'a passage of several chapters goes on inside it');
assert.strictEqual(setPlace(fp, fu, { b: 43, c: 14, v: 11 }), false, 'beyond the passage');
moveOn(fp, fu, 11, false, 105);
assert.strictEqual(place(), null, 'past the last verse of the passage: all read');
setPlace(fp, fu, { b: 1, c: 2, v: 4 }, false, 106);
assert.strictEqual(place(), '1 2:4', 'back by hand: what follows is to read again');
// The latest place wins, whichever device changed the program last.
assert.deepStrictEqual(mergePlans([{ plans: { f: { id: 'f', t: 9, at: { k: 'a', v: 2, t: 5 } } } }, { plans: { f: { id: 'f', t: 3, at: { k: 'a', v: 8, t: 7 } } } }]).plans.f, { id: 'f', t: 9, at: { k: 'a', v: 8, t: 7 }, done: {} });
// Following the reading: not when a verse further on is looked up, nor when chapters are leafed through.
const rp = new ReadingPlans({});
rp.saveSoon = () => {};
rp.data.plans.f = { id: 'f', free: true, what, done: {} };
const here = () => { const { at: x } = rp.free()[0]; return `${x.c}:${x.v}`; };
const ago = (x, secs) => ({ ...x, t: x.t - secs * 1000 });
rp.follow(ago(rp.open(1, 1, 16), 900), 20, false, 31);
assert.strictEqual(here(), '1:1', 'looked up');
rp.follow(rp.open(1, 1), 0, true, 31);
assert.strictEqual(here(), '1:1', 'leafed through');
rp.follow(ago(rp.open(1, 1), 60), 12, false, 31);
assert.strictEqual(here(), '1:12');
rp.follow(ago(rp.open(1, 1, 12), 2), 0, true, 31, true);
assert.strictEqual(here(), '2:1', 'resumed near the end, then the next chapter');
rp.follow(ago(rp.open(1, 3), 900), 0, true, 24);
assert.strictEqual(here(), '2:1', 'another chapter');

// Two devices: every tick stays, the latest wins; a deleted program does not come back.
const a = { plans: { x: { id: 'x', t: 5, per: 1, done: { k1: 10, k2: 10 } }, y: { id: 'y', t: 9, del: true, done: {} } } };
const b = { plans: { x: { id: 'x', t: 7, per: 3, done: { k2: -12, k3: 11 } }, y: { id: 'y', t: 3, done: { k: 1 } } } };
const m = mergePlans([a, b]);
assert.deepStrictEqual(m.plans.x, { id: 'x', t: 7, per: 3, done: { k1: 10, k2: -12, k3: 11 } });
assert.deepStrictEqual(m.plans.y, { id: 'y', t: 9, del: true, done: {} });
assert.deepStrictEqual(mergePlans([b, a]).plans, m.plans);

// Appendix A7: the date and the place may be shared by several rows; the last four columns are the Gospels.
const ev = parseGospelTables(['<table><tr><td rowspan="2">2 B.C.E.</td><td>Bethlehem</td><td>Event one</td><td><a>1:1-25</a></td><td>&#160;</td><td><a>2:1-7</a></td><td><a>1:14</a></td></tr>'
  + '<tr><td>Near</td><td>Event two</td><td> </td><td/><td> </td><td><a>18:2, 3, 7-9</a>; <a>20:26–21:25</a></td></tr></table>']);
assert.deepStrictEqual(ev, [
  { title: 'Event one', place: 'Bethlehem', refs: [{ b: 40, c: 1, v: 1, e: 1, w: 25 }, { b: 42, c: 2, v: 1, e: 2, w: 7 }, { b: 43, c: 1, v: 14, e: 1, w: 14 }] },
  { title: 'Event two', place: 'Near', refs: [{ b: 43, c: 18, v: 2, e: 18, w: 3 }, { b: 43, c: 18, v: 7, e: 18, w: 9 }, { b: 43, c: 20, v: 26, e: 21, w: 25 }] }]);

assert.deepStrictEqual(memorialCodes('**Memorial Bible reading: (Daytime events: Nisan 9)** [John 12:12-19](jwlibrary:///finder?bible=43012012-43012019) ^p9'), [['43012012', '43012019']]);
assert.strictEqual(memorialCodes(`On Nisan 14 ${'he spoke to them '.repeat(20)}[John 13:1](jwlibrary:///finder?bible=43013001) ^p9`), null);

console.log('✓ reading programs');
