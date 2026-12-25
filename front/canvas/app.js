import { createScene } from './canvas.js';
import { statusPhrase } from '../../shared/status.js';
import { activityRows, detailHTML, TOOL_ICON } from './panel.js';
import { createWatercolorUI, paintEntry } from './watercolor-ui.js';
import { createSheet } from './sheets.js';
import { ALERT_COLORS, COLOR_PRIORITY, TOOL_NAME } from '../../shared/palette.js';
import { esc, dots, fmtTok, fmtReset, agoText } from '../../shared/format.js';
const wcUi = createWatercolorUI();

let data = { sessions: [], harnesses: [], claims: [], demo: false };
let selectedId = null;
const detailCache = new Map();
let officeQuery = '';
const mutedTools = new Set();
const NO_HITS = { q: '', hits: {}, state: 'ok' };
let officeActivity = NO_HITS;
const plainText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const REL_ICON = '<svg viewBox="0 0 16 14.6" aria-hidden="true"><path d="M6.29 6.48 4.3 9.81M9.71 6.48l1.99 3.33"/><circle class="pa" cx="8" cy="3.6" r="2.8"/><circle class="hi" cx="3" cy="12" r="2"/><circle class="hi" cx="13" cy="12" r="2"/></svg>';
let officeRel = 'all';
let officeProject = null;

let pendingInlineFocus = Boolean(window.__canvasInline || document.documentElement.classList.contains('inline'));
let focusTarget = window.__canvasFocus || null;
const normPath = (p) => String(p || '').replace(/[\\/]+$/, '').toLowerCase();
const normName = (s) => plainText(s).replace(/[^\p{L}\p{N}]/gu, '');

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

const colorName = (s) => scene.colorOf(s.id) || 'sage';
const sessColor = (s, cn = colorName(s)) => scene.paletteOf(s.id)[cn];
const isUrgent = (s) => ALERT_COLORS.includes(colorName(s));
const countText = (n) => (n ? `${n} ${n === 1 ? 'alert' : 'alerts'}` : '');
function updateBadge() {
  const n = data.sessions.filter(isUrgent).length, title = n ? `(${n}) Agent Canvas` : 'Agent Canvas';
  if (document.title !== title) document.title = title;
  const b = css('officeBadge'), text = countText(n);
  if (b && b.textContent !== text) b.textContent = text;
  wcUi.setBadge(n);
}

const labelLayer = document.createElement('div'); labelLayer.id = 'labels'; css('stage').after(labelLayer);
const topColor = (list) => COLOR_PRIORITY.find((cn) => list.some((s) => colorName(s) === cn)) || 'sage';
const isChild = (s) => Boolean(s.parentId || s.kind === 'thread');
const entryText = (s, withProject = true, info = '') => `<b>${esc(s.title)}</b><small>${dots(info || [withProject && s.project, phrase(s).text].filter(Boolean).join(' · '))}</small>`;
const pool = new Map();
function onLabels(list, ctx) {
  const seen = new Set();
  let selPt = null;
  for (const it of list) {
    const { s } = it;
    const sel = it.id === ctx.selected, hov = it.id === ctx.hover;
    if (sel) selPt = { x: it.x, y: it.y, color: sessColor(s) };
    if (sel && !hov && ctx.hover) continue;
    const key = it.id;
    seen.add(key);
    let el = pool.get(key);
    if (!el) {
      el = document.createElement('div');
      el.innerHTML = '<canvas aria-hidden="true"></canvas><span class="oname"></span>';
      labelLayer.appendChild(el);
      pool.set(key, el);
    }
    const html = entryText(s, false);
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
    const above = it.y - it.R * 0.9 - 8 - el._h, y = above < 10 ? it.y + it.R * 1.1 + 10 : above;
    const x = lit ? Math.max(10, Math.min(innerWidth - el._w - 10, it.x - el._w / 2)) : it.x - el._w / 2;
    el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    el.classList.toggle('off', !lit && ctx.notices.some((b) => x < b[2] && x + el._w > b[0] && y < b[3] && y + el._h > b[1]));
  }
  for (const [k, el] of pool) if (!seen.has(k)) { el.remove(); pool.delete(k); }
  wcUi.setSelectedPoint(selPt);
}

