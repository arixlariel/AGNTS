// Projects: one lane each, with its colour, how many of its agents are working and the last 90 seconds of activity.
// Each thing an agent does shakes its project's line; a diamond marks a new agent or a change of state.
import { t } from '../core/i18n.js';
import { state, on, select, findSession } from '../core/store.js';
import { h, panel, fit, color } from './dom.js';
import { asks } from './labels.js';

const SPAN = 90, RATE = 30; // seconds shown, samples per second
const LEN = SPAN * RATE, LANE = 27, LEFT = 100;
const now = () => performance.now() / 1000; // wall time, so a hidden tab does not make old marks look new
const FORCE = { spawn: 1.3, status: 1.1, compact: 1.2, activity: 0.5, exit: 0.8 };

export function createProjects(anim) {
  const canvas = h('canvas', { role: 'img', 'aria-label': t('Projects and their recent activity', 'Proyectos y su actividad reciente') });
  const meta = h('b');
  const scroller = h('div', { class: 'lanes' }, canvas);
  const axis = h('p', { class: 'axis' }, h('span', {}, t('90 s ago', 'hace 90 s')), h('span', {}, t('now', 'ahora')));
  const el = panel('projects', t('PROJECTS', 'PROYECTOS'), meta, scroller, axis);
  const lanes = new Map();
  let marks = [], acc = 0, shown = [], hits = [];

  const lane = (name) => {
    let l = lanes.get(name);
    if (!l) { l = { buf: new Float32Array(LEN), head: 0, y: 0, v: 0, p: null }; lanes.set(name, l); }
    return l;
  };
  on('change', () => {
    const names = new Set(state.projects.map((p) => p.name));
    for (const k of lanes.keys()) if (!names.has(k)) lanes.delete(k);
    for (const p of state.projects) lane(p.name).p = p;
    canvas.style.height = `${Math.max(1, lanes.size) * LANE}px`;
    meta.textContent = `${lanes.size}`;
  });
  on('event', (e) => {
    const name = e.session?.project;
    if (!name) return;
    lane(name).v += (FORCE[e.type] || 0.5) * 38 * (Math.random() < 0.5 ? -1 : 1);
    if (e.type !== 'activity') marks.push({ t: now(), name, kind: e.kind, id: e.session.id, type: e.type });
    marks = marks.filter((m) => now() - m.t < SPAN);
  });
  on('pulse', ({ project }) => lanes.forEach((l, k) => { if (!project || k === project) l.v += 70; }));

  const nameAt = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, name: shown[Math.floor((e.clientY - r.top) / LANE)] };
  };
  canvas.addEventListener('click', (e) => {
    const { x, y, name } = nameAt(e);
    const m = hits.find((k) => Math.hypot(k.x - x, k.y - y) < 9);
    if (m && findSession(m.id)) return select({ type: 'session', id: m.id });
    if (name) select(state.selection?.id === name ? null : { type: 'project', id: name });
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = lanes.get(nameAt(e).name)?.p;
    canvas.title = p ? [p.name, ...asks(p)].join(' · ') : '';
  });

  anim((dt) => {
    acc += dt * RATE;
    const steps = Math.min(8, Math.floor(acc)); acc -= Math.floor(acc);
    for (const l of lanes.values()) for (let i = 0; i < steps; i++) {
      const d = 1 / RATE;
      l.v += (-l.y * 260 - l.v * 2.4) * d + (Math.random() - 0.5) * (l.p?.working || 0) * 4; // a quiet lane is a flat line
      l.y += l.v * d;
      l.buf[l.head] = l.y; l.head = (l.head + 1) % LEN;
    }
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h: ht } = f;
    // the busiest first, then the most recently heard
    shown = [...lanes.keys()].filter((k) => lanes.get(k).p).sort((a, b) => lanes.get(b).p.working - lanes.get(a).p.working || lanes.get(b).p.lastActive - lanes.get(a).p.lastActive);
    hits = [];
    const span = w - LEFT - 8;
    ctx.strokeStyle = 'rgba(190,205,235,.07)';
    for (let s = 0; s <= SPAN; s += 10) { const x = w - 8 - (s / SPAN) * span; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ht); ctx.stroke(); }
    shown.forEach((name, i) => {
      const l = lanes.get(name), p = l.p, mid = LANE * (i + 0.5), col = color(p.kind);
      const hot = state.selection?.id === name;
      if (hot) { ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(0, LANE * i, w, LANE); }
      ctx.textAlign = 'left';
      ctx.fillStyle = col; ctx.fillRect(5, LANE * i + 5, 3, LANE - 10);
      ctx.fillStyle = hot ? '#fff' : '#d6d9e0'; ctx.font = '10px ui-monospace, Menlo, monospace';
      ctx.fillText(name.length > 14 ? `${name.slice(0, 13)}…` : name, 13, mid - 2);
      ctx.fillStyle = '#80848d'; ctx.font = '8.5px ui-monospace, Menlo, monospace';
      ctx.fillText(`${p.working}/${p.sessions.length} ${t('WORKING', p.working === 1 ? 'ACTIVO' : 'ACTIVOS')}`, 13, mid + 9);
      const amp = (v) => Math.max(-LANE * 0.45, Math.min(LANE * 0.45, v * LANE * 0.09));
      ctx.beginPath();
      const cols = Math.max(2, Math.floor(span));
      for (let px = 0; px < cols; px++) {
        const idx = (l.head + Math.floor((px / (cols - 1)) * (LEN - 1))) % LEN;
        ctx[px ? 'lineTo' : 'moveTo'](LEFT + px, mid + amp(l.buf[idx]));
      }
      const g = ctx.createLinearGradient(LEFT, 0, w, 0);
      g.addColorStop(0, `${col}00`); g.addColorStop(0.6, `${col}99`); g.addColorStop(1, col);
      ctx.strokeStyle = g; ctx.lineWidth = 1.1; ctx.stroke();
      ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(w - 8, mid + amp(l.y), 2.2, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      for (const m of marks) {
        if (m.name !== name) continue;
        const x = w - 8 - ((now() - m.t) / SPAN) * span;
        if (x < LEFT) continue;
        ctx.save(); ctx.translate(x, mid); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = m.type === 'exit' ? '#05060a' : color(m.kind); ctx.strokeStyle = color(m.kind);
        ctx.fillRect(-2.8, -2.8, 5.6, 5.6); ctx.strokeRect(-2.8, -2.8, 5.6, 5.6); ctx.restore();
        hits.push({ x, y: mid, id: m.id });
      }
    });
  });
  return el;
}
