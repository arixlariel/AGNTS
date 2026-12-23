// Where snapshots come from: Agent Canvas through this server (stream), or the demo. Plus the few things asked of it.
import { DEFAULT_CONTEXT_WARN_TOKENS } from '../../../shared/status.js';
import { demoSnapshot } from './demo.js';

export const config = { contextWarnTokens: DEFAULT_CONTEXT_WARN_TOKENS };
const json = async (url, init) => {
  const r = await fetch(url, { cache: 'no-store', ...init }), data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error || `HTTP ${r.status}`), { status: r.status });
  return data;
};

/** Calls `onData(snapshot)` on every change and `onLink(false)` when the backend has been gone for a moment. */
export function connect({ demo, onData, onLink }) {
  if (demo) { onData(demoSnapshot()); return; }
  let es, lost;
  const heard = (data) => { clearTimeout(lost); lost = null; onLink(true); onData(data); };
  const open = () => {
    json('/api/config').then((c) => Object.assign(config, c)).catch(() => {});
    es = new EventSource('/events');
    es.onmessage = (e) => { try { heard(JSON.parse(e.data)); } catch { /* broken frame */ } };
    // a restart of the backend is not worth a warning; a few seconds of silence are
    es.onerror = () => { es.close(); lost ||= setTimeout(() => onLink(false), 4000); setTimeout(open, 1500); };
  };
  open();
}

export const sessionDetail = (id) => json(`/api/session?id=${encodeURIComponent(id)}`);
export const searchActivity = (q) => json(`/api/activity?q=${encodeURIComponent(q)}`).then((r) => r.hits || {});
const post = (url, body) => json(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-canvas': '1' }, body: JSON.stringify(body) });
export const openEditor = (cwd) => post('/api/open-editor', { cwd });
export const releaseClaim = (id) => post('/api/claims/release', { id });
