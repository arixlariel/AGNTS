// Agent constellation: force-directed map, projects as cores, agents orbiting, sparks on activity.
import { t } from '../core/i18n.js';
import { state, on, select, bySalience } from '../core/store.js';
import { h, panel, fit, color, kindOf, hash } from './dom.js';

const PER_PROJECT = 5;

export function createConstellation(anim) {
  const canvas = h('canvas', { role: 'img', 'aria-label': t('Map of agents by project', 'Mapa de agentes por proyecto') });
  const meta = h('b', {}, t('TOPOLOGY', 'MAPA'));
  const el = panel('constel', t('CONSTELLATION', 'CONSTELACIÓN'), meta, canvas);
  const nodes = new Map();
  const sparks = [];
  let hover = null, W = 300, H = 200;

  function sync() {
    const live = new Set();
    state.projects.forEach((p, i) => {
      const a = (i / state.projects.length) * Math.PI * 2 - Math.PI / 2;
      const key = `p:${p.name}`;
      live.add(key);
      let c = nodes.get(key);
      if (!c) { c = { key, x: Math.cos(a) * 60, y: Math.sin(a) * 45, vx: 0, vy: 0, core: true }; nodes.set(key, c); }
      Object.assign(c, { ax: Math.cos(a), ay: Math.sin(a), label: p.name, kind: p.kind, id: p.name });
      for (const x of [...p.sessions].sort(bySalience).slice(0, PER_PROJECT)) {
        live.add(x.id);
        let n = nodes.get(x.id);
        if (!n) { const r = hash(x.id) * 6.28; n = { key: x.id, x: c.x + Math.cos(r) * 14, y: c.y + Math.sin(r) * 14, vx: 0, vy: 0, born: 1 }; nodes.set(x.id, n); }
        Object.assign(n, { parent: c, kind: kindOf(x), label: x.title || x.id, id: x.id, working: x.state === 'working' });
      }
    });
    for (const k of nodes.keys()) if (!live.has(k)) nodes.delete(k);
    const drawn = nodes.size - state.projects.length;
    meta.textContent = drawn < state.sessions.length ? `${drawn} ${t('OF', 'DE')} ${state.sessions.length}` : `${drawn} ${t('AGENTS', 'AGENTES')}`;
  }
  on('change', sync);
  on('event', (e) => { const n = nodes.get(e.session?.id); if (n?.parent) sparks.push({ n, t: 0, back: e.type !== 'spawn' }); if (sparks.length > 40) sparks.shift(); });

  const pos = (n) => [W / 2 + n.x, H / 2 + n.y];
  const pick = (e) => {
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = null, d = 14;
    for (const n of nodes.values()) { const [x, y] = pos(n); const dd = Math.hypot(x - mx, y - my); if (dd < d) { d = dd; best = n; } }
    return best;
  };
  canvas.addEventListener('pointermove', (e) => { hover = pick(e); canvas.style.cursor = hover ? 'pointer' : 'crosshair'; });
  canvas.addEventListener('pointerleave', () => { hover = null; });
  canvas.addEventListener('click', (e) => { const n = pick(e); select(n ? { type: n.core ? 'project' : 'session', id: n.id } : null); });

  anim((dt, t) => {
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h: ht } = f; W = w; H = ht;
    const all = [...nodes.values()];
    for (const a of all) {
      let fx = 0, fy = 0;
      for (const b of all) {
        if (a === b) continue;
        const dx = a.x - b.x, dy = a.y - b.y, d2 = Math.max(30, dx * dx + dy * dy);
        const q = (a.core && b.core ? 5200 : 420) / d2;
        fx += dx * q * 0.6; fy += dy * q * 0.6;
      }
      if (a.core) { fx += (a.ax * w * 0.3 - a.x) * 4; fy += (a.ay * ht * 0.28 - a.y) * 4; }
      else if (a.parent) {
        const dx = a.parent.x - a.x, dy = a.parent.y - a.y, d = Math.hypot(dx, dy) || 1;
        fx += (dx / d) * (d - 34) * 9 - (dy / d) * (a.working ? 26 : 5);
        fy += (dy / d) * (d - 34) * 9 + (dx / d) * (a.working ? 26 : 5);
      }
      a.vx = (a.vx + fx * dt) * Math.exp(-dt * 3.4); a.vy = (a.vy + fy * dt) * Math.exp(-dt * 3.4);
    }
    for (const a of all) {
      a.x = Math.max(-w / 2 + 10, Math.min(w / 2 - 10, a.x + a.vx * dt));
      a.y = Math.max(-ht / 2 + 12, Math.min(ht / 2 - 14, a.y + a.vy * dt));
    }
    ctx.lineWidth = 1;
    for (const n of all) {
      if (!n.parent) continue;
      const [x1, y1] = pos(n.parent), [x2, y2] = pos(n);
      const g = ctx.createLinearGradient(x1, y1, x2, y2);
      g.addColorStop(0, 'rgba(190,205,235,.08)'); g.addColorStop(1, `${color(n.kind)}99`);
      ctx.strokeStyle = g; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.t += dt * 1.6;
      if (s.t > 1 || !s.n.parent) { sparks.splice(i, 1); continue; }
      const u = s.back ? 1 - s.t : s.t;
      const [x1, y1] = pos(s.n.parent), [x2, y2] = pos(s.n);
      ctx.fillStyle = color(s.n.kind); ctx.shadowColor = color(s.n.kind); ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, 2.4, 0, 7); ctx.fill();
    }
    ctx.shadowBlur = 0; ctx.globalCompositeOperation = 'source-over';
    for (const n of all) {
      const [x, y] = pos(n), col = color(n.kind);
      const sel = state.selection?.id === n.id;
      n.born = Math.max(0, (n.born || 0) - dt);
      const r = n.core ? 8.5 : 4.4 + (n.working ? Math.sin(t * 5 + hash(n.key) * 6) * 0.7 : 0);
      const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
      halo.addColorStop(0, `${col}55`); halo.addColorStop(1, `${col}00`);
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y, r * 4, 0, 7); ctx.fill();
      const ball = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
      ball.addColorStop(0, '#fff'); ball.addColorStop(0.35, col); ball.addColorStop(1, '#090b12');
      ctx.fillStyle = ball; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      if (sel || n === hover || n.born > 0) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r + 4 + n.born * 14, 0, 7); ctx.stroke(); }
      if (n.core) { ctx.fillStyle = '#9aa4bb'; ctx.font = '9px "SF Mono", monospace'; ctx.textAlign = 'center'; ctx.fillText(n.label.toUpperCase().slice(0, 14), x, y + 21); }
    }
    if (hover && !hover.core) {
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
