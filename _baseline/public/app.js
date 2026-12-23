import { VERT_SRC, FRAG_SRC } from './shader.js';

// Studio Demo archetypal basins (preserving exact 1:1 concept art reference mode)
const DEMO_BASINS = [
  { id: 'POOL_01', project: 'POOL_01', agent: 'AGENT_01_ALPHA // IDLE',      qColor: 'idle',   line1: 'POOL_01: IDLE',          line2: '// MERCURY',         pos: [-1.60, 0.02,  0.00], state: 'idle',   spikes: 0.00, fault: 0.00, ripple: 1.15, sessions: [] },
  { id: 'POOL_02', project: 'POOL_02', agent: 'AGENT_02_BETA // COMPILING',  qColor: 'active', line1: 'POOL_02: ACTIVE //',     line2: 'FERROFLUID SPIKES',  pos: [ 0.00, 0.02,  1.28], state: 'active', spikes: 1.08, fault: 0.00, ripple: 1.00, sessions: [] },
  { id: 'POOL_03', project: 'POOL_03', agent: 'AGENT_03_PRISM // SYNTHESIS', qColor: 'prism',  line1: 'POOL_03: FAULT //',      line2: 'OBSIDIAN SHARDS',    pos: [ 1.60, 0.02,  0.00], state: 'fault',  spikes: 0.00, fault: 1.05, ripple: 0.55, sessions: [] },
  { id: 'POOL_04', project: 'POOL_04', agent: 'AGENT_04_GAMMA // ISOLATED',  qColor: 'lock',   line1: 'POOL_04: RETICLE LOCK',  line2: '// AGENT_04',        pos: [ 0.00, 0.02, -1.28], state: 'lock',   spikes: 0.00, fault: 0.00, ripple: 1.05, sessions: [] },
];

const BASIN_COORDS = [
  [-1.60, 0.02,  0.00], // Left
  [ 0.00, 0.02,  1.28], // Front (Hero foreground!)
  [ 1.60, 0.02,  0.00], // Right
  [ 0.00, 0.02, -1.28], // Back
];

const DROP_ANCHORS = [
  { base: [-1.52, 0.88,  0.14], r: 0.21, prism: 0.0,  lock: 0.0, phase: 0.2 },
  { base: [-0.64, 1.44,  0.04], r: 0.32, prism: 1.25, lock: 0.0, phase: 1.4 },
  { base: [ 0.04, 1.06, -0.46], r: 0.19, prism: 0.0,  lock: 0.0, phase: 2.7 },
  { base: [ 0.94, 1.38, -0.04], r: 0.27, prism: 0.0,  lock: 1.0, phase: 3.9 },
  { base: [ 0.04, 0.62,  0.54], r: 0.25, prism: 0.0,  lock: 0.0, phase: 5.1 },
];

const DEFAULT_CAM = { az: 0.0, el: 0.295, dist: 6.45, target: [0.0, 0.54, -0.05] };
const ALERT_STATUSES = new Set(['error', 'loop', 'collision', 'quota']);

const urlParams = new URLSearchParams(window.location.search);
const startDemo = urlParams.get('demo') === '1';

const state = {
  sourceMode: startDemo ? 'demo' : 'live',
  liveOnline: false,
  snapshot: null,
  allProjects: [],
  projectPage: 0,
  queueFilter: 'all',
  selectedPool: -1,
  selectedSessionId: null,
  minimal: false,
  fluxScale: 1.0,
  tensionScale: 1.0,
  dispScale: 1.0,
  shockwaveAge: 9.0,
  lastPulseMax: 0,
  pulseHistory: new Array(18).fill(0.15),
  pools: DEMO_BASINS.map((b) => ({ ...b, curSpikes: b.spikes, curFault: b.fault, curRipple: b.ripple })),
  drops: DROP_ANCHORS.map((d) => ({ ...d, pos: [...d.base], session: null })),
  cam: {
    az: DEFAULT_CAM.az, el: DEFAULT_CAM.el, dist: DEFAULT_CAM.dist, target: [...DEFAULT_CAM.target],
    tAz: DEFAULT_CAM.az, tEl: DEFAULT_CAM.el, tDist: DEFAULT_CAM.dist, tTarget: [...DEFAULT_CAM.target],
  },
  fov: 1.38,
  fps: 60,
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  inspectorCwd: null,
};

