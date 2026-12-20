// Agent Canvas — interfaz y datos. La escena vive en scene.js (WebGL2).
import { createScene as createConst } from './scene.js';
import { createScene as createLife, PHASES } from './life.js';
import { createScene as createCanvas, COLORS } from './canvas.js';
import { statusPhrase } from './status.js';
import { detailHTML, initSettings, KIND_COLOR } from './panel.js';
const MODE = location.hash === '#constellation' ? 'constellation' : location.hash === '#cycle' ? 'cycle' : 'canvas';
const createScene = MODE === 'canvas' ? createCanvas : MODE === 'cycle' ? createLife : createConst;
document.body.classList.add('mode-' + MODE);
const PH_COL = ['#9aa6ff', '#5fd8ff', '#8fe38a', '#ffd48a'];

const TOOLS = {
  claude:      { name: 'Claude Code', short: 'CC', c1: '#ff9b6b', c2: '#ff5e7e', sub: 'Bloom' },
  codex:       { name: 'Codex',       short: 'CX', c1: '#5cf2c0', c2: '#2fb5ff', sub: 'Lattice' },
  antigravity: { name: 'Antigravity', short: 'AG', c1: '#b794ff', c2: '#46e0ff', sub: 'Orbit' },
  local:       { name: 'IA local',    short: 'LC', c1: '#e8b64a', c2: '#ffd98a', sub: 'Local' },
};
const ORDER = ['claude', 'codex', 'antigravity'];
let data = { sessions: [], sources: [], demo: false };
let raw = data;
const ovState = new Map(); let fakes = []; let fakeN = 0;
let selectedId = null;
const counts = {};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const ago = (ms) => { const s = Math.max(0, (Date.now() - ms) / 1000); return s < 8 ? 'ahora' : s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const css = (id) => document.getElementById(id);
let CFG = { contextWarn: 0.8, contextCompact: 0.9, notifyContext: 0.9, notify: { on: false, waiting: true, quota: true, error: true, context: true }, platform: '' };
const loadCfg = () => fetch('/api/config').then((r) => r.json()).then((c) => { CFG = c; }).catch(() => {});
const saveCfg = (patch) => fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agent-Canvas': '1' }, body: JSON.stringify(patch) }).then((r) => r.json()).then((c) => { if (!c.error) CFG = c; renderDetail(); renderList(); return c; });
const phrase = (s) => statusPhrase(s, CFG);
// Ajusta el tamaño de letra para que cada frase quepa en una sola línea, sin recortarla.
function fit(root = document) {
  root.querySelectorAll('.fit').forEach((el) => {
    el.style.fontSize = ''; const base = parseFloat(getComputedStyle(el).fontSize); let sz = base;
    while (el.scrollWidth > el.clientWidth + 0.5 && sz > 7) { sz -= 0.5; el.style.fontSize = sz + 'px'; }
  });
}

/* ── etiquetas DOM proyectadas desde la escena ── */
const labelLayer = document.createElement('div'); labelLayer.id = 'labels'; document.body.insertBefore(labelLayer, document.querySelector('.brand'));
if (MODE === 'canvas') for (const k of Object.keys(TOOLS)) { TOOLS[k].c1 = '#a9b1d6'; TOOLS[k].c2 = '#6f78a0'; }
const sessColor = (s) => (MODE === 'canvas' && typeof scene !== 'undefined' && COLORS[scene.colorOf(s.id)]) || TOOLS[s.tool].c1;
const pool = new Map();
function onLabels(list, ctx) {
  const seen = new Set();
  const vh = innerHeight;
  for (const it of list) {
    const key = it.hub != null ? 'h' + it.hub : it.id;
    seen.add(key);
    let el = pool.get(key);
    if (!el) { el = document.createElement('div'); el.className = it.hub != null ? 'lab hub' : 'lab'; labelLayer.appendChild(el); pool.set(key, el); el._k = ''; }
    if (it.hub != null) {
      const t = TOOLS[ORDER[it.hub]], c = counts[ORDER[it.hub]] || { working: 0, total: 0 };
      const html = `<b style="color:${t.c1}">${t.name}</b><i>${c.working}/${c.total}</i>`;
      if (el._k !== html) { el.innerHTML = html; el._k = html; }
      el.style.transform = `translate(${it.x}px,${it.y}px) translate(-50%,-100%)`; el.style.setProperty('--c', t.c1);
      continue;
    }
    const s = it.e.s, t = TOOLS[s.tool]; const phi = MODE !== 'constellation' ? Math.round(clamp(it.e.p ?? 0, 0, 3)) : -1;
    const sel = it.id === ctx.selected, hov = it.id === ctx.hover, work = s.state === 'working';
    const full = sel || hov || work;
    const k = `${full}|${s.title}|${(el._sel = sel || hov) ? phrase(s).text : ''}|${s.state}|${phi}|${MODE === 'canvas' ? scene.colorOf(s.id) : ''}`;
    if (el._k !== k) {
      el._k = k; el.className = 'lab ' + s.state + (full ? ' full' : '');
      el.innerHTML = full ? `<span class="d"></span><span class="t">${esc(s.title.length > 26 ? s.title.slice(0, 25) + '…' : s.title)}</span>${phi >= 0 ? `<span class="ph" style="color:${PH_COL[phi]}">${PHASES[phi]}</span>` : ''}${sel || hov ? `<span class="a">${esc(phrase(s).text)}</span>` : ''}` : '<span class="d"></span>';
      el.style.setProperty('--c', sessColor(s));
    }
    el.classList.toggle('sel', sel);
    const r = (it.R * 0.9) * ctx.pxPerUnit / it.w;
    el.style.transform = `translate(${it.x}px,${it.y + (full ? -r - 8 : 0)}px) translate(-50%,${full ? '-100%' : '-50%'})`;
    el.style.opacity = clamp(1.4 - it.w / 90, 0.25, 1);
  }
  for (const [k, el] of pool) if (!seen.has(k)) { el.remove(); pool.delete(k); }
}

let scene;
try {
  scene = createScene(css('stage'), { onLabels, onPick: (id) => select(id), maxDpr: 1.75 });
} catch (e) {
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">Esta vista necesita WebGL2.<br><small>${esc(e.message).slice(0, 200)}</small></div>`);
  throw e;
}
function select(id) { selectedId = id === selectedId ? null : id; renderList(); renderDetail(); scene.select(selectedId); }
function renderTravel() {
  let el = document.getElementById('travel');
  if (!el) { el = document.createElement('nav'); el.id = 'travel'; el.className = 'travel glass'; document.body.appendChild(el); el.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b) return; if (b.dataset.k === '*') scene.reset(); else scene.focusCluster(b.dataset.k); }); }
  const cs = scene.clusters(); const sig = cs.map((c) => c.key + c.n).join('|'); if (el.dataset.sig === sig) return; el.dataset.sig = sig;
  el.innerHTML = '<div class="th">Proyectos</div><button data-k="*">Ver todo</button>' + cs.map((c) => `<button data-k="${esc(c.key)}"><span>${esc(c.name)}</span><b>${c.n}</b></button>`).join('');
}
const lg = document.createElement('div'); lg.className = 'cycle glass';
lg.innerHTML = MODE !== 'constellation' ? PHASES.map((p, i) => `<span style="--c:${PH_COL[i]}"><i></i>${p}<b id="ph${i}">0</b></span>`).join('<em>→</em>') : '';
if (MODE !== 'constellation') document.body.appendChild(lg);
if (MODE === 'canvas') {
  lg.insertAdjacentHTML('beforeend', '<em>·</em><button class="auto on" data-s="auto">Auto</button>');
  let pinned = null;
  const mark = () => { lg.querySelectorAll('span').forEach((el, i) => el.classList.toggle('pin', pinned === i)); lg.querySelector('.auto').classList.toggle('on', pinned == null); };
  lg.querySelectorAll('span').forEach((el, i) => el.addEventListener('click', () => { pinned = pinned === i ? null : i; scene.setStyle(pinned); mark(); }));
  lg.querySelector('.auto').addEventListener('click', () => { pinned = null; scene.setStyle(null); mark(); });
}
const tg = document.createElement('button'); tg.className = 'viewtoggle glass'; const NEXT = { canvas: ['#cycle', 'Ver partículas 3D'], cycle: ['#constellation', 'Ver constelación'], constellation: ['#canvas', 'Ver lienzo acuarela'] };
tg.textContent = NEXT[MODE][1];
tg.onclick = () => { location.hash = NEXT[MODE][0]; location.reload(); };
if (MODE !== 'canvas') document.body.appendChild(tg);
function updateCycle() { if (MODE === 'constellation') return; const c = [0, 0, 0, 0]; for (const e of scene._S.values()) c[Math.round(clamp(e.p, 0, 3))]++; c.forEach((v, i) => { const el = document.getElementById('ph' + i); if (el) el.textContent = v; }); }
setInterval(updateCycle, 500);
function recount() {
  for (const k of ORDER) counts[k] = { working: 0, idle: 0, away: 0, total: 0 };
  for (const s of data.sessions) { const c = counts[s.tool]; if (!c) continue; c[s.state]++; c.total++; }
}
addEventListener('keydown', (e) => { if (e.key === 'f' || e.key === 'F') { scene.reset(); } if (e.key === 'Escape') { selectedId = null; scene.select(null); scene.reset(); renderList(); renderDetail(); } });

