// Test double for the engine: flat ellipses at fixed spots so the HUD can be checked alone.
import { state } from '../core/store.js';
import { color, fit } from './dom.js';

export function createFakeStage(canvas) {
  const fns = [];
  let anchors = [], last = performance.now(), t = 0;
  const stage = { anchors: () => anchors, onFrame: (fn) => fns.push(fn), resetCamera() {}, fps: 60 };
  (function loop(now = performance.now()) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h } = f, n = state.projects.length;
    anchors = state.projects.map((p, i) => {
      const a = (i / n) * Math.PI * 2 + 0.5;
      const x = w / 2 + Math.cos(a) * w * 0.3, y = h * 0.62 + Math.sin(a) * h * 0.22;
      ctx.fillStyle = '#161a26'; ctx.strokeStyle = color(p.kind);
      ctx.beginPath(); ctx.ellipse(x, y, w * 0.09, w * 0.035, 0, 0, 7); ctx.fill(); ctx.stroke();
      return { name: p.name, kind: p.kind, x, y, visible: true };
    });
    fns.forEach((fn) => fn(dt, t));
  })();
  return stage;
}
