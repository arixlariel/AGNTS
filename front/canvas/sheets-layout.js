// Geometría de la lámina Caudal. Sin DOM.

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
