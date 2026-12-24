// Las dos láminas, que suben desde abajo sobre el lienzo: Caudal (por dónde se van los tokens) y Huellas (qué archivos toca cada agente).
// Se pintan a la acuarela y solo cuando cambia algo; el color de un agente es el mismo que en el lienzo.
import { TAU, hashStr, mix, rgba, rngf, wc, wcBlob } from './math-art.js';
import { paintEntry } from './watercolor-ui.js';
import { layoutFlow, pack, split } from './sheets-layout.js';
import { TOOL_NAME } from '../../shared/palette.js';
import { esc, fmtTok } from '../../shared/format.js';

const INK = '#2a241e', DIM = '#746a5d', PAPER = '#e9e8e3', EARTH = '#a8957a';
const SERIF = '"Iowan Old Style","Palatino Linotype",Georgia,serif';
const NAMES = { flow: 'Caudal', prints: 'Huellas' };

export function createSheets({ colorOf, entryHTML, sessionOf, onPick, onToggle }) {
  const box = document.createElement('section');
  box.className = 'sheet'; box.hidden = true; box.setAttribute('role', 'dialog');
  box.innerHTML = `<div class="sheet-mist"></div><canvas class="sheet-art" aria-hidden="true"></canvas>
    <header><div class="sheet-tabs">${Object.entries(NAMES).map(([id, name]) => `<button data-sheet="${id}">${name}</button>`).join('')}</div></header>
    <div class="sheet-win" role="group" aria-label="Periodo"><button data-win="h5">5 horas</button><button data-win="d7">7 días</button></div>
    <button class="sheet-close" title="Cerrar (Esc)" aria-label="Cerrar">×</button>
    <div class="sheet-body"><div class="sheet-stage"><canvas></canvas></div><div class="sheet-side"></div></div>`;
  // fuera de la lámina: dentro, su desplazamiento le cambiaría el sitio
  const tip = document.createElement('div'); tip.className = 'sheet-tip'; tip.hidden = true;
  document.body.append(box, tip);
  const [mist, art] = box.children;
  const stage = box.querySelector('.sheet-stage'), canvas = stage.firstElementChild, side = box.querySelector('.sheet-side');
  let open = null, data = null, sig = '', win = 'd7', hits = [], lit = null, layers = null, timer = 0, ticket = 0, leaving = 0;
  const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const size = (c, w, h) => {
    c.width = Math.round(w * dpr()); c.height = Math.round(h * dpr()); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const g = c.getContext('2d'); g.setTransform(dpr(), 0, 0, dpr(), 0, 0); return g;
  };

  // Papel translúcido de borde pintado, con curvas de nivel como el terreno del lienzo
  function paper() {
    const w = box.clientWidth, h = box.clientHeight, g = size(art, w, h), r = rngf(311);
    const p1 = r.U(0, TAU), p2 = r.U(0, TAU), edge = [];
    for (let x = -12; x <= w + 12; x += 12) edge.push([x, 24 + Math.sin(x / 190 + p1) * 9 + Math.sin(x / 67 + p2) * 4 + r.G() * 1.4]);
    const shape = (dy, jitter = 0) => {
      g.beginPath();
      edge.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y + dy + (jitter ? r.G() * jitter : 0)));
      g.lineTo(w + 12, h + 12); g.lineTo(-12, h + 12); g.closePath();
    };
    g.clearRect(0, 0, w, h);
    for (let l = 0; l < 5; l++) { shape(-12 + l * 3, 2.4); g.fillStyle = rgba(l % 2 ? '#d5c8ac' : '#c3d0d3', 0.11); g.fill(); }
    shape(0); g.fillStyle = rgba(PAPER, 0.8); g.fill();
    g.save(); shape(0); g.clip();
    for (let i = 0; i < 9; i++) wcBlob(g, r, r.U(0, w), r.U(0, h), r.U(0.12, 0.3) * w, r.U(0.18, 0.4) * h, ['#f6f1e6', '#d9cdb2', '#b9cbd1'][i % 3], 6, 0.045);
    contours(g, w, h);
    g.restore();
    g.lineJoin = 'round';
    for (const [dy, a, lw] of [[0, 0.34, 1], [2.5, 0.14, 2.4]]) {
      g.beginPath(); edge.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y + dy + r.G() * 0.5));
      g.strokeStyle = rgba('#5a4a36', a); g.lineWidth = lw; g.stroke();
    }
    mist.style.clipPath = `polygon(${edge.map(([x, y]) => `${x}px ${y}px`).join(',')},${w}px ${h}px,0 ${h}px)`;
  }
  function contours(g, w, h) {
    const r = rngf(907), C = 14, nx = Math.ceil(w / C) + 1, ny = Math.ceil(h / C) + 1;
    const hills = Array.from({ length: 11 }, () => [r.U(0, w), r.U(0, h), r.U(90, 260), r.U(-0.6, 1)]);
    const z = Array.from({ length: ny }, (_, j) => Array.from({ length: nx }, (_, i) => hills.reduce((v, [x, y, s, a]) => v + a * Math.exp(-((i * C - x) ** 2 + (j * C - y) ** 2) / (s * s)), 0)));
    for (let k = -5; k <= 14; k++) {
      const level = k * 0.11 + 0.013;
      g.beginPath();
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], cuts = [];
        for (let e = 0; e < 4; e++) {
          const [ax, ay] = q[e], [bx, by] = q[(e + 1) % 4], a = z[ay][ax] - level, b = z[by][bx] - level;
          if (a > 0 !== b > 0) { const t = a / (a - b); cuts.push([(ax + (bx - ax) * t) * C, (ay + (by - ay) * t) * C]); }
        }
        for (let c = 0; c + 1 < cuts.length; c += 2) { g.moveTo(...cuts[c]); g.lineTo(...cuts[c + 1]); }
      }
      g.strokeStyle = rgba('#6d5a40', k % 5 ? 0.09 : 0.17); g.lineWidth = k % 5 ? 0.8 : 1.1; g.stroke();
    }
  }

  const text = (g, str, x, y, { size: px = 13, bold = false, italic = false, color = INK, align = 'left', max = 0, halo = true } = {}) => {
    g.font = `${italic ? 'italic ' : ''}${bold ? 700 : 500} ${px}px ${SERIF}`; g.textAlign = align; g.textBaseline = 'middle';
    let s = String(str);
    if (max && g.measureText(s).width > max) { while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); s += '…'; }
    if (halo) { g.lineJoin = 'round'; g.lineWidth = 3.5; g.strokeStyle = rgba(PAPER, 0.8); g.strokeText(s, x, y); }
    g.fillStyle = color; g.fillText(s, x, y);
  };
  // cada forma se pinta una vez en su propia capa; al señalar algo solo se vuelven a componer
  const layer = (w, h, keys, paint) => {
    const c = document.createElement('canvas'), g = size(c, w, h);
    paint(g);
    layers.push({ c, keys, w, h });
  };
  function compose() {
    const g = canvas.getContext('2d');
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    for (const l of layers) { g.globalAlpha = !lit || !l.keys || l.keys.includes(lit) ? 1 : 0.16; g.drawImage(l.c, 0, 0); }
    g.restore();
  }

  /* ── Caudal ── */
  // Una cinta de aguada: varias pasadas temblorosas del mismo trazo y el borde más cargado
  function ribbon(g, x0, y0, x1, y1, h, color, seed) {
    const r = rngf(seed), mid = (x0 + x1) / 2, hh = Math.max(1.6, h);
    for (let l = 0; l < 9; l++) {
      const j = () => r.G() * Math.min(2.6, 0.8 + hh * 0.03), a = j(), b = j(), c = j(), d = j();
      g.beginPath();
      g.moveTo(x0, y0 + a); g.bezierCurveTo(mid + j() * 4, y0 + a, mid + j() * 4, y1 + b, x1, y1 + b);
      g.lineTo(x1, y1 + hh + c); g.bezierCurveTo(mid + j() * 4, y1 + hh + c, mid + j() * 4, y0 + hh + d, x0, y0 + hh + d);
      g.closePath();
      g.fillStyle = rgba(color, 0.042); g.fill();
      if (l === 8) { g.strokeStyle = rgba(mix(color, '#1c1410', 0.25), 0.34); g.lineWidth = 0.9; g.stroke(); }
    }
  }
  function node(g, x, y, h, color, seed) {
    const r = rngf(seed);
    for (let l = 0; l < 4; l++) { g.fillStyle = rgba(color, 0.42); g.beginPath(); g.roundRect(x - 5 + r.G(), y - 1 + r.G(), 10, Math.max(3, h + 2), 4); g.fill(); }
  }
  function paintFlow(W, H) {
    const rows = data.rows || [], left = 140, label = Math.min(330, Math.max(210, W * 0.28));
    const L = layoutFlow(rows, H - 24, { window: win, talks: H > 460 ? 11 : 6, projects: H > 460 ? 6 : 4, gap: H > 620 ? 16 : 9 });
    size(canvas, W, H);
    if (!L) return false;
    const x0 = left, x2 = W - label - 16, x1 = x0 + (x2 - x0) * 0.46, Y = 12;
    const tint = (id) => (id.startsWith('rest:') ? EARTH : colorOf(id));
    for (const rb of L.ribbons) {
      const talk = rb.side ? L.talks.find((c) => c.id === rb.to) : null, seed = hashStr(rb.from + rb.to);
      const keys = rb.side ? [rb.to, `p:${rb.from}`] : [`t:${rb.from}`, `p:${rb.to}`, ...L.talks.filter((c) => c.project === rb.to).map((c) => c.id)];
      layer(W, H, keys, (g) => ribbon(g, rb.side ? x1 : x0, Y + rb.y0, rb.side ? x2 : x1, Y + rb.y1, rb.h, talk ? tint(talk.id) : EARTH, seed));
    }
    layer(W, H, null, (g) => {
      for (const t of L.tools) {
        node(g, x0, Y + t.y, t.h, INK, 5);
        const y = Y + t.y + t.h / 2;
        text(g, TOOL_NAME[t.name], x0 - 16, y - 8, { size: 16, bold: true, align: 'right' });
        text(g, fmtTok(t.v), x0 - 16, y + 11, { italic: true, color: DIM, align: 'right' });
      }
      let last = -99;
      for (const p of L.projects) {
        node(g, x1, Y + p.y, p.h, INK, 7);
        const y = Math.min(H - 10, Math.max(Y + p.y + Math.min(p.h / 2, 18), last + 20));
        last = y;
        text(g, `${p.name}, ${fmtTok(p.v)}`, x1 + 14, y, { size: 14, bold: true });
      }
      // los rótulos no se pisan: hacia abajo y, si no caben, de vuelta hacia arriba
      const ys = [];
      L.talks.forEach((c, i) => ys.push(Math.max(Y + c.y + c.h / 2, i ? ys[i - 1] + 17 : 0)));
      for (let i = ys.length - 1, max = H - 10; i >= 0; i--, max -= 17) ys[i] = Math.min(ys[i], max);
      for (const [i, c] of L.talks.entries()) {
        const y = ys[i];
        node(g, x2, Y + c.y, c.h, tint(c.id), hashStr(c.id));
        const title = c.id.startsWith('rest:') ? `${c.n} ${c.n === 1 ? 'conversación más' : 'conversaciones más'}` : c.title;
        const amount = fmtTok(c.v);
        g.font = `italic 500 12px ${SERIF}`;
        const room = label - g.measureText(amount).width - 12;
        text(g, title, x2 + 14, y, { max: room });
        g.font = `500 13px ${SERIF}`;
        const used = Math.min(room, g.measureText(title).width);
        text(g, amount, x2 + 14 + used + 8, y, { size: 12, italic: true, color: DIM });
        hits.push({ x: x2 - 8, y: y - 9, w: label + 24, h: 18, key: c.id, id: c.id.startsWith('rest:') ? null : c.id });
      }
    });
    for (const p of L.projects) hits.push({ x: x1 - 8, y: Y + p.y, w: 120, h: Math.max(16, p.h), key: `p:${p.name}` });
    for (const t of L.tools) hits.push({ x: 0, y: Y + t.y, w: x0 + 8, h: Math.max(30, t.h), key: `t:${t.name}` });
    return true;
  }

  /* ── Huellas ── */
  const weight = (f) => f.n + 2 * f.edits;
  const owners = (f) => Object.keys(f.by).sort((a, b) => f.by[b] - f.by[a]).filter(sessionOf);
  function paintPrints(W, H) {
    const projects = (data.projects || []).slice(0, W < 700 ? 3 : 5);
    size(canvas, W, H);
    if (!projects.length) return false;
    const shown = projects.map((p) => ({ p, v: Math.sqrt(p.total) + 4 })).sort((a, b) => b.v - a.v);
    for (const [{ p }, x, y, w, h] of split(shown, 0, 0, W, H)) {
      const cx = x + w / 2, cy = y + h / 2 + 12, rx = Math.min(w / 2 - 14, (h / 2 - 28) * 1.3), ry = Math.min(h / 2 - 28, (w / 2 - 14) * 1.3), seed = hashStr(p.name);
      layer(W, H, null, (g) => {
        const r = rngf(seed);
        wcBlob(g, r, cx, cy, rx * 0.98, ry * 1.02, '#c9b18c', 9, 0.043);
        wcBlob(g, r, cx, cy, rx * 0.8, ry * 0.82, '#f4ecdc', 4, 0.12);
      });
      const files = p.files.slice(0, Math.max(6, Math.min(44, Math.round((w * h) / 9000))));
      const spots = pack(files.map(weight), rx * 0.94, ry * 0.94, { max: Math.min(110, Math.min(rx, ry) * 0.42), gap: 6 });
      spots.forEach((s, i) => {
        const f = files[i], who = owners(f), px = cx + s.x, py = cy + s.y, fs = hashStr(p.name + f.path);
        const colors = who.map(colorOf), main = colors[0] || EARTH;
        layer(W, H, [...who, `f:${p.name}/${f.path}`], (g) => {
          const r = rngf(fs);
          wc(g, r, px, py, s.r * 0.94, mix(main, PAPER, 0.45), { layers: 16, alpha: 0.07, edge: 0.3, edgeCol: mix(main, '#1c1410', 0.3), edgeW: 1 });
          // lo que ha tocado más de uno: el color de cada otro se mete en la gota por su lado
          colors.slice(1, 4).forEach((c, n) => {
            const a = (n + 0.35) * 2.1 + (fs % 7);
            wc(g, r, px + Math.cos(a) * s.r * 0.46, py + Math.sin(a) * s.r * 0.46, s.r * 0.46, mix(c, PAPER, 0.2), { layers: 14, alpha: 0.075, edge: 0.3, edgeW: 0.8 });
          });
          if (f.edits) { g.fillStyle = rgba(INK, 0.7); g.beginPath(); g.arc(px, py - s.r * 0.56, Math.min(3, 1.2 + s.r * 0.04), 0, TAU); g.fill(); }
          if (s.r >= 19) text(g, f.name, px, py, { size: Math.min(14, Math.max(10, s.r * 0.27)), align: 'center', max: s.r * 2.1 });
        });
        hits.push({ x: px, y: py, r: s.r, key: `f:${p.name}/${f.path}`, id: who[0], tip: { title: f.path, lines: who.slice(0, 4).map((id) => [colorOf(id), sessionOf(id).title, f.by[id]]) } });
      });
      layer(W, H, null, (g) => {
        const title = `${p.name}`, count = `${p.total} ${p.total === 1 ? 'archivo' : 'archivos'}`;
        text(g, title, cx, y + 18, { size: 17, bold: true, align: 'center', max: w - 24 });
        text(g, count, cx, y + 36, { size: 12, italic: true, color: DIM, align: 'center' });
      });
    }
    return true;
  }
  // quién es cada color: las mismas entradas pintadas del menú y del lienzo
  function paintSide() {
    const sum = new Map();
    for (const p of data.projects || []) for (const f of p.files) for (const [id, n] of Object.entries(f.by)) sum.set(id, (sum.get(id) || 0) + n);
    const list = [...sum.keys()].filter(sessionOf).sort((a, b) => sum.get(b) - sum.get(a)).slice(0, 9);
    side.innerHTML = list.map((id) => `<button class="lab" data-item="${esc(id)}" data-c="${colorOf(id)}"><canvas aria-hidden="true"></canvas><span class="oname">${entryHTML(sessionOf(id))}</span></button>`).join('');
    side.querySelectorAll('.lab').forEach((el) => paintEntry(el.firstElementChild, el, el.dataset.item));
  }

  function paint() {
    if (!open) return;
    box.dataset.sheet = open;
    box.setAttribute('aria-label', NAMES[open]);
    box.querySelectorAll('[data-sheet]').forEach((b) => b.setAttribute?.('aria-pressed', String(b.dataset.sheet === open)));
    box.querySelectorAll('[data-win]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.win === win)));
    hits = []; layers = []; lit = null; tip.hidden = true;
    side.innerHTML = '';
    if (open === 'prints' && data) paintSide(); // antes de medir: le quita sitio al dibujo
    // Caudal no cabe en menos: en un móvil se desliza de lado
    const W = Math.max(open === 'flow' ? 760 : 320, stage.clientWidth), H = Math.max(360, stage.clientHeight);
    const drawn = data && (open === 'flow' ? paintFlow(W, H) : paintPrints(W, H));
    if (!drawn) {
      size(canvas, W, H);
      layer(W, H, null, (g) => text(g, !data ? 'Cargando…' : open === 'flow' ? 'Ningún consumo en este periodo' : 'Ningún archivo tocado en las últimas 24 horas', W / 2, H / 2, { size: 17, italic: true, color: DIM, align: 'center' }));
    }
    compose();
  }

  async function load() {
    const id = open, mine = ++ticket;
    if (!id) return;
    try {
      const r = await fetch(id === 'flow' ? '/api/flow' : '/api/footprints');
      if (!r.ok) return;
      const next = await r.json(), mark = id + JSON.stringify(next);
      if (mine !== ticket || id !== open || mark === sig) return;
      data = next; sig = mark; paint();
    } catch { /* se queda lo que hubiera y se vuelve a pedir */ }
  }

  function show(id) {
    if (open === id) return;
    const was = open;
    open = id; sig = ''; tip.hidden = true;
    clearInterval(timer); clearTimeout(leaving);
    onToggle(Boolean(id));
    if (!id) { // baja con lo que tenía pintado
      box.classList.remove('up');
      leaving = setTimeout(() => { box.hidden = true; }, 420);
      return;
    }
    data = null;
    box.hidden = false;
    if (!was) paper();
    paint(); load();
    box.offsetHeight; // para que la subida arranque desde abajo
    box.classList.add('up');
    timer = setInterval(() => { if (!document.hidden) load(); }, 10_000);
  }

  const hitAt = (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    return hits.find((h) => (h.r ? (x - h.x) ** 2 + (y - h.y) ** 2 <= h.r ** 2 : x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h));
  };
  const light = (key) => { if (key !== lit) { lit = key; compose(); } };
  canvas.addEventListener('pointermove', (e) => {
    const h = hitAt(e);
    light(h?.key || null);
    canvas.style.cursor = h?.id ? 'pointer' : 'default';
    tip.hidden = !h?.tip;
    if (!h?.tip) return;
    tip.innerHTML = `<b>${esc(h.tip.title)}</b>${h.tip.lines.map(([c, title, n]) => `<div><i style="background:${c}"></i>${esc(title)} <small>${n}</small></div>`).join('')}`;
    tip.style.left = `${Math.min(innerWidth - tip.offsetWidth - 12, e.clientX + 16)}px`;
    tip.style.top = `${Math.min(innerHeight - tip.offsetHeight - 12, e.clientY + 16)}px`;
  });
  canvas.addEventListener('pointerleave', () => { light(null); tip.hidden = true; });
  canvas.addEventListener('click', (e) => { const id = hitAt(e)?.id; if (id) { show(null); onPick(id); } });
  for (const ev of ['pointerover', 'focusin']) side.addEventListener(ev, (e) => { const el = e.target.closest('[data-item]'); if (el) light(el.dataset.item); });
  for (const ev of ['pointerleave', 'focusout']) side.addEventListener(ev, () => light(null));
  box.addEventListener('click', (e) => {
    e.stopPropagation(); // que no cierre el menú que hay debajo
    const item = e.target.closest('[data-item]'), tab = e.target.closest('button[data-sheet]'), period = e.target.closest('[data-win]');
    if (item) { show(null); onPick(item.dataset.item); }
    else if (tab) show(tab.dataset.sheet);
    else if (period) { win = period.dataset.win; paint(); }
    else if (e.target.closest('.sheet-close')) show(null);
  });
  let resizing = 0;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (open) { paper(); paint(); } }, 150); });

  return { show, toggle: (id) => show(open === id ? null : id), get open() { return open; } };
}