const els = {
  app: document.getElementById('app'),
  glCanvas: document.getElementById('gl-canvas'),
  hudCanvas: document.getElementById('hud-canvas'),
  scopeFlux: document.getElementById('scope-flux'),
  chartArea: document.getElementById('chart-area'),
  chartLines: document.getElementById('chart-lines'),
  matrixCanvas: document.getElementById('matrix-canvas'),
  scopeRight: document.getElementById('scope-right'),
  neuralCanvas: document.getElementById('neural-canvas'),
  clock: document.getElementById('utc-clock'),
  runtime: document.getElementById('runtime-badge'),
  tbSub: document.getElementById('tb-sub'),
  chipMem: document.getElementById('chip-mem'),
  sourceBtn: document.getElementById('btn-source'),
  sourcePip: document.getElementById('source-pip'),
  sourceLabel: document.getElementById('source-label'),
  minimalBtn: document.getElementById('btn-minimal'),
  mobileHudBtn: document.getElementById('btn-panels-mobile'),
  pulseBtn: document.getElementById('btn-pulse'),
  agentList: document.getElementById('agent-list'),
  basinThumbs: document.getElementById('basin-thumbs'),
  pagePrev: document.getElementById('btn-page-prev'),
  pageNext: document.getElementById('btn-page-next'),
  pageLabel: document.getElementById('page-label'),
  fpsReadout: document.getElementById('fps-readout'),
  camAz: document.getElementById('cam-az'),
  coordTable: document.getElementById('coord-table'),
  alertCode: document.getElementById('alert-code'),
  alertTitle: document.getElementById('alert-title'),
  alertLock: document.getElementById('alert-lock'),
  hitlActions: document.getElementById('hitl-actions'),
  statTension: document.getElementById('stat-tension'),
  codeStream: document.getElementById('code-stream'),
  streamMode: document.getElementById('stream-mode'),
  slFlux: document.getElementById('sl-flux'),
  slTension: document.getElementById('sl-tension'),
  slDisp: document.getElementById('sl-disp'),
  valFlux: document.getElementById('val-flux'),
  valTension: document.getElementById('val-tension'),
  valDisp: document.getElementById('val-disp'),
  digi1: document.getElementById('digi-1'),
  digi2: document.getElementById('digi-2'),
  digi3: document.getElementById('digi-3'),
  mStat1: document.getElementById('m-stat-1'),
  mStat2: document.getElementById('m-stat-2'),
  mStat3: document.getElementById('m-stat-3'),
  vf1: document.getElementById('vf-1'),
  vf2: document.getElementById('vf-2'),
  vfCap1: document.getElementById('vf-cap-1'),
  vfCap2: document.getElementById('vf-cap-2'),
  inspector: document.getElementById('inspector'),
  inspBadge: document.getElementById('insp-badge'),
  inspTitle: document.getElementById('insp-title'),
  inspSub: document.getElementById('insp-sub'),
  inspBody: document.getElementById('insp-body'),
  inspOpenEditor: document.getElementById('insp-open-editor'),
  inspClose: document.getElementById('insp-close'),
  toast: document.getElementById('toast'),
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTokens(n) {
  if (n == null || Number.isNaN(n)) return '--';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

function fmtAgo(ts) {
  if (!ts) return '--';
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  return `${Math.floor(sec / 86400)}d`;
}

function toolShort(tool) {
  return ({ claude: 'CLD', codex: 'CDX', antigravity: 'AGY', local: 'LOC', apis: 'API' }[tool] || String(tool || 'SYS').slice(0, 3).toUpperCase());
}

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
}

function sessionPriority(s) {
  if (s.hitlPending || s.status === 'waiting') return 100;
  if (ALERT_STATUSES.has(s.status) || s.loop || s.collision) return 90;
  if (s.state === 'working') return 80;
  if (s.status === 'context' || (s.ctx?.used || 0) >= 150_000) return 65;
  return 10;
}

function sessionKind(s) {
  if (s.hitlPending || s.status === 'waiting') return 'lock';
  if (ALERT_STATUSES.has(s.status) || s.loop || s.collision) return 'fault';
  if (s.status === 'context' || (s.ctx?.used || 0) >= 150_000) return 'prism';
  if (s.state === 'working') return 'active';
  return 'idle';
}

// --- LIVE DATA MODELING (PROJECTS -> 4 TITANIUM BASINS + TOP 5 SESSIONS -> 5 MERCURY DROPLETS) ---
function applySnapshot(snap) {
  const isFirstLive = !state.liveOnline;
  state.snapshot = snap;
  state.liveOnline = true;
  if (state.sourceMode !== 'live') return;

  const sessions = Array.isArray(snap.sessions) ? snap.sessions : [];
  const harnesses = Array.isArray(snap.harnesses) ? snap.harnesses : [];
  const hitl = Array.isArray(snap.hitl) ? snap.hitl : [];

  // Detect fresh live pulses to trigger subtle magnetic shockwave
  let newestPulse = 0;
  for (const s of sessions) {
    if (s.lastActive && s.lastActive > newestPulse) newestPulse = s.lastActive;
  }
  if (state.lastPulseMax > 0 && newestPulse > state.lastPulseMax + 1500) {
    state.shockwaveAge = 0.001;
  }
  state.lastPulseMax = newestPulse;

  // Group sessions by project
  const byProj = new Map();
  for (const s of sessions) {
    const key = s.project || s.cwd?.split(/[\\/]/).pop() || 'WORKSPACE';
    if (!byProj.has(key)) {
      byProj.set(key, { name: key, cwd: s.cwd || '', git: s.git || null, sessions: [] });
    }
    const g = byProj.get(key);
    if (!g.cwd && s.cwd) g.cwd = s.cwd;
    if (!g.git && s.git) g.git = s.git;
    g.sessions.push(s);
  }

  // Sort projects by live urgency (working / alerts / waiting / most recent / session count)
  const projects = [...byProj.values()].map((g) => {
    const working = g.sessions.filter((s) => s.state === 'working').length;
    const alerts = g.sessions.filter((s) => ALERT_STATUSES.has(s.status) || s.loop || s.collision).length;
    const waiting = g.sessions.filter((s) => s.status === 'waiting' || s.hitlPending).length;
    const ctxWarn = g.sessions.filter((s) => s.status === 'context' || (s.ctx?.used || 0) >= 150_000).length;
    const lastActive = Math.max(0, ...g.sessions.map((s) => s.lastActive || 0));
    const score = waiting * 500 + alerts * 400 + working * 200 + ctxWarn * 40 + Math.min(g.sessions.length, 30);
    return { ...g, working, alerts, waiting, ctxWarn, lastActive, score };
  });
  projects.sort((a, b) => (b.score - a.score) || (b.lastActive - a.lastActive));
  state.allProjects = projects;

  const totalPages = Math.max(1, Math.ceil(projects.length / 4));
  state.projectPage = Math.min(state.projectPage, totalPages - 1);

  // Place current page's 4 projects onto the 4 titanium basins — put the most active project on FRONT hero basin (#1)!
  const pageSlice = projects.slice(state.projectPage * 4, state.projectPage * 4 + 4);
  // Slot order puts pageSlice[0] on front hero Pool 1 (index 1), pageSlice[1] on Pool 0 (left), pageSlice[2] on Pool 2 (right), pageSlice[3] on Pool 3 (back)
  const slotOrder = [1, 0, 2, 3];
  for (let sIdx = 0; sIdx < 4; sIdx++) {
    const basinIdx = slotOrder[sIdx];
    const proj = pageSlice[sIdx] || null;
    const pool = state.pools[basinIdx];
    pool.pos = BASIN_COORDS[basinIdx];

    if (!proj) {
      pool.project = `STANDBY_0${basinIdx + 1}`;
      pool.cwd = '';
      pool.git = null;
      pool.sessions = [];
      pool.state = 'idle';
      pool.qColor = 'idle';
      pool.spikes = 0.0;
      pool.fault = 0.0;
      pool.ripple = 0.65;
      pool.line1 = `BASIN_0${basinIdx + 1}: STANDBY`;
      pool.line2 = '// MERCURY';
      continue;
    }

    const short = proj.name.toUpperCase().slice(0, 16);
    pool.project = proj.name;
    pool.cwd = proj.cwd;
    pool.git = proj.git;
    pool.sessions = proj.sessions;
    pool.working = proj.working;
    pool.alerts = proj.alerts;
    pool.waiting = proj.waiting;
    pool.ctxWarn = proj.ctxWarn;

    if (proj.alerts > 0) {
      pool.state = 'fault';
      pool.qColor = 'fault';
      pool.spikes = 0.0;
      pool.fault = 1.05;
      pool.ripple = 0.6;
      pool.line1 = `${short} // FAULT`;
      pool.line2 = `${proj.alerts} ALERT · ${proj.sessions.length} SESS`;
    } else if (proj.waiting > 0) {
      pool.state = 'lock';
      pool.qColor = 'lock';
      pool.spikes = Math.min(0.85, proj.working * 0.45);
      pool.fault = 0.0;
      pool.ripple = 1.25;
      pool.line1 = `${short} // APPROVAL`;
      pool.line2 = `${proj.waiting} WAIT · ${proj.sessions.length} SESS`;
    } else if (proj.working > 0) {
      pool.state = 'active';
      pool.qColor = 'active';
      pool.spikes = Math.min(1.38, 0.85 + proj.working * 0.22);
      pool.fault = 0.0;
      pool.ripple = 1.15;
      pool.line1 = `${short} // ACTIVE`;
      pool.line2 = `${proj.working} WORK · ${proj.sessions.length} SESS`;
    } else if (proj.ctxWarn > 0) {
      pool.state = 'prism';
      pool.qColor = 'prism';
      pool.spikes = 0.0;
      pool.fault = 0.0;
      pool.ripple = 1.1;
      pool.line1 = `${short} // CTX WARN`;
      pool.line2 = `${proj.ctxWarn} HIGH CTX · ${proj.sessions.length} SESS`;
    } else {
      pool.state = 'idle';
      pool.qColor = 'idle';
      pool.spikes = 0.0;
      pool.fault = 0.0;
      pool.ripple = 1.0;
      pool.line1 = `${short} // IDLE`;
      pool.line2 = `${proj.sessions.length} SESS${proj.git?.branch ? ' · ' + proj.git.branch : ''}`;
    }
    if (isFirstLive) {
      pool.curSpikes = pool.spikes;
      pool.curFault = pool.fault;
      pool.curRipple = pool.ripple;
    }
  }

  // Map top 5 most salient live sessions onto the 5 levitating liquid mercury droplets!
  const rankedSessions = [...sessions].sort(
    (a, b) => (sessionPriority(b) - sessionPriority(a)) || ((b.lastActive || 0) - (a.lastActive || 0)),
  );
  // Assign hero prism slot (drop 1) to highest-context session, lock slot (drop 3) to waiting/alert session
  const prismCand = rankedSessions.find((s) => s.status === 'context' || (s.ctx?.used || 0) >= 150_000) || rankedSessions[1] || null;
  const lockCand = rankedSessions.find((s) => s.hitlPending || s.status === 'waiting') || null;
  const usedIds = new Set([prismCand?.id, lockCand?.id].filter(Boolean));
  const rest = rankedSessions.filter((s) => !usedIds.has(s.id));

  const dropSessions = [
    rest[1] || null,                 // Drop 0 (left)
    prismCand,                       // Drop 1 (hero iridescent pearl)
    rest[2] || null,                 // Drop 2 (back center)
    lockCand || rest[3] || null,     // Drop 3 (top-right reticle slot)
    rest[0] || rankedSessions[0] || null, // Drop 4 (front center active)
  ];

  for (let i = 0; i < 5; i++) {
    const s = dropSessions[i];
    state.drops[i].session = s;
    const kind = s ? sessionKind(s) : 'idle';
    state.drops[i].prism = (kind === 'prism' || (i === 1 && s && (s.ctx?.used || 0) > 80_000)) ? 1.25 : (i === 1 ? 0.55 : 0.0);
    state.drops[i].lock = (kind === 'lock') ? 1.0 : 0.0;
  }

  // Update Topbar & Hardware Rack Telemetry with REAL numbers
  const workingTotal = sessions.filter((s) => s.state === 'working').length;
  const alertTotal = sessions.filter((s) => ALERT_STATUSES.has(s.status) || s.loop || s.collision).length;
  const waitTotal = hitl.length || sessions.filter((s) => s.status === 'waiting' || s.hitlPending).length;
  const ctxTotal = sessions.filter((s) => s.status === 'context' || (s.ctx?.used || 0) >= 150_000).length;

  els.sourcePip.className = 'pip live';
  els.sourceLabel.textContent = 'LIVE :4747';
  els.streamMode.textContent = 'SSE :4747';
  els.runtime.textContent = `LIVE // ${sessions.length} SESS · ${projects.length} PROJ · ${workingTotal} WORK`;
  els.tbSub.textContent = snap.demo ? 'AGENT CANVAS DEMO STREAM // CLUSTER-4X' : 'LIVE AGENT CANVAS BRIDGE // CLUSTER-4X';

  const claudeH = harnesses.find((h) => h.id === 'claude');
  const codexH = harnesses.find((h) => h.id === 'codex');
  const agyH = harnesses.find((h) => h.id === 'antigravity');

  const cachePct = claudeH?.cacheHitPct ?? codexH?.cacheHitPct ?? 0;
  const q5hPct = codexH?.quota5h?.pct ?? claudeH?.quota5h?.pct ?? 0;
  els.chipMem.textContent = `CACHE: ${cachePct}% · 5H: ${q5hPct}%`;

  els.vf1.style.height = `${Math.max(8, Math.min(100, cachePct))}%`;
  els.vfCap1.style.bottom = `${Math.max(8, Math.min(100, cachePct))}%`;
  els.vf2.style.height = `${Math.max(8, Math.min(100, q5hPct))}%`;
  els.vfCap2.style.bottom = `${Math.max(8, Math.min(100, q5hPct))}%`;

  els.digi1.textContent = String(sessions.length).padStart(2, '0');
  els.digi2.textContent = String(workingTotal).padStart(2, '0');
  els.digi3.textContent = String(alertTotal + waitTotal + ctxTotal).padStart(2, '0');

  els.mStat1.textContent = `${claudeH?.sessions || 0} (${claudeH?.working || 0}W)`;
  els.mStat2.textContent = `${codexH?.sessions || 0} (${codexH?.working || 0}W)`;
  els.mStat3.textContent = `${agyH?.sessions || 0} (${agyH?.working || 0}W)`;

  // Rolling activity history for spectral chart
  const loadNorm = Math.min(0.95, 0.14 + workingTotal * 0.22 + (alertTotal + waitTotal) * 0.18);
  state.pulseHistory.shift();
  state.pulseHistory.push(loadNorm);

  // Alerts & HITL box
  renderAlertsAndStream(sessions, hitl, ctxTotal, alertTotal, waitTotal);
  renderBasinThumbs(totalPages);
  renderQueue();

  // Refresh open inspector if visible
  if (!els.inspector.classList.contains('hidden')) {
    if (state.selectedSessionId) {
      const liveS = sessions.find((x) => x.id === state.selectedSessionId);
      if (liveS) renderSessionInspector(liveS, false);
    } else if (state.selectedPool >= 0) {
      renderProjectInspector(state.pools[state.selectedPool]);
    }
  }
}

function renderAlertsAndStream(sessions, hitl, ctxTotal, alertTotal, waitTotal) {
  els.hitlActions.innerHTML = '';
  els.hitlActions.classList.add('hidden');

  if (hitl.length > 0) {
    const h = hitl[0];
    els.alertCode.textContent = 'HITL';
    els.alertTitle.className = 'err-pill';
    els.alertTitle.textContent = `APPROVAL // ${h.toolName || 'TOOL REQUEST'}`;
    els.alertLock.textContent = `LOCKED: ${(h.project || h.cwd || 'SESSION').slice(0, 26)}`;
    els.hitlActions.classList.remove('hidden');
    els.hitlActions.innerHTML = `
      <button class="hitl-btn hitl-allow" type="button" data-hitl-id="${esc(h.id)}" data-dec="allow">ALLOW</button>
      <button class="hitl-btn hitl-deny" type="button" data-hitl-id="${esc(h.id)}" data-dec="deny">DENY</button>
    `;
    els.hitlActions.querySelectorAll('.hitl-btn').forEach((b) => {
      b.addEventListener('click', () => resolveHitl(b.dataset.hitlId, b.dataset.dec));
    });
  } else if (alertTotal > 0) {
    const a = sessions.find((s) => ALERT_STATUSES.has(s.status) || s.loop || s.collision);
    els.alertCode.textContent = 'FAULT';
    els.alertTitle.className = 'err-pill';
    els.alertTitle.textContent = `${(a?.status || 'ALERT').toUpperCase()} // ${(a?.project || '').toUpperCase().slice(0, 14)}`;
    els.alertLock.textContent = `SESSION: ${(a?.title || a?.id || '').slice(0, 26)}`;
  } else if (waitTotal > 0) {
    const w = sessions.find((s) => s.status === 'waiting');
    els.alertCode.textContent = 'WAIT';
    els.alertTitle.className = 'err-pill warn';
    els.alertTitle.textContent = `WAITING // ${(w?.project || '').toUpperCase().slice(0, 14)}`;
    els.alertLock.textContent = `RETICLE LOCKED ON ${(w?.title || '').slice(0, 18)}`;
  } else if (ctxTotal > 0) {
    const c = sessions.find((s) => s.status === 'context' || (s.ctx?.used || 0) >= 150_000);
    els.alertCode.textContent = 'CTX';
    els.alertTitle.className = 'err-pill warn';
    els.alertTitle.textContent = `HIGH CTX // ${fmtTokens(c?.ctx?.used)} TOK`;
    els.alertLock.textContent = `PRISM ORB: ${(c?.project || '').slice(0, 22)}`;
  } else {
    els.alertCode.textContent = 'OK';
    els.alertTitle.className = 'err-pill nominal';
    els.alertTitle.textContent = 'CONTAINMENT // NOMINAL';
    els.alertLock.textContent = 'RETICLE // STANDBY';
  }

  // Aggregate real recent execution events across all sessions
  const evList = [];
  for (const s of sessions) {
    const evs = Array.isArray(s.events) ? s.events.slice(-3) : [];
    for (const e of evs) {
      evList.push({
        t: e.t || s.lastActive || 0,
        tool: toolShort(s.tool),
        proj: (s.project || '').slice(0, 11),
        text: e.text || s.activity || s.title || '',
      });
    }
  }
  evList.sort((a, b) => b.t - a.t);
  const topLines = evList.slice(0, 9).map((e) => {
    const ts = e.t ? new Date(e.t).toISOString().slice(11, 19) : '--:--:--';
    return `${ts} [${e.tool}] ${e.proj}\n  ${e.text.slice(0, 34)}`;
  });
  els.codeStream.textContent = topLines.length
    ? topLines.join('\n')
    : '// Connected to :4747\n// Waiting for session events...';
}

function renderBasinThumbs(totalPages = 1) {
  els.pageLabel.textContent = `${state.projectPage + 1}/${totalPages}`;
  els.pagePrev.disabled = state.sourceMode !== 'live' || state.projectPage <= 0;
  els.pageNext.disabled = state.sourceMode !== 'live' || state.projectPage >= totalPages - 1;

  const tiles = els.basinThumbs.querySelectorAll('.thumb-tile');
  // Display in logical slot order: 0,1,2,3
  state.pools.forEach((p, idx) => {
    const btn = tiles[idx];
    if (!btn) return;
    const shortName = (p.project || p.id).slice(0, 7).toUpperCase();
    const tag = p.state === 'fault' ? 'ERR' : p.state === 'lock' ? 'LOCK' : p.state === 'active' ? 'WORK' : p.state === 'prism' ? 'CTX' : 'IDLE';
    btn.className = `thumb-tile${state.selectedPool === idx ? ' active' : ''}${p.state === 'fault' || p.state === 'lock' ? ' warn' : p.state === 'active' ? ' work' : p.state === 'prism' ? ' prism' : ''}`;
    btn.innerHTML = `<span>${esc(shortName)}</span><em>${tag}${state.sourceMode === 'live' && p.sessions?.length ? '·' + p.sessions.length : ''}</em>`;
  });
}

function renderQueue() {
  if (state.sourceMode === 'demo' || !state.snapshot) {
    els.agentList.innerHTML = state.pools
      .map((p, idx) => {
        const cls = `q-${p.qColor || p.state}`;
        const sel = state.selectedPool === idx ? 'selected' : '';
        return `<li class="q-row ${cls} ${sel}" data-pool-idx="${idx}"><span class="q-row-name">${esc(p.agent)}</span></li>`;
      })
      .join('');
    els.agentList.querySelectorAll('.q-row').forEach((n) => {
      n.addEventListener('click', () => focusPool(Number(n.dataset.poolIdx)));
    });
    return;
  }

  let list = [...(state.snapshot.sessions || [])];
  if (state.queueFilter === 'work') {
    list = list.filter((s) => s.state === 'working');
  } else if (state.queueFilter === 'warn') {
    list = list.filter((s) => s.hitlPending || s.status === 'waiting' || ALERT_STATUSES.has(s.status) || s.status === 'context' || (s.ctx?.used || 0) >= 150_000);
  }
  list.sort((a, b) => (sessionPriority(b) - sessionPriority(a)) || ((b.lastActive || 0) - (a.lastActive || 0)));

  const shown = list.slice(0, 24);
  if (!shown.length) {
    els.agentList.innerHTML = `<li class="q-row q-idle"><span class="q-row-name">NO MATCHING SESSIONS</span></li>`;
    return;
  }

  els.agentList.innerHTML = shown
    .map((s) => {
      const kind = sessionKind(s);
      const sel = state.selectedSessionId === s.id ? 'selected' : '';
      const label = `${toolShort(s.tool)} · ${s.project || 'WS'} / ${s.title || s.id}`;
      const tag = s.hitlPending || s.status === 'waiting' ? 'LOCK' :
                  ALERT_STATUSES.has(s.status) ? 'ERR' :
                  s.state === 'working' ? 'WORK' :
                  s.status === 'context' ? fmtTokens(s.ctx?.used) : fmtAgo(s.lastActive);
      return `<li class="q-row q-${kind} ${sel}" data-sid="${esc(s.id)}">
        <span class="q-row-name">${esc(label)}</span>
        <span class="q-row-tag">${esc(tag)}</span>
      </li>`;
    })
    .join('');

  els.agentList.querySelectorAll('.q-row[data-sid]').forEach((n) => {
    n.addEventListener('click', () => {
      const s = (state.snapshot?.sessions || []).find((x) => x.id === n.dataset.sid);
      if (s) selectSession(s);
    });
  });
}

// --- INSPECTOR & REAL ACTIONS (OPEN IN EDITOR / HITL RESOLVE / SESSION DETAIL) ---
function closeInspector() {
  els.inspector.classList.add('hidden');
  state.selectedSessionId = null;
}

let lastInspHtml = '';
function setInspBody(html) {
  if (html !== lastInspHtml) {
    lastInspHtml = html;
    els.inspBody.innerHTML = html;
  }
}

els.inspBody.addEventListener('click', (e) => {
  const row = e.target.closest('.insp-row[data-insp-sid]');
  if (row) {
    const sid = row.dataset.inspSid;
    const s = (state.snapshot?.sessions || []).find((x) => x.id === sid);
    if (s) selectSession(s);
    return;
  }
  const hb = e.target.closest('.hitl-btn[data-hitl-id]');
  if (hb) resolveHitl(hb.dataset.hitlId, hb.dataset.dec);
});

function renderProjectInspector(pool) {
  if (!pool) return;
  state.selectedSessionId = null;
  state.inspectorCwd = pool.cwd || null;
  els.inspBadge.textContent = `BASIN · ${pool.state.toUpperCase()}`;
  els.inspTitle.textContent = pool.project || pool.id;
  const git = pool.git;
  els.inspSub.textContent = git
    ? `${git.branch || 'git'} · ${git.dirty || 0} dirty${git.ahead ? ` · ↑${git.ahead}` : ''}${git.behind ? ` · ↓${git.behind}` : ''}`
    : (pool.cwd ? pool.cwd.slice(-36) : 'STUDIO DEMO BASIN');
  els.inspOpenEditor.style.display = pool.cwd ? 'inline-flex' : 'none';

  const list = pool.sessions || [];
  if (!list.length) {
    setInspBody(`<div class="insp-meta-row"><span>Mode: <strong>${state.sourceMode.toUpperCase()}</strong></span><span>Basin State: <strong>${esc(pool.state.toUpperCase())}</strong></span></div>`);
  } else {
    const sorted = [...list].sort((a, b) => (sessionPriority(b) - sessionPriority(a)) || ((b.lastActive || 0) - (a.lastActive || 0)));
    setInspBody(`
      <div class="insp-meta-row">
        <span>SESSIONS: <strong>${list.length}</strong></span>
        <span>WORKING: <strong>${pool.working || 0}</strong></span>
        <span>ALERTS: <strong>${pool.alerts || 0}</strong></span>
        <span>PATH: <strong>${esc(pool.cwd || '--')}</strong></span>
      </div>
      <div class="insp-list">
        ${sorted.slice(0, 12).map((s) => `
          <div class="insp-row" data-insp-sid="${esc(s.id)}">
            <span class="insp-tool">${toolShort(s.tool)} · ${sessionKind(s).toUpperCase()}</span>
            <span>${esc((s.title || s.activity || s.id).slice(0, 48))}</span>
            <span class="mono-num" style="color:var(--muted)">${s.ctx?.used ? fmtTokens(s.ctx.used) + ' tok' : fmtAgo(s.lastActive)}</span>
          </div>
        `).join('')}
      </div>
    `);
  }
  els.inspector.classList.remove('hidden');
}

async function renderSessionInspector(s, fetchFull = true) {
  state.selectedSessionId = s.id;
  state.inspectorCwd = s.cwd || null;
  els.inspBadge.textContent = `${toolShort(s.tool)} · ${sessionKind(s).toUpperCase()}`;
  els.inspTitle.textContent = s.title || s.project || s.id;
  els.inspSub.textContent = `${s.project || ''}${s.branch ? ' · ' + s.branch : ''} · ${fmtAgo(s.lastActive)} ago`;
  els.inspOpenEditor.style.display = s.cwd ? 'inline-flex' : 'none';

  const ctxPct = s.ctx?.max ? Math.min(100, Math.round((s.ctx.used / s.ctx.max) * 100)) : null;
  const evs = Array.isArray(s.events) ? [...s.events].reverse().slice(0, 8) : [];

  const renderBody = (detail) => {
    const hitl = s.hitlPending;
    const summaryText = detail?.summary || detail?.lastPrompt || s.activity || '';
    const extraEvents = Array.isArray(detail?.events) && detail.events.length ? [...detail.events].reverse().slice(0, 8) : evs;
    setInspBody(`
      <div class="insp-meta-row">
        <span>TOOL: <strong>${esc(s.tool)}</strong></span>
        <span>STATE: <strong>${esc(s.state)}${s.status ? ' / ' + esc(s.status) : ''}</strong></span>
        <span>STEPS: <strong>${s.steps ?? '--'}</strong></span>
        <span>CTX: <strong>${s.ctx?.used ? `${fmtTokens(s.ctx.used)} / ${fmtTokens(s.ctx.max)} (${ctxPct}%)` : 'N/A'}</strong></span>
      </div>
      ${ctxPct != null ? `<div class="insp-ctx-bar"><div class="insp-ctx-fill" style="width:${ctxPct}%"></div></div>` : ''}
      ${hitl ? `
        <div class="hitl-actions">
          <button class="hitl-btn hitl-allow" type="button" data-hitl-id="${esc(hitl.id)}" data-dec="allow">ALLOW ${esc(hitl.toolName || 'REQUEST')}</button>
          <button class="hitl-btn hitl-deny" type="button" data-hitl-id="${esc(hitl.id)}" data-dec="deny">DENY</button>
        </div>
      ` : ''}
      ${summaryText ? `<div style="color:#cfd4de;font-size:9px;line-height:1.4">${esc(summaryText.slice(0, 180))}</div>` : ''}
      <div class="insp-list">
        ${extraEvents.map((e) => `
          <div class="insp-ev-row">
            <span class="mono-num" style="color:var(--dim)">${e.t ? new Date(e.t).toISOString().slice(11, 19) : '--:--:--'}</span>
            <span style="color:var(--cyan)">${esc((e.kind || 'ev').toUpperCase().slice(0, 5))}</span>
            <span>${esc((e.text || '').slice(0, 82))}</span>
          </div>
        `).join('') || '<div style="color:var(--muted)">No recent timeline events.</div>'}
      </div>
    `);
  };

  renderBody(null);
  els.inspector.classList.remove('hidden');

  if (fetchFull && state.sourceMode === 'live') {
    try {
      const r = await fetch(`/api/session?id=${encodeURIComponent(s.id)}`, { cache: 'no-store' });
      if (r.ok) {
        const detail = await r.json();
        if (state.selectedSessionId === s.id) renderBody(detail);
      }
    } catch { /* keep snapshot data */ }
  }
}

function selectSession(s) {
  // Find if session's project is on one of the current 4 basins (or switch page to bring it on stage!)
  let poolIdx = state.pools.findIndex((p) => p.project === s.project);
  if (poolIdx < 0 && state.allProjects.length) {
    const pGlobal = state.allProjects.findIndex((p) => p.name === s.project);
    if (pGlobal >= 0) {
      state.projectPage = Math.floor(pGlobal / 4);
      if (state.snapshot) applySnapshot(state.snapshot);
      poolIdx = state.pools.findIndex((p) => p.project === s.project);
    }
  }
  if (poolIdx >= 0) {
    state.selectedPool = poolIdx;
    const b = state.pools[poolIdx];
    state.cam.tTarget = [b.pos[0] * 0.42, 0.55, b.pos[2] * 0.42];
    state.cam.tDist = 4.65;
  }
  renderSessionInspector(s, true);
  renderQueue();
}

async function openInEditor(cwd) {
  if (!cwd) return;
  try {
    const r = await fetch('/api/open-editor', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-monolith-ui': '1' },
      body: JSON.stringify({ cwd }),
    });
    const j = await r.json();
    showToast(r.ok && j.ok ? `OPENED IN ${String(j.editor || 'EDITOR').toUpperCase()}` : `EDITOR ERR: ${j.error || r.status}`);
  } catch (e) {
    showToast(`EDITOR UNREACHABLE: ${e.message}`);
  }
}

