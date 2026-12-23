// Lectores de sesiones locales. Solo lectura. Nada sale de tu máquina.
import fs from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { SEC, MIN, HOUR, DAY, HOME, readTail, readHeadTail, parseLines, walk, clip, base, stateFromAge, fromFileUri, pathKey, isHomeDir, isScratchDir } from './util.mjs';

const MAX_AGE = 60 * DAY;
const WIN_5H = 5 * HOUR;
const WIN_24H = 24 * HOUR;
const WIN_7D = 7 * DAY;
const cache = new Map();        // file -> { key, value }
const sessionFiles = new Map(); // id -> { tool, file }
export const sessionFile = (id) => sessionFiles.get(id) || null;
const indexCache = new Map();   // session_index.jsonl -> { sig, map }

function cached(file, key, fn) {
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

const FILE_EXT_RE = /(?:^|[\s"'`(])((?:[\w.-]+[\\/])*[\w.-]+\.(?:mjs|cjs|js|ts|tsx|jsx|json|css|scss|html|md|py|go|rs|java|kt|swift|rb|php|sql|yml|yaml|toml|sh|env|txt))\b/gi;
function extractFiles(text, out) {
  if (!text || !out) return;
  for (const m of String(text).matchAll(FILE_EXT_RE)) {
    const f = base(m[1]);
    if (f && f.length <= 60) out.add(f);
  }
}

export function isClaude1MModel(model) {
  const m = String(model || '').match(/claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i);
  if (!m) return false;
  const k = m[1].toLowerCase(), a = +m[2], b = +(m[3] || 0);
  return k === 'fable' || (k === 'opus' && (a > 4 || (a === 4 && b >= 7))) || (k === 'sonnet' && a >= 5) || (k === 'haiku' && (a > 5 || (a === 5 && b >= 5)));
}

export function claudeWindow(model) {
  if (/\[1m\]/i.test(model) || isClaude1MModel(model) || /1m/i.test(model)) return 1_000_000;
  return 200_000;
}

/* ------------------------------ Claude Code ------------------------------ */
export function claudeRoots(home = HOME, env = process.env) {
  const roots = [env.CLAUDE_CONFIG_DIR, path.join(home, '.claude'), path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'claude')]
    .filter(Boolean).map((r) => path.join(r, 'projects'));
  const seen = new Set();
  return roots.filter((r) => {
    try {
      if (!fs.statSync(r).isDirectory()) return false;
      const k = pathKey((fs.realpathSync.native || fs.realpathSync)(r));
      if (seen.has(k)) return false;
      seen.add(k); return true;
    } catch { return false; }
  });
}

function parseClaudeEvents(lines, { defaultTime = 0, clipLen = 110, files = null, initialModel = '' } = {}) {
  const events = [], pulses = [], usageTurns = [];
  let model = initialModel, ctx = null, cacheInfo = null, compactSeen = null, steps = 0, pending = false;
  const openTools = new Map();
  for (const j of lines) {
    const t = Date.parse(j.timestamp) || defaultTime;
    const m = j.message;
    if (j.type === 'system' && j.subtype === 'compact_boundary' && j.compactMetadata?.trigger === 'auto' && j.compactMetadata.preTokens > 0) {
      compactSeen = { at: j.compactMetadata.preTokens, t };
    }
    if (j.type === 'assistant' && m) {
      if (m.model && m.model !== '<synthetic>') model = m.model;
      const u = m.usage;
      if (u && !files) {
        const inp = u.input_tokens || 0, cr = u.cache_read_input_tokens || 0, cw = u.cache_creation_input_tokens || 0, outTok = u.output_tokens || 0;
        const totIn = inp + cr + cw;
        ctx = { used: totIn, max: claudeWindow(model) };
        if (totIn > 0) cacheInfo = { read: cr, write: cw, input: inp, ratio: cr / totIn };
        usageTurns.push({ t, tokens: totIn + outTok, cacheRead: cr, cacheTotal: totIn });
      }
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b.type === 'tool_use') {
          const inp = b.input || {};
          const fp = inp.file_path || inp.path || inp.notebook_path;
          if (files && fp) files.add(base(fp));
          const txt = `${b.name} ${brief(inp)}`.trim();
          if (files) extractFiles(txt, files);
          const e = { t, kind: 'tool', text: txt, ...(typeof fp === 'string' && fp ? { file: fp } : {}), ...(!files ? { open: true } : {}) };
          if (!files) openTools.set(b.id, e);
          events.push(e);
          pulses.push(t); steps++; pending = true;
        } else if (b.type === 'text' && b.text?.trim()) {
          const quota = (j.isApiErrorMessage || m.model === '<synthetic>') && /usage limit|rate limit|limit reached|hit your limit|quota/i.test(b.text);
          events.push({ t, kind: quota ? 'quota' : 'say', text: clip(b.text, clipLen), ...(!files && m.stop_reason === 'end_turn' && /\?\s*$/.test(b.text.trim()) ? { ask: true } : {}) });
          pulses.push(t); pending = false;
        }
      }
    } else if (j.type === 'user' && m) {
      const c = m.content;
      if (Array.isArray(c) && c.some((b) => b.type === 'tool_result')) {
        for (const b of c) if (b.type === 'tool_result') { const e = openTools.get(b.tool_use_id); if (e) delete e.open; }
        for (const b of c) if (b.type === 'tool_result' && b.is_error) {
          events.push({ t, kind: 'err', text: clip(typeof b.content === 'string' ? b.content : (b.content || []).map((x) => x.text || '').join(' '), clipLen) || 'Error en una herramienta' });
        }
        pending = true; continue;
      }
      const text = typeof c === 'string' ? c : c?.find?.((b) => b.type === 'text')?.text;
      if (text && !text.startsWith('<')) { events.push({ t, kind: 'user', text: clip(text, clipLen) }); pending = true; }
    }
  }
  return { events, pulses, usageTurns, model, ctx, cacheInfo, compactSeen, steps, pending };
}

