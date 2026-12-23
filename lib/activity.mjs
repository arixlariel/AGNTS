// Registro buscable de lo que ha hecho cada agente (y subagente) en las últimas 24 h.
// Sale de los propios registros de Claude y Codex, así que sobrevive a los reinicios; vive en memoria y nada se escribe ni sale de la máquina.
import fs from 'node:fs';
import { sessionFile } from './collectors.mjs';
import { HOUR, base, clip } from './util.mjs';

export const ACTIVITY_WINDOW = 24 * HOUR;
const CHUNK = 2 * 1024 * 1024;  // se lee a trozos para no parar el servidor
const PROBE = 256 * 1024;
const MAX_ENTRIES = 20_000;     // por agente
const MAX_TEXT = 2000;

/** Sin mayúsculas ni acentos y con / en las rutas; conserva la longitud para poder recortar alrededor de lo encontrado. */
export const norm = (s) => String(s ?? '').normalize('NFC').replace(/[^\x00-\x7f]/g, (c) => c.normalize('NFD')[0]).toLowerCase().replace(/\\/g, '/');

const VERBS = [
  [/^(edit|multiedit|notebookedit|write|apply_patch|create_file|str_replace\w*)$/i, 'Editó'],
  [/^(read|view|view_file|view_image|read_file)$/i, 'Leyó'],
  [/^(bash|shell|powershell|exec|exec_command|shell_command|local_shell(_call)?|run_command)$/i, 'Ejecutó'],
  [/^(grep|glob|ls|grep_search|list_dir|toolsearch)$/i, 'Buscó'],
  [/^(webfetch|websearch|web_search|browser)$/i, 'Consultó'],
  [/^(task|agent|spawn_agent)$/i, 'Delegó'],
];
const verbOf = (name) => VERBS.find(([re]) => re.test(name))?.[1] || `Usó ${name}`;
const FILE_RE = /(?:[\w.@~-]+[\\/])*[\w.@-]+\.[a-z][a-z0-9]{0,7}\b/gi;
const PATCH_RE = /\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+([^\r\n]+)/g;
// lo que se escribe dentro de un archivo no es «tocar» lo que ahí se nombra
const CONTENT_KEYS = new Set(['content', 'old_string', 'new_string', 'new_source', 'edits', 'patch']);

function entry(t, label, text, { files = [], edit = false, extra = '' } = {}) {
  const shown = clip(text, MAX_TEXT);
  return { t, label, text: shown, files, edit, hay: norm([label, shown, ...files, extra].join('\n')) };
}

