// The survey frame of the concept, its callouts and the counters. Vectors over the water.
import { LABELS, LANTERN_LABEL, H, W } from '../scene/concept.js';
import { codeOf, colorOf, slug } from '../data/status.js';
import { tileOffset } from '../data/world.js';
import { h } from './dom.js';
import { CENTERS } from '../scene/scene.js';

/** Frame and rulers, anchored to the edges of whatever screen this is. */
export function drawFrame(svg, vw, vh) {
  const k = Math.min(vw / W, vh / H), n = (v) => +(v * k).toFixed(2);
  const X = (x) => (x < W / 3 ? n(x) : x > (2 * W) / 3 ? vw - n(W - x) : vw / 2 + n(x - W / 2)).toFixed(2);
  const Y = (y) => (y < H / 3 ? n(y) : y > (2 * H) / 3 ? vh - n(H - y) : vh / 2 + n(y - H / 2)).toFixed(2);
  const line = (x1, y1, x2, y2, o = 0.32, w = 1) => h('line', { x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), 'stroke-opacity': o, 'stroke-width': Math.max(0.6, n(w)) });
  const parts = [
    // outer rule, open at the corners, and the heavier corner brackets
    line(46, 21, 1297, 21, 0.38), line(46, 734, 1297, 734, 0.38), line(21, 46, 21, 709, 0.38), line(1322, 46, 1322, 709, 0.38),
  ];
  for (const [x, y, sx, sy] of [[21, 21, 1, 1], [1322, 21, -1, 1], [21, 734, 1, -1], [1322, 734, -1, -1]]) {
    parts.push(line(x, y, x + 20 * sx, y, 0.68, 1.6), line(x, y, x, y + 20 * sy, 0.68, 1.6));
    // the top left corner carries the title instead of the inner mark
    if (x > 100 || y > 100) parts.push(line(x + 16 * sx, y + 16 * sy, x + 30 * sx, y + 16 * sy, 0.4), line(x + 16 * sx, y + 16 * sy, x + 16 * sx, y + 30 * sy, 0.4));
  }
  for (let x = 566; x <= 776; x += 10) parts.push(line(x, 35, x, [566, 636, 706, 776].includes(x) ? 44 : 41, 0.36));
  for (let x = 636; x <= 708; x += 9) parts.push(line(x, [636, 672, 708].includes(x) ? 711 : 714, x, 721, 0.34));
  for (const x of [600, 744]) parts.push(line(x, 710, x, 721, 0.34), line(x - 3, 713, x + 3, 713, 0.34));
  for (const [edge, dir] of [[35, 1], [1310, -1]]) {
    for (let y = 287; y <= 470; y += 13) parts.push(line(edge, y, edge + ([287, 378, 469].includes(y) ? 11 : 6) * dir, y, 0.34));
    parts.push(line(edge - 23 * dir, 378, edge - 7 * dir, 378, 0.42), line(edge - 4 * dir, 250, edge + 4 * dir, 250, 0.4), line(edge, 246, edge, 254, 0.4));
  }
  parts.push(h('path', { d: `M${X(48)} ${Y(415)}l${n(-5)} ${n(-3)}v${n(6)}z M${X(1298)} ${Y(341)}l${n(5)} ${n(-3)}v${n(6)}z`, fill: 'currentColor', 'fill-opacity': 0.5, stroke: 'none' }));
  svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
  svg.replaceChildren(...parts);
}

function callout(label, lines, { onclick, color } = {}) {
  const [a, b, c] = label.line;
  const g = h('svg', { class: 'leader', width: 1, height: 1 },
    h('polyline', { points: [a, b, c].map(([x, y]) => `${x - label.x},${y - label.y}`).join(' ') }),
    h('circle', { cx: c[0] - label.x, cy: c[1] - label.y, r: 1.9 }));
  const text = h(onclick ? 'button' : 'div', { class: `tag ${label.side}`, type: onclick ? 'button' : null, onclick }, h('span', {}, lines[0]), h('span', {}, lines[1]));
  return h('div', { class: 'callout', style: color ? { '--tone': color } : {} }, g, text);
}

