// Lectores de sesiones locales. Solo lectura. Nada sale de tu máquina.
import fs from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { SEC, MIN, HOUR, DAY, readTail, readHead, parseLines, walk, clip, base, stateFromAge, fromFileUri, pathKey } from './util.mjs';

const HOME = os.homedir();
const MAX_AGE = 3 * DAY;       // ignora sesiones más viejas
const cache = new Map();       // file -> {key, value}

function cached(file, st, fn) {
  const key = st.mtime + ':' + st.size;
  const c = cache.get(file);
  if (c && c.key === key) return c.value;
  const value = fn();
  cache.set(file, { key, value });
  return value;
}

const brief = (inp = {}) => {
  if (!inp || typeof inp !== 'object') return clip(inp, 120);
  const v = inp.file_path || inp.path || inp.notebook_path || inp.command || inp.pattern || inp.query || inp.url || inp.description || inp.prompt || '';
  return clip(inp.file_path || inp.path ? base(v) : v, 120);
};

/* ------------------------------ Claude Code ------------------------------ */
export function claudeRoots() {
  const roots = [process.env.CLAUDE_CONFIG_DIR, path.join(HOME, '.claude'), path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, '.config'), 'claude')]
    .filter(Boolean).map((r) => path.join(r, 'projects'));
  const seen = new Set();
  return roots.filter((r) => {
    try { if (!fs.statSync(r).isDirectory()) return false; const k = pathKey((fs.realpathSync.native || fs.realpathSync)(r)); if (seen.has(k)) return false; seen.add(k); return true; } catch { return false; }
  });
}

export function collectClaude(now) {
  const roots = claudeRoots();
  if (!roots.length) return { found: false, sessions: [] };
  const files = roots.flatMap((r) => walk(r, { maxDepth: 1, test: (n) => n.endsWith('.jsonl') && !/\.(orphaned|superseded)-/.test(n), minMtime: now - MAX_AGE }));
  const sessions = [], ids = new Set();
  for (const f of files) {
    const s = cached(f.file, f, () => parseClaude(f));
    if (s && ids.has(s.id)) continue; if (s) ids.add(s.id);
    if (!s) continue;
    const age = now - f.mtime;
    sessions.push({ ...s, lastActive: f.mtime, state: stateFromAge(age, s._pending && age < 90 * SEC) });
  }
  return { found: true, sessions };
}

export function claudeWindow(model) {
  if (/\[1m\]/i.test(model)) return 1_000_000;
  const m = String(model).match(/claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i);
  if (m) { const k = m[1].toLowerCase(), a = +m[2], b = +(m[3] || 0); if (k === 'fable' || (k === 'opus' && (a > 4 || (a === 4 && b >= 7))) || (k === 'sonnet' && a >= 5) || (k === 'haiku' && (a > 5 || (a === 5 && b >= 5)))) return 1_000_000; }
  return /1m/i.test(model) ? 1_000_000 : 200_000;
}