function toolEntry(t, name, input) {
  const label = verbOf(name);
  if (typeof input === 'string') {
    const files = [...input.matchAll(PATCH_RE)].map((m) => m[1].trim());
    if (files.length) return entry(t, 'Editó', files.map(base).join(', '), { files, edit: true });
    const cmds = [...input.matchAll(/\bcmd\s*:\s*(["'`])((?:\\.|(?!\1).)*)\1/gs)].map((m) => m[2]);
    const text = cmds.length ? cmds.join(' ; ') : input;
    const named = label === 'Editó' ? [text.trim()] : [];
    return entry(t, label, text, { files: named, edit: label === 'Editó', extra: mentioned(text) });
  }
  const inp = input && typeof input === 'object' ? input : {};
  const command = Array.isArray(inp.command) ? inp.command.join(' ') : inp.command || inp.cmd;
  if (typeof command === 'string' && command) {
    const patched = [...command.matchAll(PATCH_RE)].map((m) => m[1].trim());
    if (patched.length) return entry(t, 'Editó', patched.map(base).join(', '), { files: patched, edit: true });
    return entry(t, label, command, { extra: [inp.description || '', mentioned(command)].join('\n') });
  }
  const file = [inp.file_path, inp.notebook_path, inp.path].find((v) => typeof v === 'string' && v);
  const rest = Object.entries(inp).filter(([k, v]) => typeof v === 'string' && v && v !== file && !CONTENT_KEYS.has(k)).map(([, v]) => v);
  const main = [inp.description, inp.pattern, inp.query, inp.url, inp.prompt].find((v) => typeof v === 'string' && v);
  const isFile = file && /^(Editó|Leyó)$/.test(label);
  return entry(t, label, isFile ? base(file) : main || file || rest[0] || '', {
    files: file ? [file] : [], edit: label === 'Editó', extra: rest.map((v) => v.slice(0, MAX_TEXT)).join('\n'),
  });
}
const mentioned = (text) => (text.length > MAX_TEXT ? [...new Set([...text.matchAll(FILE_RE)].map((m) => m[0]))].slice(0, 60).join('\n') : '');

const plain = (c) => (typeof c === 'string' ? c : (Array.isArray(c) ? c : []).map((b) => b?.text || '').join(' ')).trim();
const isNoise = (s) => !s || s.startsWith('<') || s.startsWith('# AGENTS.md') || s.startsWith('Caveat');

function readClaude(line, out, asked) {
  if (line.includes('"tool_result"') && !/"is_error"\s*:\s*true/.test(line)) return; // resultados: mucho peso y nada que buscar
  const j = parse(line), m = j?.message, t = Date.parse(j?.timestamp);
  if (!m || !t) return;
  const blocks = Array.isArray(m.content) ? m.content : [];
  if (j.type === 'assistant') {
    for (const b of blocks) {
      if (b.type === 'tool_use') out.push(toolEntry(t, String(b.name || 'herramienta'), b.input));
      else if (b.type === 'text' && b.text?.trim()) out.push(entry(t, 'Dijo', b.text));
    }
  } else if (j.type === 'user') {
    const errs = blocks.filter((b) => b.type === 'tool_result');
    for (const b of errs) if (b.is_error) out.push(entry(t, 'Error', plain(b.content)));
    const text = errs.length || j.isMeta || j.isCompactSummary ? '' : plain(m.content);
    if (!isNoise(text)) out.push(entry(t, asked, text));
  }
}

function readCodex(line, out, asked) {
  if (/"type"\s*:\s*"(function_call_output|custom_tool_call_output|reasoning|token_count)"/.test(line.slice(0, 400))) return;
  const j = parse(line), p = j?.payload, t = Date.parse(j?.timestamp);
  if (!p || !t) return;
  if (j.type === 'event_msg' && p.type === 'item_completed') {
    const it = p.item || p;
    if (String(it.status || '').toLowerCase() === 'failed' || Number(it.exit_code) > 0) out.push(entry(t, 'Error', String(it.command || it.aggregated_output || '')));
  } else if (j.type === 'response_item') {
    if (/(function_call|custom_tool_call|local_shell_call)$/.test(p.type || '')) {
      const input = p.action || (p.arguments != null ? parse(p.arguments) || String(p.arguments) : p.input);
      out.push(toolEntry(t, String(p.name || p.type), input));
    } else if (p.type === 'message') {
      const text = plain(p.content);
      if (p.role === 'assistant' && text) out.push(entry(t, 'Dijo', text));
      else if (p.role === 'user' && !isNoise(text)) out.push(entry(t, asked, text));
    }
  }
}

function parse(s) { try { return JSON.parse(s); } catch { return null; } }

/** Primer byte desde el que hay actividad posterior a `since`: las líneas van por fecha, así que basta con ir partiendo el archivo. */
function startOffset(fd, size, since) {
  // fecha y posición de la primera línea completa con fecha a partir de `pos`
  const stamp = (pos) => {
    let buf = Buffer.alloc(0), at = pos;
    while (at < size) {
      const b = Buffer.allocUnsafe(Math.min(PROBE, size - at));
      const n = fs.readSync(fd, b, 0, b.length, at);
      if (!n) break;
      at += n; buf = Buffer.concat([buf, b.subarray(0, n)]);
      let from = pos === 0 ? 0 : buf.indexOf(10) + 1;
      if (from === 0 && pos !== 0) continue;
      for (let nl = buf.indexOf(10, from); nl >= 0; from = nl + 1, nl = buf.indexOf(10, from)) {
        const t = Date.parse(parse(buf.toString('utf8', from, nl))?.timestamp);
        if (t) return { t, at: pos + from };
      }
    }
    return null;
  };
  let lo = 0, hi = size;
  const first = stamp(0);
  if (!first || first.t >= since) return 0;
  while (hi - lo > PROBE) {
    const mid = Math.floor((lo + hi) / 2), s = stamp(mid);
    if (s && s.t < since) lo = s.at; else hi = mid;
  }
  return lo;
}

const pause = () => new Promise((r) => setImmediate(r));

export function createActivityIndex({ fileOf = sessionFile } = {}) {
  const logs = new Map(); // id -> { file, offset, entries }
  let turn = Promise.resolve();

  async function readLog(s, ref, since) {
    let fd;
    try { fd = fs.openSync(ref.file, 'r'); } catch { return; }
    try {
      const { size } = fs.fstatSync(fd);
      let log = logs.get(s.id);
      if (!log || log.file !== ref.file || size < log.offset) {
        log = { file: ref.file, offset: startOffset(fd, size, since), entries: [] };
        logs.set(s.id, log);
      }
      const read = ref.tool === 'claude' ? readClaude : readCodex;
      const asked = s.parentId ? 'Encargo' : 'Pediste';
      let rest = Buffer.alloc(0), at = log.offset;
      while (at < size) {
        const b = Buffer.allocUnsafe(Math.min(CHUNK, size - at));
        const n = fs.readSync(fd, b, 0, b.length, at);
        if (!n) break;
        at += n;
        const buf = rest.length ? Buffer.concat([rest, b.subarray(0, n)]) : b.subarray(0, n);
        const end = buf.lastIndexOf(10);
        if (end >= 0) {
          for (const line of buf.toString('utf8', 0, end).split('\n')) if (line[0] === '{') read(line, log.entries, asked);
          log.offset += end + 1; // la última línea puede estar a medio escribir: se relee
        }
        rest = Buffer.from(buf.subarray(end + 1));
        await pause();
      }
      if (log.entries.length > MAX_ENTRIES) log.entries.splice(0, log.entries.length - MAX_ENTRIES);
    } catch { /* registro ilegible: se busca en lo que haya */ } finally { fs.closeSync(fd); }
  }

  /** Sin registro propio (Antigravity, IAs locales, demo) queda lo que la sesión lleva encima. */
  function heldEntries(s) {
    return (s.events || []).map((e) => {
      const [name, ...rest] = String(e.text || '').split(' ');
      if (e.kind === 'tool' && rest.length) return toolEntry(e.t, name, rest.join(' '));
      return entry(e.t, e.kind === 'user' ? 'Pediste' : e.kind === 'err' ? 'Error' : 'Dijo', e.text);
    });
  }

  async function run(sessions, q, now) {
    const since = now - ACTIVITY_WINDOW;
    const live = sessions.filter((s) => (s.lastActive || 0) >= since);
    const ids = new Set(live.map((s) => s.id));
    for (const id of logs.keys()) if (!ids.has(id)) logs.delete(id);
    const words = norm(q).split(/\s+/).filter(Boolean);
    const hits = {};
    for (const s of live) {
      const ref = fileOf(s.id);
      if (ref) await readLog(s, ref, since);
      const log = logs.get(s.id);
      if (log) log.entries = log.entries.filter((e) => e.t >= since);
      if (!words.length) continue;
      let best = null, n = 0;
      for (const e of log?.entries || heldEntries(s)) {
        if (e.t < since || !words.every((w) => e.hay.includes(w))) continue;
        n++;
        // quien edita un archivo cuenta más que quien solo lo nombra; a igualdad, lo último
        const rank = e.edit && e.files.some((f) => words.some((w) => norm(f).includes(w))) ? 1 : 0;
        if (!best || rank > best.rank || (rank === best.rank && e.t >= best.e.t)) best = { e, rank };
      }
      if (best) hits[s.id] = { t: best.e.t, n, text: describe(best.e, words) };
    }
    return hits;
  }

  return {
    /** Agentes cuya actividad de las últimas 24 h contiene todas las palabras: { id: { t, n, text } }. Con q vacío solo se pone al día. */
    search(sessions, q = '', now = Date.now()) {
      const out = turn.then(() => run(sessions, q, now));
      turn = out.catch(() => {});
      return out;
    },
  };
}

/** Una línea que empieza cerca de lo encontrado, para que se vea aunque la fila sea corta. */
function describe(e, words) {
  const file = /^(Editó|Leyó)$/.test(e.label) && e.files.find((f) => words.some((w) => norm(f).includes(w)));
  if (file) {
    const inName = words.some((w) => norm(base(file)).includes(w));
    return `${e.label} ${inName ? base(file) : clip(file.slice(Math.max(0, norm(file).indexOf(words.find((w) => norm(file).includes(w))))), 90)}`;
  }
  const hay = norm(e.text);
  const at = Math.min(...words.map((w) => hay.indexOf(w)).filter((i) => i >= 0), Infinity);
  let from = 0;
  if (Number.isFinite(at) && at > 24) { const sp = e.text.lastIndexOf(' ', at - 8); from = sp > at - 24 ? sp + 1 : at; }
  const verb = /^(Dijo|Pediste|Encargo|Error)$/.test(e.label) ? `${e.label}:` : e.label;
  return `${verb} ${from ? '…' : ''}${clip(e.text.slice(from), 90)}`.trim();
}
