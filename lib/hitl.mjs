import { clip, base } from './util.mjs';

const DEFAULT_TIMEOUT_MS = 120_000;

function summarizeToolInput(toolName, input) {
  if (!input || typeof input !== 'object') return clip(input || '', 140);
  const raw = input.command || input.file_path || input.path || input.notebook_path || input.url || input.pattern || input.query || input.description || '';
  if (raw) {
    const str = Array.isArray(raw) ? raw.join(' ') : String(raw);
    return clip(input.file_path || input.path ? base(str) + ' · ' + str : str, 160);
  }
  try { return clip(JSON.stringify(input), 140); } catch { return clip(toolName || '', 140); }
}

export function createHitlQueue({ timeoutMs = DEFAULT_TIMEOUT_MS, onChange } = {}) {
  const pending = new Map();
  let seq = 0;

  function notify() {
    try { onChange?.(); } catch {}
  }

  function enqueueClaudeHook(payload = {}) {
    const rawSessionId = String(payload.session_id || payload.sessionId || '').trim();
    const toolName = String(payload.tool_name || payload.toolName || 'Tool').trim();
    const toolInput = payload.tool_input ?? payload.toolInput ?? {};
    const cwd = String(payload.cwd || '').trim();
    const id = `hitl-${++seq}-${Date.now().toString(36)}`;
    const entry = {
      id,
      tool: 'claude',
      sessionId: rawSessionId ? 'claude:' + rawSessionId : '',
      rawSessionId,
      toolName,
      summary: summarizeToolInput(toolName, toolInput),
      cwd,
      createdAt: Date.now(),
    };

    let settle;
    const promise = new Promise((resolve) => { settle = resolve; });
    const timer = setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      settle({});
      notify();
    }, timeoutMs);
    if (timer.unref) timer.unref();

    pending.set(id, { entry, settle, timer });
    notify();
    return { entry, promise };
  }

  function resolve(id, { decision, reason = '' } = {}) {
    const item = pending.get(String(id || ''));
    if (!item) return null;
    if (decision !== 'allow' && decision !== 'deny') return { error: 'decision debe ser allow o deny' };
    clearTimeout(item.timer);
    pending.delete(item.entry.id);
    const body = {
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: decision === 'allow'
          ? { behavior: 'allow' }
          : { behavior: 'deny', message: clip(reason || 'Denegado desde Agent Canvas', 200) },
      },
    };
    item.settle(body);
    notify();
    return { ok: true, id: item.entry.id, decision };
  }

  function cancel(id) {
    const item = pending.get(String(id || ''));
    if (!item) return false;
    clearTimeout(item.timer);
    pending.delete(item.entry.id);
    item.settle({});
    notify();
    return true;
  }

  function list() {
    return [...pending.values()].map((v) => ({ ...v.entry }));
  }

  return { enqueueClaudeHook, resolve, cancel, list };
}