async function resolveHitl(id, decision) {
  try {
    const r = await fetch('/api/hitl/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-monolith-ui': '1' },
      body: JSON.stringify({ id, decision }),
    });
    const j = await r.json();
    showToast(r.ok ? `HITL ${decision.toUpperCase()} SENT` : `HITL ERR: ${j.error || r.status}`);
    if (r.ok) fetchLiveOnce();
  } catch (e) {
    showToast(`HITL FAILED: ${e.message}`);
  }
}

function focusPool(idx) {
  if (idx < 0 || idx >= state.pools.length) return;
  state.selectedPool = idx;
  const b = state.pools[idx];
  state.cam.tTarget = [b.pos[0] * 0.45, 0.45, b.pos[2] * 0.45];
  state.cam.tDist = 4.55;
  renderBasinThumbs(Math.max(1, Math.ceil(state.allProjects.length / 4)));
  renderProjectInspector(b);
  renderQueue();
}

function resetCamera() {
  state.selectedPool = -1;
  state.cam.tAz = DEFAULT_CAM.az;
  state.cam.tEl = DEFAULT_CAM.el;
  state.cam.tDist = DEFAULT_CAM.dist;
  state.cam.tTarget = [...DEFAULT_CAM.target];
  closeInspector();
  renderBasinThumbs(Math.max(1, Math.ceil(state.allProjects.length / 4)));
  renderQueue();
}

