// SCRABB: the relationship map.
import { t, tLabel } from './i18n.js';
import { SCRABB_TYPES, scrabbDate } from './scrabb-data.js';
import { ScrabbPickModal } from './scrabb-modals.js';

/** Cards within `depth` steps from `start`: path → distance; at most `max`, the nearest ones. */
function nearby(idx, start, depth, visible, max = 220) {
  const dist = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const p = queue.shift();
    if (dist.get(p) >= depth) continue;
    for (const q of (idx.rel.get(p) || new Map()).keys()) {
      const e = idx.get(q);
      if (!e || dist.has(q) || !visible(e)) continue;
      dist.set(q, dist.get(p) + 1);
      queue.push(q);
    }
  }
  if (dist.size <= max) return dist;
  return new Map([...dist].sort((a, b) => a[1] - b[1]).slice(0, max));
}

/** One step of the layout: the nodes repel each other, the links pull, everything tends to the center. */
function graphStep(nodes, edges, fixed, alpha) {
  const N = nodes.length;
  for (let i = 0; i < N; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < N; j++) {
      const b = nodes[j];
      let dx = a.x - b.x;
      let dy = a.y - b.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) {
        dx = Math.random() - 0.5;
        dy = Math.random() - 0.5;
        d2 = 0.25;
      }
      if (d2 > 160000) continue;
      const f = (2600 * alpha) / d2;
      const d = Math.sqrt(d2);
      a.vx += (dx / d) * f;
      a.vy += (dy / d) * f;
      b.vx -= (dx / d) * f;
      b.vy -= (dy / d) * f;
    }
  }
  for (const ed of edges) {
    const dx = ed.b.x - ed.a.x;
    const dy = ed.b.y - ed.a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const L = ed.a === fixed || ed.b === fixed ? 120 : 80;
    const k = ((d - L) / d) * 0.06 * alpha * (ed.strong ? 1 : 0.5);
    ed.a.vx += dx * k;
    ed.a.vy += dy * k;
    ed.b.vx -= dx * k;
    ed.b.vy -= dy * k;
  }
  for (const n of nodes) {
    n.vx -= n.x * 0.004 * alpha;
    n.vy -= n.y * 0.004 * alpha;
    n.vx *= 0.6;
    n.vy *= 0.6;
    if (n.fx != null) {
      n.x = n.fx;
      n.y = n.fy;
      n.vx = n.vy = 0;
    } else {
      n.x += Math.max(-30, Math.min(30, n.vx));
      n.y += Math.max(-30, Math.min(30, n.vy));
    }
  }
}

