// Interfaz y datos. El lienzo 2D vive en canvas.js.
import { createScene } from './canvas.js';
import { doneText, statusPhrase } from '../../shared/status.js';
import { awayNews, watchReturn } from '../../shared/away.js';
import { activityRows, detailHTML, TOOL_ICON } from './panel.js';
import { createWatercolorUI, paintEntry } from './watercolor-ui.js';
import { createSheet } from './sheets.js';
import { ALERT_COLORS, COLOR_PRIORITY, TOOL_NAME } from '../../shared/palette.js';
import { esc, dots, fmtTok, fmtReset, agoText, lasting } from '../../shared/format.js';
const wcUi = createWatercolorUI();

let data = { sessions: [], harnesses: [], claims: [], demo: false };
let selectedId = null;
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

/* ── quién te espera: en el título de la pestaña y sobre el botón del menú ── */
const colorName = (s) => scene.colorOf(s.id) || 'salvia';
const sessColor = (s, cn = colorName(s)) => scene.paletteOf(s.id)[cn]; // el mismo tono con el que está pintado en el lienzo
const isUrgent = (s) => ALERT_COLORS.includes(colorName(s));
const countText = (n) => (n ? `${n} ${n === 1 ? 'aviso' : 'avisos'}` : '');
function updateBadge() {
  const n = data.sessions.filter(isUrgent).length, title = n ? `(${n}) Agent Canvas` : 'Agent Canvas';
  if (document.title !== title) document.title = title;
  const b = css('officeBadge'), text = countText(n);
  if (b && b.textContent !== text) b.textContent = text;
  wcUi.setBadge(n);
}

/* ── etiquetas DOM proyectadas desde la escena (limpias: sin fase ni luz redundante) ── */
const labelLayer = document.createElement('div'); labelLayer.id = 'labels'; css('stage').after(labelLayer);
// Color de un proyecto: el más urgente de los que tengan sus agentes
const topColor = (list) => COLOR_PRIORITY.find((cn) => list.some((s) => colorName(s) === cn)) || 'salvia';
const isChild = (s) => Boolean(s.parentId || s.kind === 'thread');
// Texto de un agente: el mismo en su fila del menú y sobre el lienzo. `info` cuenta otra cosa en lugar de su estado
const entryText = (s, withProject = true, info = '') => `<b>${esc(s.title)}</b><small>${dots(info || [withProject && s.project, phrase(s).text].filter(Boolean).join(' · '))}</small>`;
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
    const html = entryText(s, false); // el nombre del proyecto ya está encima de su mancha
    const color = sessColor(s);
    const lit = sel || hov;
    const k = `${html}|${color}|${lit}`;
    if (el._k !== k) {
      el._k = k;
      el.className = `lab${isChild(s) ? ' kid' : ''}${lit ? ' lit' : ''}`;
      el.dataset.c = color;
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

const menuOpen = () => document.body.classList.contains('office-open');
/** Cierra una sola cosa: la ficha y, sin ella, el menú. En pantallas estrechas el menú tapa la ficha, así que va antes. Dice si había algo. */
function closeOne() {
  const covered = menuOpen() && getComputedStyle(dock).display === 'none';
  if (selectedId && !covered) select(null);
  else if (menuOpen()) setOfficeOpen(false);
  else return false;
  return true;
}
// El menú sigue abierto mientras se eligen cosas en el lienzo, y las va marcando. Donde lo tapa, se cierra al elegir
function onCanvasPick(id, x, y, clusterKey) {
  if (sheet.open) { sheet.show(false); return; } // pulsar el lienzo que asoma por encima la baja
  const outside = !menuOpen() || !wcUi.insideMenu(x, y);
  if (!id && !clusterKey) { if (outside) closeOne(); return; }
  if (menuOpen() && outside && innerWidth <= 900) setOfficeOpen(false);
  if (clusterKey) { // nombre de un proyecto: se centra entero, sin panel que le quite sitio
    if (menuOpen()) officeProject = clusterKey;
    select(null);
    scene.focusCluster(clusterKey);
    if (menuOpen()) reveal('[data-wc-block="projects"] .sel');
    return;
  }
  select(id);
}

// Lo que hay fijo en la pantalla: los avisos del borde buscan sitio donde no lo pisen
const covers = () => [...document.querySelectorAll('.compass-dock,.notice,.away')].map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => [r.left, r.top, r.right, r.bottom]);

