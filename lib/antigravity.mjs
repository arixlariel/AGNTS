// Antigravity: índice de conversaciones y, de cada una, su propia base de datos SQLite con mensajes protobuf.
// El formato no está documentado: se lee con cuidado y, si algo no cuadra, queda lo que dice el índice.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { asks, event, toolEvent } from './events.mjs';
import { newBook, trimBook } from './logs.mjs';
import { DAY, HOME, MIN, base, clip, fromFileUri, isProjectDir, stat } from './util.mjs';

let DatabaseSync = null;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* sin SQLite no hay Antigravity */ }

export function antigravityDbs({ home = HOME, env = process.env } = {}) {
  const homes = [...new Set([env.GEMINI_HOME, path.join(home, '.gemini')].filter(Boolean))];
  return homes.flatMap((h) => ['antigravity', 'antigravity-cli', 'antigravity-ide'].map((d) => path.join(h, d, 'conversation_summaries.db'))).filter(stat);
}

/** Consulta una base sin modificar nada de la carpeta de Antigravity. */
function query(file, fn) {
  let db;
  // con escrituras pendientes hay que abrirla del modo normal; cerrada, «immutable» evita que SQLite cree archivos al lado
  if (!stat(`${file}-wal`)?.size) { try { db = new DatabaseSync(new URL(`${pathToFileURL(file).href}?immutable=1`), { readOnly: true }); } catch { /* Node anterior a 22.15 */ } }
  db ??= new DatabaseSync(file, { readOnly: true });
  try { return fn(db); } finally { db.close(); }
}
const sigOf = (file) => ['', '-wal'].map((s) => { const st = stat(file + s); return st ? `${st.mtimeMs}:${st.size}` : '-'; }).join('|');

/* ───────── protobuf ───────── */
/** Primer nivel de un mensaje: { campo: último valor }. null si los bytes no lo son. */
function fields(buf) {
  const out = {};
  let i = 0;
  const varint = () => { let x = 0, m = 1, c; do { c = buf[i++]; if (c === undefined) return NaN; x += (c & 127) * m; m *= 128; } while (c & 128); return x; };
  while (i < buf.length) {
    const tag = varint(), wire = tag % 8;
    const len = wire === 2 ? varint() : wire === 1 ? 8 : wire === 5 ? 4 : 0;
    if (!(tag >= 8) || !(len >= 0) || i + len > buf.length || wire === 3 || wire === 4 || wire > 5) return null;
    out[Math.floor(tag / 8)] = wire ? buf.subarray(i, i + len) : varint();
    i += len;
  }
  return out;
}
const at = (buf, ...route) => route.reduce((v, f) => (v instanceof Uint8Array ? fields(v)?.[f] : undefined), buf);
const text = (v) => (v instanceof Uint8Array ? Buffer.from(v.buffer, v.byteOffset, v.length).toString('utf8').trim() : '');
const num = (v) => (Number.isFinite(v) ? v : 0);

/* ───────── una conversación ───────── */
const USER = 14, REPLY = 15, ERROR = 17, CHECKPOINT = 23, TASK = 101, TOOL = 132;
const RUNNING = 2, FAILED = 7, GENERATING = 8, WAITING = 9;
const BATCH = 150;
const STEPS = `SELECT idx, step_type AS type, status, metadata AS meta, error_details AS err, CASE WHEN step_type IN (${USER},${REPLY},${ERROR}) THEN step_payload END AS body
  FROM steps WHERE step_type IN (${USER},${REPLY},${ERROR},${CHECKPOINT},${TOOL}) AND idx < ? ORDER BY idx DESC LIMIT ${BATCH}`;

