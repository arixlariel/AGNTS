// Agent Canvas — interfaz y datos. El lienzo 2D vive en canvas.js.
import { createScene, PHASES, COLORS } from './canvas.js';
import { statusPhrase } from './status.js';
import { detailHTML, TOOL_ICON } from './panel.js';
import { createWatercolorUI, paintEntry } from './watercolor-ui.js';
document.body.classList.add('mode-canvas');
const wcUi = createWatercolorUI();
const PH_COL = ['#b89d7a', '#4ca6c4', '#84b472', '#e2b254'];
const PH_SHORT = ['Tinta', 'Arrecife', 'Jardín', 'Solar'];

const TOOLS = {
  claude:      { name: 'Claude Code', short: 'CC', c1: '#a9b1d6', c2: '#6f78a0', sub: 'Bloom' },
  codex:       { name: 'Codex',       short: 'CX', c1: '#a9b1d6', c2: '#6f78a0', sub: 'Lattice' },
  antigravity: { name: 'Antigravity', short: 'AG', c1: '#a9b1d6', c2: '#6f78a0', sub: 'Orbit' },
  local:       { name: 'Local',       short: 'LC', c1: '#a9b1d6', c2: '#6f78a0', sub: 'Local' },
};
const ORDER = ['claude', 'codex', 'antigravity', 'local'];
const ALERT_SET = new Set(['waiting', 'error', 'loop', 'collision', 'quota']);
// Alertas del contador de cada tarjeta: solo rojo (espera), rosa (cuota), gris (error/bucle/colisión) y azul (contexto/compactación)
const URGENT_KIND = new Set(['waiting', 'quota', 'error', 'loop', 'collision', 'compact', 'context']);

let data = { sessions: [], sources: [], harnesses: [], git: {}, hitl: [], demo: false };
let realSessions = [];
const fakeClusters = new Map();
let activeFakeKey = null, fakeClusterSeq = 0, fakeItemSeq = 0;
let updateFakeInfo = () => {};
let selectedId = null;
let expandedTimeline = false;
const detailCache = new Map();
let officeQuery = '';
const mutedTools = new Set(); // harnesses apagados desde su tarjeta
const NO_HITS = { q: '', hits: {}, state: 'ok' }; // state: 'ok' | 'wait' | 'fail'
let officeActivity = NO_HITS; // qué agentes han tocado lo que se busca (últimas 24 h)
const plainText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Un trazo grande del que cuelgan dos pequeños; el CSS rellena los que deja ver cada filtro
const REL_ICON = '<svg viewBox="0 0 16 14.6" aria-hidden="true"><path d="M6.29 6.48 4.3 9.81M9.71 6.48l1.99 3.33"/><circle class="pa" cx="8" cy="3.6" r="2.8"/><circle class="hi" cx="3" cy="12" r="2"/><circle class="hi" cx="13" cy="12" r="2"/></svg>';
let officeRel = 'all'; // 'all' | 'parents' | 'children'
let officeProject = null; // clave del proyecto seleccionado en el menú; null = todos

let pendingInlineFocus = Boolean(window.__canvasInline || document.documentElement.classList.contains('inline'));
let focusTarget = window.__canvasFocus || null;
const normPath = (p) => String(p || '').replace(/[\\/]+$/, '').toLowerCase();
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function findClusterKey(hint) {
  const cs = scene.clusters();
  if (!cs.length) return null;
  if (hint) {
    if (typeof hint === 'string') {
      const h = normPath(hint), hn = normName(hint);
      return cs.find((c) => normPath(c.key) === h || normPath(c.key) === 'dir:' + h || normName(c.name) === hn)?.key || null;
    }
    const k = normPath(hint.key), cwd = normPath(hint.cwd), nm = normName(hint.project);
    const exact = cs.find((c) => (k && normPath(c.key) === k) || (cwd && normPath(c.key) === 'dir:' + cwd));
    if (exact) return exact.key;
    if (nm) {
      const byName = cs.find((c) => normName(c.name) === nm);
      if (byName) return byName.key;
    }
  }
  return null;
}
function applyPendingInlineFocus() {
  if (!pendingInlineFocus) return;
  const key = findClusterKey(focusTarget);
  if (key) {
    scene.setInlineFocus?.(key);
    scene.focusCluster(key, true);
    pendingInlineFocus = false;
  }
}
window.addEventListener('canvas-focus', (ev) => {
  focusTarget = ev.detail || null;
  if (window.__canvasInline || document.documentElement.classList.contains('inline')) {
    pendingInlineFocus = true;
    applyPendingInlineFocus();
  }
});