function parseClaude(f) {
  let head, tail;
  try { head = parseLines(readHead(f.file, 48 * 1024)); tail = parseLines(readTail(f.file, 384 * 1024)); } catch { return null; }
  if (!head.length && !tail.length) return null;
  const all = [...head, ...tail];
  const id = path.basename(f.file, '.jsonl');
  let cwd = '', title = '', model = '', branch = '', ctx = null, pending = false;
  for (const j of all) {
    if (!cwd && j.cwd) cwd = j.cwd;
    if (!branch && j.gitBranch) branch = j.gitBranch;
    if (j.type === 'summary' && j.summary && !title) title = j.summary;
  }
  for (const j of head) {
    if (title) break;
    if (j.type === 'user' && !j.isMeta) {
      const c = j.message?.content;
      const t = typeof c === 'string' ? c : c?.find?.((b) => b.type === 'text')?.text;
      if (t && !t.startsWith('<') && !t.startsWith('Caveat')) title = clip(t, 70);
    }
  }
  const events = [], pulses = [];
  let steps = 0;
  let compactSeen = null;
  for (const j of tail) {
    const t = Date.parse(j.timestamp) || f.mtime;
    const m = j.message;
    if (j.type === 'system' && j.subtype === 'compact_boundary' && j.compactMetadata?.trigger === 'auto' && j.compactMetadata.preTokens > 0) compactSeen = { at: j.compactMetadata.preTokens, t };
    if (j.type === 'assistant' && m) {
      if (m.model && m.model !== '<synthetic>') model = m.model;
      const u = m.usage;
      if (u) ctx = { used: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), max: claudeWindow(model) };
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b.type === 'tool_use') { events.push({ t, kind: 'tool', text: `${b.name} ${brief(b.input)}`.trim() }); pulses.push(t); steps++; pending = true; }
        else if (b.type === 'text' && b.text?.trim()) {
          const quota = (j.isApiErrorMessage || m.model === '<synthetic>') && /usage limit|rate limit|limit reached|hit your limit|quota/i.test(b.text);
          events.push({ t, kind: quota ? 'quota' : 'say', text: clip(b.text, 110), ...(m.stop_reason === 'end_turn' && /\?\s*$/.test(b.text.trim()) ? { ask: true } : {}) }); pulses.push(t); pending = false;
        }
      }
    } else if (j.type === 'user' && m) {
      const c = m.content;
      if (Array.isArray(c) && c.some((b) => b.type === 'tool_result')) {
        for (const b of c) if (b.type === 'tool_result' && b.is_error) events.push({ t, kind: 'err', text: clip(typeof b.content === 'string' ? b.content : (b.content || []).map((x) => x.text || '').join(' '), 110) || 'Error en una herramienta' });
        pending = true; continue;
      }
      const text = typeof c === 'string' ? c : c?.find?.((b) => b.type === 'text')?.text;
      if (text && !text.startsWith('<')) { events.push({ t, kind: 'user', text: clip(text, 110) }); pending = true; }
    }
  }
  return {
    id: 'claude:' + id, tool: 'claude', title: title || base(cwd) || id.slice(0, 8),
    project: base(cwd), cwd, branch, model, ctx, steps, events: events.slice(-14), pulses: pulses.slice(-500), ...(compactSeen ? { compactSeen } : {}),
    activity: events.length ? events[events.length - 1].text : '', _pending: pending,
  };
}

/* --------------------------------- Codex --------------------------------- */
export function collectCodex(now) {
  const CODEX = process.env.CODEX_HOME || path.join(HOME, '.codex');
  const root = path.join(CODEX, 'sessions');
  if (!fs.existsSync(root)) return { found: false, sessions: [] };
  const names = new Map();
  try {
    for (const j of parseLines(fs.readFileSync(path.join(CODEX, 'session_index.jsonl'), 'utf8'))) names.set(j.id, j.thread_name);
  } catch {}
  const files = walk(root, { maxDepth: 4, test: (n) => n.startsWith('rollout-') && n.endsWith('.jsonl'), minMtime: now - MAX_AGE });
  const sessions = [];
  for (const f of files) {
    const s = cached(f.file, f, () => parseCodex(f, names));
    if (!s) continue;
    const age = now - f.mtime;
    sessions.push({ ...s, lastActive: f.mtime, state: stateFromAge(age, s._open && age < 3 * MIN) });
  }
  return { found: true, sessions };
}

