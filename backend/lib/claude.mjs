// Claude Code: registros en ~/.claude/projects, sesiones abiertas en ~/.claude/sessions y nombres de la app de escritorio.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { actOf, splitTool } from '../../shared/tools.js';
import { asks, event, isNoise, plain, toolEvent } from './events.mjs';
import { closeCalls, createLogReader, listFiles } from './logs.mjs';
import { readJsonCached } from './storage.mjs';
import { DAY, HOME, MIN, SEC, base, clip, stat, toolDirs } from './util.mjs';

export const claudeDirs = (opts) => toolDirs('claude', 'CLAUDE_CONFIG_DIR', opts);
export const claudeRoots = (opts) => claudeDirs(opts).filter((d) => stat(path.join(d, 'projects'))?.isDirectory());

/** Modelos con ventana de un millón. Los registros no la dicen: se sabe por el nombre del modelo. */
export function isClaude1MModel(model) {
  const [, kind, a, b] = String(model || '').match(/claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2})(?!\d))?/i) || [];
  const v = +a + (+b || 0) / 100;
  return { fable: true, opus: v >= 4.07, sonnet: v >= 5, haiku: v >= 5.05 }[kind?.toLowerCase()] || false;
}
const windowOf = (model) => (isClaude1MModel(model) || /1m\b/i.test(model) ? 1_000_000 : 200_000);