const counts = {};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ago = (ms) => { const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? 'ahora' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; };
const fmtTok = (n) => (n == null || !Number.isFinite(n) ? '—' : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
const fmtReset = (ts) => {
  if (!ts) return '';
  const ms = (typeof ts === 'number' && ts < 1e12 ? ts * 1000 : Number(ts)) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return h < 48 ? `${h}h${m ? ` ${m}m` : ''}` : `${Math.round(h / 24)}d`;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const css = (id) => document.getElementById(id);
let CFG = { contextWarnTokens: 125_000, editor: 'auto', platform: '' };
const loadCfg = () => fetch('/api/config').then((r) => r.json()).then((c) => { CFG = c; }).catch(() => {});
const PHRASE_MAX = 32;
const phrase = (s) => statusPhrase(s, CFG, Date.now(), PHRASE_MAX);

/* ── badge dinámico en pestaña (título + favicon) ── */
const FAV_BASE = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%23e9e4d8'/><path d='M11 12Q19 5 22 18M11 12Q7 20 14 25' fill='none' stroke='%232a241e' stroke-width='1.6'/><circle cx='11' cy='12' r='6' fill='%232d7fa3'/><circle cx='22' cy='18' r='4.6' fill='%23cf6a48'/><circle cx='14' cy='25' r='3.4' fill='%236f9c62'/>";
let lastBadgeSig = '';
function updateTabBadge() {
  let urgent = 0, hasWaiting = false;
  for (const s of data.sessions) {
    if (s.hitlPending || s.status === 'waiting') { urgent++; hasWaiting = true; }
    else if (ALERT_SET.has(s.status) || s.loop || s.collision) urgent++;
  }
  const sig = `${urgent}:${hasWaiting ? 1 : 0}`;
  if (sig === lastBadgeSig) return;
  lastBadgeSig = sig;
  document.title = urgent > 0 ? `(${urgent}) Agent Canvas` : 'Agent Canvas';
  const link = document.querySelector('link[rel="icon"]');
  if (link) {
    const dot = urgent > 0
      ? `<circle cx='25' cy='7' r='6.5' fill='%23e02a1c' stroke='%23e9e4d8' stroke-width='2'/>`
      : '';
    link.href = `data:image/svg+xml,${FAV_BASE}${dot}</svg>`;
  }
  const b = document.getElementById('officeBadge');
  if (b) {
    b.textContent = urgent > 0 ? String(urgent) : '';
    b.classList.toggle('hidden', urgent === 0);
    b.classList.toggle('hot', hasWaiting);
  }
  wcUi.setBadge(urgent, hasWaiting);
}

/* ── etiquetas DOM proyectadas desde la escena (limpias: sin fase ni luz redundante) ── */
const labelLayer = document.createElement('div'); labelLayer.id = 'labels'; css('stage').after(labelLayer);
// Colores de estado, del más al menos urgente: manda el primero que tenga algún agente del proyecto
const COLOR_PRIORITY = ['bermellon', 'garanza', 'siena', 'violeta', 'plomo', 'ocre', 'indigo', 'salvia'];
const colorName = (s) => scene.colorOf(s.id) || 'salvia';
const topColor = (list) => COLOR_PRIORITY.find((cn) => list.some((s) => colorName(s) === cn)) || 'salvia';
const sessColor = (s) => (typeof scene !== 'undefined' && COLORS[scene.colorOf(s.id)]) || TOOLS[s.tool]?.c1 || '#a9b1d6';
const isChild = (s) => Boolean(s.parentId || s.kind === 'thread');
// Texto de un agente: el mismo en su fila del menú y sobre el lienzo
// Con una búsqueda en marcha, la fila cuenta lo que coincide en vez del estado
const hitText = (h) => `${h.text}, ${ago(h.t) === 'ahora' ? 'ahora' : `hace ${ago(h.t)}`}`;
const entryText = (s, withProject = true, hit = null) => `<b>${esc(s.title)}</b><small>${esc(hit ? hitText(hit) : [withProject && s.project, phrase(s).text].filter(Boolean).join(' · '))}</small>`;
const pool = new Map();
function onLabels(list, ctx) {
  const seen = new Set();
  let selPt = null;
  for (const it of list) {
    if (it.hub != null) continue;
    const s = it.e.s;
    const sel = it.id === ctx.selected, hov = it.id === ctx.hover, work = s.state === 'working';
    if (sel) selPt = { x: it.x, y: it.y, color: sessColor(s) };
    const full = sel || hov || work;
    if (!full) continue;
    const key = it.id;
    seen.add(key);
    let el = pool.get(key);
    if (!el) {
      el = document.createElement('div');
      el.innerHTML = '<canvas aria-hidden="true"></canvas><span class="oname"></span>';
      labelLayer.appendChild(el);
      pool.set(key, el);
    }
    const html = entryText(s);
    const cn = colorName(s);
    const lit = sel || hov;
    const k = `${html}|${cn}|${lit}`;
    if (el._k !== k) {
      el._k = k;
      el.className = `lab${isChild(s) ? ' kid' : ''}${lit ? ' lit' : ''}`;
      el.dataset.cn = cn;
      el.lastChild.innerHTML = html;
      paintEntry(el.firstChild, el, key);
      el._w = el.offsetWidth;
      el._h = el.offsetHeight;
    }
    const r = (it.R * 0.9) * ctx.pxPerUnit / it.w;
    el.style.transform = `translate(${Math.round(it.x - el._w / 2)}px,${Math.round(it.y - r - 8 - el._h)}px)`;
    el.style.opacity = clamp(1.4 - it.w / 90, 0.25, 1);
  }
  for (const [k, el] of pool) if (!seen.has(k)) { el.remove(); pool.delete(k); }
  wcUi.setSelectedPoint(selPt);
}

// Un clic en el lienzo vacío con el menú abierto solo cierra el menú; no toca la selección.
function onCanvasPick(id, x, y, clusterKey) {
  if (document.body.classList.contains('office-open') && !wcUi.insideMenu(x, y)) {
    setOfficeOpen(false);
    if (!id && !clusterKey) return;
  }
  if (clusterKey) { // nombre de un proyecto: se centra entero, sin panel que le quite sitio
    select(null);
    scene.focusCluster(clusterKey);
    return;
  }
  select(id);
}

let scene;
try {
  scene = createScene(css('stage'), { onLabels, onPick: onCanvasPick, maxDpr: 1.5 });
} catch (e) {
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">No se pudo inicializar el lienzo.<br><small>${esc(e.message).slice(0, 200)}</small></div>`);
  throw e;
}

/* ── pellizco del trackpad: siempre amplía el lienzo, nunca la página ──
   Si la página llega a ampliarse, los elementos fijos (como el botón del menú) quedan fuera de la vista. */
const pageZoomed = () => (window.visualViewport?.scale || 1) > 1.01;
const zoomStage = (x, y, deltaY) => css('stage').dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaY, cancelable: true }));
// Chrome, Edge y Firefox envían el pellizco como rueda con Ctrl
window.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.stopImmediatePropagation();
  if (pageZoomed() && e.deltaY > 0) return; // página ya ampliada: al alejar, el navegador la devuelve a su tamaño
  e.preventDefault();
  if (!pageZoomed()) zoomStage(e.clientX, e.clientY, e.deltaY * 6.25); // deltaY llega como 100·ln(escala): así el lienzo sigue a los dedos
}, { capture: true, passive: false });
// Safari usa eventos de gesto propios
let pinch = 0;
window.addEventListener('gesturestart', (e) => {
  pinch = pageZoomed() ? 0 : 1;
  if (pinch) e.preventDefault();
});
window.addEventListener('gesturechange', (e) => {
  if (!pinch) return;
  e.preventDefault();
  zoomStage(e.clientX, e.clientY, -Math.log(e.scale / pinch) / 0.0016);
  pinch = e.scale;
});
window.addEventListener('gestureend', (e) => { if (pinch) e.preventDefault(); });