// --- LIVE SSE CONNECTION + GRACEFUL RECONNECT ---
let evtSrc = null;
let reconnectTimer = null;

function stopSSE() {
  if (evtSrc) { evtSrc.close(); evtSrc = null; }
  clearTimeout(reconnectTimer);
}

async function fetchLiveOnce() {
  try {
    const r = await fetch('/api/state', { cache: 'no-store' });
    const data = await r.json();
    if (!r.ok || data.offline) throw new Error(data.reason || 'offline');
    applySnapshot(data);
    return true;
  } catch {
    state.liveOnline = false;
    if (state.sourceMode === 'live') {
      els.sourcePip.className = 'pip offline';
      els.sourceLabel.textContent = ':4747 OFFLINE';
      els.runtime.textContent = 'AGENT CANVAS :4747 OFFLINE · CLICK TO DEMO';
      els.streamMode.textContent = 'OFFLINE';
    }
    return false;
  }
}

function startSSE() {
  stopSSE();
  if (state.sourceMode !== 'live') return;
  fetchLiveOnce();
  try {
    evtSrc = new EventSource('/events');
    evtSrc.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        applySnapshot(data);
      } catch { /* ignore malformed frame */ }
    };
    evtSrc.onerror = () => {
      stopSSE();
      if (state.sourceMode === 'live') {
        els.sourcePip.className = 'pip offline';
        els.sourceLabel.textContent = ':4747 RETRY';
        reconnectTimer = setTimeout(startSSE, 3500);
      }
    };
  } catch {
    reconnectTimer = setTimeout(startSSE, 3500);
  }
}

