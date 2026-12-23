// Codex: registros en ~/.codex/sessions y nombres de las conversaciones en session_index.jsonl.
import path from 'node:path';
import { asks, commandLine, event, isNoise, plain, toolEvent } from './events.mjs';
import { closeCalls, createLogReader, listFiles } from './logs.mjs';
import { readCached } from './storage.mjs';
import { MIN, base, clip, fromFileUri, stat, toolDirs } from './util.mjs';

export const codexDirs = (opts) => toolDirs('codex', 'CODEX_HOME', opts);
export const codexRoots = (opts) => codexDirs(opts).filter((d) => stat(path.join(d, 'sessions'))?.isDirectory());

/* ───────── registro ───────── */
// Lo que interesa se reconoce en la cabecera; el resto (salidas de comandos, imágenes, razonamiento) son cientos de MB
const WANTED = /"type":"(session_meta|turn_context|compacted)"|"type":"event_msg","payload":\{"type":"(task_started|task_complete|turn_aborted|token_count|item_completed|thread_settings_applied)"|"type":"response_item","payload":\{"type":"(message|function_call|custom_tool_call|local_shell_call)"/;
const UNWANTED_ITEM = /"item":\{"type":"(Extension|UserMessage|AgentMessage|Reasoning)"/;
const ANSWER = /"type":"(?:custom_tool|function)_call_output"[^{}]*?"call_id":"([^"]+)"/;
const EXTENSION = /"item":\{"type":"Extension","kind":"([^"]+)","id":"[^"]*"(?:,"query":("(?:[^"\\]|\\.)*"))?/;
const STAMP = /^\{"timestamp":"([^"]+)"/;

function skip(head, b) {
  const done = head.match(ANSWER);
  if (done) { const e = b.calls.get(done[1]); if (e) { delete e.open; b.calls.delete(done[1]); } b.last = Date.parse(head.match(STAMP)?.[1]) || b.last; return true; }
  const ext = head.match(EXTENSION);
  if (ext) { // búsquedas en internet e imágenes: basta con la cabecera
    const image = /image/i.test(ext[1]);
    act(b, toolEvent(Date.parse(head.match(STAMP)?.[1]) || b.last, image ? 'image_generation' : 'web_search', { query: ext[2] ? JSON.parse(Buffer.from(ext[2], 'latin1').toString()) : '' }));
    return true;
  }
  return !WANTED.test(head) || UNWANTED_ITEM.test(head);
}

/** Una llamada «exec» es un programa que usa otras herramientas: lo que hace de verdad la sustituye en cuanto se sabe. */
function act(b, e) {
  if (!b.open) return;
  const i = b.events.length - 1, prev = b.events[i];
  if (prev?.wrapper && prev.open) {
    e.open = true;
    for (const [id, c] of b.calls) if (c === prev) b.calls.set(id, e);
    b.events[i] = e;
  } else b.events.push(e);
}

// al cerrar el turno se matan los servidores que dejó abiertos: eso no es un error
const fail = (b, t, text) => { if (b.open) b.events.push(event(t, 'err', text, { of: b.events.at(-1)?.text })); };

const LIMIT = { h5: 'Límite de 5h', week: 'Límite semanal' };
function readLimits(b, t, rl) {
  const l = {};
  for (const w of [rl.primary, rl.secondary]) {
    if (typeof w?.used_percent === 'number') l[w.window_minutes >= 10_000 ? 'week' : 'h5'] = { pct: Math.max(0, Math.min(100, w.used_percent)), resetsAt: w.resets_at ? w.resets_at * 1000 : null };
  }
  if (l.h5 || l.week) b.limits = { ...l, updatedAt: t };
}

function item(b, t, it) {
  if (it.type === 'CommandExecution') {
    act(b, toolEvent(t, 'exec', { command: commandLine(it.command) }));
    if (it.status === 'failed') fail(b, t, String(it.aggregated_output || '').trim().split('\n').at(-1) || `El comando acabó con código ${it.exit_code}`);
  } else if (it.type === 'FileChange') {
    const files = Object.keys(it.changes || {});
    if (files.length) act(b, { ...toolEvent(t, 'apply_patch', files.map((f) => `*** Update File: ${f}`).join('\n')), key: it.id });
  } else if (it.type === 'McpToolCall') {
    act(b, toolEvent(t, /\./.test(it.tool) ? it.tool : `${it.server}.${it.tool}`, it.arguments));
    if (it.status === 'failed') fail(b, t, plain(it.result?.content) || `Falló ${it.tool}`);
  } else if (it.type === 'ImageView') act(b, toolEvent(t, 'view_image', { path: it.path }));
}

