import { clamp, mkCanvas } from './math-art.js';

const LEVELS = 5;
const ENOUGH = 0.8;
const MAX_SIDE = 2600;
const BUDGET = 256 << 20;
const LATER = 5e8;
const UPGRADE = 1e9;

export function createSprites() {
  const done = new Map();
  const jobs = new Map();
  let frame = 0, bytes = 0;

  function use(id) {
    const s = done.get(id);
    if (s && s.used !== frame) { s.used = frame; done.delete(id); done.set(id, s); }
    return s;
  }
  function closest(key, level) {
    for (let d = 1; d < LEVELS; d++) {
      const s = use(`${key}|${level - d}`) || use(`${key}|${level + d}`);
      if (s) return s;
    }
    return null;
  }
  function finish(id, j, cv, hit) {
    jobs.delete(id);
    done.set(id, Object.assign(cv, { w: j.w, h: j.h, hit, used: frame }));
    bytes += cv.width * cv.height * 4;
    for (const [old, s] of done) {
      if (bytes <= BUDGET || s.used === frame) break;
      done.delete(old);
      bytes -= s.width * s.height * 4;
      s.width = s.height = 0;
    }
  }
  function work(id, j, end) {
    const near = closest(j.key, j.level), w = j.w * j.q, h = j.h * j.q;
    if (!j.exact && near?.width > w) {
      const cv = mkCanvas(w, h), x = cv.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(near, 0, 0, cv.width, cv.height);
      return finish(id, j, cv, near.hit);
    }
    if (!j.cv) {
      const x = (j.cv = mkCanvas(w, h)).getContext('2d');
      x.scale(j.q, j.q); x.translate(j.w / 2, j.h / 2);
      j.steps = j.paint(x, j.q);
    }
    if (j.steps?.next) while (!j.steps.next().done) if (performance.now() >= end) return;
    finish(id, j, j.cv, j.cv.hit);
  }

  return {
    begin() { frame++; },
    get(key, w, h, paint, q, need, { order = 0, exact = false, lazy = false, ahead = false } = {}) {
      q = Math.min(q, MAX_SIDE / Math.max(w, h));
      const level = clamp(Math.floor(Math.log2(q / (need * ENOUGH))), 0, LEVELS - 1), id = `${key}|${level}`;
      let s = use(id);
      if (s) return s;
      s = closest(key, level);
      if (s && lazy) return s;
      let j = jobs.get(id);
      if (!j) jobs.set(id, j = { key, level, w, h, paint, exact, q: q / 2 ** level });
      if (ahead) { if (j.frame !== frame) { j.ahead = true; j.order = order + LATER + (s ? UPGRADE : 0); } }
      else { j.frame = frame; j.ahead = false; j.order = order + (s ? UPGRADE : 0); }
      return s;
    },
    get missing() { for (const j of jobs.values()) if (j.frame === frame && j.order < LATER) return true; return false; },
    run(ms) {
      const end = performance.now() + ms;
      for (const [id, j] of jobs) if (j.frame !== frame && !j.ahead) jobs.delete(id);
      for (const [id, j] of [...jobs].sort((a, b) => a[1].order - b[1].order)) {
        work(id, j, end);
        if (performance.now() >= end) break;
      }
      return jobs.size > 0;
    },
    get stats() { return { sprites: done.size, pending: jobs.size, mb: Math.round(bytes / 104857.6) / 10 }; },
  };
}
