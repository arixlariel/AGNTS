// Where snapshots come from: the Agent Canvas bridge (SSE) or the built-in demo simulator. Plus opening the editor.
import { t } from './i18n.js';
import { state, ingest, emit, toast, select } from './store.js';
import { setContextWarn } from './status.js';
import { createDemo } from './demo.js';
import { searchEvents } from './search.js';

let es = null, timer = null, demo = null;

function stop() {
  es?.close(); es = null;
  clearTimeout(timer);
  demo?.stop(); demo = null;
}

async function refresh() {
  if (state.mode !== 'live') return;
  try {
    const r = await fetch('/api/state', { cache: 'no-store' });
    const data = await r.json();
    if (!r.ok || data.offline) throw new Error(data.reason || 'offline');
    if (state.mode === 'live') ingest(data);
  } catch {
    if (es?.readyState === 1) return; // the stream is fine: one failed request says nothing
    state.online = false;
    emit('change', state);
  }
}

export function setMode(mode) {
  stop();
  state.mode = mode;
  state.snapshot = null;
  state.online = false;
  select(null);
  ingest({ sessions: [] });
  state.snapshot = null;
  state.online = false;
  emit('mode', mode);
  if (mode === 'demo') {
    demo = createDemo(ingest);
    return;
  }
  fetch('/api/config').then((r) => r.json()).then((c) => setContextWarn(c.contextWarnTokens)).catch(() => {});
  const connect = () => {
    refresh();
    es = new EventSource('/events');
    es.onmessage = (ev) => { try { ingest(JSON.parse(ev.data)); } catch { /* malformed frame */ } };
    es.onerror = () => {
      es.close();
      state.online = false;
      emit('change', state);
      timer = setTimeout(connect, 3500);
    };
  };
  connect();
}

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-monolith-ui': '1' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  // Agent Canvas words its errors in Spanish: say what happened from the status instead
  if (!r.ok) throw new Error({ 403: t('that folder is not on the canvas', 'esa carpeta no está en el canvas'), 404: t('the request is no longer pending', 'la petición ya no está pendiente'), 502: t('Agent Canvas is not answering', 'Agent Canvas no responde') }[r.status] || `error ${r.status}`);
  return j;
}

export async function openEditor(cwd) {
  if (state.mode === 'demo') { toast(t('DEMO MODE: NO EDITOR', 'EN LA DEMO NO SE ABRE EL EDITOR')); return; }
  try { const j = await post('/api/open-editor', { cwd }); toast(t('OPENED IN ', 'ABIERTO EN ') + String(j.editor || 'editor').toUpperCase()); }
  catch (e) { toast(t(`EDITOR ERROR: ${e.message}`, `ERROR DEL EDITOR: ${e.message}`)); }
}

/** The last 24 hours of every agent's activity, or null if it cannot be read now. */
export async function fetchHistory() {
  try { const r = await fetch('/api/history', { cache: 'no-store' }); return r.ok ? (await r.json()).events : null; }
  catch { return null; }
}

export async function sessionDetail(id) {
  if (state.mode !== 'live') return null;
  try { const r = await fetch(`/api/session?id=${encodeURIComponent(id)}`, { cache: 'no-store' }); return r.ok ? await r.json() : null; } // { events, files }
  catch { return null; }
}

/** What matches `q` in the last 24 hours of each agent's activity, or null if it cannot be searched now. */
export async function searchActivity(q) {
  if (state.mode === 'demo') return searchEvents(state.sessions, q);
  try { const r = await fetch(`/api/activity?q=${encodeURIComponent(q)}`, { cache: 'no-store' }); return r.ok ? (await r.json()).hits || {} : null; }
  catch { return null; }
}

/** Where Agent Canvas has each project and agent on its map (read only), or null. */
export async function fetchLayout() {
  try { const r = await fetch('/api/layout', { cache: 'no-store' }); return r.ok ? await r.json() : null; }
  catch { return null; }
}
