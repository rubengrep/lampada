// Bible reading programs: what there is to read (units), what is read today, the official schedule of jw.org, the file with
// the ticks. No interface here (reading-plans-view.js).
import { SyncedStore } from './synced-store.js';
import { isoDate } from './library-data.js';
import { parseCode } from './text.js';

// Chapters of each Bible book, Genesis … Revelation.
const CHAPTERS = [50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22];

/** Passage: { b, c, e } = book, first and last chapter; v and w = first and last verse, when it is not whole chapters. */
const refKey = (r) => `${r.b}.${r.c}${r.v ? `:${r.v}` : ''}-${r.e}${r.w ? `:${r.w}` : ''}`;
// First book of each part of the schedule (Job comes back under the title of Moses' writings).
const PARTS = [1, 6, 9, 15, 18, 19, 23, 40, 44, 45, 59];
const unitKey = (refs) => refs.map(refKey).join('+');

/**
 * The jw.org schedule ("sbr", text of the RTF) → { sections: [title], units: [{ s, m, refs }] }; m = 1 history of Israel (red),
 * 2 Christian congregation (blue). The books are in order, so only the numbers of each line are read: any language works.
 * null if the whole Bible does not come out.
 */
function parseOfficial(text) {
  const sections = [];
  const units = [];
  const marks = [];
  let b = 1;
  let c = 1;
  let v = 0;
  let s = -1;
  let run = []; // lines without numbers just before: title of the part, then maybe "Chapters" and the name of the book
  const next = () => {
    v = 0;
    if (++c > CHAPTERS[b - 1]) (b++, (c = 1));
  };
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    const mk = /^[[(]([^\])]+)[\])]\s*(.+)$/.exec(line);
    const body = mk ? mk[2] : line;
    // "1 Corintios" alone on its line is a title, not chapter 1.
    const nums = /^\d\s?\p{L}[^\d/]*$/u.test(body) ? [] : (body.match(/\d+/g) || []).map(Number);
    // "2 y 3 Juan/Judas" are three books.
    const whole = body.length < 80 && body.includes('/') ? (b === 63 ? 3 : body.split('/').length) : 1;
    const refs = [];
    if (b > 66) break;
    const max = CHAPTERS[b - 1];
    const part = c === 1 && PARTS.includes(b);
    if (whole > 1 && c === 1) {
      // "Obadiah/Jonah": whole books together
      for (let i = 0; i < whole && b <= 66; i++) {
        refs.push({ b, c: 1, e: CHAPTERS[b - 1] });
        b++;
      }
    } else if (b === 19 && c === 116 && nums.includes(119)) {
      const w = nums[nums.length - 1];
      refs.push({ b, c: 116, v: 1, e: 119, w });
      c = 119;
      v = w + 1;
    } else if (v && nums.length >= 2 && nums[nums.length - 2] === v) {
      refs.push({ b, c, v, e: c, w: nums[nums.length - 1] });
      next();
    } else {
      const [x, y] = nums.slice(-2);
      const last = nums[nums.length - 1];
      const e = nums.length > 1 && x === c && y > c && y <= max ? y : last === c && body.length < 60 ? c : 0;
      if (e) {
        refs.push({ b, c, e });
        c = e;
        next();
      }
    }
    if (!refs.length) {
      run = nums.length || mk || line.length >= 80 ? [] : [...run, line];
      continue;
    }
    if (part && run.length) {
      s = sections.indexOf(run[0]);
      if (s < 0) s = sections.push(run[0]) - 1;
    }
    run = [];
    if (mk && !marks.includes(mk[1])) marks.push(mk[1]);
    units.push({ s, m: mk ? marks.indexOf(mk[1]) + 1 : 0, refs });
  }
  return b === 67 ? { sections, units } : null;
}

/** One unit per chapter of the passages; a passage with verses stays whole. */
const chapterUnits = (what) => what.flatMap((r) => (r.v ? [{ refs: [r] }] : Array.from({ length: r.e - r.c + 1 }, (_, i) => ({ refs: [{ b: r.b, c: r.c + i, e: r.c + i }] }))));

/**
 * Events of Jesus' life from the A7 pages of the Bible's EPUB: [{ title, place, refs: [passage] }]. The last four columns are
 * Matthew, Mark, Luke and John ("1:5-25"); the place may be shared by several rows.
 */