function take(b, j) {
  const t = Date.parse(j.timestamp) || 0, p = j.payload || {};
  if (j.type === 'session_meta') {
    b.meta ??= { id: p.id, parent: p.parent_thread_id || p.forked_from_id, kind: JSON.stringify([p.thread_source, p.source]) };
    b.cwd ||= fromFileUri(p.cwd || ''); b.branch ||= p.git?.branch || ''; b.first ||= t;
    return;
  }
  if (t > b.last) b.last = t;
  if (j.type === 'turn_context') { b.model = p.model || b.model; b.effort = p.effort || b.effort; return; }
  if (j.type === 'compacted') { if (b.ctx?.used) b.compacted = { at: b.ctx.used, t }; b.events.push(event(t, 'note', 'Compactó el contexto')); return; }
  switch (p.type) {
    case 'task_started':
      b.open = b.begun = true;
      if (p.model_context_window) b.ctx = { used: b.ctx?.used || 0, max: p.model_context_window };
      return;
    case 'task_complete': case 'turn_aborted': {
      b.open = false;
      closeCalls(b);
      const text = p.last_agent_message || '';
      if (p.error?.codex_error_info === 'usage_limit_exceeded') {
        const hit = b.limits?.week?.pct > (b.limits?.h5?.pct ?? 0) ? 'week' : 'h5', until = b.limits?.[hit]?.resetsAt;
        b.events.push(event(t, 'quota', b.limits ? LIMIT[hit] : 'Límite de uso', until ? { until } : {}));
      } else if (p.error) b.events.push(event(t, 'err', p.error.message || 'El turno acabó con un error', { end: true }));
      else {
        const last = b.events.at(-1), end = { end: true, ask: asks(text.trim()) };
        if (text && last?.kind === 'say') Object.assign(last, end); // el mensaje final ya está apuntado
        else b.events.push(event(t, 'done', p.type === 'turn_aborted' ? 'Interrumpido' : text || 'Turno completado', end));
      }
      return;
    }
    case 'token_count': {
      if (p.rate_limits) readLimits(b, t, p.rate_limits);
      const last = p.info?.last_token_usage, sum = p.info?.total_token_usage;
      if (last) {
        const input = last.input_tokens || 0, read = last.cached_input_tokens || 0;
        b.ctx = { used: last.total_tokens ?? input, max: p.info.model_context_window || b.ctx?.max || 0 };
        if (input) b.cache = { read, write: 0, input: input - read, ratio: read / input };
      }
      if (!sum) return;
      const now = [sum.total_tokens || 0, sum.cached_input_tokens || 0, sum.input_tokens || 0], was = b.sum && b.sum[0] <= now[0] ? b.sum : [0, 0, 0];
      // antes del primer turno, el acumulado es el de la conversación de la que se bifurcó
      if (b.begun && now[0] > was[0]) b.usage.push([t, ...now.map((v, i) => v - was[i])]);
      b.sum = now;
      return;
    }
    case 'thread_settings_applied': { // al cambiar de modelo o de esfuerzo, sin esperar al siguiente turno
      const { model, reasoning_effort: effort } = p.thread_settings || {};
      b.model = model || b.model; b.effort = effort || b.effort;
      return;
    }
    case 'item_completed': return item(b, t, p.item || {});
    case 'message': {
      const text = plain(p.content);
      if (p.role === 'assistant' && text) b.events.push(event(t, 'say', text));
      else if (p.role === 'user' && !isNoise(text)) { b.events.push(event(t, 'user', text)); b.asked ||= clip(text, 70); }
      return;
    }
    default: { // function_call, custom_tool_call, local_shell_call
      b.steps++;
      let input = p.action || p.input;
      if (p.arguments != null) { try { input = JSON.parse(p.arguments); } catch { input = String(p.arguments); } }
      const e = toolEvent(t, p.name || p.type, input);
      if (/^request_user_input/.test(p.name)) Object.assign(e, { kind: 'ask', text: 'Te hizo una pregunta', ask: true });
      else if (p.name === 'exec') e.wrapper = true;
      e.open = true;
      if (p.call_id) b.calls.set(p.call_id, e);
      b.events.push(e);
    }
  }
}

const logs = createLogReader({ skip, take });

/* ───────── conversaciones ───────── */
const names = (dir) => readCached(path.join(dir, 'session_index.jsonl'), new Map(), (text) => {
  const out = new Map();
  for (const l of text.split('\n')) { try { const j = JSON.parse(l); out.set(j.id, j.thread_name); } catch { /* línea a medio escribir */ } }
  return out;
});

export function collectCodex(now, since) {
  const roots = codexRoots();
  if (!roots.length) return null;
  const out = [], all = [];
  for (const dir of roots) {
    const files = listFiles(path.join(dir, 'sessions'), 4, (n) => /^rollout-.*\.jsonl$/.test(n)).filter((f) => f.mtime >= since), title = names(dir);
    all.push(...files);
    for (const f of files) {
      const b = logs.read(f, now), m = b.meta;
      // «guardian» son las revisiones internas que Codex se hace a sí mismo
      if (!m || /guardian/i.test(m.kind)) continue;
      const quiet = now - f.mtime, last = b.events.at(-1), waitingFor = last?.kind === 'ask' && last.open ? 'answer' : '';
      out.push({
        b, id: `codex:${m.id}`, tool: 'codex', cwd: b.cwd, model: b.model,
        title: title.get(m.id) || b.asked || base(b.cwd), lastActive: b.last || f.mtime,
        // Codex no avisa si se cierra a medias: un turno abierto se da por parado tras 10 min callado, o una hora si hay un comando en marcha
        waitingFor, working: b.open && !waitingFor && quiet < (b.calls.size ? 60 : 10) * MIN,
        ...(m.parent && { parentId: `codex:${m.parent}` }),
      });
    }
  }
  logs.keep(all);
  return out;
}
