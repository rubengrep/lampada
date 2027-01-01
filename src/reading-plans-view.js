// "Bible reading" card in Today: programs, today's portion, windows to choose, edit and see a whole program.
import { Menu, Modal, normalizePath, Notice, requestUrl, setIcon, Setting } from 'obsidian';
import { epubInfo } from './bible-epub.js';
import { dataDir, pubLang } from './constants.js';
import { formatDate, t } from './i18n.js';
import { jwDownload, rangeSource } from './jw-download.js';
import { unzipEntries } from './jwl-formats.js';
import { isoDate, mondayOf } from './library-data.js';
import { CHAPTERS, chapterUnits, daysTo, endsOn, freePlace, parseGospelTables, parseOfficial, parseWhat, planToday, refOfCodes, unitAt, unitKey, withKeys } from './reading-plans.js';
import { rtfText } from './rtf.js';
import { parallelEvents } from './study.js';

const SCHEDULE = 'reading-schedule.json';
const EVENTS = 'gospel-events.json';
const A7 = /(?:^|\/)10010612(?:0[7-9]|1[0-4])\.xhtml$/;

/** Kinds of program. official = the reading schedules and suggestions of the organization. */
const kinds = () => ({
  bible: { icon: 'book-open', official: true, name: t('The whole Bible in a year'), desc: t('The jw.org schedule: 364 readings, one a day') },
  israel: { icon: 'landmark', official: true, name: t('God’s dealings with Israel'), desc: t('The readings marked in red in the schedule: a historical overview') },
  christian: { icon: 'users', official: true, name: t('The Christian congregation'), desc: t('The readings marked in blue in the schedule: how it developed') },
  part: { icon: 'library', official: true, name: t('One part of the Bible'), desc: t('One of the parts of the schedule: the prophets, Paul’s letters…') },
  week: { icon: 'calendar-days', official: true, name: t('The reading for the meeting'), desc: t('This week’s chapters, spread over the days up to Sunday') },
  memorial: { icon: 'moon', official: true, name: t('Memorial Bible reading'), desc: t('The passages of the days before the Memorial, on their dates') },
  jesus: { icon: 'footprints', name: t('Jesus’ life in order'), desc: t('The events of the four Gospels in the order they happened (Appendix A7)') },
  free: { icon: 'bookmark', name: t('As much as I like'), desc: t('No daily amount: read a few verses or several chapters, Lampada keeps your place') },
  date: { icon: 'calendar-check', name: t('Finish by a date'), desc: t('Choose what to read and by when: Lampada divides it over the days') },
  own: { icon: 'pencil-line', name: t('A program of your own'), desc: t('The books and chapters you want, in your order, at your pace') },
});

const planName = (plan) => plan.name || kinds()[plan.free ? 'free' : plan.kind]?.name || '';
const showDate = (iso) => formatDate(new Date(`${iso}T12:00:00`), { day: 'numeric', month: 'long', year: 'numeric' });
const dataPath = (p, file) => normalizePath(`${dataDir(p.settings)}/${file}`);

/** "Genesis 1-3", "Psalm 116:1–119:63", "Jude". */
function refText(p, r) {
  const at = (x) => p.bible.refLabel({ book: r.b, ...x });
  if (r.v) return r.e > r.c ? `${at({ chapter: r.c, verse: r.v })}–${r.e}:${r.w}` : at({ chapter: r.c, verse: r.v, verseEnd: r.w });
  if (CHAPTERS[r.b - 1] === 1) return at({});
  return r.e > r.c ? `${at({ chapter: r.c })}-${r.e}` : at({ chapter: r.c });
}
const unitText = (p, u) => u.refs.map((r) => refText(p, r)).join(' · ');
const openRef = (p, r) => p.openReader({ book: r.b, chapter: r.c, ...(r.v ? { verse: r.v, verseEnd: r.e === r.c ? r.w : undefined } : {}) });

/* ---------------- what each program reads ---------------- */