function parseGospelTables(pages) {
  const out = [];
  let place = '';
  const text = (h) => h.replace(/<[^>]*>/g, '').replace(/&#160;|&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  for (const html of pages) {
    for (const [, tr] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...tr.matchAll(/<td\b[^>]*?(?:\/>|>([\s\S]*?)<\/td>)/g)].map((m) => text(m[1] || ''));
      if (cells.length < 5) continue;
      const refs = cells.slice(-4).flatMap((x, i) => {
        const list = [];
        let c = 0;
        // "2:39, 40", "8:18, 23-27": after a comma the chapter is the one before.
        for (const m of x.matchAll(/(?:(\d+)\s*:\s*)?(\d+)(?:\s*[-–—]\s*(?:(\d+)\s*:\s*)?(\d+))?/g)) {
          c = +(m[1] || c);
          const last = list[list.length - 1];
          const r = { b: 40 + i, c, v: +m[2], e: +(m[3] || c), w: +(m[4] || m[2]) };
          if (last && last.e === r.c && last.w + 1 === r.v) Object.assign(last, { e: r.e, w: r.w });
          else if (c) list.push(r);
          c = r.e;
        }
        return list;
      });
      if (cells.length > 5) place = cells[cells.length - 6];
      if (refs.length) out.push({ title: cells[cells.length - 5], place, refs });
    }
  }
  return out;
}

/** "01003015", "01003019" → passage. */
function refOfCodes(a, z) {
  const x = parseCode(a);
  const y = parseCode(z || a);
  return { b: x.book, c: x.chapter, v: x.verse, e: y.chapter, w: y.verse };
}

/**
 * Text written by the user → { what: [passage], bad: [pieces not understood] }: "Genesis 1-11; Mark; Psalms 1, 3; Matthew - John;
 * John 13:1-17:26". `parse` = bible.parseReference.
 */
function parseWhat(text, parse) {
  const what = [];
  const bad = [];
  let last = null; // passage before, for "Psalms 1, 3" and "John 3:16, 18"
  const whole = (b) => ({ b, c: 1, e: CHAPTERS[b - 1] });
  const pieces = String(text).split(/[;\n]+/).flatMap((g) => g.split(',').map((x, i) => [x.trim(), i > 0])).filter(([x]) => x);
  for (const [piece, comma] of pieces) {
    const only = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(piece);
    const verses = /^(.*\S)\s+(\d+)\s*:\s*(\d+)\s*[-–—]\s*(?:(\d+)\s*:\s*)?(\d+)$/.exec(piece);
    const chapters = /^(.*\D)\s*(\d+)\s*[-–—]\s*(\d+)$/.exec(piece);
    const books = /^(.*\D)\s*[-–—]\s*(\d?\s*\D.*)$/.exec(piece);
    let r = null;
    let refs = null;
    if (only && last) refs = [comma && last.v ? { b: last.b, c: last.e, v: +only[1], e: last.e, w: +(only[2] || only[1]) } : { b: last.b, c: +only[1], e: +(only[2] || only[1]) }];
    else if (verses && (r = parse(`${verses[1]} ${verses[2]}`)) && !r.invalid) refs = [{ b: r.book, c: +verses[2], v: +verses[3], e: +(verses[4] || verses[2]), w: +verses[5] }];
    else if (!verses && chapters && (r = parse(`${chapters[1]} ${chapters[2]}`)) && !r.invalid) refs = [CHAPTERS[r.book - 1] === 1 ? { b: r.book, c: 1, v: +chapters[2], e: 1, w: +chapters[3] } : { b: r.book, c: +chapters[2], e: +chapters[3] }];
    else if ((r = parse(piece)) && !r.invalid) refs = [!r.chapter && !r.verse ? whole(r.book) : r.verse ? { b: r.book, c: r.chapter, v: r.verse, e: r.chapter, w: r.verseEnd || r.verse } : { b: r.book, c: r.chapter, e: r.chapter }];
    else if (books) {
      const [x, y] = [parse(books[1].trim()), parse(books[2].trim())];
      if (x && y && !x.chapter && !y.chapter && y.book >= x.book) refs = Array.from({ length: y.book - x.book + 1 }, (_, i) => whole(x.book + i));
    }
    if (refs && refs.every((x) => x.c >= 1 && x.e <= CHAPTERS[x.b - 1] && (x.e > x.c || (x.e === x.c && (!x.v || x.w >= x.v))))) {
      what.push(...refs);
      last = refs[refs.length - 1];
    } else bad.push(piece);
  }
  return { what, bad };
}

/* ---------------- what to read today ---------------- */

const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const readsOn = (plan, d) => !(plan.days && plan.days.length) || plan.days.includes(d.getDay());

/** Reading days from today (included) to a date (included). */
function daysTo(plan, now, until) {
  let n = 0;
  for (let d = dayStart(now); isoDate(d) <= until && n < 5000; d = addDays(d, 1)) if (readsOn(plan, d)) n++;
  return n;
}

