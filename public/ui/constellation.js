// The constellation: every project is a metal core with its agents around it on fine threads, glowing with their colour.
// Projects keep the arrangement of the Agent Canvas map (read, never written; a project it has not placed yet gets a
// free spot, remembered here), packed to fill the panel. Zoomed out each project shows its most pressing agents; zoom
// in and the rest come out. It moves like Agent Canvas: drag, wheel, double click, arrows, Enter and
// Backspace, and it cannot be taken further than what there is to see.
import { t } from '../core/i18n.js';
import { state, on, select, bySalience } from '../core/store.js';
import { fetchLayout } from '../core/source.js';
import { h, panel, fit, color, kindOf, hash } from './dom.js';

const UNIT = 0.02; // Agent Canvas's world units to ours
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const SHOWN = 6, STEP = 1.9, MAX_ZOOM = 8, KEY_SPEED = 320, MEMORY = 'ferrofluid.map';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// spheres and glows are painted once per colour and stamped from then on
const sprites = new Map();
function sprite(col, glow) {
  const key = col + glow;
  let c = sprites.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(glow ? 32 : 21, glow ? 32 : 19, 0, 32, 32, 32);
  if (glow) { g.addColorStop(0, `${col}70`); g.addColorStop(0.45, `${col}24`); g.addColorStop(1, `${col}00`); }
  else { g.addColorStop(0, '#fff'); g.addColorStop(0.36, col); g.addColorStop(1, '#090b12'); }
  x.fillStyle = g; x.beginPath(); x.arc(32, 32, 32, 0, 7); x.fill();
  sprites.set(key, c);
  return c;
}
const remembered = () => { try { return JSON.parse(localStorage.getItem(MEMORY)) || {}; } catch { return {}; } };