/** The schedule from jw.org in the language of the publications, or in English where there is no text file (the readings are the same). */
async function downloadSchedule(p) {
  const find = async (lang) => {
    const r = await requestUrl({ url: `https://b.jw-cdn.org/apis/pub-media/GETPUBMEDIALINKS?output=json&pub=sbr&fileformat=RTF&alllangs=0&langwritten=${encodeURIComponent(lang)}`, throw: false });
    if (r.status === 404) return null;
    if (r.status >= 400) throw new Error(t('the site replied with error {code}.', { code: r.status }));
    const f = (r.json?.files?.[lang]?.RTF || []).find((x) => /\.rtf$/i.test(x.file?.url || ''));
    return f && { url: f.file.url, size: f.filesize || 0, title: r.json.pubName || f.title, lang };
  };
  const own = pubLang(p.settings);
  const save = async (info) => {
    let ok = false;
    await jwDownload(p.app, [info], async (i, buf) => {
      const data = parseOfficial(rtfText(buf));
      if (!data) return;
      await p.ensureDataDir();
      // In English only as a reserve: the titles of the parts are left out, the names of the books are shown instead.
      await p.app.vault.adapter.write(dataPath(p, SCHEDULE), JSON.stringify(i.lang === own ? data : { ...data, sections: [] }));
      ok = true;
    });
    return ok;
  };
  const mine = await find(own);
  if (mine && (await save(mine))) return;
  const en = own !== 'E' && (await find('E'));
  if (!en || !(await save(en))) throw new Error(t('The schedule on jw.org can’t be read.'));
}

/** Appendix A7 from the Bible's EPUB: only its eight pages are read. */
async function downloadEvents(p) {
  const info = await epubInfo(pubLang(p.settings), 'nwt');
  if (!info) throw new Error(t('There’s no Bible to download in this language.'));
  await jwDownload(p.app, [{ url: info.url, title: `${info.title} · A7`, parts: true }], async () => {
    const pages = await unzipEntries(rangeSource(info.url, info.size), (n) => A7.test(n));
    const td = new TextDecoder();
    const events = parseGospelTables(Object.keys(pages).sort().map((n) => td.decode(pages[n])));
    if (!events.length) throw new Error(t('Appendix A7 isn’t in the Bible of this language.'));
    await p.ensureDataDir();
    await p.app.vault.adapter.write(dataPath(p, EVENTS), JSON.stringify(events));
  });
}

const schedule = (p) => p.readJson(dataPath(p, SCHEDULE));

/** Name of a part of the schedule, with its books: "The Prophets · Isaiah – Malachi". */
function parts(p, data) {
  const out = new Map();
  for (const u of data.units) {
    const x = out.get(u.s) || out.set(u.s, { id: u.s, n: 0, books: [] }).get(u.s);
    x.n++;
    for (const r of u.refs) if (!x.books.includes(r.b)) x.books.push(r.b);
  }
  const book = (b) => p.bible.refLabel({ book: b });
  return [...out.values()].map((x) => {
    // Job is far from the other writings of Moses: runs of consecutive books.
    const runs = [];
    for (const b of x.books) (runs.length && runs[runs.length - 1][1] === b - 1 ? (runs[runs.length - 1][1] = b) : runs.push([b, b]));
    const books = runs.map(([a, z]) => (a === z ? book(a) : `${book(a)} – ${book(z)}`)).join(', ');
    return { ...x, title: data.sections[x.id] || books, books };
  });
}