/**
 * State of a program today: { today: [unit + read], more, done, total, free, late, over }. Nothing falls behind: a day that was
 * skipped only moves the rest forward, or (with a date to finish by) spreads it over the days left.
 * extra = readings asked for beyond those of the day. free = today is not a reading day; over = everything is read.
 */
function planToday(plan, units, now = new Date(), extra = 0) {
  const read = (u) => (plan.done?.[u.key] || 0) > 0;
  const from = dayStart(now).getTime();
  // Whole number = read then; with a fraction = "I had already read this": it does not count as today's reading.
  const doneToday = units.filter((u) => read(u) && plan.done[u.key] >= from && Number.isInteger(plan.done[u.key]));
  const left = units.filter((u) => !read(u));
  const base = { done: units.length - left.length, total: units.length, over: units.length > 0 && !left.length };
  if (units.some((u) => u.date)) {
    const iso = isoDate(now);
    const next = units.find((u) => u.date > iso);
    return { ...base, over: false, today: units.filter((u) => u.date === iso).map((u) => ({ ...u, read: read(u) })), more: false, next: next ? next.date : null };
  }
  const late = !!plan.until && plan.until < isoDate(now);
  const days = plan.until && !late ? daysTo(plan, now, plan.until) : 0;
  const quota = days ? Math.ceil((left.length + doneToday.length) / days) : plan.per || 1;
  const off = !readsOn(plan, now);
  const free = off && !doneToday.length && !extra;
  const due = off ? 0 : quota;
  const n = Math.max(0, due + extra - doneToday.length);
  // pending = to read from today on, today's portion included even if already read (for the end date)
  return { ...base, late, free, pending: left.length + Math.min(due, doneToday.length), today: [...doneToday.map((u) => ({ ...u, read: true })), ...left.slice(0, n).map((u) => ({ ...u, read: false }))], more: !free && left.length > n };
}

/** Day a program ends at this pace, "2027-12-28" (null: nothing to read). */
function endsOn(plan, left, now = new Date()) {
  if (plan.until) return plan.until;
  let n = Math.ceil(left / (plan.per || 1));
  if (!n) return null;
  let d = dayStart(now);
  for (let i = 0; i < 40000; i++, d = addDays(d, 1)) if (readsOn(plan, d) && --n === 0) return isoDate(d);
  return null;
}

/* ---------------- programs without a daily amount: only the place ---------------- */

/** Where the reading has got to: { i (unit), b, c, v (first verse to read) }; null = everything is read. plan.at = { k (unit), c, v, t }. */
function freePlace(plan, units) {
  const i = units.findIndex((u) => !((plan.done?.[u.key] || 0) > 0));
  if (i < 0) return null;
  const r = units[i].refs[0];
  return plan.at?.k === units[i].key ? { i, b: r.b, c: plan.at.c, v: plan.at.v } : { i, b: r.b, c: r.c, v: r.v || 1 };
}

/** The chapter of the place was read up to verse v (still to read), or to its end. Changes the plan; true = the place moved. */
function moveOn(plan, units, v, end, now = Date.now()) {
  const at = freePlace(plan, units);
  if (!at) return false;
  const u = units[at.i];
  const r = u.refs[0];
  if (!end && !(r.w && at.c === r.e && v > r.w)) {
    if (v <= at.v) return false;
    plan.at = { k: u.key, c: at.c, v, t: now };
  } else if (at.c < r.e) plan.at = { k: u.key, c: at.c + 1, v: 1, t: now };
  else {
    plan.done = { ...plan.done, [u.key]: now };
    plan.at = { k: '', t: now };
  }
  return true;
}

/** The unit with this verse: its index, -1 = not in the program. */
const unitAt = (units, { b, c, v = 1 }) =>
  units.findIndex(({ refs: [r] }) => r.b === b && c >= r.c && c <= r.e && !(r.v && c === r.c && v < r.v) && !(r.w && c === r.e && v > r.w));

/** Place chosen by hand: what comes before is read (before = long ago, not today), what follows is not. false = not in the program. */
function setPlace(plan, units, { b, c, v = 1 }, before, now = Date.now()) {
  const i = unitAt(units, { b, c, v });
  if (i < 0) return false;
  plan.done = { ...plan.done };
  units.forEach((u, n) => {
    const read = (plan.done[u.key] || 0) > 0;
    if (n < i && !read) plan.done[u.key] = now + (before ? 0.5 : 0);
    if (n >= i && read) plan.done[u.key] = -now;
  });
  plan.at = { k: units[i].key, c, v, t: now };
  return true;
}