function parseCodex(f, names) {
  let head, tail;
  try { head = parseLines(readHead(f.file, 24 * 1024)); tail = parseLines(readTail(f.file, 512 * 1024)); } catch { return null; }
  const meta = head.find((j) => j.type === 'session_meta')?.payload;
  if (!meta) return null;
  const id = meta.id;
  const title = names.get(id) || names.get(meta.session_id) || '';
  if (/^guardian review$/i.test(title) || /guardian/i.test(String(meta.thread_source || ''))) return null; // sub-hilos de revisión: ruido
  const parent = meta.forked_from_id || meta.source?.subagent?.parent_thread_id || null;
  let ctx = null, model = '', open = false, firstUser = '', inQuota = false;
  const events = [], pulses = [];
  let steps = 0;
  for (const j of tail) {
    const t = Date.parse(j.timestamp) || f.mtime;
    const p = j.payload || {};
    if (j.type === 'turn_context' && p.model) model = p.model;
    if (j.type === 'event_msg') {
      if (p.type === 'task_started') { open = true; if (p.model_context_window) ctx = { used: ctx?.used || 0, max: p.model_context_window }; }
      else if (p.type === 'task_complete') { open = false; events.push({ t, kind: 'done', text: clip(p.last_agent_message || 'Turno completado', 110), ...(/\?\s*$/.test(String(p.last_agent_message || '').trim()) ? { ask: true } : {}) }); }
      else if (p.type === 'item_completed') {
        const it = p.item || p, ty = String(it.type || it.item_type || ''), bad = String(it.status || '').toLowerCase() === 'failed' || (/command/i.test(ty) && Number(it.exit_code) > 0);
        if (bad) events.push({ t, kind: 'err', text: clip(it.command || it.aggregated_output || ty || 'Error', 110), ...(it.command ? { cmd: true } : {}) });
      }
      else if (p.type === 'token_count' && p.info) {
        const u = p.info.last_token_usage || p.info.total_token_usage;
        if (u) ctx = { used: u.input_tokens ?? u.total_tokens ?? 0, max: p.info.model_context_window || ctx?.max || 258400 };
      }
      if (p.type === 'token_count') { const rl = p.rate_limits || {}; const pc = Math.max(rl.primary?.used_percent || 0, rl.secondary?.used_percent || 0); const hot = !!(rl.rate_limit_reached_type || pc >= 98); if (hot && !inQuota) { const wk = (b, d) => (b?.window_minutes ?? d) >= 10000; const pr = rl.primary || {}, se = rl.secondary || {}; const hit = (se.used_percent || 0) > (pr.used_percent || 0) ? wk(se, 10080) : wk(pr, 300); events.push({ t, kind: 'quota', text: hit ? 'Límite semanal alcanzado' : 'Límite de 5h alcanzado' }); } inQuota = hot; }
    } else if (j.type === 'response_item') {
      if (/function_call$|custom_tool_call$|local_shell_call$/.test(p.type || '')) {
        if (/request_user_input/.test(p.name || '')) events.push({ t, kind: 'ask', text: 'Pregunta al usuario', ask: true });
        let a = '';
        if (typeof p.input === 'string' && p.arguments == null) { const mm = p.input.match(/\bcmd\s*:\s*(["'`])((?:\\.|(?!\1).)*)\1/s); a = mm ? clip(mm[2].replace(/\s+/g, ' '), 140) : /apply_patch/.test(p.input) ? 'apply_patch' : clip(p.input.replace(/\s+/g, ' '), 100); }
        else { try { const o = JSON.parse(p.arguments || '{}'); a = brief(o.command ? (Array.isArray(o.command) ? o.command.join(' ') : o.command) : o); } catch { a = clip(p.arguments, 40); } }
        events.push({ t, kind: 'tool', text: `${p.name || 'tool'} ${a}`.trim(), ...(p.name === 'exec' ? { sh: true } : {}) }); pulses.push(t); steps++;
      } else if (p.type === 'message') {
        const txt = (p.content || []).map((c) => c.text || '').join(' ');
        if (p.role === 'assistant' && txt.trim()) { events.push({ t, kind: 'say', text: clip(txt, 110) }); pulses.push(t); }
        else if (p.role === 'user' && txt && !txt.trim().startsWith('<')) { events.push({ t, kind: 'user', text: clip(txt, 110) }); if (!firstUser) firstUser = clip(txt, 70); }
      } else if (p.type === 'reasoning') pulses.push(t);
    }
  }
  const cwd = meta.cwd || '';
  return {
    id: 'codex:' + id, tool: 'codex', title: title || firstUser || base(cwd) || id.slice(0, 8),
    project: base(cwd), cwd, model, ctx, steps, events: events.slice(-14), pulses: pulses.slice(-500),
    activity: events.length ? events[events.length - 1].text : '', _open: open,
    ...(parent ? { kind: 'thread', parentId: 'codex:' + parent } : {}),
  };
}

/* ------------------------------ Antigravity ------------------------------ */
let DatabaseSync = null;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch {}
const agyPrev = new Map();   // id -> {steps, t}
const agyEvents = new Map(); // id -> events[]
const dbSig = new Map();     // db -> signature copiada
const tmpCopies = new Set(); // copias temporales: se borran al salir
process.on('exit', () => { for (const d of tmpCopies) for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(d + s, { force: true }); } catch {} } });
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => process.exit(0));

function openCopy(src) {
  const sig = ['', '-wal', '-shm'].map((s) => { try { const st = fs.statSync(src + s); return st.mtimeMs + ':' + st.size; } catch { return '-'; } }).join('|');
  const dst = path.join(os.tmpdir(), 'agent-canvas-' + createHash('sha1').update(src).digest('hex').slice(0, 24) + '.db');
  if (dbSig.get(src) !== sig) {
    let ok = true;
    for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(dst + s, { force: true }); } catch {} try { fs.copyFileSync(src + s, dst + s); } catch { if (s === '') ok = false; } } // en Windows el archivo puede estar bloqueado: se reintenta en el siguiente ciclo
    if (ok) dbSig.set(src, sig); else dbSig.delete(src);
    tmpCopies.add(dst);
  }
  return dst;
}

