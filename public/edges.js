// Avisos en el borde: al acercarte, una gota señala hacia cada proyecto que te espera y no se ve. Al pulsarla se va hasta él.
import { TAU, clamp, hashStr, lerp, rngf, softly, sstep, wc } from './math-art.js';
import { COLORS, PAPER } from './palette.js';

export const NOTICE_SIZE = 88;                       // lado del dibujo de la gota
const HALF = 25, TEXT = 25, ROOM = 12, STEP = 14;    // medio alto de un aviso, dónde empieza su texto, aire hasta la orilla y paso al buscar sitio
const NAME = 'italic 600 13.5px "Iowan Old Style","Palatino Linotype",Georgia,serif', INFO = '500 12px "Iowan Old Style","Palatino Linotype",Georgia,serif';

const boxOf = (x, y, w, left) => (left ? [x - TEXT - w, y - HALF, x + HALF, y + HALF] : [x - HALF, y - HALF, x + TEXT + w, y + HALF]);
const touch = (a, b, pad = 0) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;

/**
 * Reparte los avisos por un marco [x0, y0, x1, y1]: cada uno donde el marco corta la línea del centro a su agente o, si ahí tapa algo,
 * en el sitio libre más cercano. Quien ya tenía sitio (`s`, lo recorrido del marco) tira hacia él, para no saltar de un lado a otro.
 * Los que no caben se quedan sin sitio.
 */
export function placeNotices(list, [x0, y0, x1, y1], blocked = []) {
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), around = 2 * (w + h), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, taken = [...blocked], out = new Map();
  const wrap = (s) => ((s % around) + around) % around, apart = (a, b) => { const d = Math.abs(wrap(a) - wrap(b)); return Math.min(d, around - d); };
  const at = (s) => (s < w ? [x0 + s, y0] : s < w + h ? [x1, y0 + s - w] : s < 2 * w + h ? [x1 - (s - w - h), y1] : [x0, y1 - (s - 2 * w - h)]);
  for (const n of list) {
    const dx = n.x - cx || 1e-6, dy = n.y - cy || 1e-6, k = Math.min(w / 2 / Math.abs(dx), h / 2 / Math.abs(dy)), px = cx + dx * k, py = cy + dy * k;
    const ideal = w / 2 / Math.abs(dx) < h / 2 / Math.abs(dy) ? (dx > 0 ? w + py - y0 : 2 * w + h + y1 - py) : dy < 0 ? px - x0 : w + h + x1 - px;
    let best = null, cost = Infinity;
    for (let d = 0; d <= around / 2 && d < cost; d += STEP) for (const s of d ? [wrap(ideal + d), wrap(ideal - d)] : [wrap(ideal)]) {
      const [x, y] = at(s), left = x + TEXT + n.w > x1 + HALF + ROOM, box = boxOf(x, y, n.w, left), price = d + (n.s == null ? 0 : apart(n.s, s) * 0.4);
      if (price < cost && box[0] > x0 - HALF - ROOM && !taken.some((t) => touch(box, t, 9))) { best = { s, x, y, left, box }; cost = price; }
    }
    if (best) { taken.push(best.box); out.set(n.key, best); }
  }
  return out;
}

/** La gota, apuntando a la derecha: al estamparla se gira hacia su proyecto. */
export const paintNotice = (cn, seed) => (x) => {
  const r = rngf(seed), col = COLORS[cn];
  wc(x, r, 0, 0, 15, col, { layers: 10, alpha: 0.055, ir: 0.34 });
  wc(x, r, 0, 0, 8.5, col, { layers: 10, alpha: 0.10, ir: 0.3 });
  x.globalAlpha = 0.16; x.strokeStyle = col;
  for (let i = 0; i < 26; i++) {
    const y = r.G() * 5;
    x.lineWidth = r.U(0.5, 1.4);
    x.beginPath(); x.moveTo(r.U(-6, 2), y); x.quadraticCurveTo(16, y * 0.5, r.U(24, 38), r.G() * 1.2); x.stroke();
  }
};

// Una bruma de papel bajo el texto, para que se lea igual sobre una escena oscura
export const HAZE = [220, 76];
export const paintHaze = (x, q) => softly(x, 7 * q, (g) => {
  const r = rngf(12);
  g.fillStyle = PAPER; g.globalAlpha = 0.62;
  for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(-66 + i * 16.5, r.U(-3, 3), r.U(24, 34), r.U(15, 21), 0, 0, TAU); g.fill(); }
});