export function createConstellation(anim) {
  const canvas = h('canvas', { role: 'img', tabindex: 0, 'aria-label': t('Map of agents by project', 'Mapa de agentes por proyecto'), title: t('Drag, wheel or arrows to explore · Enter and Backspace zoom · double click zooms in (with Shift, out)', 'Arrastra, rueda o flechas para explorar · Intro y Retroceso hacen zoom · doble clic acerca (con Mayús, aleja)') });
  const meta = h('b');
  const el = panel('constel', t('CONSTELLATION', 'CONSTELACIÓN'), meta, canvas);
  let last = 0, saved = {}, groups = [], box = { x0: -100, y0: -100, x1: 100, y1: 100 };
  const byId = new Map(), waves = [], kept = remembered();
  const cam = { x: 0, y: 0, z: 1 }, goal = { x: 0, y: 0, z: 1 }; // the world point in the middle, and the zoom
  let W = 0, H = 0, follow = true, hover = null, drag = null, over = false, vx = 0, vy = 0;

  /* ───── where everything goes ───── */
  const keyOf = (p) => (p.cwd ? `dir:${p.cwd}` : `solo:${p.sessions[0].id}`);
  const free = (list, x, y, r) => !list.some((o) => o.at && Math.hypot(o.at[0] - x, o.at[1] - y) < o.r + r);
  // the places of Agent Canvas, then what this browser remembers, then a spiral from the middle for the newcomers
  function places() {
    const list = state.projects.map((p) => {
      const key = keyOf(p), pos = saved[`pos2:${key}`];
      return { p, key, r: 30 + 5 * Math.sqrt(p.sessions.length), at: pos ? [pos[0] * UNIT, pos[1] * UNIT] : kept[key] ?? null };
    }).sort((a, b) => a.key.localeCompare(b.key));
    let grew = false;
    for (const g of list) {
      if (g.at) continue;
      let at = [0, 0];
      for (let step = 0; !free(list, at[0], at[1], g.r); step++) at = [Math.cos(step * 0.35) * step * 1.3, Math.sin(step * 0.35) * step * 1.3];
      g.at = kept[g.key] = at; grew = true;
    }
    if (grew) try { localStorage.setItem(MEMORY, JSON.stringify(kept)); } catch { /* no room or not allowed: placed again next time */ }
    return list;
  }
  // keeps who is left of and above whom, stretches it to the shape of the panel and pushes apart what touches
  function pack(list) {
    const aspect = W && H ? clamp(W / H, 0.4, 2.5) : 0.8;
    const area = list.reduce((n, g) => n + 4 * g.r * g.r, 0) / 0.8, bw = Math.sqrt(area * aspect), bh = area / bw;
    const range = (i) => { const v = list.map((g) => g.at[i]), lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi > lo ? (x - lo) / (hi - lo) - 0.5 : 0); };
    const nx = range(0), ny = range(1);
    for (const g of list) { g.x = nx(g.at[0]) * bw; g.y = ny(g.at[1]) * bh; }
    for (let pass = 0; pass < 80; pass++) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j], dx = b.x - a.x || 0.1, dy = b.y - a.y, d = Math.hypot(dx, dy), push = (a.r + b.r + 4 - d) / 2;
        if (push <= 0) continue;
        const ux = (dx / d) * push, uy = (dy / d) * push;
        a.x -= ux; a.y -= uy; b.x += ux; b.y += uy;
      }
      for (const g of list) { g.x = clamp(g.x, -bw / 2, bw / 2); g.y = clamp(g.y, -bh / 2, bh / 2); }
    }
    return list;
  }
  function layout() {
    byId.clear();
    groups = state.projects.length ? pack(places()) : [];
    for (const g of groups) {
      g.name = g.p.name; g.kind = g.p.kind;
      const agents = [...g.p.sessions].sort(bySalience), first = Math.min(SHOWN, agents.length), turn = hash(g.name) * 6.28;
      g.items = agents.map((s, i) => {
        const extra = i >= SHOWN, k = i - SHOWN, rest = agents.length - SHOWN;
        const n = { id: s.id, g, extra, label: s.title || s.id, kind: kindOf(s), working: s.state === 'working',
          a: extra ? turn + k * GOLDEN : turn + (i / first) * Math.PI * 2 + (hash(s.id) - 0.5) * 0.5,
          d: g.r * (extra ? 0.3 + 0.66 * Math.sqrt((k + 0.5) / rest) : 0.62 + 0.2 * hash(s.id)), x: 0, y: 0 };
        byId.set(s.id, n);
        return n;
      });
    }
    box = groups.length ? groups.reduce((b, g) => ({ x0: Math.min(b.x0, g.x - g.r), y0: Math.min(b.y0, g.y - g.r), x1: Math.max(b.x1, g.x + g.r), y1: Math.max(b.y1, g.y + g.r) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }) : box;
    orbit(last);
  }
  // those at work circle their core; the rest only breathe
  function orbit(time) {
    last = time;
    for (const g of groups) for (const n of g.items) {
      const a = n.a + (n.working ? time * 0.22 : Math.sin(time * 0.5 + n.a * 3) * 0.06);
      n.x = g.x + Math.cos(a) * n.d; n.y = g.y + Math.sin(a) * n.d;
    }
  }
  /** 0 while only the pressing ones show, 1 when zoomed in enough to see them all. */
  const detail = () => clamp((cam.z / fitZoom() - 1.25) / 0.5, 0, 1);
  function sync() {
    meta.textContent = `${state.sessions.length} ${t(state.sessions.length === 1 ? 'AGENT' : 'AGENTS', state.sessions.length === 1 ? 'AGENTE' : 'AGENTES')}`;
    layout();
    if (follow) frame(); // once you have moved the map, it stays where you left it
  }
  const reload = async () => {
    const next = state.mode === 'demo' ? null : await fetchLayout();
    if (next) { saved = next; sync(); }
  };
  on('change', sync);
  on('mode', () => { saved = {}; follow = true; reload(); });
  setInterval(() => { if (!document.hidden) reload(); }, 20_000);
  reload();
  on('event', (e) => { const n = byId.get(e.session?.id); if (n) waves.push({ n: n.id, t: 0 }); if (waves.length > 30) waves.shift(); });

  /* ───── camera ───── */
  const fitZoom = () => clamp(Math.min((W - 4) / (box.x1 - box.x0), (H - 14) / (box.y1 - box.y0)), 0.02, 1.6);
  // zoomed all the way out you see everything and nothing else; closer in, the view stays within those same edges
  function confine(to) {
    const min = fitZoom();
    to.z = clamp(to.z, min, Math.max(min, MAX_ZOOM));
    const room = (axis, size) => {
      const mid = (box[`${axis}0`] + box[`${axis}1`]) / 2, slack = Math.max(0, size / min / 2 - size / to.z / 2);
      to[axis] = clamp(to[axis], mid - slack, mid + slack);
    };
    room('x', W); room('y', H);
  }
  function frame() {
    if (!W) return;
    Object.assign(goal, { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, z: fitZoom() });
  }
  function fitAll() { follow = true; vx = vy = 0; frame(); }
  const screen = (n) => [W / 2 + (n.x - cam.x) * cam.z, H / 2 + (n.y - cam.y) * cam.z];
  function zoom(factor, mx = W / 2, my = H / 2) {
    const z = clamp(goal.z * factor, fitZoom(), MAX_ZOOM);
    // what is under (mx, my) stays under it
    goal.x += (mx - W / 2) * (1 / goal.z - 1 / z);
    goal.y += (my - H / 2) * (1 / goal.z - 1 / z);
    goal.z = z; follow = z <= fitZoom() * 1.001;
    confine(goal);
  }
  function panBy(dx, dy) {
    goal.x -= dx / cam.z; goal.y -= dy / cam.z; follow = false;
    confine(goal);
    cam.x = goal.x; cam.y = goal.y;
  }

  const size = () => ({ core: clamp(11 * Math.sqrt(cam.z), 8.5, 18), agent: clamp(6.5 * Math.sqrt(cam.z), 4.4, 10) });

  /* ───── pointer ───── */
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function pick(mx, my) {
    let best = null, d = Infinity;
    const all = detail() > 0.5;
    for (const g of groups) for (const n of g.items) {
      if (n.extra && !all) continue;
      const [x, y] = screen(n), dd = Math.hypot(x - mx, y - my);
      if (dd < size().agent + 4 && dd < d) { d = dd; best = { session: n }; }
    }
    if (best) return best;
    const g = groups.find((o) => { const [x, y] = screen(o); return Math.hypot(x - mx, y - my) < o.r * cam.z; });
    return g ? { project: g } : null;
  }
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, at: performance.now(), moved: false }; vx = vy = 0; });
  canvas.addEventListener('pointermove', (e) => {
    over = true;
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, at = performance.now(), dt = Math.max(8, at - drag.at) / 1000;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      panBy(dx, dy);
      vx = (dx / dt) * 0.5 + vx * 0.5; vy = (dy / dt) * 0.5 + vy * 0.5;
      drag = { x: e.clientX, y: e.clientY, at, moved: true };
      canvas.style.cursor = 'grabbing';
      return;
    }
    hover = pick(...local(e));
    canvas.style.cursor = hover ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointerup', (e) => {
    const was = drag;
    drag = null;
    if (!was) return;
    if (was.moved) { if (performance.now() - was.at > 90) vx = vy = 0; return; } // only a flick keeps going
    vx = vy = 0;
    const hit = pick(...local(e));
    if (hit?.session) select({ type: 'session', id: hit.session.id });
    else if (hit?.project) select({ type: 'project', id: hit.project.name });
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerenter', () => { over = true; });
  canvas.addEventListener('pointerleave', () => { over = false; hover = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-clamp(e.deltaY, -240, 240) * (e.ctrlKey ? 0.01 : 0.0016)), ...local(e)); }, { passive: false });
  canvas.addEventListener('dblclick', (e) => zoom(e.shiftKey ? 1 / STEP : STEP, ...local(e)));

  anim((dt, time) => {
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h: ht } = f;
    if (w !== W || ht !== H) { W = w; H = ht; layout(); if (follow) { frame(); Object.assign(cam, goal); } else confine(goal); }
    if ((vx || vy) && !drag) {
      panBy(vx * dt, vy * dt);
      const k = Math.exp(-dt * 4.2); vx *= k; vy *= k;
      if (Math.hypot(vx, vy) < 8) vx = vy = 0;
    }
    const ease = 1 - Math.exp(-dt * 10);
    cam.x += (goal.x - cam.x) * ease; cam.y += (goal.y - cam.y) * ease; cam.z *= (goal.z / cam.z) ** ease;
    orbit(time);
    const z = cam.z, more = detail(), rad = size(), seen = (n) => !n.extra || more > 0;
    const stamp = (img, x, y, r) => ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
    const out = (x, y, m) => x < -m || x > w + m || y < -m || y > ht + m;
    // glows first, so they lie under every thread and sphere
    for (const g of groups) {
      const [x, y] = screen(g), r = Math.max(rad.core * 3.4, g.r * z * 1.15);
      if (!out(x, y, r)) stamp(sprite(color(g.kind), true), x, y, r);
      for (const n of g.items) {
        if (!seen(n)) continue;
        const [ax, ay] = screen(n);
        ctx.globalAlpha = n.extra ? more : 1;
        if (!out(ax, ay, 30)) stamp(sprite(color(n.kind), true), ax, ay, rad.agent * 3.2);
      }
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 1;
    for (const g of groups) {
      const [cx, cy] = screen(g);
      for (const n of g.items) {
        if (!seen(n)) continue;
        const [x, y] = screen(n), thread = ctx.createLinearGradient(cx, cy, x, y);
        thread.addColorStop(0, 'rgba(190,205,235,.12)'); thread.addColorStop(1, `${color(n.kind)}aa`);
        ctx.globalAlpha = n.extra ? more * 0.7 : 1;
        ctx.strokeStyle = thread; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    for (const g of groups) {
      for (const n of g.items) {
        if (!seen(n)) continue;
        const [x, y] = screen(n);
        if (out(x, y, 20)) continue;
        const r = rad.agent * (n.working ? 1 + 0.16 * Math.sin(time * 5 + hash(n.id) * 6) : 1);
        ctx.globalAlpha = n.extra ? more : 1;
        stamp(sprite(color(n.kind)), x, y, r);
        if (state.selection?.id === n.id || hover?.session === n) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r + 3.5, 0, 7); ctx.stroke(); }
      }
      ctx.globalAlpha = 1;
      const [x, y] = screen(g);
      if (out(x, y, 30)) continue;
      stamp(sprite(color(g.kind)), x, y, rad.core);
      if (state.selection?.id === g.name || hover?.project === g) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, rad.core + 4, 0, 7); ctx.stroke(); }
    }
    // each event runs along its thread as a spark
    ctx.globalCompositeOperation = 'lighter';
    for (let i = waves.length - 1; i >= 0; i--) {
      const s = waves[i]; s.t += dt * 1.6;
      const n = byId.get(s.n);
      if (s.t > 1 || !n) { waves.splice(i, 1); continue; }
      const u = s.back ? 1 - s.t : s.t, [x1, y1] = screen(n.g), [x2, y2] = screen(n), x = x1 + (x2 - x1) * u, y = y1 + (y2 - y1) * u;
      stamp(sprite(color(n.kind), true), x, y, 11);
      stamp(sprite(color(n.kind)), x, y, 2.6);
    }
    ctx.globalCompositeOperation = 'source-over';
    // names keep their size at any zoom; where two would collide, the bigger project wins
    ctx.font = '9px ui-monospace, Menlo, monospace'; ctx.textAlign = 'center';
    const taken = [];
    for (const g of [...groups].sort((a, b) => b.items.length - a.items.length)) {
      const [x, y] = screen(g), hidden = more < 0.5 ? Math.max(0, g.items.length - SHOWN) : 0;
      const text = `${g.name.length > 14 ? `${g.name.slice(0, 13)}…` : g.name}${hidden ? ` +${hidden}` : ''}`.toUpperCase(), tw = ctx.measureText(text).width;
      const ty = y + Math.max(rad.core + 11, g.r * z * 0.9 + 9);
      if (x < 0 || x > w || y < 0 || y > ht || taken.some((o) => Math.abs(o.x - x) < (o.w + tw) / 2 + 3 && Math.abs(o.y - ty) < 11)) continue;
      taken.push({ x, y: ty, w: tw });
      const cx = clamp(x, tw / 2 + 2, w - tw / 2 - 2), cy = Math.min(ht - 3, ty);
      ctx.fillStyle = 'rgba(29,30,33,.72)'; ctx.fillRect(cx - tw / 2 - 2, cy - 8, tw + 4, 11);
      ctx.fillStyle = '#c3c8d4'; ctx.fillText(text, cx, cy);
    }
    if (hover?.session) {
      const [x, y] = screen(hover.session);
      ctx.font = '10px ui-monospace, Menlo, monospace';
      const text = hover.session.label.slice(0, 34), tw = ctx.measureText(text).width + 12;
      const bx = clamp(x - tw / 2, 4, w - tw - 4), by = y > 30 ? y - 26 : y + 10;
      ctx.fillStyle = '#05060af0'; ctx.fillRect(bx, by, tw, 16);
      ctx.fillStyle = '#eef2fb'; ctx.textAlign = 'left'; ctx.fillText(text, bx + 6, by + 11.5);
    }
  });

  return {
    el,
    fitAll,
    zoom,
    /** Zoom keys go to the map while the pointer or the focus is on it. */
    hot: () => over || document.activeElement === canvas,
    drive(ax, ay, dt) { if (ax || ay) panBy(ax * KEY_SPEED * dt, ay * KEY_SPEED * dt); },
    /** For the tests: the zoom and whether everything is in view. */
    view: () => ({ zoom: goal.z, min: fitZoom(), x: goal.x, y: goal.y }),
  };
}