function enterDemoMode() {
  state.sourceMode = 'demo';
  state.projectPage = 0;
  stopSSE();
  els.sourcePip.className = 'pip';
  els.sourceLabel.textContent = 'STUDIO DEMO';
  els.streamMode.textContent = 'SIM';
  els.runtime.textContent = 'AGENT RUNTIME: 99.84% STABLE';
  els.tbSub.textContent = 'LIVE AI AGENT MONITOR // CLUSTER-4X';
  els.chipMem.textContent = 'MEMORY: 128GB';
  state.pools.forEach((p, i) => Object.assign(p, DEMO_BASINS[i]));
  state.drops.forEach((d, i) => {
    d.prism = DROP_ANCHORS[i].prism;
    d.lock = DROP_ANCHORS[i].lock;
    d.session = null;
  });
  els.digi1.textContent = '2520';
  els.digi2.textContent = '247.2';
  els.digi3.textContent = '9736';
  els.mStat1.textContent = '403.55';
  els.mStat2.textContent = '239.68';
  els.mStat3.textContent = '345.37';
  els.alertCode.textContent = '0x4FF09';
  els.alertTitle.className = 'err-pill';
  els.alertTitle.textContent = 'FAULT_EVENT_03 // CRITICAL RED';
  els.alertLock.textContent = 'LASER RETICLE LOCK // 0x4FF09';
  els.hitlActions.classList.add('hidden');
  els.codeStream.textContent = `var flux = 74.2;\nasync function syncCluster(id) {\n  const field = rosensweig(id);\n  if (field.fault) lockReticle();\n  return capillary.solve(flux);\n}\n// Studio Demo Mode\nemit('POOL_02', { spikes: 37 });\nemit('POOL_04', { lock: 0x4FF09 });`;
  closeInspector();
  renderBasinThumbs(1);
  renderQueue();
}

// --- WEBGL2 SETUP ---
const gl = els.glCanvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
if (!gl) {
  document.body.innerHTML = '<div style="padding:2rem;font-family:monospace;color:#fff">WebGL2 required.</div>';
  throw new Error('WebGL2 unavailable');
}

function compile(type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

const prog = gl.createProgram();
gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);

const loc = {
  res: gl.getUniformLocation(prog, 'uRes'),
  time: gl.getUniformLocation(prog, 'uTime'),
  camPos: gl.getUniformLocation(prog, 'uCamPos'),
  camTarget: gl.getUniformLocation(prog, 'uCamTarget'),
  fov: gl.getUniformLocation(prog, 'uFov'),
  poolState: gl.getUniformLocation(prog, 'uPoolState[0]'),
  drops: gl.getUniformLocation(prog, 'uDrops[0]'),
  dropMeta: gl.getUniformLocation(prog, 'uDropMeta[0]'),
  params: gl.getUniformLocation(prog, 'uParams'),
};

const hudCtx = els.hudCanvas.getContext('2d');
const fluxCtx = els.scopeFlux.getContext('2d');
const areaCtx = els.chartArea.getContext('2d');
const linesCtx = els.chartLines.getContext('2d');
const matCtx = els.matrixCanvas.getContext('2d');
const rightScopeCtx = els.scopeRight.getContext('2d');
const neuralCtx = els.neuralCanvas.getContext('2d');

const forceHQ = urlParams.get('hq') === '1';
const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
const glRenderer = dbgInfo ? String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
const isSoftwareGL = /swiftshader|llvmpipe|software/i.test(glRenderer);
const renderScale = forceHQ ? 1.0 : (isSoftwareGL ? 0.55 : 0.92);

let viewW = 1, viewH = 1;
function resize() {
  const rect = els.glCanvas.parentElement.getBoundingClientRect();
  viewW = Math.max(1, Math.floor(rect.width));
  viewH = Math.max(1, Math.floor(rect.height));
  const dpr = forceHQ ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
  els.glCanvas.width = Math.max(1, Math.floor(viewW * dpr * renderScale));
  els.glCanvas.height = Math.max(1, Math.floor(viewH * dpr * renderScale));
  gl.viewport(0, 0, els.glCanvas.width, els.glCanvas.height);

  els.hudCanvas.width = Math.floor(viewW * dpr);
  els.hudCanvas.height = Math.floor(viewH * dpr);
  hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(els.glCanvas.parentElement);
resize();

function getCamVectors() {
  const c = state.cam;
  const cx = c.target[0] + Math.sin(c.az) * Math.cos(c.el) * c.dist;
  const cy = c.target[1] + Math.sin(c.el) * c.dist;
  const cz = c.target[2] + Math.cos(c.az) * Math.cos(c.el) * c.dist;
  const pos = [cx, cy, cz];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
  const fw = norm(sub(c.target, pos));
  const rt = norm(cross(fw, [0, 1, 0]));
  const up = cross(rt, fw);
  return { pos, fw, rt, up };
}

function project3D(worldPos, cam) {
  const dx = worldPos[0] - cam.pos[0];
  const dy = worldPos[1] - cam.pos[1];
  const dz = worldPos[2] - cam.pos[2];
  const z = dx * cam.fw[0] + dy * cam.fw[1] + dz * cam.fw[2];
  if (z <= 0.1) return null;
  const x = dx * cam.rt[0] + dy * cam.rt[1] + dz * cam.rt[2];
  const y = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
  return { x: viewW * 0.5 + (x / z) * state.fov * viewH, y: viewH * 0.5 - (y / z) * state.fov * viewH, z };
}

// Orbit + Zoom + Click-to-Inspect (Droplets first, then Basins!)
let dragging = false, moved = false, lastX = 0, lastY = 0;
els.glCanvas.addEventListener('pointerdown', (e) => {
  dragging = true; moved = false; lastX = e.clientX; lastY = e.clientY;
  els.glCanvas.setPointerCapture(e.pointerId);
});
els.glCanvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  if (Math.hypot(dx, dy) > 3) moved = true;
  lastX = e.clientX; lastY = e.clientY;
  state.cam.tAz = Math.max(-1.05, Math.min(1.05, state.cam.tAz - dx * 0.0055));
  state.cam.tEl = Math.max(0.16, Math.min(1.05, state.cam.tEl + dy * 0.005));
});
els.glCanvas.addEventListener('pointerup', (e) => {
  if (!moved) {
    const cam = getCamVectors();
    const rect = els.glCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;

    // 1. Hit-test levitating session droplets first
    let hitDrop = null, bestDropD = 42;
    for (const d of state.drops) {
      if (!d.session) continue;
      const pr = project3D(d.pos, cam);
      if (pr && Math.hypot(pr.x - mx, pr.y - my) < bestDropD) {
        bestDropD = Math.hypot(pr.x - mx, pr.y - my);
        hitDrop = d;
      }
    }
    if (hitDrop?.session) {
      selectSession(hitDrop.session);
      dragging = false;
      return;
    }

    // 2. Hit-test the 4 titanium project basins
    let best = -1, bestD = 88;
    state.pools.forEach((p, idx) => {
      const pr = project3D(p.pos, cam);
      if (pr && Math.hypot(pr.x - mx, pr.y - my) < bestD) { bestD = Math.hypot(pr.x - mx, pr.y - my); best = idx; }
    });
    if (best >= 0) focusPool(best);
  }
  dragging = false;
});
els.glCanvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.cam.tDist = Math.max(3.6, Math.min(8.5, state.cam.tDist + e.deltaY * 0.0035));
}, { passive: false });

