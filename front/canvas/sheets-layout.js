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

const TOOLS = ['claude', 'codex', 'antigravity', 'local'];

/** Huecos mínimos de una columna a escala `k`: los centros no se acercan más de `pitch`, para que quepan los rótulos. */
const needs = (list, k, gap, pitch) => list.slice(1).map((n, i) => Math.max(gap, pitch - (n.v + list[i].v) * k / 2));

/**
 * Tres columnas (herramienta, proyecto, conversación) que ocupan las tres todo el alto `h`, a una misma escala.
 * Una columna de un solo nodo se estira hasta llenarlo. Las cintas van por herramienta de punta a punta: a la izquierda
 * una por herramienta y proyecto (con el tramo de cada conversación), a la derecha una por conversación y herramienta.
 */
export function layoutFlow(rows, h, { window = 'd7', rows: room = 24, projects = 6, gap = 9 } = {}) {
  // una herramienta que no se conozca cuenta como modelo local, en vez de quedarse sin columna
  const live = rows.map((r) => ({ ...r, tool: TOOLS.includes(r.tool) ? r.tool : 'local', v: r[window] })).filter((r) => r.v > 0);
  if (!live.length) return null;
  const proj = group(live, (r) => r.project, projects, OTHERS);
  const total = live.reduce((n, r) => n + r.v, 0);
  const named = relevant(live, proj.of, total, room - new Set(live.map(proj.of)).size);
  const right = new Map();
  for (const r of live) {
    const p = proj.of(r), id = named.has(r.id) ? r.id : `rest:${p}`;
    const node = right.get(id) || { id, project: p, title: r.title, v: 0, n: 0, only: r.id, by: {}, members: [] };
    node.v += r.v; node.n++; node.members.push({ id: r.id, tool: r.tool, v: r.v }); node.by[r.tool] = (node.by[r.tool] || 0) + r.v; right.set(id, node);
  }
  // un grupo de uno no es un grupo: sale con su nombre
  for (const node of right.values()) if (node.n === 1) node.id = node.only;
  // «más» solo si en ese proyecto ya se ha nombrado a alguno; `alone`: es todo lo de su proyecto
  const all = [...right.values()];
  const spoken = new Set(all.filter((n) => !n.id.startsWith('rest:')).map((n) => n.project));
  for (const node of all) {
    node.more = spoken.has(node.project);
    node.alone = all.filter((n) => n.project === node.project).length === 1;
  }

  const sum = (list) => list.reduce((n, r) => n + r.v, 0);
  const column = (names, pick) => names.map((name) => {
    const own = live.filter((r) => pick(r) === name), by = {};
    for (const r of own) by[r.tool] = (by[r.tool] || 0) + r.v;
    return { name, v: sum(own), by };
  }).filter((n) => n.v > 0);
  const pNames = [...proj.top].sort((a, b) => proj.sum.get(b) - proj.sum.get(a)).concat(OTHERS);
  const P = column(pNames, proj.of);
  const T = column(TOOLS, (r) => r.tool).sort((a, b) => b.v - a.v);
  const order = T.map((t) => t.name);
  const C = all.sort((a, b) => pNames.indexOf(a.project) - pNames.indexOf(b.project) || Number(a.id.startsWith('rest:')) - Number(b.id.startsWith('rest:')) || b.v - a.v);

  const columns = [[T, 34], [P, 24], [C, 17]].map(([list, pitch]) => ({ list, pitch: Math.min(pitch, h / list.length) }));
  // la mayor escala a la que las tres columnas caben
  let lo = 0, hi = h / total;
  for (let i = 0; i < 40; i++) {
    const k = (lo + hi) / 2;
    if (columns.every(({ list, pitch }) => sum(list) * k + needs(list, k, gap, pitch).reduce((n, g) => n + g, 0) <= h)) lo = k; else hi = k;
  }
  const k = lo;
  for (const { list, pitch } of columns) {
    const scale = list.length === 1 ? h / total : k, min = needs(list, scale, gap, pitch);
    const slack = list.length > 1 ? (h - sum(list) * scale - min.reduce((n, g) => n + g, 0)) / (list.length - 1) : 0;
    let y = 0;
    list.forEach((n, i) => { n.y = y; n.h = n.v * scale; n.k = scale; n.in = 0; n.out = 0; y += n.h + (min[i] || 0) + slack; });
  }

  const ribbons = [];
  for (const p of P) for (const t of T) {
    const v = sum(live.filter((r) => proj.of(r) === p.name && r.tool === t.name));
    if (!v) continue;
    const y0 = t.y + t.out, y1 = p.y + p.in, parts = [];
    // dentro de la cinta, el tramo de cada conversación, en el mismo orden en que salen por la derecha
    let off = 0;
    for (const c of C) {
      const own = c.project === p.name && c.by[t.name];
      if (!own) continue;
      parts.push({ talk: c.id, v: own, y0: y0 + off * t.k, h0: own * t.k, y1: y1 + off * p.k, h1: own * p.k });
      off += own;
    }
    ribbons.push({ side: 0, tool: t.name, project: p.name, v, y0, h0: v * t.k, y1, h1: v * p.k, parts });
    t.out += v * t.k; p.in += v * p.k;
  }
  for (const c of C) {
    const p = P.find((x) => x.name === c.project), cs = c.h / c.v;
    for (const tool of order) {
      const v = c.by[tool];
      if (!v) continue;
      ribbons.push({ side: 1, tool, project: p.name, talk: c.id, v, y0: p.y + p.out, h0: v * p.k, y1: c.y + c.in, h1: v * cs });
      p.out += v * p.k; c.in += v * cs;
    }
  }
  return { total, order, tools: T, projects: P, talks: C, ribbons };
}