const boxOf = ({ x, y, side }, lines) => {
  const w = Math.max(...lines.map((l) => l.length)) * 6.2;
  return [side === 'left' ? x : x - w, y - 13, w, 26];
};
const overlap = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
/** A callout leaving a capsule towards open water: of the four ways out, the one that covers the least and stays on the tile. */
export function placeCallout(c, reef, lines, taken, tileX) {
  const mx = (c.a[0] + c.b[0]) / 2, my = (c.a[1] + c.b[1]) / 2;
  const away = mx < CENTERS[reef.island][0] + reef.shift[0] ? -1 : 1;
  let best, cost = Infinity;
  for (const [n, [sx, sy]] of [[away, 1], [away, -1], [-away, 1], [-away, -1], [away, 2.4], [away, -2.4]].entries()) {
    const tier = Math.abs(sy), up = Math.sign(sy), p = (dx, dy) => [mx + sx * dx, my + up * dy];
    const drop = c.r * tier + 22, [x, y] = p(c.r + 22, drop);
    const at = { side: sx < 0 ? 'right' : 'left', x, y, line: [p(c.r + 15, drop), p(c.r + 4, drop), p(c.r * 0.45, c.r * 0.9)] };
    const box = boxOf(at, lines), out = Math.max(0, tileX + 50 - box[0]) + Math.max(0, box[0] + box[2] - tileX - W + 50);
    const value = out * 60 + taken.reduce((sum, other) => sum + overlap(box, other) * 5, 0) + n * 40;
    if (value < cost) { cost = value; best = at; }
  }
  return best;
}

/** One callout per reef and one for the agent that needs you most in each. Returns a function that follows the camera. */
export function drawCallouts(layer, scene, { concept, onReef, onAgent, extra = [] }) {
  const items = [], taken = [];
  const add = (at, lines, opts) => { taken.push(boxOf(at, lines)); items.push({ x: at.x, y: at.y, el: callout(at, lines, opts) }); };
  for (const reef of scene.reefs) {
    // capsules count as taken too
    for (const c of reef.capsules) taken.push([Math.min(c.a[0], c.b[0]) - c.r, Math.min(c.a[1], c.b[1]) - c.r, Math.abs(c.b[0] - c.a[0]) + c.r * 2, Math.abs(c.b[1] - c.a[1]) + c.r * 2]);
    // the concept names three reefs; its fourth callout belongs to the agent in the lantern
    if (concept && reef.island === 3) continue;
    const base = LABELS[reef.island], move = (p) => [p[0] + reef.shift[0], p[1] + reef.shift[1]], [x, y] = move([base.x, base.y]);
    add({ side: base.side, x, y, line: base.line.map(move) }, [`CLUSTER_${String(reef.at + 1).padStart(2, '0')} //`, slug(reef.project.name)], { onclick: () => onReef(reef) });
  }
  for (const reef of scene.reefs) {
    const alert = reef.capsules.find((c) => c.alert);
    if (!alert) continue;
    const lines = [`AGENT_${slug(alert.agent.title, 16)} //`, codeOf(alert.agent)], move = (p) => [p[0] + reef.shift[0], p[1] + reef.shift[1]];
    const at = alert.home === 'brass4'
      ? { side: LANTERN_LABEL.side, x: LANTERN_LABEL.x + reef.shift[0], y: LANTERN_LABEL.y + reef.shift[1], line: LANTERN_LABEL.line.map(move) }
      : placeCallout(alert, reef, lines, taken, scene.tall ? CENTERS[reef.island][0] + reef.shift[0] - W / 2 : tileOffset(reef.tile)[0]);
    add(at, lines, { onclick: () => onAgent(alert) });
  }
  // as on Agent Canvas, an alert you cannot see is pointed at from the edge
  const notices = scene.reefs.flatMap((r) => r.capsules).filter((c) => c.alert).map((c) => ({
    x: (c.a[0] + c.b[0]) / 2, y: (c.a[1] + c.b[1]) / 2,
    el: h('button', { type: 'button', class: 'notice', style: { '--tone': colorOf(c.agent) }, 'aria-label': `Ir a ${c.agent.title || 'un agente'}, te espera`, onclick: () => onAgent(c) }),
  }));
  for (const { x, y, el } of extra) { const holder = h('div', { class: 'callout' }, el); items.push({ x, y, el: holder }); }
  layer.replaceChildren(...items.map((i) => i.el), ...notices.map((n) => n.el));
  let last = '';
  return (cam) => {
    const s = cam.fit * cam.zoom, key = `${s.toFixed(4)} ${cam.x.toFixed(1)} ${cam.y.toFixed(1)} ${cam.vw} ${cam.vh}`;
    if (key === last) return;
    last = key;
    // text stays readable far away and does not become a billboard up close
    const size = Math.max(0.8, Math.min(1.6, s));
    layer.style.setProperty('--zoom', s); layer.style.setProperty('--text', size);
    layer.classList.toggle('far', s < 0.34);
    layer.classList.toggle('near', s > 1.7);
    for (const { x, y, el } of items) {
      const [px, py] = cam.toScreen(x, y);
      el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
    }
    for (const { x, y, el } of notices) {
      const [px, py] = cam.toScreen(x, y);
      el.hidden = px >= 0 && py >= 0 && px <= cam.vw && py <= cam.vh;
      el.style.transform = `translate(${Math.max(14, Math.min(cam.vw - 14, px)).toFixed(1)}px,${Math.max(14, Math.min(cam.vh - 14, py)).toFixed(1)}px)`;
    }
  };
}
