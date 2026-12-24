// Geometría de la lámina Caudal. Sin DOM.

const TOOLS = ['claude', 'codex', 'antigravity', 'local'];
const sum = (list) => list.reduce((n, r) => n + r.v, 0);
const by = (list, key) => {
  const out = new Map();
  for (const r of list) { if (!out.has(key(r))) out.set(key(r), []); out.get(key(r)).push(r); }
  return out;
};
const read = (rows, window) => rows
  // una herramienta que no se conozca cuenta como modelo local, en vez de quedarse sin columna
  .map((r) => ({ ...r, tool: TOOLS.includes(r.tool) ? r.tool : 'local', v: r[window] })).filter((r) => r.v > 0);

/**
 * Las conversaciones que salen con su nombre: todas las que se llevan al menos un 2 % de lo de su proyecto, la que más
 * gasta de cada herramienta en él (si ese gasto pesa algo en el total) y los padres de las anteriores, sin tope.
 */
function relevant(live) {
  const total = sum(live), named = new Set(), byId = new Map(live.map((r) => [r.id, r]));
  for (const list of by(live, (r) => r.project).values()) {
    const all = sum(list);
    for (const r of list) if (r.v >= all * 0.02) named.add(r.id);
    for (const own of by(list, (r) => r.tool).values()) if (sum(own) >= total * 0.02) named.add(own.reduce((a, b) => (b.v > a.v ? b : a)).id);
  }
  for (const id of [...named]) {
    for (let p = byId.get(byId.get(id).parent), n = 0; p && n < 8; p = byId.get(p.parent), n++) if (p.project === byId.get(id).project) named.add(p.id);
  }
  return named;
}

/** Huecos mínimos de una columna a escala `k`: los centros no se acercan más de `pitch`, para que quepan los rótulos. */
const needs = (list, k, gap, pitch) => list.slice(1).map((n, i) => Math.max(gap, pitch - (n.v + list[i].v) * k / 2));

/** Las conversaciones (o grupos) de la columna derecha: por proyecto, por herramienta y cada subagente bajo su padre. */
function talksOf(live) {
  const named = relevant(live), right = new Map();
  for (const r of live) {
    const id = named.has(r.id) ? r.id : `rest:${r.project}`;
    const node = right.get(id) || { id, project: r.project, title: r.title, parent: r.parent, v: 0, n: 0, only: r.id, by: {}, members: [] };
    node.v += r.v; node.n++; node.members.push({ id: r.id, tool: r.tool, v: r.v }); node.by[r.tool] = (node.by[r.tool] || 0) + r.v; right.set(id, node);
  }
  // un grupo de uno no es un grupo: sale con su nombre
  for (const node of right.values()) if (node.n === 1) node.id = node.only;
  return [...right.values()];
}

/** El alto que pide un periodo para que cada rótulo tenga su línea. */
export function naturalHeight(rows, window = 'd7') {
  const live = read(rows, window);
  if (!live.length) return 0;
  return talksOf(live).length * 19 + new Set(live.map((r) => r.project)).size * 14 + 140;
}

/**
 * Tres columnas (herramienta, proyecto, conversación) que ocupan las tres todo el alto `h`, a una misma escala.
 * Una columna de un solo nodo se estira hasta llenarlo. Las cintas van por herramienta de punta a punta: a la izquierda
 * una por herramienta y proyecto (con el tramo de cada conversación), a la derecha una por conversación y herramienta.
 * En el nodo de un proyecto lo que entra y lo que sale de cada herramienta ocupan el mismo sitio.
 */
export function layoutFlow(rows, h, { window = 'd7', gap = 9 } = {}) {
  const live = read(rows, window);
  if (!live.length) return null;
  const total = sum(live), all = talksOf(live);
  // «más» solo si en ese proyecto ya se ha nombrado a alguno; `alone`: es todo lo de su proyecto
  const spoken = new Set(all.filter((n) => !n.id.startsWith('rest:')).map((n) => n.project));
  for (const node of all) {
    node.more = spoken.has(node.project);
    node.alone = all.filter((n) => n.project === node.project).length === 1;
  }

  const column = (groups) => [...groups].map(([name, own]) => {
    const tools = {};
    for (const r of own) tools[r.tool] = (tools[r.tool] || 0) + r.v;
    return { name, v: sum(own), by: tools };
  }).sort((a, b) => b.v - a.v);
  const P = column(by(live, (r) => r.project)), T = column(by(live, (r) => r.tool));
  const order = T.map((t) => t.name);

  // cada subagente va detrás de su padre, con sangría; las familias, juntas por herramienta y de más a menos
  const byId = new Map(all.map((n) => [n.id, n]));
  const dad = (n) => { const p = byId.get(n.parent); return p && p !== n && p.project === n.project ? p : null; };
  const lead = (n) => Object.keys(n.by).sort((a, b) => n.by[b] - n.by[a])[0];
  const kids = by(all.filter(dad), (n) => dad(n).id), C = [];
  const family = (n) => n.v + (kids.get(n.id) || []).reduce((s, k) => s + family(k), 0);
  const put = (n, depth) => {
    n.depth = depth || (n.parent && !n.id.startsWith('rest:') ? 1 : 0); C.push(n);
    for (const k of (kids.get(n.id) || []).sort((a, b) => b.v - a.v)) put(k, depth + 1);
  };
  const isRest = (n) => Number(n.id.startsWith('rest:'));
  for (const p of P) {
    all.filter((n) => n.project === p.name && !dad(n))
      .sort((a, b) => isRest(a) - isRest(b) || order.indexOf(lead(a)) - order.indexOf(lead(b)) || family(b) - family(a))
      .forEach((n) => put(n, 0));
  }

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
    const v = sum(live.filter((r) => r.project === p.name && r.tool === t.name));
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
  for (const p of P) for (const tool of order) for (const c of C) {
    const v = c.project === p.name && c.by[tool];
    if (!v) continue;
    const cs = c.h / c.v;
    ribbons.push({ side: 1, tool, project: p.name, talk: c.id, v, y0: p.y + p.out, h0: v * p.k, y1: c.y + c.in, h1: v * cs });
    p.out += v * p.k; c.in += v * cs;
  }
  return { total, order, tools: T, projects: P, talks: C, ribbons };
}
