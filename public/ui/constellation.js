// Agent constellation: every project with all its agents around it, on a map that can be dragged and zoomed.
// The layout is computed, not simulated, so nothing drifts or piles up against the edges however many there are.
import { t } from '../core/i18n.js';
import { state, on, select, bySalience } from '../core/store.js';
import { h, panel, fit, color, kindOf, hash } from './dom.js';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const MIN_ZOOM = 0.25, MAX_ZOOM = 4;

export function createConstellation(anim) {
  const canvas = h('canvas', { role: 'img', tabindex: 0, 'aria-label': t('Map of agents by project', 'Mapa de agentes por proyecto'), title: t('Drag to move, wheel or + and - to zoom, double click to see it all', 'Arrastra para moverte, rueda o + y - para acercar, doble clic para verlo entero') });
  const meta = h('b');
  const el = panel('constel', t('CONSTELLATION', 'CONSTELACIÓN'), meta, canvas);
  let nodes = [], cores = [], box = { x0: 0, y0: 0, x1: 1, y1: 1 };
  const byId = new Map(), sparks = [];
  const view = { k: 1, x: 0, y: 0 };
  let W = 0, H = 0, sig = '', touched = false, hover = null, drag = null;

  // Projects are placed biggest first, each on the first free spot of a spiral that leaves from the middle.
  function layout() {
    const placed = [], tall = H && W ? Math.min(1.8, Math.max(0.6, H / W)) : 1.2;
    nodes = []; cores = []; byId.clear();
    for (const p of [...state.projects].sort((a, b) => b.sessions.length - a.sessions.length || a.name.localeCompare(b.name))) {
      const agents = [...p.sessions].sort(bySalience);
      const ring = (i) => 17 + 7 * Math.sqrt(i);
      const radius = ring(agents.length) + 8;
      let x = 0, y = 0;
      for (let step = 0; placed.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + radius + 6); step++) {
        const a = step * 0.35, d = step * 1.1;
        x = Math.cos(a) * d; y = Math.sin(a) * d * tall;
      }
      placed.push({ x, y, r: radius });
      const core = { x, y, r: 8, reach: radius, core: true, id: p.name, label: p.name, kind: p.kind };
      cores.push(core); nodes.push(core);
      agents.forEach((s, i) => {
        const a = i * GOLDEN + hash(p.name) * 6.28;
        const n = { x: x + Math.cos(a) * ring(i), y: y + Math.sin(a) * ring(i), r: 3.6, parent: core, id: s.id, label: s.title || s.id, kind: kindOf(s), working: s.state === 'working' };
        nodes.push(n); byId.set(s.id, n);
      });
    }
    box = placed.reduce((b, o) => ({ x0: Math.min(b.x0, o.x - o.r), y0: Math.min(b.y0, o.y - o.r), x1: Math.max(b.x1, o.x + o.r), y1: Math.max(b.y1, o.y + o.r + 8) }), { x0: 0, y0: 0, x1: 1, y1: 1 });
  }
  function fitAll() {
    view.k = Math.max(MIN_ZOOM, Math.min(1.4, (W - 12) / (box.x1 - box.x0), (H - 24) / (box.y1 - box.y0)));
    view.x = -((box.x0 + box.x1) / 2) * view.k;
    view.y = -((box.y0 + box.y1) / 2) * view.k - 4;
    touched = false;
  }
  function sync(force = false) {
    const next = JSON.stringify(state.projects.map((p) => [p.name, p.kind, p.sessions.map((s) => `${s.id}${kindOf(s)}${s.state}`).sort()]));
    meta.textContent = `${state.sessions.length} ${t('AGENTS', 'AGENTES')}`;
    if (next === sig && !force) return;
    sig = next;
    layout();
    if (!touched) fitAll(); // once you have moved the map, it stays where you left it
  }
  on('change', () => sync());
  on('mode', () => { touched = false; });
  on('event', (e) => { const n = byId.get(e.session?.id); if (n) sparks.push({ n, t: 0, back: e.type !== 'spawn' }); if (sparks.length > 40) sparks.shift(); });

  const pos = (n) => [W / 2 + view.x + n.x * view.k, H / 2 + view.y + n.y * view.k];
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pick = (mx, my) => {
    let best = null, d = Infinity;
    for (const n of nodes) {
      const [x, y] = pos(n), dd = Math.hypot(x - mx, y - my);
      if (dd < Math.max(7, n.r * view.k + 3) && dd < d) { d = dd; best = n; }
    }
    return best;
  };
  // zoom keeping what is under (mx, my) where it is
  function zoom(factor, mx = W / 2, my = H / 2) {
    const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.k * factor)), f = k / view.k;
    view.x = mx - W / 2 - (mx - W / 2 - view.x) * f;
    view.y = my - H / 2 - (my - H / 2 - view.y) * f;
    view.k = k; touched = true;
  }
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, moved: false }; });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      view.x += dx; view.y += dy; touched = true;
      drag = { x: e.clientX, y: e.clientY, moved: true };
      canvas.style.cursor = 'grabbing';
      return;
    }
    hover = pick(...local(e));
    canvas.style.cursor = hover ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointerup', (e) => {
    const click = drag && !drag.moved;
    drag = null;
    const n = click && pick(...local(e));
    if (n) select({ type: n.core ? 'project' : 'session', id: n.id });
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => { hover = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), ...local(e)); }, { passive: false });
  canvas.addEventListener('dblclick', fitAll);
  canvas.addEventListener('keydown', (e) => {
    const pan = { ArrowLeft: [24, 0], ArrowRight: [-24, 0], ArrowUp: [0, 24], ArrowDown: [0, -24] }[e.key];
    if (pan) { view.x += pan[0]; view.y += pan[1]; touched = true; }
    else if (e.key === '+' || e.key === '=') zoom(1.25);
    else if (e.key === '-') zoom(0.8);
    else if (e.key === '0') fitAll();
    else return;
    e.preventDefault(); e.stopPropagation();
  });

  anim((dt, time) => {
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h: ht } = f;
    if (w !== W || ht !== H) { W = w; H = ht; sync(true); }
    const k = view.k;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.35;
    for (const n of nodes) {
      if (!n.parent) continue;
      const [x1, y1] = pos(n.parent), [x2, y2] = pos(n);
      ctx.strokeStyle = color(n.kind); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const n of nodes) {
      const [x, y] = pos(n);
      const r = Math.max(n.core ? 3.5 : 1.8, n.r * k) * (n.working ? 1 + 0.18 * Math.sin(time * 5 + hash(n.id) * 6) : 1);
      if (x < -20 || x > w + 20 || y < -20 || y > ht + 20) continue;
      ctx.fillStyle = color(n.kind); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      // a small glint keeps the beads looking like metal without washing the colour out
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.25, 0, 7); ctx.fill();
      if (n.working) { ctx.strokeStyle = color(n.kind); ctx.beginPath(); ctx.arc(x, y, r + 3, 0, 7); ctx.stroke(); }
      if (state.selection?.id === n.id || n === hover) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 7); ctx.stroke(); }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.t += dt * 1.6;
      const n = byId.get(s.n.id);
      if (s.t > 1 || !n) { sparks.splice(i, 1); continue; }
      const u = s.back ? 1 - s.t : s.t, [x1, y1] = pos(n.parent), [x2, y2] = pos(n);
      ctx.fillStyle = color(n.kind); ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, 2.2, 0, 7); ctx.fill();
    }
    // names keep their size at any zoom; where two would collide, the bigger project wins
    ctx.font = '9px "SF Mono", monospace'; ctx.textAlign = 'center';
    const taken = [];
    for (const c of cores) {
      const [x, y] = pos(c), text = c.label.toUpperCase().slice(0, 14), tw = ctx.measureText(text).width;
      const tx = x, ty = y + Math.max(14, c.reach * k * 0.8);
      if (x < 0 || x > w || y < 0 || y > ht || taken.some((o) => Math.abs(o.x - tx) < (o.w + tw) / 2 + 3 && Math.abs(o.y - ty) < 11)) continue;
      taken.push({ x: tx, y: ty, w: tw });
      const cx = Math.max(tw / 2 + 2, Math.min(w - tw / 2 - 2, tx)), cy = Math.min(ht - 4, ty);
      ctx.fillStyle = 'rgba(29,30,33,.82)'; ctx.fillRect(cx - tw / 2 - 2, cy - 8, tw + 4, 11);
      ctx.fillStyle = '#c3c8d4'; ctx.fillText(text, cx, cy);
    }
    if (hover) {
      const [x, y] = pos(hover);
      ctx.font = '10px "SF Mono", monospace';
      const text = hover.label.slice(0, 34), tw = ctx.measureText(text).width + 12;
      const bx = Math.max(4, Math.min(w - tw - 4, x - tw / 2)), by = y > 30 ? y - 26 : y + 10;
      ctx.fillStyle = '#05060af0'; ctx.fillRect(bx, by, tw, 16);
      ctx.fillStyle = '#eef2fb'; ctx.textAlign = 'left'; ctx.fillText(text, bx + 6, by + 11.5);
    }
  });
  return el;
}
