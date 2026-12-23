// What exists and where, this instant: islands, capsules and tethers of every reef, with their drift. Pure geometry.
import { fillSlots, SLOTS, tileOffset, PER_TILE } from '../data/world.js';
import { colorOf, isAlert, rgb } from '../data/status.js';
import { CAPSULES, ISLANDS, TETHERS } from './concept.js';

/** Where each island goes on a tall screen: one under another instead of the concept's arc. */
const TALL = [[672, 560], [672, 90], [672, -270], [672, 1000]];
export const CENTERS = ISLANDS.map((i) => {
  const xs = i.poly.map((p) => p[0]), ys = i.poly.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
});

export function buildScene(projects, places, now, tall = false) {
  const tiles = new Set([0]), reefs = [];
  for (const project of projects) {
    const at = places[project.key], island = at % PER_TILE, tile = Math.floor(at / PER_TILE), [ox, oy] = tileOffset(tile);
    tiles.add(tile);
    const shift = tall ? [TALL[island][0] - CENTERS[island][0] + ox * 0.6, TALL[island][1] - CENTERS[island][1] + oy * 2.4] : [ox, oy];
    const capsules = fillSlots(project.agents, island, now).map(({ agent, slot, art }) => {
      const s = SLOTS[island][slot], home = s.home && CAPSULES[s.home];
      // the concept's own glass when its art matches, otherwise the closest piece, turned and scaled into the slot
      const native = home && s.native === art, sprite = native ? s.home : art === 'brass' ? 'brass4' : art === 'volt' ? 'volt4' : art === 'amber' ? (s.r > 24 ? 'amber1' : 'amber2') : home?.art === 'jelly' ? s.home : s.r > 24 ? 'teal4' : 'teal2';
      return { agent, project, slot, art, sprite, native, island, a: [s.a[0] + shift[0], s.a[1] + shift[1]], b: [s.b[0] + shift[0], s.b[1] + shift[1]], r: s.r, home: s.home, color: rgb(colorOf(agent)), alert: isAlert(agent), phase: at * 1.7 + slot * 2.3 };
    });
    reefs.push({ project, island, tile, at, shift, capsules, phase: at * 2.1 });
  }
  return { reefs, tiles: [...tiles].sort((a, b) => a - b), tall };
}

/** The reefs rise and fall together, so their picture can be painted once and floated. */
export const bobIsland = (reef, t) => Math.sin(t * 0.55) * 2.6;
export const bobCapsule = (c, t) => [Math.sin(t * 0.47 + c.phase) * 1.6 - Math.sin(c.phase) * 1.6, Math.sin(t * 0.83 + c.phase) * 3.2 - Math.sin(c.phase) * 3.2];

/** Tethers of a reef: a traced one is there while every capsule it hangs from is, and its ends follow their drift. */
export function tethersOf(reef, t) {
  const here = new Map(reef.capsules.filter((c) => c.home).map((c) => [c.home, c]));
  const out = [];
  TETHERS.forEach(({ of, c }, index) => {
    if (!of.every((n) => here.has(n))) return;
    const caps = [here.get(of[0]), here.get(of[1] || of[0])], drift = caps.map((cap) => bobCapsule(cap, t));
    // a tether with one capsule is anchored at its other end
    const near = (p, cap) => Math.hypot(p[0] - (cap.a[0] + cap.b[0]) / 2 + reef.shift[0], p[1] - (cap.a[1] + cap.b[1]) / 2 + reef.shift[1]);
    const free = of.length > 1 ? null : near(c[0], caps[0]) < near(c[3], caps[0]) ? 3 : 0;
    const curve = c.map((p, i) => {
      const end = i < 2 ? 0 : 1, weight = free === null ? 1 : 1 - Math.abs(i - (3 - free)) / 3;
      return [p[0] + reef.shift[0] + drift[end][0] * weight, p[1] + reef.shift[1] + drift[end][1] * weight];
    });
    out.push({ index, curve, color: caps[0].color, move: (x, y) => {
      // offset of any corner: that of the nearer end of the curve
      const u = Math.hypot(x - c[0][0], y - c[0][1]), v = Math.hypot(x - c[3][0], y - c[3][1]), k = u / (u + v || 1);
      return [0, 1].map((d) => (curve[0][d] - c[0][d] - reef.shift[d]) * (1 - k) + (curve[3][d] - c[3][d] - reef.shift[d]) * k);
    } });
  });
  return out;
}

export function cubic([a, b, c, d], u) {
  const v = 1 - u;
  return [0, 1].map((k) => v * v * v * a[k] + 3 * v * v * u * b[k] + 3 * v * u * u * c[k] + u * u * u * d[k]);
}

/** Topmost thing under a world point. */
export function hit(scene, x, y) {
  for (const reef of [...scene.reefs].reverse()) for (const c of reef.capsules) {
    const [ax, ay] = c.a, dx = c.b[0] - ax, dy = c.b[1] - ay;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(x - ax - dx * u, y - ay - dy * u) <= c.r * 1.1) return { capsule: c, reef };
  }
  for (const reef of scene.reefs) {
    const px = x - reef.shift[0], py = y - reef.shift[1], poly = ISLANDS[reef.island].poly;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return { reef };
  }
  return null;
}
