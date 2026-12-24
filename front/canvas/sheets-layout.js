// Geometría de las láminas Caudal y Huellas. Sin DOM.

/** Las `keep` mayores y el resto junto, por `key`. */
function group(rows, key, keep, rest) {
  const sum = new Map();
  for (const r of rows) sum.set(key(r), (sum.get(key(r)) || 0) + r.v);
  const top = new Set([...sum.keys()].sort((a, b) => sum.get(b) - sum.get(a)).slice(0, keep));
  return { sum, top, of: (r) => (top.has(key(r)) ? key(r) : rest) };
}
export const OTHERS = 'Otros proyectos';

/**
 * Tres columnas (herramienta, proyecto, conversación) en un alto `h`. Devuelve los nodos con su `y` y su `h`,
 * y las cintas entre ellos: { y0, y1, h } a la izquierda y a la derecha.
 */
export function layoutFlow(rows, h, { window = 'd7', talks = 11, projects = 6, gap = 14 } = {}) {
  const live = rows.map((r) => ({ ...r, v: r[window] })).filter((r) => r.v > 0);
  if (!live.length) return null;
  const proj = group(live, (r) => r.project, projects, OTHERS);
  const top = new Set([...live].sort((a, b) => b.v - a.v).slice(0, talks).map((r) => r.id));
  const right = new Map();
  for (const r of live) {
    const p = proj.of(r), id = top.has(r.id) && p !== OTHERS ? r.id : `rest:${p}`;
    const node = right.get(id) || { id, project: p, title: r.title, v: 0, n: 0 };
    node.v += r.v; node.n++; right.set(id, node);
  }
  const total = live.reduce((n, r) => n + r.v, 0);
  const column = (names, value) => names.map((name) => ({ name, v: value(name) })).filter((n) => n.v > 0);
  const pNames = [...proj.top].sort((a, b) => proj.sum.get(b) - proj.sum.get(a)).concat(OTHERS);
  const P = column(pNames, (p) => live.filter((r) => proj.of(r) === p).reduce((n, r) => n + r.v, 0));
  const T = column(['claude', 'codex', 'antigravity', 'local'], (t) => live.filter((r) => r.tool === t).reduce((n, r) => n + r.v, 0)).sort((a, b) => b.v - a.v);
  const C = [...right.values()].sort((a, b) => pNames.indexOf(a.project) - pNames.indexOf(b.project) || Number(a.id.startsWith('rest:')) - Number(b.id.startsWith('rest:')) || b.v - a.v);
  // una sola escala para las tres columnas: la de la que más huecos necesita
  const k = Math.max(0, h - gap * (C.length - 1)) / total;
  const stack = (list, space) => {
    const used = list.reduce((n, x) => n + x.v * k, 0) + space * (list.length - 1);
    let y = Math.max(0, (h - used) / 2);
    for (const x of list) { x.y = y; x.h = x.v * k; x.in = 0; x.out = 0; y += x.h + space; }
  };
  stack(T, gap * 3); stack(P, gap * 2); stack(C, gap);
  const ribbons = [];
  for (const p of P) for (const t of T) {
    const v = live.filter((r) => proj.of(r) === p.name && r.tool === t.name).reduce((n, r) => n + r.v, 0);
    if (!v) continue;
    ribbons.push({ from: t.name, to: p.name, side: 0, y0: t.y + t.out, y1: p.y + p.in, h: v * k });
    t.out += v * k; p.in += v * k;
  }
  for (const c of C) {
    const p = P.find((x) => x.name === c.project);
    ribbons.push({ from: p.name, to: c.id, side: 1, y0: p.y + p.out, y1: c.y, h: c.h });
    p.out += c.h;
  }
  return { total, tools: T, projects: P, talks: C, ribbons };
}

/** Reparte un rectángulo entre `items` según su `v`, partiendo por el lado largo: [[item, x, y, w, h]]. */
export function split(items, x, y, w, h, out = []) {
  if (items.length < 2) { if (items.length) out.push([items[0], x, y, w, h]); return out; }
  const total = items.reduce((n, a) => n + a.v, 0);
  let sum = 0, i = 0;
  while (i < items.length - 1 && sum + items[i].v / 2 < total / 2) sum += items[i++].v;
  i = Math.max(1, i);
  const r = items.slice(0, i).reduce((n, a) => n + a.v, 0) / total;
  if (w > h) { split(items.slice(0, i), x, y, w * r, h, out); split(items.slice(i), x + w * r, y, w * (1 - r), h, out); }
  else { split(items.slice(0, i), x, y, w, h * r, out); split(items.slice(i), x, y + h * r, w, h * (1 - r), out); }
  return out;
}

/** Círculos sin pisarse dentro de una elipse (rx, ry) centrada en 0: de mayor a menor, en espiral desde el centro. */
export function pack(weights, rx, ry, { max = 58, gap = 4 } = {}) {
  const order = weights.map((v, i) => [Math.sqrt(v), i]).sort((a, b) => b[0] - a[0]);
  if (!order.length || rx <= 0 || ry <= 0) return [];
  let scale = Math.min(max / order[0][0], Math.sqrt((rx * ry * 0.95) / weights.reduce((n, v) => n + v, 0)));
  const squash = ry / rx;
  for (let attempt = 0; attempt < 40; attempt++, scale *= 0.93) {
    const placed = [];
    for (const [root, i] of order) {
      const r = root * scale;
      let spot = null;
      for (let t = 0; t < rx && !spot; t += 2.5) {
        for (let k = 0, n = Math.max(1, Math.round(t / 3)); k < n && !spot; k++) {
          const a = (k / n) * Math.PI * 2 + t * 0.11 + i, x = Math.cos(a) * t, y = Math.sin(a) * t * squash;
          if ((x / Math.max(1, rx - r)) ** 2 + (y / Math.max(1, ry - r)) ** 2 > 1) continue;
          if (placed.every((c) => (c.x - x) ** 2 + (c.y - y) ** 2 >= (c.r + r + gap) ** 2)) spot = { i, x, y, r };
        }
      }
      if (!spot) break;
      placed.push(spot);
    }
    if (placed.length === order.length) return placed.sort((a, b) => a.i - b.i);
  }
  return [];
}