// --- UI CONTROLS WIRING ---
els.sourceBtn.addEventListener('click', () => {
  if (state.sourceMode === 'live') {
    enterDemoMode();
  } else {
    state.sourceMode = 'live';
    els.sourceLabel.textContent = 'CONNECTING...';
    startSSE();
  }
});

els.minimalBtn.addEventListener('click', () => {
  state.minimal = !state.minimal;
  els.app.classList.toggle('minimal', state.minimal);
  els.minimalBtn.setAttribute('aria-pressed', String(state.minimal));
});

els.mobileHudBtn.addEventListener('click', () => {
  const open = els.app.classList.toggle('mobile-hud-open');
  els.mobileHudBtn.setAttribute('aria-expanded', String(open));
});

els.inspClose.addEventListener('click', closeInspector);
els.inspOpenEditor.addEventListener('click', () => openInEditor(state.inspectorCwd));

els.pagePrev.addEventListener('click', () => {
  if (state.projectPage > 0) {
    state.projectPage--;
    if (state.snapshot) applySnapshot(state.snapshot);
  }
});
els.pageNext.addEventListener('click', () => {
  const maxP = Math.max(0, Math.ceil(state.allProjects.length / 4) - 1);
  if (state.projectPage < maxP) {
    state.projectPage++;
    if (state.snapshot) applySnapshot(state.snapshot);
  }
});

els.basinThumbs.querySelectorAll('.thumb-tile').forEach((btn) => {
  btn.addEventListener('click', () => focusPool(Number(btn.dataset.focus)));
});

document.querySelectorAll('#q-filters .qf-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.queueFilter = btn.dataset.qf;
    document.querySelectorAll('#q-filters .qf-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderQueue();
  });
});

els.pulseBtn.addEventListener('click', () => {
  state.shockwaveAge = 0.001;
  if (state.sourceMode === 'live') {
    fetchLiveOnce();
    showToast('SHOCKWAVE // SYNCING :4747');
  }
});

els.slFlux.addEventListener('input', () => {
  state.fluxScale = Number(els.slFlux.value);
  els.valFlux.textContent = (state.fluxScale * 5.0).toFixed(1);
});
els.slTension.addEventListener('input', () => {
  state.tensionScale = Number(els.slTension.value);
  els.valTension.textContent = (state.tensionScale * 4.0).toFixed(1);
});
els.slDisp.addEventListener('input', () => {
  state.dispScale = Number(els.slDisp.value);
  els.valDisp.textContent = (state.dispScale * 9.5).toFixed(1);
});

document.querySelectorAll('[data-trig]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const t = btn.dataset.trig;
    if (t === 'refresh') {
      state.shockwaveAge = 0.001;
      if (state.sourceMode === 'live') fetchLiveOnce();
      return;
    }
    if (t === 'reset') { resetCamera(); return; }
    if (state.sourceMode === 'live') {
      const sessions = state.snapshot?.sessions || [];
      if (t === 'fault' || t === 'lock') {
        const target = sessions.find((s) => s.hitlPending || s.status === 'waiting' || ALERT_STATUSES.has(s.status) || s.state === 'working');
        if (target) selectSession(target);
        else showToast('NO ACTIVE ALERTS OR BLOCKERS');
      } else if (t === 'surge') {
        state.fluxScale = state.fluxScale > 1.25 ? 1.0 : 1.45;
        els.slFlux.value = String(state.fluxScale);
        els.valFlux.textContent = (state.fluxScale * 5.0).toFixed(1);
        state.shockwaveAge = 0.001;
      } else if (t === 'prism') {
        const hi = sessions.find((s) => s.status === 'context' || (s.ctx?.used || 0) >= 150_000);
        if (hi) selectSession(hi);
        else showToast('NO HIGH-CONTEXT SESSIONS');
      } else if (t === 'calm') {
        resetCamera();
      }
      return;
    }
    // Demo triggers
    if (t === 'surge') { state.pools[1].state = 'active'; state.pools[1].spikes = 1.38; state.shockwaveAge = 0.001; }
    else if (t === 'prism') { state.drops[1].prism = 1.65; state.dispScale = 1.5; els.slDisp.value = '1.5'; els.valDisp.textContent = '14.3'; }
    else if (t === 'lock') { const n = state.drops[3].lock > 0.5 ? 0 : 1; state.drops[3].lock = n; state.pools[3].state = n ? 'lock' : 'idle'; }
    else if (t === 'fault') { const n = state.pools[2].fault > 0.5 ? 0 : 1.08; state.pools[2].fault = n; state.pools[2].state = n ? 'fault' : 'idle'; }
    else if (t === 'calm') { state.pools.forEach((p) => { p.state = 'idle'; p.spikes = 0; p.fault = 0; }); state.drops[3].lock = 0; state.shockwaveAge = 0.001; }
    renderBasinThumbs(1);
    renderQueue();
  });
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); state.shockwaveAge = 0.001; }
  else if (e.key === 'm' || e.key === 'M') els.minimalBtn.click();
  else if (e.key === 'r' || e.key === 'R') resetCamera();
  else if (e.key === 'Escape') closeInspector();
});

// --- SWISS ARCHITECTURAL DRAFTING OVERLAY + COMPASS ROSES + BARE CALLOUTS + OPTICAL LASER RETICLE ---
function drawCompass(ctx, x, y, r, alpha, darkInk) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = darkInk ? `rgba(22,25,30,${alpha})` : `rgba(235,240,248,${alpha})`;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 0.85;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const inner = i % 2 === 0 ? r * 0.22 : r * 0.55;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }
  ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('N', 0, -r - 3);
  ctx.fillText('S', 0, r + 9);
  ctx.fillText('W', -r - 6, 3);
  ctx.fillText('E', r + 6, 3);
  ctx.restore();
}