function failure(t, body) {
  const s = text(at(body, 24, 3, 10));
  let info = {}; try { info = [JSON.parse(s)].flat()[0] || {}; } catch { /* sin detalle */ }
  const reason = info.reason || s.match(/INSUFFICIENT_G1_CREDITS_BALANCE|QUOTA_EXHAUSTED/)?.[0] || '';
  const until = Date.parse(info.metadata?.quotaResetTimeStamp || s.match(/"quotaResetTimeStamp"\s*:\s*"([^"]+)/)?.[1]) || 0;
  if (reason === 'INSUFFICIENT_G1_CREDITS_BALANCE') return event(t, 'quota', 'Sin créditos de Google API');
  if (reason === 'QUOTA_EXHAUSTED') return event(t, 'quota', 'Límite de uso', until ? { until } : {});
  return event(t, 'err', text(at(body, 24, 3, 1)) || text(at(body, 24, 1)) || 'La respuesta falló', { end: true });
}

function stepEvent(r) {
  const t = num(at(r.meta, 1, 1)) * 1000;
  if (r.type === TOOL) {
    let args = text(at(r.meta, 4, 3)); try { args = JSON.parse(args); } catch { /* a medio escribir */ }
    const mcp = args?.ToolName && `${args.ServerName}.${args.ToolName}`;
    const e = toolEvent(t, mcp || text(at(r.meta, 4, 2)), (mcp ? args.Arguments : args) || {});
    return [r.status === RUNNING || r.status === WAITING ? { ...e, open: true, ...(r.status === RUNNING && { started: true }) } : e,
      ...(r.status === FAILED ? [event(t, 'err', text(at(r.err, 3)) || 'Falló la herramienta', { of: e.text })] : [])];
  }
  if (r.type === ERROR) return [failure(t, r.body)];
  if (r.type === CHECKPOINT) return [event(t, 'note', 'Compactó el contexto')];
  const s = r.type === USER ? text(at(r.body, 19, 2)) : text(at(r.body, 20, 8)) || text(at(r.body, 20, 1));
  return s ? [event(t, r.type === USER ? 'user' : 'say', s, r.type === USER ? {} : { ask: asks(s) })] : [];
}

function readConversation(db, b, now) {
  const top = db.prepare('SELECT count(*) AS n, max(idx) AS last FROM steps WHERE step_type = ?').get(TOOL);
  b.steps = top.n;
  // las últimas acciones pueden cambiar de estado: se rehace el final y se conserva lo anterior
  const fresh = [], usage = [], page = db.prepare(STEPS);
  let from = Infinity, more = true;
  while (more) {
    const rows = page.all(Number.isFinite(from) ? from : 2 ** 40);
    for (const r of rows) {
      from = r.idx;
      const t = num(at(r.meta, 1, 1)) * 1000, u = r.type === REPLY ? at(r.meta, 9) : r.type === CHECKPOINT ? at(r.meta, 5, 9) : null;
      if (u) { const f = fields(u) || {}, input = num(f[2]) + num(f[5]); if (input) usage.unshift([t, input + num(f[3]), num(f[5]), input]); }
      fresh.unshift(...stepEvent(r).map((e) => ({ ...e, idx: r.idx })));
    }
    more = rows.length === BATCH && !(b.upTo >= from) && num(at(rows.at(-1).meta, 1, 1)) * 1000 > now - 7 * DAY;
  }
  b.events = [...b.events.filter((e) => e.idx < from), ...fresh];
  b.usage = [...b.usage.filter((u) => u[0] < (usage[0]?.[0] ?? Infinity)), ...usage];
  b.upTo = b.events.at(-1)?.idx ?? 0;
  if (!b.first) {
    const start = db.prepare('SELECT metadata AS m, step_type AS type, step_payload AS body FROM steps ORDER BY idx LIMIT 1').get();
    b.first = num(at(start?.m, 1, 1)) * 1000;
    if (start?.type === TASK) b.asked = clip(text(at(start.body, 114, 2, 10, 1)), 90); // lo que le encargó su padre
  }

  const gens = db.prepare('SELECT data FROM gen_metadata ORDER BY idx DESC LIMIT 8').all().map((r) => at(r.data, 1)), g = gens[0];
  const size = at(g, 9, 10), max = num(at(size, 4));
  if (max) b.ctx = { used: num(at(size, 1)), max };
  const by = gens.find((x) => text(at(x, 19))); // no todas las respuestas dicen su modelo: vale la última que lo dice
  if (by) {
    b.effort = text(at(by, 21)).match(/\((\w+)\)$/)?.[1].toLowerCase() || ''; // «Gemini Helium (High)»
    b.model = text(at(by, 19));
    if (b.effort && b.model.endsWith(`-${b.effort}`)) b.model = b.model.slice(0, -b.effort.length - 1).replace(/-tiered$/, ''); // algunos lo repiten en su nombre: «gemini-4-neon-tiered-high»
  }
  const u = b.usage.at(-1);
  if (u) b.cache = { read: u[2], write: 0, input: u[3] - u[2], ratio: u[2] / u[3] };
  const state = db.prepare('SELECT status FROM steps ORDER BY idx DESC LIMIT 1').get()?.status;
  b.open = state === RUNNING || state === GENERATING;
  b.waiting = state === WAITING;
}

