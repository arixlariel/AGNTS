// Despachador de API compartido entre el servidor HTTP (server.mjs) y el puente MCP (mcp.mjs).
import { createActivityIndex } from './activity.mjs';
import { readSessionDetail } from './collectors.mjs';
import { openInEditor } from './editor.mjs';
import { readLayout, writeLayout } from './layout.mjs';
import { releaseClaim } from './office.mjs';
import { pathKey, isVirtualCwd } from './util.mjs';

export function createApiDispatcher({ root, config, getState, getFocus = () => null, onMutate = () => {} }) {
  const activity = createActivityIndex();
  return function dispatch({ route, method = 'GET', body = null }) {
    const post = method === 'POST' || method === 'PUT';
    const u = new URL(String(route || ''), 'http://x');

    if (u.pathname === '/api/state') return { status: 200, data: getState() };
    if (u.pathname === '/api/focus') return { status: 200, data: { focus: getFocus() } };
    if (u.pathname === '/api/session') {
      const id = u.searchParams.get('id') || '';
      if (!id) return { status: 400, data: { error: 'falta id' } };
      const snap = getState();
      const found = (snap?.sessions || []).find((s) => s.id === id) || null;
      return { status: 200, data: readSessionDetail(id, found) };
    }
    if (u.pathname === '/api/activity') { // asíncrona: la primera búsqueda lee 24 h de registros
      const q = (u.searchParams.get('q') || '').slice(0, 200);
      return activity.search(getState()?.sessions || [], q).then((hits) => ({ status: 200, data: { q, hits } }));
    }
    if (u.pathname === '/api/config') {
      if (method === 'GET') return { status: 200, data: { ...config.get(), platform: process.platform } };
      if (post) {
        const next = config.set(body || {});
        onMutate();
        return { status: 200, data: { ...next, platform: process.platform } };
      }
      return { status: 405, data: { error: 'método no permitido' } };
    }
    if (u.pathname === '/api/open-editor') {
      if (!post) return { status: 405, data: { error: 'método no permitido' } };
      const target = String(body?.cwd || '').trim();
      if (!target || isVirtualCwd(target)) return { status: 400, data: { error: 'ruta no válida' } };
      const snap = getState();
      const allowed = (snap?.sessions || []).some((s) => s.cwd && !isVirtualCwd(s.cwd) && pathKey(s.cwd) === pathKey(target));
      if (!allowed) return { status: 403, data: { error: 'carpeta no pertenece a una sesión activa' } };
      const r = openInEditor(target, body?.editor || config.get().editor, typeof body?.file === 'string' ? body.file : '');
      return { status: r.ok ? 200 : 400, data: r };
    }
    if (u.pathname === '/api/claims/release') {
      if (!post) return { status: 405, data: { error: 'método no permitido' } };
      const out = releaseClaim(root, { id: body?.id, agent: body?.agent, cwd: body?.cwd, project: body?.project, scope: body?.scope });
      if (out.ok) onMutate();
      return { status: out.ok ? 200 : 400, data: out };
    }
    if (u.pathname === '/api/layout') {
      if (method === 'GET') return { status: 200, data: readLayout(root) };
      if (post) {
        const n = writeLayout(root, body);
        return n === null ? { status: 400, data: { error: 'formato no válido' } } : { status: 200, data: { ok: true, n } };
      }
      return { status: 405, data: { error: 'método no permitido' } };
    }
    return { status: 404, data: { error: 'no existe' } };
  };
}