const toMs = (v) => {
  if (v == null) return 0;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const n = Number(v); if (!Number.isNaN(n) && String(v).trim() !== '') return n < 1e12 ? n * 1000 : n;
  return Date.parse(String(v).replace(' ', 'T')) || 0;
};

export function collectAntigravity(now) {
  const dbs = ['antigravity', 'antigravity-cli', 'antigravity-ide'].map((d) => path.join(HOME, '.gemini', d, 'conversation_summaries.db')).filter((p) => fs.existsSync(p));
  if (!dbs.length) return { found: false, sessions: [] };
  if (!DatabaseSync) return { found: true, sessions: [], error: 'Necesita Node ≥ 22.13 (node:sqlite)' };
  const sessions = [], seen = new Set();
  for (const src of dbs) {
    let db;
    try {
      db = new DatabaseSync(openCopy(src));
      const rows = db.prepare('SELECT * FROM conversation_summaries ORDER BY last_modified_time DESC LIMIT 60').all();
      // un hilo se sigue mostrando mientras su agente sea reciente, aunque él lleve más de MAX_AGE parado
      const recent = new Set(rows.filter((r) => now - toMs(r.last_modified_time) <= MAX_AGE).map((r) => r.conversation_id));
      for (const r of rows) {
        const last = toMs(r.last_modified_time);
        if (!last || (now - last > MAX_AGE && !recent.has(r.parent_conversation_id)) || seen.has(r.conversation_id)) continue;
        seen.add(r.conversation_id);
        const id = 'antigravity:' + r.conversation_id;
        const steps = Number(r.step_count) || 0;
        const prev = agyPrev.get(id);
        const evs = agyEvents.get(id) || [];
        if (prev && steps > prev.steps) { evs.push({ t: now, kind: 'tool', text: `+${steps - prev.steps} pasos del agente` }); agyEvents.set(id, evs.slice(-14)); }
        agyPrev.set(id, { steps, t: now });
        const ws = String(r.workspace_uris || '').match(/file:\/\/[^"',\s\]]+/)?.[0] || '';
        const cwd = fromFileUri(ws);
        const status = String(r.status || '');
        const running = /RUN(NING)?|ACTIVE|PROGRESS|EXECUT/i.test(status) && !/IDLE/i.test(status);
        const bumped = prev && steps > prev.steps;
        const pulses = (agyEvents.get(id) || []).map((e) => e.t);
        sessions.push({
          id, tool: 'antigravity', title: r.title || clip(r.preview, 60) || id.slice(-8), project: base(cwd) || r.project_id || '',
          cwd, model: r.agent_name || '', ctx: null, steps, lastActive: last,
          events: [...(r.preview ? [{ t: last, kind: 'say', text: clip(r.preview, 110) }] : []), ...(agyEvents.get(id) || [])].slice(-14),
          pulses, activity: clip(r.preview, 100),
          ...(r.parent_conversation_id ? { kind: 'thread', parentId: 'antigravity:' + r.parent_conversation_id } : {}),
          state: stateFromAge(now - last, running || (bumped && now - last < 30 * SEC)),
        });
      }
    } catch (e) { /* esquema distinto: se ignora esta base */ }
    finally { try { db?.close(); } catch {} }
  }
  return { found: true, sessions };
}
