/* What's new after an update: from the plugin's CHANGELOG.md, included in main.js as text (no internet).
 * Each plugin passes its own: Lampada shows only its own news, an extension only its own. */
import { Component, MarkdownRenderer, Modal } from 'obsidian';
import { t } from './i18n.js';

/** > 0 if version a ("x.y.z") is newer than b. */
function cmpVersion(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

/** Sections "## x.y.z — date" with from < version <= to. Without from: only to; without from or to: all. */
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

/** Sections of all older than all those already in shown (for «See earlier updates»). */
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
  /** all: the whole CHANGELOG, to show on request the versions before those in md. */
  constructor(app, title, md, all = '') {
    super(app);
    this.parts = [{ title, md, all }];
  }

  onOpen() {
    this.contentEl.addClass('lmp-news');
    this.comp = new Component();
    this.comp.load();
    this.draw();
  }

  /** Another plugin's news in the same window, even if it is already open. */
  addPart(part) {
    this.parts.push(part);
    if (this.comp) this.draw();
  }

  draw() {
    const many = this.parts.length > 1;
    this.titleEl.setText(many ? t('What\'s new') : this.parts[0].title);
    this.contentEl.empty();
    for (const { title, md, all } of this.parts) {
      const box = this.contentEl.createDiv('lmp-news-part');
      if (many) box.createEl('h1', { text: title });
      MarkdownRenderer.render(this.app, md, box.createDiv(), '', this.comp);
      const older = olderNews(all, md);
      if (!older) continue;
      const more = box.createEl('button', { cls: 'lmp-news-more', text: t('See earlier updates') });
      more.addEventListener('click', () => {
        more.remove();
        MarkdownRenderer.render(this.app, older, box.createDiv('lmp-news-older'), '', this.comp);
      });
    }
  }

  onClose() {
    if (this.comp) this.comp.unload();
    this.comp = null;
    this.contentEl.empty();
    if (this.onDone) this.onDone();
  }
}

/**
 * A single window even when several plugins are updated together: the first waits a moment for the others, and whoever arrives
 * with the window open is added at the bottom. Each plugin has its own copy of this module, so the state lives on the app.
 */
function showTogether(app, part, wait = 1500, make = (p) => new NewsModal(app, p.title, p.md, p.all)) {
  const s = (app.lmpNews = app.lmpNews || { modal: null });
  if (s.modal) return s.modal.addPart(part);
  s.modal = make(part);
  s.modal.onDone = () => (s.modal = null);
  setTimeout(() => s.modal.open(), wait);
}

/**
 * Once per version: after an update it opens the news from the version seen last time (settings.seenVersion).
 * On first installation (isNew) no window. save(): saves the settings.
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
  showTogether(plugin.app, { title, md: news, all: md });
}

export { NewsModal, cmpVersion, newsAfterUpdate, newsBetween, olderNews, showTogether };
