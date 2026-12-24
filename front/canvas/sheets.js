// Las dos láminas, que suben desde abajo sobre el lienzo: Caudal (por dónde se van los tokens) y Huellas (qué archivos toca cada agente).
// Se pintan a la acuarela y solo cuando cambia algo; el color de un agente es el mismo que en el lienzo.
import { TAU, hashStr, mix, rgba, rngf, wc, wcBlob } from './math-art.js';
import { WATER, createWash, paintEntry, paintPick, paintRow, paintSheetEngraving, paintSheetPaper } from './watercolor-ui.js';
import { layoutFlow, pack, split } from './sheets-layout.js';
import { TOOL_NAME } from '../../shared/palette.js';
import { esc, fmtTok } from '../../shared/format.js';

const INK = '#2a241e', DIM = '#746a5d', PAPER = '#e9e8e3', EARTH = '#a8957a';
const SERIF = '"Iowan Old Style","Palatino Linotype",Georgia,serif';
const MONO = '"SF Mono","JetBrains Mono",ui-monospace,Menlo,Consolas,monospace';
const NAMES = { flow: 'Caudal', prints: 'Huellas' };

export function createSheets({ colorOf, entryHTML, sessionOf, onPick, onToggle }) {
  const box = document.createElement('section');
  box.className = 'sheet'; box.hidden = true; box.setAttribute('role', 'dialog');
  box.innerHTML = `<canvas class="sheet-art" aria-hidden="true"></canvas>
    <header><div class="sheet-tabs">${Object.entries(NAMES).map(([id, name]) => `<button data-sheet="${id}">${name}</button>`).join('')}</div></header>
    <div class="sheet-win" role="group" aria-label="Periodo"><button data-win="h5">5 horas</button><button data-win="d7">7 días</button></div>
    <button class="sheet-close" title="Cerrar (Esc)" aria-label="Cerrar">×</button>
    <div class="sheet-body"><div class="sheet-stage"><canvas></canvas></div><div class="sheet-side"></div></div>`;
  // fuera de la lámina: dentro, su desplazamiento le cambiaría el sitio
  const tip = document.createElement('div'); tip.className = 'sheet-tip'; tip.hidden = true;
  document.body.append(box, tip);
  const [art] = box.children;
  const stage = box.querySelector('.sheet-stage'), canvas = stage.firstElementChild, side = box.querySelector('.sheet-side');
  let open = null, data = null, sig = '', win = 'd7', hits = [], lit = null, layers = null, timer = 0, ticket = 0;
  const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const size = (c, w, h) => {
    c.width = Math.round(w * dpr()); c.height = Math.round(h * dpr()); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const g = c.getContext('2d'); g.setTransform(dpr(), 0, 0, dpr(), 0, 0); return g;
  };

  // Todo lo que no se mueve: velo y papel, arco grabado y la pincelada ocre de la pestaña elegida
  let base = null, wash = null;
  function paper() {
    const w = box.clientWidth, h = box.clientHeight;
    base = document.createElement('canvas');
    const g = size(base, w, h);
    paintSheetPaper(g, w, h);
    size(art, w, h);
    wash = null;
  }
  // La aguada: el mismo reloj que el menú (abre en 480 ms, se recoge en 230 y puede darse la vuelta a medias)
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const clock = { v: 0, from: 0, to: 0, p: 1, last: 0 };
  let raf = 0;
  const span = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  const ease = (k) => 1 - (1 - k) ** 3;
  function turn(to) {
    if (clock.to === to) return;
    Object.assign(clock, { from: clock.v, to, last: 0, p: calm.matches ? 1 : 0 });
    schedule();
  }
  const schedule = () => { raf ||= requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0;
    if (clock.p < 1) {
      const dt = clock.last ? Math.min(34, now - clock.last) : 0;
      clock.last = now;
      clock.p = Math.min(1, clock.p + dt / ((clock.to ? WATER.OPEN_MS : WATER.CLOSE_MS) * Math.sqrt(Math.max(0.05, Math.abs(clock.to - clock.from)))));
    }
    clock.v = clock.from + (clock.to - clock.from) * (clock.to ? clock.p : 1 - (1 - clock.p) ** 1.7);
    render();
    if (clock.p < 1) schedule();
    else if (!clock.to) box.hidden = true;
  }
  function render() {
    if (!base) return;
    const t = clock.v, moving = clock.p < 1, g = art.getContext('2d'), w = box.clientWidth, h = box.clientHeight;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, art.width, art.height); g.drawImage(base, 0, 0); g.restore();
    paintSheetEngraving(g, w, moving ? t : 1);
    const tab = box.querySelector('[data-sheet][aria-pressed=true]');
    if (tab) {
      const r = tab.getBoundingClientRect(), o = box.getBoundingClientRect();
      paintPick(g, { left: r.left - o.left - 6, right: r.right - o.left + 8, width: r.width + 14, top: r.top - o.top - 2, height: r.height + 4 });
    }
    if (moving) (wash ||= createWash(w, h))(g, t);
    // Cada texto se posa cuando el agua ya ha pasado por él: de abajo arriba
    const bottom = box.getBoundingClientRect().bottom;
    for (const el of box.querySelectorAll('header,.sheet-win,.sheet-close,.sheet-side > *')) {
      const k = moving ? ease(span(t, 0.22 + 0.34 * Math.min(1, (bottom - el.getBoundingClientRect().bottom) / h), 0.62 + 0.34 * Math.min(1, (bottom - el.getBoundingClientRect().bottom) / h))) : 1;
      el.style.opacity = moving ? k.toFixed(3) : '';
      el.style.translate = moving ? `0 ${(9 * (1 - k)).toFixed(2)}px` : '';
    }
    // y el pincel va extendiendo el dibujo hacia arriba
    const p = moving ? ease(span(t, 0.16, 0.9)) * 1.25 : 2;
    stage.style.maskImage = p >= 1.25 ? '' : `linear-gradient(to top, #000 ${((p - 0.25) * 100).toFixed(1)}%, transparent ${(p * 100).toFixed(1)}%)`;
  }

  const text = (g, str, x, y, { size: px = 13, weight = 600, italic = false, mono = false, caps = false, color = INK, align = 'left', max = 0, halo = false } = {}) => {
    g.save();
    g.font = `${italic ? 'italic ' : ''}${weight} ${px}px ${mono ? MONO : SERIF}`; g.textAlign = align; g.textBaseline = 'middle';
    if (caps) g.letterSpacing = `${(px * 0.15).toFixed(2)}px`;
    let s = caps ? String(str).toUpperCase() : String(str);
    if (max && g.measureText(s).width > max) { while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); s += '…'; }
    if (halo) { g.lineJoin = 'round'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(235,231,220,0.86)'; g.strokeText(s, x, y); }
    g.fillStyle = color; g.fillText(s, x, y);
    g.restore();
  };
  const HEAD = { mono: true, caps: true, size: 9, color: DIM }; // como las cabeceras de sección del menú
  const META = { mono: true, weight: 500, size: 9.5, color: '#3a3128' }; // como la segunda línea de cada fila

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
    const rows = data.rows || [], left = 130, label = Math.min(310, Math.max(220, W * 0.26)), TOP = 26;
    // tantas conversaciones como filas de menú quepan en la columna
    const fit = Math.floor((H - TOP - 8) / 34), lay = (talks) => layoutFlow(rows, H - TOP - 20, { window: win, talks, projects: H > 440 ? 6 : 4, gap: H > 600 ? 16 : 9 });
    let talks = 11, L = lay(talks);
    while (L && L.talks.length > fit && talks > 1) L = lay(--talks);
    size(canvas, W, H);
    if (!L) return false;
    const x0 = left, x2 = W - label - 22, x1 = x0 + (x2 - x0) * 0.46, Y = TOP + 8;
    const tint = (id) => (id.startsWith('rest:') ? EARTH : colorOf(id));
    for (const rb of L.ribbons) {
      const talk = rb.side ? L.talks.find((c) => c.id === rb.to) : null, seed = hashStr(rb.from + rb.to);
      const keys = rb.side ? [rb.to, `p:${rb.from}`] : [`t:${rb.from}`, `p:${rb.to}`, ...L.talks.filter((c) => c.project === rb.to).map((c) => c.id)];
      layer(W, H, keys, (g) => ribbon(g, rb.side ? x1 : x0, Y + rb.y0, rb.side ? x2 : x1, Y + rb.y1, rb.h, talk ? tint(talk.id) : EARTH, seed));
    }
    // los rótulos no se pisan: hacia abajo y, si no caben, de vuelta hacia arriba
    const spread = (list, gap) => {
      const ys = [];
      list.forEach((c, i) => ys.push(Math.max(Y + c.y + Math.min(c.h / 2, 18), i ? ys[i - 1] + gap : Y + 10)));
      for (let i = ys.length - 1, max = H - 18; i >= 0; i--, max -= gap) ys[i] = Math.min(ys[i], max);
      return ys;
    };
    const ys = spread(L.talks, Math.min(34, (H - Y - 28) / Math.max(1, L.talks.length - 1))), mids = spread(L.projects, 32);
    layer(W, H, null, (g) => {
      text(g, 'Herramienta', x0 - 14, 9, { ...HEAD, align: 'right' });
      text(g, 'Proyecto', x1 + 14, 9, HEAD);
      text(g, 'Conversación', x2 + 18, 9, HEAD);
      for (const t of L.tools) {
        node(g, x0, Y + t.y, t.h, INK, 5);
        const y = Y + t.y + t.h / 2;
        text(g, TOOL_NAME[t.name], x0 - 14, y - 7, { align: 'right' });
        text(g, fmtTok(t.v), x0 - 14, y + 8, { ...META, align: 'right' });
      }
      for (const [i, p] of L.projects.entries()) {
        node(g, x1, Y + p.y, p.h, INK, 7);
        const y = mids[i];
        text(g, p.name, x1 + 14, y - 6, { halo: true });
        text(g, fmtTok(p.v), x1 + 14, y + 9, { ...META, halo: true });
      }
    });
    for (const [i, c] of L.talks.entries()) {
      const y = ys[i], rest = c.id.startsWith('rest:');
      layer(W, H, [c.id, `p:${c.project}`], (g) => {
        node(g, x2, Y + c.y, c.h, tint(c.id), hashStr(c.id));
        paintRow(g, { left: x2 + 14, right: x2 + label + 8, width: label - 6, top: y - 16, height: 32 }, tint(c.id), hashStr(c.id), i % 2 ? 1.4 : -1.4);
        const title = rest ? `${c.n} ${c.n === 1 ? 'conversación más' : 'conversaciones más'}` : c.title;
        text(g, title, x2 + 18, y - 6, { max: label - 20 });
        text(g, [fmtTok(c.v), c.project].filter((v) => v && !String(v).startsWith('rest:')).join(' · '), x2 + 18, y + 9, { ...META, max: label - 20 });
      });
      hits.push({ x: x2 - 8, y: y - 16, w: label + 24, h: 32, key: c.id, id: rest ? null : c.id });
    }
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
      const cx = x + w / 2, cy = y + h / 2 + 14, rx = Math.min(w / 2 - 14, (h / 2 - 28) * 1.3), ry = Math.min(h / 2 - 28, (w / 2 - 14) * 1.3), seed = hashStr(p.name);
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
          if (s.r >= 19) text(g, f.name, px, py, { ...META, size: s.r > 40 ? 10.5 : 9.5, color: INK, align: 'center', max: s.r * 2.1, halo: true });
        });
        hits.push({ x: px, y: py, r: s.r, key: `f:${p.name}/${f.path}`, id: who[0], tip: { title: f.path, lines: who.slice(0, 4).map((id) => [colorOf(id), sessionOf(id).title, f.by[id]]) } });
      });
      layer(W, H, null, (g) => {
        const title = `${p.name}`, count = `${p.total} ${p.total === 1 ? 'archivo' : 'archivos'}`;
        text(g, title, cx, y + 16, { size: 18, italic: true, align: 'center', max: w - 24, halo: true });
        text(g, count, cx, y + 34, { ...HEAD, size: 8.5, align: 'center', halo: true });
      });
    }
    return true;
  }
  // quién es cada color: las mismas entradas pintadas del menú y del lienzo
  function paintSide() {
    const sum = new Map();
    for (const p of data.projects || []) for (const f of p.files) for (const [id, n] of Object.entries(f.by)) sum.set(id, (sum.get(id) || 0) + n);
    const list = [...sum.keys()].filter(sessionOf).sort((a, b) => sum.get(b) - sum.get(a)).slice(0, 9);
    side.innerHTML = (list.length ? '<div class="ost">Agentes</div>' : '') + list.map((id) => `<button class="lab" data-item="${esc(id)}" data-c="${colorOf(id)}"><canvas aria-hidden="true"></canvas><span class="oname">${entryHTML(sessionOf(id))}</span></button>`).join('');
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
      layer(W, H, null, (g) => text(g, !data ? 'Cargando…' : open === 'flow' ? 'Ningún consumo en este periodo' : 'Ningún archivo tocado en las últimas 24 horas', W / 2, H / 2, { size: 12, weight: 500, italic: true, color: DIM, align: 'center' }));
    }
    compose();
    render();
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
    clearInterval(timer);
    onToggle(Boolean(id));
    if (!id) { // se recoge con lo que tenía pintado
      box.classList.remove('up');
      turn(0);
      return;
    }
    data = null;
    box.hidden = false;
    box.classList.add('up');
    if (!was) paper();
    paint(); load();
    turn(1);
    render(); // el primer cuadro ya sin nada a la vista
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
