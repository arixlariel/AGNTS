#!/usr/bin/env node
// Agent Canvas dentro del chat: servidor MCP (stdio) con una vista "MCP App". Sin dependencias y sin puertos.
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createConfig } from './lib/config.mjs';
import { createSnapshot } from './lib/snapshot.mjs';
import { createApiDispatcher } from './lib/api.mjs';
import { matchProjectFocus } from './lib/projects.mjs';
import { buildView } from './lib/view.mjs';
import { buildOfficeStatus, buildProjectBrief, buildSessionHandoff, readClaims, formatClaimPublic, upsertClaim, releaseClaim } from './lib/office.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WITH_OFFICE = process.argv.includes('--with-office');
const config = createConfig(ROOT);
const rawSnapshot = createSnapshot({ root: ROOT, config, forceDemo: process.argv.includes('--demo') });
let snapCache = null, snapAt = 0;
function snapshot(force = false) {
  const now = Date.now();
  if (!force && snapCache && now - snapAt < 1200) return snapCache;
  snapCache = rawSnapshot();
  snapAt = now;
  return snapCache;
}
const URI = 'ui://agent-canvas/canvas.html', MIME = 'text/html;profile=mcp-app';
const UI = { ui: { resourceUri: URI }, 'ui/resourceUri': URI, 'openai/outputTemplate': URI };
const focusSchema = {
  type: 'object',
  properties: {
    project: { type: 'string', description: 'Nombre o ruta del proyecto cuyo cluster enfocar al abrir el lienzo.' },
    cwd: { type: 'string', description: 'Ruta del directorio de trabajo del proyecto a enfocar.' },
  },
  additionalProperties: false,
};
let lastFocus = null;

const UI_TOOLS = [
  { name: 'show_canvas', title: 'Ver Agent Canvas', description: 'Muestra dentro del chat el lienzo de Agent Canvas con las sesiones de Claude Code, Codex y Antigravity. Úsala cuando pidan ver el lienzo o sus sesiones.', inputSchema: focusSchema, annotations: { readOnlyHint: true }, _meta: UI },
  { name: 'open_canvas', title: 'Agent Canvas', description: 'Abre Agent Canvas en el panel lateral o a página completa (anfitriones que lo permiten).', inputSchema: focusSchema, annotations: { readOnlyHint: true },
    _meta: { ...UI, 'com.google.antigravity/ui': { entrypoints: [{ type: 'aux_pane', title: 'Agent Canvas' }, { type: 'global', title: 'Agent Canvas' }] } } },
  { name: 'canvas_api', description: 'Uso interno de la vista de Agent Canvas (datos, ajustes y disposición). No la llames directamente.',
    inputSchema: { type: 'object', properties: { route: { type: 'string' }, method: { type: 'string' }, body: { type: ['object', 'null'] } }, required: ['route'] },
    _meta: { ui: { visibility: ['app'] }, 'openai/widgetAccessible': true } },
];