function drawOverlay(cam, t) {
  hudCtx.clearRect(0, 0, viewW, viewH);

  // 1. Delicate architectural Swiss drafting grid + registration '+' crosses
  const cell = Math.max(48, Math.round(viewW / 14));
  hudCtx.lineWidth = 0.65;
  for (let x = cell; x < viewW; x += cell) {
    hudCtx.strokeStyle = x < viewW * 0.48 ? 'rgba(20, 24, 30, 0.12)' : 'rgba(255, 255, 255, 0.08)';
    hudCtx.beginPath(); hudCtx.moveTo(x, 0); hudCtx.lineTo(x, viewH); hudCtx.stroke();
  }
  for (let y = cell; y < viewH; y += cell) {
    hudCtx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
    hudCtx.beginPath(); hudCtx.moveTo(0, y); hudCtx.lineTo(viewW, y); hudCtx.stroke();
  }
  for (let x = cell * 2; x < viewW; x += cell * 2) {
    for (let y = cell * 2; y < viewH; y += cell * 2) {
      hudCtx.strokeStyle = x < viewW * 0.48 && y < viewH * 0.52 ? 'rgba(25, 28, 34, 0.32)' : 'rgba(255, 255, 255, 0.24)';
      hudCtx.beginPath();
      hudCtx.moveTo(x - 4, y); hudCtx.lineTo(x + 4, y);
      hudCtx.moveTo(x, y - 4); hudCtx.lineTo(x, y + 4);
      hudCtx.stroke();
    }
  }

  // 2. Compass dials + micro telemetry + hexagonal radar + RUNNING badge
  if (viewW > 420) {
    drawCompass(hudCtx, 108, 128, 22, 0.30, true);
    drawCompass(hudCtx, 88, viewH - 86, 26, 0.34, false);

    hudCtx.fillStyle = 'rgba(28, 32, 38, 0.44)';
    hudCtx.font = '7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const metaL = [
      state.sourceMode === 'live' ? 'SSE :4747' : 'DEMO_SIM',
      `FLUX ${(74.2 * state.fluxScale).toFixed(1)}`,
      `TENS ${state.tensionScale.toFixed(2)}`,
      `PROJ ${state.allProjects.length || 4}X`,
      `SESS ${state.snapshot?.sessions?.length || 4}`,
    ];
    metaL.forEach((m, i) => hudCtx.fillText(m, 14, 178 + i * 16));
    hudCtx.fillStyle = 'rgba(215, 222, 234, 0.28)';
    hudCtx.fillText('CLICK BASIN OR DROPLET TO INSPECT · R RESET · M MINIMAL', 142, viewH - 18);

    const rx = viewW - 86, ry = viewH - 96, rr = 22;
    hudCtx.save();
    hudCtx.translate(rx, ry);
    hudCtx.strokeStyle = 'rgba(255,255,255,0.22)';
    hudCtx.lineWidth = 0.85;
    hudCtx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      if (i === 0) hudCtx.moveTo(px, py); else hudCtx.lineTo(px, py);
    }
    hudCtx.closePath(); hudCtx.stroke();
    hudCtx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const sc = 0.45 + 0.35 * Math.sin(t * 1.4 + i * 1.3);
      const px = Math.cos(a) * rr * sc, py = Math.sin(a) * rr * sc;
      if (i === 0) hudCtx.moveTo(px, py); else hudCtx.lineTo(px, py);
    }
    hudCtx.closePath();
    hudCtx.fillStyle = 'rgba(255,255,255,0.08)';
    hudCtx.fill();
    hudCtx.strokeStyle = 'rgba(255,255,255,0.5)';
    hudCtx.stroke();
    hudCtx.restore();

    const badgeText = state.sourceMode === 'live' ? (state.liveOnline ? 'LIVE SSE' : 'OFFLINE') : 'RUNNING';
    hudCtx.strokeStyle = state.liveOnline ? 'rgba(100,227,161,0.45)' : 'rgba(255,255,255,0.28)';
    hudCtx.fillStyle = 'rgba(15,16,20,0.68)';
    hudCtx.fillRect(viewW - 70, viewH - 36, 56, 16);
    hudCtx.strokeRect(viewW - 70, viewH - 36, 56, 16);
    hudCtx.fillStyle = state.liveOnline ? '#74e8ab' : 'rgba(230,234,242,0.82)';
    hudCtx.font = '8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    hudCtx.fillText(badgeText, viewW - 63, viewH - 25);
  }

  // 3. Surgical Glowing Optical Red Laser Reticle on any locked droplet (or Demo Drop #3)
  state.drops.forEach((d) => {
    if (d.lock <= 0.35) return;
    const pr = project3D(d.pos, cam);
    if (!pr) return;
    const pulse = 1.0 + 0.03 * Math.sin(t * 6.0);
    const r = Math.max(32, (205 / pr.z) * pulse);
    hudCtx.save();
    hudCtx.translate(pr.x, pr.y);

    const glow = hudCtx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.65);
    glow.addColorStop(0, 'rgba(255, 38, 52, 0.18)');
    glow.addColorStop(0.5, 'rgba(255, 38, 52, 0.06)');
    glow.addColorStop(1, 'rgba(255, 38, 52, 0)');
    hudCtx.fillStyle = glow;
    hudCtx.beginPath(); hudCtx.arc(0, 0, r * 1.65, 0, Math.PI * 2); hudCtx.fill();

    const beamLen = r * 3.35;
    const drawBeam = (x1, y1, x2, y2) => {
      const g = hudCtx.createLinearGradient(x1, y1, x2, y2);
      g.addColorStop(0, 'rgba(255, 45, 58, 0)');
      g.addColorStop(0.28, 'rgba(255, 45, 58, 0.85)');
      g.addColorStop(0.5, 'rgba(255, 232, 235, 0.99)');
      g.addColorStop(0.72, 'rgba(255, 45, 58, 0.85)');
      g.addColorStop(1, 'rgba(255, 45, 58, 0)');
      hudCtx.strokeStyle = g;
      hudCtx.lineWidth = 2.4;
      hudCtx.beginPath(); hudCtx.moveTo(x1, y1); hudCtx.lineTo(x2, y2); hudCtx.stroke();
      hudCtx.strokeStyle = 'rgba(255, 245, 246, 0.9)';
      hudCtx.lineWidth = 0.85;
      hudCtx.beginPath(); hudCtx.moveTo(x1 * 0.55, y1 * 0.55); hudCtx.lineTo(x2 * 0.55, y2 * 0.55); hudCtx.stroke();
    };
    drawBeam(-beamLen, 0, beamLen, 0);
    drawBeam(0, -beamLen, 0, beamLen);

    const drawCorners = (rad, arm, lw, color) => {
      hudCtx.strokeStyle = color;
      hudCtx.lineWidth = lw;
      for (const [sx, sy] of [[-1,-1], [1,-1], [1,1], [-1,1]]) {
        hudCtx.beginPath();
        hudCtx.moveTo(sx * rad, sy * (rad - arm));
        hudCtx.lineTo(sx * rad, sy * rad);
        hudCtx.lineTo(sx * (rad - arm), sy * rad);
        hudCtx.stroke();
      }
    };
    drawCorners(r, r * 0.34, 1.5, 'rgba(255, 62, 74, 0.95)');
    drawCorners(r * 0.82, r * 0.22, 1.0, 'rgba(255, 115, 124, 0.72)');
    hudCtx.restore();
  });

  // 4. Bare Architectural Typographic Callouts for the 4 Live Project Basins
  const callouts = [
    { idx: 0, anchor: [state.pools[0].pos[0] - 0.10, 0.02, state.pools[0].pos[2]], dx: -115, dy: -96, align: 'left',  darkInk: true },
    { idx: 1, anchor: [state.pools[1].pos[0] - 0.36, 0.04, state.pools[1].pos[2] + 0.25], dx: -125, dy: 96, align: 'left', darkInk: false },
    { idx: 2, anchor: [state.pools[2].pos[0] + 0.06, 0.08, state.pools[2].pos[2] - 0.06], dx: 98, dy: -118, align: 'right', darkInk: false },
    { idx: 3, anchor: [state.drops[3].pos[0] + 0.18, state.drops[3].pos[1] + 0.18, state.drops[3].pos[2]], dx: 74, dy: -88, align: 'right', darkInk: false },
  ];

  hudCtx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (const c of callouts) {
    const p = state.pools[c.idx];
    const pr = project3D(c.anchor, cam);
    if (!pr) continue;

    // On Pool 3 top-right callout, show Prism/Lock droplet session name if in Live mode and Pool 3 is standby
    let l1 = p.line1, l2 = p.line2;
    if (c.idx === 3 && state.sourceMode === 'live' && state.drops[3].session && state.drops[3].lock > 0.35) {
      l1 = `LOCK // ${state.drops[3].session.project.toUpperCase().slice(0, 12)}`;
      l2 = `${toolShort(state.drops[3].session.tool)} · APPROVAL REQ`;
    }

    const useDark = c.darkInk && (pr.x + c.dx < viewW * 0.45) && (pr.y + c.dy < viewH * 0.56);
    const ink = useDark ? 'rgba(18, 21, 27, 0.90)' : 'rgba(236, 240, 248, 0.92)';
    const lineCol = useDark ? 'rgba(22, 26, 34, 0.62)' : 'rgba(225, 232, 244, 0.58)';

    const maxW = Math.max(hudCtx.measureText(l1).width, hudCtx.measureText(l2).width);
    const elbowX = Math.max(18 + (c.align === 'left' ? maxW : 0), Math.min(viewW - 18 - (c.align === 'right' ? maxW : 0), pr.x + c.dx));
    const elbowY = Math.max(38, Math.min(viewH - 26, pr.y + c.dy));
    const endX = c.align === 'left' ? elbowX - maxW : elbowX + maxW;

    hudCtx.strokeStyle = lineCol;
    hudCtx.lineWidth = 0.9;
    hudCtx.beginPath();
    hudCtx.moveTo(pr.x, pr.y);
    hudCtx.lineTo(elbowX, elbowY);
    hudCtx.lineTo(endX, elbowY);
    hudCtx.stroke();

    hudCtx.fillStyle = state.selectedPool === c.idx ? '#6bdaf2' : ink;
    hudCtx.beginPath();
    hudCtx.arc(pr.x, pr.y, state.selectedPool === c.idx ? 3.5 : 2.2, 0, Math.PI * 2);
    hudCtx.fill();

    const textX = c.align === 'left' ? endX : elbowX + 4;
    hudCtx.fillStyle = ink;
    hudCtx.fillText(l1, textX, elbowY - 17);
    hudCtx.fillText(l2, textX, elbowY - 5);
  }
}

