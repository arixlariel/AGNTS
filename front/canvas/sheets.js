// La lámina Caudal, que sube desde abajo sobre el lienzo: por dónde se van los tokens.
// Se pinta a la acuarela y solo cuando cambia algo; el color de un agente es el mismo que en el lienzo.
import { TAU, hashStr, mix, rgba, rngf } from './math-art.js';
import { layoutFlow } from './sheets-layout.js';
import { HARNESS_PIGMENT } from './watercolor-ui.js';
import { TOOL_NAME } from '../../shared/palette.js';
import { fmtTok } from '../../shared/format.js';

const INK = '#2a241e', DIM = '#746a5d', PAPER = '#e9e8e3', REST = '#8d857a';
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
  let open = false, data = null, sig = '', win = 'd7', hits = [], lit = null, layers = null, timer = 0, ticket = 0, leaving = 0;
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

  const text = (g, str, x, y, { size: px = 13, bold = false, italic = false, color = INK, align = 'left', max = 0 } = {}) => {
    g.font = `${italic ? 'italic ' : ''}${bold ? 700 : 500} ${px}px ${SERIF}`; g.textAlign = align; g.textBaseline = 'middle';
    let s = String(str);
    if (max && g.measureText(s).width > max) { while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); s += '…'; }
    g.fillStyle = color; g.fillText(s, x, y);
  };
  // cada forma se pinta una vez en su propia capa; al señalar algo solo se vuelven a componer
  const layer = (w, h, keys, paint, only = null) => {
    const c = document.createElement('canvas'), g = size(c, w, h);
    paint(g);
    layers.push({ c, keys, only });
  };
  function compose() {
    const g = canvas.getContext('2d');
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    for (const l of layers) { if (l.only && l.only !== lit) continue; g.globalAlpha = !lit || !l.keys || l.keys.includes(lit) ? 1 : 0.16; g.drawImage(l.c, 0, 0); }
    g.restore();
  }

  /* ── Caudal ── */
  // Una cinta de aguada húmeda, con grano y curvas de nivel por dentro: cuanto más ancha, más curvas.
  // `color` es uno o varios repartidos a lo largo, como las pinceladas de cada herramienta en el menú
  function ribbon(g, x0, y0, x1, y1, h, color, seed) {
    const cols = [].concat(color), tone = (at) => cols[Math.round(at * (cols.length - 1))];
    const along = (stops, paint) => {
      const f = g.createLinearGradient(x0, 0, x1, 0);
      for (const [at, a] of stops) f.addColorStop(at, rgba(paint(tone(at)), a));
      return f;
    };
    const r = rngf(seed), mid = (x0 + x1) / 2, hh = Math.max(1.6, h);
    const path = (j) => {
      const q = () => r.G() * j;
      g.beginPath();
      g.moveTo(x0, y0 + q()); g.bezierCurveTo(mid + q() * 4, y0 + q(), mid + q() * 4, y1 + q(), x1, y1 + q());
      g.lineTo(x1, y1 + hh + q()); g.bezierCurveTo(mid + q() * 4, y1 + hh + q(), mid + q() * 4, y0 + hh + q(), x0, y0 + hh + q());
      g.closePath();
    };
    // la aguada entra y sale de cada nodo poco a poco, sin canto
    const lip = Math.min(0.2, 16 / Math.max(1, x1 - x0));
    g.fillStyle = along([[0, 0.012], [lip, 0.055], [0.36, 0.058], [0.64, 0.058], [1 - lip, 0.06], [1, 0.012]], (c) => c);
    for (let l = 0; l < 14; l++) { path(Math.min(9, 1.5 + hh * 0.09)); g.fill(); }
    const shade = (c) => mix(c, '#1c1410', 0.3), dark = shade(cols[0]);
    const soft = Math.min(0.4, 46 / Math.max(1, x1 - x0));
    const fade = (alpha) => along([[0, 0], [soft, alpha], [0.5, alpha], [1 - soft, alpha], [1, 0]], shade);
    g.fillStyle = rgba(dark, 0.16);
    for (let i = 0; i < Math.min(90, hh * 1.2); i++) {
      const t = r.R(), u = 1 - t, a = u * u * u + 3 * u * u * t, b = 1 - a;
      g.beginPath(); g.arc(u * u * u * x0 + 3 * u * t * mid + t * t * t * x1, y0 * a + y1 * b + r.R() * hh, r.U(0.4, 1.7), 0, TAU); g.fill();
    }
    const n = Math.max(1, Math.floor(hh / 7));
    for (let k = 0; k <= n; k++) {
      const f = hh * (k / n), w = Math.sin(k * 1.7) * 3, rim = k === 0 || k === n;
      g.beginPath(); g.moveTo(x0, y0 + f);
      g.bezierCurveTo(mid - 30 + w * 6, y0 + f + w, mid + 30 - w * 6, y1 + f - w, x1, y1 + f);
      g.strokeStyle = fade(rim ? 0.5 : k % 4 ? 0.22 : 0.42); g.lineWidth = rim ? 1.2 : 0.8; g.stroke();
    }
  }
  // Un nodo es un huso de pigmento, afilado en las puntas; muchas pasadas muy tenues para que no tenga canto
  function node(g, x, y, h, color) {
    const ry = Math.max(4, h / 2), cols = [].concat(color);
    const paint = (a) => {
      if (cols.length === 1) return rgba(cols[0], a);
      const f = g.createLinearGradient(0, y, 0, y + h);
      cols.forEach((c, i) => f.addColorStop(i / (cols.length - 1), rgba(c, a)));
      return f;
    };
    for (let k = 9; k >= 0; k--) {
      g.fillStyle = paint(k ? 0.04 + (9 - k) * 0.006 : 0.45);
      g.beginPath(); g.ellipse(x, y + h / 2, 3.5 + k * 1.5, ry + k * 1.1, 0, 0, TAU); g.fill();
    }
  }
  function paintFlow(W, H) {
    const rows = data.rows || [], left = 140, label = Math.min(330, Math.max(210, W * 0.28));
    const L = layoutFlow(rows, H - 24, { window: win, rows: Math.floor((H - 24) / 18), projects: H > 460 ? 6 : 4, gap: H > 620 ? 16 : 9 });
    size(canvas, W, H);
    if (!L) return false;
    const x0 = left, x2 = W - label - 16, x1 = x0 + (x2 - x0) * 0.46, Y = 12;
    const tint = (id) => (id.startsWith('rest:') ? REST : colorOf(id));
    const pigment = (tool) => (HARNESS_PIGMENT[tool] || HARNESS_PIGMENT.local)[0];
    for (const rb of L.ribbons) {
      const talk = rb.side ? L.talks.find((c) => c.id === rb.to) : null, seed = hashStr(rb.from + rb.to);
      const keys = rb.side ? [rb.to, `p:${rb.from}`, ...talk.parts.map((q) => `t:${q.tool}`)] : [`t:${rb.from}`, `p:${rb.to}`];
      // del lado de la herramienta, su pigmento del menú; del de la conversación, el color de su estado
      layer(W, H, keys, (g) => ribbon(g, rb.side ? x1 : x0, Y + rb.y0, rb.side ? x2 : x1, Y + rb.y1, rb.h, talk ? tint(talk.id) : pigment(rb.from), seed));
    }
    // al señalar una conversación, solo se enciende la parte del caudal de cada herramienta que es suya
    for (const c of L.talks) {
      layer(W, H, null, (g) => {
        for (const q of c.parts) {
          ribbon(g, x0, Y + q.y0, x1, Y + q.y1, q.h, tint(c.id), hashStr(c.id + q.tool));
          const thin = q.h < 18, mid = Y + (q.y0 + q.y1) / 2;
          text(g, fmtTok(q.v), (x0 + x1) / 2, thin ? mid - 9 : mid + q.h / 2, { size: 13, bold: true, align: 'center', color: thin ? INK : '#f8f5ec' });
        }
      }, c.id);
    }
    layer(W, H, null, (g) => {
      for (const t of L.tools) {
        node(g, x0, Y + t.y, t.h, pigment(t.name));
        const y = Y + t.y + t.h / 2;
        text(g, TOOL_NAME[t.name], x0 - 16, y - 8, { size: 16, bold: true, align: 'right' });
        text(g, fmtTok(t.v), x0 - 16, y + 11, { italic: true, color: DIM, align: 'right' });
      }
      let last = -99;
      for (const p of L.projects) {
        node(g, x1, Y + p.y, p.h, INK);
        const y = Math.min(H - 10, Math.max(Y + p.y + Math.min(p.h / 2, 18), last + 20));
        last = y;
        text(g, `${p.name}, ${fmtTok(p.v)}`, x1 + 20, y, { size: 14, bold: true });
      }
      // los rótulos no se pisan: hacia abajo y, si no caben, de vuelta hacia arriba
      const ys = [];
      L.talks.forEach((c, i) => ys.push(Math.max(Y + c.y + c.h / 2, i ? ys[i - 1] + 17 : 0)));
      for (let i = ys.length - 1, max = H - 10; i >= 0; i--, max -= 17) ys[i] = Math.min(ys[i], max);
      for (const [i, c] of L.talks.entries()) {
        const y = ys[i];
        node(g, x2, Y + c.y, c.h, tint(c.id));
        const title = c.id.startsWith('rest:') ? `${c.n} ${c.n === 1 ? 'agente' : 'agentes'}${c.more ? ' más' : ''}` : c.title;
        const amount = fmtTok(c.v);
        g.font = `italic 500 12px ${SERIF}`;
        const room = label - g.measureText(amount).width - 12;
        text(g, title, x2 + 22, y, { max: room });
        g.font = `500 13px ${SERIF}`;
        const used = Math.min(room, g.measureText(title).width);
        text(g, amount, x2 + 22 + used + 8, y, { size: 12, italic: true, color: DIM });
        hits.push({ x: x2 - 8, y: y - 9, w: label + 24, h: 18, key: c.id, id: c.id.startsWith('rest:') ? null : c.id });
      }
    });
    for (const p of L.projects) hits.push({ x: x1 - 8, y: Y + p.y, w: 120, h: Math.max(16, p.h), key: `p:${p.name}` });
    for (const t of L.tools) hits.push({ x: 0, y: Y + t.y, w: x0 + 8, h: Math.max(30, t.h), key: `t:${t.name}` });
    return true;
  }

  function paint() {
    if (!open) return;
    box.querySelectorAll('[data-win]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.win === win)));
    hits = []; layers = []; lit = null;
    // no cabe en menos: en un móvil se desliza de lado
    const W = Math.max(760, stage.clientWidth), H = Math.max(360, stage.clientHeight);
    if (!(data && paintFlow(W, H))) {
      size(canvas, W, H);
      layer(W, H, null, (g) => text(g, data ? 'Ningún consumo en este periodo' : 'Cargando…', stage.clientWidth / 2, H / 2, { size: 17, italic: true, color: DIM, align: 'center' }));
    }
    compose();
  }

  async function load() {
    const mine = ++ticket;
    if (!open) return;
    try {
      const r = await fetch('/api/flow');
      if (!r.ok) return;
      const next = await r.json(), mark = JSON.stringify(next);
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
    data = null;
    box.hidden = false;
    paper();
    drawn = ''; follow();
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
  });
  canvas.addEventListener('pointerleave', () => light(null));
  canvas.addEventListener('click', (e) => { const id = hitAt(e)?.id; if (id) { show(false); onPick(id); } });
  box.addEventListener('click', (e) => {
    e.stopPropagation(); // que no cierre el menú que hay debajo
    const period = e.target.closest('[data-win]');
    if (period) { win = period.dataset.win; paint(); }
  });
  let resizing = 0;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (open) { paper(); paint(); } }, 150); });

  return { show, toggle: () => show(!open), get open() { return open; } };
}