/** Units of a program: { units, until? } or { need: { text, button, run } } when something is missing. */
async function unitsOf(p, plan) {
  if (['bible', 'israel', 'christian', 'part'].includes(plan.kind)) {
    const data = await schedule(p);
    if (!data) return { need: { text: t('The schedule comes from jw.org (less than 1 MB).'), button: t('Download'), run: () => downloadSchedule(p) } };
    const keep = { bible: () => true, israel: (u) => u.m === 1, christian: (u) => u.m === 2, part: (u) => u.s === plan.part }[plan.kind];
    return { units: withKeys(data.units.filter(keep)), sections: parts(p, data) };
  }
  if (plan.kind === 'jesus') {
    const saved = await p.readJson(dataPath(p, EVENTS));
    const events = saved || (await parallelEvents(p)).map((e) => ({ title: e.title, place: e.place, refs: e.refs.flat().map((r) => ({ b: r.book, c: r.chapter, v: r.verse, e: r.endChapter || r.chapter, w: r.last })) }));
    if (!events.length) return { need: { text: t('The order of the events is in Appendix A7 of the Bible, on jw.org.'), button: t('Download'), run: () => downloadEvents(p) } };
    const clean = (s) => s.replace(/\s*\(?\[[^\]]*\]\([^)]*\)\)?/g, '').replace(/\*/g, '').trim();
    return { units: withKeys(events.map((e) => ({ title: clean(e.title), place: clean(e.place), refs: e.refs }))) };
  }
  if (plan.kind === 'week') {
    const k = mondayOf(new Date());
    const mw = await p.meetingWeek(k, true).catch(() => null);
    const h = mw && mw.items.find((x) => x.k === 'h2' && !x.s && x.x.some((s) => Array.isArray(s)));
    if (!h) return { need: { text: t('This week’s schedule isn’t here yet.'), button: t('Open the week'), run: () => p.openLibraryAt({ mode: 'week' }), leaves: true } };
    const units = h.x.filter((s) => Array.isArray(s)).flatMap((l) => {
      const r = refOfCodes(l[1], l[2]);
      return chapterUnits([{ b: r.b, c: r.c, e: r.e }]);
    });
    const sunday = new Date(`${k}T12:00:00`);
    sunday.setDate(sunday.getDate() + 6);
    return { units: withKeys(units.map((u) => ({ ...u, key: `${k}|${unitKey(u.refs)}` }))), until: isoDate(sunday) };
  }
  if (plan.kind === 'memorial') {
    const now = new Date();
    const y = now.getFullYear();
    let year = now.getMonth() > 3 ? y + 1 : y;
    let days = await p.library.memorialReading(year);
    // April, already past: the next one.
    if (year === y && days && days.length && days[days.length - 1].date < isoDate(now)) days = await p.library.memorialReading((year = y + 1));
    if (!days) {
      return { need: { text: t('The dates are in the {year} daily text booklet.', { year }), button: t('Download'), run: async () => {
        if (!(await p.downloadPub(`es${String(year).slice(2)}`))) new Notice(t('The {year} booklet isn’t on jw.org yet.', { year }));
      } } };
    }
    return { units: withKeys(days.map((d) => ({ date: d.date, title: showDate(d.date), refs: d.codes.map(([a, z]) => refOfCodes(a, z)), key: d.date }))) };
  }
  return { units: withKeys(chapterUnits(plan.what || [])) };
}

/* ---------------- card ---------------- */

/** el: container redrawn on its own at every change. */
async function renderReadingPlans(p, el) {
  const plans = p.readingPlans;
  await Promise.all([plans.load(), p.bible.ensureLoaded().catch(() => null), p.library.ensureLoaded().catch(() => null)]);
  if (!p.bible.byNum || !p.bible.byNum.size) return el.empty(); // no Bible yet: Today shows the button to download it
  const list = plans.list();
  const got = await Promise.all(list.map((x) => unitsOf(p, x).catch((e) => (console.error('[lampada] reading program', x.kind, e), { error: e }))));
  if (!el.isConnected) return;
  const redraw = () => renderReadingPlans(p, el);
  el.empty();
  const card = el.createDiv('lmp-week-card lmp-plans');
  const head = card.createDiv('lmp-daytext-head');
  head.createEl('h3', { text: t('Bible reading') });
  const choose = () => new ChoosePlanModal(p, redraw).open();
  if (!list.length) {
    card.createDiv({ cls: 'lmp-daytext-text', text: t('Read a little of the Bible every day: choose a program, or make your own.') });
    card.createEl('button', { cls: 'mod-cta lmp-daytext-dl', text: t('Choose a program') }).addEventListener('click', choose);
    return;
  }
  const add = head.createEl('button', { cls: 'clickable-icon lmp-daytext-nav', attr: { 'aria-label': t('Add a reading program') } });
  setIcon(add, 'plus');
  add.addEventListener('click', choose);
  list.forEach((plan, i) => renderPlan(p, card.createDiv('lmp-plan'), plan, got[i], redraw));
}

