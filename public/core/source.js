// Where snapshots come from: the Agent Canvas bridge (SSE) or the built-in demo simulator. Plus the write actions.
import { state, ingest, emit, toast, select } from './store.js';
import { createDemo } from './demo.js';

let es = null, timer = null, demo = null;

function stop() {
  es?.close(); es = null;
  clearTimeout(timer);
  demo?.stop(); demo = null;
}

export async function refresh() {
  if (state.mode !== 'live') return;
  try {
    const r = await fetch('/api/state', { cache: 'no-store' });
    const data = await r.json();
    if (!r.ok || data.offline) throw new Error(data.reason || 'offline');
    if (state.mode === 'live') ingest(data);
  } catch {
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
  if (!r.ok) throw new Error(j.error || j.reason || String(r.status));
  return j;
}

export async function resolveHitl(id, decision) {
  if (state.mode === 'demo') { demo?.resolve(id, decision); return; }
  try { await post('/api/hitl/resolve', { id, decision }); toast(`HITL ${decision.toUpperCase()} SENT`); refresh(); }
  catch (e) { toast(`HITL FAILED: ${e.message}`); }
}

export async function openEditor(cwd) {
  if (state.mode === 'demo') { toast('DEMO MODE: NO EDITOR'); return; }
  try { const j = await post('/api/open-editor', { cwd }); toast(`OPENED IN ${String(j.editor || 'editor').toUpperCase()}`); }
  catch (e) { toast(`EDITOR ERROR: ${e.message}`); }
}

export async function sessionDetail(id) {
  if (state.mode !== 'live') return null;
  try { const r = await fetch(`/api/session?id=${encodeURIComponent(id)}`, { cache: 'no-store' }); return r.ok ? await r.json() : null; } // { events, files }
  catch { return null; }
}
