import { MAX_ZOOM, clampCameraViewport, computeCanvasBounds, computeFitZoom, flightPath } from './cluster-layout.js';
import { clamp, lerp, sstep } from './math-art.js';

const STEP = 1.9;
const DOUBLE = 320;
const KEY_SPEED = 760;
const PAN = { w: [0, 1], a: [1, 0], s: [0, -1], d: [-1, 0], arrowup: [0, 1], arrowleft: [1, 0], arrowdown: [0, -1], arrowright: [-1, 0] };

export function createCamera(canvas, { bounds, reach, wake, onHover, onTap, held, pace }) {
  const cam = { x: 0, y: 0, z: 0.8, tx: 0, ty: 0, tz: 0.8 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let W = 1, H = 1;
  let goal = null;
  let aim = null;
  let flight = null;
  let vx = 0, vy = 0, friction = 4.2;

  let area = null;
  function measure() {
    const wide = W > 700, rim = wide ? 60 : 53, panel = document.querySelector('#dock > :not(.hidden):not(.leaving)');
    const left = wide ? 44 : 20, right = wide && panel ? 376 : left;
    const sheet = !wide && panel && panel.offsetParent !== null ? panel.getBoundingClientRect().top : H;
    const top = sheet < H ? 28 : rim, bottom = sheet < H ? H - sheet + 14 : rim;
    const vw = Math.max(120, W - left - right), vh = Math.max(120, H - top - bottom);
    return { vw, vh, cx: left + vw / 2, cy: top + vh / 2, seen: [wide && panel ? W - 368 : W, sheet] };
  }
  const free = () => (area ||= measure());
  const minZoom = () => { const { vw, vh } = free(); return computeCanvasBounds(bounds(), vw, vh).minZoom; };
  const viewOf = (x, y, z, { cx, cy } = free()) => [(cx - x) / z, (cy - y) / z, z];
  function confine(x, y, z) {
    const { vw, vh, cx, cy } = free(), [wx, wy] = viewOf(x, y, z);
    const [X, Y] = clampCameraViewport(wx, wy, computeCanvasBounds(bounds(), vw, vh).panBounds, vw, vh, z, reach(aim));
    return [cx - X * z, cy - Y * z];
  }
  function settle() {
    const { vw, vh, cx, cy } = free(), to = goal?.();
    if (goal && !to) goal = null;
    if (to?.rect) cam.tz = computeFitZoom(to.rect, vw, vh);
    cam.tz = clamp(cam.tz, Math.min(minZoom(), MAX_ZOOM), MAX_ZOOM);
    if (to) {
      aim = to.point || [(to.rect[0] + to.rect[2]) / 2, (to.rect[1] + to.rect[3]) / 2];
      cam.tx = cx - aim[0] * cam.tz; cam.ty = cy - aim[1] * cam.tz;
    }
    [cam.tx, cam.ty] = confine(cam.tx, cam.ty, cam.tz);
  }

  function go(to, { snap = false, zoom = cam.tz } = {}) {
    goal = to; vx = vy = 0; cam.tz = zoom; area = null;
    settle();
    flight = null;
    if (snap || calm.matches) { cam.x = cam.tx; cam.y = cam.ty; cam.z = cam.tz; }
    else {
      const end = viewOf(cam.tx, cam.ty, cam.tz), path = flightPath(viewOf(cam.x, cam.y, cam.z), end, free().vw);
      flight = { path, end, t: 0, lasts: clamp(0.34 + path.length * 0.2, 0.4, 1.15) };
    }
    wake();
  }
  function take() {
    goal = null;
    if (flight) { flight = null; cam.tx = cam.x; cam.ty = cam.y; cam.tz = cam.z; }
  }
  function panBy(dx, dy) {
    [cam.x, cam.y] = confine(cam.x + dx, cam.y + dy, cam.z);
    [cam.tx, cam.ty] = confine(cam.tx + dx, cam.ty + dy, cam.tz);
  }
  function zoomAt(mx, my, z) {
    if (flight) { flight = null; cam.tz = cam.z; }
    const least = minZoom(), pin = held();
    z = clamp(z, Math.min(least, cam.tz), MAX_ZOOM);
    if (!goal?.()?.point) {
      const [wx, wy] = pin || [(mx - cam.x) / cam.z, (my - cam.y) / cam.z];
      const ax = pin ? wx * cam.z + cam.x : mx, ay = pin ? wy * cam.z + cam.y : my;
      cam.tx = ax - wx * z; cam.ty = ay - wy * z;
      goal = z <= least * 1.001 ? () => ({ rect: bounds() }) : null;
    }
    cam.tz = z; vx = vy = 0; quick = 0.5;
    wake();
  }
  let quick = 0;

  function step(dt) {
    area = null;
    if (keys.size) {
      let ax = 0, ay = 0;
      for (const k of keys) { ax += PAN[k][0]; ay += PAN[k][1]; }
      const f = 1 - Math.exp(-dt * 12);
      vx = lerp(vx, clamp(ax, -1, 1) * KEY_SPEED, f); vy = lerp(vy, clamp(ay, -1, 1) * KEY_SPEED, f); friction = 12;
    }
    if ((vx || vy) && !press?.moved) {
      panBy(vx * dt, vy * dt);
      if (!keys.size) { const f = Math.exp(-dt * friction); vx *= f; vy *= f; if (Math.hypot(vx, vy) < 8) vx = vy = 0; }
    }
    settle();
    quick = Math.max(0, quick - dt);
    if (flight) {
      flight.t += dt;
      const { cx, cy } = free(), p = sstep(Math.min(1, flight.t / flight.lasts) ** 0.75), [x, y, z] = flight.path.at(p), now = viewOf(cam.tx, cam.ty, cam.tz);
      cam.z = z * (now[2] / flight.end[2]) ** p;
      cam.x = cx - (x + (now[0] - flight.end[0]) * p) * cam.z; cam.y = cy - (y + (now[1] - flight.end[1]) * p) * cam.z;
      if (p >= 1) flight = null;
      return;
    }
    const shared = quick ? undefined : pace();
    if (shared !== undefined) {
      const { cx, cy } = free(), [x, y] = viewOf(cam.x, cam.y, cam.z), [tx, ty] = viewOf(cam.tx, cam.ty, cam.tz);
      cam.z = 1 / lerp(1 / cam.z, 1 / cam.tz, shared);
      cam.x = cx - lerp(x, tx, shared) * cam.z; cam.y = cy - lerp(y, ty, shared) * cam.z;
      return;
    }
    const k = 1 - Math.exp(-dt * (quick ? 13 : 7)), gap = cam.tz - cam.z;
    const f = Math.abs(gap) > cam.tz * 1e-4 ? (cam.z * (cam.tz / cam.z) ** k - cam.z) / gap : k;
    cam.x = lerp(cam.x, cam.tx, f); cam.y = lerp(cam.y, cam.ty, f); cam.z = lerp(cam.z, cam.tz, f);
  }
  const busy = () => Boolean(flight || press?.moved || keys.size || vx || vy)
    || Math.abs(cam.x - cam.tx) > 0.3 || Math.abs(cam.y - cam.ty) > 0.3 || Math.abs(cam.z - cam.tz) > cam.z * 0.001;

  const down = new Map();
  let press = null;
  let lastTap = null, lastMove = 0;
  const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 1) return;
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, at(e));
    vx = vy = 0;
    press = down.size === 1 ? { ...at(e), moved: false, click: e.button === 0 } : null;
    wake();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!e.buttons) lift(e);
    const p = at(e), from = down.get(e.pointerId);
    if (!from) { onHover(p.x, p.y); return; }
    if (down.size > 1) {
      const other = [...down].find(([id]) => id !== e.pointerId)[1], mx = (p.x + other.x) / 2, my = (p.y + other.y) / 2;
      const grow = Math.hypot(p.x - other.x, p.y - other.y) / Math.max(1, Math.hypot(from.x - other.x, from.y - other.y));
      down.set(e.pointerId, p);
      take();
      const z = clamp(cam.z * grow, Math.min(minZoom(), cam.z), MAX_ZOOM), k = z / cam.z;
      cam.x = cam.tx = mx - (mx - cam.x) * k + (p.x - from.x) / 2; cam.y = cam.ty = my - (my - cam.y) * k + (p.y - from.y) / 2; cam.z = cam.tz = z;
      panBy(0, 0);
      wake();
      return;
    }
    if (!press) return;
    if (!press.moved) {
      if (Math.hypot(p.x - press.x, p.y - press.y) <= (e.pointerType === 'mouse' ? 4 : 10)) return;
      press.moved = true; lastMove = performance.now();
      take(); onHover();
      canvas.style.cursor = 'grabbing';
    }
    const now = performance.now(), dt = Math.max(8, now - lastMove) / 1000, dx = p.x - from.x, dy = p.y - from.y;
    down.set(e.pointerId, p);
    panBy(dx, dy);
    vx = lerp(vx, dx / dt, 0.5); vy = lerp(vy, dy / dt, 0.5); friction = 4.2; lastMove = now;
    wake();
  });
  function lift(e) {
    if (!down.delete(e.pointerId)) return;
    const p = at(e), was = press;
    if (down.size) { press = { ...[...down.values()][0], moved: true }; return; }
    press = null;
    canvas.style.cursor = '';
    if (was?.moved) { if (e.type !== 'pointerup' || performance.now() - lastMove > 90) vx = vy = 0; }
    else if (was?.click && e.type === 'pointerup') tap(p.x, p.y, e.shiftKey);
    if (e.pointerType === 'mouse') onHover(p.x, p.y);
    wake();
  }
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointerleave', () => { if (!down.size) onHover(); });
  function tap(x, y, back) {
    const now = performance.now();
    if (lastTap && now - lastTap.t < DOUBLE && Math.hypot(x - lastTap.x, y - lastTap.y) < 24) { lastTap = null; zoomAt(x, y, cam.tz * (back ? 1 / STEP : STEP)); return; }
    lastTap = onTap(x, y) === false ? null : { x, y, t: now };
  }

  const wheelZoom = (e, delta) => { const { x, y } = at(e); zoomAt(x, y, cam.tz * Math.exp(-clamp(delta, -240, 240) * 0.0016)); };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); wheelZoom(e, e.deltaY * [1, 33, 400][e.deltaMode]); }, { passive: false });
  const pageZoomed = () => (visualViewport?.scale || 1) > 1.01;
  addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.stopImmediatePropagation();
    if (pageZoomed() && e.deltaY > 0) return;
    e.preventDefault();
    if (!pageZoomed()) wheelZoom(e, e.deltaY * 6.25);
  }, { capture: true, passive: false });
  let spread = 0;
  addEventListener('gesturestart', (e) => { spread = pageZoomed() || down.size ? 0 : 1; if (spread) e.preventDefault(); });
  addEventListener('gesturechange', (e) => { if (!spread) return; e.preventDefault(); wheelZoom(e, -Math.log(e.scale / spread) / 0.0016); spread = e.scale; });
  addEventListener('gestureend', (e) => { if (spread) e.preventDefault(); });

  const keys = new Set();
  addEventListener('keydown', (e) => {
    const on = e.target.closest?.('input, textarea, select, [contenteditable], button, a'), key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey) { keys.clear(); return; }
    if (on && !/^(button|a)$/i.test(on.tagName)) return;
    if (PAN[key]) { keys.add(key); take(); }
    else if (key === 'backspace' || (key === 'enter' && !on)) { const { cx, cy } = free(); zoomAt(cx, cy, cam.tz * (key === 'enter' ? STEP : 1 / STEP)); }
    else return;
    e.preventDefault();
    wake();
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  return {
    cam, go, step, busy, free,
    resize(w, h) { W = w; H = h; area = null; if (goal) go(goal, { snap: true }); },
    fitZoom: (rect) => { const { vw, vh } = free(); return computeFitZoom(rect, vw, vh); },
    toWorld: (x, y) => [(x - cam.x) / cam.z, (y - cam.y) / cam.z],
  };
}
