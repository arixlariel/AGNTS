// La lámina Caudal, que sube desde abajo sobre el lienzo: por dónde se van los tokens.
// Se pinta a la acuarela y solo cuando cambia algo. A la izquierda del proyecto el color es el de la herramienta;
// a la derecha, el que tiene ahora cada conversación en el lienzo.
import { TAU, hashStr, mix, rgba, rngf } from './math-art.js';
import { layoutFlow, naturalHeight } from './sheets-layout.js';
import { HARNESS_PIGMENT } from './watercolor-ui.js';
import { TOOL_NAME } from '../../shared/palette.js';
import { fmtTok } from '../../shared/format.js';

const INK = '#2a241e', DIM = '#746a5d';
// Los colores de cada herramienta, los mismos que en el menú: uno o varios
const official = (tool) => [].concat((HARNESS_PIGMENT[tool] || HARNESS_PIGMENT.local)[0]);
// a lo largo de una cinta empiezan y acaban en el mismo, así se unen sin salto en cada nodo
const course = (tool) => { const c = official(tool); return c.length > 1 ? [...c, c[0]] : c; };
const at = (colors, p) => {
  const i = Math.min(colors.length - 2, Math.floor(p * (colors.length - 1)));
  return i < 0 ? colors[0] : mix(colors[i], colors[i + 1], p * (colors.length - 1) - i);
};
const SERIF = '"Iowan Old Style","Palatino Linotype",Georgia,serif';

