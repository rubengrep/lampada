import { ItemView, Notice, setIcon } from 'obsidian';
import { renderBibleDownload } from './bibbia-epub.js';
import { renderWeekCard } from './biblioteca-vista.js';
import { contentLang, formatDate, t } from './lingua.js';
import { refFromCodes } from './testo.js';
import { addViewSwitch, pubLangButton } from './ui.js';

/* ------------------------------------------------------------------ */
/* Oggi: da dove si parte (settimana, riprendi, segnalibri, cerca)     */
/* ------------------------------------------------------------------ */

const TODAY_VIEW_TYPE = 'lampada-oggi';

class TodayView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() {
    return TODAY_VIEW_TYPE;
  }

  getIcon() {
    return 'sun';
  }

  getDisplayText() {
    return t('Oggi');
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass('lmp-today-view');
    const tb = root.createDiv('lmp-toolbar');
    this.backBtn = tb.createEl('button', { cls: 'lmp-tb-btn clickable-icon', attr: { 'aria-label': t('Indietro') } });
    setIcon(this.backBtn, 'arrow-left');
    this.backBtn.addEventListener('click', () => this.inShell && this.inShell.goBack());
    this.backBtn.toggle(!!this.inShell);
    addViewSwitch(tb, this.plugin, 'home', () => this.render(), this.inShell);
    this.bodyEl = root.createDiv('lmp-today-body');
    this.render();
  }

  /** Comandi di Lampada (prima solo nelle impostazioni o nei comandi). */
  run(id) {
    this.app.commands.executeCommandById(`${this.plugin.manifest.id}:${id}`);
  }

  /** Barra verticale di Obsidian con l'interfaccia nativa (guscio.js): scaricare e backup a portata di mano. */
  railActions() {
    return [
      ['archive-restore', t('Importa backup JW Library®…'), () => this.run('import-jwlibrary')],
      ['archive', t('Esporta backup JW Library®…'), () => this.run('export-jwlibrary')],
      ['download', t('Scarica pubblicazioni…'), () => this.run('import-epub')],
    ];
  }

  /** "Altre opzioni" con l'interfaccia nativa: il resto. */
  fillMenu(menu) {
    menu.addItem((i) => i.setTitle(t('Scarica la Bibbia')).setIcon('download').onClick(() => this.run('download-bible')));
    menu.addItem((i) => i.setTitle(t('Novità di Lampada')).setIcon('sparkles').onClick(() => this.run('news')));
    menu.addItem((i) => i.setTitle(t('Apri impostazioni')).setIcon('settings').onClick(() => {
      this.app.setting.open();
      this.app.setting.openTabById(this.plugin.manifest.id);
    }));
  }

  /** Il guscio la mostra di nuovo: settimana, recenti e "riprendi" possono essere cambiati. */
  onShown() {
    this.render();
  }

  snapshot() {
    return {};
  }

  render() {
    const p = this.plugin;
    const el = this.bodyEl;
    if (!el) return;
    el.empty();
    const wrap = el.createDiv('lmp-today');
    const now = new Date();
    const day = formatDate(now, { weekday: 'long', day: 'numeric', month: 'long' });
    // La data e, sulla stessa riga, la lingua delle pubblicazioni (come nelle home di Bibbia e Biblioteca).
    const head = wrap.createDiv('lmp-today-head');
    head.createDiv({ cls: 'lmp-today-date', text: day.charAt(0).toUpperCase() + day.slice(1) });
    pubLangButton(p, head);
    // Al primo avvio non c'è la Bibbia: il pannello per scaricarla, in cima.
    const dl = wrap.createDiv();
    p.bible.ensureLoaded().catch((e) => {
      if (!e || !e.noBible || !dl.isConnected) return;
      renderBibleDownload(p, dl, { onDone: () => p.openReader({ book: 1, chapter: 1 }) });
    });

    // Due colonne quando c'è posto (Duo aperto, computer): a sinistra Riprendi, Scrittura del giorno e Cerca, a destra la
    // settimana, segnalibri e recenti. Da stretto una colonna, nello stesso ordine: prima quello che si usa di più.
    const cols = wrap.createDiv('lmp-today-cols');
    const colA = cols.createDiv('lmp-today-col');
    const colB = cols.createDiv('lmp-today-col');

    // Riprendi: dove eri arrivato nella Bibbia e nell'ultima pubblicazione.
    const cont = [];
    const last = p.last;
    if (last && last.book && p.bible.byNum && p.bible.byNum.get(last.book)) {
      cont.push({ icon: 'book-open', kind: t('Bibbia'), title: p.bible.refLabel({ book: last.book, chapter: last.chapter }), open: () => p.openReader({ book: last.book, chapter: last.chapter, verse: last.verse }) });
    }
    const ll = p.ui.libLast;
    const d = ll && ll.mode === 'doc' && p.library.byDocId && p.library.byDocId.get(String(ll.doc));
    if (d) cont.push({ icon: 'library-big', kind: d.pub.title, title: d.title, open: () => p.openLibraryDoc(d) });
    if (cont.length) {
      colA.createEl('h4', { cls: 'lmp-section-title', text: t('Riprendi') });
      const row = colA.createDiv('lmp-today-continue');
      for (const c of cont) {
        const b = row.createEl('button', { cls: 'lmp-today-card' });
        setIcon(b.createSpan('lmp-today-card-icon'), c.icon);
        const tx = b.createSpan('lmp-today-card-text');
        tx.createSpan({ cls: 'lmp-today-card-kind', text: c.kind });
        tx.createSpan({ cls: 'lmp-today-card-title', text: c.title });
        b.addEventListener('click', c.open);
      }
    }

    this.renderDayText(colA.createDiv());

    // Cerca o chiedi: la stessa finestra di "Cerca ovunque", che propone anche di chiedere alla biblioteca.
    const search = colA.createEl('button', { cls: 'lmp-today-search' });
    setIcon(search.createSpan('lmp-today-search-icon'), 'search');
    search.createSpan({ text: t('Cerca o chiedi: un versetto, un titolo, un argomento, una domanda…') });
    search.addEventListener('click', () => p.openSearch());

    renderWeekCard(p, colB, (st) => p.openLibraryAt(st));

    p.renderPlaces(colB.createDiv(), null, true);
    // All'avvio Bibbia e biblioteca si caricano dopo: al primo giro mancano nomi dei libri, «Riprendi», la Torre di Guardia.
    // Quando sono pronte si ridisegna, una volta sola (se erano già pronte, prima che si veda).
    if (!this.loadWaited) {
      this.loadWaited = true;
      Promise.all([p.bible.ensureLoaded(), p.library.ensureLoaded()]).catch(() => null).then(() => el.isConnected && this.render());
    }
  }

  /**
   * Scrittura del giorno, un giorno alla volta come in JW Library®: ‹ › (o un colpo di dito) per gli altri giorni, «Oggi»
   * per tornare. Il commento si apre nella scheda; l'icona lo apre nella Biblioteca (evidenziazioni, note).
   * Se manca l'opuscolo di quell'anno, il pulsante per scaricarlo.
   */
  async renderDayText(el) {
    const p = this.plugin;
    const today = new Date();
    const date = this.dayDate || today;
    const isToday = date.toDateString() === today.toDateString();
    const r = await p.library.dailyText(date, contentLang(p.settings)).catch(() => null);
    if (!el.isConnected) return;
    el.empty();
    const card = el.createDiv('lmp-week-card lmp-daytext');
    card.dataset.ignoreSwipe = 'true'; // lo scorrimento cambia giorno, non apre la barra laterale
    const go = (days) => {
      const d = new Date(date);
      d.setDate(d.getDate() + days);
      this.dayDate = days ? d : null;
      this.dayOpen = false;
      this.renderDayText(el);
    };
    const head = card.createDiv('lmp-daytext-head');
    head.createEl('h3', { text: t('Scrittura del giorno') });
    if (!isToday) head.createEl('button', { cls: 'lmp-daytext-today', text: t('Oggi') }).addEventListener('click', () => go(0));
    const nav = (icon, label, days) => {
      const b = head.createEl('button', { cls: 'clickable-icon lmp-daytext-nav', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', () => go(days));
    };
    nav('chevron-left', t('Giorno precedente'), -1);
    nav('chevron-right', t('Giorno successivo'), 1);
    let x0 = null;
    card.addEventListener('touchstart', (e) => (x0 = e.touches[0].clientX), { passive: true });
    card.addEventListener('touchend', (e) => {
      const dx = x0 == null ? 0 : e.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 60) go(dx > 0 ? -1 : 1);
    });
    const label = formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
    card.createDiv({ cls: 'lmp-daytext-date', text: r ? r.title : label.charAt(0).toUpperCase() + label.slice(1) });

    if (r === undefined) {
      const year = date.getFullYear();
      card.createDiv({ cls: 'lmp-daytext-text', text: t('Per leggerla qui serve l’opuscolo del {anno} (circa 3 MB, da jw.org).', { anno: year }) });
      const b = card.createEl('button', { cls: 'mod-cta lmp-daytext-dl', text: t('Scarica') });
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          if (!(await p.downloadPub(`es${String(year).slice(2)}`))) new Notice(t('Su jw.org non c’è ancora l’opuscolo del {anno}.', { anno: year }));
        } catch (e) {
          if (!e.cancelled) new Notice(t('Non riuscito: {why}', { why: e.message || e }));
        } finally {
          if (el.isConnected) this.renderDayText(el);
        }
      });
      return;
    }
    if (r === null) {
      card.createDiv({ cls: 'lmp-daytext-text', text: t('Nessuna scrittura per questo giorno.') });
      return;
    }
    const ref = r.codes && refFromCodes(r.codes[0], r.codes[1]);
    card.createDiv({ cls: 'lmp-daytext-theme', text: r.theme });
    const body = card.createDiv({ cls: `lmp-daytext-text${this.dayOpen ? '' : ' is-clamped'}` });
    for (const par of r.text.split('\n\n')) body.createEl('p', { text: par });
    if (!this.dayOpen) body.addEventListener('click', () => ((this.dayOpen = true), this.renderDayText(el)));
    const acts = card.createDiv('lmp-daytext-actions');
    if (ref) acts.createEl('button', { cls: 'lmp-week-chip', text: p.bible.refLabel(ref) || r.theme }).addEventListener('click', () => p.openReader(ref));
    acts.createEl('button', { cls: 'lmp-week-chip', text: this.dayOpen ? t('Mostra meno') : t('Leggi tutto') }).addEventListener('click', () => {
      this.dayOpen = !this.dayOpen;
      this.renderDayText(el);
    });
    const lib = acts.createEl('button', { cls: 'clickable-icon lmp-daytext-nav', attr: { 'aria-label': t('Apri nella Biblioteca') } });
    setIcon(lib, 'library-big');
    lib.addEventListener('click', () => p.openLibraryDoc(r.d, r.pid ?? undefined));
  }
}

export { TODAY_VIEW_TYPE, TodayView };
