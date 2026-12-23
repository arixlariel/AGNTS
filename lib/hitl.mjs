// Permisos que pide Claude Code por su hook PermissionRequest: esperan aquí hasta que se aprueban o deniegan en el lienzo.
import { base, clip } from './util.mjs';

const MAX_PENDING = 50;
const MAX_TEXT = 4000;
const NO_ANSWER = {}; // Claude Code pregunta entonces en su propia ventana

/** Lo que se va a aprobar, entero y tal cual: con sus saltos de línea y a la vista los caracteres que cambian el orden del texto. */
function summarize(input) {
  const { command, url, pattern, query, description } = Object(input), file = input?.file_path || input?.notebook_path || input?.path;
  const what = command || (file && `${base(file)} · ${file}`) || url || pattern || query || description || input;
  const text = (typeof what === 'string' ? what : JSON.stringify(what) || '').trim().replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '\ufffd');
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
