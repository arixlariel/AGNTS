// Floating 3D labels pinned to stage.anchors(), de-overlapped, with leader lines.
import { t, kindName } from '../core/i18n.js';
import { state, on, select, findProject } from '../core/store.js';
import { h, s, color } from './dom.js';

// what needs you first, then who is busy
export const needs = (p) => [p.counts.waiting && `${p.counts.waiting} ${t('WAITING', p.counts.waiting > 1 ? 'ESPERAN' : 'ESPERA')}`, p.counts.fault && `${p.counts.fault} ${t('FAULT', 'FALLO')}${p.counts.fault > 1 ? 'S' : ''}`, `${p.working}/${p.sessions.length} ${t('WORKING', 'ACTIVOS')}`].filter(Boolean).join(' · ');

export function createLabels(stage, host) {
  const svg = s('svg');
  const layer = h('div', { class: 'labels' }, svg);
  host.append(layer);
  const tags = new Map();

  function make(name) {
    const title = h('strong'), sub = h('span'), pips = h('div', { class: 'pips' });
    const btn = h('button', { class: 'tag', type: 'button', onclick: () => select({ type: 'project', id: name }) }, title, sub, pips);
    const path = s('path'), dot = s('circle', { r: 3 });
    layer.append(btn); svg.append(path, dot);
    return { btn, title, sub, pips, path, dot, x: null, y: null, sig: '' };
  }
  function frame(dt) {
    const anchors = stage.anchors?.() || [];
    const H = host.clientHeight;
    // keep tags out from under the open inspector
    const drawer = host.querySelector('.inspector:not(.off)');
    const W = host.clientWidth - (drawer && host.clientWidth > 700 ? drawer.offsetWidth + 12 : 0);
    const seen = new Set(), placed = [];
    for (const a of [...anchors].sort((p, q) => p.y - q.y)) {
      seen.add(a.name);
      let t = tags.get(a.name);
      if (!t) { t = make(a.name); tags.set(a.name, t); }
      const vis = a.visible !== false && a.x > -40 && a.x < W + 20 && a.y > -40 && a.y < H + 40;
      t.btn.style.display = t.path.style.display = t.dot.style.display = vis ? '' : 'none';
      if (!vis) continue;
      const p = findProject(a.name), kind = p?.kind || a.kind || 'idle';
      const sig = `${kind}|${p?.working}|${p?.sessions.length}|${state.selection?.id}|${p && Object.values(p.counts)}`;
      if (sig !== t.sig) {
        t.sig = sig;
        for (const e of [t.btn, t.path, t.dot]) e.style.setProperty('--c', color(kind));
        t.title.textContent = a.name;
        t.sub.textContent = p ? needs(p) : kindName(kind).toUpperCase();
        t.pips.replaceChildren(...(p ? Object.entries(p.counts).flatMap(([k, n]) => Array.from({ length: Math.min(n, 8) }, () => h('i', { style: `--c:${color(k)}` }))) : []));
        t.btn.classList.toggle('sel', state.selection?.id === a.name);
      }
      const bw = t.btn.offsetWidth, bh = t.btn.offsetHeight;
      // the anchor already floats above its basin, so the tag sits right on it, centred
      let x = Math.max(14, Math.min(W - bw - 14, a.x - bw / 2)), y = Math.max(14, Math.min(H - bh - 30, a.y - bh - 10));
      // on collision: step aside first, only then drop below
      for (const r of placed) if (x < r.x + r.w + 6 && x + bw + 6 > r.x && y < r.y + r.h + 6 && y + bh + 6 > r.y) {
        const nx = a.x < r.x + r.w / 2 ? r.x - bw - 7 : r.x + r.w + 7;
        if (nx >= 14 && nx <= W - bw - 14) x = nx; else y = r.y + r.h + 7;
      }
      placed.push({ x, y, w: bw, h: bh });
      const k = t.x == null ? 1 : 1 - Math.exp(-dt * 14);
      t.x = t.x == null ? x : t.x + (x - t.x) * k; t.y = t.y == null ? y : t.y + (y - t.y) * k;
      t.btn.style.transform = `translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px)`;
      const ex = Math.max(t.x + 10, Math.min(t.x + bw - 10, a.x));
      t.path.setAttribute('d', `M ${a.x} ${a.y} L ${ex} ${t.y + (t.y + bh / 2 < a.y ? bh : 0)}`);
      t.dot.setAttribute('cx', a.x); t.dot.setAttribute('cy', a.y);
    }
    for (const [k, t] of tags) if (!seen.has(k)) { t.btn.remove(); t.path.remove(); t.dot.remove(); tags.delete(k); }
  }
  on('select', () => tags.forEach((t) => { t.sig = ''; }));
  return frame;
}