const menuOpen = () => document.body.classList.contains('office-open');
function closeOne() {
  const covered = menuOpen() && getComputedStyle(dock).display === 'none';
  if (selectedId && !covered) select(null);
  else if (menuOpen()) setOfficeOpen(false);
  else return false;
  return true;
}
function onCanvasPick(id, x, y, clusterKey) {
  if (sheet.open) { sheet.show(false); return; }
  const outside = !menuOpen() || !wcUi.insideMenu(x, y);
  if (!id && !clusterKey) { if (outside) closeOne(); return; }
  if (menuOpen() && outside && innerWidth <= 900) setOfficeOpen(false);
  if (clusterKey) {
    if (menuOpen()) officeProject = clusterKey;
    scene.focusCluster(clusterKey);
    if (menuOpen()) reveal('[data-wc-block="projects"] .sel');
    return;
  }
  select(id);
}

const covers = () => [...document.querySelectorAll('.compass-dock,.notice')].map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => [r.left, r.top, r.right, r.bottom]);

let scene;
try {
  scene = createScene(css('stage'), { onLabels, onPick: onCanvasPick, onNotice: (id) => select(id, { focus: true }), phraseOf: (s) => phrase(s).text, covers });
} catch (e) {
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">The canvas could not start.<br><small>${esc(e.message).slice(0, 200)}</small></div>`);
  throw e;
}

