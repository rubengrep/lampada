/* Novità dopo un aggiornamento: dal CHANGELOG.md del plugin, incluso in main.js come testo (niente internet).
 * Ogni plugin passa il suo: Lampada mostra solo le sue novità, un'estensione solo le proprie. */
import { Component, MarkdownRenderer, Modal } from 'obsidian';
import { t } from './lingua.js';

/** > 0 se la versione a ("x.y.z") è più nuova di b. */
function cmpVersion(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

/** Sezioni "## x.y.z — data" con from < versione <= to. Senza from: solo la to; senza from né to: tutte. */
function newsBetween(md, from, to) {
  return md
    .split(/^(?=## )/m)
    .filter((s) => {
      const m = /^## (\d+(?:\.\d+)*)/.exec(s);
      if (!m) return false;
      if (to && cmpVersion(m[1], to) > 0) return false;
      if (from) return cmpVersion(m[1], from) > 0;
      return !to || cmpVersion(m[1], to) === 0;
    })
    .join('')
    .trim();
}

/** Sezioni di all più vecchie di tutte quelle già in shown (per «Vedi gli aggiornamenti precedenti»). */
function olderNews(all, shown) {
  const vers = [...String(shown).matchAll(/^## (\d+(?:\.\d+)*)/gm)].map((m) => m[1]);
  if (!all || !vers.length) return '';
  const oldest = vers.reduce((a, b) => (cmpVersion(a, b) < 0 ? a : b));
  return all
    .split(/^(?=## )/m)
    .filter((s) => {
      const m = /^## (\d+(?:\.\d+)*)/.exec(s);
      return m && cmpVersion(m[1], oldest) < 0;
    })
    .join('')
    .trim();
}

class NewsModal extends Modal {
  /** all: il CHANGELOG intero, per mostrare a richiesta le versioni prima di quelle in md. */
  constructor(app, title, md, all = '') {
    super(app);
    this.title = title;
    this.md = md;
    this.all = all;
  }

  onOpen() {
    this.titleEl.setText(this.title);
    this.contentEl.addClass('lmp-news');
    this.comp = new Component();
    this.comp.load();
    MarkdownRenderer.render(this.app, this.md, this.contentEl, '', this.comp);
    const older = olderNews(this.all, this.md);
    if (!older) return;
    const more = this.contentEl.createEl('button', { cls: 'lmp-news-more', text: t('Vedi gli aggiornamenti precedenti') });
    more.addEventListener('click', () => {
      more.remove();
      MarkdownRenderer.render(this.app, older, this.contentEl.createDiv('lmp-news-older'), '', this.comp);
    });
  }

  onClose() {
    if (this.comp) this.comp.unload();
    this.contentEl.empty();
    if (this.onDone) this.onDone();
  }
}

/**
 * Una finestra delle novità alla volta (es. Lampada e Olio aggiornati insieme). Ogni plugin ha la sua copia di questo
 * modulo, quindi la coda sta sull'app. show(done): apre la finestra e chiama done() quando si chiude.
 */
function inTurn(app, show) {
  const prev = app.lmpNewsQueue || Promise.resolve();
  app.lmpNewsQueue = prev.catch(() => null).then(() => new Promise((done) => show(done)));
  return app.lmpNewsQueue;
}

/**
 * Una volta per versione: dopo un aggiornamento apre le novità dalla versione vista l'ultima volta (settings.seenVersion).
 * Alla prima installazione (isNew) nessuna finestra. save(): salva le impostazioni.
 */
async function newsAfterUpdate(plugin, md, title, settings, save, isNew) {
  const cur = plugin.manifest.version;
  const seen = settings.seenVersion;
  if (seen === cur) return;
  settings.seenVersion = cur;
  await save();
  if (!seen && isNew) return;
  const news = newsBetween(md, seen, cur);
  if (!news) return;
  inTurn(plugin.app, (done) => {
    const m = new NewsModal(plugin.app, title, news, md);
    m.onDone = done;
    m.open();
  });
}

export { NewsModal, cmpVersion, inTurn, newsAfterUpdate, newsBetween, olderNews };
