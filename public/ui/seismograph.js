// Seismograph + timeline: one lane per project, each event excites a damped oscillator on its trace.
import { t } from '../core/i18n.js';
import { state, on, select, findSession } from '../core/store.js';
import { h, panel, fit, color, hash } from './dom.js';

const SPAN = 90, RATE = 30; // seconds shown, samples per second
const LEN = SPAN * RATE;
const now = () => performance.now() / 1000; // wall time, so a hidden tab does not make old marks look new
const FORCE = { spawn: 1.3, status: 1.1, compact: 1.2, activity: 0.5, exit: 0.8 };

export function createSeismograph(anim) {
  const canvas = h('canvas', { role: 'img', 'aria-label': t('Activity timeline per project', 'Actividad de cada proyecto en el tiempo') });
  const meta = h('b', {}, t('LAST 90 SECONDS', 'ÚLTIMOS 90 SEGUNDOS'));
  canvas.title = t('One line per project: it jumps each time one of its agents does something. A diamond marks a new agent or a change of state', 'Una línea por proyecto: salta cada vez que uno de sus agentes hace algo. Un rombo marca un agente nuevo o un cambio de estado');
  const scroller = h('div', { class: 'lanes' }, canvas);
  const axis = h('p', { class: 'note axis' }, h('span', {}, t('90 s ago', 'hace 90 s')), h('span', {}, t('now', 'ahora')));
  const el = panel('seismo', t('SEISMOGRAPH', 'SISMÓGRAFO'), meta, scroller, axis);
  const lanes = new Map();
  let marks = [], acc = 0, shown = [];

  const lane = (name) => {
    let l = lanes.get(name);
    if (!l) { l = { buf: new Float32Array(LEN), head: 0, y: 0, v: 0, kind: 'idle', working: 0, seed: hash(name) }; lanes.set(name, l); }
    return l;
  };
  on('change', () => {
    const names = new Set(state.projects.map((p) => p.name));
    for (const k of lanes.keys()) if (!names.has(k)) lanes.delete(k);
    for (const p of state.projects) Object.assign(lane(p.name), { kind: p.kind, working: p.working, last: p.lastActive });
    canvas.style.height = `${Math.max(1, lanes.size) * 22}px`;
  });
  on('event', (e) => {
    const name = e.session?.project;
    if (!name) return;
    const l = lane(name);
    l.v += (FORCE[e.type] || 0.5) * 38 * (Math.random() < 0.5 ? -1 : 1);
    if (e.type !== 'activity') marks.push({ t: now(), name, kind: e.kind, id: e.session.id, type: e.type });
    marks = marks.filter((m) => now() - m.t < SPAN);
  });
  on('pulse', ({ project }) => lanes.forEach((l, k) => { if (!project || k === project) l.v += 70; }));

  let hits = [];
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const m = hits.find((k) => Math.hypot(k.x - x, k.y - y) < 9);
    if (m && findSession(m.id)) return select({ type: 'session', id: m.id });
    const name = shown[Math.floor((y / r.height) * shown.length)];
    if (name) select({ type: 'project', id: name });
  });

  anim((dt) => {
    acc += dt * RATE;
    const steps = Math.min(8, Math.floor(acc)); acc -= Math.floor(acc);
    for (const l of lanes.values()) for (let i = 0; i < steps; i++) {
      const d = 1 / RATE;
      l.v += (-l.y * 260 - l.v * 2.4) * d + (Math.random() - 0.5) * l.working * 4; // a quiet lane is a flat line
      l.y += l.v * d;
      l.buf[l.head] = l.y; l.head = (l.head + 1) % LEN;
    }
    const f = fit(canvas);
    if (!f) return;
    // every project has a lane, the busiest and most recently heard first
    const { ctx, w, h: ht } = f;
    const names = [...lanes.keys()].sort((a, b) => lanes.get(b).working - lanes.get(a).working || lanes.get(b).last - lanes.get(a).last);
    hits = [];
    shown = names;
    if (!names.length) return;
    const left = 92, lh = ht / names.length, span = w - left - 8;
    ctx.strokeStyle = 'rgba(190,205,235,.07)';
    for (let s = 0; s <= SPAN; s += 10) { const x = w - 8 - (s / SPAN) * span; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ht); ctx.stroke(); }
    names.forEach((name, i) => {
      const l = lanes.get(name), mid = lh * (i + 0.5), col = color(l.kind);
      const hot = state.selection?.id === name;
      if (hot) { ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(0, lh * i, w, lh); }
      ctx.fillStyle = hot ? '#fff' : '#9aa4bb'; ctx.font = '9px "SF Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText(name.toUpperCase().slice(0, 14), 9, mid + 3);
      ctx.beginPath();
      const cols = Math.max(2, Math.floor(span));
      for (let px = 0; px < cols; px++) {
        const idx = (l.head + Math.floor((px / (cols - 1)) * (LEN - 1))) % LEN;
        const y = mid + Math.max(-lh * 0.75, Math.min(lh * 0.75, l.buf[idx] * lh * 0.09));
        ctx[px ? 'lineTo' : 'moveTo'](left + px, y);
      }
      const g = ctx.createLinearGradient(left, 0, w, 0);
      g.addColorStop(0, `${col}00`); g.addColorStop(0.6, `${col}99`); g.addColorStop(1, col);
      ctx.strokeStyle = g; ctx.lineWidth = 1.1; ctx.stroke();
      ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(w - 8, mid + Math.max(-lh * 0.75, Math.min(lh * 0.75, l.y * lh * 0.09)), 2.2, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      for (const m of marks) {
        if (m.name !== name) continue;
        const x = w - 8 - ((now() - m.t) / SPAN) * span;
        if (x < left) continue;
        ctx.save(); ctx.translate(x, mid); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = m.type === 'exit' ? '#05060a' : color(m.kind); ctx.strokeStyle = color(m.kind);
        ctx.fillRect(-2.8, -2.8, 5.6, 5.6); ctx.strokeRect(-2.8, -2.8, 5.6, 5.6); ctx.restore();
        hits.push({ x, y: mid, id: m.id });
      }
    });
  });
  return el;
}