const sheet = createSheet({
  scene,
  colorOf: (id) => sessColor(data.sessions.find((s) => s.id === id) || { id }),
  onPick: (id) => select(id, { focus: true }),
  onToggle: (open) => scene.quiet(open || menuOpen()),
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
  scene.select(selectedId);
  if (!menuOpen()) return;
  if (selectedId && officeProject) officeProject = scene.clusterOf(selectedId);
  renderNeeds();
  renderOfficeResults();
  if (selectedId) reveal('[data-item-id].sel');
}

let officePanel = null;

function updateAtlasMeta() {
  const n = scene.clusters().length;
  const t = data.sessions.length;
  const sub = document.getElementById('officeSub');
  if (sub) setHTML(sub, dots(`${n} ${n === 1 ? 'PROJECT' : 'PROJECTS'} · ${t} ${t === 1 ? 'AGENT' : 'AGENTS'}`));
}

function setOfficeOpen(open, { search = false } = {}) {
  document.body.classList.toggle('office-open', open);
  const btn = document.getElementById('officeBtn');
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    if (selectedId) officeProject = scene.clusterOf(selectedId);
    renderOffice();
    if (selectedId) showRow(selectedId);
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
  btn.title = 'Radial menu (M)';
  btn.setAttribute('aria-label', 'Radial menu');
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
      <input id="officeSearch" type="search" placeholder="⌕ Search project, agent or activity…" aria-label="Search projects, agents or activity of the last 24 hours" autocomplete="off" />
      <div id="officeRel" class="orel" role="group" aria-label="Hierarchy">
        <button data-rel="parents" title="Parents only" aria-pressed="false">${REL_ICON}Parents</button>
        <button data-rel="children" title="Children only" aria-pressed="false">${REL_ICON}Children</button>
      </div>
    </div>
    <div class="osheets"><button data-open-sheet title="Flow (C)">Flow</button></div>
    <div id="officeNeeds"></div>
    <div id="officeClaims"></div>
    <div class="osec" data-wc-block="harnesses">
      <div class="ost c-arc">Harnesses</div>
      <div id="officeHarnesses" class="hlist"></div>
    </div>
    <div id="officeResults" class="ores"></div>`;
  document.body.appendChild(officePanel);
  wcUi.attachScroll(officePanel);
  for (const ev of ['pointerover', 'pointerout', 'focusin', 'focusout']) officePanel.addEventListener(ev, wcUi.schedule);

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
function reveal(selector) {
  const box = officePanel.getBoundingClientRect(), mid = (box.top + box.bottom) / 2;
  const off = [...officePanel.querySelectorAll(selector)].map((el) => { const r = el.getBoundingClientRect(); return { by: (r.top + r.bottom) / 2 - mid, room: (box.height - r.height) / 2 - 30 }; }).sort((a, b) => Math.abs(a.by) - Math.abs(b.by))[0];
  if (off && Math.abs(off.by) > off.room) officePanel.scrollBy({ top: off.by, behavior: smooth() });
}

function showRow(id) {
  const rows = [...officePanel.querySelectorAll('[data-item-id]')].filter((el) => el.dataset.itemId === id);
  const row = rows.find((el) => el.closest('[data-wc-block="items"]')) || rows[0];
  if (!row) return;
  const box = officePanel.getBoundingClientRect(), r = row.getBoundingClientRect();
  officePanel.scrollTop += (r.top + r.bottom - box.top - box.bottom) / 2;
  wcUi.syncLayout();
}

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
    <div class="qlab"><span>${esc(label)}</span><b>${pct}%${rst ? `, resets in ${esc(rst)}` : ''}</b></div>
    <div class="qbar ${cls}"><i style="width:${pct}%"></i></div>
  </div>`;
}

const passes = (s) => !mutedTools.has(s.tool) && (officeRel === 'all' || isChild(s) === (officeRel === 'children'));
const rowHTML = (s, { cls = 'c-arc', project = true, info = '' } = {}) => `<button class="orow ${cls}${s.id === selectedId ? ' sel' : ''}" data-item-id="${esc(s.id)}" data-c="${sessColor(s)}"><span class="oname">${entryText(s, project, info)}</span></button>`;

function renderNeeds() {
  const host = css('officeNeeds'), at = (s) => ALERT_COLORS.indexOf(colorName(s));
  if (!host) return;
  const list = officeQuery.trim() ? [] : data.sessions.filter((s) => passes(s) && isUrgent(s)).sort((a, b) => at(a) - at(b) || b.lastActive - a.lastActive);
  setHTML(host, !list.length ? '' : `<div class="ogrp" data-wc-block="needs"><div class="ost c-arc">Alerts (${list.length})</div>${list.map((s) => rowHTML(s)).join('')}</div>`);
}

function renderOfficeClaims() {
  const host = document.getElementById('officeClaims');
  if (!host) return;
  const list = data.claims;
  setHTML(host, !list.length ? '' : `<div class="osec" data-wc-block="claims"><div class="ost c-arc">Active claims (${list.length})</div><div class="claimlist">${list.map((cl) => {
    const ck = findClusterKey({ cwd: cl.cwd, project: cl.project });
    const label = cl.scope === '*' ? cl.project : `${cl.project} · ${cl.scope}`;
    return `<div class="claimrow c-arc">
      <button class="claimmain" ${ck ? `data-cluster-key="${esc(ck)}"` : ''}>
        <b>${esc(cl.agent)}</b>
        <span>${dots(label)}${cl.note ? `: ${esc(cl.note)}` : ''}</span>
      </button>
      <em class="claimttl" title="Time left">${cl.expiresInMin ?? 0}m</em>
      <button class="claimx" data-release-claim="${esc(cl.id)}" title="Release claim">Release</button>
    </div>`;
  }).join('')}</div></div>`);
}

let pressing = false;
addEventListener('pointerdown', (e) => { pressing = e.button === 0; document.body.classList.remove('keys'); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Tab') document.body.classList.add('keys'); }, true);
for (const ev of ['pointerup', 'pointercancel', 'contextmenu']) addEventListener(ev, () => { pressing = false; }, true);
function setHTML(host, html) {
  if ((host._html || '') === html || (pressing && host._html)) return false;
  host._html = html;
  const f = host.contains(document.activeElement) ? document.activeElement : null;
  const key = f && Object.entries(f.dataset).filter(([k]) => k !== 'c')
    .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('');
  host.innerHTML = html;
  if (key) host.querySelector(key)?.focus({ preventScroll: true });
  return true;
}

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
  if (!list.length) { setHTML(host, '<div class="oempty">No active harness</div>'); return; }
  setHTML(host, list.map((h) => {
    const metrics = [];
    if (h.tokens5h) metrics.push(`${fmtTok(h.tokens5h)} tokens in 5h`);
    if (h.tokens7d != null) metrics.push(`${fmtTok(h.tokens7d)}${h.tokens5h ? '' : ' tokens'} in 7 days`);
    if (h.cacheHitPct != null) metrics.push(`Cache ${h.cacheHitPct}%`);
    const urgent = data.sessions.filter((s) => s.tool === h.id && isUrgent(s)).length;
    const bars = `${quotaBarHTML('5h limit', h.quota5h)}${quotaBarHTML('Weekly limit', h.quotaWeek)}`;
    return `<button class="hcard c-arc" data-tool="${esc(h.id)}" aria-pressed="${!mutedTools.has(h.id)}" title="${mutedTools.has(h.id) ? 'Show' : 'Hide'} its projects and agents">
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

let activityTimer = 0;
function searchActivity(delay = 180) {
  clearTimeout(activityTimer);
  const q = officeQuery.trim();
  if (q.length < 2) { officeActivity = NO_HITS; return; }
  if (q !== officeActivity.q) officeActivity = { q, hits: officeActivity.q && q.startsWith(officeActivity.q) ? officeActivity.hits : {}, state: 'wait' };
  activityTimer = setTimeout(async () => {
    let next = { q, hits: {}, state: 'fail' };
    try {
      const r = await fetch(`/api/activity?q=${encodeURIComponent(q)}`);
      if (r.ok) next = { q, hits: (await r.json()).hits || {}, state: 'ok' };
    } catch { }
    if (q !== officeQuery.trim()) return;
    officeActivity = next;
    if (menuOpen()) renderOfficeResults();
  }, delay);
}
setInterval(() => { if (menuOpen() && !document.hidden) { searchActivity(0); renderOffice(); } }, 10_000);

function renderOfficeResults() {
  const host = document.getElementById('officeResults');
  if (!host) return;
  const q = plainText(officeQuery.trim());
  const cs = scene.clusters();

  if (officeProject && !cs.some((c) => c.key === officeProject)) officeProject = cs.find((c) => c.was === officeProject)?.key || null;

  const keyOf = (s) => (s.cwd ? 'dir:' + s.cwd : 'solo:' + s.id);
  const hitOf = (s) => (q ? officeActivity.hits[s.id] : null), hitText = (h) => (h ? `${h.text}, ${agoText(h.t)}` : '');
  const matchSess = (s) => passes(s) && (!q || hitOf(s)
    || [s.title, s.project, s.branch].some((v) => plainText(v).includes(q)));

  const rank = (s) => { const k = q || officeProject ? ALERT_COLORS.indexOf(colorName(s)) : -1; return k >= 0 ? k : s.state === 'working' ? 8 : 9; };
  const sorted = data.sessions.filter((s) => matchSess(s) && (!officeProject || keyOf(s) === officeProject))
    .sort((a, b) => rank(a) - rank(b) || (b.lastActive || 0) - (a.lastActive || 0));
  const byId = new Map(sorted.map((s) => [s.id, s]));
  const rootOf = (s) => {
    let cur = s;
    for (let n = 0; n < 8 && byId.has(cur.parentId); n++) cur = byId.get(cur.parentId);
    return cur;
  };
  const families = new Map(sorted.map((s) => [rootOf(s).id, [rootOf(s)]]));
  for (const s of sorted) if (rootOf(s) !== s) families.get(rootOf(s).id).push(s);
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
  const projects = cs.filter((c) => {
    if (c.key === officeProject) return true;
    const list = byProject.get(c.key);
    return list.length > 0 && (!q || plainText(c.name).includes(q) || list.some(matchSess));
  });
  const chosen = projects.find((c) => c.key === officeProject);

  const projHTML = projects.length
    ? `<div class="ogrp" data-wc-block="projects"${chosen ? ' data-chosen' : ''}><div class="ost c-arc">Projects</div>${projects.map((c) => {
        const projItems = byProject.get(c.key), g = projItems.find((s) => s.git)?.git;
        const gitTag = g?.branch ? `${g.branch}${g.dirty ? ` · ${g.dirty} ${g.dirty === 1 ? 'change' : 'changes'}` : ''}` : '';
        const sel = c === chosen;
        return `<button class="orow c-arc${sel ? ' sel' : ''}" data-cluster-key="${esc(c.key)}" data-c="${c.colors[topColor(projItems)]}" aria-pressed="${sel}">
          <span class="oname"><b>${esc(c.name)}</b>${gitTag ? `<small>⎇ ${dots(gitTag)}</small>` : ''}</span>
          <span class="ocnt">${projItems.length}</span>
        </button>`;
      }).join('')}</div>`
    : '';

  const shownItems = chosen || q ? items : items.slice(0, Math.max(40, items.findIndex((s) => s.id === selectedId) + 12));
  const emptyText = !data.harnesses.some((h) => h.active && !mutedTools.has(h.id)) ? 'No active harness'
    : q && officeActivity.state === 'wait' ? 'Searching…'
    : q && officeActivity.state === 'fail' ? 'Could not search the activity'
    : chosen ? `Nothing in ${esc(chosen.name)} with these filters` : 'No results';
  const itemHTML = shownItems.length
    ? `<div class="ogrp" data-wc-block="items"><div class="ost c-arc">Agents${chosen ? ` of ${esc(chosen.name)}` : ''}</div>${shownItems.map((s) =>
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

async function post(url, body) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Agent-Canvas': '1' },
      body: JSON.stringify(body),
    });
    const out = await r.json().catch(() => ({}));
    return r.ok && out.ok !== false ? out : { error: out.error || 'Failed' };
  } catch {
    return { error: 'The server is not responding' };
  }
}
async function act(btn, url, body) {
  const label = btn.textContent;
  btn.disabled = true;
  const { error } = await post(url, body);
  if (!error) return;
  btn.textContent = 'Retry'; btn.title = error;
  setTimeout(() => { btn.textContent = label; btn.disabled = false; }, 1800);
}
const releaseOfficeClaim = (id, btn) => act(btn, '/api/claims/release', { id });

let openNote = null;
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
  say('Opening…');
  const out = await post('/api/open-editor', { cwd, ...(file ? { file } : {}) });
  if (out.error) say(out.error, 4000);
  else say('Opened', 2200);
}

addEventListener('keydown', (e) => {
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
  document.getElementById('officeSearch')?.focus({ preventScroll: true });
  e.stopImmediatePropagation();
}, true);

addEventListener('keydown', (e) => {
  let typing = /input|textarea|select/i.test(e.target.tagName);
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
    e.preventDefault();
    if (e.repeat) return;
    if (e.target.id === 'officeSearch' && e.target.value) { e.target.value = ''; e.target.dispatchEvent(new Event('input')); }
    else closeOne();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if ((key === 'm' || key === 'i') && !e.repeat) setOfficeOpen(!menuOpen());
  else if (key === 'f') scene.reset();
  else if (key === 'c' && !e.repeat) sheet.show(true);
  else if (key === 'escape' && !e.repeat) {
    while (closeOne());
    scene.reset();
  }
});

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
  const keep = el._id === s.id ? el.scrollTop : 0;
  el._id = s.id;
  if (!el.firstChild) {
    el.innerHTML = '<div class="dtop"></div><div class="dlog"></div><div class="dup"><button type="button" title="Back to top" aria-label="Back to top">↑</button></div>';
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
  if (el.scrollTop !== keep) el.scrollTop = keep;
  el.querySelectorAll('[data-copy]').forEach((b) => {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Failed'; }
      setTimeout(() => { b.textContent = 'Copy'; }, 1500);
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
  const bare = (x) => ({ ...x, title: String(x.title || '').replace(/^\s*sub-?agente?s?\s*:\s*(?=\S)/i, '') });
  data = { ...d, sessions: d.sessions.map((s) => (s.collision?.peers
    ? { ...bare(s), collision: { ...s.collision, peers: s.collision.peers.map(bare) } }
    : bare(s))) };
  scene.setSessions(data.sessions);
  updateBadge();
  renderOffice();
  applyPendingInlineFocus();
  renderDetail();
}
const notice = document.createElement('div'); notice.className = 'notice'; notice.setAttribute('role', 'status'); document.body.appendChild(notice);
let lastData = 0, lostTimer = 0;
function setNotice(text, title = '') { if (notice.textContent !== text) notice.textContent = text; notice.title = title; }
const sayLost = () => setNotice(Date.now() - lastData < 60_000 ? 'Offline' : lastData ? `Offline, data from ${agoText(lastData)}` : 'No connection to Agent Canvas', 'It reconnects on its own when the app is running again');
function connect() {
  const es = new EventSource('/events');
  es.onmessage = (m) => {
    const back = lostTimer;
    clearInterval(lostTimer); lostTimer = 0; lastData = Date.now();
    try { applyData(JSON.parse(m.data)); if (back) scene.skipMissed(); } catch (e) { console.error(e); }
    setNotice(data.demo ? 'Sample data' : '', data.demo ? 'There are no Claude Code, Codex or Antigravity sessions on this computer, or the app was started with --demo' : '');
  };
  es.onerror = () => {
    es.close(); setTimeout(connect, 1500);
    lostTimer ||= setInterval(sayLost, 4000);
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
window.__canvas = { scene, applyData, select, setOfficeOpen, wcUi, get data() { return data; } };
