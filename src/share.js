import { Modal, Notice } from 'obsidian';
import { pubLang } from './constants.js';
import { t } from './i18n.js';
import { qrPath } from './qr.js';
import { verseCode } from './text.js';

/* ------------------------------------------------------------------ */
/* Share: a jw.org link, also as a QR code to show to others             */
/* ------------------------------------------------------------------ */

const FINDER = 'https://www.jw.org/finder';
const NS = 'http://www.w3.org/2000/svg';

/** Link of a chapter or of some verses (the last one in `to`). */
function bibleUrl(settings, { book, chapter, verse, to }) {
  const a = verseCode(book, chapter, verse || 1);
  const b = verse ? to || verse : 999;
  return `${FINDER}?srcid=share&wtlocale=${pubLang(settings)}&prefer=lang&bible=${a}${b !== (verse || 1) ? `-${verseCode(book, chapter, b)}` : ''}&pub=nwt`;
}

/** Link of a document, at a paragraph. */
const docUrl = (settings, doc, par) => `${FINDER}?srcid=share&wtlocale=${pubLang(settings)}&prefer=lang&docid=${doc}${par ? `&par=${par}` : ''}`;

class ShareModal extends Modal {
  constructor(app, title, url) {
    super(app);
    this.title = title;
    this.url = url;
  }

  onOpen() {
    const { contentEl, url, title } = this;
    this.modalEl.addClass('lmp-share');
    this.titleEl.setText(title);
    const { size, d } = qrPath(url);
    const box = contentEl.createDiv('lmp-share-qr');
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('QR code of the link'));
    svg.setAttribute('shape-rendering', 'crispEdges');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    box.append(svg);
    contentEl.createDiv({ cls: 'lmp-share-hint', text: t('Point a phone’s camera at it to open the link.') });
    contentEl.createDiv({ cls: 'lmp-share-url', text: url });
    const row = contentEl.createDiv('lmp-share-row');
    row.createEl('button', { cls: 'mod-cta', text: t('Copy link') }).addEventListener('click', async () => {
      await navigator.clipboard.writeText(url);
      new Notice(t('Link copied'));
      this.close();
    });
    if (navigator.share) row.createEl('button', { text: t('Share…') }).addEventListener('click', () => navigator.share({ title, url }).catch((e) => e.name !== 'AbortError' && new Notice(e.message)));
  }

  onClose() {
    this.contentEl.empty();
  }
}

export { ShareModal, bibleUrl, docUrl };