/** Los avisos que hay ahora mismo. Todo en píxeles de pantalla. widthOf(texto, letra): lo que ocupa a lo ancho */
export function createEdges(widthOf) {
  const all = new Map(); // clave del proyecto -> aviso
  let moving = false;
  const shown = () => [...all.values()].filter((n) => n.a > 0.02);
  return {
    has: (key) => all.get(key)?.on || false,
    busy: () => moving,
    boxes: () => shown().map((n) => boxOf(n.x, n.y, n.w, n.left)),
    /** wants: [{ key, id, cn, name, info, x, y }], el más urgente primero, con x, y del agente al que señalan */
    step(dt, wants, frame, blocked) {
      const ease = 1 - Math.exp(-dt * 11);
      for (const n of all.values()) n.on = false;
      for (const want of wants) {
        const n = all.get(want.key) || { a: 0, seed: hashStr(want.key) % 3 };
        if (n.name !== want.name || n.info !== want.info) n.w = Math.ceil(Math.max(widthOf(want.name, NAME), widthOf(want.info, INFO)));
        all.set(want.key, Object.assign(n, want, { tx: want.x, ty: want.y, x: n.x, y: n.y, on: true }));
      }
      const spots = placeNotices(wants.map(({ key, x, y }) => { const { s, w } = all.get(key); return { key, x, y, s, w }; }), frame, blocked);
      moving = false;
      for (const [key, n] of all) {
        const spot = n.on && spots.get(key);
        if (spot && (n.x === undefined || n.a <= 0)) { n.x = spot.x; n.y = spot.y; n.left = spot.left; }
        // si su sitio nuevo cae lejos, o el texto cambia de lado, se borra y vuelve a salir allí en vez de cruzar la pantalla
        const jump = spot && (Math.hypot(spot.x - n.x, spot.y - n.y) > 260 || spot.left !== n.left), to = spot && !jump ? 1 : 0;
        if (!to || n.ready) n.a = clamp(n.a + (to ? dt / 0.35 : -dt / 0.16), 0, 1);
        n.s = spot ? spot.s : null;
        if (spot && !jump) { n.x = lerp(n.x, spot.x, ease); n.y = lerp(n.y, spot.y, ease); if (Math.abs(n.x - spot.x) + Math.abs(n.y - spot.y) > 0.4) moving = true; }
        if (n.a !== to || jump) moving = true;
        if (!n.on && !n.a) all.delete(key);
      }
    },
    /** drop(cn, forma) y haze(): los dibujos, o null si aún no están pintados · lit: proyecto bajo el ratón */
    draw(ctx, t, drop, haze, lit) {
      ctx.save();
      ctx.textBaseline = 'middle';
      for (const n of all.values()) {
        const s = drop(n.cn, n.seed), h = haze(), a = sstep(n.a), on = n.key === lit, x = n.x + (n.left ? -TEXT : TEXT);
        n.ready = Boolean(s && h);
        if (!n.ready || !a) continue;
        const hh = n.info ? HAZE[1] : HAZE[1] * 0.68; // con una sola línea, menos bruma
        ctx.globalAlpha = a; ctx.drawImage(h, (n.left ? x - n.w : x) - 28, n.y - hh / 2, n.w + 56, hh);
        const beat = (on ? 1.14 : 1) + 0.045 * Math.sin(t * 1.9 + n.seed * 2), size = NOTICE_SIZE * beat;
        ctx.save(); ctx.globalAlpha = a; ctx.translate(n.x, n.y); ctx.rotate(Math.atan2(n.ty - n.y, n.tx - n.x));
        ctx.drawImage(s, -size / 2, -size / 2, size, size); ctx.restore();
        ctx.textAlign = n.left ? 'right' : 'left';
        ctx.font = NAME; ctx.fillStyle = 'rgba(42,36,30,.92)'; ctx.fillText(n.name, x, n.info ? n.y - 7.5 : n.y);
        if (n.info) { ctx.font = INFO; ctx.fillStyle = 'rgba(74,65,56,.95)'; ctx.fillText(n.info, x, n.y + 8.5); }
        if (on) { // subrayado a tinta, como el nombre de un proyecto
          const y = (n.info ? n.y - 7.5 : n.y) + 8, w = widthOf(n.name, NAME), left = n.left ? x - w : x;
          ctx.strokeStyle = 'rgba(42,36,30,.6)'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(left, y); ctx.quadraticCurveTo(left + w / 2, y + 1.2, left + w, y - 0.4); ctx.stroke();
        }
      }
      ctx.restore();
    },
    pick: (x, y) => shown().find((n) => n.on && touch([x, y, x, y], boxOf(n.x, n.y, n.w, n.left))) || null,
  };
}
