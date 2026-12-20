/* Ascolto del capitolo, solo con un'estensione che dà l'audio (hook chapterAudio): il versetto letto
 * diventa il versetto scelto (come toccarlo: pannello di studio su di lui), toccarne un altro ci salta, alla fine si passa al
 * capitolo dopo. */
import { Notice, setIcon } from 'obsidian';
import { t } from './lingua.js';

const RATES = [1, 1.25, 1.5, 0.8];

export class ChapterAudio {
  constructor(view) {
    this.view = view;
    this.audio = null;
    this.markers = [];
    this.verse = null;
    this.key = '';
    this.auto = false;
  }

  /** Va chiamato dal tocco: su iOS l'elemento audio si può far partire più tardi solo se è nato dentro un gesto. */
  async start() {
    if (!this.audio) {
      const a = (this.audio = new Audio());
      a.play().catch(() => null); // "sblocca" l'elemento; senza sorgente non suona niente
      // dopo stop() l'elemento manda ancora eventi (load() azzera il tempo): si ignorano
      const on = (ev, fn) => a.addEventListener(ev, () => a === this.audio && fn());
      on('timeupdate', () => this.tick());
      on('ended', () => this.next());
      on('play', () => this.draw());
      on('pause', () => this.draw());
    }
    this.bar();
    await this.load(this.view.primary);
  }

  /** Audio del capitolo aperto; from = versetto da cui partire. */
  async load(from) {
    const v = this.view;
    const d = v.chapterData;
    if (!d || !this.audio) return;
    const key = `${d.book.num}:${d.chapter}`;
    this.label.setText(t('Carico…'));
    let info;
    try {
      info = await v.plugin.ask('chapterAudio', { book: d.book.num, chapter: d.chapter, lang: v.plugin.settings.bibleLang || 'I' });
    } catch (e) {
      info = null;
      new Notice(t('Audio non disponibile: {msg}', { msg: e.message || e }));
    }
    if (!this.audio || !v.chapterData || `${v.chapterData.book.num}:${v.chapterData.chapter}` !== key) return; // fermato o capitolo cambiato
    if (!info || !info.url) {
      if (info !== null || !this.key) new Notice(t('Per questo capitolo non c’è l’audio.'));
      return this.stop();
    }
    this.key = key;
    this.markers = info.markers || [];
    this.verse = null;
    this.audio.src = info.url;
    this.audio.playbackRate = v.plugin.ui.audioRate || 1;
    const m = from != null && this.markers.find((x) => x.verse === from);
    if (m) this.audio.currentTime = m.start;
    this.audio.play().catch((e) => new Notice(t('Audio non disponibile: {msg}', { msg: e.message || e })));
    this.draw();
  }

  /** Dopo ogni capitolo disegnato: si continua (fine del capitolo) o ci si ferma (capitolo cambiato a mano). */
  chapterShown() {
    const d = this.view.chapterData;
    if (!this.audio || !d) return;
    if (`${d.book.num}:${d.chapter}` === this.key) return void (this.verse = null); // ridisegnato: si rievidenzia al prossimo istante
    if (this.auto) {
      this.auto = false;
      this.load(null);
    } else this.stop();
  }

  tick() {
    const now = this.audio.currentTime;
    let cur = null;
    for (const m of this.markers) if (m.start <= now + 0.05) cur = m;
    if (cur && cur.verse !== this.verse) this.mark(cur.verse);
  }

  /** Versetto letto: come toccarlo (selezione, resto attenuato, pannello di studio su quel versetto) e in vista. */
  mark(n) {
    const v = this.view;
    this.verse = n;
    this.marking = true; // selectVerses chiama seek: qui non deve far saltare l'audio
    try {
      v.selectVerses([n], n);
    } finally {
      this.marking = false;
    }
    this.draw();
    const el = v.mainEl.querySelector(`.lmp-verse[data-v="${n}"]`);
    if (!el) return;
    if (v.pager && v.pager.on) v.pager.layout(el);
    else if (!v.bodyEl.hasClass('is-narrow') || !v.bodyEl.hasClass('has-pane')) v.scrollIntoViewIfHidden(el); // col foglio dal basso ci pensa verseToTop
  }

  /** Versetto toccato mentre suona: l'audio salta lì. */
  seek(n) {
    if (this.marking) return;
    const m = this.audio && this.audio.src && this.markers.find((x) => x.verse === n);
    if (!m) return;
    this.audio.currentTime = m.start;
    this.mark(n);
  }

  next() {
    const v = this.view;
    const d = v.chapterData;
    const to = d && v.bible.adjacentChapter(d.book.num, d.chapter, 1);
    if (!to) return this.stop();
    this.auto = true;
    v.navigate(to);
  }

  bar() {
    if (this.el && this.el.isConnected) return;
    const el = (this.el = this.view.bodyEl.createDiv({ cls: 'lmp-audio-bar mod-raised' }));
    const btn = (icon, label, fn) => {
      const b = el.createEl('button', { cls: 'clickable-icon lmp-audio-btn', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
      return b;
    };
    this.playBtn = btn('pause', t('Pausa'), () => (this.audio.paused ? this.audio.play().catch(() => null) : this.audio.pause()));
    this.label = el.createEl('button', { cls: 'lmp-audio-label' });
    this.label.addEventListener('click', () => this.verse != null && this.mark(this.verse));
    this.rateBtn = el.createEl('button', { cls: 'lmp-audio-rate', attr: { 'aria-label': t('Velocità') } });
    this.rateBtn.addEventListener('click', () => {
      const ui = this.view.plugin.ui;
      ui.audioRate = RATES[(RATES.indexOf(ui.audioRate || 1) + 1) % RATES.length];
      this.audio.playbackRate = ui.audioRate;
      this.view.plugin.requestSave?.();
      this.draw();
    });
    btn('x', t('Chiudi'), () => this.stop());
  }

  draw() {
    if (!this.el || !this.audio) return;
    const paused = this.audio.paused;
    setIcon(this.playBtn, paused ? 'play' : 'pause');
    this.playBtn.setAttr('aria-label', paused ? t('Ascolta') : t('Pausa'));
    const d = this.view.chapterData;
    if (d && this.key) this.label.setText(this.view.bible.refLabel({ book: d.book.num, chapter: d.chapter, verse: this.verse || undefined }));
    this.rateBtn.setText(`${this.view.plugin.ui.audioRate || 1}×`);
  }

  stop() {
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.audio = null;
    this.key = '';
    this.auto = false;
    if (this.el) this.el.remove();
    this.el = null;
    this.view.updateToolbar?.();
  }
}