/* ──────────────────────────────── interfaz DOM ──────────────────────────── */

function renderDepts() {
  const el = css('depts');
  el.innerHTML = ORDER.map((k, i) => {
    const tl = TOOLS[k], c = counts[k], src = data.sources.find((s) => s.id === k);
    const off = src && !src.found && !data.demo;
    const pct = c.total ? Math.round((c.working / c.total) * 100) : 0;
    return `<div class="dept glass ${off ? 'off' : ''}" data-z="${i}" style="--c1:${tl.c1};--c2:${tl.c2}">
      <h2><b>${tl.name}</b><span class="pill">${tl.sub}</span></h2>
      <div class="nums"><div class="n">${c.working}<small>activos</small></div><div class="n">${c.idle}<small>en mesa</small></div><div class="n">${c.away}<small>descanso</small></div></div>
      <div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('');
  el.querySelectorAll('.dept').forEach((d) => d.addEventListener('click', () => scene.focusHub(+d.dataset.z)));
}
function renderList() {
  const el = css('list');
  const groups = [['working', 'Trabajando'], ['idle', 'En su mesa'], ['away', 'Descansando']];
  let html = '';
  for (const [st, label] of groups) {
    const rows = data.sessions.filter((s) => s.state === st);
    if (!rows.length) continue;
    html += `<div class="grp">${label} · ${rows.length}</div>`;
    html += rows.map((s) => { const tl = TOOLS[s.tool]; return `<div class="row ${s.state} ${s.id === selectedId ? 'sel' : ''}" data-id="${esc(s.id)}" style="--c:${sessColor(s)}"><span class="dot"></span><div style="min-width:0"><div class="t">${esc(s.title)}</div><div class="s">${tl.short}, ${esc(s.project || '—')}</div><div class="s fit">${esc(phrase(s).text)}</div></div><span class="ago">${ago(s.lastActive)}</span></div>`; }).join('');
  }
  el.innerHTML = html || '<div class="grp">Sin sesiones recientes</div>';
  el.querySelectorAll('.row').forEach((r) => r.addEventListener('click', () => select(r.dataset.id)));
  fit(el);
  css('liveCount').textContent = `${data.sessions.filter((s) => s.state === 'working').length} en vivo`;
}
function renderDetail() {
  const el = css('detail'), s = data.sessions.find((x) => x.id === selectedId);
  if (!s) { el.classList.add('hidden'); return; }
  const tl = TOOLS[s.tool], e = MODE !== 'constellation' ? scene._S?.get(s.id) : null;
  el.classList.remove('hidden'); el.style.setProperty('--c1', sessColor(s)); el.style.setProperty('--c2', MODE === 'canvas' ? sessColor(s) : tl.c2);
  const keep = el.scrollTop;
  el.innerHTML = detailHTML(s, { cfg: CFG, tool: tl, color: sessColor(s), ago, phase: e ? PHASES[Math.round(clamp(e.p, 0, 3))].toLowerCase() : '' });
  el.scrollTop = keep; fit(el);
  css('closeD').onclick = () => select(selectedId);
}
function renderSources() {
  css('sources').innerHTML = data.sources.map((s) => `<div class="src ${s.found ? 'ok' : 'bad'}"><span><i class="led"></i>${s.label}</span><b>${s.found ? s.count : s.error ? '!' : '—'}</b></div>`).join('')
    + (data.demo ? '<div class="demo-flag">DATOS DE DEMO</div>' : '');
}
/* línea de tiempo apilada */
const tl = css('tl'), tx = tl.getContext('2d');
function renderTimeline() {
  const r = tl.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
  if (tl.width !== Math.round(r.width * d)) { tl.width = Math.round(r.width * d); tl.height = Math.round(r.height * d); }
  const w = tl.width, h = tl.height; tx.setTransform(1, 0, 0, 1, 0, 0); tx.clearRect(0, 0, w, h);
  const N = 60, nowMs = Date.now(), bins = { claude: new Array(N).fill(0), codex: new Array(N).fill(0), antigravity: new Array(N).fill(0) };
  for (const s of data.sessions) for (const p of s.pulses || []) { const i = N - 1 - Math.floor((nowMs - p) / 60000); if (i >= 0 && i < N && bins[s.tool]) bins[s.tool][i]++; }
  const smooth = (a) => a.map((_, i) => (a[Math.max(0, i - 1)] + a[i] * 2 + a[Math.min(N - 1, i + 1)]) / 4);
  const sm = ORDER.map((k) => smooth(bins[k]));
  const max = Math.max(4, ...sm[0].map((_, i) => sm[0][i] + sm[1][i] + sm[2][i]));
  const base = h - 14 * d, top = 6 * d, step = w / (N - 1);
  tx.strokeStyle = 'rgba(255,255,255,.06)'; tx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const y = top + ((base - top) * i) / 4; tx.beginPath(); tx.moveTo(0, y); tx.lineTo(w, y); tx.stroke(); }
  const acc = new Array(N).fill(0);
  ORDER.forEach((k, ti) => {
    const T = TOOLS[k], lo = acc.slice(), hi = lo.map((v, i) => v + sm[ti][i]);
    const Y = (v) => base - (v / max) * (base - top);
    tx.beginPath(); hi.forEach((v, i) => (i ? tx.lineTo(i * step, Y(v)) : tx.moveTo(0, Y(v)))); for (let i = N - 1; i >= 0; i--) tx.lineTo(i * step, Y(lo[i])); tx.closePath();
    const g = tx.createLinearGradient(0, top, 0, base); g.addColorStop(0, rgba(T.c1, 0.75)); g.addColorStop(1, rgba(T.c2, 0.12)); tx.fillStyle = g; tx.fill();
    tx.save(); tx.shadowColor = T.c1; tx.shadowBlur = 8 * d; tx.strokeStyle = T.c1; tx.lineWidth = 1.4 * d; tx.beginPath(); hi.forEach((v, i) => (i ? tx.lineTo(i * step, Y(v)) : tx.moveTo(0, Y(v)))); tx.stroke(); tx.restore();
    hi.forEach((v, i) => (acc[i] = v));
  });
  tx.fillStyle = 'rgba(139,147,184,.8)'; tx.font = `${9.5 * d}px "SF Mono",monospace`;
  [['-60m', 0, 'left'], ['-30m', w / 2, 'center'], ['ahora', w, 'right']].forEach(([s, x, al]) => { tx.textAlign = al; tx.fillText(s, x, h - 2 * d); });
  css('legend').innerHTML = ORDER.map((k) => `<span><i style="background:${TOOLS[k].c1}"></i>${TOOLS[k].short}</span>`).join('');
}

function effective(d) {
  const sessions = d.sessions.map((s) => (ovState.has(s.id) ? { ...s, state: ovState.get(s.id), lastActive: ovState.get(s.id) === 'working' ? Date.now() : ovState.get(s.id) === 'idle' ? Date.now() - 3 * 60e3 : Date.now() - 30 * 60e3 } : s));
  return { ...d, sessions: [...sessions, ...fakes.map((f) => ({ ...f, lastActive: f.state === 'working' ? Date.now() : f.state === 'idle' ? Date.now() - 3 * 60e3 : Date.now() - 30 * 60e3 }))] };
}
function rebuild() { applyData(raw, true); }
function applyData(d0, internal) {
  if (!internal) raw = d0;
  const d = effective(d0);
  data = d; recount(); scene.setSessions(d.sessions); if (MODE === 'canvas') renderTravel();
  renderDepts(); renderList(); renderDetail(); renderSources(); renderTimeline();
}
function connect() {
  const es = new EventSource('/events');
  es.onmessage = (m) => { try { applyData(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  es.onerror = () => { es.close(); setTimeout(connect, 1500); };
}
setInterval(() => { css('clock').textContent = new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' · ' + data.sessions.length + ' sesiones'; }, 1000);
setInterval(() => { renderList(); if (selectedId) renderDetail(); }, 5000);
new ResizeObserver(() => renderTimeline()).observe(tl.parentElement);

/* ───────── menú de debugging (tecla D) ───────── */
if (MODE === 'cycle') {
  const P = document.createElement('div'); P.id = 'dbg'; P.className = 'glass hidden';
  const sl = (id, label, min, max, step, val) => `<label class="sl"><span>${label}<b id="${id}v">${val}</b></span><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${val}"></label>`;
  P.innerHTML = `<div class="dh"><b>Debug</b><span id="fps">— fps</span><button id="dx">×</button></div>
  <h5>Fase de todas las sesiones</h5>
  <div class="btns" id="phb"><button data-p="auto" class="on">Auto</button><button data-p="0">Tinta</button><button data-p="1">Arrecife</button><button data-p="2">Jardín</button><button data-p="3">Sistema</button></div>
  ${sl('dph', 'Fase continua (0 → 3)', 0, 3, 0.01, 0)}
  <h5>Tiempo y transición</h5>
  ${sl('dsp', 'Velocidad de morph', 0.05, 3, 0.05, 0.42)}${sl('dts', 'Escala de tiempo', 0, 3, 0.05, 1)}
  <h5>Parámetros (anulan los reales)</h5>
  ${['g|Crecimiento|0.3', 'wilt|Marchitez|0', 'bloom|Floración|0.6', 'act|Actividad|0.6'].map((x) => { const [k, l, v] = x.split('|'); return `<label class="sl"><span><input type="checkbox" id="dc_${k}"> ${l}<b id="dv_${k}">${v}</b></span><input id="dr_${k}" type="range" min="0" max="1" step="0.01" value="${v}"></label>`; }).join('')}
  <h5>Sesión seleccionada: <i id="dsel">ninguna</i></h5>
  <div class="btns" id="dst"><button data-s="working">Trabajando</button><button data-s="idle">En mesa</button><button data-s="away">Descanso</button><button data-s="auto">Real</button></div>
  <div class="btns" id="dsp2"><button data-p="0">Tinta</button><button data-p="1">Arrecife</button><button data-p="2">Jardín</button><button data-p="3">Sistema</button><button data-p="auto">Auto</button></div>
  <h5>Acciones</h5>
  <div class="btns"><button id="dbirth">▶ Replay nacimiento</button><button id="dburst">⚡ Evento a todas</button><button id="dburst1">⚡ A la seleccionada</button></div>
  <div class="btns"><button data-add="claude">+ Claude</button><button data-add="codex">+ Codex</button><button data-add="antigravity">+ Antigravity</button><button id="dclear">Quitar simuladas</button><button id="dcycle">↻ Ciclo automático</button></div>`;
  document.body.appendChild(P);
  const $ = (id) => document.getElementById(id);
  const toggle = () => P.classList.toggle('hidden');
  const dbtn = document.createElement('button'); dbtn.className = 'viewtoggle glass'; dbtn.style.left = MODE === 'canvas' ? '20px' : '190px'; dbtn.textContent = 'Debug (D)'; dbtn.onclick = toggle; document.body.appendChild(dbtn);
  addEventListener('keydown', (e) => { if ((e.key === 'd' || e.key === 'D') && !/input|textarea/i.test(e.target.tagName)) toggle(); });
  $('dx').onclick = toggle;
  const dbg = scene.debug;
  $('phb').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; [...$('phb').children].forEach((c) => c.classList.toggle('on', c === b)); stopCycle(); scene.setForce(null, b.dataset.p === 'auto' ? null : +b.dataset.p); if (b.dataset.p !== 'auto') { $('dph').value = b.dataset.p; $('dphv').textContent = b.dataset.p; } };
  $('dph').oninput = (e) => { stopCycle(); [...$('phb').children].forEach((c) => c.classList.remove('on')); $('dphv').textContent = e.target.value; scene.setForce(null, +e.target.value); };
  $('dsp').oninput = (e) => { dbg.speed = +e.target.value; $('dspv').textContent = e.target.value; };
  $('dts').oninput = (e) => { dbg.timeScale = +e.target.value; $('dtsv').textContent = e.target.value; };
  for (const k of ['g', 'wilt', 'bloom', 'act']) {
    const upd = () => { dbg[k] = $('dc_' + k).checked ? +$('dr_' + k).value : null; $('dv_' + k).textContent = $('dr_' + k).value; scene.relayout(); };
    $('dc_' + k).onchange = upd; $('dr_' + k).oninput = () => { $('dc_' + k).checked = true; upd(); };
  }
  const selSess = () => data.sessions.find((s) => s.id === selectedId);
  $('dst').onclick = (e) => { const b = e.target.closest('button'); const s = selSess(); if (!b || !s) return; if (b.dataset.s === 'auto') ovState.delete(s.id); else ovState.set(s.id, b.dataset.s); const f = fakes.find((x) => x.id === s.id); if (f && b.dataset.s !== 'auto') f.state = b.dataset.s; rebuild(); };
  $('dsp2').onclick = (e) => { const b = e.target.closest('button'); if (!b || !selectedId) return; scene.setForce(selectedId, b.dataset.p === 'auto' ? null : +b.dataset.p); };
  $('dbirth').onclick = () => { stopCycle(); scene.setForce(null, null); scene.replayBirth(); };
  $('dburst').onclick = () => scene.burst(null);
  $('dburst1').onclick = () => selectedId && scene.burst(selectedId);
  P.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => { const tool = b.dataset.add, n = ++fakeN; fakes.push({ id: `${tool}:sim-${n}`, tool, title: `Sesión simulada ${n}`, project: 'debug', cwd: '/debug', model: 'sim', ctx: { used: 40000 + n * 9000, max: 200000 }, steps: 40 + n * 35, events: [], pulses: [], activity: 'simulando…', state: 'working' }); rebuild(); }));
  $('dclear').onclick = () => { fakes = []; ovState.clear(); rebuild(); };
  let cyc = null;
  function stopCycle() { if (cyc) { clearInterval(cyc); cyc = null; $('dcycle').classList.remove('on'); } }
  $('dcycle').onclick = () => { if (cyc) return stopCycle(); $('dcycle').classList.add('on'); let ph = 0; scene.setForce(null, 0); cyc = setInterval(() => { ph = (ph + 1) % 4; scene.setForce(null, ph); $('dph').value = ph; $('dphv').textContent = ph; }, 5200); };
  let fr = 0, ft = performance.now();
  (function loop() { fr++; const n = performance.now(); if (n - ft > 1000) { $('fps').textContent = Math.round(fr * 1000 / (n - ft)) + ' fps'; fr = 0; ft = n; } $('dsel').textContent = selSess()?.title.slice(0, 22) || 'ninguna'; requestAnimationFrame(loop); })();
}
if (MODE === 'canvas') {
  const P = document.createElement('div'); P.id = 'dbg'; P.className = 'glass hidden';
  const CN = [['indigo', 'Celeste', 'trabaja'], ['bermellon', 'Bermellón', 'espera'], ['siena', 'Siena', 'error'], ['salvia', 'Salvia', 'terminó'], ['ocre', 'Ocre', 'publicó/build'], ['payne', 'Payne', '7 días'], ['violeta', 'Violeta', 'contexto'], ['garanza', 'Garanza', 'cuota'], ['plomo', 'Plomo', 'debug/seo']];
  const CH = { indigo: '#38bdf8', bermellon: '#ff1c1c', siena: '#3b2417', salvia: '#86b27a', ocre: '#ffc800', payne: '#6a7380', violeta: '#7a4fe0', garanza: '#ff1f9c', plomo: '#f4f6fa' };
  P.innerHTML = `<div class="dh"><b>Debug</b><span id="fps">— fps</span><button id="dx">×</button></div>
  <h5>Fase de todos los clusters</h5>
  <div class="btns" id="phb"><button data-p="auto" class="on">Auto</button><button data-p="0">Tinta</button><button data-p="1">Arrecife</button><button data-p="2">Jardín</button><button data-p="3">Sistema solar</button></div>
  <h5>Color del item seleccionado: <i id="dsel">ninguno</i></h5>
  <div class="btns sw" id="dcol">${CN.map(([k, n, h]) => `<button data-c="${k}" style="border-left:5px solid ${CH[k]}" title="${h}">${n}</button>`).join('')}<button data-c="auto">Real</button></div>
  <h5>Pulsos</h5>
  <div class="btns" id="dpul"><button data-a="rep">Repetir pulso</button><button data-a="all">Los 6 a la vez</button><button data-a="rapid">Ráfaga de colores</button></div>`;
  const dock = document.createElement('div'); dock.id = 'dock'; document.body.appendChild(dock); dock.appendChild(document.getElementById('detail')); dock.appendChild(P);
  const $ = (id) => document.getElementById(id);
  const toggle = () => P.classList.toggle('hidden');
  const dbtn = document.createElement('button'); dbtn.className = 'viewtoggle glass'; dbtn.style.left = '20px'; dbtn.textContent = 'Debug (`)'; dbtn.onclick = toggle; document.body.appendChild(dbtn);
  addEventListener('keydown', (e) => { if (e.key === '`' && !/input|textarea/i.test(e.target.tagName)) toggle(); });
  const abtn = document.createElement('button'); abtn.className = 'viewtoggle glass'; abtn.style.left = '130px'; abtn.textContent = 'Ajustes'; document.body.appendChild(abtn);
  const settings = initSettings({ dock, button: abtn, getCfg: () => CFG, save: saveCfg });
  loadCfg().then(() => settings.redraw());
  $('dx').onclick = toggle;
  $('phb').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; [...$('phb').children].forEach((c) => c.classList.toggle('on', c === b)); scene.setStyle(b.dataset.p === 'auto' ? null : +b.dataset.p); };
  const PULSES = ['bermellon', 'ocre', 'payne', 'siena', 'violeta', 'garanza'];
  $('dcol').onclick = (e) => { const b = e.target.closest('button'); if (!b || !selectedId) return; scene.setColor(selectedId, b.dataset.c === 'auto' ? null : b.dataset.c); };
  $('dpul').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
    if (a === 'rep') scene.pulse(selectedId, scene.colorOf(selectedId) && PULSES.includes(scene.colorOf(selectedId)) ? scene.colorOf(selectedId) : 'bermellon');
    else if (a === 'all') scene.pulse(selectedId, PULSES);
    else if (selectedId) { let i = 0; const id = selectedId; const iv = setInterval(() => { scene.setColor(id, ['indigo', ...PULSES][i % 7]); if (++i > 13) { clearInterval(iv); scene.setColor(id, null); } }, 420); } };
  const selSess = () => data.sessions.find((s) => s.id === selectedId);
  let fr = 0, ft = performance.now();
  (function loop() { fr++; const n = performance.now(); if (n - ft > 1000) { $('fps').textContent = Math.round(fr * 1000 / (n - ft)) + ' fps'; fr = 0; ft = n; } const s = selSess(); $('dsel').textContent = s ? s.title.slice(0, 22) + ' · ' + (scene.colorOf(s.id) || '') : 'ninguno (haz clic en un item)'; requestAnimationFrame(loop); })();
}
loadCfg().then(() => { renderDetail(); renderList(); });
connect();
window.__canvas = { scene, applyData, select, rebuild, get data() { return data; } };