// Pasos = llamadas a herramientas en TODO el historial. Recuento incremental por archivo: solo lee lo añadido desde la última vez.
const stepCache = new Map(); // file -> { off, n }
const CODEX_CALL = /function_call$|custom_tool_call$|local_shell_call$/;
function countStepsIn(text, kind) {
  let n = 0;
  for (const l of text.split('\n')) {
    if (!l || l[0] !== '{') continue;
    if (kind === 'claude') {
      if (!l.includes('"tool_use"')) continue;
      try {
        const j = JSON.parse(l);
        if (j.type === 'assistant' && Array.isArray(j.message?.content)) for (const b of j.message.content) if (b?.type === 'tool_use') n++;
      } catch { /* línea parcial */ }
    } else {
      if (!/(function_call|custom_tool_call|local_shell_call)"/.test(l)) continue;
      try {
        const j = JSON.parse(l);
        if (j.type === 'response_item' && CODEX_CALL.test(j.payload?.type || '')) n++;
      } catch { /* línea parcial */ }
    }
  }
  return n;
}
function countSteps(file, kind) {
  let fd;
  try {
    const size = fs.statSync(file).size;
    let c = stepCache.get(file);
    if (!c || size < c.off) c = { off: 0, n: 0 };
    if (size > c.off) {
      fd = fs.openSync(file, 'r');
      let pos = c.off, carry = Buffer.alloc(0);
      while (pos < size) {
        const len = Math.min(4 << 20, size - pos);
        const chunk = Buffer.alloc(len);
        const got = fs.readSync(fd, chunk, 0, len, pos);
        if (!got) break;
        pos += got;
        const buf = Buffer.concat([carry, chunk.subarray(0, got)]);
        const nl = buf.lastIndexOf(10);
        if (nl < 0) { carry = buf; continue; }
        c.n += countStepsIn(buf.subarray(0, nl).toString('utf8'), kind);
        carry = buf.subarray(nl + 1);
      }
      c.off = pos - carry.length;
    }
    stepCache.set(file, c);
    return c.n;
  } catch { return null; }
  finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
}

function summarizeUsage(turns, now) {
  if (!turns?.length) return { usage5h: null, usage24h: null, usage7d: null };
  const u5 = { tokens: 0, cacheRead: 0, cacheTotal: 0 };
  const u24 = { tokens: 0, cacheRead: 0, cacheTotal: 0 };
  const u7 = { tokens: 0, cacheRead: 0, cacheTotal: 0 };
  for (const x of turns) {
    const age = now - x.t;
    if (age <= WIN_7D) { u7.tokens += x.tokens; u7.cacheRead += x.cacheRead; u7.cacheTotal += x.cacheTotal; }
    if (age <= WIN_24H) { u24.tokens += x.tokens; u24.cacheRead += x.cacheRead; u24.cacheTotal += x.cacheTotal; }
    if (age <= WIN_5H) { u5.tokens += x.tokens; u5.cacheRead += x.cacheRead; u5.cacheTotal += x.cacheTotal; }
  }
  return { usage5h: u5.tokens ? u5 : null, usage24h: u24.tokens ? u24 : null, usage7d: u7.tokens ? u7 : null };
}

function parseClaude(f, isSub = false, meta = null) {
  let head, tail, single;
  try {
    const ht = readHeadTail(f.file, 48 * 1024, 384 * 1024);
    single = ht.single;
    head = parseLines(ht.head);
    tail = single ? head : parseLines(ht.tail);
  } catch { return null; }
  if (!head.length && !tail.length) return null;
  const all = single ? head : [...head, ...tail];
  const rawId = path.basename(f.file, '.jsonl');
  const parentSessionId = isSub ? (all.find((j) => j.sessionId)?.sessionId || path.basename(path.dirname(path.dirname(f.file)))) : '';
  const id = isSub ? `sub:${rawId.replace(/^agent-/, '')}` : rawId;
  let cwd = '', title = meta?.description ? clip(meta.description, 70) : meta?.agentType ? clip(meta.agentType, 70) : '', branch = '';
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
  const ev = parseClaudeEvents(tail, { defaultTime: f.mtime, clipLen: 110, initialModel: meta?.model || '' });
  const pending = meta?.finished ? false : ev.pending;
  const fullId = 'claude:' + id;
  sessionFiles.set(fullId, { tool: 'claude', file: f.file });
  return {
    id: fullId, tool: 'claude', title: title || base(cwd) || id.slice(0, 8),
    project: base(cwd), cwd, branch, model: ev.model, ctx: ev.ctx, cache: ev.cacheInfo,
    _usageTurns: ev.usageTurns,
    steps: countSteps(f.file, 'claude') ?? ev.steps, events: ev.events.slice(-14), pulses: ev.pulses.slice(-500),
    ...(ev.compactSeen ? { compactSeen: ev.compactSeen } : {}),
    activity: ev.events.length ? ev.events[ev.events.length - 1].text : '', _pending: pending,
    ...(isSub && parentSessionId ? { kind: 'thread', parentId: 'claude:' + parentSessionId } : {}),
  };
}

export function collectClaude(now) {
  const roots = claudeRoots();
  if (!roots.length) return { found: false, sessions: [] };
  const files = roots.flatMap((r) => walk(r, { maxDepth: 3, test: (n) => n.endsWith('.jsonl') && !/\.(orphaned|superseded)-/.test(n), minMtime: now - MAX_AGE }));
  const sessions = [], ids = new Set();
  for (const f of files) {
    const isSub = path.basename(path.dirname(f.file)) === 'subagents' && /^agent-/.test(path.basename(f.file));
    let metaMtime = 0, metaPath = '';
    if (isSub) {
      metaPath = f.file.replace(/\.jsonl$/, '.meta.json');
      try { metaMtime = fs.statSync(metaPath).mtimeMs; } catch {}
    }
    const key = `${f.mtime}:${f.size}:${metaMtime}`;
    const s = cached(f.file, key, () => {
      let meta = null;
      if (isSub && metaMtime) { try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {} }
      return parseClaude(f, isSub, meta);
    });
    if (!s || !s.cwd || !s.project || isHomeDir(s.cwd) || isScratchDir(s.cwd) || ids.has(s.id)) continue;
    ids.add(s.id);
    const age = now - f.mtime;
    const { _usageTurns, ...rest } = s;
    const { usage5h, usage24h, usage7d } = summarizeUsage(_usageTurns, now);
    sessions.push({ ...rest, usage5h, usage24h, usage7d, lastActive: f.mtime, state: stateFromAge(age, s._pending && age < 90 * SEC) });
  }
  return { found: true, sessions };
}

/* --------------------------------- Codex --------------------------------- */
export function codexRoots(home = HOME, env = process.env) {
  const roots = [env.CODEX_HOME, path.join(home, '.codex'), path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'codex')].filter(Boolean);
  const seen = new Set();
  return roots.filter((r) => {
    const s = path.join(r, 'sessions');
    try {
      if (!fs.statSync(s).isDirectory()) return false;
      const k = pathKey((fs.realpathSync.native || fs.realpathSync)(s));
      if (seen.has(k)) return false;
      seen.add(k); return true;
    } catch { return false; }
  });
}

