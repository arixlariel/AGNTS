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
 * Las conversaciones que salen con su nombre: la que más gasta de cada herramienta en cada proyecto (así ninguna queda
 * muda por grande que sea otra) y después las que se llevan un buen trozo de ese gasto, mientras quepan.
 */
function relevant(live, projectOf, total, room) {
  const pairs = new Map();
  for (const r of live) {
    if (projectOf(r) === OTHERS) continue;
    const key = `${projectOf(r)}\n${r.tool}`;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(r);
  }
  const firsts = [], others = [];
  for (const list of pairs.values()) {
    const sum = list.reduce((n, r) => n + r.v, 0), [top, ...rest] = list.sort((a, b) => b.v - a.v);
    if (sum >= total * 0.02) firsts.push(top);
    // destaca por sí sola (2 % de todo) o dentro de su herramienta y proyecto
    others.push(...rest.filter((r) => r.v >= total * 0.02 || (r.v >= sum * 0.08 && r.v >= total * 0.01)));
  }
  const byUse = (a, b) => b.v - a.v;
  return new Set([...firsts.sort(byUse), ...others.sort(byUse)].slice(0, Math.max(1, room)).map((r) => r.id));
}

/**
 * Tres columnas (herramienta, proyecto, conversación) en un alto `h`. Devuelve los nodos con su `y` y su `h`,
 * y las cintas entre ellos: { y0, y1, h } a la izquierda y a la derecha.
 */
export function layoutFlow(rows, h, { window = 'd7', rows: room = 24, projects = 6, gap = 14 } = {}) {
  const live = rows.map((r) => ({ ...r, v: r[window] })).filter((r) => r.v > 0);
  if (!live.length) return null;
  const proj = group(live, (r) => r.project, projects, OTHERS);
  const total = live.reduce((n, r) => n + r.v, 0);
  const named = relevant(live, proj.of, total, room - new Set(live.map(proj.of)).size);
  const right = new Map();
  for (const r of live) {
    const p = proj.of(r), id = named.has(r.id) ? r.id : `rest:${p}`;
    const node = right.get(id) || { id, project: p, title: r.title, v: 0, n: 0, only: r.id, by: {}, parts: [] };
    node.v += r.v; node.n++; node.by[r.tool] = (node.by[r.tool] || 0) + r.v; right.set(id, node);
  }
  // un grupo de uno no es un grupo: sale con su nombre
  for (const node of right.values()) if (node.n === 1) node.id = node.only;
  // «más» solo si en ese proyecto ya se ha nombrado a alguno
  const spoken = new Set([...right.values()].filter((n) => !n.id.startsWith('rest:')).map((n) => n.project));
  for (const node of right.values()) node.more = spoken.has(node.project);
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
    // dentro de la cinta, el tramo de cada conversación, en el mismo orden en que salen por la derecha
    let off = 0;
    for (const c of C) {
      const part = c.project === p.name && c.by[t.name];
      if (!part) continue;
      c.parts.push({ tool: t.name, v: part, h: part * k, y0: t.y + t.out + off, y1: p.y + p.in + off });
      off += part * k;
    }
    t.out += v * k; p.in += v * k;
  }
  for (const c of C) {
    const p = P.find((x) => x.name === c.project);
    ribbons.push({ from: p.name, to: c.id, side: 1, y0: p.y + p.out, y1: c.y, h: c.h });
    p.out += c.h;
  }
  return { total, tools: T, projects: P, talks: C, ribbons };
}
