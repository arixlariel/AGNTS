// Permisos que pide Claude Code por su hook PermissionRequest: esperan aquí hasta que se aprueban o deniegan en el lienzo.
import { base, clip } from './util.mjs';

const MAX_PENDING = 50;
const NO_ANSWER = {}; // Claude Code pregunta entonces en su propia ventana

function summarize(input) {
  if (!input || typeof input !== 'object') return clip(input, 160);
  const file = input.file_path || input.notebook_path || input.path;
  return clip(input.command || (file && `${base(file)} · ${file}`) || input.url || input.pattern || input.query || input.description || JSON.stringify(input), 160);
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
        toolName: clip(hook?.tool_name || 'acción', 60), summary: summarize(hook?.tool_input), cwd: String(hook?.cwd || '').slice(0, 1000),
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