/* ───────── conversaciones ───────── */
const toMs = (v) => { const n = Number(v); return v === null || v === '' ? 0 : Number.isNaN(n) ? Date.parse(String(v).replace(' ', 'T')) || 0 : n < 1e12 ? n * 1000 : n; };
function projectOf(raw) {
  let uris; try { uris = JSON.parse(raw); } catch { uris = String(raw || '').match(/file:\/\/[^"',\s\]]+/g); }
  return (Array.isArray(uris) ? uris : []).map(fromFileUri).find((d) => isProjectDir(d)) || '';
}

const lists = new Map(); // índice -> { sig, rows }
const books = new Map(); // conversación -> libro

function listOf(file) {
  const sig = sigOf(file), hit = lists.get(file);
  if (hit?.sig === sig) return hit.rows;
  try {
    const rows = query(file, (db) => db.prepare('SELECT conversation_id AS id, parent_conversation_id AS parent, title, preview, workspace_uris AS uris, step_count AS steps, status, agent_name AS role, last_modified_time AS last FROM conversation_summaries').all())
      .map((r) => ({ ...r, cwd: projectOf(r.uris), last: toMs(r.last) })).sort((a, b) => b.last - a.last);
    lists.set(file, { sig, rows });
    return rows;
  } catch { return hit?.rows || []; } // ocupada: vale lo anterior hasta la próxima
}

export function collectAntigravity(now, since) {
  const dbs = antigravityDbs();
  if (!dbs.length || !DatabaseSync) return null;
  const out = [];
  for (const index of dbs) {
    const rows = listOf(index), recent = new Set(rows.filter((r) => r.last >= since).map((r) => r.id));
    for (const r of rows) {
      // un subagente sigue a la vista mientras lo esté su conversación
      if (!r.last || !r.cwd || !(recent.has(r.id) || recent.has(r.parent))) continue;
      const file = path.join(path.dirname(index), 'conversations', `${r.id}.db`), sig = sigOf(file);
      let b = books.get(r.id);
      if (!b) books.set(r.id, b = { ...newBook(), steps: Number(r.steps) || 0, events: r.preview ? [event(r.last, 'say', r.preview)] : [] });
      if (sig !== b.sig && sig !== '-|-') {
        try { query(file, (db) => readConversation(db, b, now)); b.sig = sig; trimBook(b, now); } catch { /* ocupada o de otra versión: queda lo del índice */ }
      }
      const running = /RUN(NING)?$|ACTIVE|PROGRESS/i.test(String(r.status).replace(/^CASCADE_RUN_STATUS_/, ''));
      out.push({
        b, id: `antigravity:${r.id}`, tool: 'antigravity', cwd: r.cwd, model: b.model,
        title: r.title || clip(r.preview, 60) || b.asked || r.role || base(r.cwd), lastActive: r.last,
        waitingFor: b.waiting ? 'approval' : '', working: running || (b.open && now - r.last < 10 * MIN),
        ...(r.parent && { parentId: `antigravity:${r.parent}` }),
      });
    }
  }
  return out;
}
