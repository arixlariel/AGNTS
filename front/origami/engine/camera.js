// A long lens looking down the diagonal. Dragging slides the sheet under it, zooming keeps the point under the cursor.
import * as THREE from 'three/webgpu';

export const AZIMUTH = Math.PI / 4;
export const ELEVATION = 0.6;
const FOV = 17;
const AWAY = new THREE.Vector3(Math.cos(ELEVATION) * Math.sin(AZIMUTH), Math.sin(ELEVATION), Math.cos(ELEVATION) * Math.cos(AZIMUTH));
export const RIGHT = [Math.SQRT1_2, -Math.SQRT1_2];
export const DOWN = [Math.SQRT1_2, Math.SQRT1_2];

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 4000);
  const cam = { camera, x: 0, z: 0, d: 100, tx: 0, tz: 0, td: 100, fitD: 100, home: [0, 0], box: [-1, -1, 1, 1], vw: 1, vh: 1 };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const probe = new THREE.PerspectiveCamera(FOV, 1, 1, 4000), v = new THREE.Vector3(), ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function aim(c, x, z, d) { c.position.set(x, 0, z).addScaledVector(AWAY, d); c.lookAt(x, 0, z); c.updateMatrixWorld(); }
  /** The distance at which every point is on screen with a margin for the labels around it. */
  function fitOf(points, x, z) {
    let lo = 5, hi = 3000;
    probe.aspect = cam.vw / cam.vh; probe.updateProjectionMatrix();
    for (let i = 0; i < 30; i++) {
      const d = (lo + hi) / 2; aim(probe, x, z, d);
      const fits = points.every((p) => { v.set(...p).project(probe); return Math.abs(v.x) < (cam.vw < 700 ? 0.96 : 0.84) && v.y < 0.84 && v.y > -0.84; });
      if (fits) hi = d; else lo = d;
    }
    return hi;
  }
  function limit() {
    cam.td = clamp(cam.td, 14, cam.fitD);
    // close up, any point of the world can be centred; at the overview there is nowhere to go
    const free = clamp((1 - cam.td / cam.fitD) * 2.2, 0, 1), [x0, z0, x1, z1] = cam.box, [hx, hz] = cam.home;
    cam.tx = clamp(cam.tx, hx + (x0 - hx) * free, hx + (x1 - hx) * free);
    cam.tz = clamp(cam.tz, hz + (z0 - hz) * free, hz + (z1 - hz) * free);
  }
  const to = (x, z, d = cam.td, instant = false) => {
    Object.assign(cam, { tx: x, tz: z, td: d }); limit();
    if (instant) { Object.assign(cam, { x: cam.tx, z: cam.tz, d: cam.td }); aim(camera, cam.x, cam.z, cam.d); }
  };
  /** The point of the floor under a pixel, with the camera where it is heading. */
  function ground(px, py) {
    aim(probe, cam.tx, cam.tz, cam.td); probe.aspect = cam.vw / cam.vh; probe.updateProjectionMatrix();
    ray.setFromCamera({ x: (px / cam.vw) * 2 - 1, y: 1 - (py / cam.vh) * 2 }, probe);
    return ray.ray.intersectPlane(floor, new THREE.Vector3()) || new THREE.Vector3(cam.tx, 0, cam.tz);
  }
  return Object.assign(cam, {
    to, ground,
    /** `points` are the corners of everything there is, as [x, y, z]. */
    frame(vw, vh, points) {
      Object.assign(cam, { vw, vh });
      camera.aspect = vw / vh; camera.updateProjectionMatrix();
      const xs = points.map((p) => p[0]), zs = points.map((p) => p[2]);
      cam.box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
      cam.home = [(cam.box[0] + cam.box[2]) / 2, (cam.box[1] + cam.box[3]) / 2];
      cam.fitD = fitOf(points, ...cam.home);
      limit();
    },
    goHome(instant) { to(cam.home[0], cam.home[1], cam.fitD, instant); },
    pan(from, into) { const a = ground(...from), b = ground(...into); to(cam.tx + a.x - b.x, cam.tz + a.z - b.z); },
    zoomAt(factor, px = cam.vw / 2, py = cam.vh / 2) {
      const before = ground(px, py), d = clamp(cam.td / factor, 14, cam.fitD), k = d / cam.td;
      to(before.x + (cam.tx - before.x) * k, before.z + (cam.tz - before.z) * k, d);
    },
    step(dt) {
      const k = 1 - Math.exp(-dt * 10), moving = Math.abs(cam.tx - cam.x) + Math.abs(cam.tz - cam.z) > 0.005 || Math.abs(cam.td - cam.d) > 0.01;
      cam.x += (cam.tx - cam.x) * k; cam.z += (cam.tz - cam.z) * k; cam.d += (cam.td - cam.d) * k;
      if (!moving) Object.assign(cam, { x: cam.tx, z: cam.tz, d: cam.td });
      aim(camera, cam.x, cam.z, cam.d);
      return moving;
    },
    screen(p) { v.set(...p).project(camera); return [((v.x + 1) / 2) * cam.vw, ((1 - v.y) / 2) * cam.vh]; },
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
    if (points.size === 1) cam.pan(was, [e.clientX, e.clientY]);
    else { const [d, x, y] = gap(); if (spread) cam.zoomAt(d / spread, x, y); spread = d; }
    onMove();
  });
  const up = (e) => {
    if (!points.delete(e.pointerId)) return;
    if (!points.size && travel < 6 && e.type === 'pointerup') onTap(e.clientX, e.clientY);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', () => onHover(-1e6, -1e6));
  el.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0014)), e.clientX, e.clientY); onMove(); }, { passive: false });
}