/* ---------------- file with the programs and the ticks ---------------- */

/**
 * Merges copies of the file { version, plans: { id: { id, t, …, done: { key: time } } } }: of each program the latest change
 * (also when deleted: `del`), of each tick the latest one (negative time = tick taken away then), and the latest place (`at`).
 */
function mergePlans(parts) {
  const plans = {};
  for (const p of parts) {
    for (const [id, x] of Object.entries(p?.plans || {})) {
      const cur = plans[id];
      const done = { ...(cur?.done || {}) };
      for (const [k, at] of Object.entries(x.done || {})) if (Math.abs(at) > Math.abs(done[k] || 0)) done[k] = at;
      const won = !cur || (x.t || 0) > (cur.t || 0) ? x : cur;
      plans[id] = { ...won, done: won.del ? {} : done };
      const at = (cur?.at?.t || 0) > (x.at?.t || 0) ? cur.at : x.at || cur?.at;
      if (at && !won.del) plans[id].at = at;
    }
  }
  return { version: 1, plans };
}

/** Programs of the user, in `reading.json` next to the highlights: small, read again every time it is shown or changed. */
class ReadingPlans extends SyncedStore {
  constructor(plugin) {
    super(plugin, 'reading.json', 'plans', mergePlans);
  }

  put(plan) {
    const old = this.data.plans[plan.id];
    this.data.plans[plan.id] = { done: {}, created: Date.now(), ...old, ...plan, t: Date.now() };
    return this.load();
  }

  /** Programs without a daily amount: { plan, units, at }. */
  free() {
    return this.list().filter((p) => p.free).map((plan) => {
      const units = withKeys(chapterUnits(plan.what || []));
      return { plan, units, at: freePlace(plan, units) };
    });
  }

  /**
   * A chapter opened at verse v: the programs that are there, at v or further on, follow the reading from here on. Opening a
   * verse beyond the place is looking something up, not reading.
   */
  open(b, c, v = 1) {
    return { b, c, t: Date.now(), from: this.free().filter(({ at }) => at && at.b === b && at.c === c && v <= at.v).map(({ plan, at }) => [plan.id, at.v]) };
  }

  /**
   * Reading goes on in the chapter of `open`: v = verse now at the top, end = the chapter (of `count` verses) is finished.
   * ponytail: less than a second a verse is leafing through, not reading; seen = resumed near the end, which was in view.
   */
  follow(s, v, end, count, seen) {
    const secs = (Date.now() - s.t) / 1000;
    let moved = false;
    for (const { plan, units, at } of this.free()) {
      const from = s.from.find(([id]) => id === plan.id)?.[1];
      if (!from || !at || at.b !== s.b || at.c !== s.c) continue;
      if (secs < (end ? count + 1 : v) - from && !(seen && from > 1)) continue;
      moved = moveOn(plan, units, v, end) || moved;
    }
    if (moved) this.saveSoon();
  }

  /** "I've read up to here": verse v included; last = it is the last of the chapter. → the programs moved, with the new place. */
  readTo(ref, last) {
    const out = this.free().filter(({ plan, units }) => setPlace(plan, units, ref) && moveOn(plan, units, ref.v + 1, last));
    if (out.length) this.load();
    return out.map(({ plan, units }) => ({ plan, at: freePlace(plan, units) }));
  }

  /** Place written in the window of the program. */
  startFrom(id, ref) {
    const x = this.free().find(({ plan }) => plan.id === id);
    if (x) setPlace(x.plan, x.units, ref, true);
    return this.load();
  }

  saveSoon() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.load(), 2000);
  }

  remove(id) {
    this.data.plans[id] = { id, del: true, t: Date.now(), done: {} };
    return this.load();
  }

  /** before = already read in the past (see planToday). */
  tick(id, keys, on, before) {
    const p = this.data.plans[id];
    if (!p) return Promise.resolve();
    p.done = p.done || {};
    for (const k of keys) p.done[k] = on ? Date.now() + (before ? 0.5 : 0) : -Date.now();
    return this.load();
  }
}

const withKeys = (units) => {
  const seen = new Map();
  return units.map((u) => {
    // The same passage twice in a program: two different ticks.
    const k = u.key || unitKey(u.refs);
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return { ...u, key: n > 1 ? `${k}#${n}` : k };
  });
};

export { CHAPTERS, ReadingPlans, chapterUnits, daysTo, endsOn, freePlace, mergePlans, moveOn, parseGospelTables, parseOfficial, parseWhat, planToday, refOfCodes, setPlace, unitAt, unitKey, withKeys };