export function createSheet({ scene, colorOf, onPick, onToggle }) {
  const box = document.createElement('section');
  box.className = 'sheet'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Caudal');
  box.innerHTML = `<div class="sheet-mist"></div><canvas class="sheet-art" aria-hidden="true"></canvas><div class="sheet-ground" aria-hidden="true"><canvas></canvas></div>
    <header><h2>Caudal</h2></header>
    <div class="sheet-win" role="group" aria-label="Periodo"><button data-win="h5">5 horas</button><button data-win="d7">7 días</button></div>
    <div class="sheet-body"><div class="sheet-stage"><canvas></canvas></div></div>`;
  document.body.append(box);
  const [mist, art, ground] = box.children;
  const lines = ground.firstElementChild;
  let drawn = '', watch = 0;
  const stage = box.querySelector('.sheet-stage'), canvas = stage.firstElementChild;
  let open = false, data = null, sig = '', win = 'd7', flow = null, lit = null, timer = 0, ticket = 0, leaving = 0;
  const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const size = (c, w, h) => {
    c.width = Math.round(w * dpr()); c.height = Math.round(h * dpr()); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const g = c.getContext('2d'); g.setTransform(dpr(), 0, 0, dpr(), 0, 0); return g;
  };

  // Papel translúcido de borde pintado, con una orilla de agua por encima
  function paper() {
    const w = box.clientWidth, h = box.clientHeight, g = size(art, w, h), r = rngf(311);
    const p1 = r.U(0, TAU), p2 = r.U(0, TAU), edge = [];
    for (let x = -12; x <= w + 12; x += 12) edge.push([x, 24 + Math.sin(x / 190 + p1) * 9 + Math.sin(x / 67 + p2) * 4 + r.G() * 1.4]);
    const trace = (dy, jitter = 0) => {
      g.beginPath();
      edge.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y + dy + (jitter ? r.G() * jitter : 0)));
    };
    const shape = (dy, jitter) => { trace(dy, jitter); g.lineTo(w + 12, h + 12); g.lineTo(-12, h + 12); g.closePath(); };
    g.clearRect(0, 0, w, h);
    shape(-12, 2); g.fillStyle = 'rgba(197,212,214,0.4)'; g.fill();
    shape(0); g.fillStyle = 'rgba(236,232,220,0.9)'; g.fill();
    trace(0); g.strokeStyle = 'rgba(122,98,66,0.5)'; g.lineWidth = 1; g.lineJoin = 'round'; g.stroke();
    mist.style.clipPath = ground.style.clipPath = `polygon(${edge.map(([x, y]) => `${x}px ${y}px`).join(',')},${w}px ${h}px,0 ${h}px)`;
  }
  // Las curvas son las del terreno que queda justo debajo, con la misma cámara: se rehacen al moverla o acercarse
  function follow() {
    watch = requestAnimationFrame(follow);
    const w = box.clientWidth, h = box.clientHeight, key = `${scene.contoursKey},${w},${h}`;
    if (key === drawn) return;
    drawn = key;
    const g = size(lines, w, h);
    scene.contours(g, 0, innerHeight - h, w, h, dpr(), 0.8);
  }

  const text = (g, str, x, y, { size: px = 13, bold = false, italic = false, color = INK, align = 'left', max = 0, tail = '' } = {}) => {
    g.font = `${italic ? 'italic ' : ''}${bold ? 700 : 500} ${px}px ${SERIF}`; g.textAlign = align; g.textBaseline = 'middle';
    let s = String(str);
    if (max && g.measureText(s).width > max) { // `tail` es un final que no se recorta
      s = s.slice(0, s.length - tail.length);
      while (s.length > 1 && g.measureText(`${s}…${tail}`).width > max) s = s.slice(0, -1);
      s = `${s.trimEnd()}…${tail}`;
    }
    g.fillStyle = color; g.fillText(s, x, y);
  };
  /* ── Caudal ── */
  // Una cinta de aguada húmeda, con grano y curvas de nivel por dentro: cuanto más ancha, más curvas
  const outline = (x0, y0, h0, x1, y1, h1, q = () => 0, p = new Path2D()) => {
    const mid = (x0 + x1) / 2;
    p.moveTo(x0, y0); p.bezierCurveTo(mid + q() * 4, y0 + q(), mid + q() * 4, y1 + q(), x1, y1);
    p.lineTo(x1, y1 + h1); p.bezierCurveTo(mid + q() * 4, y1 + h1 + q(), mid + q() * 4, y0 + h0 + q(), x0, y0 + h0);
    p.closePath();
    return p;
  };
  function ribbon(g, x0, y0, h0, x1, y1, h1, color, seed) {
    const r = rngf(seed), mid = (x0 + x1) / 2;
    h0 = Math.max(1.6, h0); h1 = Math.max(1.6, h1);
    const cols = [].concat(color);
    // paradas de opacidad y de color en un mismo degradado
    const along = (stops, tone = (c) => c) => {
      const f = g.createLinearGradient(x0, 0, x1, 0);
      const alpha = (p) => {
        const i = Math.max(1, stops.findIndex(([q]) => q >= p)), [p0, a0] = stops[i - 1], [p1, a1] = stops[i];
        return a0 + (a1 - a0) * Math.min(1, Math.max(0, (p - p0) / (p1 - p0 || 1)));
      };
      const where = new Set([...stops.map(([p]) => p), ...cols.map((_, i) => i / Math.max(1, cols.length - 1))]);
      for (const p of [...where].sort((a, b) => a - b)) f.addColorStop(p, rgba(tone(at(cols, p)), alpha(p)));
      return f;
    };
    // la aguada entra y sale de cada nodo poco a poco, sin canto
    const lip = Math.min(0.2, 16 / Math.max(1, x1 - x0));
    g.fillStyle = along([[0, 0.012], [lip, 0.055], [1 - lip, 0.055], [1, 0.012]]);
    const jitter = Math.min(3, 1 + (h0 + h1) * 0.02);
    for (let l = 0; l < 14; l++) g.fill(outline(x0, y0, h0, x1, y1, h1, () => r.G() * jitter));
    const shade = (c) => mix(c, '#1c1410', 0.3), dark = shade(cols[0]), soft = Math.min(0.4, 46 / Math.max(1, x1 - x0));
    const fade = (a) => along([[0, 0], [soft, a], [1 - soft, a], [1, 0]], shade);
    g.fillStyle = rgba(dark, 0.16);
    for (let i = 0; i < Math.min(90, h0 * 1.2); i++) {
      const t = r.R(), u = 1 - t, a = u * u * u + 3 * u * u * t, b = 1 - a;
      g.beginPath(); g.arc(u * u * u * x0 + 3 * u * t * mid + t * t * t * x1, y0 * a + y1 * b + r.R() * (h0 * a + h1 * b), r.U(0.4, 1.7), 0, TAU); g.fill();
    }
    const n = Math.max(1, Math.floor(Math.min(h0, h1) / 7));
    for (let k = 0; k <= n; k++) {
      const f0 = h0 * (k / n), f1 = h1 * (k / n), w = Math.sin(k * 1.7) * 3, rim = k === 0 || k === n;
      g.beginPath(); g.moveTo(x0, y0 + f0);
      g.bezierCurveTo(mid - 30 + w * 6, y0 + f0 + w, mid + 30 - w * 6, y1 + f1 - w, x1, y1 + f1);
      g.strokeStyle = fade(rim ? 0.5 : k % 4 ? 0.22 : 0.42); g.lineWidth = rim ? 1.2 : 0.8; g.stroke();
    }
  }
  // Un nodo es un huso de pigmento, sin canto; si junta varias herramientas, cada una ocupa su parte
  // `segs` son sus colores de arriba abajo: { color, v }. `lit`, los tramos encendidos (de 0 a 1); sin él, entero
  function node(g, x, y, h, segs, lit = null) {
    const ry = Math.max(4, h / 2), all = segs.reduce((n, q) => n + q.v, 0), stops = [];
    // de un color a otro se pasa poco a poco, también en las partes pequeñas
    let start = 0;
    segs.forEach((q, i) => {
      const share = q.v / all, end = start + share;
      const blend = (other) => Math.min(share, other.v / all, 44 / Math.max(1, h)) / 2;
      const from = i ? start + blend(segs[i - 1]) : 0, to = i < segs.length - 1 ? end - blend(segs[i + 1]) : 1;
      stops.push([Math.min(1, from), q.color], [Math.min(1, Math.max(from, to)), q.color]);
      start = end;
    });
    const tone = (p) => {
      const i = stops.findIndex(([q]) => q >= p);
      if (i <= 0) return stops.at(i)[1];
      const [p0, c0] = stops[i - 1], [p1, c1] = stops[i];
      return c0 === c1 ? c0 : mix(c0, c1, (p - p0) / (p1 - p0 || 1));
    };
    const ramp = Math.min(0.2, 10 / Math.max(1, h));
    const power = (p) => (!lit ? 1 : 0.2 + 0.8 * Math.max(0, ...lit.map(([a, b]) => Math.min(1, 1 + Math.min(p - a, b - p) / ramp))));
    const where = [...stops.map(([p]) => p), ...(lit || []).flatMap(([a, b]) => [a - ramp, a, b, b + ramp])];
    const places = [...new Set(where.map((p) => Math.min(1, Math.max(0, p))))].sort((a, b) => a - b);
    const paint = (a) => {
      const f = g.createLinearGradient(0, y, 0, y + Math.max(1, h));
      for (const p of places) f.addColorStop(p, rgba(tone(p), a * power(p)));
      return f;
    };
    for (let k = 9; k >= 0; k--) {
      g.fillStyle = paint(k ? 0.04 + (9 - k) * 0.006 : 0.75);
      g.beginPath(); g.ellipse(x, y + h / 2, 3 + k * 1.4, ry + k * 1.1, 0, 0, TAU); g.fill();
    }
  }

  const toolSegs = (n, order) => order.filter((t) => n.by[t]).map((t) => ({ color: official(t)[0], v: n.by[t] }));
  // en su propio nodo la herramienta luce todos sus colores, de arriba abajo
  const ownSegs = (tool) => official(tool).map((color) => ({ color, v: 1 }));
  // lo que una conversación (o un grupo) gasta de una herramienta, repartido por el color que tiene cada una ahora
  const states = (members, tool) => {
    const sum = new Map();
    for (const m of members) if (m.tool === tool) { const c = colorOf(m.id); sum.set(c, (sum.get(c) || 0) + m.v); }
    return [...sum].sort((a, b) => b[1] - a[1]).map(([color, v]) => ({ color, v }));
  };

  // Lo señalado: una herramienta, un proyecto o una conversación. Las tres se miran igual
  const same = (a, b) => a?.kind === b?.kind && a?.id === b?.id;
  const inRibbon = (rb, s) => (s.kind === 'tool' ? rb.tool === s.id : s.kind === 'project' ? rb.project === s.id : rb.side ? rb.talk === s.id : rb.parts.some((q) => q.talk === s.id));
  // Los tramos encendidos de un nodo, en la parte de su alto por la que pasa lo señalado
  function spans(kind, n) {
    const out = [], add = (y, h) => out.push([(y - n.y) / n.h, (y - n.y + h) / n.h]);
    for (const rb of flow.L.ribbons) {
      if (kind === 'talk') { if (rb.side && rb.talk === n.id && inRibbon(rb, lit)) add(rb.y1, rb.h1); continue; }
      if (rb.side || (kind === 'tool' ? rb.tool : rb.project) !== n.name || !inRibbon(rb, lit)) continue;
      const parts = lit.kind === 'talk' ? rb.parts.filter((q) => q.talk === lit.id) : [rb];
      for (const q of parts) add(kind === 'tool' ? q.y0 : q.y1, kind === 'tool' ? q.h0 : q.h1);
    }
    // los que se tocan son uno solo
    return out.sort((a, b) => a[0] - b[0]).reduce((list, [a, b]) => {
      const last = list.at(-1);
      if (last && a <= last[1] + 0.001) last[1] = Math.max(last[1], b); else list.push([a, b]);
      return list;
    }, []);
  }

  function build(W, H) {
    const rows = data.rows || [], left = Math.min(140, Math.max(112, W * 0.14)), label = Math.min(330, Math.max(150, W * 0.28)), Y = 14;
    const L = layoutFlow(rows, H - 30, { window: win });
    if (!L) return null;
    const x0 = left, x2 = W - label - 16, x1 = x0 + (x2 - x0) * 0.46;
    const base = document.createElement('canvas'), g = size(base, W, H);
    for (const rb of L.ribbons) drawRibbon(g, L, rb, x0, x1, x2, Y);
    return { L, W, H, x0, x1, x2, Y, base, hits: [] };
  }
  function drawRibbon(g, L, rb, x0, x1, x2, Y) {
    const seed = hashStr(rb.tool + rb.project + (rb.talk || ''));
    if (!rb.side) return ribbon(g, x0, Y + rb.y0, rb.h0, x1, Y + rb.y1, rb.h1, course(rb.tool), seed);
    let off = 0;
    for (const q of states(L.talks.find((c) => c.id === rb.talk).members, rb.tool)) {
      const at0 = off / rb.v, part = q.v / rb.v;
      ribbon(g, x1, Y + rb.y0 + rb.h0 * at0, rb.h0 * part, x2, Y + rb.y1 + rb.h1 * at0, rb.h1 * part, q.color, seed + off);
      off += q.v;
    }
  }

  function draw() {
    if (!flow) return;
    const { L, W, H, x0, x1, x2, Y, base } = flow, g = size(canvas, W, H), hits = flow.hits = [];
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = lit ? 0.1 : 1; g.drawImage(base, 0, 0); g.restore();
    // encima, solo lo señalado y en sus mismos colores; de una conversación, a la izquierda solo su tramo
    const figures = [];
    if (lit) for (const rb of L.ribbons) {
      if (!inRibbon(rb, lit)) continue;
      if (lit.kind !== 'talk' || rb.side) drawRibbon(g, L, rb, x0, x1, x2, Y);
      else for (const q of rb.parts.filter((p) => p.talk === lit.id)) {
        ribbon(g, x0, Y + q.y0, q.h0, x1, Y + q.y1, q.h1, course(rb.tool), hashStr(rb.tool + lit.id));
        figures.push(q);
      }
    }
    // pinta el nodo (solo encendido el tramo señalado) y deja el rótulo encendido o apagado
    const pin = (kind, n, x, segs) => {
      const on = lit && spans(kind, n);
      g.globalAlpha = 1; node(g, x, Y + n.y, n.h, segs, on);
      g.globalAlpha = !lit || on.length ? 1 : 0.2;
    };
    for (const t of L.tools) {
      pin('tool', t, x0, ownSegs(t.name));
      const y = Math.min(H - 20, Math.max(20, Y + t.y + t.h / 2));
      text(g, TOOL_NAME[t.name], x0 - 16, y - 8, { size: 16, bold: true, align: 'right' });
      text(g, fmtTok(t.v), x0 - 16, y + 11, { italic: true, color: DIM, align: 'right' });
    }
    for (const p of L.projects) {
      pin('project', p, x1, toolSegs(p, L.order));
      const y = Y + p.y + Math.min(p.h / 2, 18), str = `${p.name}, ${fmtTok(p.v)}`;
      // entero si cabe; si no, se recorta el nombre y la cifra se queda
      const room = x2 - x1 - 34;
      text(g, str, x1 + 20, y, { size: 14, bold: true, max: room, tail: `, ${fmtTok(p.v)}` });
      const sel = { kind: 'project', id: p.name };
      hits.push({ x: x1 - 12, y: y - 10, w: 32 + Math.min(room, g.measureText(str).width), h: 20, sel }, { x: x1 - 12, y: Y + p.y - 3, w: 24, h: p.h + 6, sel });
    }
    for (const c of L.talks) {
      const rest = c.id.startsWith('rest:'), y = Y + c.y + c.h / 2, sel = { kind: 'talk', id: c.id }, open = rest ? null : c.id;
      pin('talk', c, x2, L.order.flatMap((tool) => states(c.members, tool)));
      const title = rest ? `${c.n} ${c.n === 1 ? 'agente' : 'agentes'}${c.more ? ' más' : ''}` : c.title;
      // si es todo lo de su proyecto, la cifra ya está junto al nombre del proyecto
      const amount = c.alone ? '' : fmtTok(c.v);
      const indent = Math.min(3, c.depth) * 16, tx = x2 + 22 + indent;
      if (indent) { // el codo que lo cuelga de su padre
        g.beginPath(); g.moveTo(tx - 12, y - 7); g.lineTo(tx - 12, y); g.lineTo(tx - 4, y);
        g.strokeStyle = rgba(DIM, 0.7); g.lineWidth = 1; g.stroke();
      }
      g.font = `italic 500 12px ${SERIF}`;
      // hasta el borde de la pantalla: el nombre se recorta para que la cifra entre entera
      const room = W - 10 - tx - (amount ? g.measureText(amount).width + 8 : 0);
      text(g, title, tx, y, { max: room });
      g.font = `500 13px ${SERIF}`;
      text(g, amount, tx + Math.min(room, g.measureText(title).width) + 8, y, { size: 12, italic: true, color: DIM });
      hits.push({ x: x2 - 10, y: y - 8.5, w: W - x2 + 10, h: 17, sel, open });
    }
    g.globalAlpha = 1;
    // de un proyecto, lo que ha puesto cada herramienta; si es una sola, ya lo dice su rótulo
    if (lit?.kind === 'project') {
      const into = L.ribbons.filter((rb) => !rb.side && rb.project === lit.id);
      if (into.length > 1) figures.push(...into);
    }
    // las cifras de lo señalado, escalonadas a lo ancho y cada una sobre su tramo
    figures.forEach((q, i) => {
      const t = figures.length > 1 ? 0.3 + 0.4 * (i / (figures.length - 1)) : 0.5, u = 1 - t;
      const a = u * u * u + 3 * u * u * t, b = 1 - a, mid = (x0 + x1) / 2;
      const x = u * u * u * x0 + 3 * u * t * mid + t * t * t * x1, top = Y + q.y0 * a + q.y1 * b, h = q.h0 * a + q.h1 * b;
      text(g, fmtTok(q.v), x, h >= 20 ? top + h / 2 : top - 9, { size: 13, bold: true, align: 'center' });
    });

    // señalar el nodo o el rótulo manda; si no, la cinta: a la izquierda su herramienta, a la derecha su conversación
    for (const t of L.tools) hits.push({ x: 0, y: Y + t.y - 4, w: x0 + 14, h: Math.max(36, t.h + 8), sel: { kind: 'tool', id: t.name } });
    for (const rb of [...L.ribbons].sort((a, b) => a.h0 - b.h0)) {
      const path = outline(rb.side ? x1 : x0, Y + rb.y0, rb.h0, rb.side ? x2 : x1, Y + rb.y1, rb.h1);
      hits.push({ path, sel: rb.side ? { kind: 'talk', id: rb.talk } : { kind: 'tool', id: rb.tool }, open: rb.side && !rb.talk.startsWith('rest:') ? rb.talk : null });
    }
  }

  function paint() {
    if (!open) return;
    box.querySelectorAll('[data-win]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.win === win)));
    lit = null;
    // el alto lo dicta el periodo que más pide, hasta tres cuartos de la pantalla; lo que no quepa se desplaza
    const rows = data?.rows || [], need = Math.max(440, naturalHeight(rows, 'h5'), naturalHeight(rows, 'd7'));
    const tall = `${Math.min(Math.floor(innerHeight * 0.75), stage.offsetTop + need)}px`;
    if (box.style.height !== tall) box.style.height = tall;
    paper();
    // la lámina mide lo mismo en los dos periodos; lo de dentro, lo suyo
    const W = stage.clientWidth, H = Math.max(stage.clientHeight, naturalHeight(rows, win));
    flow = data && build(W, H);
    if (flow) draw();
    else text(size(canvas, W, H), data ? 'Ningún consumo en este periodo' : 'Cargando…', stage.clientWidth / 2, H / 2, { size: 17, italic: true, color: DIM, align: 'center' });
    edges();
  }

  // sin barra de desplazamiento, lo que sigue se adivina porque el borde se desvanece
  const edges = () => {
    const more = stage.scrollHeight - stage.clientHeight - stage.scrollTop;
    stage.style.setProperty('--above', stage.scrollTop > 1 ? '26px' : '0px');
    stage.style.setProperty('--below', more > 1 ? '26px' : '0px');
  };
  stage.addEventListener('scroll', edges, { passive: true });

  async function load() {
    const mine = ++ticket;
    if (!open) return;
    try {
      const r = await fetch('/api/flow');
      if (!r.ok) return;
      const next = await r.json(), mark = JSON.stringify([next, (next.rows || []).map((row) => colorOf(row.id))]);
      if (mine !== ticket || !open || mark === sig) return;
      data = next; sig = mark; paint();
    } catch { /* se queda lo que hubiera y se vuelve a pedir */ }
  }

  function show(on) {
    if (open === on) return;
    open = on; sig = '';
    clearInterval(timer); clearTimeout(leaving); cancelAnimationFrame(watch);
    onToggle(on);
    if (!on) { // baja con lo que tenía pintado
      box.classList.remove('up');
      follow(); // mientras baja, las curvas siguen quietas sobre su sitio
      leaving = setTimeout(() => { box.hidden = true; cancelAnimationFrame(watch); }, 420);
      return;
    }
    document.activeElement?.blur?.(); // lo que se teclee ya es para la lámina
    box.hidden = false;
    stage.scrollTop = 0;
    paint(); drawn = ''; follow(); load();
    box.offsetHeight; // para que la subida arranque desde abajo
    box.classList.add('up');
    timer = setInterval(() => { if (!document.hidden) load(); }, 10_000);
  }

  const hitAt = (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, g = canvas.getContext('2d');
    return flow?.hits.find((h) => {
      if (!h.path) return x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h;
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.lineWidth = 6; // las cintas finas, con algo de margen
      const on = g.isPointInPath(h.path, x, y) || g.isPointInStroke(h.path, x, y);
      g.restore();
      return on;
    });
  };
  const light = (sel) => { if (!same(sel, lit)) { lit = sel; draw(); } };
  canvas.addEventListener('pointermove', (e) => {
    const h = hitAt(e);
    light(h?.sel || null);
    canvas.style.cursor = h?.open ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => light(null));
  canvas.addEventListener('click', (e) => { const id = hitAt(e)?.open; if (id) { show(false); onPick(id); } });
  // la rueda desplaza desde cualquier punto de la lámina, también sobre el título y los botones
  box.addEventListener('wheel', (e) => {
    if (stage.contains(e.target) || e.ctrlKey) return;
    stage.scrollTop += e.deltaY * [1, 33, 400][e.deltaMode];
    e.preventDefault();
  }, { passive: false });
  box.addEventListener('click', (e) => {
    e.stopPropagation(); // que no cierre el menú que hay debajo
    const period = e.target.closest('[data-win]');
    if (period) { win = period.dataset.win; paint(); }
  });
  let resizing = 0;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (open) paint(); }, 150); });
  // pulsar fuera de la lámina solo la baja: nada de lo que hay debajo, menú incluido, se entera
  document.addEventListener('click', (e) => { if (open && !e.composedPath().includes(box)) { e.stopPropagation(); e.preventDefault(); show(false); } }, true);

  return { show, toggle: () => show(!open), get open() { return open; } };
}
