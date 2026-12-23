// Interfaz y datos. El lienzo 2D vive en canvas.js.
import { createScene } from './canvas.js';
import { doneText, statusPhrase } from './status.js';
import { awayNews, watchReturn } from './away.js';
import { detailHTML, permitHTML, TOOL_ICON } from './panel.js';
import { createWatercolorUI, paintEntry } from './watercolor-ui.js';
import { COLORS, COLOR_PRIORITY, ALERT_COLORS, FULL_COLOR, PULSE, STYLES, TOOL_NAME, URGENT_COLORS } from './palette.js';
import { esc, fmtTok, fmtReset, agoText, lasting } from './format.js';
const wcUi = createWatercolorUI();

let data = { sessions: [], harnesses: [], hitl: [], claims: [], demo: false };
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
let showFull = false; // los que van muy cargados de contexto: en una sola línea o desplegados

let pendingInlineFocus = Boolean(window.__canvasInline || document.documentElement.classList.contains('inline'));
let focusTarget = window.__canvasFocus || null;
const normPath = (p) => String(p || '').replace(/[\\/]+$/, '').toLowerCase();
const normName = (s) => plainText(s).replace(/[^\p{L}\p{N}]/gu, '');

/** La mancha de esa carpeta o, si no está, la del proyecto que se llama así. */
function findClusterKey({ cwd, project }) {
  const all = scene.clusters(), dir = `dir:${normPath(cwd)}`, name = normName(project);
  return (all.find((c) => normPath(c.key) === dir) || (name && all.find((c) => normName(c.name) === name)))?.key;
}
function applyPendingInlineFocus() {
  if (!pendingInlineFocus) return;
  const key = focusTarget && findClusterKey(focusTarget);
  if (key) {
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

const css = (id) => document.getElementById(id);
let CFG = { contextWarnTokens: 125_000, opens: 'editor' };
const loadCfg = () => fetch('/api/config').then((r) => r.json()).then((c) => { CFG = c; }).catch(() => {});
const PHRASE_MAX = 32;
const phrase = (s) => statusPhrase(s, CFG, Date.now(), PHRASE_MAX);

/* ── quién te espera: en la pestaña (título e icono) y sobre el botón del menú ── */
const colorName = (s) => scene.colorOf(s.id) || 'salvia';
const sessColor = (s) => COLORS[colorName(s)];
const isUrgent = (s) => URGENT_COLORS.includes(colorName(s));
const isFull = (s) => colorName(s) === FULL_COLOR;
const countText = (n, full) => [n && `${n} te ${n === 1 ? 'espera' : 'esperan'}`, full && `${full} con mucho contexto`].filter(Boolean).join(', ');
const favicon = document.querySelector('link[rel="icon"]');
const FAVICON = favicon?.href || '';
const FAVICON_DOT = "%3Ccircle cx='25' cy='7' r='6.5' fill='%23e02a1c' stroke='%23e9e4d8' stroke-width='2'/%3E";
function updateBadge() {
  const n = data.sessions.filter(isUrgent).length, full = data.sessions.filter(isFull).length, title = n ? `(${n}) Agent Canvas` : 'Agent Canvas';
  if (document.title !== title) {
    document.title = title;
    if (favicon) favicon.href = n ? FAVICON.replace(/(?=%3C\/svg%3E$)/i, FAVICON_DOT) : FAVICON;
  }
  const b = css('officeBadge'), text = countText(n, full);
  if (b && b.textContent !== text) b.textContent = text;
  wcUi.setBadge(n, full);
}

/* ── etiquetas DOM proyectadas desde la escena (limpias: sin fase ni luz redundante) ── */
const labelLayer = document.createElement('div'); labelLayer.id = 'labels'; css('stage').after(labelLayer);
// Color de un proyecto: el más urgente de los que tengan sus agentes
const topColor = (list) => COLOR_PRIORITY.find((cn) => list.some((s) => colorName(s) === cn)) || 'salvia';
const isChild = (s) => Boolean(s.parentId || s.kind === 'thread');
// Texto de un agente: el mismo en su fila del menú y sobre el lienzo. `info` cuenta otra cosa en lugar de su estado
const entryText = (s, withProject = true, info = '') => `<b>${esc(s.title)}</b><small>${esc(info || [withProject && s.project, phrase(s).text].filter(Boolean).join(' · '))}</small>`;
const pool = new Map();
function onLabels(list, ctx) {
  const seen = new Set();
  let selPt = null;
  for (const it of list) {
    const { s } = it;
    const sel = it.id === ctx.selected, hov = it.id === ctx.hover;
    if (sel) selPt = { x: it.x, y: it.y, color: sessColor(s) };
    if (sel && !hov && ctx.hover) continue; // su ficha ya dice cuál es, y taparía el rótulo del que se está mirando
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
    // encima del agente; si no cabe, debajo, y sin salirse nunca por los lados
    const above = it.y - it.R * 0.9 - 8 - el._h, y = above < 10 ? it.y + it.R * 1.1 + 10 : above;
    const x = lit ? Math.max(10, Math.min(innerWidth - el._w - 10, it.x - el._w / 2)) : it.x - el._w / 2;
    el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    el.classList.toggle('off', !lit && ctx.notices.some((b) => x < b[2] && x + el._w > b[0] && y < b[3] && y + el._h > b[1])); // un aviso del borde pasa por delante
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

// Lo que hay fijo en la pantalla: los avisos del borde buscan sitio donde no lo pisen
const covers = () => [...document.querySelectorAll('.compass-dock,.cycle,.viewtoggle,.notice,.away')].map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => [r.left, r.top, r.right, r.bottom]);

let scene;
try {
  scene = createScene(css('stage'), { onLabels, onPick: onCanvasPick, onLook: (key) => lookAt(key), onNotice: (id) => select(id, { focus: true }), phraseOf: (s) => phrase(s).text, covers });
} catch (e) {
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">No se pudo inicializar el lienzo.<br><small>${esc(e.message).slice(0, 200)}</small></div>`);
  throw e;
}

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

/* ── mientras no estabas: al volver, lo que se ha parado o ha terminado ── */
const awayRows = () => (innerWidth <= 700 || (innerWidth > 920 && innerHeight > 700) ? 4 : 2);
let away = null; // { since, until, visited, all }: la ausencia que se está contando
const awayBox = document.createElement('aside'); awayBox.className = 'away'; awayBox.setAttribute('aria-label', 'Mientras no estabas'); document.body.appendChild(awayBox);
function renderAway() {
  const news = away && !data.demo ? awayNews(data.sessions, away.since, away.until, colorName) : [], rows = away?.all ? news : news.slice(0, awayRows()), more = news.length - rows.length;
  const row = (s) => `<button class="lab${away.visited.has(s.id) ? ' seen' : ''}" data-away="${esc(s.id)}" data-cn="${colorName(s)}"><canvas aria-hidden="true"></canvas><span class="oname">${entryText(s, true, isUrgent(s) ? '' : `${s.project} · ${doneText(s.lastActive)}`)}</span></button>`;
  const fresh = !awayBox.firstChild;
  if (!setHTML(awayBox, !news.length ? '' : `<div class="awayh">Mientras no estabas (${lasting(away.until - away.since)})<button data-away-close title="Cerrar (Esc)" aria-label="Cerrar">×</button></div>
    <div class="awayl">${rows.map(row).join('')}</div>${more ? `<button class="awaym" data-away-all>y ${more} más</button>` : ''}`)) return;
  awayBox.classList.toggle('fresh', fresh);
  awayBox.querySelectorAll('.lab').forEach((el) => paintEntry(el.firstElementChild, el, el.dataset.away));
}
function closeAway() { away = null; renderAway(); }
awayBox.addEventListener('click', (e) => {
  const id = e.target.closest('[data-away]')?.dataset.away;
  if (id) {
    away.visited.add(id);
    select(id, { focus: true });
    if ([...awayBox.querySelectorAll('[data-away]')].every((el) => away.visited.has(el.dataset.away)) && !awayBox.querySelector('.awaym')) away = null; // ya has pasado por todos
  } else if (e.target.closest('[data-away-all]')) away.all = true;
  else if (e.target.closest('[data-away-close]')) away = null;
  renderAway();
});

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
    closeAway();
    renderOffice();
    if (search) setTimeout(() => document.getElementById('officeSearch')?.focus({ preventScroll: true }), 40);
  } else if (officePanel?.contains(document.activeElement)) document.activeElement.blur();
  wcUi.setMenu(open);
  wcUi.schedule();
  scene.quiet(open);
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
  btn.innerHTML = '<b id="officeBadge" class="obadge"></b>';
  btn.onclick = () => setOfficeOpen(!document.body.classList.contains('office-open'));

  dockLeft.append(btn);
  document.body.appendChild(dockLeft);

  officePanel = document.createElement('aside');
  officePanel.id = 'office';
  officePanel.className = 'office';
  officePanel.innerHTML = `
    <div class="oh c-arc"><b>Agent Canvas</b><small id="officeSub"></small></div>
    <div class="osec osearch c-arc" data-wc-block="search">
      <input id="officeSearch" type="search" placeholder="⌕ Buscar proyecto, agente o actividad…" aria-label="Buscar proyecto, agente o actividad de las últimas 24 horas" autocomplete="off" />
      <div id="officeRel" class="orel" role="group" aria-label="Parentesco">
        <button data-rel="parents" title="Solo padres" aria-pressed="false">${REL_ICON}Padres</button>
        <button data-rel="children" title="Solo hijos" aria-pressed="false">${REL_ICON}Hijos</button>
      </div>
    </div>
    <div id="officeNeeds"></div>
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
    renderOffice();
  });
  document.getElementById('officeRel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rel]');
    if (!b) return;
    officeRel = officeRel === b.dataset.rel ? 'all' : b.dataset.rel;
    for (const x of e.currentTarget.children) x.setAttribute('aria-pressed', String(x.dataset.rel === officeRel));
    renderOffice();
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
      renderOffice();
      return;
    }
    if (e.target.closest('[data-full]')) {
      showFull = !showFull;
      renderOffice();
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
  const pct = Math.max(0, Math.min(100, Math.round(bucket.pct)));
  const cls = pct >= 90 ? 'hot' : pct >= 70 ? 'warn' : '';
  const rst = fmtReset(bucket.resetsAt);
  return `<div class="qrow">
    <div class="qlab"><span>${esc(label)}</span><b>${pct}%${rst ? `, se renueva en ${esc(rst)}` : ''}</b></div>
    <div class="qbar ${cls}"><i style="width:${pct}%"></i></div>
  </div>`;
}

// Filtros del menú: los harnesses encendidos y el parentesco
const passes = (s) => !mutedTools.has(s.tool) && (officeRel === 'all' || isChild(s) === (officeRel === 'children'));
const rowHTML = (s, { cls = 'c-arc', project = true, info = '' } = {}) => `<button class="orow ${cls}" data-item-id="${esc(s.id)}" data-cn="${colorName(s)}"><span class="oname">${entryText(s, project, info)}</span></button>`;

// Lo primero, quien está parado esperándote: los permisos, que se resuelven aquí mismo, y el resto de más a menos urgente.
// Los azules no te esperan: van juntos en una línea que se despliega. Al buscar, todo sale ya en los resultados
function renderNeeds() {
  const host = css('officeNeeds'), quiet = Boolean(officeQuery.trim()), at = (s) => URGENT_COLORS.indexOf(colorName(s));
  if (!host) return;
  const asks = quiet ? [] : data.hitl.map((h) => ({ h, s: data.sessions.find((s) => s.id === h.sessionId || s.hitlPending?.id === h.id) })).filter(({ s }) => !s || passes(s));
  const rest = quiet ? [] : data.sessions.filter((s) => passes(s) && !s.hitlPending && isUrgent(s)).sort((a, b) => at(a) - at(b) || b.lastActive - a.lastActive);
  const full = quiet ? [] : data.sessions.filter((s) => passes(s) && isFull(s)).sort((a, b) => b.lastActive - a.lastActive), n = asks.length + rest.length;
  const permits = asks.map(({ h, s }) => `<div class="hitlmini c-arc">${s ? rowHTML(s, { cls: '' }) : `<div class="hitlhead">${esc(h.toolName)}</div>`}${permitHTML(h)}</div>`);
  const line = `<button class="orow c-arc" data-full data-cn="${FULL_COLOR}" aria-expanded="${showFull}"><span class="oname"><b>${full.length} con mucho contexto</b><small>${showFull ? 'Ocultar la lista' : 'Ver cuáles: conviene compactar o empezar otra'}</small></span></button>`;
  const blue = full.length < 2 ? full.map((s) => rowHTML(s)) : [line, ...(showFull ? full.map((s) => rowHTML(s, { cls: 'c-arc kid' })) : [])];
  setHTML(host, !(n + full.length) ? '' : `<div class="ogrp" data-wc-block="needs"><div class="ost c-arc">${n ? `Te esperan (${n})` : 'Avisos'}</div>${[...permits, ...rest.map((s) => rowHTML(s)), ...blue].join('')}</div>`);
}

function renderOfficeClaims() {
  const host = document.getElementById('officeClaims');
  if (!host) return;
  const list = data.claims;
  setHTML(host, !list.length ? '' : `<div class="osec" data-wc-block="claims"><div class="ost c-arc">Reservas activas (${list.length})</div><div class="claimlist">${list.map((cl) => {
    const ck = findClusterKey({ cwd: cl.cwd, project: cl.project });
    const label = cl.scope === '*' ? cl.project : `${cl.project} · ${cl.scope}`;
    return `<div class="claimrow c-arc">
      <button class="claimmain" ${ck ? `data-cluster-key="${esc(ck)}"` : ''}>
        <b>${esc(cl.agent)}</b>
        <span>${esc(label)}${cl.note ? `: ${esc(cl.note)}` : ''}</span>
      </button>
      <em class="claimttl" title="Tiempo que le queda">${cl.expiresInMin ?? 0}m</em>
      <button class="claimx" data-release-claim="${esc(cl.id)}" title="Liberar reserva" aria-label="Liberar reserva">×</button>
    </div>`;
  }).join('')}</div></div>`);
}

// Repintar solo lo que cambia: los datos llegan cada 2 s y no deben tragarse un clic a medias ni el foco del teclado
let pressing = false;
addEventListener('pointerdown', (e) => { pressing = e.button === 0; }, true);
for (const ev of ['pointerup', 'pointercancel', 'contextmenu']) addEventListener(ev, () => { pressing = false; }, true); // al salir el menú contextual, el botón nunca se da por soltado
function setHTML(host, html) { // dice si ha cambiado algo
  if ((host._html || '') === html || (pressing && host._html)) return false;
  host._html = html;
  const f = host.contains(document.activeElement) ? document.activeElement : null;
  const key = f && Object.entries(f.dataset).filter(([k]) => k !== 'cn')
    .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('');
  host.innerHTML = html;
  if (key) host.querySelector(key)?.focus({ preventScroll: true });
  return true;
}

function renderOfficeHarnesses() {
  const host = document.getElementById('officeHarnesses');
  if (!host) return;
  const list = data.harnesses.filter((h) => h.active);
  if (!list.length) { setHTML(host, '<div class="oempty">Ningún editor activo</div>'); return; }
  setHTML(host, list.map((h) => {
    const metrics = [];
    if (h.tokens5h) metrics.push(`${fmtTok(h.tokens5h)} tokens en 5h`);
    if (h.tokens7d != null) metrics.push(`${fmtTok(h.tokens7d)}${h.tokens5h ? '' : ' tokens'} en 7 días`);
    if (h.cacheHitPct != null) metrics.push(`Caché ${h.cacheHitPct}%`);
    const mine = data.sessions.filter((s) => s.tool === h.id), urgent = mine.filter(isUrgent).length, full = mine.filter(isFull).length;
    const bars = `${quotaBarHTML('Límite de 5h', h.quota5h)}${quotaBarHTML('Límite semanal', h.quotaWeek)}`;
    return `<button class="hcard c-arc" data-tool="${esc(h.id)}" aria-pressed="${!mutedTools.has(h.id)}" title="${mutedTools.has(h.id) ? 'Mostrar' : 'Ocultar'} sus proyectos y agentes">
      <div class="hhead">
        <span class="hico">${TOOL_ICON[h.id] || TOOL_ICON.local}</span>
        <b>${esc(TOOL_NAME[h.id] || h.label)}</b>
        <span class="hcnt" title="${countText(urgent, full)}">${urgent ? `<em>${urgent}!</em>` : ''}${full ? `<i>${full}</i>` : ''}</span>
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
// con el menú abierto, lo que vayan haciendo los agentes entra solo en la búsqueda y los «hace 5m» avanzan
setInterval(() => { if (document.body.classList.contains('office-open') && !document.hidden) { searchActivity(0); renderOffice(); } }, 10_000);

function renderOfficeResults() {
  const host = document.getElementById('officeResults');
  if (!host) return;
  const q = plainText(officeQuery.trim());
  const cs = scene.clusters();

  if (officeProject && !cs.some((c) => c.key === officeProject)) officeProject = null;

  const keyOf = (s) => (s.cwd ? 'dir:' + s.cwd : 'solo:' + s.id);
  const hitOf = (s) => (q ? officeActivity.hits[s.id] : null), hitText = (h) => (h ? `${h.text}, ${agoText(h.t)}` : ''); // al buscar, la fila cuenta lo que coincide
  const matchSess = (s) => passes(s) && (!q || hitOf(s)
    || [s.title, s.project, s.branch].some((v) => plainText(v).includes(q)));

  // en una búsqueda o en un proyecto, primero las alertas, de la más a la menos urgente; si no, ya están arriba del todo.
  // Luego quien está trabajando y, dentro de cada grupo, lo más reciente
  const rank = (s) => { const k = q || officeProject ? ALERT_COLORS.indexOf(colorName(s)) : -1; return k >= 0 ? k : s.state === 'working' ? 8 : 9; };
  const sorted = data.sessions.filter((s) => matchSess(s) && (!officeProject || keyOf(s) === officeProject))
    .sort((a, b) => rank(a) - rank(b) || (b.lastActive || 0) - (a.lastActive || 0));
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
  for (const s of data.sessions) if (passes(s)) byProject.get(keyOf(s))?.push(s);
  // El proyecto elegido sigue en la lista aunque los filtros lo vacíen, para poder soltarlo
  const projects = cs.filter((c) => {
    if (c.key === officeProject) return true;
    const list = byProject.get(c.key);
    return list.length > 0 && (!q || plainText(c.name).includes(q) || list.some(matchSess));
  });
  const chosen = projects.find((c) => c.key === officeProject);

  const projHTML = projects.length
    ? `<div class="ogrp" data-wc-block="projects"${chosen ? ' data-chosen' : ''}><div class="ost c-arc">Proyectos</div>${projects.map((c) => {
        const projItems = byProject.get(c.key), g = projItems.find((s) => s.git)?.git;
        const gitTag = g?.branch ? `${g.branch}${g.dirty ? ` · ${g.dirty} ${g.dirty === 1 ? 'cambio' : 'cambios'}` : ''}` : '';
        const sel = c === chosen;
        return `<button class="orow c-arc${sel ? ' sel' : ''}" data-cluster-key="${esc(c.key)}" data-cn="${topColor(projItems)}" aria-pressed="${sel}">
          <span class="oname"><b>${esc(c.name)}</b>${gitTag ? `<small>⎇ ${esc(gitTag)}</small>` : ''}</span>
          <span class="ocnt">${projItems.length}</span>
        </button>`;
      }).join('')}</div>`
    : '';

  const shownItems = chosen || q ? items : items.slice(0, 40);
  const emptyText = !data.harnesses.some((h) => h.active && !mutedTools.has(h.id)) ? 'Ningún editor activo'
    : q && officeActivity.state === 'wait' ? 'Buscando…'
    : q && officeActivity.state === 'fail' ? 'No se pudo buscar en la actividad'
    : chosen ? `Nada en ${esc(chosen.name)} con estos filtros` : 'Sin resultados';
  const itemHTML = shownItems.length
    ? `<div class="ogrp" data-wc-block="items"><div class="ost c-arc">Agentes${chosen ? ` de ${esc(chosen.name)}` : ''}</div>${shownItems.map((s) =>
        rowHTML(s, { cls: `c-arc${isChild(s) ? ' kid' : ''}${kin.has(s.id) ? ' kin' : ''}${s.id === selectedId ? ' sel' : ''}`, project: !chosen, info: hitText(hitOf(s)) })).join('')}</div>`
    : `<div class="oempty c-arc">${emptyText}</div>`;

  setHTML(host, projHTML + itemHTML);
  wcUi.syncLayout();
  wcUi.schedule();
}

function renderOffice() {
  initOfficeMenu();
  updateAtlasMeta();
  if (!document.body.classList.contains('office-open')) return;
  renderNeeds();
  renderOfficeClaims();
  renderOfficeHarnesses();
  renderOfficeResults();
  wcUi.syncLayout();
  wcUi.schedule();
}

// Acción sobre el servidor. Devuelve lo que contesta; si falla, { error } con lo que ha pasado
async function post(url, body) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Agent-Canvas': '1' },
      body: JSON.stringify(body),
    });
    const out = await r.json().catch(() => ({}));
    return r.ok && out.ok !== false ? out : { error: out.error || 'No se pudo' };
  } catch {
    return { error: 'El servidor no responde' };
  }
}
// Mientras contesta, el botón no admite otro clic; si falla, lo dice y se puede reintentar
async function act(btn, url, body) {
  const label = btn.textContent;
  btn.disabled = true;
  const { error } = await post(url, body);
  if (!error) return;
  btn.textContent = 'Reintentar'; btn.title = error;
  setTimeout(() => { btn.textContent = label; btn.disabled = false; }, 1800);
}
const releaseOfficeClaim = (id, btn) => act(btn, '/api/claims/release', { id });
const resolveHitl = (id, decision, btn) => act(btn, '/api/hitl/resolve', { id, decision });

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
  const out = await post('/api/open-editor', { cwd, ...(file ? { file } : {}) });
  if (out.error) say(out.error, 4000);
  else say(`Abierto en ${out.editor}`, 2200);
}