function readCodexIndex(codexDir) {
  const file = path.join(codexDir, 'session_index.jsonl');
  try {
    const st = fs.statSync(file);
    const sig = `${st.mtimeMs}:${st.size}`;
    const hit = indexCache.get(file);
    if (hit && hit.sig === sig) return hit.map;
    const map = new Map();
    for (const j of parseLines(fs.readFileSync(file, 'utf8'))) map.set(j.id, j.thread_name);
    indexCache.set(file, { sig, map });
    return map;
  } catch {
    indexCache.delete(file);
    return new Map();
  }
}

function walkCodexSessions(root, minMtime) {
  const out = [];
  const cutoffMs = minMtime - 2 * DAY;
  const walkDir = (dir, depth, y, m) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth >= 4) continue;
        if (depth === 0 && /^\d{4}$/.test(e.name)) {
          const yr = +e.name;
          if (Date.UTC(yr + 1, 0, 1) < cutoffMs) continue;
          walkDir(p, depth + 1, yr, null);
        } else if (depth === 1 && y != null && /^\d{2}$/.test(e.name)) {
          const mo = +e.name - 1;
          if (Date.UTC(y, mo + 1, 1) < cutoffMs) continue;
          walkDir(p, depth + 1, y, mo);
        } else if (depth === 2 && y != null && m != null && /^\d{2}$/.test(e.name)) {
          const dy = +e.name;
          if (Date.UTC(y, m, dy + 1) < cutoffMs) continue;
          walkDir(p, depth + 1, y, m);
        } else {
          walkDir(p, depth + 1, y, m);
        }
      } else if (e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith('.jsonl')) {
        try {
          const st = fs.statSync(p);
          if (st.mtimeMs >= minMtime) out.push({ file: p, mtime: st.mtimeMs, size: st.size });
        } catch {}
      }
    }
  };
  walkDir(root, 0, null, null);
  return out;
}