let scene;
try {
  scene = createScene(css('stage'), { onLabels, onPick: onCanvasPick, onNotice: (id) => select(id, { focus: true }), phraseOf: (s) => phrase(s).text, covers });
} catch (e) {
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">No se pudo inicializar el lienzo.<br><small>${esc(e.message).slice(0, 200)}</small></div>`);
  throw e;
}

// Con Caudal delante, el menú radial sube hasta la altura de la ficha de la derecha: los dos asoman por encima.
// Su pintura sigue al texto, así que mientras sube se repinta en cada cuadro
function liftMenu(up) {
  const lift = up && menuOpen() && innerWidth > 700 ? Math.max(0, officePanel.offsetTop - 48) : 0;
  document.body.style.setProperty('--lift', `${lift}px`);
  const until = performance.now() + 500;
  const frame = () => { wcUi.schedule(); if (performance.now() < until) requestAnimationFrame(frame); };
  frame();
}

// La lámina Caudal, encima del lienzo
const sheet = createSheet({
  scene,
  colorOf: (id) => sessColor(data.sessions.find((s) => s.id === id) || { id }),
  onPick: (id) => select(id, { focus: true }),
  onToggle: (open) => {
    scene.quiet(open || menuOpen()); // el menú sigue debajo tal como estaba
    liftMenu(open);
  },
});

function fetchSessionDetail(id) {
  if (!id) return;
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
  if (selectedId) {
    fetchSessionDetail(selectedId);
  }
  renderDetail();
  if (focus && selectedId) scene.focusItem(selectedId);
  else scene.select(selectedId);
  if (!menuOpen()) return;
  if (selectedId && officeProject) officeProject = scene.clusterOf(selectedId);
  renderNeeds();
  renderOfficeResults();
  if (selectedId) reveal('[data-item-id].sel');
}