const OFFICE_TOOLS = [
  {
    name: 'office_status',
    title: 'Estado global de la oficina',
    description: 'Devuelve el mapa vivo de la oficina de agentes: harnesses activos (cuotas, caché, sesiones), proyectos con estado Git, alertas (bucles, colisiones, errores, HITL) y reservas activas (claims). Úsala para coordinarte con otros agentes sin leer logs a mano.',
    inputSchema: {
      type: 'object',
      properties: {
        tool: { type: 'string', enum: ['claude', 'codex', 'antigravity', 'local'], description: 'Filtrar por harness.' },
        project: { type: 'string', description: 'Filtrar por nombre o ruta de proyecto.' },
        onlyActive: { type: 'boolean', description: 'Si es true, incluye solo sesiones trabajando o con alertas.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'project_brief',
    title: 'Ficha de proyecto',
    description: 'Devuelve el estado detallado de un proyecto: sesiones activas e idle, jerarquía padre/subagente, estado Git, alertas, archivos tocados recientemente y reservas (claims) activas.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Nombre del proyecto.' },
        cwd: { type: 'string', description: 'Ruta absoluta del directorio de trabajo.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'session_handoff',
    title: 'Relevo de sesión (handoff)',
    description: 'Genera un paquete estructurado de relevo para continuar el trabajo de una sesión (propia o de otro harness): metadatos, contexto/caché, Git, jerarquía, archivos tocados y timeline de últimos eventos.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID exacto de la sesión (opcional si se indica project o cwd).' },
        project: { type: 'string', description: 'Nombre del proyecto (toma la sesión más reciente si falta id).' },
        cwd: { type: 'string', description: 'Ruta del proyecto (toma la sesión más reciente si falta id).' },
        limit: { type: 'number', description: 'Máximo de eventos recientes en el timeline (1..100, por defecto 25).' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'office_claim',
    title: 'Reservar o liberar zona de trabajo',
    description: 'Coordina agentes en paralelo con reservas efímeras visibles en Agent Canvas (con TTL automático). Permite reservar (claim), liberar (release) o listar (list) archivos/carpetas/módulos y avisa de conflictos con otros agentes.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['claim', 'release', 'list'], description: 'Acción a realizar (por defecto claim).' },
        id: { type: 'string', description: 'ID de reserva a liberar (solo para release).' },
        agent: { type: 'string', description: 'Nombre o identificador del agente (ej. claude-auth, codex-ui).' },
        project: { type: 'string', description: 'Nombre del proyecto.' },
        cwd: { type: 'string', description: 'Ruta absoluta del proyecto.' },
        scope: { type: 'string', description: 'Archivo, carpeta o módulo reservado (por defecto *, todo el proyecto).' },
        note: { type: 'string', description: 'Breve descripción de qué estás haciendo.' },
        ttlMin: { type: 'number', description: 'Duración en minutos antes de expirar automáticamente (1..240, por defecto 30).' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false },
  },
];

const TOOLS = WITH_OFFICE ? [...UI_TOOLS, ...OFFICE_TOOLS] : UI_TOOLS;

const api = createApiDispatcher({
  root: ROOT,
  config,
  getState: () => snapshot(),
  getFocus: () => lastFocus,
  onMutate: () => { snapCache = null; },
});

async function handle(method, params = {}) {
  switch (method) {
    case 'initialize': return { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'agent-canvas', version: '1.0.0' } };
    case 'ping': return {};
    case 'tools/list': return { tools: TOOLS };
    case 'resources/list': return { resources: [{ uri: URI, name: 'Agent Canvas', mimeType: MIME }] };
    case 'resources/templates/list': return { resourceTemplates: [] };
    case 'resources/read':
      if (params.uri !== URI) throw Object.assign(new Error('recurso desconocido'), { code: -32002 });
      return { contents: [{ uri: URI, mimeType: MIME, text: buildView(path.join(ROOT, 'public')), _meta: { ui: { prefersBorder: true } } }] };
    case 'tools/call': {
      if (params.name === 'canvas_api') { const out = await api(params.arguments || {}); return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out }; }
      if (params.name === 'show_canvas' || params.name === 'open_canvas') {
        const s = snapshot(), projects = new Set(s.sessions.map((x) => x.project).filter(Boolean));
        const hint = params.arguments && (params.arguments.project || params.arguments.cwd || params.arguments.workspace || '');
        const focus = matchProjectFocus(s.sessions, hint);
        lastFocus = focus;
        return {
          content: [{ type: 'text', text: `Agent Canvas: ${s.sessions.length} sesiones en ${projects.size} proyectos. Si no ves el lienzo, este programa no dibuja vistas: usa la página (node server.mjs).` }],
          structuredContent: { focus },
        };
      }
      if (WITH_OFFICE && params.name === 'office_status') {
        const out = buildOfficeStatus(snapshot(), params.arguments || {});
        return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out };
      }
      if (WITH_OFFICE && params.name === 'project_brief') {
        const out = buildProjectBrief(snapshot(), params.arguments || {});
        return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out };
      }
      if (WITH_OFFICE && params.name === 'session_handoff') {
        const out = buildSessionHandoff(snapshot(), params.arguments || {});
        return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out };
      }
      if (WITH_OFFICE && params.name === 'office_claim') {
        const a = params.arguments || {};
        const action = a.action || 'claim';
        let out;
        if (action === 'list') {
          const now = Date.now();
          out = { ok: true, claims: readClaims(ROOT, now).map((c) => formatClaimPublic(c, now)) };
        } else if (action === 'release') {
          out = releaseClaim(ROOT, a);
        } else {
          out = upsertClaim(ROOT, a);
        }
        return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out };
      }
      throw Object.assign(new Error('herramienta desconocida'), { code: -32602 });
    }
    default: throw Object.assign(new Error('método no soportado'), { code: -32601 });
  }
}

const reply = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined || !m.method) return; // notificaciones y respuestas
  try { reply({ id: m.id, result: await handle(m.method, m.params) }); } catch (e) { reply({ id: m.id, error: { code: e.code || -32603, message: String(e.message || e) } }); }
});
process.stdin.on('end', () => process.exit(0));