function renderPlan(p, el, plan, got, redraw, extra = 0) {
  const { units, need, error } = got;
  el.empty();
  const head = el.createDiv('lmp-plan-head');
  const tx = head.createDiv('lmp-plan-title');
  tx.createDiv({ cls: 'lmp-plan-name', text: planName(plan) });
  if (plan.free) plan = p.readingPlans.data.plans[plan.id] || plan; // the place moves while reading
  const pace = got.until ? { ...plan, until: got.until } : plan;
  const st = units && planToday(pace, units, new Date(), extra);
  const more = head.createEl('button', { cls: 'clickable-icon lmp-daytext-nav', attr: { 'aria-label': t('More options') } });
  setIcon(more, 'more-horizontal');
  more.addEventListener('click', (e) => {
    const m = new Menu();
    if (units && units.length) m.addItem((i) => i.setTitle(t('See the whole program')).setIcon('list-checks').onClick(() => new WholePlanModal(p, plan, got, redraw).open()));
    if (!['week', 'memorial'].includes(plan.kind)) m.addItem((i) => i.setTitle(t('Edit…')).setIcon('pencil').onClick(() => new EditPlanModal(p, plan, redraw).open()));
    m.addItem((i) => i.setTitle(t('Remove')).setIcon('trash-2').onClick(() => new RemovePlanModal(p, plan, redraw).open()));
    m.showAtMouseEvent(e);
  });
  if (error || need) {
    el.createDiv({ cls: 'lmp-plan-note', text: error ? t('Failed: {why}', { why: error.message || error }) : need.text });
    const b = el.createEl('button', { cls: 'mod-cta', text: error ? t('Try again') : need.button });
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        if (need) await need.run();
      } catch (e) {
        if (!e.cancelled) new Notice(t('Failed: {why}', { why: e.message || e }));
      }
      if (need && need.leaves) b.disabled = false;
      else if (el.isConnected) redraw();
    });
    return;
  }
  const end = !plan.free && !st.over && plan.kind !== 'week' && plan.kind !== 'memorial' && !st.late && endsOn(pace, st.pending);
  const fresh = plan.free && st.today.filter((u) => u.read).length;
  tx.createDiv({ cls: 'lmp-plan-sub', text: [t('{done} of {total}', { done: st.done, total: st.total }), fresh && t('Chapters finished today: {n}', { n: fresh }), end && t('ends on {date}', { date: showDate(end) })].filter(Boolean).join(' · ') });
  el.createEl('progress', { cls: 'lmp-plan-bar', attr: { max: String(st.total || 1), value: String(st.done), 'aria-label': t('{done} of {total}', { done: st.done, total: st.total }) } });
  const note = (text) => el.createDiv({ cls: 'lmp-plan-note', text });
  if (st.over) {
    note(t('You’ve read it all.'));
    if (plan.kind !== 'week') el.createEl('button', { cls: 'lmp-week-chip', text: t('Start again') }).addEventListener('click', () => p.readingPlans.tick(plan.id, units.map((u) => u.key), false).then(redraw));
    return;
  }
  if (plan.free) {
    const at = freePlace(plan, units);
    if (!at) return;
    const place = p.bible.refLabel({ book: at.b, chapter: at.c, verse: at.v > 1 ? at.v : undefined });
    const begun = st.done || at.v > 1;
    el.createEl('button', { cls: 'mod-cta lmp-plan-go', text: begun ? t('Continue from {place}', { place }) : t('Start from {place}', { place }) })
      .addEventListener('click', () => p.openReader({ book: at.b, chapter: at.c, at: at.v }));
    if (!begun) note(t('Your place moves by itself as you read. To set it exactly, tap a verse and choose “I’ve read up to here”.'));
    return;
  }
  if (st.late) note(t('The date has passed: change it from the menu, or go on at your own pace.'));
  if (st.next && !st.today.length) note(t('Next reading: {date}', { date: showDate(st.next) }));
  if (st.free) note(t('No reading planned for today.'));
  const rows = el.createDiv('lmp-plan-rows');
  for (const u of st.today) {
    planRow(p, rows, u, u.read, (on) => {
      p.readingPlans.tick(plan.id, [u.key], on);
      renderPlan(p, el, plan, got, redraw, extra);
      // Redrawn: the keyboard stays on the same tick.
      el.querySelector(`[data-key="${u.key}"]`)?.focus({ preventScroll: true });
    });
  }
  const all = st.today.length > 0 && st.today.every((u) => u.read);
  if (all || st.free) {
    const foot = el.createDiv('lmp-plan-foot');
    if (all) foot.createSpan({ cls: 'lmp-plan-done', text: t('Done for today'), attr: { role: 'status' } });
    if (st.more || st.free) foot.createEl('button', { cls: 'lmp-week-chip', text: t('Read more') }).addEventListener('click', () => renderPlan(p, el, plan, got, redraw, extra + 1));
  }
}