/* ───────── registro ───────── */
// Volcados internos y adjuntos: pesan mucho y no dicen nada de lo que hace el agente
const HEAVY = /^\{"type":"(?!assistant|user|system|call-started|custom-title|ai-title|summary)|^\{"parentUuid":[^{]{0,160}"attachment":\{/;
// Una respuesta ocupa varias líneas que repiten su consumo, y una conversación bifurcada copia las del original: cuenta una vez
const counted = new Map(); // id de la respuesta -> { b, u }

function addUsage(b, t, m) {
  const u = m.usage, read = u.cache_read_input_tokens || 0, write = u.cache_creation_input_tokens || 0, fresh = u.input_tokens || 0;
  const input = fresh + read + write, total = input + (u.output_tokens || 0);
  if (!total) return;
  b.ctx = { used: total, max: Math.max(windowOf(b.model), total > 200_000 ? 1_000_000 : 0) };
  if (input) b.cache = { read, write, input: fresh, ratio: read / input };
  const seen = m.id && counted.get(m.id);
  if (seen && !seen.b.gone) { if (seen.b === b) seen.u.splice(1, 3, total, read, input); return; }
  const row = [t, total, read, input];
  b.usage.push(row);
  if (m.id) counted.set(m.id, { b, u: row });
}

function failed(b, t, j, text) {
  b.open = false;
  const q = j.quotaLimits?.status === 'rejected' ? j.quotaLimits : null;
  if (!q && !(j.error === 'rate_limit' && /\blimit\b/i.test(text))) { if (j.isApiErrorMessage) b.events.push(event(t, 'err', text, { end: true })); return; }
  const week = /^seven_day/.test(q?.rateLimitType), until = q?.resetsAt ? q.resetsAt * 1000 : 0;
  b.events.push(event(t, 'quota', week ? 'Límite semanal' : q?.rateLimitType === 'five_hour' ? 'Límite de 5h' : 'Límite de uso', { end: true, ...(until && { until }) }));
  if (until) b.limits = { [week ? 'week' : 'h5']: { pct: 100, resetsAt: until }, updatedAt: t };
}

// En los hilos de un proyecto, lo que escribe la persona llega envuelto: <wake>…<message from="human">texto</message>…
const ENTITY = { lt: '<', gt: '>', quot: '"', amp: '&' };
const unwrap = (text) => (!text.startsWith('<wake') ? text
  : [...text.matchAll(/<message\b[^>]{0,600}\bfrom="human"[^>]{0,600}>([\s\S]*?)<\/message>/g)].at(-1)?.[1].replace(/&(lt|gt|quot|amp);/g, (_, e) => ENTITY[e]).trim() || '');

function take(b, j) {
  if (j.customTitle || j.aiTitle) { b[j.customTitle ? 'named' : 'aiTitle'] = j.customTitle || j.aiTitle; return; }
  if (j.type === 'summary') { b.summary = j.summary; return; }
  const t = Date.parse(j.timestamp) || 0, m = j.message || {};
  b.first ||= t;
  b.cwd ||= j.cwd || '';
  b.session ||= j.sessionId || '';
  if (j.gitBranch && j.gitBranch !== 'HEAD') b.branch = j.gitBranch;
  if (j.type === 'call-started') { // se apunta al empezar de verdad: ya no espera ningún permiso
    const e = b.calls.get(j.toolUseId);
    if (e) e.started = true; else (b.started ??= new Set()).add(j.toolUseId);
    return;
  }
  if (j.type === 'system') {
    const c = j.subtype === 'compact_boundary' && j.compactMetadata;
    if (!c) return;
    if (c.trigger === 'auto' && c.preTokens > 0) b.compacted = { at: c.preTokens, t };
    if (b.ctx) b.ctx = { ...b.ctx, used: c.postTokens || 0 }; // hasta la próxima respuesta, que trae la cifra completa
    b.events.push(event(t, 'note', 'Compactó el contexto'));
    return;
  }
  // versiones antiguas mezclan a los subagentes en el registro de su conversación
  b.side ??= Boolean(j.isSidechain);
  if (Boolean(j.isSidechain) !== b.side) return;
  if (t > b.last) b.last = t;
  if (j.type === 'assistant') {
    const blocks = Array.isArray(m.content) ? m.content : [];
    if (j.isApiErrorMessage || m.model === '<synthetic>') return failed(b, t, j, plain(blocks));
    if (m.model) b.model = m.model; // el de la última respuesta: se puede cambiar a media conversación
    b.effort = j.perTurnEffort || j.effort || b.effort;
    if (m.usage) addUsage(b, t, m);
    const end = m.stop_reason ? m.stop_reason !== 'tool_use' : !blocks.some((c) => c.type === 'tool_use');
    for (const c of blocks) {
      if (c.type === 'tool_use') {
        const e = toolEvent(t, c.name, c.input);
        e.open = true;
        if (b.started?.delete(c.id)) e.started = true;
        b.calls.set(c.id, e);
        b.events.push(e);
        b.steps++;
      } else if (c.type === 'text' && c.text?.trim()) b.events.push(event(t, 'say', c.text, end ? { end, ask: asks(c.text.trim()) } : undefined));
    }
    if (blocks.some((c) => c.type !== 'thinking') || m.stop_reason) b.open = !end;
    return;
  }
  const results = Array.isArray(m.content) ? m.content.filter((c) => c.type === 'tool_result') : [];
  for (const r of results) {
    const e = b.calls.get(r.tool_use_id);
    if (e) { delete e.open; delete e.started; b.calls.delete(r.tool_use_id); }
    if (!r.is_error) continue;
    const text = plain(r.content);
    b.events.push(/^The user doesn't want to/.test(text) ? event(t, 'note', `Rechazaste ${e?.text || 'la acción'}`) : event(t, 'err', text.replace(/^Exit code \d+\s+(?=\S)/, '') || 'Error en una herramienta', { of: e?.text }));
  }
  if (results.length) { b.open = true; return; }
  const text = unwrap(plain(m.content));
  if (/^\[Request interrupted/.test(text)) { closeCalls(b); b.open = false; b.events.push(event(t, 'done', 'Interrumpido')); return; }
  if (j.isMeta || j.isCompactSummary || /^<(command|local-command)/.test(text)) return;
  closeCalls(b);
  b.open = true;
  if (isNoise(text)) return;
  b.events.push(event(t, 'user', text));
  b.asked ||= clip(text, 70);
}

const logs = createLogReader({ skip: (head) => HEAVY.test(head), take });

/* ───────── sesiones abiertas y nombres ───────── */
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** id -> busy | idle | waiting, según publica cada proceso de Claude Code. null si esta versión no lo publica. */
function liveSessions() {
  const out = new Map(), booted = Date.now() - os.uptime() * 1000;
  let known = false;
  for (const dir of claudeDirs()) {
    let names; try { names = fs.readdirSync(path.join(dir, 'sessions')); } catch { continue; }
    known = true;
    for (const n of names) {
      const s = /^\d+\.json$/.test(n) && readJsonCached(path.join(dir, 'sessions', n), null);
      // tras un reinicio pueden quedar fichas viejas cuyo número de proceso ya es de otro programa
      if (s?.sessionId && (s.updatedAt || s.startedAt || Infinity) > booted && alive(s.pid)) out.set(s.sessionId, s.waitingFor ? 'waiting' : s.status || 'idle');
    }
  }
  return known ? out : null;
}

const APP_DATA = process.platform === 'win32' ? process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming')
  : process.platform === 'darwin' ? path.join(HOME, 'Library', 'Application Support') : process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');
/** Lo que la app de escritorio sabe de cada conversación: su nombre y si está archivada. No está documentado: si falta, o el nombre es el genérico, vale lo primero que se pidió. */
function appNotes() {
  const out = new Map();
  for (const { file } of listFiles(path.join(APP_DATA, 'Claude', 'claude-code-sessions'), 2, (n) => /^local_.*\.json$/.test(n))) {
    const s = readJsonCached(file, null, ({ cliSessionId, title, isArchived }) => ({ cliSessionId, title, archived: isArchived === true }));
    if (s?.cliSessionId) out.set(s.cliSessionId, { title: /^Local session\b/.test(s.title) ? '' : s.title, archived: s.archived });
  }
  return out;
}

/** Qué espera de ti: 'answer', 'approval' o nada. */
function waitsFor(b, live, now) {
  if (live === 'closed') return ''; // se cerró a medias: ya no hay nada que aprobar
  const open = [...b.calls.values()], acts = open.map((e) => actOf(splitTool(e.text)[0]));
  if (acts.includes('ask')) return 'answer';
  if (acts.includes('approve') || live === 'waiting') return 'approval';
  if (live === 'idle' || open.some((e) => e.started)) return '';
  // Versiones que no avisan: una acción que sigue sin empezar. Comprobar permisos por su cuenta le lleva hasta 142 s medidos
  return open.some((e, i) => /^(edit|run|web)$/.test(acts[i]) && now - e.t > (live ? 150 : 40) * SEC) ? 'approval' : '';
}

/* ───────── conversaciones ───────── */
export function collectClaude(now, since) {
  const roots = claudeRoots();
  if (!roots.length) return null;
  const files = roots.flatMap((r) => listFiles(path.join(r, 'projects'), 5, (n, file) => n.endsWith('.jsonl') && !/\.(orphaned|superseded)-/.test(n)
    && (n.startsWith('agent-') || path.dirname(path.dirname(file)) === path.join(r, 'projects')))).filter((f) => f.mtime >= since);
  logs.keep(files);
  if (counted.size > 50_000) for (const [id, { u }] of counted) if (u[0] < now - 8 * DAY) counted.delete(id);
  const live = liveSessions(), notes = appNotes(), out = [];
  for (const f of files) {
    const b = logs.read(f, now), raw = path.basename(f.file, '.jsonl'), sub = raw.startsWith('agent-');
    const meta = sub ? readJsonCached(f.file.replace(/\.jsonl$/, '.meta.json'), {}) : {};
    const session = sub ? b.session || f.file.split(/[\\/]/).at(-3) : raw;
    const state = live && (live.get(session) || 'closed');
    // Un subagente no tiene ficha propia: trabaja mientras su conversación siga abierta y él no haya acabado
    const busy = b.open && !meta.finished && (state ? state !== 'closed' && now - f.mtime < 10 * MIN : now - f.mtime < 90 * SEC);
    const waitingFor = waitsFor(b, state, now), working = !sub && state ? state === 'busy' : busy;
    out.push({
      b, id: `claude:${sub ? `sub:${raw.slice(6)}` : raw}`, tool: 'claude', cwd: b.cwd, model: b.model || meta.model || '',
      title: (sub ? meta.description || meta.agentType : b.named || notes.get(raw)?.title || b.aiTitle || b.summary) || b.asked || base(b.cwd),
      lastActive: b.last || f.mtime, working: working && !waitingFor, waitingFor, closed: state === 'closed', archived: !sub && notes.get(raw)?.archived,
      ...(sub && { parentId: `claude:${session}` }),
    });
  }
  return out;
}
