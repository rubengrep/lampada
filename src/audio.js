/* Listening to the chapter, only with an extension that provides the audio (chapterAudio hook): the verse being read
 * becomes the chosen verse (like tapping it: study pane on it), tapping another one jumps there, at the end it moves to the
 * next chapter. */
import { Notice, setIcon } from 'obsidian';
import { t } from './i18n.js';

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

  /** Must be called from the tap: on iOS the audio element can be started later only if it was created inside a gesture. */
  async start() {
    if (!this.audio) {
      const a = (this.audio = new Audio());
      a.play().catch(() => null); // "unlocks" the element; without a source nothing plays
      // after stop() the element still sends events (load() resets the time): they are ignored
      const on = (ev, fn) => a.addEventListener(ev, () => a === this.audio && fn());
      on('timeupdate', () => this.tick());
      on('ended', () => this.next());
      on('play', () => this.draw());
      on('pause', () => this.draw());
    }
    this.bar();
    await this.load(this.view.primary);
  }

  /** Audio of the open chapter; from = verse to start from. */
  async load(from) {
    const v = this.view;
    const d = v.chapterData;
    if (!d || !this.audio) return;
    const key = `${d.book.num}:${d.chapter}`;
    this.label.setText(t('Loading…'));
    let info;
    try {
      info = await v.plugin.ask('chapterAudio', { book: d.book.num, chapter: d.chapter, lang: v.plugin.settings.bibleLang || 'I' });
    } catch (e) {
      info = null;
      new Notice(t('Audio not available: {msg}', { msg: e.message || e }));
    }
    if (!this.audio || !v.chapterData || `${v.chapterData.book.num}:${v.chapterData.chapter}` !== key) return; // stopped or chapter changed
    if (!info || !info.url) {
      if (info !== null || !this.key) new Notice(t('There’s no audio for this chapter.'));
      return this.stop();
    }
    this.key = key;
    this.markers = info.markers || [];
    this.verse = null;
    this.audio.src = info.url;
    this.audio.playbackRate = v.plugin.ui.audioRate || 1;
    const m = from != null && this.markers.find((x) => x.verse === from);
    if (m) this.audio.currentTime = m.start;
    this.audio.play().catch((e) => new Notice(t('Audio not available: {msg}', { msg: e.message || e })));
    this.draw();
  }

  /** After each drawn chapter: continue (end of the chapter) or stop (chapter changed by hand). */
  chapterShown() {
    const d = this.view.chapterData;
    if (!this.audio || !d) return;
    if (`${d.book.num}:${d.chapter}` === this.key) return void (this.verse = null); // redrawn: re-highlight at the next instant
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

  /** Verse being read: like tapping it (selection, rest dimmed, study pane on that verse) and in view. */
  mark(n) {
    const v = this.view;
    this.verse = n;
    this.marking = true; // selectVerses calls seek: here it must not make the audio jump
    try {
      v.selectVerses([n], n);
    } finally {
      this.marking = false;
    }
    this.draw();
    const el = v.mainEl.querySelector(`.lmp-verse[data-v="${n}"]`);
    if (!el) return;
    if (v.pager && v.pager.on) v.pager.layout(el);
    else if (!v.bodyEl.hasClass('is-narrow') || !v.bodyEl.hasClass('has-pane')) v.scrollIntoViewIfHidden(el); // with the bottom sheet verseToTop takes care of it
  }

  /** Verse tapped while playing: the audio jumps there. */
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
    this.playBtn = btn('pause', t('Pause'), () => (this.audio.paused ? this.audio.play().catch(() => null) : this.audio.pause()));
    this.label = el.createEl('button', { cls: 'lmp-audio-label' });
    this.label.addEventListener('click', () => this.verse != null && this.mark(this.verse));
    this.rateBtn = el.createEl('button', { cls: 'lmp-audio-rate', attr: { 'aria-label': t('Speed') } });
    this.rateBtn.addEventListener('click', () => {
      const ui = this.view.plugin.ui;
      ui.audioRate = RATES[(RATES.indexOf(ui.audioRate || 1) + 1) % RATES.length];
      this.audio.playbackRate = ui.audioRate;
      this.view.plugin.requestSave?.();
      this.draw();
    });
    btn('x', t('Close'), () => this.stop());
  }

  draw() {
    if (!this.el || !this.audio) return;
    const paused = this.audio.paused;
    setIcon(this.playBtn, paused ? 'play' : 'pause');
    this.playBtn.setAttr('aria-label', paused ? t('Play') : t('Pause'));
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