/* ── mientras no estabas: al volver, lo que se ha parado o ha terminado ── */
const awayRows = () => (innerWidth <= 700 || (innerWidth > 920 && innerHeight > 700) ? 4 : 2);
let away = null; // { since, until, visited, all }: la ausencia que se está contando
const awayBox = document.createElement('aside'); awayBox.className = 'away'; awayBox.setAttribute('aria-label', 'Mientras no estabas'); document.body.appendChild(awayBox);
function renderAway() {
  const news = away && !data.demo ? awayNews(data.sessions, away.since, away.until, colorName) : [], rows = away?.all ? news : news.slice(0, awayRows()), more = news.length - rows.length;
  const row = (s) => `<button class="lab${away.visited.has(s.id) ? ' seen' : ''}" data-away="${esc(s.id)}" data-c="${sessColor(s, isUrgent(s) ? undefined : 'salvia')}"><canvas aria-hidden="true"></canvas><span class="oname">${entryText(s, true, isUrgent(s) ? '' : `${s.project} · ${doneText(s.lastActive).toLowerCase()}`)}</span></button>`;
  const fresh = !awayBox.firstChild;
  if (!setHTML(awayBox, !news.length ? '' : `<div class="awayh"><button data-away-close title="Cerrar (Esc)">Mientras no estabas (${lasting(away.until - away.since)})</button></div>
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
  if (sub) setHTML(sub, dots(`${n} ${n === 1 ? 'PROYECTO' : 'PROYECTOS'} · ${t} ${t === 1 ? 'AGENTE' : 'AGENTES'}`));
}

function setOfficeOpen(open, { search = false } = {}) {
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
  btn.title = 'Menú radial (M)';
  btn.setAttribute('aria-label', 'Menú radial');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<b id="officeBadge" class="obadge"></b>';
  btn.onclick = () => setOfficeOpen(!menuOpen());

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
    <div class="osheets"><button data-open-sheet title="Caudal (C)">Caudal</button></div>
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

  // Pulsar fuera cierra la ficha o el menú, salvo en la propia ficha. El lienzo lo resuelve onCanvasPick, para no cerrarlo al arrastrar.
  document.addEventListener('click', (e) => {
    if (!menuOpen()) return;
    const path = e.composedPath();
    if (path.includes(css('stage')) || path.includes(dockLeft) || path.includes(dock)) return;
    if (path.includes(officePanel)) {
      if (path.some((n) => n.matches?.('button,input,label')) || wcUi.insideMenu(e.clientX, e.clientY)) return;
    }
    closeOne();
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
    if (e.target.closest('[data-open-sheet]')) { sheet.show(true); return; }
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

const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
// Lleva el menú hasta la fila marcada, si no se ve ya; con dos iguales, a la que quede más cerca
function reveal(selector) {
  const box = officePanel.getBoundingClientRect(), mid = (box.top + box.bottom) / 2;
  const off = [...officePanel.querySelectorAll(selector)].map((el) => { const r = el.getBoundingClientRect(); return { by: (r.top + r.bottom) / 2 - mid, room: (box.height - r.height) / 2 - 30 }; }).sort((a, b) => Math.abs(a.by) - Math.abs(b.by))[0];
  if (off && Math.abs(off.by) > off.room) officePanel.scrollBy({ top: off.by, behavior: smooth() });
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
  if (by > 0) officePanel.scrollBy({ top: by, behavior: smooth() });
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
const rowHTML = (s, { cls = 'c-arc', project = true, info = '' } = {}) => `<button class="orow ${cls}${s.id === selectedId ? ' sel' : ''}" data-item-id="${esc(s.id)}" data-c="${sessColor(s)}"><span class="oname">${entryText(s, project, info)}</span></button>`;

// Lo primero, los avisos: quien está parado esperándote, de más a menos urgente. Al buscar, todo sale ya en los resultados
function renderNeeds() {
  const host = css('officeNeeds'), at = (s) => ALERT_COLORS.indexOf(colorName(s));
  if (!host) return;
  const list = officeQuery.trim() ? [] : data.sessions.filter((s) => passes(s) && isUrgent(s)).sort((a, b) => at(a) - at(b) || b.lastActive - a.lastActive);
  setHTML(host, !list.length ? '' : `<div class="ogrp" data-wc-block="needs"><div class="ost c-arc">Avisos (${list.length})</div>${list.map((s) => rowHTML(s)).join('')}</div>`);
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
        <span>${dots(label)}${cl.note ? `: ${esc(cl.note)}` : ''}</span>
      </button>
      <em class="claimttl" title="Tiempo que le queda">${cl.expiresInMin ?? 0}m</em>
      <button class="claimx" data-release-claim="${esc(cl.id)}" title="Liberar reserva">Liberar</button>
    </div>`;
  }).join('')}</div></div>`);
}

// Repintar solo lo que cambia: los datos llegan cada 2 s y no deben tragarse un clic a medias ni el foco del teclado
let pressing = false;
addEventListener('pointerdown', (e) => { pressing = e.button === 0; document.body.classList.remove('keys'); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Tab') document.body.classList.add('keys'); }, true); // con cualquier otra tecla, el navegador enmarcaría lo último que se pulsó
for (const ev of ['pointerup', 'pointercancel', 'contextmenu']) addEventListener(ev, () => { pressing = false; }, true); // al salir el menú contextual, el botón nunca se da por soltado
function setHTML(host, html) { // dice si ha cambiado algo
  if ((host._html || '') === html || (pressing && host._html)) return false;
  host._html = html;
  const f = host.contains(document.activeElement) ? document.activeElement : null;
  const key = f && Object.entries(f.dataset).filter(([k]) => k !== 'c')
    .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('');
  host.innerHTML = html;
  if (key) host.querySelector(key)?.focus({ preventScroll: true });
  return true;
}

// La actividad crece por arriba y puede tener más de mil filas: solo se tocan las nuevas
function setRows(host, rows) {
  const old = host._rows || [];
  if (pressing && old.length) return;
  let same = 0;
  while (same < old.length && same < rows.length && old.at(-1 - same) === rows.at(-1 - same)) same++;
  for (let n = old.length - same; n > 0; n--) host.firstChild.remove();
  host.insertAdjacentHTML('afterbegin', rows.slice(0, rows.length - same).join(''));
  host._rows = rows;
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
    const urgent = data.sessions.filter((s) => s.tool === h.id && isUrgent(s)).length;
    const bars = `${quotaBarHTML('Límite de 5h', h.quota5h)}${quotaBarHTML('Límite semanal', h.quotaWeek)}`;
    return `<button class="hcard c-arc" data-tool="${esc(h.id)}" aria-pressed="${!mutedTools.has(h.id)}" title="${mutedTools.has(h.id) ? 'Mostrar' : 'Ocultar'} sus proyectos y agentes">
      <div class="hhead">
        <span class="hico">${TOOL_ICON[h.id] || TOOL_ICON.local}</span>
        <b>${esc(TOOL_NAME[h.id] || h.label)}</b>
        <span class="hcnt" title="${countText(urgent)}">${urgent ? `${urgent}!` : ''}</span>
      </div>
      ${bars}
      ${metrics.length ? `<div class="hmeta">${dots(metrics.join(' · '))}</div>` : ''}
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
    if (menuOpen()) renderOfficeResults();
  }, delay);
}
// con el menú abierto, lo que vayan haciendo los agentes entra solo en la búsqueda y los «hace 5m» avanzan
setInterval(() => { if (menuOpen() && !document.hidden) { searchActivity(0); renderOffice(); } }, 10_000);