/** One reading: tick on the left, passages to open. */
function planRow(p, parent, u, read, onTick) {
  const row = parent.createDiv(`lmp-plan-row${read ? ' is-read' : ''}`);
  const name = u.title || unitText(p, u);
  const b = row.createEl('button', { cls: 'clickable-icon lmp-plan-tick', attr: { 'aria-pressed': String(read), 'aria-label': t('Read: {what}', { what: name }), 'data-key': u.key } });
  setIcon(b, read ? 'check-circle-2' : 'circle');
  b.addEventListener('click', () => onTick(!read));
  if (!u.title && u.refs.length === 1) {
    row.createEl('button', { cls: 'lmp-plan-open', text: name }).addEventListener('click', () => openRef(p, u.refs[0]));
    return row;
  }
  const tx = row.createDiv('lmp-plan-event');
  if (u.title) tx.createDiv({ cls: 'lmp-plan-event-title', text: u.title });
  if (u.place) tx.createDiv({ cls: 'lmp-plan-sub', text: u.place });
  const chips = tx.createDiv('lmp-plan-refs');
  for (const r of u.refs) chips.createEl('button', { cls: 'lmp-plan-ref', text: refText(p, r) }).addEventListener('click', () => openRef(p, r));
  return row;
}

/* ---------------- windows ---------------- */

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

class ChoosePlanModal extends Modal {
  constructor(plugin, done) {
    super(plugin.app);
    Object.assign(this, { plugin, done });
  }

  onOpen() {
    this.titleEl.setText(t('Choose a program'));
    const el = this.contentEl;
    const all = Object.entries(kinds());
    const group = (title, list) => {
      el.createEl('h4', { cls: 'lmp-section-title', text: title });
      for (const [kind, k] of list) this.row(el, k.icon, k.name, k.desc, () => this.pick(kind));
    };
    group(t('From the organization'), all.filter(([, k]) => k.official));
    group(t('Other ways to read'), all.filter(([, k]) => !k.official));
  }

  row(el, icon, name, desc, run) {
    const b = el.createEl('button', { cls: 'lmp-plan-choice' });
    setIcon(b.createSpan('lmp-today-card-icon'), icon);
    const tx = b.createSpan('lmp-today-card-text');
    tx.createSpan({ cls: 'lmp-plan-name', text: name });
    if (desc) tx.createSpan({ cls: 'lmp-plan-sub', text: desc });
    b.addEventListener('click', run);
  }

  async pick(kind) {
    const p = this.plugin;
    if (kind === 'part') return this.pickPart();
    this.close();
    const until = new Date();
    until.setFullYear(until.getFullYear() + 1);
    const draft = { id: newId(), kind: kind === 'date' || kind === 'free' ? 'own' : kind, ...(kind === 'free' && { free: true }), per: kind === 'own' ? 3 : 1 };
    if (kind === 'date') draft.until = isoDate(until);
    if (['week', 'memorial'].includes(kind)) return p.readingPlans.put(draft).then(this.done);
    new EditPlanModal(p, draft, this.done, true).open();
  }

