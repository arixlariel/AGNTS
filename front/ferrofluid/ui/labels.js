// Callouts in the concept's manner: a dot on the pool, an elbow leader and two underlined lines of mono type.
// Spheres that wait for a person also get a red targeting reticle.
import { state, on, select, findProject } from '../core/store.js';
import { h, s, color, reduced } from './dom.js';
import { t as tr, kindName } from '../core/i18n.js';

// what needs you first, then who is busy
/** What a project is asking for, most urgent first. */
export const asks = (p) => [p.counts.waiting && `${p.counts.waiting} ${tr('WAITING', p.counts.waiting > 1 ? 'ESPERAN' : 'ESPERA')}`, p.counts.quota && `${p.counts.quota} ${tr('QUOTA', 'CUOTA')}`, p.counts.fault && `${p.counts.fault} ${p.counts.fault > 1 ? tr('ERRORS', 'ERRORES') : 'ERROR'}`].filter(Boolean);
// the label's first line already says the project's own state: the second one only adds what else there is
export const needs = (p) => [...asks({ counts: { ...p.counts, [p.kind]: 0 } }), `${p.working}/${p.sessions.length} ${tr('WORKING', p.working === 1 ? 'ACTIVO' : 'ACTIVOS')}`].join(' · ');

export function createLabels(stage, host) {
  const svg = s('svg');
  const layer = h('div', { class: 'labels' }, svg);
  host.append(layer);
  const tags = new Map(), sights = new Map();

  function make(name) {
    const title = h('strong'), sub = h('span');
    const btn = h('button', { class: 'tag', type: 'button', onclick: () => select({ type: 'project', id: name }) }, title, sub);
    const path = s('path'), dot = s('circle', { r: 3.5 });
    layer.append(btn); svg.append(path, dot);
    return { btn, title, sub, path, dot, x: null, y: null, sig: '' };
  }
  function sight(id) {
    const frame = s('g', { class: 'sight' }), lines = s('path'), brackets = s('path');
    frame.append(lines, brackets); svg.append(frame);
    const title = h('strong', {}, tr('WAITING FOR YOU', 'TE ESPERA')), sub = h('span');
    const btn = h('button', { class: 'tag sight-tag', type: 'button', onclick: () => select({ type: 'session', id }) }, title, sub);
    const lead = s('path', { class: 'lead' }); layer.append(btn); svg.append(lead);
    return { frame, lines, brackets, btn, sub, lead };
  }

  function frame(dt) {
    // keep callouts out from under the open inspector
    const drawer = host.querySelector('.inspector:not(.off)');
    const W = host.clientWidth - (drawer && host.clientWidth > 700 ? drawer.offsetWidth + 12 : 0), H = host.clientHeight;
    const inside = (v, max) => Math.max(10, Math.min(max, v));
    const placed = [];
    const clear = (x, y, w, ht) => { // step down past whatever already sits there
      // looked at from the top down, so that stepping past one cannot land on another already looked at
      for (const r of [...placed].sort((p, q) => p.y - q.y)) if (x < r.x + r.w + 8 && x + w + 8 > r.x && y < r.y + r.h + 6 && y + ht + 6 > r.y) y = r.y + r.h + 8;
      placed.push({ x, y, w, h: ht });
      return y;
    };
    const glide = reduced ? 1 : 1 - Math.exp(-dt * 14);

    const locked = new Set();
    for (const [rank, m] of stage.marks().entries()) {
      locked.add(m.id);
      let g = sights.get(m.id);
      if (!g) { g = sight(m.id); sights.set(m.id, g); }
      const show = m.visible && m.x < W;
      g.frame.style.display = g.btn.style.display = g.lead.style.display = show ? '' : 'none';
      if (!show) continue;
      const { x, y } = m, r = m.r * 1.55, c = r * 0.42, far = r * 1.9;
      g.brackets.setAttribute('d', [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => `M ${x + i * r} ${y + j * (r - c)} V ${y + j * r} H ${x + i * (r - c)}`).join(' '));
      g.lines.setAttribute('d', `M ${x - far} ${y} H ${x - m.r * 1.15} M ${x + m.r * 1.15} ${y} H ${x + far} M ${x} ${y - far} V ${y - m.r * 1.15} M ${x} ${y + m.r * 1.15} V ${y + far}`);
      // one callout is enough: the rest wear the brackets alone
      g.btn.style.display = g.lead.style.display = rank ? 'none' : '';
      if (rank) continue;
      if (g.sub.textContent !== m.title) g.sub.textContent = m.title;
      const bw = g.btn.offsetWidth, bh = g.btn.offsetHeight;
      const lx = inside(x + r + 26, W - bw - 10), ly = clear(lx, inside(y - r - bh - 14, H - bh - 10), bw, bh);
      g.btn.style.transform = `translate(${lx.toFixed(1)}px,${ly.toFixed(1)}px)`;
      g.lead.setAttribute('d', `M ${x + r} ${y - r} L ${lx} ${ly + bh}`);
    }
    for (const [k, g] of sights) if (!locked.has(k)) { g.btn.remove(); g.frame.remove(); g.lead.remove(); sights.delete(k); }

    const seen = new Set();
    for (const a of stage.anchors()) {
      seen.add(a.name);
      let t = tags.get(a.name);
      if (!t) { t = make(a.name); tags.set(a.name, t); }
      const vis = a.visible && a.x < W;
      t.btn.style.display = t.path.style.display = t.dot.style.display = vis ? '' : 'none';
      if (!vis) continue;
      const p = findProject(a.name), kind = p?.kind || a.kind;
      const sig = `${kind}|${a.tone}|${p?.working}|${p?.sessions.length}|${state.selection?.id}|${p && Object.values(p.counts)}`;
      if (sig !== t.sig) {
        t.sig = sig;
        for (const e of [t.btn, t.path, t.dot]) { e.style.setProperty('--c', color(kind)); e.classList.toggle('ink', a.tone === 'ink'); }
        t.title.textContent = `${a.name}: ${kindName(kind)}`;
        t.sub.textContent = p ? needs(p) : '';
        t.btn.classList.toggle('sel', state.selection?.id === a.name);
      }
      const bw = t.btn.offsetWidth, bh = t.btn.offsetHeight;
      const x = inside(a.lx, W - bw - 10), y = clear(x, inside(a.ly, H - bh - 10), bw, bh);
      const k = t.x == null ? 1 : glide;
      t.x = t.x == null ? x : t.x + (x - t.x) * k; t.y = t.y == null ? y : t.y + (y - t.y) * k;
      t.btn.style.transform = `translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px)`;
      // leader: from the underline, at whichever end is nearer the dot
      const near = a.x < t.x + bw / 2 ? t.x : t.x + bw;
      t.path.setAttribute('d', `M ${a.x} ${a.y} L ${near} ${t.y + bh}`);
      t.dot.setAttribute('cx', a.x); t.dot.setAttribute('cy', a.y);
    }
    for (const [k, t] of tags) if (!seen.has(k)) { t.btn.remove(); t.path.remove(); t.dot.remove(); tags.delete(k); }
  }
  on('select', () => tags.forEach((t) => { t.sig = ''; }));
  return frame;
}