// De lejos, los botones de estilo valen para todos; al acercarse a un proyecto, solo para ese, y su nombre lo dice
let syncStyleUi = () => {}, lookAt = () => {};
const lg = document.createElement('div'); lg.className = 'cycle';
lg.innerHTML = '<span class="who" aria-live="polite"></span>' + STYLES.map((name, i) => `<button data-phase="${i}">${name}</button>`).join('') + '<button class="auto on" title="Cada proyecto con su propio estilo">Auto</button>';
document.body.appendChild(lg);
{
  let pinned = null, looked = null;
  const follow = (end) => { wcUi.schedule(); if (performance.now() < end) requestAnimationFrame(() => follow(end)); }; // la tinta acompaña al texto mientras se desliza
  const mark = () => {
    const name = scene.clusters().find((c) => c.key === looked)?.name, on = name ? scene.styleOf(looked) : pinned;
    lg.classList.toggle('one', Boolean(name));
    lg.firstChild.textContent = name ? `${name}:` : '';
    lg.querySelectorAll('[data-phase]').forEach((el, i) => { el.classList.toggle('pin', on === i); el.title = `Ver ${name || 'todos los proyectos'} en ${STYLES[i]}`; });
    lg.querySelector('.auto').classList.toggle('on', pinned == null);
    const phb = document.getElementById('phb');
    if (phb) [...phb.children].forEach((b) => b.classList.toggle('on', (pinned == null && b.dataset.p === 'auto') || String(pinned) === b.dataset.p));
    wcUi.setStyle(on);
  };
  syncStyleUi = (val) => { pinned = val; scene.setStyle(pinned); mark(); };
  lookAt = (key) => { looked = key; mark(); follow(performance.now() + 340); };
  lg.querySelectorAll('[data-phase]').forEach((el, i) => el.addEventListener('click', () => {
    if (looked) { scene.setClusterStyle(looked, i); mark(); } else syncStyleUi(pinned === i ? null : i);
  }));
  lg.querySelector('.auto').addEventListener('click', () => syncStyleUi(null));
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
  if (e.metaKey || e.ctrlKey || e.altKey) return; // Cmd+F busca en la página: es del navegador
  const key = e.key.toLowerCase();
  // sin llevar el cursor al buscador: así la misma tecla lo cierra (con / se abre ya escribiendo)
  if (key === 'i' && !e.repeat) setOfficeOpen(!document.body.classList.contains('office-open'), { search: false });
  else if (key === 'f') scene.reset();
  else if (key === 'escape') {
    // de uno en uno: cierra el menú, luego la ficha, luego el resumen y, sin nada abierto, vuelve a la vista general
    if (document.body.classList.contains('office-open')) setOfficeOpen(false);
    else if (selectedId) select(null);
    else if (awayBox.firstChild) closeAway();
    else scene.reset();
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
  el.classList.remove('hidden'); wcUi.setPanel(true); syncDockState(); el.style.setProperty('--c1', sessColor(s));
  const keep = el.scrollTop;
  setHTML(el, detailHTML(s, {
    demo: Boolean(data.demo),
    openText: openNote?.id === s.id ? openNote.text : '',
    cfg: CFG,
    color: sessColor(s),
    detail: detailCache.get(s.id) || null,
    claims: data.claims.filter((cl) => (cl.cwd && s.cwd ? normPath(cl.cwd) === normPath(s.cwd) : normName(cl.project) === normName(s.project))),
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
  realSessions = d.sessions.map((s) => (s.collision?.peers
    ? { ...bare(s), collision: { ...s.collision, peers: s.collision.peers.map(bare) } }
    : bare(s)));
  const fakeList = [];
  for (const fc of fakeClusters.values()) fakeList.push(...fc.items);
  data = { ...d, sessions: realSessions.concat(fakeList) };
  scene.setSessions(data.sessions);
  updateBadge();
  renderAway();
  renderOffice();
  applyPendingInlineFocus();
  renderDetail();
}
function syncFakeData() {
  applyData({ ...data, sessions: realSessions });
}
// Aviso arriba a la izquierda: que los datos son de ejemplo, o que han dejado de llegar
const notice = document.createElement('div'); notice.className = 'notice'; notice.setAttribute('role', 'status'); document.body.appendChild(notice);
let lastData = 0, lostTimer = 0;
function setNotice(text, title = '') { if (notice.textContent !== text) notice.textContent = text; notice.title = title; }
const sayLost = () => setNotice(Date.now() - lastData < 60_000 ? 'Sin conexión' : lastData ? `Sin conexión, datos de ${agoText(lastData)}` : 'Sin conexión con Agent Canvas', 'Se reconecta solo en cuanto el programa vuelva a estar abierto');
function connect() {
  const es = new EventSource('/events');
  es.onmessage = (m) => {
    clearInterval(lostTimer); lostTimer = 0; lastData = Date.now();
    try { applyData(JSON.parse(m.data)); } catch (e) { console.error(e); }
    setNotice(data.demo ? 'Datos de ejemplo' : '', data.demo ? 'No hay sesiones de Claude Code, Codex ni Antigravity en este ordenador, o el programa se abrió con --demo' : '');
  };
  es.onerror = () => {
    es.close(); setTimeout(connect, 1500);
    lostTimer ||= setInterval(sayLost, 4000); // un corte de un momento, como al reiniciar, ni se menciona
  };
}
setInterval(() => {
  if (selectedId) {
    const c = detailCache.get(selectedId);
    if (!c || Date.now() - c.at > 8000) fetchSessionDetail(selectedId);
    renderDetail();
  }
}, 5000);

/* ───────── taller de pruebas (tecla T) ───────── */
{
  const P = document.createElement('div'); P.id = 'dbg'; P.className = 'hidden';
  const CN = [['bermellon', 'Rojo', 'Espera tu permiso o tu respuesta'], ['garanza', 'Rosa', 'Límite de uso alcanzado'], ['siena', 'Gris', 'Error, bucle o coincide con otro agente'], ['violeta', 'Azul', 'Contexto por encima del aviso'], ['plomo', 'Blanco', 'Tests, seguridad o SEO'], ['ocre', 'Amarillo', 'Compila, despliega o publica'], ['indigo', 'Celeste', 'Trabajando'], ['salvia', 'Verde', 'Terminó']];
  P.innerHTML = `<div class="dh"><b>Taller</b><span id="fps"></span><button id="dx" aria-label="Cerrar taller">×</button></div>
  <h5>Estilo de todos los proyectos</h5>
  <div class="btns" id="phb"><button data-p="auto" class="on">Auto</button>${STYLES.map((name, i) => `<button data-p="${i}">${name}</button>`).join('')}</div>
  <h5>Color del agente elegido: <i id="dsel">ninguno</i></h5>
  <div class="btns" id="dcol">${CN.map(([k, n, h]) => `<button data-c="${k}" style="border-left:5px solid ${COLORS[k]}" title="${h}">${n}</button>`).join('')}<button data-c="auto" title="Devolverle su color">El suyo</button><button data-c="rand-all" title="Un color cualquiera a cada agente">Todos al azar</button><button data-c="auto-all" title="Devolver a todos su color">Todos el suyo</button></div>
  <h5>Ondas de cambio de color</h5>
  <div class="btns" id="dpul"><button data-a="rep">Repetir la suya</button><button data-a="all">Las ${PULSE.size} a la vez</button><button data-a="rapid">Ráfaga de colores</button></div>
  <h5>Proyectos de prueba: <i id="dfinfo">ninguno</i></h5>
  <select id="dfsel" aria-label="Proyecto de prueba activo"></select>
  <div class="btns" id="dfake"><button data-a="add">Nuevo proyecto</button><button data-a="item+">+ agente</button><button data-a="item-">− agente</button><button data-a="clear">Quitar todos</button></div>`;
  const dock = document.createElement('div'); dock.id = 'dock'; document.body.appendChild(dock); dock.appendChild(document.getElementById('detail')); dock.appendChild(P);
  wcUi.attachScroll(P);
  const $ = (id) => document.getElementById(id);
  let timer = 0, painted = 0;
  function readout() { // fotogramas que pinta el lienzo, no el navegador: en reposo son 0
    const n = scene.frames(), s = data.sessions.find((x) => x.id === selectedId);
    $('fps').textContent = n - painted > 1 ? `${n - painted} fps` : 'en reposo'; painted = n;
    $('dsel').textContent = s ? `${s.title.slice(0, 24)}, ${CN.find(([k]) => k === scene.colorOf(s.id))?.[1].toLowerCase() || ''}` : 'ninguno, haz clic en uno';
  }
  const toggle = () => {
    const hidden = P.classList.toggle('hidden');
    syncDockState();
    clearInterval(timer);
    if (!hidden) { painted = scene.frames(); readout(); timer = setInterval(readout, 1000); }
  };
  const dbtn = document.createElement('button'); dbtn.className = 'viewtoggle'; dbtn.textContent = '✦ Taller'; dbtn.title = 'Probar estilos, colores y ondas (T)'; dbtn.onclick = toggle; document.body.appendChild(dbtn);
  addEventListener('keydown', (e) => { if (/^[t`]$/i.test(e.key) && !(e.metaKey || e.ctrlKey || e.altKey || e.repeat) && !/input|textarea|select/i.test(e.target.tagName)) toggle(); });
  $('dx').onclick = toggle;
  $('phb').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; syncStyleUi(b.dataset.p === 'auto' ? null : +b.dataset.p); };
  const PULSES = [...PULSE];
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
    scene.setColors([[selectedId, c === 'auto' ? null : c]]);
    renderDetail();
    renderOffice();
  };
  $('dpul').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
    if (a === 'rep') scene.pulse(selectedId, [PULSES.includes(scene.colorOf(selectedId)) ? scene.colorOf(selectedId) : 'bermellon']);
    else if (a === 'all') scene.pulse(selectedId, PULSES);
    else if (selectedId) { let i = 0; const id = selectedId; const iv = setInterval(() => { scene.setColors([[id, ['indigo', ...PULSES][i % 7]]]); if (++i > 13) { clearInterval(iv); scene.setColors([[id, null]]); } }, 420); } };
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
      title: `Agente de prueba ${n}`,
      project: fc.name,
      cwd: fc.cwd,
      lastActive: now,
      steps: 10 + (n % 8) * 15,
      events: [{ t: now, kind: 'tool', text: working ? 'edit public/canvas.js' : 'read public/app.js' }],
      fake: true,
    };
  };
  const countOf = ({ items: { length: n } }) => `${n} ${n === 1 ? 'agente' : 'agentes'}`;
  updateFakeInfo = () => {
    const el = $('dfinfo');
    const fc = activeFakeKey ? fakeClusters.get(activeFakeKey) : null;
    if (el) el.textContent = fc ? `${fc.name}, ${countOf(fc)}` : 'ninguno';
    const sel = $('dfsel');
    if (!sel) return;
    const entries = [...fakeClusters.values()];
    if (!entries.length) {
      sel.innerHTML = '<option value="">Sin proyectos de prueba</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    sel.innerHTML = entries.map((c) => `<option value="${esc(c.key)}">${esc(c.name)}, ${countOf(c)}</option>`).join('');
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
scene.ready.then(connect);
if (!pendingInlineFocus) watchReturn((since, until) => { away = { since: away?.since ?? since, until, visited: new Set(), all: false }; renderAway(); });
window.__canvas = { scene, applyData, select, setOfficeOpen, wcUi, get data() { return data; } };
