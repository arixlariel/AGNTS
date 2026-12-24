// El lienzo. Cada proyecto es una mancha con su propio estilo y dentro, cada sesión es un agente.
// Aquí se decide qué hay, dónde está, cómo se mueve y en qué orden se pinta; el aspecto lo pone cada estilo.
import { createCamera } from './camera.js';
import { createStore } from './layout-store.js';
import { createSprites } from './sprites.js';
import { HAZE, NOTICE_SIZE, createEdges, paintHaze } from './edges.js';
import { CLIP, STAIN_SIZE, mask, paintStain, shape } from './stains.js';
import { DROP_DUR, WAVE_DUR, drawRipple, drawWave } from './ripples.js';
import { createTerrain } from './terrain.js';
import { ink } from './ink.js';
import { reef } from './reef.js';
import { garden } from './garden.js';
import { solar } from './solar.js';
import { FLOWER_POOL } from './flora.js';
import {
  RESTING, STAIN_HALF_FACTOR, assignClusterStyles, compactClusters, computeBounds, computeCanvasBounds, computeFrame, computeLabelAnchor, computeReach, isResting, placeNewCluster, resolveLabelCollisions, resolveOverlaps,
} from './cluster-layout.js';
import { solveClusterItems } from './item-layout.js';
import { TAU, clamp, hash01, hashStr, lerp, mkCanvas, rngf, sstep, wc } from './math-art.js';
import { ALERT_COLORS, PAPER, PULSE, STATUS_COLOR } from '../../shared/palette.js';

const KINDS = [ink, reef, garden, solar]; // los tres que se reparten, en orden, y el de los proyectos en reposo
const LEVEL = { agent: 0, thread: 1, api: 2, local: 3 }, SIZE = [150, 96, 58, 58];
const LONE_R = 440, MIN_R = 480;          // radio mínimo de una conversación suelta y de un proyecto
const TURN_DUR = 1.6;                     // y lo que tarda un proyecto en dormirse o despertar
const BOB_DUR = 2.6;                      // lo que tarda en aquietarse un agente que cambia de color
const FONT = 'italic 600 100px "Iowan Old Style","Palatino Linotype",Georgia,serif';
const byId = (a, b) => (a.id < b.id ? -1 : 1);

/**
 * onLabels(rótulos, estado): los agentes que llevan nombre ahora mismo · onPick(id, x, y, proyecto): clic en un agente, en un nombre o en nada
 * onNotice(id): clic en un aviso del borde · phraseOf(sesión): qué le pasa · covers(): rectángulos de la pantalla que tapan botones y avisos
 */