function parseCodexEvents(lines, { defaultTime = 0, clipLen = 110, files = null } = {}) {
  let ctx = null, model = '', open = false, firstUser = '', inQuota = false, compactSeen = null;
  let cacheInfo = null, rateLimits = null, lastTotal = null, steps = 0;
  const events = [], pulses = [];
  for (const j of lines) {
    const t = Date.parse(j.timestamp) || defaultTime;
    const p = j.payload || {};
    if (j.type === 'turn_context' && p.model) model = p.model;
    if (!files && (j.type === 'compacted' || p.type === 'compacted' || p.type === 'context_compacted') && ctx?.used > 0) compactSeen = { at: ctx.used, t };
    if (j.type === 'event_msg') {
      if (p.type === 'task_started') { open = true; if (p.model_context_window) ctx = { used: ctx?.used || 0, max: p.model_context_window }; }
      else if (p.type === 'task_complete') {
        open = false;
        events.push({ t, kind: 'done', text: clip(p.last_agent_message || 'Turno completado', clipLen), ...(!files && /\?\s*$/.test(String(p.last_agent_message || '').trim()) ? { ask: true } : {}) });
      } else if (p.type === 'turn_aborted') {
        open = false;
        events.push({ t, kind: 'done', text: 'Turno interrumpido' });
      } else if (p.type === 'item_completed') {
        const it = p.item || p, ty = String(it.type || it.item_type || ''), bad = String(it.status || '').toLowerCase() === 'failed' || (/command/i.test(ty) && Number(it.exit_code) > 0);
        if (bad) events.push({ t, kind: 'err', text: clip(it.command || it.aggregated_output || ty || 'Error', clipLen), ...(!files && it.command ? { cmd: true } : {}) });
      } else if (!files && p.type === 'token_count' && p.info) {
        const u = p.info.last_token_usage || p.info.total_token_usage;
        if (u) {
          const inp = u.input_tokens ?? u.total_tokens ?? 0;
          ctx = { used: inp, max: p.info.model_context_window || ctx?.max || 258400 };
          const cRead = u.cached_input_tokens ?? u.cache_read_input_tokens ?? 0;
          if (inp > 0 && (u.cached_input_tokens != null || u.cache_read_input_tokens != null)) {
            cacheInfo = { read: cRead, write: 0, input: Math.max(0, inp - cRead), ratio: Math.min(1, cRead / inp) };
          }
        }
        const tot = p.info.total_token_usage;
        if (tot) {
          const ti = tot.input_tokens || 0, tc = tot.cached_input_tokens ?? tot.cache_read_input_tokens ?? 0;
          lastTotal = { tokens: tot.total_tokens ?? (ti + (tot.output_tokens || 0)), cacheRead: tc, cacheTotal: ti, t };
        }
      }
      if (!files && p.type === 'token_count') {
        const rl = p.rate_limits || {}, pr = rl.primary || null, se = rl.secondary || null;
        if (pr || se) {
          const toBucket = (b, defWin) => b && typeof b.used_percent === 'number'
            ? { pct: Math.max(0, Math.min(100, b.used_percent)), windowMin: b.window_minutes ?? defWin, resetsAt: b.resets_at ?? null }
            : null;
          const b1 = toBucket(pr, 300), b2 = toBucket(se, 10080);
          if (b1 || b2) rateLimits = { primary: b1, secondary: b2, updatedAt: t };
        }
        const pc = Math.max(rl.primary?.used_percent || 0, rl.secondary?.used_percent || 0);
        const hot = !!(rl.rate_limit_reached_type || pc >= 98);
        if (hot && !inQuota) {
          const wk = (b, d) => (b?.window_minutes ?? d) >= 10000;
          const hit = (se?.used_percent || 0) > (pr?.used_percent || 0) ? wk(se, 10080) : wk(pr, 300);
          events.push({ t, kind: 'quota', text: hit ? 'Límite semanal alcanzado' : 'Límite de 5h alcanzado' });
        }
        inQuota = hot;
      }
    } else if (j.type === 'response_item') {
      if (/function_call$|custom_tool_call$|local_shell_call$/.test(p.type || '')) {
        if (!files && /request_user_input/.test(p.name || '')) events.push({ t, kind: 'ask', text: 'Pregunta al usuario', ask: true });
        let a = '', ofile = '';
        if (typeof p.input === 'string' && p.arguments == null) {
          const mm = p.input.match(/\bcmd\s*:\s*(["'`])((?:\\.|(?!\1).)*)\1/s);
          a = mm ? clip(mm[2].replace(/\s+/g, ' '), 140) : /apply_patch/.test(p.input) ? 'apply_patch' : clip(p.input.replace(/\s+/g, ' '), 100);
          { const pf = p.input.match(/\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+([^\r\n]+)/); if (pf) ofile = pf[1].trim(); }
          if (files) for (const pm of p.input.matchAll(/\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+([^\r\n]+)/g)) files.add(base(pm[1].trim()));
        } else {
          try {
            const o = JSON.parse(p.arguments || '{}');
            if (typeof (o.file_path || o.path) === 'string') ofile = o.file_path || o.path;
            if (files && (o.file_path || o.path)) files.add(base(o.file_path || o.path));
            a = brief(o.command ? (Array.isArray(o.command) ? o.command.join(' ') : o.command) : o);
          } catch { a = clip(p.arguments, 40); }
        }
        const txt = `${p.name || 'tool'} ${a}`.trim();
        if (files) extractFiles(txt, files);
        events.push({ t, kind: 'tool', text: txt, ...(ofile ? { file: ofile } : {}), ...(!files && p.name === 'exec' ? { sh: true } : {}) });
        pulses.push(t); steps++;
      } else if (p.type === 'message') {
        const txt = (p.content || []).map((c) => c.text || '').join(' ');
        if (p.role === 'assistant' && txt.trim()) { events.push({ t, kind: 'say', text: clip(txt, clipLen) }); pulses.push(t); }
        else if (p.role === 'user' && txt && !txt.trim().startsWith('<')) { events.push({ t, kind: 'user', text: clip(txt, clipLen) }); if (!firstUser) firstUser = clip(txt, 70); }
      } else if (p.type === 'reasoning') pulses.push(t);
    }
  }
  return { events, pulses, ctx, model, open, firstUser, compactSeen, cacheInfo, rateLimits, lastTotal, steps };
}

function parseCodex(f, names) {
  let head, tail;
  try {
    const ht = readHeadTail(f.file, 24 * 1024, 512 * 1024);
    head = parseLines(ht.head);
    tail = ht.single ? head : parseLines(ht.tail);
  } catch { return null; }
  const meta = head.find((j) => j.type === 'session_meta')?.payload;
  if (!meta) return null;
  const id = meta.id;
  const title = names.get(id) || names.get(meta.session_id) || '';
  if (/^guardian review$/i.test(title) || /guardian/i.test(String(meta.thread_source || ''))) return null;
  const parent = meta.forked_from_id || meta.source?.subagent?.parent_thread_id || null;
  const ev = parseCodexEvents(tail, { defaultTime: f.mtime, clipLen: 110 });
  const cwd = meta.cwd || '';
  const fullId = 'codex:' + id;
  sessionFiles.set(fullId, { tool: 'codex', file: f.file });
  return {
    id: fullId, tool: 'codex', title: title || ev.firstUser || base(cwd) || id.slice(0, 8),
    project: base(cwd), cwd, model: ev.model, ctx: ev.ctx, cache: ev.cacheInfo, rateLimits: ev.rateLimits,
    _lastTotal: ev.lastTotal,
    steps: countSteps(f.file, 'codex') ?? ev.steps, events: ev.events.slice(-14), pulses: ev.pulses.slice(-500),
    ...(ev.compactSeen ? { compactSeen: ev.compactSeen } : {}),
    activity: ev.events.length ? ev.events[ev.events.length - 1].text : '', _open: ev.open,
    ...(parent ? { kind: 'thread', parentId: 'codex:' + parent } : {}),
  };
}

export function collectCodex(now) {
  const roots = codexRoots();
  if (!roots.length) return { found: false, sessions: [] };
  const sessions = [], ids = new Set();
  for (const CODEX of roots) {
    const names = readCodexIndex(CODEX);
    const files = walkCodexSessions(path.join(CODEX, 'sessions'), now - MAX_AGE);
    for (const f of files) {
      const s = cached(f.file, `${f.mtime}:${f.size}`, () => parseCodex(f, names));
      if (!s || !s.cwd || !s.project || isHomeDir(s.cwd) || isScratchDir(s.cwd) || ids.has(s.id)) continue;
      ids.add(s.id);
      const age = now - f.mtime;
      const { _lastTotal, ...rest } = s;
      const ageTot = _lastTotal ? now - _lastTotal.t : Infinity;
      const usage5h = _lastTotal && ageTot <= WIN_5H ? { tokens: _lastTotal.tokens, cacheRead: _lastTotal.cacheRead, cacheTotal: _lastTotal.cacheTotal } : null;
      const usage24h = _lastTotal && ageTot <= WIN_24H ? { tokens: _lastTotal.tokens, cacheRead: _lastTotal.cacheRead, cacheTotal: _lastTotal.cacheTotal } : null;
      const usage7d = _lastTotal && ageTot <= WIN_7D ? { tokens: _lastTotal.tokens, cacheRead: _lastTotal.cacheRead, cacheTotal: _lastTotal.cacheTotal } : null;
      sessions.push({ ...rest, usage5h, usage24h, usage7d, lastActive: f.mtime, state: stateFromAge(age, s._open && age < 3 * MIN) });
    }
  }
  return { found: true, sessions };
}

/* ------------------------------ Antigravity ------------------------------ */
let DatabaseSync = null;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch {}
const agyPrev = new Map();
const agyEvents = new Map();
const dbCache = new Map(); // src -> { sig, rows }
const tmpCopies = new Set();
process.on('exit', () => { for (const d of tmpCopies) for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(d + s, { force: true }); } catch {} } });

export function antigravityDbs(home = HOME, env = process.env) {
  const geminiBase = env.GEMINI_HOME || path.join(home, '.gemini');
  const bases = [...new Set([geminiBase, path.join(home, '.gemini')])];
  return [...new Set(bases.flatMap((b) => ['antigravity', 'antigravity-cli', 'antigravity-ide'].map((d) => path.join(b, d, 'conversation_summaries.db'))))]
    .filter((p) => fs.existsSync(p));
}

function readAntigravityRows(src) {
  const sig = ['', '-wal', '-shm'].map((s) => { try { const st = fs.statSync(src + s); return st.mtimeMs + ':' + st.size; } catch { return '-'; } }).join('|');
  const hit = dbCache.get(src);
  if (hit && hit.sig === sig) return hit.rows;
  const dst = path.join(os.tmpdir(), `agent-canvas-${process.pid}-${createHash('sha1').update(src).digest('hex').slice(0, 20)}.db`);
  let ok = true;
  for (const s of ['', '-wal', '-shm']) {
    try { fs.rmSync(dst + s, { force: true }); } catch {}
    try { fs.copyFileSync(src + s, dst + s); } catch { if (s === '') ok = false; }
  }
  tmpCopies.add(dst);
  if (!ok) return hit?.rows || [];
  let db;
  try {
    db = new DatabaseSync(dst);
    const rows = db.prepare(
      'SELECT conversation_id, parent_conversation_id, title, preview, workspace_uris, step_count, status, agent_name, last_modified_time FROM conversation_summaries ORDER BY last_modified_time DESC'
    ).all();
    const parsed = rows.map((r) => ({
      id: r.conversation_id,
      parent: r.parent_conversation_id || '',
      title: r.title || '',
      preview: r.preview || '',
      cwd: pickAntigravityCwd(r.workspace_uris),
      steps: Number(r.step_count) || 0,
      status: String(r.status || ''),
      model: r.agent_name || '',
      last: toMs(r.last_modified_time),
    }));
    dbCache.set(src, { sig, rows: parsed });
    return parsed;
  } catch {
    return hit?.rows || [];
  } finally {
    try { db?.close(); } catch {}
  }
}

const toMs = (v) => {
  if (v == null) return 0;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const n = Number(v); if (!Number.isNaN(n) && String(v).trim() !== '') return n < 1e12 ? n * 1000 : n;
  return Date.parse(String(v).replace(' ', 'T')) || 0;
};

function pickAntigravityCwd(raw) {
  let uris = [];
  if (raw) {
    try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) uris = parsed; } catch {}
    if (!uris.length) uris = String(raw).match(/file:\/\/[^"',\s\]]+/g) || [];
  }
  for (const u of uris) {
    const cwd = fromFileUri(u);
    if (cwd && base(cwd) && !isHomeDir(cwd) && !isScratchDir(cwd)) return cwd;
  }
  return '';
}

export function collectAntigravity(now) {
  const dbs = antigravityDbs();
  if (!dbs.length) return { found: false, sessions: [] };
  if (!DatabaseSync) return { found: true, sessions: [], error: 'Necesita Node ≥ 22.13 (node:sqlite)' };
  const sessions = [], seen = new Set();
  for (const src of dbs) {
    const rows = readAntigravityRows(src);
    const recent = new Set(rows.filter((r) => now - r.last <= MAX_AGE).map((r) => r.id));
    for (const r of rows) {
      if (!r.last || (now - r.last > MAX_AGE && !recent.has(r.parent)) || seen.has(r.id)) continue;
      seen.add(r.id);
      const id = 'antigravity:' + r.id;
      const prev = agyPrev.get(id);
      const evs = agyEvents.get(id) || [];
      if (prev && r.steps > prev.steps) { evs.push({ t: now, kind: 'tool', text: `+${r.steps - prev.steps} pasos del agente` }); agyEvents.set(id, evs.slice(-14)); }
      agyPrev.set(id, { steps: r.steps, t: now });
      const project = base(r.cwd);
      if (!r.cwd || !project) continue;
      const running = /RUN(NING)?|ACTIVE|PROGRESS|EXECUT/i.test(r.status) && !/IDLE/i.test(r.status);
      const bumped = prev && r.steps > prev.steps;
      const curEvs = agyEvents.get(id) || [];
      sessions.push({
        id, tool: 'antigravity', title: r.title || clip(r.preview, 60) || id.slice(-8), project,
        cwd: r.cwd, model: r.model, ctx: null, cache: null, steps: r.steps, lastActive: r.last,
        events: [...(r.preview ? [{ t: r.last, kind: 'say', text: clip(r.preview, 110) }] : []), ...curEvs].slice(-14),
        pulses: curEvs.map((e) => e.t), activity: clip(r.preview, 100),
        ...(r.parent ? { kind: 'thread', parentId: 'antigravity:' + r.parent } : {}),
        state: stateFromAge(now - r.last, running || (bumped && now - r.last < 30 * SEC)),
      });
    }
  }
  return { found: true, sessions };
}

/* --------------------- Detalle bajo demanda (/api/session) --------------------- */
export function readSessionDetail(id, fallbackSession = null) {
  const ref = sessionFiles.get(id);
  const files = new Set();
  let events = [];
  if (ref && (ref.tool === 'claude' || ref.tool === 'codex') && ref.file && fs.existsSync(ref.file)) {
    try {
      const lines = parseLines(readTail(ref.file, 1536 * 1024));
      const parsed = ref.tool === 'claude'
        ? parseClaudeEvents(lines, { defaultTime: 0, clipLen: 140, files })
        : parseCodexEvents(lines, { defaultTime: 0, clipLen: 140, files });
      events = parsed.events;
    } catch {}
  }
  if (!events.length && fallbackSession?.events) {
    events = fallbackSession.events.slice();
    for (const e of events) extractFiles(e.text, files);
  }
  const sliced = events.slice(-100);
  const stats = {
    tools: sliced.filter((e) => e.kind === 'tool').length,
    errors: sliced.filter((e) => e.kind === 'err').length,
    userMsgs: sliced.filter((e) => e.kind === 'user').length,
  };
  return { id, events: sliced, files: [...files].slice(-24).reverse(), stats };
}
