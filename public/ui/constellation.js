// The map of every project and agent, laid out as in Agent Canvas: it reads the places that one has saved (and never
// writes them), so both show the same map. A project it has not placed yet gets a free spot here, which is remembered.
// It moves like Agent Canvas too: drag, wheel, double click, WASD or arrows, Enter and Backspace, and it cannot be
// taken further than what there is to see.
import { t } from '../core/i18n.js';
import { state, on, select, bySalience } from '../core/store.js';
import { fetchLayout } from '../core/source.js';
import { h, panel, fit, color, kindOf, hash } from './dom.js';

const UNIT = 0.02; // Agent Canvas's world units to ours
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const STEP = 1.9, MAX_ZOOM = 8, KEY_SPEED = 320, MEMORY = 'ferrofluid.map';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const remembered = () => { try { return JSON.parse(localStorage.getItem(MEMORY)) || {}; } catch { return {}; } };

export function createConstellation(anim) {
  const canvas = h('canvas', { role: 'img', tabindex: 0, 'aria-label': t('Map of agents by project', 'Mapa de agentes por proyecto'), title: t('Drag, wheel or WASD to explore · Enter and Backspace zoom · double click zooms in (with Shift, out)', 'Arrastra, rueda o WASD para explorar · Intro y Retroceso hacen zoom · doble clic acerca (con Mayús, aleja)') });
  const meta = h('b');
  const el = panel('constel', t('CONSTELLATION', 'CONSTELACIÓN'), meta, canvas);
  let saved = {}, groups = [], box = { x0: -100, y0: -100, x1: 100, y1: 100 };
  const byId = new Map(), waves = [], kept = remembered();
  const cam = { x: 0, y: 0, z: 1 }, goal = { x: 0, y: 0, z: 1 }; // the world point in the middle, and the zoom
  let W = 0, H = 0, follow = true, hover = null, drag = null, over = false, vx = 0, vy = 0;

  /* ───── where everything goes ───── */
  const keyOf = (p) => (p.cwd ? `dir:${p.cwd}` : `solo:${p.sessions[0].id}`);
  const free = (x, y, r) => !groups.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 14);
  function layout() {
    groups = []; byId.clear();
    const list = state.projects.map((p) => {
      const key = keyOf(p), pos = saved[`pos2:${key}`], size = saved[`rt5:${key}`]?.[0];
      return { p, key, r: Math.max(13, size ? size * UNIT : 14 + 7 * Math.sqrt(p.sessions.length)), at: pos ? [pos[0] * UNIT, pos[1] * UNIT] : null };
    });
    // the ones Agent Canvas has placed go first, so the newcomers look for room around them
    let grew = false;
    for (const g of list.sort((a, b) => Boolean(b.at) - Boolean(a.at) || Boolean(kept[b.key]) - Boolean(kept[a.key]) || b.r - a.r)) {
      let at = g.at;
      if (!at && kept[g.key]) at = kept[g.key];
      if (!at) {
        at = [0, 0];
        for (let step = 0; !free(at[0], at[1], g.r); step++) at = [Math.cos(step * 0.35) * step * 1.3, Math.sin(step * 0.35) * step * 1.3];
        kept[g.key] = at; grew = true;
      }
      groups.push({ ...g, x: at[0], y: at[1], name: g.p.name, kind: g.p.kind, items: [] });
    }
    if (grew) try { localStorage.setItem(MEMORY, JSON.stringify(kept)); } catch { /* no room or not allowed: placed again next time */ }
    for (const g of groups) {
      const agents = [...g.p.sessions].sort(bySalience), dot = clamp((g.r * 0.75) / Math.sqrt(agents.length + 1), 2, 6);
      agents.forEach((s, i) => {
        const own = saved[`item5:${s.id}`], d = g.r * 0.86 * Math.sqrt((i + 0.5) / agents.length), a = i * GOLDEN + hash(g.name) * 6.28;
        const n = { id: s.id, g, parentId: s.parentId, label: s.title || s.id, kind: kindOf(s), working: s.state === 'working', r: dot,
          x: g.x + (own ? (own[0] / 1000) * g.r : Math.cos(a) * d), y: g.y + (own ? (own[1] / 1000) * g.r : Math.sin(a) * d) };
        g.items.push(n); byId.set(s.id, n);
      });
    }
    box = groups.length ? groups.reduce((b, g) => ({ x0: Math.min(b.x0, g.x - g.r), y0: Math.min(b.y0, g.y - g.r * 1.3), x1: Math.max(b.x1, g.x + g.r), y1: Math.max(b.y1, g.y + g.r) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }) : box;
  }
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
  on('event', (e) => { const n = byId.get(e.session?.id); if (n && e.type !== 'activity') waves.push({ n: n.id, t: 0 }); if (waves.length > 30) waves.shift(); });

  /* ───── camera ───── */
  const fitZoom = () => clamp(Math.min((W - 16) / (box.x1 - box.x0), (H - 16) / (box.y1 - box.y0)), 0.02, 1.6);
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

  /* ───── pointer ───── */
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function pick(mx, my) {
    let best = null, d = Infinity;
    for (const g of groups) for (const n of g.items) {
      const [x, y] = screen(n), dd = Math.hypot(x - mx, y - my);
      if (dd < Math.max(6, n.r * cam.z + 3) && dd < d) { d = dd; best = { session: n }; }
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
    if (w !== W || ht !== H) { W = w; H = ht; if (follow) { frame(); Object.assign(cam, goal); } else confine(goal); }
    if ((vx || vy) && !drag) {
      panBy(vx * dt, vy * dt);
      const k = Math.exp(-dt * 4.2); vx *= k; vy *= k;
      if (Math.hypot(vx, vy) < 8) vx = vy = 0;
    }
    const ease = 1 - Math.exp(-dt * 10);
    cam.x += (goal.x - cam.x) * ease; cam.y += (goal.y - cam.y) * ease; cam.z *= (goal.z / cam.z) ** ease;
    const z = cam.z;
    // each project is a stain of its colour, as on Agent Canvas
    for (const g of groups) {
      const [x, y] = screen(g), r = g.r * z;
      if (x + r < 0 || x - r > w || y + r < 0 || y - r > ht) continue;
      const hot = state.selection?.id === g.name || hover?.project === g;
      const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
      fill.addColorStop(0, `${color(g.kind)}38`); fill.addColorStop(0.75, `${color(g.kind)}22`); fill.addColorStop(1, `${color(g.kind)}0a`);
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.strokeStyle = hot ? '#fff' : `${color(g.kind)}66`; ctx.lineWidth = 1; ctx.stroke();
    }
    for (const g of groups) for (const n of g.items) {
      const [x, y] = screen(n);
      // a thread hangs from its parent
      const dad = n.parentId && byId.get(n.parentId);
      if (dad) { const [px, py] = screen(dad); ctx.strokeStyle = 'rgba(232,233,235,.28)'; ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo((px + x) / 2, Math.min(py, y) - 8, x, y); ctx.stroke(); }
      if (x < -20 || x > w + 20 || y < -20 || y > ht + 20) continue;
      const r = Math.max(1.6, n.r * z) * (n.working ? 1 + 0.18 * Math.sin(time * 5 + hash(n.id) * 6) : 1);
      ctx.fillStyle = color(n.kind); ctx.beginPath(); ctx.arc(x, y, Math.min(r, 14), 0, 7); ctx.fill();
      if (n.working) { ctx.strokeStyle = color(n.kind); ctx.beginPath(); ctx.arc(x, y, Math.min(r, 14) + 3, 0, 7); ctx.stroke(); }
      if (state.selection?.id === n.id || hover?.session === n) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, Math.min(r, 14) + 4, 0, 7); ctx.stroke(); }
    }
    for (let i = waves.length - 1; i >= 0; i--) {
      const s = waves[i]; s.t += dt * 0.9;
      const n = byId.get(s.n);
      if (s.t > 1 || !n) { waves.splice(i, 1); continue; }
      const [x, y] = screen(n);
      ctx.strokeStyle = color(n.kind); ctx.globalAlpha = 1 - s.t; ctx.beginPath(); ctx.arc(x, y, 4 + s.t * 22, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // names keep their size at any zoom; where two would collide, the bigger project wins
    ctx.font = '9px ui-monospace, Menlo, monospace'; ctx.textAlign = 'center';
    const taken = [];
    for (const g of [...groups].sort((a, b) => b.items.length - a.items.length)) {
      const [x, y] = screen(g), text = g.name.length > 16 ? `${g.name.slice(0, 15)}…` : g.name, tw = ctx.measureText(text).width;
      const ty = Math.max(9, y - g.r * z - 3);
      if (x < 0 || x > w || y < 0 || y > ht || taken.some((o) => Math.abs(o.x - x) < (o.w + tw) / 2 + 3 && Math.abs(o.y - ty) < 11)) continue;
      taken.push({ x, y: ty, w: tw });
      const cx = clamp(x, tw / 2 + 2, w - tw / 2 - 2);
      ctx.fillStyle = 'rgba(29,30,33,.8)'; ctx.fillRect(cx - tw / 2 - 2, ty - 8, tw + 4, 11);
      ctx.fillStyle = '#d6d9e0'; ctx.fillText(text, cx, ty);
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
    /** Keys go to the map while the pointer or the focus is on it. */
    hot: () => over || document.activeElement === canvas,
    drive(ax, ay, dt) { if (ax || ay) panBy(ax * KEY_SPEED * dt, ay * KEY_SPEED * dt); },
    /** For the tests: the zoom and whether everything is in view. */
    view: () => ({ zoom: goal.z, min: fitZoom(), x: goal.x, y: goal.y }),
  };
}