function fetchSessionDetail(id) {
  if (!id || id.startsWith('fake:')) return;
  fetch(`/api/session?id=${encodeURIComponent(id)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d) return;
      detailCache.set(id, { ...d, at: Date.now() });
      if (selectedId === id) renderDetail();
    })
    .catch(() => {});
}

function select(id, { focus = false } = {}) {
  const next = focus ? id : (id === selectedId ? null : id);
  const changed = next !== selectedId;
  selectedId = next;
  if (changed) expandedTimeline = false;
  if (selectedId) {
    const s = data.sessions.find((x) => x.id === selectedId);
    if (s?.fake && fakeClusters.has(s.cwd)) {
      activeFakeKey = s.cwd;
      updateFakeInfo();
    }
    fetchSessionDetail(selectedId);
  }
  renderDetail();
  if (focus && selectedId) scene.focusItem(selectedId);
  else scene.select(selectedId);
}

/* ── cuaderno cartográfico inferior izquierdo: rosa de los vientos + bloques en acuarela ── */
let officePanel = null;

function updateAtlasMeta() {
  const n = scene.clusters().length;
  const t = data.sessions.length;
  const sub = document.getElementById('officeSub');
  if (sub) sub.textContent = `${n} ${n === 1 ? 'PROYECTO' : 'PROYECTOS'} · ${t} ${t === 1 ? 'AGENTE' : 'AGENTES'}`;
}

function setOfficeOpen(open, { search = true } = {}) {
  document.body.classList.toggle('office-open', open);
  const btn = document.getElementById('officeBtn');
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    renderOffice();
    fetch('/api/activity').catch(() => {}); // pone al día el registro mientras se abre
    if (search) setTimeout(() => document.getElementById('officeSearch')?.focus({ preventScroll: true }), 40);
  } else if (officePanel?.contains(document.activeElement)) document.activeElement.blur();
  wcUi.setMenu(open);
  wcUi.schedule();
}

function initOfficeMenu() {
  if (officePanel) return;
  const dockLeft = document.createElement('div');
  dockLeft.className = 'compass-dock';

  const btn = document.createElement('button');
  btn.id = 'officeBtn';
  btn.className = 'office-btn';
  btn.title = 'Abrir o cerrar el menú (I)';
  btn.setAttribute('aria-label', 'Abrir o cerrar proyectos, cuotas y buscador');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<b id="officeBadge" class="obadge hidden"></b>';
  btn.onclick = () => setOfficeOpen(!document.body.classList.contains('office-open'));

  dockLeft.append(btn);
  document.body.appendChild(dockLeft);

  officePanel = document.createElement('aside');
  officePanel.id = 'office';
  officePanel.className = 'office';
  officePanel.innerHTML = `
    <div class="oh c-arc">
      <div class="ohtit"><b>Agent Canvas</b><small id="officeSub">ATLAS</small></div>
    </div>
    <div class="osec osearch c-arc" data-wc-block="search">
      <input id="officeSearch" type="search" placeholder="⌕ Buscar proyecto, agente o actividad…" aria-label="Buscar proyecto, agente o actividad de las últimas 24 horas" autocomplete="off" />
      <div id="officeRel" class="orel" role="group" aria-label="Parentesco">
        <button data-rel="parents" title="Solo padres" aria-pressed="false">${REL_ICON}Padres</button>
        <button data-rel="children" title="Solo hijos" aria-pressed="false">${REL_ICON}Hijos</button>
      </div>
    </div>
    <div id="officeHitl"></div>
    <div id="officeClaims"></div>
    <div class="osec" data-wc-block="harnesses">
      <div class="ost c-arc">Editor</div>
      <div id="officeHarnesses" class="hlist"></div>
    </div>
    <div id="officeResults" class="ores"></div>`;
  document.body.appendChild(officePanel);
  wcUi.attachScroll(officePanel);
  for (const ev of ['pointerover', 'pointerout', 'focusin', 'focusout']) officePanel.addEventListener(ev, wcUi.schedule);

  // Pulsar fuera cierra el menú. El lienzo lo resuelve onCanvasPick, para no cerrarlo al arrastrar.
  document.addEventListener('click', (e) => {
    if (!document.body.classList.contains('office-open')) return;
    const path = e.composedPath();
    if (path.includes(css('stage')) || path.includes(dockLeft)) return;
    if (path.includes(officePanel)) {
      if (path.some((n) => n.matches?.('button,input,label')) || wcUi.insideMenu(e.clientX, e.clientY)) return;
    }
    setOfficeOpen(false);
  });
  document.getElementById('officeSearch').addEventListener('input', (e) => {
    officeQuery = e.target.value;
    searchActivity();
    renderOfficeResults();
  });
  document.getElementById('officeRel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rel]');
    if (!b) return;
    officeRel = officeRel === b.dataset.rel ? 'all' : b.dataset.rel;
    for (const x of e.currentTarget.children) x.setAttribute('aria-pressed', String(x.dataset.rel === officeRel));
    renderOfficeResults();
  });
  officePanel.addEventListener('click', (e) => {
    const hbtn = e.target.closest('[data-hitl-id]');
    if (hbtn) {
      resolveHitl(hbtn.dataset.hitlId, hbtn.dataset.hitlDec, hbtn);
      return;
    }
    const cbtn = e.target.closest('[data-release-claim]');
    if (cbtn) {
      releaseOfficeClaim(cbtn.dataset.releaseClaim, cbtn);
      return;
    }
    const card = e.target.closest('.hcard[data-tool]');
    if (card) {
      const id = card.dataset.tool;
      if (!mutedTools.delete(id)) mutedTools.add(id);
      renderOfficeHarnesses();
      renderOfficeResults();
      return;
    }
    const itemBtn = e.target.closest('[data-item-id]');
    if (itemBtn) {
      const id = itemBtn.dataset.itemId;
      select(id, { focus: true });
      if (window.innerWidth <= 900) setOfficeOpen(false);
      return;
    }
    const projBtn = e.target.closest('[data-cluster-key]');
    if (projBtn) {
      const k = projBtn.dataset.clusterKey;
      officeProject = officeProject === k ? null : k;
      renderOfficeResults();
      if (officeProject) {
        scene.focusCluster(k);
        revealProjectAgents();
      }
    }
  });
}

// Baja la lista lo justo para que asomen los agentes, sin perder de vista el proyecto elegido
function revealProjectAgents() {
  const row = officePanel.querySelector('[data-cluster-key].sel');
  const agents = officePanel.querySelector('[data-wc-block="items"]');
  if (!row || !agents) return;
  const box = officePanel.getBoundingClientRect();
  const toRow = row.getBoundingClientRect().top - box.top - 40;
  const toAgents = agents.getBoundingClientRect().top + Math.min(agents.offsetHeight, 190) - box.bottom + 20;
  const by = Math.min(toRow, toAgents);
  if (by > 0) officePanel.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function quotaBarHTML(label, bucket) {
  if (!bucket || typeof bucket.pct !== 'number') return '';
  const pct = clamp(Math.round(bucket.pct), 0, 100);
  const cls = pct >= 90 ? 'hot' : pct >= 70 ? 'warn' : '';
  const rst = fmtReset(bucket.resetsAt);
  return `<div class="qrow">
    <div class="qlab"><span>${esc(label)}</span><b>${pct}%${rst ? ` · ${esc(rst)}` : ''}</b></div>
    <div class="qbar ${cls}"><i style="width:${pct}%"></i></div>
  </div>`;
}

function renderOfficeHitl() {
  const host = document.getElementById('officeHitl');
  if (!host) return;
  const list = data.hitl || [];
  if (!list.length) { host.innerHTML = ''; return; }
  host.innerHTML = `<div class="osec" data-wc-block="hitl"><div class="ost c-arc">Aprobaciones HITL (${list.length})</div>${list.map((h) => `
    <div class="hitlmini c-arc">
      <div class="hmtop"><button class="linkbtn" data-item-id="${esc(h.sessionId)}"><b>${esc(h.toolName)}</b></button><span>${esc(h.summary || '')}</span></div>
      <div class="hitlacts">
        <button class="hbtn allow" data-hitl-id="${esc(h.id)}" data-hitl-dec="allow">Aprobar</button>
        <button class="hbtn deny" data-hitl-id="${esc(h.id)}" data-hitl-dec="deny">Denegar</button>
      </div>
    </div>`).join('')}</div>`;
}

function renderOfficeClaims() {
  const host = document.getElementById('officeClaims');
  if (!host) return;
  const list = data.claims || [];
  if (!list.length) { host.innerHTML = ''; return; }
  const cs = scene.clusters();
  const findClusterKey = (cl) => {
    const byCwd = cl.cwd && cs.find((c) => c.key.toLowerCase() === cl.cwd.toLowerCase());
    if (byCwd) return byCwd.key;
    const byName = cl.project && cs.find((c) => c.name.toLowerCase() === cl.project.toLowerCase());
    return byName ? byName.key : null;
  };
  host.innerHTML = `<div class="osec" data-wc-block="claims"><div class="ost c-arc">Reservas activas (${list.length})</div><div class="claimlist">${list.map((cl) => {
    const ck = findClusterKey(cl);
    const label = `${cl.project || cl.cwd || 'Proyecto'} · ${cl.scope || '*'}`;
    return `<div class="claimrow c-arc">
      <button class="claimmain" ${ck ? `data-cluster-key="${esc(ck)}"` : ''}>
        <b>${esc(cl.agent)}</b>
        <span>${esc(label)}${cl.note ? ` — ${esc(cl.note)}` : ''}</span>
      </button>
      <em class="claimttl">${cl.expiresInMin ?? 0}m</em>
      <button class="claimx" data-release-claim="${esc(cl.id)}" title="Liberar reserva" aria-label="Liberar reserva">×</button>
    </div>`;
  }).join('')}</div></div>`;
}

// Repintar solo lo que cambia: los datos llegan cada 2 s y no deben tragarse un clic a medias ni el foco del teclado
let pressing = false;
addEventListener('pointerdown', () => { pressing = true; }, true);
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { pressing = false; }, true);
function setHTML(host, html) {
  if (host._html === html || (pressing && host._html)) return;
  host._html = html;
  const f = host.contains(document.activeElement) ? document.activeElement : null;
  const key = f && ['data-tool', 'data-cluster-key', 'data-item-id'].find((k) => f.hasAttribute(k));
  const val = key && f.getAttribute(key);
  host.innerHTML = html;
  if (key) host.querySelector(`[${key}="${CSS.escape(val)}"]`)?.focus({ preventScroll: true });
}

function renderOfficeHarnesses() {
  const host = document.getElementById('officeHarnesses');
  if (!host) return;
  const list = (data.harnesses || []).filter((h) => h.active);
  if (!list.length) { setHTML(host, '<div class="oempty">Sin harnesses activos</div>'); return; }
  setHTML(host, list.map((h) => {
    const metrics = [];
    if (h.tokens5h != null) metrics.push(`5h: ${fmtTok(h.tokens5h)}`);
    if (h.tokens7d != null) metrics.push(`7d: ${fmtTok(h.tokens7d)}`);
    if (h.cacheHitPct != null) metrics.push(`Caché ${h.cacheHitPct}%`);
    const alertN = data.sessions.filter((s) => s.tool === h.id && s.kind !== 'api' && URGENT_KIND.has(phrase(s).kind)).length;
    const bars = `${quotaBarHTML('Cuota 5h', h.quota5h)}${quotaBarHTML('Límite semanal', h.quotaWeek)}`;
    return `<button class="hcard c-arc" data-tool="${esc(h.id)}" aria-pressed="${!mutedTools.has(h.id)}" title="${mutedTools.has(h.id) ? 'Mostrar' : 'Ocultar'} sus proyectos y agentes">
      <div class="hhead">
        <span class="hico">${TOOL_ICON[h.id] || TOOL_ICON.local}</span>
        <b>${esc(h.id === 'claude' ? 'Claude' : h.label)}</b>
        <span class="hcnt">${alertN ? `<em>${alertN}!</em>` : ''}</span>
      </div>
      ${bars}
      ${metrics.length ? `<div class="hmeta">${metrics.map((m) => `<span>${esc(m)}</span>`).join('')}</div>` : ''}
    </button>`;
  }).join(''));
}

// Pregunta por la actividad cuando se deja de teclear; una respuesta de otra búsqueda ya no cuenta
let activityTimer = 0;
function searchActivity(delay = 180) {
  clearTimeout(activityTimer);
  const q = officeQuery.trim();
  if (q.length < 2) { officeActivity = NO_HITS; return; }
  // al seguir escribiendo se conserva lo anterior hasta que llegue lo nuevo, para que la lista no parpadee
  if (q !== officeActivity.q) officeActivity = { q, hits: officeActivity.q && q.startsWith(officeActivity.q) ? officeActivity.hits : {}, state: 'wait' };
  activityTimer = setTimeout(async () => {
    let next = { q, hits: {}, state: 'fail' };
    try {
      const r = await fetch(`/api/activity?q=${encodeURIComponent(q)}`);
      if (r.ok) next = { q, hits: (await r.json()).hits || {}, state: 'ok' };
    } catch { /* se dice en la lista */ }
    if (q !== officeQuery.trim()) return;
    officeActivity = next;
    if (document.body.classList.contains('office-open')) renderOfficeResults();
  }, delay);
}
// con una búsqueda abierta, lo que vayan haciendo los agentes entra solo
setInterval(() => { if (document.body.classList.contains('office-open')) searchActivity(0); }, 10_000);

function renderOfficeResults() {
  const host = document.getElementById('officeResults');
  if (!host) return;
  const q = plainText(officeQuery.trim());
  const cs = scene.clusters();
  const gitMap = data.git || {};

  if (officeProject && !cs.some((c) => c.key === officeProject)) officeProject = null;

  const kinds = (data.harnesses || []).filter((h) => h.active && !mutedTools.has(h.id));
  const keyOf = (s) => (s.cwd ? 'dir:' + s.cwd : 'solo:' + s.id);
  const matchFilters = (s) => !mutedTools.has(s.tool)
    && (officeRel === 'all' || isChild(s) === (officeRel === 'children'));
  const hitOf = (s) => (q ? officeActivity.hits[s.id] : null);
  const matchSess = (s) => matchFilters(s) && (!q || hitOf(s)
    || [s.title, s.project, s.branch].some((v) => plainText(v).includes(q)));

  const sorted = data.sessions.filter((s) => matchSess(s) && (!officeProject || keyOf(s) === officeProject)).sort((a, b) => {
    const pa = (a.hitlPending || a.status === 'waiting') ? 3 : (ALERT_SET.has(a.status) || a.loop || a.collision) ? 2 : a.state === 'working' ? 1 : 0;
    const pb = (b.hitlPending || b.status === 'waiting') ? 3 : (ALERT_SET.has(b.status) || b.loop || b.collision) ? 2 : b.state === 'working' ? 1 : 0;
    return pb - pa || (b.lastActive || 0) - (a.lastActive || 0);
  });
  // cada subagente va debajo de su padre; la familia ocupa el puesto de su miembro más urgente
  const byId = new Map(sorted.map((s) => [s.id, s]));
  const rootOf = (s) => {
    let cur = s;
    for (let n = 0; n < 8 && byId.has(cur.parentId); n++) cur = byId.get(cur.parentId);
    return cur;
  };
  const families = new Map(sorted.map((s) => [rootOf(s).id, [rootOf(s)]]));
  for (const s of sorted) if (rootOf(s) !== s) families.get(rootOf(s).id).push(s);
  // si solo coincide el subagente, su padre lo acompaña atenuado para que la sangría se entienda
  const kin = new Set();
  if (q && officeRel === 'all') {
    for (const list of families.values()) {
      const dad = isChild(list[0]) && data.sessions.find((x) => x.id === list[0].parentId);
      if (dad) { list.unshift(dad); kin.add(dad.id); }
    }
  }
  const items = [...families.values()].flat();

  const byProject = new Map(cs.map((c) => [c.key, []]));
  for (const s of data.sessions) if (matchFilters(s)) byProject.get(keyOf(s))?.push(s);
  // El proyecto elegido sigue en la lista aunque los filtros lo vacíen, para poder soltarlo
  const projects = cs.filter((c) => {
    if (c.key === officeProject) return true;
    const list = byProject.get(c.key);
    return list.length > 0 && (!q || plainText(c.name).includes(q) || list.some(matchSess));
  });
  const chosen = projects.find((c) => c.key === officeProject);

  const projHTML = projects.length
    ? `<div class="ogrp" data-wc-block="projects"${chosen ? ' data-chosen' : ''}><div class="ost c-arc">Proyectos</div>${projects.map((c) => {
        const cwd = c.key.startsWith('dir:') ? c.key.slice(4) : '';
        const g = cwd ? gitMap[cwd] : null;
        const projItems = byProject.get(c.key);
        const gitTag = g?.branch ? `${g.branch}${g.dirty ? ` · ${g.dirty} ${g.dirty === 1 ? 'cambio' : 'cambios'}` : ''}` : '';
        const sel = c === chosen;
        return `<button class="orow c-arc${sel ? ' sel' : ''}" data-cluster-key="${esc(c.key)}" data-cn="${topColor(projItems)}" aria-pressed="${sel}">
          <span class="oname"><b>${esc(c.name)}</b>${gitTag ? `<small>⎇ ${esc(gitTag)}</small>` : ''}</span>
          <span class="ocnt">${projItems.length}</span>
        </button>`;
      }).join('')}</div>`
    : '';

  const shownItems = chosen || q ? items : items.slice(0, 40);
  const emptyText = !kinds.length ? 'Ningún editor activo'
    : q && officeActivity.state === 'wait' ? 'Buscando…'
    : q && officeActivity.state === 'fail' ? 'No se pudo buscar en la actividad'
    : chosen ? `Nada en ${esc(chosen.name)} con estos filtros` : 'Sin resultados';
  const itemHTML = shownItems.length
    ? `<div class="ogrp" data-wc-block="items"><div class="ost c-arc">Agentes${chosen ? ` de ${esc(chosen.name)}` : ''}</div>${shownItems.map((s) => {
        return `<button class="orow c-arc${isChild(s) ? ' kid' : ''}${kin.has(s.id) ? ' kin' : ''}${s.id === selectedId ? ' sel' : ''}" data-item-id="${esc(s.id)}" data-cn="${colorName(s)}">
          <span class="oname">${entryText(s, !chosen, hitOf(s))}</span>
        </button>`;
      }).join('')}</div>`
    : `<div class="oempty c-arc">${emptyText}</div>`;

  setHTML(host, projHTML + itemHTML);
  wcUi.syncLayout();
  wcUi.schedule();
}

function renderOffice() {
  initOfficeMenu();
  updateAtlasMeta();
  if (!document.body.classList.contains('office-open')) return;
  renderOfficeHitl();
  renderOfficeClaims();
  renderOfficeHarnesses();
  renderOfficeResults();
  wcUi.syncLayout();
  wcUi.schedule();
}

async function releaseOfficeClaim(id, btn) {
  if (!id) return;
  if (btn) btn.disabled = true;
  try {
    await fetch('/api/claims/release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-agent-canvas': '1' },
      body: JSON.stringify({ id }),
    });
  } catch {}
}

async function resolveHitl(id, decision, btn) {
  if (btn) btn.disabled = true;
  try {
    await fetch('/api/hitl/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-agent-canvas': '1' },
      body: JSON.stringify({ id, decision }),
    });
  } catch {}
}

// Lo que dice el botón mientras se abre; vive fuera del DOM porque el panel se repinta con cada dato
let openNote = null; // { id, text }
let openNoteTimer = 0;
async function openEditor(cwd, file = '') {
  if (!cwd) return;
  const id = selectedId;
  const say = (text, ms = 0) => {
    clearTimeout(openNoteTimer);
    openNote = text ? { id, text } : null;
    if (ms) openNoteTimer = setTimeout(() => say(''), ms);
    renderDetail();
  };
  say('Abriendo…');
  try {
    const r = await fetch('/api/open-editor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-agent-canvas': '1' },
      body: JSON.stringify({ cwd, ...(file ? { file } : {}) }),
    });
    const out = await r.json().catch(() => ({}));
    if (r.ok && out.ok) say(`Abierto en ${EDITOR_NAME[out.editor] || 'el explorador'}`, 2200);
    else say(out.error || 'No se pudo abrir', 4000);
  } catch {
    say('El servidor no responde', 4000);
  }
}
const EDITOR_NAME = { antigravity: 'Antigravity', cursor: 'Cursor', code: 'VS Code' };

let syncStyleUi = () => {};
const lg = document.createElement('div'); lg.className = 'cycle';
lg.innerHTML = PHASES.map((p, i) => `<span data-phase="${i}" title="${p}" style="--c:${PH_COL[i]}">${PH_SHORT[i] || p}</span>`).join('') + '<button class="auto on" data-s="auto" title="Ciclo automático">Auto</button>';
document.body.appendChild(lg);
{
  let pinned = null;
  const mark = () => {
    lg.querySelectorAll('span[data-phase]').forEach((el, i) => el.classList.toggle('pin', pinned === i));
    lg.querySelector('.auto').classList.toggle('on', pinned == null);
    const phb = document.getElementById('phb');
    if (phb) [...phb.children].forEach((b) => b.classList.toggle('on', (pinned == null && b.dataset.p === 'auto') || String(pinned) === b.dataset.p));
    wcUi.setStyle(pinned);
  };
  syncStyleUi = (val) => { pinned = val; scene.setStyle(pinned); mark(); };
  lg.querySelectorAll('span[data-phase]').forEach((el, i) => el.addEventListener('click', () => syncStyleUi(pinned === i ? null : i)));
  lg.querySelector('.auto').addEventListener('click', () => syncStyleUi(null));
}

function recount() {
  for (const k of ORDER) counts[k] = { working: 0, idle: 0, away: 0, total: 0 };
  for (const s of data.sessions) { const c = counts[s.tool]; if (!c) continue; c[s.state]++; c.total++; }
}

addEventListener('keydown', (e) => {
  const typing = /input|textarea|select/i.test(e.target.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    setOfficeOpen(!document.body.classList.contains('office-open'));
    return;
  }
  if (!typing && e.key === '/') {
    e.preventDefault();
    setOfficeOpen(true);
    return;
  }
  if (typing) {
    if (e.key === 'Escape') setOfficeOpen(false);
    return;
  }
  // sin llevar el cursor al buscador: así la misma tecla lo cierra (con / se abre ya escribiendo)
  if (e.key.toLowerCase() === 'i' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) {
    setOfficeOpen(!document.body.classList.contains('office-open'), { search: false });
    return;
  }
  if (e.key === 'f' || e.key === 'F') { scene.reset(); }
  if (e.key === 'Escape') {
    if (document.body.classList.contains('office-open')) { setOfficeOpen(false); return; }
    selectedId = null; scene.select(null); scene.reset(); renderDetail();
  }
});

/* ──────────────────────────────── interfaz DOM ──────────────────────────── */

function syncDockState() {
  const dk = document.getElementById('dock');
  document.body.classList.toggle('dock-open', !!(dk && dk.querySelector(':scope > :not(.hidden):not(.leaving)')));
  wcUi.schedule();
}
function renderDetail() {
  const el = css('detail'), s = data.sessions.find((x) => x.id === selectedId);
  wcUi.attachScroll(el);
  if (!s) { wcUi.setPanel(false); syncDockState(); return; }
  const tl = TOOLS[s.tool] || TOOLS.local;
  const parent = s.parentId ? data.sessions.find((x) => x.id === s.parentId) || null : null;
  const children = data.sessions.filter((x) => x.parentId === s.id);
  const det = detailCache.get(s.id) || null;
  el.classList.remove('hidden'); wcUi.setPanel(true); syncDockState(); el.style.setProperty('--c1', sessColor(s)); el.style.setProperty('--c2', sessColor(s));
  const keep = el.scrollTop;
  setHTML(el, detailHTML(s, {
    demo: Boolean(data.demo),
    openText: openNote?.id === s.id ? openNote.text : '',
    cfg: CFG,
    tool: tl,
    color: sessColor(s),
    ago,
    parent,
    children,
    colorOf: (id) => {
      const target = data.sessions.find((x) => x.id === id);
      return target ? sessColor(target) : '#86b27a';
    },
    detail: det,
    claims: (data.claims || []).filter((cl) =>
      (cl.cwd && s.cwd && cl.cwd.toLowerCase() === s.cwd.toLowerCase())
      || (cl.project && s.project && cl.project.toLowerCase() === s.project.toLowerCase())
    ),
    expandedTimeline,
  }));
  el.scrollTop = keep;
  el.querySelectorAll('[data-copy]').forEach((b) => {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copiado'; } catch { b.textContent = 'No se pudo'; }
      setTimeout(() => { b.textContent = 'Copiar'; }, 1500);
    };
  });
  const openBtn = css('openEditorBtn');
  if (openBtn) openBtn.onclick = () => openEditor(openBtn.dataset.cwd);
  el.querySelectorAll('[data-open-file]').forEach((r) => {
    r.onclick = () => openEditor(r.dataset.cwd, r.dataset.openFile);
  });
  const tlBtn = css('toggleTl');
  if (tlBtn) tlBtn.onclick = () => { expandedTimeline = !expandedTimeline; renderDetail(); };
  el.querySelectorAll('[data-jump-id]').forEach((b) => {
    b.onclick = () => select(b.dataset.jumpId, { focus: true });
  });
  el.querySelectorAll('[data-hitl-id]').forEach((b) => {
    b.onclick = () => resolveHitl(b.dataset.hitlId, b.dataset.hitlDec, b);
  });
  wcUi.schedule();
}

function applyData(d) {
  // el parentesco se ve por la sangría: fuera el prefijo que traen algunos títulos
  const bare = (x) => ({ ...x, title: String(x.title || '').replace(/^\s*sub-?agente?s?\s*:\s*(?=\S)/i, '') });
  realSessions = (Array.isArray(d.sessions) ? d.sessions : []).map((s) => (s.collision?.peers
    ? { ...bare(s), collision: { ...s.collision, peers: s.collision.peers.map(bare) } }
    : bare(s)));
  const fakeList = [];
  for (const fc of fakeClusters.values()) fakeList.push(...fc.items);
  data = {
    ...d,
    harnesses: Array.isArray(d.harnesses) ? d.harnesses : [],
    git: d.git || {},
    hitl: Array.isArray(d.hitl) ? d.hitl : [],
    claims: Array.isArray(d.claims) ? d.claims : [],
    sessions: realSessions.concat(fakeList),
  };
  recount(); scene.setSessions(data.sessions);
  initOfficeMenu();
  updateTabBadge();
  renderOffice();
  applyPendingInlineFocus();
  renderDetail();
}
function syncFakeData() {
  applyData({ ...data, sessions: realSessions });
}
function connect() {
  const es = new EventSource('/events');
  es.onmessage = (m) => { try { applyData(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  es.onerror = () => { es.close(); setTimeout(connect, 1500); };
}
setInterval(() => {
  if (selectedId) {
    const c = detailCache.get(selectedId);
    if (!c || Date.now() - c.at > 8000) fetchSessionDetail(selectedId);
    renderDetail();
  }
}, 5000);

/* ───────── menú de debugging (tecla `) ───────── */
{
  const P = document.createElement('div'); P.id = 'dbg'; P.className = 'hidden';
  const CN = [['indigo', 'Celeste', 'trabaja'], ['bermellon', 'Bermellón', 'espera'], ['siena', 'Siena', 'error/bucle/colisión'], ['salvia', 'Salvia', 'terminó'], ['ocre', 'Ocre', 'publicó/build'], ['violeta', 'Azul', 'contexto'], ['garanza', 'Garanza', 'cuota'], ['plomo', 'Plomo', 'debug/seo']];
  const CH = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#86b27a', ocre: '#ffc800', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#f4f6fa' };
  P.innerHTML = `<div class="dh"><b>Taller</b><span id="fps">— fps</span><button id="dx" aria-label="Cerrar taller">×</button></div>
  <h5>Fase de todos los clusters</h5>
  <div class="btns" id="phb"><button data-p="auto" class="on">Auto</button><button data-p="0">Tinta</button><button data-p="1">Arrecife</button><button data-p="2">Jardín</button><button data-p="3">Sistema solar</button></div>
  <h5>Color del item seleccionado: <i id="dsel">ninguno</i></h5>
  <div class="btns sw" id="dcol">${CN.map(([k, n, h]) => `<button data-c="${k}" style="border-left:5px solid ${CH[k]}" title="${h}">${n}</button>`).join('')}<button data-c="auto">Real</button><button data-c="rand-all" title="Asigna un color aleatorio de la paleta a todos los ítems presentes">Todos random</button><button data-c="auto-all" title="Restaura el color real de todos los ítems">Todos real</button></div>
  <h5>Pulsos</h5>
  <div class="btns" id="dpul"><button data-a="rep">Repetir pulso</button><button data-a="all">Los 6 a la vez</button><button data-a="rapid">Ráfaga de colores</button></div>
  <h5>Clusters de prueba: <i id="dfinfo">ninguno</i></h5>
  <select id="dfsel" aria-label="Cluster de prueba activo"></select>
  <div class="btns" id="dfake"><button data-a="add">Nuevo cluster</button><button data-a="item+">+ ítem</button><button data-a="item-">- ítem</button><button data-a="clear">Limpiar</button></div>`;
  const dock = document.createElement('div'); dock.id = 'dock'; document.body.appendChild(dock); dock.appendChild(document.getElementById('detail')); dock.appendChild(P);
  wcUi.attachScroll(P);
  const $ = (id) => document.getElementById(id);
  let dbgRaf = 0, fr = 0, ft = performance.now();
  const selSess = () => data.sessions.find((s) => s.id === selectedId);
  function dbgLoop() {
    if (P.classList.contains('hidden')) { dbgRaf = 0; return; }
    fr++; const n = performance.now();
    if (n - ft > 1000) { $('fps').textContent = Math.round(fr * 1000 / (n - ft)) + ' fps'; fr = 0; ft = n; }
    const s = selSess(); $('dsel').textContent = s ? s.title.slice(0, 22) + ' · ' + (scene.colorOf(s.id) || '') : 'ninguno (haz clic en un item)';
    dbgRaf = requestAnimationFrame(dbgLoop);
  }
  const toggle = () => {
    const hidden = P.classList.toggle('hidden');
    syncDockState();
    if (!hidden && !dbgRaf) { fr = 0; ft = performance.now(); dbgRaf = requestAnimationFrame(dbgLoop); }
  };
  const dbtn = document.createElement('button'); dbtn.className = 'viewtoggle'; dbtn.textContent = '✦ Taller · `'; dbtn.title = 'Abrir taller de pruebas (`)'; dbtn.onclick = toggle; document.body.appendChild(dbtn);
  addEventListener('keydown', (e) => { if (e.key === '`' && !/input|textarea/i.test(e.target.tagName)) toggle(); });
  $('dx').onclick = toggle;
  $('phb').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; syncStyleUi(b.dataset.p === 'auto' ? null : +b.dataset.p); };
  const PULSES = ['bermellon', 'ocre', 'siena', 'violeta', 'garanza', 'plomo'];
  $('dcol').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const c = b.dataset.c;
    if (c === 'rand-all') {
      const keys = CN.map(([k]) => k);
      scene.setColors(data.sessions.map((s) => [s.id, keys[Math.floor(Math.random() * keys.length)]]));
      renderDetail();
      renderOffice();
      return;
    }
    if (c === 'auto-all') {
      scene.setColors(null);
      renderDetail();
      renderOffice();
      return;
    }
    if (!selectedId) return;
    scene.setColor(selectedId, c === 'auto' ? null : c);
    renderDetail();
    renderOffice();
  };
  $('dpul').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
    if (a === 'rep') scene.pulse(selectedId, scene.colorOf(selectedId) && PULSES.includes(scene.colorOf(selectedId)) ? scene.colorOf(selectedId) : 'bermellon');
    else if (a === 'all') scene.pulse(selectedId, PULSES);
    else if (selectedId) { let i = 0; const id = selectedId; const iv = setInterval(() => { scene.setColor(id, ['indigo', ...PULSES][i % 7]); if (++i > 13) { clearInterval(iv); scene.setColor(id, null); } }, 420); } };
  const makeFakeItem = (fc) => {
    const n = ++fakeItemSeq;
    const tools = ['claude', 'codex', 'antigravity'];
    const tool = tools[(n - 1) % tools.length];
    const working = n % 3 !== 0;
    const now = Date.now();
    return {
      id: `fake:${fc.seq}:${n}`,
      tool,
      kind: n === 1 || n % 4 === 0 ? 'agent' : 'thread',
      state: working ? 'working' : 'idle',
      status: working ? '' : 'done',
      title: `Ítem de prueba ${n}`,
      project: fc.name,
      cwd: fc.cwd,
      activity: working ? 'edit file' : 'idle',
      lastActive: now,
      steps: 10 + (n % 8) * 15,
      events: [{ t: now, kind: 'tool', text: working ? 'edit public/canvas.js' : 'read public/app.js' }],
      fake: true,
    };
  };
  updateFakeInfo = () => {
    const el = $('dfinfo');
    const fc = activeFakeKey ? fakeClusters.get(activeFakeKey) : null;
    if (el) el.textContent = fc ? `${fc.name} (${fc.items.length} ${fc.items.length === 1 ? 'ítem' : 'ítems'}) · ${fakeClusters.size} total` : `${fakeClusters.size} activos`;
    const sel = $('dfsel');
    if (!sel) return;
    const entries = [...fakeClusters.values()];
    if (!entries.length) {
      sel.innerHTML = '<option value="">Sin clusters de prueba</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    sel.innerHTML = entries.map((c) => `<option value="${esc(c.key)}">${esc(c.name)} (${c.items.length} ${c.items.length === 1 ? 'ítem' : 'ítems'})</option>`).join('');
    if (activeFakeKey && fakeClusters.has(activeFakeKey)) sel.value = activeFakeKey;
  };
  $('dfsel').onchange = (e) => {
    const k = e.target.value;
    if (!k || !fakeClusters.has(k)) return;
    activeFakeKey = k;
    updateFakeInfo();
    scene.focusCluster('dir:' + k);
  };
  $('dfake').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'add') {
      const seq = ++fakeClusterSeq, cwd = `__debug__/fake-${seq}`, name = `Prueba ${seq}`;
      const fc = { key: cwd, seq, cwd, name, items: [] };
      fc.items.push(makeFakeItem(fc));
      fakeClusters.set(cwd, fc);
      activeFakeKey = cwd;
    } else if (a === 'item+') {
      let fc = activeFakeKey ? fakeClusters.get(activeFakeKey) : null;
      if (!fc) {
        const seq = ++fakeClusterSeq, cwd = `__debug__/fake-${seq}`, name = `Prueba ${seq}`;
        fc = { key: cwd, seq, cwd, name, items: [] };
        fakeClusters.set(cwd, fc);
        activeFakeKey = cwd;
      }
      fc.items.push(makeFakeItem(fc));
    } else if (a === 'item-') {
      const fc = activeFakeKey ? fakeClusters.get(activeFakeKey) : null;
      if (!fc) return;
      fc.items.pop();
      if (!fc.items.length) {
        fakeClusters.delete(fc.key);
        const keys = [...fakeClusters.keys()];
        activeFakeKey = keys.length ? keys[keys.length - 1] : null;
      }
    } else if (a === 'clear') {
      fakeClusters.clear();
      activeFakeKey = null;
    }
    updateFakeInfo();
    syncFakeData();
  };
  updateFakeInfo();
}
initOfficeMenu();
wcUi.schedule();
loadCfg().then(() => { renderDetail(); wcUi.schedule(); });
connect();
window.__canvas = { scene, applyData, select, setOfficeOpen, wcUi, get data() { return data; } };
