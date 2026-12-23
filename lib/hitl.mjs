// Permisos que pide Claude Code por su hook PermissionRequest: esperan aquí hasta que se aprueban o deniegan en el lienzo.
import { base, clip } from './util.mjs';

const MAX_PENDING = 50;
const MAX_TEXT = 4000;
const NO_ANSWER = {}; // Claude Code pregunta entonces en su propia ventana

const MAIN = ['command', 'file_path', 'notebook_path', 'path', 'url', 'pattern', 'query'];
const ASIDE = new Set(['description', 'timeout', 'run_in_background']); // de un comando: ni cambian lo que hace ni hay que creérselos

/** Lo que se va a aprobar, entero y tal cual: lo principal primero, con sus saltos de línea, y detrás los demás datos de la llamada. */
function summarize(input) {
  const data = input && typeof input === 'object' ? input : { '': input }, main = MAIN.find((k) => data[k] && typeof data[k] === 'string');
  const rest = Object.entries(data).filter(([k, v]) => k !== main && v != null && v !== '' && !(main === 'command' && ASIDE.has(k))).map(([k, v]) => (k ? `${k}: ${JSON.stringify(v)}` : String(v)));
  const text = [main && (/path$/.test(main) ? `${base(data[main])} · ${data[main]}` : data[main].trim()), ...rest].filter(Boolean).join('\n')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '\ufffd'); // a la vista, los caracteres que cambian el orden del texto
  return { summary: text.slice(0, MAX_TEXT), ...(text.length > MAX_TEXT && { missing: text.length - MAX_TEXT }) };
}

export function createHitlQueue({ timeoutMs = 120_000, onChange = () => {} } = {}) {
  const pending = new Map(); // id -> { entry, answer }
  let seq = 0;

  function settle(id, body) {
    const item = pending.get(id);
    if (!item) return false;
    clearTimeout(item.timer);
    pending.delete(id);
    item.answer(body);
    onChange();
    return true;
  }

  return {
    /** { id, answer }: `answer` se cumple con lo que hay que responder al hook. */
    ask(hook) {
      const id = `hitl-${++seq}-${Date.now().toString(36)}`;
      if (pending.size >= MAX_PENDING) return { id, answer: Promise.resolve(NO_ANSWER) };
      const { promise, resolve } = Promise.withResolvers();
      const entry = {
        id, tool: 'claude', sessionId: hook?.session_id ? `claude:${clip(hook.session_id, 80)}` : '',
        toolName: clip(hook?.tool_name || 'acción', 60), ...summarize(hook?.tool_input), cwd: String(hook?.cwd || '').slice(0, 1000),
      };
      pending.set(id, { entry, answer: resolve, timer: setTimeout(() => settle(id, NO_ANSWER), timeoutMs).unref() });
      onChange();
      return { id, answer: promise };
    },
    resolve: (id, decision) => settle(id, {
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: decision === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: 'Denegado desde Agent Canvas' } },
    }),
    cancel: (id) => settle(id, NO_ANSWER),
    list: () => [...pending.values()].map((p) => p.entry),
  };
}