/** Methods of ScrabbView (scrabb-view.js). */
const graphMethods = {
  renderGraph(el) {
    const idx = this.index;
    let focus = this.state.focus && idx.get(this.state.focus);
    if (!focus) focus = idx.byName('Gesù') || idx.all(['principio'])[0] || idx.all()[0];
    if (!focus) {
      el.createDiv({ cls: 'scrabb-empty', text: t('No cards.') });
      return;
    }
    this.state.focus = focus.path;
    const hidden = new Set(this.state.hiddenTypes || []);

    this.graphBar(el, focus, hidden);

    // Nodes: breadth-first visit from the center.
    const visible = (e) => e.path === focus.path || !hidden.has(e.tipo === 'periodo' ? 'evento' : e.tipo);
    const dist = nearby(idx, focus.path, this.state.depth, visible);
    const paths = [...dist.keys()];
    const set = new Set(paths);
    const W = Math.max(el.clientWidth, 400);
    const H = Math.max(el.clientHeight - 60, 360);
    const nodes = paths.map((p, i) => {
      const a = (i / paths.length) * Math.PI * 2;
      const r = p === focus.path ? 0 : 60 + dist.get(p) * 90 + Math.random() * 30;
      return { e: idx.get(p), x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, d: dist.get(p), deg: (idx.rel.get(p) || new Map()).size };
    });
    const byPath = new Map(nodes.map((n) => [n.e.path, n]));
    const edges = [];
    for (const n of nodes) {
      for (const [q, strong] of idx.rel.get(n.e.path) || []) {
        if (set.has(q) && n.e.path < q) edges.push({ a: n, b: byPath.get(q), strong });
      }
    }
    const fixed = byPath.get(focus.path);
    fixed.fx = 0;
    fixed.fy = 0;

    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.classList.add('scrabb-graph');
    el.appendChild(svg);
    const view = { x: -W / 2, y: -H / 2, w: W, h: H };
    const setView = () => svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    setView();
    const gEdges = document.createElementNS(NS, 'g');
    const gNodes = document.createElementNS(NS, 'g');
    svg.append(gEdges, gNodes);
    for (const ed of edges) {
      ed.el = document.createElementNS(NS, 'line');
      ed.el.setAttribute('class', `scrabb-edge${ed.strong ? '' : ' is-weak'}`);
      gEdges.appendChild(ed.el);
    }
    const showAll = nodes.length <= 70;
    for (const n of nodes) {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', `scrabb-node scrabb-t-${n.e.tipo}${n === fixed ? ' is-focus' : ''}${n.e.path === this.state.sel ? ' is-selected' : ''}${showAll || n.d <= 1 ? ' has-label' : ''}`);
      g.dataset.path = n.e.path;
      const c = document.createElementNS(NS, 'circle');
      n.r = n === fixed ? 15 : 5 + Math.min(9, Math.sqrt(n.deg) * 1.8);
      c.setAttribute('r', n.r);
      const lbl = document.createElementNS(NS, 'text');
      lbl.textContent = n.e.name;
      lbl.setAttribute('y', n.r + 12);
      const title = document.createElementNS(NS, 'title');
      title.textContent = `${n.e.name} · ${tLabel(SCRABB_TYPES[n.e.tipo].label)}${scrabbDate(n.e) ? ' · ' + scrabbDate(n.e) : ''}`;
      g.append(c, lbl, title);
      gNodes.appendChild(g);
      n.el = g;
    }

    const draw = () => {
      for (const ed of edges) {
        ed.el.setAttribute('x1', ed.a.x);
        ed.el.setAttribute('y1', ed.a.y);
        ed.el.setAttribute('x2', ed.b.x);
        ed.el.setAttribute('y2', ed.b.y);
      }
      for (const n of nodes) n.el.setAttribute('transform', `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`);
    };
    let alpha = 1;
    // First layout computed right away, then a short settling animation.
    for (let i = 0; i < 120; i++) graphStep(nodes, edges, fixed, alpha);
    alpha = 0.5;
    const animate = () => {
      graphStep(nodes, edges, fixed, alpha);
      draw();
      alpha *= 0.985;
      this.sim = alpha > 0.02 ? requestAnimationFrame(animate) : null;
    };
    const kick = () => {
      alpha = Math.max(alpha, 0.3);
      if (!this.sim) this.sim = requestAnimationFrame(animate);
    };
    draw();
    this.sim = requestAnimationFrame(animate);

    this.graphGestures({ svg, gNodes, view, setView, byPath, edges, fixed, kick });
    el.createDiv({ cls: 'scrabb-graph-hint', text: t('Click: card · double-click: put in the center · drag: move · ⌘-click: open the note') });
  },

  /** Center, depth and card types to show. */
  graphBar(el, focus, hidden) {
    const bar = el.createDiv('scrabb-tl-bar');
    const f = bar.createDiv('scrabb-graph-focus');
    f.createSpan({ cls: 'scrabb-muted', text: t('Center: ') });
    this.chip(f, focus, { static: true }).addEventListener('click', () => new ScrabbPickModal(this.plugin, {}, (e) => this.openTab('mappa', e.path)).open());
    const seg = bar.createDiv('scrabb-seg scrabb-seg-small');
    for (const [d, label] of [[1, t('Nearby')], [2, t('2 levels')], [9, t('Whole network')]]) {
      const b = seg.createEl('button', { text: label });
      b.toggleClass('is-active', this.state.depth === d);
      b.addEventListener('click', () => {
        this.state.depth = d;
        this.saveState();
        this.render();
      });
    }
    const types = bar.createDiv('scrabb-graph-types');
    for (const tp of Object.keys(SCRABB_TYPES)) {
      if (tp === 'periodo') continue;
      const c = types.createEl('button', { cls: `scrabb-lane-toggle scrabb-t-${tp}` });
      c.createSpan('scrabb-dot');
      c.createSpan({ text: tLabel(SCRABB_TYPES[tp].plural) });
      c.toggleClass('is-off', hidden.has(tp));
      c.addEventListener('click', () => {
        if (hidden.has(tp)) hidden.delete(tp);
        else hidden.add(tp);
        this.state.hiddenTypes = [...hidden];
        this.render();
      });
    }
  },

  /** Drag the nodes, move and zoom the map; tap = card, double tap = put in the center. */
  graphGestures({ svg, gNodes, view, setView, byPath, edges, fixed, kick }) {
    const toSvg = (evt) => {
      const r = svg.getBoundingClientRect();
      return { x: view.x + ((evt.clientX - r.left) / r.width) * view.w, y: view.y + ((evt.clientY - r.top) / r.height) * view.h };
    };
    let dragNode = null;
    let pan = null;
    let moved = false;
    svg.addEventListener('pointerdown', (evt) => {
      const g = evt.target.closest('.scrabb-node');
      moved = false;
      svg.setPointerCapture(evt.pointerId);
      if (g) {
        dragNode = byPath.get(g.dataset.path);
        dragNode.wasFixed = dragNode.fx != null;
      } else pan = { x: evt.clientX, y: evt.clientY, vx: view.x, vy: view.y };
    });
    svg.addEventListener('pointermove', (evt) => {
      if (dragNode) {
        const p = toSvg(evt);
        if (Math.abs(p.x - dragNode.x) + Math.abs(p.y - dragNode.y) > 2) moved = true;
        dragNode.fx = p.x;
        dragNode.fy = p.y;
        kick();
      } else if (pan) {
        const r = svg.getBoundingClientRect();
        view.x = pan.vx - ((evt.clientX - pan.x) / r.width) * view.w;
        view.y = pan.vy - ((evt.clientY - pan.y) / r.height) * view.h;
        moved = true;
        setView();
      } else {
        const g = evt.target.closest('.scrabb-node');
        this.highlightGraph(gNodes, edges, g ? g.dataset.path : null);
      }
    });
    svg.addEventListener('pointerup', (evt) => {
      if (dragNode) {
        const n = dragNode;
        dragNode = null;
        if (!moved) {
          if (!n.wasFixed || n !== fixed) {
            n.fx = n.wasFixed ? n.fx : null;
            n.fy = n.wasFixed ? n.fy : null;
          }
          // Double tap/click (detected here: with pointer capture "dblclick" does not reach the node).
          const now = Date.now();
          const dbl = this.lastTap && this.lastTap.path === n.e.path && now - this.lastTap.t < 350;
          this.lastTap = { path: n.e.path, t: now };
          if (dbl) return this.openTab('mappa', n.e.path);
          if (evt.metaKey || evt.ctrlKey) this.openFile(n.e, evt);
          else this.select(n.e.path);
          gNodes.querySelectorAll('.scrabb-node').forEach((x) => x.classList.toggle('is-selected', x.dataset.path === n.e.path));
        }
      }
      pan = null;
    });
    svg.addEventListener(
      'wheel',
      (evt) => {
        evt.preventDefault();
        const p = toSvg(evt);
        const k = Math.exp(evt.deltaY * (evt.ctrlKey ? 0.01 : 0.002));
        const nw = Math.max(150, Math.min(6000, view.w * k));
        const s = nw / view.w;
        view.x = p.x - (p.x - view.x) * s;
        view.y = p.y - (p.y - view.y) * s;
        view.w = nw;
        view.h *= s;
        setView();
      },
      { passive: false }
    );
  },

  highlightGraph(gNodes, edges, path) {
    const near = new Set(path ? [path, ...(this.index.rel.get(path) || new Map()).keys()] : []);
    gNodes.querySelectorAll('.scrabb-node').forEach((g) => {
      g.classList.toggle('is-dim', !!path && !near.has(g.dataset.path));
      g.classList.toggle('is-hover', !!path && near.has(g.dataset.path));
    });
    for (const ed of edges) ed.el.classList.toggle('is-hot', !!path && (ed.a.e.path === path || ed.b.e.path === path));
  },
};

export { graphMethods, graphStep, nearby };
