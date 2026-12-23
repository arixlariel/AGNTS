// Frase de estado de una sesión. Se usa en el navegador y en el servidor, sin DOM.
const SHELL = /^(bash|shell|exec|run_command|exec_command|local_shell|powershell|cmd|terminal)$/i;
const CODE = /^(edit|write|multiedit|notebookedit|apply_patch|write_to_file|replace|replace_in_file|str_replace\w*|create_file|update_file)$/i;
const READ = /^(read|grep|glob|ls|websearch|webfetch|search|view|read_file|view_file|list|list_dir|find|cat|task|browser\w*|fetch|plan|todo\w*|update_plan|codebase_search)$/i;
const TEST = /\b(pytest|jest|vitest|mocha|playwright|cypress|npm\s+(run\s+)?test|pnpm\s+(run\s+)?test|yarn\s+test|go\s+test|cargo\s+test|rspec|phpunit|unittest|swift\s+test)\b/i;

export const agoLong = (ms, now = Date.now()) => {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 45) return 'unos segundos';
  if (s < 3600) { const m = Math.max(1, Math.round(s / 60)); return `${m} min`; }
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
};
// Resume un comando a lo esencial para que la frase quepa en una línea: programa, subcomando y objetivo, sin opciones.
const firstCmd = (c) => {
  const parts = String(c).split(/\s*(?:&&|\|\||[|;])\s*/).map((x) => x.trim()).filter(Boolean);
  const seg = parts.find((x) => !/^cd\s/.test(x)) || parts[0] || '';
  const tok = seg.split(/\s+/).filter((t) => t && !t.startsWith('-')).map((t) => (/[\\/]/.test(t) && t.length > 18 ? t.split(/[\\/]/).filter(Boolean).pop() : t));
  return tok.slice(0, 3).join(' ');
};
const split = (t = '') => { const i = String(t).indexOf(' '); return i < 0 ? [String(t), ''] : [t.slice(0, i), t.slice(i + 1).trim()]; };
const lastTool = (ev, before = ev.length) => { for (let i = before - 1; i >= 0; i--) if (ev[i].kind === 'tool') return ev[i]; return null; };

function quotaPhrase(ev) {
  const q = [...ev].reverse().find((e) => e.kind === 'quota'), t = q ? q.text : '';
  if (/week|seman|7.?d/i.test(t)) return 'Límite semanal alcanzado';
  if (/5.?-?\s?h|five|cinco|session|sesi/i.test(t)) return 'Límite de 5h alcanzado';
  return 'Límite alcanzado';
}
function errorPhrase(ev) {
  let i = ev.length - 1; while (i >= 0 && ev[i].kind !== 'err') i--;
  if (i < 0) return 'Error durante la tarea';
  const e = ev[i];
  if (e.cmd) return `Error en ${firstCmd(e.text)}`;
  const tool = lastTool(ev, i); if (!tool) return 'Error durante la tarea';
  const [name, arg] = split(tool.text);
  if (SHELL.test(name) || tool.sh) return arg ? `Error en ${firstCmd(arg)}` : 'Error en la terminal';
  if (CODE.test(name) || /^(read|view|read_file|view_file)$/i.test(name)) return arg ? `Error con ${arg}` : `Error con ${name}`;
  return `Error durante ${arg ? name + ' ' + arg : name}`;
}
function workPhrase(s, now = Date.now()) {
  const ev = s.events || [], tool = lastTool(ev), proj = s.project || '', of = (txt, prep = 'de') => (proj ? `${txt} ${prep} ${proj}` : txt);
  if (s.status === 'build') return (proj ? `Compilando ${proj}` : 'Compilando');
  if (s.status === 'deploy') return (proj ? `Desplegando ${proj}` : 'Desplegando');
  if (s.status === 'security') return of('Escaneando seguridad');
  if (s.status === 'seo') return of('Auditando SEO');
  if (s.status === 'shipped') return s.branch ? `Publicando en ${s.branch}` : 'Publicando cambios';
  if (s.status === 'debug') return of('Ejecutando tests');
  if (!tool || now - tool.t > 90000) return 'Pensando';
  const [name, arg] = split(tool.text);
  if (SHELL.test(name) || tool.sh) return TEST.test(arg) ? of('Ejecutando tests') : arg ? `Ejecutando ${firstCmd(arg)}` : 'Ejecutando comandos';
  if (CODE.test(name)) return arg ? `Escribiendo código en ${arg}` : 'Escribiendo código';
  if (READ.test(name)) return arg ? `Investigando ${arg}` : 'Investigando';
  if (!/^[\w.:-]+$/.test(name)) return 'Trabajando';
  return arg ? `Usando ${name} en ${arg}` : `Usando ${name}`;
}

