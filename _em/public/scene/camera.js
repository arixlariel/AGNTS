// Framing and every gesture: drag, wheel, pinch and keyboard. The maths is pure; `attach` wires the events.
export const MAX_ZOOM = 4;

export function createCamera() {
  const cam = { x: 0, y: 0, zoom: 1, tx: 0, ty: 0, tz: 1, fit: 1, vw: 1, vh: 1, home: [0, 0, 1, 1], bounds: [0, 0, 1, 1], min: 1 };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /** Zooming all the way out shows everything and nothing else; panning never leaves it. */
  function limit() {
    const [x0, y0, x1, y1] = cam.bounds;
    cam.tz = clamp(cam.tz, cam.min, MAX_ZOOM);
    const s = cam.fit * cam.tz, hw = cam.vw / s / 2, hh = cam.vh / s / 2;
    // any point of the world can be centred once closer than the overview
    const free = clamp((cam.tz / cam.min - 1) * 2, 0, 1), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const rx = Math.max(0, (x1 - x0) / 2 - hw * (1 - free)), ry = Math.max(0, (y1 - y0) / 2 - hh * (1 - free));
    cam.tx = clamp(cam.tx, mx - rx, mx + rx);
    cam.ty = clamp(cam.ty, my - ry, my + ry);
  }
  return Object.assign(cam, {
    limit,
    /** `home` is what the first view frames and `bounds` everything there is, both [x0, y0, x1, y1]. */
    frame(vw, vh, home, bounds) {
      Object.assign(cam, { vw, vh, home, bounds });
      cam.fit = Math.min(vw / (home[2] - home[0]), vh / (home[3] - home[1]));
      cam.min = Math.min(1, Math.min(vw / (bounds[2] - bounds[0]), vh / (bounds[3] - bounds[1])) / cam.fit);
      limit();
    },
    goHome(instant) { const [x0, y0, x1, y1] = cam.home; cam.to((x0 + x1) / 2, (y0 + y1) / 2, 1, instant); },
    to(x, y, zoom = cam.tz, instant = false) {
      Object.assign(cam, { tx: x, ty: y, tz: zoom }); limit();
      if (instant) Object.assign(cam, { x: cam.tx, y: cam.ty, zoom: cam.tz });
    },
    pan(dx, dy) { const s = cam.fit * cam.zoom; cam.to(cam.tx - dx / s, cam.ty - dy / s); },
    /** Zooms keeping the world point under (px, py) where it is. */
    zoomAt(factor, px = cam.vw / 2, py = cam.vh / 2) {
      const before = cam.fit * cam.tz, wx = cam.tx + (px - cam.vw / 2) / before, wy = cam.ty + (py - cam.vh / 2) / before;
      const zoom = clamp(cam.tz * factor, cam.min, MAX_ZOOM), after = cam.fit * zoom;
      cam.to(wx - (px - cam.vw / 2) / after, wy - (py - cam.vh / 2) / after, zoom);
    },
    /** Eases towards the target; true while still moving. */
    step(dt) {
      const k = 1 - Math.exp(-dt * 11), moving = Math.abs(cam.tx - cam.x) + Math.abs(cam.ty - cam.y) > 0.05 || Math.abs(cam.tz - cam.zoom) > 0.0005;
      cam.x += (cam.tx - cam.x) * k; cam.y += (cam.ty - cam.y) * k; cam.zoom += (cam.tz - cam.zoom) * k;
      if (!moving) Object.assign(cam, { x: cam.tx, y: cam.ty, zoom: cam.tz });
      return moving;
    },
    toWorld(px, py) { const s = cam.fit * cam.zoom; return [cam.x + (px - cam.vw / 2) / s, cam.y + (py - cam.vh / 2) / s]; },
    toScreen(x, y) { const s = cam.fit * cam.zoom; return [(x - cam.x) * s + cam.vw / 2, (y - cam.y) * s + cam.vh / 2]; },
  });
}

/** Pointer and wheel on the canvas. `onTap` gets a click that was not a drag, `onHover` the pointer at rest. */
export function attach(el, cam, { onTap, onHover, onMove }) {
  const points = new Map();
  let travel = 0, spread = 0;
  const gap = () => { const [a, b] = [...points.values()]; return [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId); points.set(e.pointerId, [e.clientX, e.clientY]);
    if (points.size === 1) travel = 0; else if (points.size === 2) spread = gap()[0];
  });
  el.addEventListener('pointermove', (e) => {
    const was = points.get(e.pointerId);
    if (!was) return onHover(e.clientX, e.clientY);
    points.set(e.pointerId, [e.clientX, e.clientY]);
    travel += Math.abs(e.clientX - was[0]) + Math.abs(e.clientY - was[1]);
    if (points.size === 1) { cam.pan(e.clientX - was[0], e.clientY - was[1]); Object.assign(cam, { x: cam.tx, y: cam.ty }); }
    else { const [d, x, y] = gap(); if (spread) cam.zoomAt(d / spread, x, y); spread = d; }
    onMove();
  });
  const up = (e) => {
    if (!points.delete(e.pointerId)) return;
    if (!points.size && travel < 6 && e.type === 'pointerup') onTap(e.clientX, e.clientY);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', () => onHover(-1e6, -1e6));
  el.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016)), e.clientX, e.clientY); onMove(); }, { passive: false });
}