// --- LEFT & RIGHT HARDWARE RACK LIVE CANVASES ---
function drawRackWidgets(t) {
  if (state.minimal) return;

  const workingFactor = state.sourceMode === 'live' && state.snapshot
    ? Math.min(1.5, 0.45 + state.snapshot.sessions.filter((s) => s.state === 'working').length * 0.35)
    : 1.0;

  // 1. Left High-Freq Waveform
  {
    const ctx = fluxCtx, w = els.scopeFlux.width, h = els.scopeFlux.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(218, 224, 236, 0.85)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const env = 0.2 + 0.8 * Math.pow(Math.sin(nx * Math.PI * 2.0 + t * 0.7), 2);
      const y = h / 2 + Math.sin(x * 0.95 + t * 14.0) * Math.cos(x * 0.23 - t * 4.2) * (h * 0.34) * env * state.fluxScale * workingFactor;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // 2. Left Filled Spectral Area Chart (driven by rolling live load history!)
  {
    const ctx = areaCtx, w = els.chartArea.width, h = els.chartArea.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let x = 24; x < w; x += 28) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    ctx.beginPath();
    ctx.moveTo(0, h);
    state.pulseHistory.forEach((v, i) => {
      const px = (i / (state.pulseHistory.length - 1)) * w;
      const py = h * (1.0 - Math.min(0.92, Math.max(0.08, v + 0.04 * Math.sin(t * 1.4 + i))));
      ctx.lineTo(px, py);
    });
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = 'rgba(180, 188, 204, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(215, 222, 234, 0.72)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 3. Left Dual-Axis Line Graph
  {
    const ctx = linesCtx, w = els.chartLines.width, h = els.chartLines.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    for (let y = 14; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(225,230,240,0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const px = (i / 15) * w;
      const py = h * (0.55 + 0.28 * Math.sin(i * 0.75 + t * 1.5) * Math.cos(i * 0.35) * workingFactor * 0.85);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // 4. Right Diagnostic Telemetry 7x6 Coordinate Matrix plotting live basins!
  {
    const ctx = matCtx, w = els.matrixCanvas.width, h = els.matrixCanvas.height;
    ctx.clearRect(0, 0, w, h);
    const padL = 16, padT = 16, gw = w - 22, gh = h - 22;
    const cols = 7, rows = 6;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 0.7;
    for (let i = 0; i <= cols; i++) { const x = padL + (i / cols) * gw; ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + gh); ctx.stroke(); }
    for (let j = 0; j <= rows; j++) { const y = padT + (j / rows) * gh; ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + gw, y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL + gw, padT + gh); ctx.moveTo(padL + gw, padT); ctx.lineTo(padL, padT + gh); ctx.stroke();
    ctx.fillStyle = 'rgba(180,188,200,0.72)';
    ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
    'ABCDEFG'.split('').forEach((ch, i) => ctx.fillText(ch, padL + ((i + 0.35) / cols) * gw, 11));

    // Plot the 4 real project basins on the spatial matrix
    const cx = padL + gw * 0.5, cy = padT + gh * 0.5;
    state.pools.forEach((p, idx) => {
      const bx = cx + p.pos[0] * 32;
      const by = cy + p.pos[2] * 24;
      ctx.fillStyle = p.state === 'fault' || p.state === 'lock' ? '#ff3b47' : p.state === 'active' ? '#6bdaf2' : p.state === 'prism' ? '#e8b343' : '#9ea5b3';
      ctx.beginPath(); ctx.arc(bx, by, state.selectedPool === idx ? 4.2 : 2.8, 0, Math.PI * 2); ctx.fill();
    });

    const tx = cx + (state.selectedPool >= 0 ? state.pools[state.selectedPool].pos[0] * 32 : 0);
    const ty = cy + (state.selectedPool >= 0 ? state.pools[state.selectedPool].pos[2] * 24 : 0);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(tx - 8, ty - 8, 16, 16);
  }

  // 5. Right Dual Harmonic Scope
  {
    const ctx = rightScopeCtx, w = els.scopeRight.width, h = els.scopeRight.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(220,226,236,0.82)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < w; x += 2) {
      const y = h / 2 + Math.sin(x * 0.08 + t * 2.4) * 10 + Math.cos(x * 0.19 - t * 3.1) * 4;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // 6. Right 3-Layer Neural Topology Graph (Harnesses -> 4 Basins -> Live States!)
  {
    const ctx = neuralCtx, w = els.neuralCanvas.width, h = els.neuralCanvas.height;
    ctx.clearRect(0, 0, w, h);
    const layers = [
      [[24, 12], [24, 24], [24, 36], [24, 48]],
      [[96, 12], [96, 24], [96, 36], [96, 48]],
      [[168, 16], [168, 30], [168, 44]],
    ];
    ctx.lineWidth = 0.7;
    for (let l = 0; l < 2; l++) {
      for (const a of layers[l]) {
        for (const b of layers[l + 1]) {
          ctx.strokeStyle = 'rgba(200, 210, 224, 0.20)';
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
      }
    }
    const harnesses = state.snapshot?.harnesses || [];
    layers.forEach((lay, li) => {
      lay.forEach(([x, y], ni) => {
        let lit = Math.sin(t * 2.4 + li * 1.9 + ni * 1.1) > 0.35;
        let col = '#e9edf5';
        if (state.sourceMode === 'live' && state.snapshot) {
          if (li === 0 && harnesses[ni]) lit = harnesses[ni].active;
          if (li === 1 && state.pools[ni]) {
            lit = state.pools[ni].state !== 'idle';
            if (state.pools[ni].state === 'fault' || state.pools[ni].state === 'lock') col = '#ff3b47';
            else if (state.pools[ni].state === 'active') col = '#6bdaf2';
          }
        }
        ctx.fillStyle = lit ? col : '#4f5563';
        ctx.beginPath(); ctx.arc(x, y, lit ? 2.9 : 2.1, 0, Math.PI * 2); ctx.fill();
      });
    });
  }
}

// --- MAIN RENDER LOOP ---
let lastNow = performance.now();
let simTime = 0;
let fpsAcc = 0, fpsFrames = 0;

function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { lastNow = now; return; }
  const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  simTime += dt * (state.reducedMotion ? 0.12 : 1.0);
  if (state.shockwaveAge < 3.0) state.shockwaveAge += dt;

  const kCam = 1 - Math.exp(-7.5 * dt);
  state.cam.az += (state.cam.tAz - state.cam.az) * kCam;
  state.cam.el += (state.cam.tEl - state.cam.el) * kCam;
  state.cam.dist += (state.cam.tDist - state.cam.dist) * kCam;
  for (let i = 0; i < 3; i++) state.cam.target[i] += (state.cam.tTarget[i] - state.cam.target[i]) * kCam;

  const kPool = 1 - Math.exp(-4.5 * dt);
  const poolUniform = new Float32Array(16);
  for (let i = 0; i < 4; i++) {
    const p = state.pools[i];
    p.curSpikes += (p.spikes * state.fluxScale - p.curSpikes) * kPool;
    p.curFault += (p.fault - p.curFault) * kPool;
    p.curRipple += (p.ripple - p.curRipple) * kPool;
    poolUniform[i * 4 + 0] = p.curSpikes;
    poolUniform[i * 4 + 1] = p.curFault;
    poolUniform[i * 4 + 2] = p.curRipple;
    poolUniform[i * 4 + 3] = 0.0;
  }

  const dropUniform = new Float32Array(20);
  const metaUniform = new Float32Array(10);
  for (let i = 0; i < 5; i++) {
    const d = state.drops[i];
    const bob = Math.sin(simTime * 1.1 + d.phase) * 0.032;
    const sway = Math.cos(simTime * 0.75 + d.phase) * 0.022;
    d.pos[0] = d.base[0] + sway;
    d.pos[1] = d.base[1] + bob;
    d.pos[2] = d.base[2] + Math.sin(simTime * 0.65 + d.phase) * 0.018;
    dropUniform[i * 4 + 0] = d.pos[0];
    dropUniform[i * 4 + 1] = d.pos[1];
    dropUniform[i * 4 + 2] = d.pos[2];
    dropUniform[i * 4 + 3] = d.r;
    metaUniform[i * 2 + 0] = d.prism;
    metaUniform[i * 2 + 1] = d.lock;
  }

  const cam = getCamVectors();
  gl.uniform2f(loc.res, els.glCanvas.width, els.glCanvas.height);
  gl.uniform1f(loc.time, simTime);
  gl.uniform3fv(loc.camPos, cam.pos);
  gl.uniform3fv(loc.camTarget, state.cam.target);
  gl.uniform1f(loc.fov, state.fov);
  gl.uniform4fv(loc.poolState, poolUniform);
  gl.uniform4fv(loc.drops, dropUniform);
  gl.uniform2fv(loc.dropMeta, metaUniform);
  gl.uniform4f(loc.params, state.tensionScale, state.dispScale, state.shockwaveAge, state.selectedPool);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  drawOverlay(cam, simTime);
  drawRackWidgets(simTime);

  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.45) {
    state.fps = Math.round(fpsFrames / fpsAcc);
    els.fpsReadout.textContent = `${state.fps} FPS`;
    els.statTension.textContent = `${(74.2 * state.tensionScale).toFixed(1)} mN/m`;
    const azDeg = ((Math.round((state.cam.az * 180) / Math.PI) % 360) + 360) % 360;
    els.camAz.textContent = `${String(azDeg).padStart(3, '0')}°`;
    const totalDirty = state.allProjects.reduce((acc, p) => acc + (p.git?.dirty || 0), 0);
    const workingCount = state.snapshot?.sessions?.filter((s) => s.state === 'working').length || 0;
    els.coordTable.innerHTML =
      `<div><span>AZIMUTH:</span><span>${state.cam.az.toFixed(4)}</span><span>WK:</span><span>${String(workingCount).padStart(2, '0')}</span></div>` +
      `<div><span>ELEVATN:</span><span>${state.cam.el.toFixed(4)}</span><span>PJ:</span><span>${String(state.allProjects.length || 4).padStart(2, '0')}</span></div>` +
      `<div><span>DISTANC:</span><span>${state.cam.dist.toFixed(4)}</span><span>GT:</span><span>${String(totalDirty).padStart(2, '0')}</span></div>` +
      `<div><span>TENSION:</span><span>${(74.2 * state.tensionScale).toFixed(2)}</span><span>CL:</span><span>${String(state.snapshot?.claims?.length || 0).padStart(2, '0')}</span></div>`;
    fpsAcc = 0; fpsFrames = 0;
  }
  els.clock.textContent = `${new Date().toISOString().slice(11, 23)} UTC`;
}

// Boot into LIVE :4747 SSE (or Studio Demo if ?demo=1)
if (startDemo) enterDemoMode();
else startSSE();

requestAnimationFrame(frame);