/** Avance hacia la compactación real de la conversación (0 a 1+). Sin dato de compactación, usa la ventana completa. */
export const ctxRatio = (s) => { if (!s.ctx || !s.ctx.max) return 0; const d = s.compact && s.compact.at > 0 ? s.compact.at : s.ctx.max; return s.ctx.used / d; };
export const DEFAULT_CONTEXT_WARN_TOKENS = 125_000;
export const ctxWarnHit = (s, cfg = {}) => Boolean(s.ctx && s.ctx.used >= (cfg.contextWarnTokens ?? DEFAULT_CONTEXT_WARN_TOKENS));

/** → { kind, text }  kind: waiting | quota | error | compact | context | working | done */
// Acorta una frase quitando palabras del final hasta que quepa; nunca deja una preposición colgando.
export function clipWords(text, max) {
  if (!max || text.length <= max) return text;
  const w = text.split(' ');
  while (w.length > 1 && w.join(' ').length > max) w.pop();
  while (w.length > 1 && /^(de|en|con|del|a|la|el|los|las|y|por|para)$/i.test(w[w.length - 1])) w.pop();
  return w.join(' ');
}
export function statusPhrase(s, cfg = {}, now = Date.now(), max = 0) {
  const r = phraseRaw(s, cfg, now); return max ? { ...r, text: clipWords(r.text, max) } : r;
}
function loopPhrase(loop) {
  if (!loop) return 'En bucle';
  if (loop.reason === 'errors') return `En bucle (${loop.count} errores)`;
  const [, arg] = split(loop.target || '');
  const label = arg ? firstCmd(arg) : firstCmd(loop.target || '');
  return label ? `En bucle en ${label}` : 'En bucle repetido';
}
function collisionPhrase(col) {
  if (!col) return 'Colisión en carpeta';
  return col.count > 2 ? `Colisión con ${col.count - 1} agentes` : 'Colisión con otro agente';
}
function phraseRaw(s, cfg, now) {
  const ev = s.events || [], ratio = ctxRatio(s);
  if (s.hitlPending) return { kind: 'waiting', text: `Aprobar ${s.hitlPending.toolName || 'acción'}` };
  if (s.status === 'quota') return { kind: 'quota', text: quotaPhrase(ev) };
  if (s.status === 'waiting') return { kind: 'waiting', text: 'Necesita tu aprobación' };
  if (s.status === 'loop') return { kind: 'loop', text: loopPhrase(s.loop) };
  if (s.status === 'collision') return { kind: 'collision', text: collisionPhrase(s.collision) };
  if (s.status === 'error') return { kind: 'error', text: errorPhrase(ev) };
  if (ratio >= 0.95) return { kind: 'compact', text: 'Necesita compactación' };
  if (ctxWarnHit(s, cfg)) return { kind: 'context', text: (s.compact ? `Contexto al ${Math.round(ratio * 100)}% de compactar` : `Contexto en ${Math.round(s.ctx.used / 1000)}k tokens`) };
  if (s.state === 'working') return { kind: 'working', text: workPhrase(s, now) };
  return { kind: 'done', text: `Terminó hace ${agoLong(s.lastActive, now)}` };
}
