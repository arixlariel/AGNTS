// Rutas de las dos vistas, iguales en el servidor web (server.mjs) y en la vista embebida (mcp.mjs).
import { searchActivity } from './activity.mjs';
import { release } from './claims.mjs';
import { openInEditor, openPlan } from './editor.mjs';
import { createFolders } from './folders.mjs';
import { patchLayout, readLayout } from './layout.mjs';
import { sessionDetail } from './sessions.mjs';
import { flowOf, footprintsOf } from './sheets.mjs';
import { usageBook } from './snapshot.mjs';
import { HOUR, isVirtualCwd, pathKey } from './util.mjs';

export class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }

/** Lo de las últimas 24 horas de las conversaciones más recientes, en orden. */
function recentHistory(sessions, now = Date.now()) {
  const since = now - 24 * HOUR, events = [];
  for (const s of sessions.filter((x) => x.lastActive >= since).slice(0, 150)) {
    for (const e of sessionDetail(s.id, s).events) if (e.t >= since && e.text) events.push({ id: s.id, t: e.t, kind: e.kind, text: e.text });
  }
  return events.sort((a, b) => a.t - b.t).slice(-3000);
}

export function createApi({ dir, config, getState, getFocus = () => null, onChange = () => {} }) {
  const folders = createFolders(dir);
  const settings = (c) => ({ ...c, opens: openPlan('', c.editor).name });
  const routes = {
    '/api/state': { GET: () => getState() || (() => { throw new ApiError(503, 'sin datos todavía'); })() },
    '/api/focus': { GET: () => ({ focus: getFocus() }) },
    '/api/session': { GET: ({ id }) => {
      if (!id) throw new ApiError(400, 'falta id');
      return sessionDetail(id, getState().sessions.find((s) => s.id === id));
    } },
    '/api/activity': { GET: ({ q = '' }) => ({ q: q.slice(0, 200), hits: searchActivity(getState().sessions, q.slice(0, 200)) }) },
    '/api/history': { GET: () => ({ events: recentHistory(getState().sessions) }) },
    '/api/flow': { GET: () => ({ rows: flowOf(getState().sessions, usageBook) }) },
    '/api/footprints': { GET: () => ({ projects: footprintsOf(getState().sessions) }) },
    '/api/config': { GET: () => settings(config.get()), POST: (_, body) => { const c = config.set(body); onChange(); return settings(c); } },
    '/api/layout': { GET: () => readLayout(dir), PATCH: (_, body) => {
      const n = patchLayout(dir, body);
      if (n === null) throw new ApiError(400, 'formato no válido');
      return { ok: true, n };
    } },
    '/api/claims/release': { POST: (_, body) => {
      const out = release(dir, body);
      if (!out.ok) throw new ApiError(400, out.error);
      onChange();
      return out;
    } },
    '/api/open-editor': { POST: (_, { cwd = '', file = '' }) => {
      // solo carpetas que ya se ven en el lienzo
      if (!cwd || isVirtualCwd(cwd) || !getState().sessions.some((s) => s.cwd && pathKey(s.cwd) === pathKey(cwd))) throw new ApiError(403, 'esa carpeta no es de ningún agente del lienzo');
      const out = openInEditor(String(cwd), config.get().editor, folders.now(String(file))); // el archivo se apuntó con la ruta que tenía entonces
      if (!out.ok) throw new ApiError(400, out.error);
      return out;
    } },
  };

  /** { status, data } */
  return function api({ route, method = 'GET', body = null }) {
    try {
      const url = new URL(String(route), 'http://x'), found = Object.hasOwn(routes, url.pathname) && routes[url.pathname];
      if (!found) throw new ApiError(404, 'no existe');
      if (!Object.hasOwn(found, method)) throw new ApiError(405, 'método no permitido');
      return { status: 200, data: found[method](Object.fromEntries(url.searchParams), body && typeof body === 'object' ? body : {}) };
    } catch (e) {
      if (!(e instanceof ApiError) && e.code !== 'ERR_INVALID_URL') console.error(route, e);
      return { status: e.status || (e.code === 'ERR_INVALID_URL' ? 400 : 500), data: { error: e instanceof ApiError ? e.message : 'no se pudo completar' } };
    }
  };
}