function renderOfficeResults() {
  const host = document.getElementById('officeResults');
  if (!host) return;
  const q = plainText(officeQuery.trim());
  const cs = scene.clusters();

  if (officeProject && !cs.some((c) => c.key === officeProject)) officeProject = cs.find((c) => c.was === officeProject)?.key || null; // si cambió de ruta, sigue elegido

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
        return `<button class="orow c-arc${sel ? ' sel' : ''}" data-cluster-key="${esc(c.key)}" data-c="${c.colors[topColor(projItems)]}" aria-pressed="${sel}">
          <span class="oname"><b>${esc(c.name)}</b>${gitTag ? `<small>⎇ ${dots(gitTag)}</small>` : ''}</span>
          <span class="ocnt">${projItems.length}</span>
        </button>`;
      }).join('')}</div>`
    : '';

  const shownItems = chosen || q ? items : items.slice(0, Math.max(40, items.findIndex((s) => s.id === selectedId) + 12)); // con otros detrás, el elegido puede quedar en el centro
  const emptyText = !data.harnesses.some((h) => h.active && !mutedTools.has(h.id)) ? 'Ningún editor activo'
    : q && officeActivity.state === 'wait' ? 'Buscando…'
    : q && officeActivity.state === 'fail' ? 'No se pudo buscar en la actividad'
    : chosen ? `Nada en ${esc(chosen.name)} con estos filtros` : 'Sin resultados';
  const itemHTML = shownItems.length
    ? `<div class="ogrp" data-wc-block="items"><div class="ost c-arc">Agentes${chosen ? ` de ${esc(chosen.name)}` : ''}</div>${shownItems.map((s) =>
        rowHTML(s, { cls: `c-arc${isChild(s) ? ' kid' : ''}${kin.has(s.id) ? ' kin' : ''}`, project: !chosen, info: hitText(hitOf(s)) })).join('')}</div>`
    : `<div class="oempty c-arc">${emptyText}</div>`;

  setHTML(host, projHTML + itemHTML);
  wcUi.syncLayout();
  wcUi.schedule();
}

function renderOffice() {
  initOfficeMenu();
  updateAtlasMeta();
  if (!menuOpen()) return;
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
  else say('Abierto', 2200);
}

// Con el menú abierto, escribir ya es buscar. C y M quedan para los menús mientras no se esté escribiendo.
// En captura, para que la letra no mueva además la cámara
addEventListener('keydown', (e) => {
  // con la lámina delante el teclado es suyo: nada llega al menú ni al mapa que hay debajo
  if (sheet.open) {
    const k = e.key.toLowerCase(), plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat;
    if (plain && k === 'escape') sheet.show(false);
    else if (plain && k === 'm') { sheet.show(false); setOfficeOpen(true); }
    else if (plain && k === 'c') sheet.toggle();
    e.stopImmediatePropagation();
    return;
  }
  if (!menuOpen() || e.metaKey || e.ctrlKey || e.key.length !== 1 || ' /'.includes(e.key) || 'cm'.includes(e.key.toLowerCase())) return;
  if (/input|textarea|select/i.test(e.target.tagName)) return;
  document.getElementById('officeSearch')?.focus({ preventScroll: true }); // la letra cae ya en el buscador
  e.stopImmediatePropagation();
}, true);

addEventListener('keydown', (e) => {
  let typing = /input|textarea|select/i.test(e.target.tagName);
  // C y M nunca son la primera letra de una búsqueda: con la barra vacía (o todo marcado) siguen mandando
  const box = e.target;
  if (box.id === 'officeSearch' && 'cm'.includes(e.key.toLowerCase()) && !e.metaKey && !e.ctrlKey && !e.altKey
    && box.selectionEnd - box.selectionStart === box.value.length) {
    e.preventDefault();
    box.blur();
    typing = false;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    setOfficeOpen(!menuOpen(), { search: true });
    return;
  }
  if (!typing && e.key === '/') {
    e.preventDefault();
    setOfficeOpen(true, { search: true });
    return;
  }
  if (typing) {
    if (e.key !== 'Escape') return;
    e.preventDefault(); // en un buscador, el navegador lo vaciaría sin avisar y la lista seguiría filtrada
    if (e.repeat) return;
    if (e.target.id === 'officeSearch' && e.target.value) { e.target.value = ''; e.target.dispatchEvent(new Event('input')); }
    else closeOne();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return; // Cmd+F busca en la página: es del navegador
  const key = e.key.toLowerCase();
  // sin llevar el cursor al buscador: así la misma tecla lo cierra (con / se abre ya escribiendo)
  if ((key === 'm' || key === 'i') && !e.repeat) setOfficeOpen(!menuOpen());
  else if (key === 'f') scene.reset();
  else if (key === 'c' && !e.repeat) sheet.show(true);
  else if (key === 'escape' && !e.repeat) {
    // una cosa por pulsación, aunque se mantenga la tecla: cierra la ficha, luego el menú, luego el resumen y, sin nada abierto, vuelve a la vista general
    if (closeOne()) return;
    if (awayBox.firstChild) closeAway();
    else scene.reset();
  }
});

/* ──────────────────────────────── interfaz DOM ──────────────────────────── */

const dock = document.createElement('div'); dock.id = 'dock'; document.body.appendChild(dock); dock.appendChild(css('detail'));
function syncDockState() {
  document.body.classList.toggle('dock-open', Boolean(dock.querySelector(':scope > :not(.hidden):not(.leaving)')));
  wcUi.schedule();
}
function renderDetail() {
  const el = css('detail'), s = data.sessions.find((x) => x.id === selectedId);
  wcUi.attachScroll(el);
  if (!s) { wcUi.setPanel(false); syncDockState(); return; }
  el.classList.remove('hidden'); wcUi.setPanel(true); syncDockState(); el.style.setProperty('--c1', sessColor(s));
  const keep = el._id === s.id ? el.scrollTop : 0; // otro agente se empieza a leer por arriba
  el._id = s.id;
  if (!el.firstChild) {
    el.innerHTML = '<div class="dtop"></div><div class="dlog"></div><div class="dup"><button type="button" title="Volver arriba" aria-label="Volver arriba">↑</button></div>';
    el.lastChild.firstChild.onclick = () => el.scrollTo({ top: 0, behavior: smooth() });
    el.addEventListener('scroll', () => el.classList.toggle('far', el.scrollTop > 180), { passive: true });
  }
  const [top, log] = el.children, demo = Boolean(data.demo);
  setHTML(top, detailHTML(s, {
    demo,
    openText: openNote?.id === s.id ? openNote.text : '',
    cfg: CFG,
    color: sessColor(s),
    claims: data.claims.filter((cl) => (cl.cwd && s.cwd ? normPath(cl.cwd) === normPath(s.cwd) : normName(cl.project) === normName(s.project))),
  }));
  wcUi.dressPhrase(el);
  setRows(log, activityRows(s, { demo, cfg: CFG, detail: detailCache.get(s.id) || null }));
  if (el.scrollTop !== keep) el.scrollTop = keep; // ponerlo sin necesidad cortaría una subida en marcha
  el.querySelectorAll('[data-copy]').forEach((b) => {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copiado'; } catch { b.textContent = 'No se pudo'; }
      setTimeout(() => { b.textContent = 'Copiar'; }, 1500);
    };
  });
  const openBtn = css('openEditorBtn');
  if (openBtn) openBtn.onclick = () => openEditor(openBtn.dataset.cwd);
  log.onclick = (e) => { const r = e.target.closest('[data-open-file]'); if (r) openEditor(r.dataset.cwd, r.dataset.openFile); };
  el.querySelectorAll('[data-jump-id]').forEach((b) => {
    b.onclick = () => select(b.dataset.jumpId, { focus: true });
  });
  wcUi.schedule();
}

function applyData(d) {
  // el parentesco se ve por la sangría: fuera el prefijo que traen algunos títulos
  const bare = (x) => ({ ...x, title: String(x.title || '').replace(/^\s*sub-?agente?s?\s*:\s*(?=\S)/i, '') });
  data = { ...d, sessions: d.sessions.map((s) => (s.collision?.peers
    ? { ...bare(s), collision: { ...s.collision, peers: s.collision.peers.map(bare) } }
    : bare(s))) };
  scene.setSessions(data.sessions);
  updateBadge();
  renderAway();
  renderOffice();
  applyPendingInlineFocus();
  renderDetail();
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

initOfficeMenu();
wcUi.schedule();
loadCfg().then(() => { renderDetail(); wcUi.schedule(); });
scene.ready.then(connect);
if (!pendingInlineFocus) watchReturn((since, until) => { away = { since: away?.since ?? since, until, visited: new Set(), all: false }; renderAway(); });
window.__canvas = { scene, applyData, select, setOfficeOpen, wcUi, get data() { return data; } };