  async pickPart() {
    const p = this.plugin;
    let data = await schedule(p);
    if (!data) {
      try {
        await downloadSchedule(p);
      } catch (e) {
        if (!e.cancelled) new Notice(t('Failed: {why}', { why: e.message || e }));
        return;
      }
      data = await schedule(p);
    }
    this.titleEl.setText(t('One part of the Bible'));
    this.contentEl.empty();
    for (const x of parts(p, data)) {
      this.row(this.contentEl, 'book-open', x.title, [x.books !== x.title && x.books, t('{n} readings', { n: x.n })].filter(Boolean).join(' · '), () => {
        this.close();
        new EditPlanModal(p, { id: newId(), kind: 'part', part: x.id, name: x.title, per: 1 }, this.done, true).open();
      });
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** Name, passages (own programs), pace, days of the week. */
class EditPlanModal extends Modal {
  constructor(plugin, plan, done, isNew) {
    super(plugin.app);
    Object.assign(this, { plugin, done, isNew });
    this.plan = { ...plan, days: [...(plan.days || [])], byDate: !!plan.until };
  }

  async onOpen() {
    const { plugin: p, plan } = this;
    const el = this.contentEl;
    el.addClass('lmp-plan-edit');
    this.titleEl.setText(this.isNew ? t('New program') : t('Edit the program'));
    const own = plan.kind === 'own';
    const book = (b) => p.bible.refLabel({ book: b });
    if (own && plan.text == null) plan.text = plan.byDate || plan.free ? `${book(1)} - ${book(66)}` : '';
    new Setting(el).setName(t('Name')).addText((c) => c.setPlaceholder(kinds()[plan.free ? 'free' : plan.byDate && own ? 'date' : plan.kind].name).setValue(plan.name || '').onChange((v) => (plan.name = v)));
    if (own) {
      const s = new Setting(el).setName(t('What to read')).setDesc(t('Books and chapters in the order you want, separated by semicolons. For example: {example}', { example: `${book(1)} 1-11; ${book(41)}; ${book(19)} 1-41; ${book(45)} - ${book(58)}` }));
      s.settingEl.addClass('lmp-plan-what');
      s.addTextArea((c) => {
        c.setValue(plan.text).onChange((v) => ((plan.text = v), this.check()));
        c.inputEl.rows = 4;
        c.inputEl.setAttribute('aria-label', t('What to read'));
        if (this.isNew && !plan.free) window.setTimeout(() => c.inputEl.focus(), 30);
      });
    }
    const paceEl = el.createDiv();
    const now = own && plan.what && !this.isNew && freePlace(plan, withKeys(chapterUnits(plan.what)));
    this.from = this.was = now && (now.i || now.v > 1) ? p.bible.refLabel({ book: now.b, chapter: now.c, verse: now.v > 1 ? now.v : undefined }) : '';
    const drawPace = () => {
      paceEl.empty();
      new Setting(paceEl).setName(t('Pace')).addDropdown((d) => {
        if (own) d.addOption('free', t('As much as I like'));
        d.addOption('per', t('So many a day')).addOption('date', t('Finish by a date')).setValue(plan.free ? 'free' : plan.byDate ? 'date' : 'per').onChange((v) => {
          plan.free = v === 'free';
          plan.byDate = v === 'date';
          drawPace();
          this.check();
        });
      });
      days.closest('.setting-item').toggle(!plan.free);
      if (plan.free) {
        new Setting(paceEl).setName(t('Continue from')).setDesc(t('The chapter or verse where you are. Empty: from the beginning.')).addText((c) => {
          c.inputEl.setAttribute('aria-label', t('Continue from'));
          c.setPlaceholder(`${book(40)} 5:3`).setValue(this.from).onChange((v) => ((this.from = v), this.check()));
        });
        return;
      }
      const label = plan.byDate ? t('Finish by') : own ? t('Chapters a day') : t('Readings a day');
      new Setting(paceEl).setName(label).addText((c) => {
        const i = c.inputEl;
        i.setAttribute('aria-label', label);
        i.type = plan.byDate ? 'date' : 'number';
        if (plan.byDate) i.min = isoDate(new Date());
        else Object.assign(i, { min: '1', max: '99', inputMode: 'numeric' });
        c.setValue(plan.byDate ? plan.until || '' : String(plan.per || 1)).onChange((v) => {
          if (plan.byDate) plan.until = v;
          else plan.per = Math.floor(+v);
          this.check();
        });
      });
    };
    const days = new Setting(el).setName(t('Days')).setDesc(t('The days you read')).controlEl.createDiv('lmp-plan-days');
    for (const d of [1, 2, 3, 4, 5, 6, 0]) {
      const date = new Date(2024, 0, 7 + d); // 7 January 2024 was a Sunday
      const on = () => !plan.days.length || plan.days.includes(d);
      const b = days.createEl('button', { cls: 'lmp-plan-day', text: formatDate(date, { weekday: 'short' }), attr: { 'aria-label': formatDate(date, { weekday: 'long' }) } });
      const draw = () => {
        b.toggleClass('is-on', on());
        b.setAttribute('aria-pressed', String(on()));
      };
      draw();
      b.addEventListener('click', () => {
        const cur = plan.days.length ? plan.days : [0, 1, 2, 3, 4, 5, 6];
        const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d];
        if (!next.length) return; // at least one day
        plan.days = next.length === 7 ? [] : next;
        draw();
        this.check();
      });
    }
    drawPace();
    this.info = el.createDiv({ cls: 'lmp-plan-info', attr: { 'aria-live': 'polite' } });
    const row = el.createDiv('modal-button-container');
    row.createEl('button', { text: t('Cancel') }).addEventListener('click', () => this.close());
    this.ok = row.createEl('button', { cls: 'mod-cta', text: this.isNew ? t('Start') : t('Save') });
    this.ok.addEventListener('click', () => this.save());
    this.units = own ? null : (await unitsOf(p, plan).catch(() => ({}))).units || null;
    this.check();
  }

  /** What comes out of what was written; the button works only when it can be saved. */
  check() {
    const { plugin: p, plan } = this;
    let units = this.units;
    let problem = '';
    if (plan.kind === 'own') {
      const { what, bad } = parseWhat(plan.text, (q) => p.bible.parseReference(q));
      plan.what = what;
      units = withKeys(chapterUnits(what));
      if (bad.length) problem = t('I don’t understand: {what}', { what: bad.join('; ') });
      else if (!units.length) problem = t('Write at least one book or chapter.');
    }
    this.place = null;
    if (!problem && plan.free && this.from.trim()) {
      const r = p.bible.parseReference(this.from);
      const at = r && !r.invalid && { b: r.book, c: r.chapter || 1, v: r.verse || 1 };
      if (!at) problem = t('I don’t understand: {what}', { what: this.from });
      else if (unitAt(units, at) < 0) problem = t('{place} isn’t in what you chose to read.', { place: this.from.trim() });
      else this.place = at;
    }
    if (!problem && plan.byDate && !(plan.until >= isoDate(new Date()))) problem = t('Choose a date from today on.');
    if (!problem && !plan.free && !plan.byDate && !(plan.per >= 1)) problem = t('At least one a day.');
    let text = problem;
    if (!problem && plan.free) text = t('Chapters to read: {n}', { n: this.place ? units.length - unitAt(units, this.place) : units.length });
    else if (!problem && units) {
      const left = units.filter((u) => !(plan.done?.[u.key] > 0)).length;
      const pace = { ...plan, until: plan.byDate ? plan.until : '', done: {} };
      const perDay = plan.byDate ? Math.ceil(left / Math.max(1, daysTo(pace, new Date(), plan.until))) : Math.min(plan.per, left);
      const end = endsOn(pace, left);
      text = [plan.kind === 'own' ? t('Chapters to read: {n}', { n: left }) : t('Readings to go: {n}', { n: left }), left && t('{n} a day', { n: perDay }), left && end && t('ends on {date}', { date: showDate(end) })].filter(Boolean).join(' · ');
    }
    this.info.setText(text);
    // Nothing written yet is not a mistake.
    this.info.toggleClass('is-error', !!problem && !(plan.kind === 'own' && !plan.text.trim()));
    this.ok.disabled = !!problem;
  }

  async save() {
    const { byDate, ...plan } = this.plan;
    plan.name = (plan.name || '').trim();
    if (!byDate) plan.until = '';
    delete plan.at;
    delete plan.done; // the ticks and the place are in the shared file, maybe newer than this window
    this.close();
    await this.plugin.readingPlans.put(plan);
    if (plan.free && this.from.trim() !== this.was) await this.plugin.readingPlans.startFrom(plan.id, this.place || { b: plan.what[0].b, c: plan.what[0].c, v: plan.what[0].v });
    this.done();
    // The schedule or the events still to download: asked right away, while the choice is fresh.
    const { need } = await unitsOf(this.plugin, plan).catch(() => ({}));
    if (!need) return;
    await need.run().catch((e) => e.cancelled || new Notice(t('Failed: {why}', { why: e.message || e })));
    this.done();
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** All the readings, with the ticks: for whoever starts halfway, or goes back. */
class WholePlanModal extends Modal {
  constructor(plugin, plan, got, done) {
    super(plugin.app);
    Object.assign(this, { plugin, plan, got, done });
  }

  onOpen() {
    const { plugin: p, plan, got } = this;
    this.titleEl.setText(planName(plan));
    const list = this.contentEl.createDiv('lmp-plan-rows');
    const ticks = () => p.readingPlans.data.plans[plan.id]?.done || {};
    const els = [];
    const draw = (i) => {
      const u = got.units[i];
      const read = ticks()[u.key] > 0;
      const row = planRow(p, list, u, read, (on) => {
        p.readingPlans.tick(plan.id, [u.key], on);
        draw(i);
        els[i].querySelector('.lmp-plan-tick').focus({ preventScroll: true });
      });
      if (!read && i) {
        const upTo = row.createEl('button', { cls: 'clickable-icon lmp-daytext-nav', attr: { 'aria-label': t('I’ve already read everything before this') } });
        setIcon(upTo, 'list-start');
        upTo.addEventListener('click', () => {
          const before = got.units.slice(0, i).map((x, n) => n).filter((n) => !(ticks()[got.units[n].key] > 0));
          p.readingPlans.tick(plan.id, before.map((n) => got.units[n].key), true, true);
          before.forEach(draw);
        });
      }
      if (els[i]) els[i].replaceWith(row);
      els[i] = row;
    };
    let part;
    got.units.forEach((u, i) => {
      if (got.sections && u.s !== part && plan.kind !== 'part') list.createEl('h4', { cls: 'lmp-section-title', text: got.sections.find((x) => x.id === u.s)?.title || '' });
      part = u.s;
      draw(i);
    });
    const next = got.units.findIndex((u) => !(ticks()[u.key] > 0));
    if (next > 0) window.setTimeout(() => els[next].scrollIntoView({ block: 'center' }), 50);
  }

  onClose() {
    this.contentEl.empty();
    this.done();
  }
}

class RemovePlanModal extends Modal {
  constructor(plugin, plan, done) {
    super(plugin.app);
    Object.assign(this, { plugin, plan, done });
  }

  onOpen() {
    this.titleEl.setText(t('Remove this program?'));
    this.contentEl.createEl('p', { text: t('“{name}” and what you’ve ticked in it will be removed from all your devices.', { name: planName(this.plan) }) });
    const row = this.contentEl.createDiv('modal-button-container');
    row.createEl('button', { text: t('Cancel') }).addEventListener('click', () => this.close());
    row.createEl('button', { cls: 'mod-warning', text: t('Remove') }).addEventListener('click', () => {
      this.close();
      this.plugin.readingPlans.remove(this.plan.id).then(this.done);
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { renderReadingPlans };
