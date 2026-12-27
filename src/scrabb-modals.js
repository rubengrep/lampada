// SCRABB: windows to choose, create, edit and link cards.
import { EditorSuggest, FuzzySuggestModal, Modal, Notice, setIcon, Setting, SuggestModal } from 'obsidian';
import { lang, t, tLabel } from './i18n.js';
import { perspicaciaFinder } from './maps.js';
import { SCRABB_FIELD_FOR, SCRABB_LANES, SCRABB_LINK_FIELDS, SCRABB_TYPES, SCRABB_USABLE, scrabbApprox, scrabbDate, scrabbFold, scrabbLinkpaths, scrabbList, scrabbNum, scrabbSafeName, scrabbSources, scrabbUsageText } from './scrabb-data.js';

/** While typing: "++umil" suggests SCRABB cards and inserts the link (or creates the card on the fly). */
class ScrabbSuggest extends EditorSuggest {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.limit = 40;
  }

  onTrigger(cursor, editor) {
    const prefix = this.plugin.settings.scrabbTrigger;
    if (!prefix || !this.plugin.scrabb.ready) return null;
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const idx = before.lastIndexOf(prefix);
    if (idx < 0) return null;
    if (idx > 0 && !/[\s(\[>"“'’]/.test(before[idx - 1])) return null;
    const query = before.slice(idx + prefix.length);
    if (query.length > 60 || /^\s|\s{2}$/.test(query)) return null;
    return { start: { line: cursor.line, ch: idx }, end: cursor, query };
  }

  getSuggestions(ctx) {
    const words = scrabbFold(ctx.query).split(/\s+/).filter(Boolean);
    const order = ['principio', 'qualità', 'modello', 'illustrazione', 'situazione', 'tema', 'persona', 'evento', 'periodo', 'luogo', 'libro'];
    const out = [];
    for (const e of this.plugin.scrabb.all()) {
      const n = scrabbFold(e.name);
      if (!words.every((w) => n.includes(w))) continue;
      const starts = words.length && n.startsWith(words[0]) ? 0 : 1;
      const exact = n === words.join(' ') ? -1000 : 0;
      out.push({ e, s: exact + starts * 100 + (order.indexOf(e.tipo) + 1 || 50) + n.length / 1000 });
    }
    const items = out.sort((a, b) => a.s - b.s).slice(0, 30).map((x) => ({ e: x.e }));
    const q = ctx.query.trim();
    if (q && !items.some((i) => scrabbFold(i.e.name) === scrabbFold(q))) {
      for (const tipo of ['principio', 'modello', 'illustrazione']) items.push({ create: tipo, name: q });
    }
    return items;
  }

  renderSuggestion(item, el) {
    el.addClass('scrabb-suggest');
    if (item.create) {
      const icon = el.createSpan(`scrabb-suggest-icon scrabb-t-${item.create}`);
      setIcon(icon, 'plus');
      el.createSpan({ cls: 'scrabb-suggest-name', text: t('Create “{name}”', { name: item.name }) });
      el.createSpan({ cls: 'scrabb-suggest-meta', text: t('new {type}', { type: lang() === 'de' ? tLabel(SCRABB_TYPES[item.create].label) : tLabel(SCRABB_TYPES[item.create].label).toLowerCase() }) });
      return;
    }
    const e = item.e;
    setIcon(el.createSpan(`scrabb-suggest-icon scrabb-t-${e.tipo}`), SCRABB_TYPES[e.tipo].icon);
    el.createSpan({ cls: 'scrabb-suggest-name', text: e.name });
    el.createSpan({ cls: 'scrabb-suggest-meta', text: [tLabel(SCRABB_TYPES[e.tipo].label), e.categoria || scrabbDate(e)].filter(Boolean).join(' · ') });
  }

  selectSuggestion(item) {
    const ctx = this.context;
    if (!ctx) return;
    const { editor, start, end } = ctx;
    const put = (name) => {
      const link = `[[${name}]]`;
      editor.replaceRange(link, start, start);
      editor.setCursor({ line: start.line, ch: start.ch + link.length });
    };
    editor.replaceRange('', start, end);
    this.close();
    if (item.create) new ScrabbNewModal(this.plugin, { name: item.name, tipo: item.create }, (f) => put(f.basename)).open();
    else put(item.e.name);
  }
}

class ScrabbPickModal extends SuggestModal {
  constructor(plugin, opts, onPick) {
    super(plugin.app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.onPick = onPick;
    this.setPlaceholder(this.opts.placeholder || t('Search for a SCRABB card…'));
    this.emptyStateText = t('No cards found');
  }

  getSuggestions(query) {
    const q = scrabbFold(query.trim());
    const list = this.plugin.scrabb.all(this.opts.types);
    const scored = [];
    for (const e of list) {
      // Name or one of the other names (aliases): the best match counts.
      let best = null;
      for (const name of [e.name, ...(e.aliases || [])]) {
        const n = scrabbFold(name);
        const i = q ? n.indexOf(q) : 0;
        if (i < 0) continue;
        const sc = (i === 0 ? 0 : 1) + n.length / 1000 + (name === e.name ? 0 : 0.0005);
        if (best == null || sc < best) best = sc;
      }
      if (best != null) scored.push({ e, s: best });
    }
    scored.sort((a, b) => a.s - b.s);
    const out = scored.slice(0, 60).map((x) => x.e);
    if (this.opts.allowCreate && query.trim() && !list.some((e) => scrabbFold(e.name) === q)) out.push({ create: true, name: query.trim() });
    return out;
  }

  renderSuggestion(item, el) {
    el.addClass('scrabb-suggest');
    if (item.create) {
      setIcon(el.createSpan('scrabb-suggest-icon'), 'plus');
      el.createSpan({ text: t('Create the card “{name}”', { name: item.name }) });
      return;
    }
    const icon = el.createSpan(`scrabb-suggest-icon scrabb-t-${item.tipo}`);
    setIcon(icon, SCRABB_TYPES[item.tipo].icon);
    el.createSpan({ cls: 'scrabb-suggest-name', text: item.name });
    let extra = scrabbDate(item);
    if (SCRABB_USABLE.includes(item.tipo)) {
      if (!this.usage) this.usage = this.plugin.scrabb.usageMap();
      extra = scrabbUsageText(this.usage.get(item.path) || []);
    }
    el.createSpan({ cls: 'scrabb-suggest-meta', text: [tLabel(SCRABB_TYPES[item.tipo].label), extra].filter(Boolean).join(' · ') });
  }

  onChooseSuggestion(item) {
    this.onPick(item);
  }
}

class ScrabbNewModal extends Modal {
  constructor(plugin, opts, onDone) {
    super(plugin.app);
    this.plugin = plugin;
    this.opts = Object.assign({ name: '', tipo: 'principio', versetti: '', links: [], body: '', fonti: [] }, opts || {});
    this.onDone = onDone;
  }

  onOpen() {
    const o = this.opts;
    this.titleEl.setText(t('New SCRABB card'));
    this.contentEl.addClass('scrabb-new');
    new Setting(this.contentEl).setName(t('Name')).addText((c) => {
      c.setValue(o.name).onChange((v) => (o.name = v));
      window.setTimeout(() => c.inputEl.focus(), 30);
      c.inputEl.addEventListener('keydown', (evt) => evt.key === 'Enter' && this.submit());
    });
    new Setting(this.contentEl).setName(t('Type')).addDropdown((d) => {
      for (const [k, x] of Object.entries(SCRABB_TYPES)) d.addOption(k, tLabel(x.label));
      d.setValue(o.tipo).onChange((v) => (o.tipo = v));
    });
    new Setting(this.contentEl)
      .setName(t('Verses'))
      .setDesc(t('Separated by semicolons, e.g. Romans 12:19; Proverbs 20:22'))
      .addText((c) => c.setValue(o.versetti).onChange((v) => (o.versetti = v)));
    const linkSet = new Setting(this.contentEl).setName(t('Linked to'));
    const chips = linkSet.controlEl.createDiv('scrabb-chips');
    const drawChips = () => {
      chips.empty();
      for (const n of o.links) {
        const c = chips.createSpan({ cls: 'scrabb-chip', text: n });
        const x = c.createSpan({ cls: 'scrabb-chip-x', text: '×' });
        x.addEventListener('click', () => {
          o.links = o.links.filter((l) => l !== n);
          drawChips();
        });
      }
      const add = chips.createEl('button', { cls: 'scrabb-chip scrabb-chip-add', text: t('+ link') });
      add.addEventListener('click', () =>
        new ScrabbPickModal(this.plugin, { placeholder: t('Link to…') }, (e) => {
          if (!o.links.includes(e.name)) o.links.push(e.name);
          drawChips();
        }).open()
      );
    };
    drawChips();
    if (o.body) {
      const prev = this.contentEl.createDiv('scrabb-new-quote');
      prev.setText(o.body.replace(/^>\s?/gm, '').slice(0, 400));
    }
    const btns = this.contentEl.createDiv('modal-button-container');
    const open = btns.createEl('label', { cls: 'scrabb-new-open' });
    const cb = open.createEl('input', { attr: { type: 'checkbox' } });
    cb.checked = !!this.plugin.ui.scrabbOpenNew;
    cb.addEventListener('change', () => {
      this.plugin.ui.scrabbOpenNew = cb.checked;
      this.plugin.requestSave();
    });
    open.appendText(' ' + t('Open the note'));
    btns.createEl('button', { cls: 'mod-cta', text: t('Create') }).addEventListener('click', () => this.submit());
  }

  async submit() {
    const o = this.opts;
    if (!scrabbSafeName(o.name)) {
      new Notice(t('Type a name for the card.'));
      return;
    }
    try {
      const versetti = o.versetti.split(';').map((s) => s.trim()).filter(Boolean);
      const file = await this.plugin.scrabb.create({ name: o.name, tipo: o.tipo, versetti, links: o.links, body: o.body, fonti: o.fonti });
      this.close();
      new Notice(t('Card created: {name}', { name: file.basename }));
      if (this.plugin.ui.scrabbOpenNew) await this.app.workspace.getLeaf('tab').openFile(file);
      if (this.onDone) this.onDone(file);
    } catch (e) {
      new Notice(t('Couldn’t create the card: {error}', { error: e.message }));
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** Value of the "approssimata" field for the two dates (see scrabbApprox). */
function scrabbApproxValue(start, end) {
  return start && end ? true : start ? 'inizio' : end ? 'fine' : null;
}

// Frontmatter fields that the "Edit" window handles itself; the other plain texts end up in "Other fields".
const SCRABB_KNOWN = new Set(['tipo', 'tags', 'aliases', 'versetti', 'fonti', 'perspicacia', 'categoria', 'domanda', 'ordine', 'anno', 'anno_fine', 'approssimata', 'corsia', 'data', 'position', 'posizioni', 'coordinate', 'percorso', ...SCRABB_LINK_FIELDS]);

/**
 * Edits a card without touching the YAML: type, verses, links, sources, date for the Timeline and the other fields.
 * Writes to the frontmatter only the changed fields, with the same names that can be written by hand.
 */
/** Confirm before creating in one go the cards of the map places that do not have one. */
class PlaceCardsModal extends Modal {
  constructor(view, places) {
    super(view.app);
    this.view = view;
    this.places = places;
  }

  async onOpen() {
    const { contentEl: c, view, places } = this;
    this.titleEl.setText(t('Create the place cards'));
    const lib = view.plugin.library;
    await lib.ensureLoaded().catch(() => null);
    const docs = ((lib.bySym && lib.bySym.get('it')?.docs) || []).filter((d) => d.file);
    const persp = perspicaciaFinder(docs, places);
    const plan = places.map((p) => ({ p, d: persp(p) })).sort((a, b) => a.p.name.localeCompare(b.p.name));
    const folder = `${view.index.folder}/${SCRABB_TYPES.luogo.folder}`;
    c.createEl('p', { text: t('I\'ll create {n} “Place” cards in the folder “{folder}”, with the other names and, where there is one, the Insight entry ({m}). The cards you already have don\'t change.', { n: plan.length, folder: folder, m: plan.filter((x) => x.d).length }) });
    const list = c.createDiv('scrabb-place-cards');
    list.setText(plan.map((x) => x.p.name).join(', '));
    const bar = new Setting(c);
    bar.addButton((b) => b.setButtonText(t('Cancel')).onClick(() => this.close()));
    bar.addButton((b) =>
      b.setCta().setButtonText(t('Create {n} cards', { n: plan.length })).onClick(async () => {
        b.setDisabled(true);
        let n = 0;
        for (const { p, d } of plan) {
          b.setButtonText(t('Creating… {n} of {total}', { n: n + 1, total: plan.length }));
          // text in the vault: stays in Italian
          await view.index.create({ name: p.name, tipo: 'luogo', aliases: scrabbSafeName(p.name) === p.name ? p.aliases : [p.name, ...p.aliases], // "Timna (Giuda/Dan)": the file name loses the "/"
            extra: d ? { perspicacia: `[[${d.file}|Perspicacia · ${d.title}]]` } : {} }).catch((e) => console.error('[lampada] scheda', p.name, e));
          n++;
        }
        new Notice(t('Cards created: {n}.', { n }));
        this.close();
        view.render();
      }),
    );
  }

  onClose() {
    this.contentEl.empty();
  }
}

class ScrabbEditModal extends Modal {
  constructor(plugin, e) {
    super(plugin.app);
    this.plugin = plugin;
    this.e = e;
    const fm = plugin.app.metadataCache.getFileCache(e.file)?.frontmatter || {};
    const str = (x) => (x == null ? '' : Array.isArray(x) ? `[[${x.flat(3).join('')}]]` : String(x));
    const year = (y, ca) => (y == null ? { n: '', bce: true, ca: false } : { n: String(Math.abs(y)), bce: y < 0, ca: !!ca });
    const approx = scrabbApprox(fm.approssimata) || {};
    const links = [];
    for (const field of SCRABB_LINK_FIELDS)
      for (const item of scrabbList(fm[field]))
        for (const name of scrabbLinkpaths([item]))
          links.push({ field, name, raw: typeof item === 'string' && scrabbLinkpaths([item]).length === 1 ? item : `[[${name}]]` });
    this.v = {
      name: e.name,
      aliases: scrabbList(fm.aliases).map(String).join(', '),
      tipo: e.tipo,
      versetti: scrabbList(fm.versetti).map(String).join('\n'),
      links,
      fonti: scrabbList(fm.fonti).map(String),
      perspicacia: str(fm.perspicacia),
      categoria: str(fm.categoria),
      domanda: str(fm.domanda),
      ordine: str(fm.ordine),
      from: year(scrabbNum(fm.anno), approx.start),
      to: year(scrabbNum(fm.anno_fine), approx.end),
      corsia: str(fm.corsia),
      data: str(fm.data),
      extra: Object.entries(fm).filter(([k, x]) => !SCRABB_KNOWN.has(k) && ['string', 'number'].includes(typeof x)).map(([k, x]) => ({ k, x: String(x), num: typeof x === 'number' })),
    };
    this.init = this.toFm();
  }

  /** Frontmatter values (null = field to remove); throws an error with a message for the user. */
  toFm() {
    const v = this.v;
    const yr = (y) => {
      if (!y.n) return null;
      const n = Math.abs(Math.round(Number(y.n)));
      if (!n) throw new Error(t('Write the year (a number, not 0).'));
      return y.bce ? -n : n;
    };
    const anno = yr(v.from);
    const fine = yr(v.to);
    if (fine != null && anno == null) throw new Error(t('The start year is missing.'));
    if (fine != null && fine < anno) throw new Error(t('“Until” comes before the start year.'));
    const ordine = v.ordine.trim() === '' ? null : Number(v.ordine);
    if (ordine != null && !Number.isFinite(ordine)) throw new Error(t('The order must be a number.'));
    const list = (a) => (a.length ? a : null);
    const out = {
      aliases: list(v.aliases.split(',').map((s) => s.trim()).filter(Boolean)),
      tipo: v.tipo,
      versetti: list(v.versetti.split('\n').map((s) => s.trim()).filter(Boolean)),
      fonti: list(v.fonti),
      perspicacia: v.perspicacia.trim() || null,
      categoria: v.categoria.trim() || null,
      domanda: v.domanda.trim() || null,
      ordine,
      anno,
      anno_fine: fine === anno ? null : fine,
      // A single date: the "ca." applies to it, whichever row it comes from.
      approssimata: anno == null ? null : scrabbApproxValue(v.from.ca || (fine == null || fine === anno ? v.to.ca : false), fine != null && fine !== anno && v.to.ca),
      corsia: v.corsia || null,
      data: v.data.trim() || null,
    };
    for (const f of SCRABB_LINK_FIELDS) out[f] = list(v.links.filter((l) => l.field === f).map((l) => l.raw));
    for (const x of v.extra) {
      const k = x.k.trim();
      if (!k) continue;
      if (x.isNew && (SCRABB_KNOWN.has(k) || k in out)) throw new Error(t('The field “{name}” already exists.', { name: k }));
      out[k] = x.del || x.x.trim() === '' ? null : x.num && Number.isFinite(Number(x.x)) ? Number(x.x) : x.x.trim();
    }
    return out;
  }

  onOpen() {
    const v = this.v;
    const c = this.contentEl;
    this.titleEl.setText(t('Edit “{name}”', { name: this.e.name }));
    c.addClass('scrabb-edit');
    const head = (name) => new Setting(c).setName(name).setHeading();
    const text = (name, desc, key, ph) =>
      new Setting(c).setName(name).setDesc(desc || '').addText((x) => x.setPlaceholder(ph || '').setValue(v[key]).onChange((s) => (v[key] = s)));

    text(t('Name'), t('If you change it, links to the card in other notes are updated (when link updating is on in Obsidian).'), 'name');
    text(t('Other names'), t('Comma-separated: you can also find and link the card by these names.'), 'aliases');
    new Setting(c).setName(t('Type')).addDropdown((d) => {
      for (const [k, x] of Object.entries(SCRABB_TYPES)) d.addOption(k, tLabel(x.label));
      d.setValue(v.tipo).onChange((s) => (v.tipo = s));
    });
    new Setting(c)
      .setName(t('Verses'))
      .setDesc(t('One per line, e.g. Romans 12:19'))
      .addTextArea((x) => {
        x.setValue(v.versetti).onChange((s) => (v.versetti = s));
        x.inputEl.rows = Math.min(8, Math.max(3, v.versetti.split('\n').length + 1));
      });

    head(t('Links'));
    const chips = new Setting(c).setDesc(t('Other cards linked to this one. × removes the link.')).controlEl.createDiv('scrabb-chips');
    const drawChips = () => {
      chips.empty();
      for (const l of v.links) {
        const ch = chips.createSpan({ cls: 'scrabb-chip', text: l.name });
        ch.createSpan({ cls: 'scrabb-chip-x', text: '×' }).addEventListener('click', () => {
          v.links = v.links.filter((x) => x !== l);
          drawChips();
        });
      }
      chips.createEl('button', { cls: 'scrabb-chip scrabb-chip-add', text: t('+ link') }).addEventListener('click', () =>
        new ScrabbPickModal(this.plugin, { placeholder: t('Link to…') }, (x) => {
          if (x.path === this.e.path || v.links.some((l) => l.name === x.name)) return;
          v.links.push({ field: SCRABB_FIELD_FOR[x.tipo], name: x.name, raw: `[[${x.name}]]` });
          drawChips();
        }).open()
      );
    };
    drawChips();
    if (v.fonti.length) {
      const box = new Setting(c).setName(t('Sources')).setDesc(t('Paragraphs of publications. Add them from the Library with “Link to SCRABB”.')).controlEl.createDiv('scrabb-chips');
      const drawSources = () => {
        box.empty();
        for (const f of v.fonti) {
          const info = scrabbSources(f)[0];
          const ch = box.createSpan({ cls: 'scrabb-chip', text: (info && (info.label || info.file)) || f });
          ch.createSpan({ cls: 'scrabb-chip-x', text: '×' }).addEventListener('click', () => {
            v.fonti = v.fonti.filter((x) => x !== f);
            drawSources();
          });
        }
      };
      drawSources();
    }
    let perspInput;
    new Setting(c)
      .setName(t('Insight'))
      .setDesc(t('The Insight article on this entry: “Choose…” finds it in the library.'))
      .addText((x) => (perspInput = x).setPlaceholder('[[…]]').setValue(v.perspicacia).onChange((s) => (v.perspicacia = s)))
      .addButton((b) => b.setButtonText(t('Choose…')).onClick(() => this.pickPerspicacia((link) => {
        v.perspicacia = link;
        perspInput.setValue(link);
      })));

    head(t('List and study'));
    text(t('Category'), t('Group in the list, if the card is not linked to a theme.'), 'categoria');
    text(t('Question'), t('Shown under the card title.'), 'domanda');
    text(t('Order'), t('Number: position in the list (lowest first).'), 'ordine');

    head(t('Date and Timeline'));
    const yearRow = (name, desc, y) =>
      new Setting(c)
        .setName(name)
        .setDesc(desc)
        .addText((x) => {
          x.inputEl.type = 'number';
          x.inputEl.min = '1';
          x.setPlaceholder(t('year')).setValue(y.n).onChange((s) => (y.n = s.trim()));
        })
        .addDropdown((d) => d.addOptions({ bce: t('B.C.E.'), ce: t('C.E.') }).setValue(y.bce ? 'bce' : 'ce').onChange((s) => (y.bce = s === 'bce')))
        .addToggle((x) => x.setTooltip(t('Circa: approximate date (c.)')).setValue(y.ca).onChange((s) => (y.ca = s)));
    yearRow(t('Year'), t('When they were born, it happened or it began. Without a year the card is not on the Timeline. The switch adds “c.”.'), v.from);
    yearRow(t('Until'), t('Optional: end of the period or of the life. The switch adds “c.”.'), v.to);
    new Setting(c)
      .setName(t('Lane'))
      .setDesc(t('Timeline row where it appears.'))
      .addDropdown((d) => {
        d.addOption('', t('Automatic'));
        for (const l of SCRABB_LANES) d.addOption(l, tLabel(l));
        if (v.corsia && !SCRABB_LANES.includes(v.corsia)) d.addOption(v.corsia, v.corsia);
        d.setValue(v.corsia).onChange((s) => (v.corsia = s));
      });
    text(t('Date text'), t('Optional, shown next to the date: e.g. “reigned 11 years”. “futuro” puts the card at the end of the Timeline.'), 'data');

    head(t('Other fields'));
    const extraEl = c.createDiv();
    const drawExtra = () => {
      extraEl.empty();
      for (const x of v.extra) {
        if (x.del) continue;
        const s = new Setting(extraEl).setName(x.k || t('New field'));
        if (x.isNew) s.addText((n) => n.setPlaceholder(t('name, e.g. esito')).setValue(x.k).onChange((k) => (x.k = k)));
        s.addText((n) => n.setPlaceholder(t('value')).setValue(x.x).onChange((val) => (x.x = val)));
        s.addExtraButton((b) => b.setIcon('x').setTooltip(t('Remove')).onClick(() => {
          x.del = true;
          drawExtra();
        }));
      }
      new Setting(extraEl).addButton((b) => b.setButtonText(t('+ field')).onClick(() => {
        v.extra.push({ k: '', x: '', isNew: true });
        drawExtra();
      }));
    };
    drawExtra();

    const btns = c.createDiv('modal-button-container');
    // Two taps to delete: the file goes to the trash chosen in Obsidian, from which it can be recovered.
    const del = btns.createEl('button', { cls: 'mod-warning scrabb-edit-del', text: t('Delete') });
    del.addEventListener('click', async () => {
      if (!del.hasClass('is-armed')) {
        del.addClass('is-armed');
        del.setText(t('Tap again to delete'));
        return;
      }
      await this.app.fileManager.trashFile(this.e.file);
      this.close();
      new Notice(t('Card deleted: {name}', { name: this.e.name }));
    });
    btns.createEl('button', { text: t('Open note') }).addEventListener('click', () => {
      this.close();
      this.app.workspace.getLeaf('tab').openFile(this.e.file);
    });
    btns.createEl('button', { cls: 'mod-cta', text: t('Save') }).addEventListener('click', () => this.save());
  }

  /** Looks for an Insight article (symbol "it") among the library publications. */
  async pickPerspicacia(done) {
    const lib = this.plugin.library;
    await lib.ensureLoaded().catch(() => null);
    const docs = (lib.bySym && lib.bySym.get('it')?.docs) || [];
    if (!docs.length) {
      new Notice(t('Insight is not in the library: import it, or type the link by hand.'));
      return;
    }
    const m = new FuzzySuggestModal(this.app);
    m.setPlaceholder(t('Search an Insight entry…'));
    m.getItems = () => docs.filter((d) => d.file);
    m.getItemText = (d) => d.title;
    m.onChooseItem = (d) => done(`[[${d.file}|Perspicacia · ${d.title}]]`); // text in the vault: stays in Italian
    m.open();
  }

  async save() {
    let out;
    try {
      out = this.toFm();
    } catch (err) {
      new Notice(err.message);
      return;
    }
    const changed = Object.keys(out).filter((k) => JSON.stringify(out[k]) !== JSON.stringify(this.init[k] ?? null));
    const name = scrabbSafeName(this.v.name);
    if (!name) {
      new Notice(t('Type a name for the card.'));
      return;
    }
    const file = this.e.file;
    const newPath = name === this.e.name ? null : `${file.parent && file.parent.path !== '/' ? file.parent.path + '/' : ''}${name}.md`;
    if (newPath && this.app.vault.getAbstractFileByPath(newPath)) {
      new Notice(t('There is already a note “{name}” in this folder.', { name: name }));
      return;
    }
    if (!changed.length && !newPath) return this.close();
    try {
      if (changed.length) await this.app.fileManager.processFrontMatter(file, (fm) => {
        for (const k of changed) {
          if (out[k] == null) delete fm[k];
          else fm[k] = out[k];
        }
        // The tag follows the type (scrabb/persona…).
        if (changed.includes('tipo') && fm.tags) {
          const old = `scrabb/${scrabbFold(this.init.tipo)}`;
          fm.tags = scrabbList(fm.tags).map((x) => (String(x) === old ? `scrabb/${scrabbFold(out.tipo)}` : x));
        }
      });
      if (newPath) await this.app.fileManager.renameFile(file, newPath);
      this.close();
      new Notice(t('Card updated: {name}', { name: name }));
    } catch (err) {
      new Notice(t('Could not save the card: {error}', { error: err.message }));
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** Links a verse (label "Giovanni 3:16") to a SCRABB card, existing or new; then `refresh`. */
function linkVerseToScrabb(plugin, label, refresh) {
  new ScrabbPickModal(plugin, { placeholder: t('Link {ref} to…', { ref: label }), allowCreate: true }, async (e) => {
    if (e.create) {
      new ScrabbNewModal(plugin, { name: e.name, tipo: 'modello', versetti: label }, () => window.setTimeout(refresh, 1500)).open();
      return;
    }
    await plugin.scrabb.addToField(e, 'versetti', label);
    new Notice(t('{ref} linked to {name}', { ref: label, name: e.name }));
    window.setTimeout(refresh, 1500);
  }).open();
}

export { ScrabbSuggest, ScrabbPickModal, ScrabbNewModal, ScrabbEditModal, PlaceCardsModal, linkVerseToScrabb };