export function createScene(canvas, { onLabels, onPick, onNotice, phraseOf, covers, maxDpr = 1.5 }) {
  const main = canvas.getContext('2d');
  const S = new Map(), C = new Map();     // agentes por id y proyectos por clave
  const store = createStore(), sprites = createSprites(), terrain = createTerrain();
  let W = 0, H = 0, DPR = 1, T = 0, sessions = [], selected = null, hover = null, hoverLabel = null, hoverNotice = null;
  const kindOf = (c) => (c.resting ? RESTING : c.style), styleOf = (c) => KINDS[kindOf(c)];

  /* ───── de las sesiones a la escena ───── */

  function setSessions(list) {
    sessions = list;
    const groups = new Map(), ids = new Set(list.map((s) => s.id));
    for (const s of list) { const key = s.cwd ? 'dir:' + s.cwd : 'solo:' + s.id; if (groups.has(key)) groups.get(key).push(s); else groups.set(key, [s]); }
    for (const [key, mine] of groups) { // la carpeta cambió de ruta: es el mismo proyecto, y sigue donde estaba
      const c = !C.has(key) && mine.map((s) => S.get(s.id)?.cluster).find((q) => q && !groups.has(q.key) && C.get(q.key) === q);
      if (!c || c.solo) continue;
      C.delete(c.key); store.rename(c.key, key);
      c.was = c.key; c.key = key; C.set(key, c);
    }
    for (const [key, c] of C) if (!groups.has(key)) { C.delete(key); freeLayer(c); }
    for (const id of S.keys()) if (!ids.has(id)) S.delete(id);
    for (const [key, mine] of groups) {
      let c = C.get(key);
      if (!c) C.set(key, c = newCluster(key, mine));
      const name = String(c.solo ? 'Conversación suelta' : mine[0].project || mine[0].cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop());
      c.name = name.length > 40 ? `${name.slice(0, 39)}…` : name;
      c.firstSeen = Math.min(c.firstSeen, ...mine.map((s) => s.firstActive || s.lastActive || Date.now()));
      c.items = mine.sort(byId).map((s) => update(s, c));
      const resting = isResting(mine);
      if (c.resting !== undefined && c.resting !== resting) turn(c);
      c.resting = resting;
    }
    assignClusterStyles(C.values(), store.all);
    for (const e of S.values()) e.parent = e.s.parentId !== e.id && S.get(e.s.parentId) || null;
    for (const e of S.values()) e.species = speciesOf(e);
    for (const c of C.values()) arrange(c);
    settleClusters();
    wake();
  }
  function newCluster(key, mine) {
    const seed = mine[0].origin ? 'dir:' + mine[0].origin : key; // de aquí salen su forma y sus matices, que no cambian con la ruta
    const c = { key, seed, solo: !mine[0].cwd, x: 0, y: 0, placed: false, R: 0, Rt: 0, items: [], waves: [], firstSeen: Infinity, stainA: 0 };
    [c.Rt, c.lobes] = store.get('radius', key) || [0, lobesOf(seed, mine)];
    const h = hash01(seed + ':br'); // cada mancha respira a su ritmo
    c.breath = { speed: 0.38 + h * 0.28, depth: 0.009 + ((h * 7.3) % 1) * 0.008, phase: h * TAU };
    shape(c);
    return c;
  }
  // Al dormirse o despertar cambia de estilo: lo que se veía, con su borde entero, se queda encima y se disuelve cuando lo nuevo ya está pintado
  function turn(c) {
    const size = c.R * 3.16 * breathOf(c), left = (c.x - size / 2) * cam.z + cam.x, top = (c.y - size / 2) * cam.z + cam.y;
    const x0 = Math.max(0, Math.floor(left * DPR)), y0 = Math.max(0, Math.floor(top * DPR));
    const w = Math.min(canvas.width, Math.ceil((left + size * cam.z) * DPR)) - x0, h = Math.min(canvas.height, Math.ceil((top + size * cam.z) * DPR)) - y0;
    if (w > 0 && h > 0 && painted && !document.hidden) {
      const cv = mkCanvas(w, h), x = cv.getContext('2d'), sc = cam.z * DPR;
      x.drawImage(canvas, -x0, -y0);
      x.globalCompositeOperation = 'destination-in'; x.imageSmoothingQuality = 'high';
      x.drawImage(mask(c, CLIP), left * DPR - x0, top * DPR - y0, size * sc, size * sc);
      const at = (px, o) => px / DPR / cam.z - o / cam.z; // de píxel a lienzo
      c.past = { cv, x: (at(x0, cam.x) - c.x) / c.R, y: (at(y0, cam.y) - c.y) / c.R, w: w / sc / c.R, h: h / sc / c.R, asked: T, t0: null };
    } else c.past = null;
    c.stainA = 0; c.stainReady = false;
    for (const e of c.items) { e.x = undefined; e.hit = null; e.vis = 0; e.ready = false; }
  }
  // Uno o dos lóbulos según con cuántas herramientas nació el proyecto. Se guarda: la mancha no cambia de forma porque entre o salga una
  function lobesOf(seed, mine) {
    const other = hashStr(seed) % 2 ? 'claude' : 'codex';
    return Math.max(1, new Set(mine.map((s) => s.tool).filter((t) => t && t !== 'local').map((t) => (t === 'claude' || t === 'codex' ? t : other))).size);
  }
  function update(s, c) {
    const seen = s.events?.length ? s.events.at(-1).t : s.lastActive;
    let e = S.get(s.id);
    if (!e) {
      const h = hashStr(s.id);
      e = { id: s.id, hid: (h % 1000) / 1000, act: 0, vis: 0, burst: 9, drop: 9, swim: 0, beat: 0, seen, tempo: [0.78 + ((h * 31) % 100) / 100 * 0.46, 0.82 + ((h * 57) % 100) / 100 * 0.38] };
      S.set(s.id, e);
    } else if (seen > e.seen + 50) { e.burst = 0; e.seen = seen; }
    e.s = s; e.cluster = c; e.level = LEVEL[s.kind] ?? 0; e.u = SIZE[e.level];
    e.working = s.state === 'working';
    e.g = clamp(0.3 + (s.steps || 0) / 260, 0.3, 1);                      // cuánto ha crecido
    e.bloom = clamp(0.15 + (s.events?.length || 0) / 14 * 0.85, 0.15, 1); // y cuánto se abre
    // el color dura lo que dura su causa: al resolverse vuelve a verde
    const cn = STATUS_COLOR[s.status] || (e.working ? 'indigo' : 'salvia');
    if (!e.cn) { e.cn = e.was = cn; e.mix = 1; }
    else if (cn !== e.cn) { e.was = e.cn; e.cn = cn; e.mix = 0; e.drop = 0; if (PULSE.has(cn)) addWave(c, cn, e); }
    return e;
  }
  // Una especie por agente, y sus hilos la heredan
  function speciesOf(e) {
    let root = e;
    for (const seen = new Set([e]); root.parent && !seen.has(root.parent); root = root.parent) seen.add(root.parent);
    const saved = store.get('species', root.id)?.[0], i = FLOWER_POOL[saved] ? saved : hashStr(root.id + ':flor') % FLOWER_POOL.length;
    store.set('species', e.id, [i, 0]);
    return FLOWER_POOL[i];
  }

  /* ───── dónde va cada cosa ───── */

  // Los agentes dentro de su mancha. Lo guardado manda: nadie se mueve porque llegue otro
  function arrange(c) {
    const style = styleOf(c), sig = [kindOf(c), ...c.items.flatMap((e) => [e.id, e.u, e.species, e.parent?.cluster === c && e.parent.id])].join();
    if (c.sig === sig) return;
    c.sig = sig;
    const saved = (field) => new Map(c.items.map((e) => [e.id, e[field] ??= store.get(field, e.id)]).filter(([, p]) => p));
    const base = solveClusterItems({ edt: c.edt, items: c.items, key: c.seed, minRt: c.solo ? LONE_R : MIN_R, prevRt: c.Rt, saved: saved('lt') });
    const keep = (field, positions) => { for (const e of c.items) store.set(field, e.id, e[field] = positions.get(e.id)); };
    keep('lt', base.positions);
    c.Rt = base.Rt;
    const own = style.arrange?.(c, style.spot && saved(style.spot));
    if (own?.Rt) c.Rt = Math.max(c.Rt, own.Rt);
    if (style.spot) keep(style.spot, own.positions);
    c.R ||= c.Rt;
    c.moved = T;
    store.set('radius', c.key, [c.Rt, c.lobes]);
  }
  // Y los proyectos en el lienzo: cada uno en su sitio guardado, los nuevos en el primer hueco, y nadie encima de nadie
  function settleClusters() {
    const order = [...C.values()].sort((a, b) => b.Rt - a.Rt || (a.key < b.key ? -1 : 1));
    for (const c of order) {
      const at = !c.placed && store.get('pos', c.key);
      if (at) { [c.x, c.y] = [c.tx, c.ty] = at; c.placed = c.anchored = true; }
    }
    const placed = order.filter((c) => c.placed);
    for (const c of order) {
      if (c.placed) continue;
      [c.x, c.y] = [c.tx, c.ty] = placeNewCluster(c, placed);
      c.placed = true;
      placed.push(c);
    }
    resolveOverlaps(order); compactClusters(order);
    for (const c of order) { store.set('pos', c.key, [c.tx, c.ty]); store.set('style', c.key, [c.style, c.styleSeq]); }
  }
  const localPos = (e, t) => styleOf(e.cluster).place?.(e, t) || e.lt;
  // Caja donde se ve y se pulsa el agente: centro y semiejes. La da su dibujo; hasta tenerlo, una aproximada
  const hit = (e) => { const [dx, dy, rx, ry] = e.hit || [0, 0, e.u, e.u]; return [e.x + dx, e.y + dy, rx, ry]; };

  /* ───── paso del tiempo ───── */

  function step(dt) {
    const ease = (rate) => 1 - Math.exp(-dt * rate), slow = ease(1.2), slide = ease(2.2), glide = ease(3), follow = ease(14);
    for (const c of C.values()) {
      c.R = lerp(c.R, c.Rt, slide); c.x = lerp(c.x, c.tx, slide); c.y = lerp(c.y, c.ty, slide);
      c.waves = c.waves.filter((w) => T - w.t0 < WAVE_DUR);
      if (c.stainReady) c.stainA = Math.min(1, c.stainA + dt / 0.4);
    }
    for (const e of S.values()) {
      e.act = lerp(e.act, e.working ? 1 : 0.25, slow);
      e.swim += dt * (0.9 + e.act * 1.4) * e.tempo[0]; e.beat += dt * (1.2 + e.act * 1.6) * e.tempo[1];
      e.burst += dt; e.drop += dt;
      if (e.ready) { e.vis = Math.min(1, e.vis + dt / 0.35); e.mix = Math.min(1, e.mix + dt / 2.2); } // nada aparece ni cambia de color hasta estar pintado
      const c = e.cluster, [lx, ly] = localPos(e, T), x = c.x + lx * c.R, y = c.y + ly * c.R, k = T - c.moved < 1.6 ? glide : follow;
      if (e.x === undefined) { e.x = x; e.y = y; } else { e.x = lerp(e.x, x, k); e.y = lerp(e.y, y, k); }
    }
  }
  function addWave(c, cn, e) {
    const far = e?.x === undefined ? 0 : Math.hypot(e.x - c.x, e.y - c.y) / c.R;
    c.waves.push({ cn, e: e?.x === undefined ? null : e, t0: T, scale: lerp(0.95, 0.66, clamp(far, 0, 1)) });
    if (c.waves.length > 6) c.waves.shift();
  }

  /* ───── pintar ───── */

  // Lo que reciben los estilos: dónde pintar, el instante, los píxeles por unidad y cómo pedir un dibujo a la resolución justa
  const view = {
    ctx: main, t: 0, dpr: 1, px: 1, order: 0, lazy: false,
    sprite: (key, w, h, paint, q, by = 1, exact = false) => sprites.get(key, w, h, paint, q, cam.tz * DPR * by, { order: view.order, exact, lazy: view.lazy }),
  };
  // Se pinta para donde va la cámara: antes lo que quedará en el centro, y lo que se va a perder de vista se queda como esté
  const toCentre = (x, y) => Math.hypot(x * cam.tz + cam.tx - W / 2, y * cam.tz + cam.ty - H / 2);
  const leaves = (x, y, r) => { const sx = x * cam.tz + cam.tx, sy = y * cam.tz + cam.ty, m = r * cam.tz; return sx + m < 0 || sx - m > W || sy + m < 0 || sy - m > H; };
  const breathOf = (c) => 1 + c.breath.depth * Math.sin(T * c.breath.speed + c.breath.phase);

  // El papel: su grano, sus fibras y las esquinas algo más oscuras, fijos a la pantalla y encima del terreno
  let paper = null;
  function paintPaper() {
    const ps = Math.min(DPR, 1.5), r = rngf(7);
    paper = mkCanvas(Math.round(W * ps), Math.round(H * ps));
    const x = paper.getContext('2d'), noise = mkCanvas(Math.min(512, W / 2), Math.min(512, H / 2)), g = noise.getContext('2d'), im = g.createImageData(noise.width, noise.height), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const n = r.G(); d[i] = d[i + 1] = d[i + 2] = n > 0 ? 255 : 60; d[i + 3] = Math.min(255, Math.abs(n) * 8); }
    g.putImageData(im, 0, 0);
    x.scale(ps, ps);
    x.drawImage(noise, 0, 0, W, H);
    x.globalAlpha = 0.03; x.strokeStyle = '#6f6550';
    for (let i = 0; i < 360; i++) { const a = r.U(0, 6.28), px = r.U(0, W), py = r.U(0, H), l = r.U(6, 22); x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
    x.globalAlpha = 1;
    const v = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.8);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(80,72,60,.06)');
    x.fillStyle = v; x.fillRect(0, 0, W, H);
  }
  // Terreno y papel. Con la cámara quieta se guarda ya compuesto: la mayor parte del tiempo cuesta lo que una imagen
  let ground = null;
  function drawGround(box) {
    const at = terrain.still(T) && [terrain.still(T), cam.x, cam.y, cam.z, W, H, DPR].join();
    if (at && ground?.at === at && ground.cv) { main.drawImage(ground.cv, 0, 0, W, H); return; }
    const paint = (x) => {
      x.setTransform(DPR, 0, 0, DPR, 0, 0);
      x.fillStyle = PAPER; x.fillRect(0, 0, W, H);
      x.setTransform(DPR * cam.z, 0, 0, DPR * cam.z, DPR * cam.x, DPR * cam.y);
      terrain.draw(x, cam, T, box);
      x.setTransform(DPR, 0, 0, DPR, 0, 0);
      x.drawImage(paper, 0, 0, W, H);
    };
    if (at && ground?.at === at) { // segundo fotograma igual: se guarda
      ground.cv = ground.spare?.width === canvas.width && ground.spare.height === canvas.height ? ground.spare : mkCanvas(canvas.width, canvas.height);
      paint(ground.cv.getContext('2d'));
      main.drawImage(ground.cv, 0, 0, W, H);
      return;
    }
    ground = { at, cv: null, spare: ground?.cv || ground?.spare };
    paint(main);
  }

  function drawStain(c) {
    const { ctx } = view, kind = kindOf(c), style = KINDS[kind], k = c.R * breathOf(c) / (STAIN_SIZE / 3), size = STAIN_SIZE * k;
    const s = view.sprite(`stain:${kind}:${c.seed}:${c.lobes}`, STAIN_SIZE, STAIN_SIZE, (x, q) => paintStain(x, q, c, style, kind), 1.28, k);
    c.stainReady = Boolean(s);
    if (c.stainA < 1) {
      const g = ctx.createRadialGradient(c.x, c.y, c.R * 0.1, c.x, c.y, c.R * 1.15);
      g.addColorStop(0, style.fallback); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 1 - c.stainA; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(c.x, c.y, c.R * 1.15, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = sstep(c.stainA);
    if (s) ctx.drawImage(s, c.x - size / 2, c.y - size / 2, size, size);
    ctx.globalAlpha = 1;
  }

  // Lo que hay dentro de un proyecto se pinta aparte y se recorta con su silueta, de borde suave
  function inLayer(c, paint) {
    const sc = cam.z * DPR, size = c.R * 3 * breathOf(c) * sc, left = (c.x * cam.z + cam.x) * DPR - size / 2, top = (c.y * cam.z + cam.y) * DPR - size / 2;
    const x0 = Math.max(0, Math.floor(left)), y0 = Math.max(0, Math.floor(top));
    const w = Math.min(canvas.width, Math.ceil(left + size)) - x0, h = Math.min(canvas.height, Math.ceil(top + size)) - y0;
    if (w <= 0 || h <= 0) return;
    const bin = (n) => Math.ceil(n / 128) * 128;
    let l = c.layer;
    if (!l) l = c.layer = mkCanvas(bin(w), bin(h)).getContext('2d');
    else if (l.canvas.width < w || l.canvas.height < h || l.canvas.width > w * 2 + 256) { l.canvas.width = bin(w); l.canvas.height = bin(h); }
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.clearRect(0, 0, l.canvas.width, l.canvas.height);
    l.save();
    l.beginPath(); l.rect(0, 0, w, h); l.clip();
    l.setTransform(sc, 0, 0, sc, cam.x * DPR - x0, cam.y * DPR - y0);
    view.ctx = l;
    try { paint(); } finally { view.ctx = main; }
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalAlpha = 1; l.globalCompositeOperation = 'destination-in'; l.imageSmoothingQuality = 'high';
    l.drawImage(mask(c, CLIP), left - x0, top - y0, size, size);
    l.restore();
    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(l.canvas, 0, 0, w, h, x0, y0, w, h);
    main.restore();
  }
  function freeLayer(c) { if (c.layer) { c.layer.canvas.width = c.layer.canvas.height = 0; c.layer = null; } }

  function drawItem(e) {
    const { ctx } = view, style = styleOf(e.cluster), alpha = sstep(e.vis), k = sstep(e.mix) * Math.PI / 2;
    const bob = e.drop < BOB_DUR ? Math.sin(e.drop * 5.2) * Math.exp(-e.drop * 1.7) : 0;
    const { lazy } = view;
    view.order = toCentre(e.x, e.y); view.lazy = leaves(e.x, e.y, style.reach(e));
    if (bob) { ctx.save(); ctx.translate(e.x, e.y + bob * e.u * style.scale * 0.05); ctx.scale(1 + bob * 0.035, 1 - bob * 0.035); ctx.translate(-e.x, -e.y); }
    const paint = (cn, a) => { e.paint = cn; return style.drawItem(view, e, e.u * style.scale, a); };
    if (e.mix < 1) paint(e.was, alpha * Math.cos(k)); // un color se funde en el otro sin que el agente se aclare a medio camino
    e.ready = paint(e.cn, e.mix < 1 ? alpha * Math.sin(k) : alpha);
    view.lazy = lazy;
    if (bob) ctx.restore();
  }
  const near = (...es) => es.some((e) => e.id === selected || e.id === hover);
  const drawLink = (e) => styleOf(e.cluster).drawLink?.(view, e, e.parent, near(e, e.parent) ? 1 : 0.62 * Math.max(e.act, e.parent.act));
  // Un subagente que trabaja en otro proyecto: el hilo cruza el papel, así que solo se ve al mirar a uno de los dos
  const drawFarLinks = () => { for (const e of S.values()) if (e.parent && e.parent.cluster !== e.cluster && near(e, e.parent)) ink.drawLink(view, e, e.parent, 1, styleOf(e.parent.cluster).colors); };

  function drawRing(e) {
    const { ctx, t } = view, [x, y, rx, ry] = hit(e), dark = styleOf(e.cluster).dark, on = e.id === selected;
    const seen = Math.min(rx, ry) * cam.z, gap = Math.max(4, clamp(seen * 0.16, 2, 6) / cam.z); // alejado, el anillo adelgaza con el agente
    ctx.strokeStyle = dark ? (on ? 'rgba(232,252,255,.92)' : 'rgba(195,242,255,.62)') : on ? 'rgba(20,16,30,.88)' : 'rgba(20,16,30,.52)';
    ctx.lineWidth = Math.max(1.4, clamp(seen * 0.045, 0.75, 2) / cam.z);
    ctx.beginPath();
    for (let k = 0; k < 56; k++) { // trazo quebrado a mano: 15 ondas exactas por vuelta, para que los dos extremos casen
      const a = (k / 56) * TAU, wb = 1 + 0.022 * Math.sin(a * 15 + t);
      ctx.lineTo(x + Math.cos(a) * (rx + gap) * wb, y + Math.sin(a) * (ry + gap) * wb);
    }
    ctx.closePath(); ctx.stroke();
  }
  function drawWaves(c) {
    const style = styleOf(c), flat = style.flat ?? 1;
    for (const { e, cn, t0, scale } of c.waves) { // en un suelo visto en escorzo la gota cae al pie, no a media altura
      const [x, y] = !e ? [c.x, c.y] : flat < 1 ? [e.x, e.y] : hit(e);
      drawWave(view, x, y, c.R * scale, flat, style.colors[cn], style.dark, clamp((T - t0) / WAVE_DUR, 0, 1));
    }
    for (const e of c.items) if (e.burst < DROP_DUR && e.drop > WAVE_DUR && e.vis) { // con un cambio de color ya está la onda grande
      const [x, y, rx, ry] = hit(e);
      drawRipple(view, x, y, Math.max(rx, ry) * 1.9, flat < 1 ? 0.6 : 1, style.colors[e.cn], style.dark, e.burst / DROP_DUR);
    }
  }

  /* ───── nombres de los proyectos ───── */

  let labels = []; // tal como se han dibujado, para poder pulsarlos
  const widths = new Map();
  const widthOf = (name) => { // a 100 px; a otros tamaños es proporcional
    if (!widths.has(name)) { main.font = FONT; widths.set(name, main.measureText(name).width / 100); }
    return widths.get(name);
  };
  function layLabel(c) {
    const { z } = cam, unit = widthOf(c.name), most = Math.max(c.R * 3.2, 140 / z);
    let fs = clamp(c.R * 0.145, 11.5 / z, 44 / z);
    if (unit * fs > most) fs = Math.max(9.5 / z, fs * Math.max(0.62, most / (unit * fs)));
    const titleW = unit * fs, labelW = Math.max(titleW, fs * 2.2);
    return { c, fs, titleW, labelW, ...computeLabelAnchor({ profile: c.profile, cx: c.x, cy: c.y, R: c.R, labelW, fs, zoom: z }) };
  }
  function drawLabel({ c, fs, titleW, lx, ly }) {
    const { ctx } = view, { z } = cam, lit = c.key === hoverLabel;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = ctx.lineCap = 'round';
    ctx.font = FONT.replace('100px', `${fs}px`);
    ctx.globalAlpha = lit ? 1 : clamp(1.3 - z * 0.5, 0.58, 0.96);
    ctx.strokeStyle = 'rgba(241,237,226,.72)'; ctx.lineWidth = Math.max(3 / z, fs * 0.24);
    ctx.strokeText(c.name, lx, ly);
    ctx.fillStyle = 'rgba(42,36,30,.88)';
    ctx.fillText(c.name, lx, ly);
    if (lit) { // subrayado a tinta: el nombre se puede pulsar
      const y = ly + fs * 0.46;
      ctx.strokeStyle = 'rgba(42,36,30,.6)'; ctx.lineWidth = 1.3 / z;
      ctx.beginPath(); ctx.moveTo(lx - titleW * 0.5, y); ctx.quadraticCurveTo(lx, y + fs * 0.07, lx + titleW * 0.5, y - fs * 0.02); ctx.stroke();
    }
    ctx.restore();
  }

  /* ───── avisos en el borde ───── */

  const EDGE = 46, edges = createEdges((text, font) => { main.font = font; return main.measureText(text).width; });
  let covered = [], coveredAt = -1, quiet = false;
  // De cada proyecto que te espera, su agente más urgente; salvo que ya se vea alguno
  function stepNotices(dt) {
    const { seen: [right, bottom] } = camera.free(), rank = (e) => ALERT_COLORS.indexOf(e.cn), wants = [];
    const at = (e) => { const [x, y] = hit(e); return [x * cam.z + cam.x, y * cam.z + cam.y]; };
    if (!quiet) for (const c of C.values()) {
      const them = c.items.filter((e) => e.x !== undefined && rank(e) >= 0), rim = edges.has(c.key) ? 26 : 4; // el aviso no se quita hasta que se ve con holgura
      if (!them.length || them.some((e) => { const [x, y] = at(e); return x > rim && x < right - rim && y > rim && y < bottom - rim; })) continue;
      const e = them.sort((a, b) => rank(a) - rank(b) || b.s.lastActive - a.s.lastActive)[0], [x, y] = at(e), more = them.length - 1;
      wants.push({ key: c.key, id: e.id, cn: e.cn, kind: kindOf(c), name: c.name, info: W > 700 ? phraseOf(e.s) + (more ? ` y ${more} más` : '') : '', x, y }); // en el móvil el texto taparía medio proyecto
    }
    if (wants.length && (coveredAt < 0 || T - coveredAt > 0.4)) { covered = covers(); coveredAt = T; }
    const names = labels.map((l) => [(l.lx - l.titleW / 2) * cam.z + cam.x, (l.ly - l.fs / 2) * cam.z + cam.y, (l.lx + l.titleW / 2) * cam.z + cam.x, (l.ly + l.fs / 2) * cam.z + cam.y]);
    const order = (n) => ALERT_COLORS.indexOf(n.cn);
    edges.step(dt, wants.sort((a, b) => order(a) - order(b) || (a.key < b.key ? -1 : 1)), [EDGE, EDGE, right - EDGE, bottom - EDGE], [...covered, ...names]);
  }
  function drawNotices() {
    main.save(); main.setTransform(DPR, 0, 0, DPR, 0, 0);
    edges.draw(main, T, ({ kind, cn, seed }) => sprites.get(`aviso:${kind}:${cn}:${seed}`, NOTICE_SIZE, NOTICE_SIZE, (x, q) => KINDS[kind].paintNotice(x, rngf(seed), KINDS[kind].colors[cn], q), 2, DPR, { order: -2e6 }),
      () => sprites.get('aviso', ...HAZE, paintHaze, 1, DPR, { order: -2e6 }), hoverNotice);
    main.restore();
  }

  /* ───── grano de película, fijo a la pantalla y sobre todo lo pintado ───── */

  let grain = null;
  function drawGrain(strength) {
    if (!grain) {
      const N = 256, cv = mkCanvas(N, N), x = cv.getContext('2d'), im = x.createImageData(N, N), d = im.data, r = rngf(4021);
      for (let o = 0; o < d.length; o += 4) { d[o] = d[o + 1] = d[o + 2] = r.R() < 0.5 ? 0 : 255; d[o + 3] = Math.abs(r.R() + r.R() + r.R() - 1.5) * 14; }
      x.putImageData(im, 0, 0);
      grain = main.createPattern(cv, 'repeat');
    }
    main.save();
    main.setTransform(DPR, 0, 0, DPR, 0, 0);
    main.imageSmoothingEnabled = false; main.globalAlpha = strength; main.fillStyle = grain;
    main.fillRect(0, 0, W, H);
    main.restore();
  }

  function draw() {
    sprites.begin();
    view.t = T; view.dpr = DPR; view.px = cam.z * DPR;
    main.setTransform(DPR, 0, 0, DPR, 0, 0); main.globalAlpha = 1; main.globalCompositeOperation = 'source-over';
    const x0 = -cam.x / cam.z, y0 = -cam.y / cam.z, x1 = x0 + W / cam.z, y1 = y0 + H / cam.z;
    drawGround([x0, y0, x1, y1]);
    main.setTransform(DPR * cam.z, 0, 0, DPR * cam.z, DPR * cam.x, DPR * cam.y);
    const inView = (x, y, r) => x + r > x0 && x - r < x1 && y + r > y0 && y - r < y1;
    const seen = [...C.values()].filter((c) => inView(c.x, c.y, c.R * (STAIN_HALF_FACTOR + 0.2)) || (freeLayer(c), false)).sort((a, b) => a.y - b.y);

    const aside = (c) => leaves(c.x, c.y, c.R * STAIN_HALF_FACTOR);
    for (const c of seen) { view.order = toCentre(c.x, c.y) - 1e6; view.lazy = aside(c); drawStain(c); } // los fondos, antes que nadie
    labels = resolveLabelCollisions(seen.map(layLabel), cam.z);
    for (const l of labels) drawLabel(l);
    for (const c of seen) {
      const style = styleOf(c), scene = () => style.drawScene(view, c,
        (e) => { if (inView(e.x, e.y, style.reach(e))) drawItem(e); },
        () => { for (const e of c.items) if (e.parent?.cluster === c) drawLink(e); });
      view.lazy = aside(c);
      if (style.clip) inLayer(c, scene); else scene();
      for (const e of c.items) if (near(e)) drawRing(e);
    }
    view.lazy = false;
    drawFarLinks();
    for (const c of seen) drawWaves(c);
    drawNotices();
    drawGrain(seen.length ? 0.67 + 0.33 * seen.filter((c) => styleOf(c).dark).length / seen.length : 0.67);
    for (const c of seen) drawPast(c); // ya lleva su grano
  }
  // Con la cámara quieta y cerca, se va preparando la vista general de todo, también lo que ha cambiado de color fuera de la pantalla:
  // al alejar o ir a otro proyecto ya está pintado. Cada escena se recorre entera sobre un lienzo de un píxel, solo para que pida sus dibujos
  const blank = mkCanvas(1, 1).getContext('2d');
  let foreseen = 0;
  function foresee() {
    const zoom = camera.fitZoom(everything().rect);
    if (T < foreseen || camera.busy() || sprites.missing || cam.z < zoom * 1.05) return;
    foreseen = T + 2;
    const { ctx, sprite, px } = view;
    view.ctx = blank; view.px = zoom * DPR;
    view.sprite = (key, w, h, paint, q, by = 1, exact = false) => sprites.get(key, w, h, paint, q, zoom * DPR * by, { order: view.order, exact, ahead: true });
    try { for (const c of C.values()) { drawStain(c); styleOf(c).drawScene(view, c, drawItem, () => {}); } }
    finally { view.ctx = ctx; view.sprite = sprite; view.px = px; view.lazy = false; }
  }
  // Lo que se veía antes de cambiar de estilo, sujeto a su proyecto aunque la cámara se mueva
  function drawPast(c) {
    const p = c.past;
    if (!p) return;
    if (p.t0 === null && ((c.stainA === 1 && c.items.every((e) => e.ready)) || T - p.asked > 4)) p.t0 = T;
    const left = p.t0 === null ? 1 : 1 - (T - p.t0) / TURN_DUR;
    if (left <= 0) { c.past = null; return; }
    main.globalAlpha = sstep(left);
    main.drawImage(p.cv, c.x + p.x * c.R, c.y + p.y * c.R, p.w * c.R, p.h * c.R);
    main.globalAlpha = 1;
  }
  // Nombre y estado sobre los agentes que se ven de cerca
  function emitLabels() {
    const out = [];
    for (const e of S.values()) {
      if (!near(e) && !(cam.z > 1.5 || (cam.z > 0.95 && e.working))) continue;
      const [hx, hy, , hr] = hit(e), x = hx * cam.z + cam.x, y = (hy - hr * 0.2) * cam.z + cam.y;
      if (x > -80 && x < W + 80 && y > -80 && y < H + 80) out.push({ id: e.id, x, y, R: hr * cam.z, s: e.s });
    }
    onLabels(out, { hover, selected, notices: edges.boxes() });
  }

  /* ───── cámara y puntero ───── */

  const everything = () => ({ rect: computeBounds(C.values(), true) });
  const clusterView = (key) => () => { const c = C.get(key); return c && { rect: computeFrame(c) }; };
  // El agente se queda en el centro de lo que ocupa, sin seguir su vaivén; en Solar, sin dejar que se escape
  function itemView(id) {
    let off = null;
    return () => {
      const e = S.get(id);
      if (!e || e.x === undefined) return null;
      if (!off && e.hit) off = [e.hit[0], e.hit[1]];
      return { point: [e.x + (off?.[0] || 0), e.y + (off?.[1] || 0)] };
    };
  }
  const camera = createCamera(canvas, {
    bounds: () => everything().rect, reach: (aim) => computeReach(C.values(), aim), wake,
    held() { // el elegido, mientras esté a la vista
      const e = S.get(selected);
      if (e?.x === undefined) return null;
      const [x, y] = hit(e), sx = x * cam.z + cam.x, sy = y * cam.z + cam.y;
      return sx > 0 && sx < W && sy > 0 && sy < H ? [x, y] : null;
    },
    onHover(x, y) {
      const out = x === undefined, n = out ? null : edges.pick(x, y)?.key || null, e = out || n ? null : pick(x, y), l = out || n || e ? null : pickLabel(x, y);
      pointerAt = performance.now();
      canvas.style.cursor = n || e || l ? 'pointer' : '';
      if (n !== hoverNotice || e !== hover || l !== hoverLabel) { hoverNotice = n; hover = e; hoverLabel = l; wake(); }
    },
    onTap(x, y) {
      const notice = edges.pick(x, y);
      if (notice) { onNotice(notice.id); return false; }
      const id = pick(x, y), key = id ? null : pickLabel(x, y), r = canvas.getBoundingClientRect();
      onPick(id, x + r.left, y + r.top, key);
      return !key;
    },
  });
  const { cam } = camera;
  let pointerAt = -Infinity;
  function pick(sx, sy) {
    const [wx, wy] = camera.toWorld(sx, sy), pad = 6 / cam.z;
    let best = null, bd = 1;
    for (const e of S.values()) {
      if (e.x === undefined) continue;
      const [hx, hy, rx, ry] = hit(e), d = ((wx - hx) / (rx + pad)) ** 2 + ((wy - hy) / (ry + pad)) ** 2;
      if (d < bd) { bd = d; best = e.id; }
    }
    return best;
  }
  function pickLabel(sx, sy) {
    const [wx, wy] = camera.toWorld(sx, sy), pad = 6 / cam.z;
    return labels.find((l) => Math.abs(wx - l.lx) <= l.titleW * 0.5 + pad && Math.abs(wy - l.ly) <= l.fs * 0.6 + pad)?.c.key || null;
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, maxDpr), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || (w === W && h === H && dpr === DPR && paper)) return;
    W = w; H = h; DPR = dpr;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    paintPaper();
    camera.resize(W, H);
    wake();
  }
  new ResizeObserver(resize).observe(canvas);

  /* ───── ritmo: a tope mientras algo se mueve o lo llevas tú, y tranquilo el resto. A la vista nunca se para: un lienzo quieto parece roto ───── */

  const FULL = 1000 / 120, LIVELY = 1000 / 60, CALM = 1000 / 30;
  let raf = 0, last = 0, painting = false, painted = 0;
  function wake() {
    if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); }
  }
  const busy = () => camera.busy() || painting || edges.busy()
    || [...C.values()].some((c) => c.waves.length || c.past || Math.abs(c.x - c.tx) > 0.5 || Math.abs(c.y - c.ty) > 0.5 || (c.stainReady && c.stainA < 1))
    || [...S.values()].some((e) => e.burst < DROP_DUR || e.drop < BOB_DUR || (e.ready && (e.vis < 1 || e.mix < 1)));
  function frame(ms) {
    raf = 0;
    if (document.hidden || !paper) return;
    const every = busy() ? FULL : ms - pointerAt < 4000 ? LIVELY : CALM;
    if (last && ms - last < every - 2) { raf = requestAnimationFrame(frame); return; }
    const dt = last ? clamp((ms - last) / 1000, 0.004, 0.06) : 1 / 60, start = performance.now();
    last = ms;
    T += dt;
    if (C.size) { step(dt); camera.step(dt); stepNotices(dt); }
    draw(); painted++;
    emitLabels();
    store.flush(ms);
    foresee();
    // lo que quede de fotograma, para pintar lo pendiente: primero los agentes y luego el terreno
    const missing = sprites.missing, moving = camera.busy(), hurry = !moving && (missing || !terrain.stats.ready); // con huecos a la vista y la cámara quieta, más vale pintar que ir fluido
    const left = Math.max(hurry ? 12 : 3, (moving ? 10 : missing ? 28 : 14) - (performance.now() - start));
    if (C.size) terrain.ask([...C.values()].map((c) => ({ x: c.tx, y: c.ty, R: c.Rt, alpha: c.alpha })), computeCanvasBounds(everything().rect, W, H).panBounds, T);
    const share = missing ? 0 : left * 0.6, mapping = share ? terrain.run(share, T) : !terrain.stats.ready;
    painting = sprites.run(mapping ? left - share : left) || mapping;
    raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush(); else wake(); });
  // un proyecto se duerme aunque no llegue ningún dato nuevo
  setInterval(() => { if (sessions.length) setSessions(sessions); }, 10 * 60_000);
  resize();

  return {
    /** Se cumple cuando se sabe dónde estaba cada cosa: hasta entonces no hay que darle sesiones. */
    ready: store.ready,
    setSessions(list) {
      const first = !C.size;
      setSessions(list);
      if (first) camera.go(everything, { snap: true });
    },
    select(id) { selected = id; if (id && S.has(id)) camera.go(itemView(id)); wake(); },
    /** Lo selecciona y, si está muy lejos, se acerca hasta ver su proyecto. */
    focusItem(id) {
      const e = S.get(id);
      selected = id;
      if (e) camera.go(itemView(id), { zoom: Math.max(cam.tz, camera.fitZoom(computeFrame(e.cluster)) * 0.75) });
    },
    focusCluster(key, snap = false) { camera.go(clusterView(key), { snap }); },
    reset() { camera.go(everything); },
    /** Con el menú abierto los avisos del borde se retiran: ahí ya está la lista entera. */
    /** Las curvas de nivel que caen en ese rectángulo de la pantalla, pintadas en `g` con su esquina en (0, 0). */
    contours(g, left, top, w, h, dpr, alpha) {
      const sc = dpr * cam.z, x0 = (left - cam.x) / cam.z, y0 = (top - cam.y) / cam.z;
      g.setTransform(sc, 0, 0, sc, dpr * (cam.x - left), dpr * (cam.y - top));
      terrain.lines(g, cam, [x0, y0, x0 + w / cam.z, y0 + h / cam.z], alpha);
    },
    /** Cambia cuando esas curvas se ven en otro sitio. */
    get contoursKey() { return `${cam.x},${cam.y},${cam.z},${terrain.version}`; },
    quiet(on) { quiet = on; wake(); },
    clusters: () => [...C.values()].map((c) => ({ key: c.key, was: c.was, name: c.name, n: c.items.length, colors: styleOf(c).colors })).sort((a, b) => b.n - a.n),
    colorOf: (id) => S.get(id)?.cn || null,
    /** Los colores del estilo en el que está pintado: con ellos se pinta también todo lo que habla de él. */
    paletteOf: (id) => { const e = S.get(id); return e ? styleOf(e.cluster).colors : KINDS[0].colors; },
    clusterOf: (id) => S.get(id)?.cluster.key || null,
    frames: () => painted,
    _S: S, _C: C, _cam: cam, _hit: hit, _sprites: sprites, _edges: edges, _terrain: terrain, // para las comprobaciones con el navegador sin ventana
  };
}
