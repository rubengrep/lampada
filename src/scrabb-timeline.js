// SCRABB: the timeline.
import { setIcon } from 'obsidian';
import { t, tLabel } from './i18n.js';
import { SCRABB_ERAS, SCRABB_LANES, scrabbDate } from './scrabb-data.js';

/** Methods of ScrabbView (scrabb-view.js). */
const timelineMethods = {
  laneOf(e) {
    if (e.corsia) return e.corsia;
    if (e.tipo === 'evento' || e.tipo === 'periodo') return 'Eventi';
    if (e.tipo === 'persona') return 'Personaggi';
    return 'Altro';
  },

  renderTimeline(el) {
    const all = this.index.all();
    const dated = all.filter((e) => e.anno != null);
    const future = all.filter((e) => e.anno == null && /futur/i.test(String(e.data || '')));
    const hidden = new Set(this.state.hidden);

    const bar = el.createDiv('scrabb-tl-bar');
    const zoom = (f) => this.zoomTimeline(f);
    const zb = (icon, label, fn) => {
      const b = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('click', fn);
    };
    zb('zoom-out', t('Zoom out'), () => zoom(1 / 1.6));
    zb('zoom-in', t('Zoom in'), () => zoom(1.6));
    zb('maximize-2', t('Show all'), () => {
      this.state.ppy = 0;
      this.saveState();
      this.render();
    });
    const eras = bar.createDiv('scrabb-tl-eras');
    for (const [label, y] of SCRABB_ERAS) {
      const b = eras.createEl('button', { cls: 'scrabb-era', text: tLabel(label) });
      b.addEventListener('click', () => this.scrollTimelineToYear(y, true));
    }

    const lanesPresent = [...new Set(dated.map((e) => this.laneOf(e)))];
    lanesPresent.sort((a, b) => (SCRABB_LANES.indexOf(a) + 1 || 99) - (SCRABB_LANES.indexOf(b) + 1 || 99));
    const toggles = el.createDiv('scrabb-tl-lanes');
    for (const lane of lanesPresent) {
      const c = toggles.createEl('button', { cls: 'scrabb-lane-toggle', text: tLabel(lane) });
      c.toggleClass('is-off', hidden.has(lane));
      c.addEventListener('click', () => {
        if (hidden.has(lane)) hidden.delete(lane);
        else hidden.add(lane);
        this.state.hidden = [...hidden];
        this.saveState();
        this.render();
      });
    }

    const scroller = el.createDiv('scrabb-tl');
    this.tlScroller = scroller;
    if (!dated.length) {
      scroller.createDiv({ cls: 'scrabb-empty', text: t('No cards with a date. Open a person or an event and tap “Edit”.') });
      return;
    }
    const minY = Math.floor((Math.min(...dated.map((e) => e.anno)) - 80) / 100) * 100;
    const ancientMax = Math.max(...dated.filter((e) => e.anno < 1000).map((e) => e.fine ?? e.anno), 100) + 40;
    const modern = dated.filter((e) => e.anno >= 1000);
    const modernStart = modern.length ? Math.floor((Math.min(...modern.map((e) => e.anno)) - 20) / 10) * 10 : null;
    const modernEnd = modern.length ? Math.max(...modern.map((e) => e.fine ?? e.anno)) + 40 : null;
    const GAP = 70;
    const PAD = 24;
    const width = Math.max(scroller.clientWidth || this.mainEl.clientWidth || 800, 400);
    const span = ancientMax - minY + (modern.length ? modernEnd - modernStart : 0);
    const fit = (width - PAD * 2 - (modern.length ? GAP : 0) - (future.length ? 120 : 0)) / span;
    const ppy = this.state.ppy || fit;
    this.tlPpy = ppy;
    this.tlFit = fit;
    const x = (y) => {
      if (y <= ancientMax || !modern.length) return PAD + (Math.min(y, ancientMax) - minY) * ppy;
      return PAD + (ancientMax - minY) * ppy + GAP + (Math.max(y, modernStart) - modernStart) * ppy;
    };
    const xInv = (px) => {
      const a = PAD + (ancientMax - minY) * ppy;
      if (px <= a || !modern.length) return (px - PAD) / ppy + minY;
      return Math.max(modernStart, (px - a - GAP) / ppy + modernStart);
    };
    this.tlX = x;
    this.tlXInv = xInv;
    const endX = modern.length ? x(modernEnd) : x(ancientMax);
    const totalW = endX + (future.length ? 140 : 0) + PAD;
    const canvas = scroller.createDiv('scrabb-tl-canvas');
    canvas.style.width = `${totalW}px`;

    // Year axis
    const axis = canvas.createDiv('scrabb-tl-axis');
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => s * ppy >= 70) || 1000;
    const tick = (y) => {
      const tk = axis.createDiv('scrabb-tl-tick');
      tk.style.left = `${x(y)}px`;
      tk.setText(y === 0 ? '' : y < 0 ? `${-y}` : t('{n} C.E.', { n: y }));
    };
    for (let y = Math.ceil(minY / step) * step; y <= ancientMax; y += step) if (y !== 0) tick(y);
    if (modern.length) {
      const brk = axis.createDiv('scrabb-tl-break');
      brk.style.left = `${x(ancientMax) + 4}px`;
      brk.style.width = `${GAP - 8}px`;
      brk.setText('⋯');
      const mStep = Math.max(step, 10);
      const mTicks = [];
      for (let y = Math.ceil(modernStart / mStep) * mStep; y <= modernEnd; y += mStep) mTicks.push(y);
      if (!mTicks.length) modern.forEach((e) => mTicks.push(e.anno));
      [...new Set(mTicks)].forEach(tick);
    }
    const ad = axis.createDiv('scrabb-tl-era-mark');
    ad.style.left = `${x(0)}px`;
    ad.setText(t('B.C.E. | C.E.'));
    if (future.length) {
      const f = axis.createDiv('scrabb-tl-tick scrabb-tl-future');
      f.style.left = `${endX + 40}px`;
      f.setText(t('Future'));
    }

    const ROW = 26;
    for (const lane of lanesPresent) {
      if (hidden.has(lane)) continue;
      const items = dated.filter((e) => this.laneOf(e) === lane).sort((a, b) => a.anno - b.anno || (b.fine ?? b.anno) - (a.fine ?? a.anno));
      if (lane === 'Eventi') items.push(...future);
      const laneEl = canvas.createDiv('scrabb-tl-lane');
      laneEl.createDiv({ cls: 'scrabb-tl-lane-label', text: tLabel(lane) });
      const rowsEnd = [];
      const area = laneEl.createDiv('scrabb-tl-items');
      for (const e of items) {
        const isFuture = e.anno == null;
        const x0 = isFuture ? endX + 40 : x(e.anno);
        const x1 = isFuture ? x0 : x(e.fine ?? e.anno);
        const barW = Math.max(x1 - x0, 0);
        const textW = e.name.length * 6.6 + 18;
        const occupied = Math.max(barW, textW) + 6;
        let row = rowsEnd.findIndex((end) => end <= x0);
        if (row < 0) {
          row = rowsEnd.length;
          rowsEnd.push(0);
        }
        rowsEnd[row] = x0 + occupied;
        const it = area.createDiv({ cls: `scrabb-tl-item scrabb-t-${e.tipo}`, attr: { 'data-path': e.path, 'aria-label': `${e.name} · ${scrabbDate(e) || e.data || ''}` } });
        if (e.path === this.state.sel) it.addClass('is-selected');
        if (e.approx) it.addClass('is-approx');
        it.style.left = `${x0}px`;
        it.style.top = `${row * ROW}px`;
        if (barW >= 4) {
          const b = it.createDiv('scrabb-tl-bar-fill');
          b.style.width = `${barW}px`;
        } else it.createDiv('scrabb-tl-point');
        it.createSpan({ cls: 'scrabb-tl-label', text: e.name });
        it.addEventListener('click', (evt) => (evt.metaKey || evt.ctrlKey ? this.openFile(e, evt) : this.select(e.path)));
      }
      area.style.height = `${Math.max(1, rowsEnd.length) * ROW + 6}px`;
    }

    const undated = all.filter((e) => e.anno == null && !future.includes(e) && ['persona', 'evento', 'periodo'].includes(e.tipo));
    if (undated.length) {
      const u = el.createDiv('scrabb-tl-undated');
      u.createSpan({ cls: 'scrabb-muted', text: t('No date ({n}): ', { n: undated.length }) });
      for (const e of undated.slice(0, 40)) this.chip(u, e);
    }

    // Zoom with pinch / ctrl+wheel, keeping the year under the pointer fixed.
    scroller.addEventListener(
      'wheel',
      (evt) => {
        if (!evt.ctrlKey && !evt.metaKey) return;
        evt.preventDefault();
        const rect = scroller.getBoundingClientRect();
        this.zoomTimeline(Math.exp(-evt.deltaY * 0.012), evt.clientX - rect.left);
      },
      { passive: false }
    );
    // Dragging with the mouse to scroll.
    scroller.addEventListener('pointerdown', (evt) => {
      if (evt.pointerType !== 'mouse' || evt.button !== 0 || evt.target.closest('.scrabb-tl-item')) return;
      this.tlDrag = { el: scroller, x: evt.clientX, y: evt.clientY, l: scroller.scrollLeft, t: scroller.scrollTop };
      scroller.addClass('is-dragging');
    });

    if (this.tlCenterYear != null) {
      const y = this.tlCenterYear;
      this.tlCenterYear = null;
      window.requestAnimationFrame(() => this.scrollTimelineToYear(y, false, this.tlCenterAt));
    } else if (this.tlScrollLeft != null) {
      const l = this.tlScrollLeft;
      window.requestAnimationFrame(() => (scroller.scrollLeft = l));
    }
    scroller.addEventListener('scroll', () => (this.tlScrollLeft = scroller.scrollLeft));
  },

  zoomTimeline(factor, anchorPx) {
    const sc = this.tlScroller;
    if (!sc || !this.tlXInv) return;
    const at = anchorPx ?? sc.clientWidth / 2;
    this.tlCenterYear = this.tlXInv(sc.scrollLeft + at);
    this.tlCenterAt = at;
    this.state.ppy = Math.max(this.tlFit, Math.min(60, (this.tlPpy || this.tlFit) * factor));
    this.saveState();
    if (!this.zoomRaf) {
      this.zoomRaf = window.requestAnimationFrame(() => {
        this.zoomRaf = null;
        this.render();
      });
    }
  },

  scrollTimelineToYear(y, smooth, at) {
    const sc = this.tlScroller;
    if (!sc || !this.tlX) return;
    const left = this.tlX(y) - (at ?? sc.clientWidth / 2);
    sc.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'auto' });
  },

  scrollTimelineTo(e) {
    if (!e || e.anno == null) return;
    window.requestAnimationFrame(() => {
      if (this.tlPpy && this.tlPpy < 1.5) {
        this.state.ppy = 3;
        this.tlCenterYear = e.anno;
        this.render();
      } else this.scrollTimelineToYear(e.anno, true);
      const it = this.mainEl.querySelector(`.scrabb-tl-item[data-path="${CSS.escape(e.path)}"]`);
      if (it) it.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  },
};

export { timelineMethods };
