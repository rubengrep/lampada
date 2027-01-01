import { debounce, setIcon } from 'obsidian';
import { t } from './i18n.js';
import { norm } from './text.js';

/* ------------------------------------------------------------------ */
/* Find in this page: the open chapter or document (Ctrl/Cmd+F)         */
/* ------------------------------------------------------------------ */

const SKIP = '.lmp-num, .lmp-fn, .lmp-ref-mark, .lmp-note-mark, button, textarea, svg';
const BLOCK = '.lmp-verse, [data-pid], p, li, h1, h2, h3, h4, h5, h6, td, figcaption, blockquote';

/** Letters of a text, without accents, each with its place in the text: { n, at }. */
function letters(text) {
  let n = '';
  const at = [];
  let k = 0;
  for (const c of text) {
    const x = c === '\u00a0' ? ' ' : c === '’' ? "'" : norm(c);
    for (let i = 0; i < x.length; i++) at.push(k);
    n += x;
    k += c.length;
  }
  return { n, at };
}

/** Places of q in the text nodes of `root`, as ranges (also across bold, links and highlights, never from one block to the next). */
function findRanges(root, q) {
  const want = letters(q.trim().replace(/\s+/g, ' ')).n;
  if (!want) return [];
  const doc = root.ownerDocument;
  const walk = doc.createTreeWalker(root, 4 /* text */, { acceptNode: (x) => (x.parentElement.closest(SKIP) ? 2 : 1) });
  const parts = [];
  let all = '';
  let last = null;
  for (let x = walk.nextNode(); x; x = walk.nextNode()) {
    const block = x.parentElement.closest(BLOCK);
    if (block !== last && all) all += '\n';
    last = block;
    const l = letters(x.data);
    parts.push({ x, from: all.length, at: l.at });
    all += l.n;
  }
  const out = [];
  const place = (i) => {
    let lo = 0;
    let hi = parts.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (parts[m].from <= i) lo = m;
      else hi = m - 1;
    }
    return [parts[lo].x, parts[lo].at[i - parts[lo].from]];
  };
  for (let i = all.indexOf(want); i !== -1; i = all.indexOf(want, i + want.length)) {
    const r = doc.createRange();
    r.setStart(...place(i));
    const [x, end] = place(i + want.length - 1);
    r.setEnd(x, end + (x.data.codePointAt(end) > 0xffff ? 2 : 1));
    if (r.getClientRects().length) out.push(r); // not in closed or hidden parts
  }
  return out;
}

/** The bar above the page. One per view: opening it again selects the text. */
class FindBar {
  constructor(view) {
    this.view = view;
    this.ranges = [];
    this.at = 0;
    const el = (this.el = view.bodyEl.createDiv({ cls: 'lmp-find', attr: { role: 'search' } }));
    this.input = el.createEl('input', { type: 'search', attr: { placeholder: t('Find in this page'), 'aria-label': t('Find in this page') } });
    this.count = el.createSpan({ cls: 'lmp-find-count', attr: { role: 'status' } });
    const btn = (icon, label, fn) => {
      const b = el.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
    };
    btn('chevron-up', t('Previous result'), () => this.step(-1));
    btn('chevron-down', t('Next result'), () => this.step(1));
    btn('x', t('Close'), () => this.close());
    const later = debounce(() => this.run(), 150, true);
    this.input.addEventListener('input', later);
    this.input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') this.step(e.shiftKey ? -1 : 1);
      else if (e.key === 'Escape') this.close();
      else return void e.stopPropagation(); // arrows move in the text, not to another chapter
      e.preventDefault();
      e.stopPropagation();
    });
    // The page is drawn again (another chapter, side-by-side language): search there, without moving.
    this.observer = new MutationObserver(debounce(() => this.run(false), 300, true));
    this.observer.observe(view.mainEl, { childList: true, subtree: true });
    view.register(() => this.close());
  }

  open(text) {
    if (text) this.input.value = text;
    this.input.focus();
    this.input.select();
    this.run();
  }

  paint() {
    const w = this.el.ownerDocument.defaultView;
    if (!w || !w.CSS || !w.CSS.highlights || !w.Highlight) return; // without it the page still moves to the result
    w.CSS.highlights.delete('lmp-find');
    w.CSS.highlights.delete('lmp-find-now');
    if (!this.ranges.length) return;
    w.CSS.highlights.set('lmp-find', new w.Highlight(...this.ranges));
    w.CSS.highlights.set('lmp-find-now', Object.assign(new w.Highlight(this.ranges[this.at]), { priority: 1 }));
  }

  run(move = true) {
    if (!this.el.isConnected) return;
    const root = this.view.pager.o.content();
    this.ranges = root ? findRanges(root, this.input.value) : [];
    this.at = 0;
    if (move && root) {
      // from where you are reading onwards
      const here = this.view.pager.anchorEl();
      const i = here ? this.ranges.findIndex((r) => here.contains(r.startContainer) || here.compareDocumentPosition(r.startContainer) & 4) : 0;
      this.at = Math.max(0, i);
    }
    this.show(move);
  }

  step(d) {
    if (!this.ranges.length) return;
    this.at = (this.at + d + this.ranges.length) % this.ranges.length;
    this.show(true);
  }

  show(move) {
    const n = this.ranges.length;
    this.count.setText(this.input.value.trim() ? (n ? `${this.at + 1}/${n}` : t('No results')) : '');
    this.paint();
    if (move && n) this.view.pager.revealRange(this.ranges[this.at]);
  }

  close() {
    if (!this.el.isConnected && !this.ranges.length) return;
    this.observer.disconnect();
    this.ranges = [];
    this.paint();
    this.el.remove();
    if (this.view.findBar === this) this.view.findBar = null;
  }
}

/** Opens the bar in a view with pages (Bible, Library); false if there is no chapter or document open. */
function findInPage(view, text) {
  if (!view || !view.pager || !view.pager.o.content()) return false;
  if (!view.findBar) view.findBar = new FindBar(view);
  view.findBar.open(text);
  return true;
}

export { findInPage, findRanges, letters };
