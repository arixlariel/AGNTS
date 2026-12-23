// Registros dañados a propósito: ninguno puede tumbar el programa ni llevarse por delante a las conversaciones sanas.
import { DATA, HOME, iso, project, put } from './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createConfig } from '../../backend/lib/config.mjs';
import { createSnapshot } from '../../backend/lib/snapshot.mjs';
import { sessionDetail } from '../../backend/lib/sessions.mjs';

const now = Date.now(), app = project('sana');
const random = (s) => () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 2 ** 32;

function breaker(R) {
  const pick = (a) => a[Math.floor(R() * a.length)];
  const junk = () => pick([null, 0, -1, 1e308, true, '', '\0\u202e💥', 'á'.repeat(5000), [], [null], {}, { text: 5 }, { type: 'text', text: {} }, '__proto__', now, 'file:///%zz', '../../x', 'C:\\Users\\x']);
  const mutate = (v) => {
    if (R() < 0.12) return junk();
    if (Array.isArray(v)) return v.flatMap((x) => (R() < 0.1 ? [] : [mutate(x)]));
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(() => R() > 0.07).map(([k, x]) => [k, mutate(x)])) : v;
  };
  const line = (o) => { const s = JSON.stringify(mutate(o)) ?? 'null'; return R() < 0.08 ? s.slice(0, Math.floor(R() * s.length)) : s; };
  return { pick, junk, line, file: (models, n = 80) => Array.from({ length: n }, () => line(pick(models))).join('\n') };
}

const at = iso(now - 60_000), id = '019a0000-0000-7000-8000-00000000000';
const CLAUDE = [
  { type: 'user', cwd: app, sessionId: 's', timestamp: at, gitBranch: 'main', message: { content: 'haz algo' } },
  { type: 'assistant', cwd: app, timestamp: at, message: { id: 'm', model: 'claude-opus-5-5', stop_reason: 'tool_use', usage: { input_tokens: 5, cache_read_input_tokens: 9, output_tokens: 1 }, content: [{ type: 'text', text: '¿Sigo?' }, { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'npm test' } }] } },
  { type: 'user', timestamp: at, message: { content: [{ type: 'tool_result', tool_use_id: 't', is_error: true, content: 'mal' }] } },
  { type: 'system', subtype: 'compact_boundary', timestamp: at, compactMetadata: { trigger: 'auto', preTokens: 1000 } }, { type: 'custom-title', customTitle: 'x' }, { type: 'call-started', toolUseId: 't' },
];
const CODEX = [
  { timestamp: at, type: 'session_meta', payload: { id, cwd: app, git: { branch: 'main' }, source: { subagent: { thread_spawn: { parent_thread_id: id } } } } }, { timestamp: at, type: 'turn_context', payload: { cwd: app, model: 'gpt' } },
  { timestamp: at, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 9, total_tokens: 9 }, last_token_usage: { input_tokens: 5, total_tokens: 9 }, model_context_window: 100 }, rate_limits: { primary: { used_percent: 140, window_minutes: 300, resets_at: 5 } } } },
  ...['task_started', 'task_complete', 'turn_aborted', 'error', 'agent_message', 'user_message'].map((type) => ({ timestamp: at, type: 'event_msg', payload: { type, message: 'hola' } })),
  ...['function_call', 'function_call_output', 'custom_tool_call', 'local_shell_call', 'message'].map((type) => ({ timestamp: at, type: 'response_item', payload: { type, name: 'exec_command', call_id: 'c', arguments: '{"cmd":"npm test"}', input: '*** Begin Patch\n*** Update File: a.js', output: 'Exit code: 1', content: [{ type: 'output_text', text: 'hola' }] } })),
];

test('archivos dañados: las conversaciones sanas siguen ahí y nada falla', (t) => {
  const said = t.mock.method(console, 'error', () => {});
  put('datos/.canvas-folders.json', 'null');
  const snapshot = createSnapshot({ dir: DATA, config: createConfig(DATA) });
  for (let seed = 1; seed <= 25; seed++) {
    for (const d of ['.claude', '.codex', '.gemini']) fs.rmSync(path.join(HOME, d), { recursive: true, force: true });
    const { pick, junk, line, file } = breaker(random(seed * 7919));
    put(`.claude/projects/-p/sana-${seed}.jsonl`, `${JSON.stringify({ ...CLAUDE[0], sessionId: `sana-${seed}` })}\n`);
    put(`.codex/sessions/2026/01/01/rollout-2026-01-01T00-00-00-${id}${seed % 10}.jsonl`, `${JSON.stringify({ timestamp: at, type: 'session_meta', payload: { id: `${id}${seed % 10}`, cwd: app } })}\n${JSON.stringify(CODEX.find((x) => x.payload.type === 'user_message'))}\n`);
    for (let i = 0; i < 5; i++) {
      put(`.claude/projects/-p/rota-${i}.jsonl`, file(CLAUDE));
      put(`.claude/projects/-p/rota-${i}/subagents/agent-${i}.jsonl`, file(CLAUDE));
      put(`.claude/projects/-p/rota-${i}/subagents/agent-${i}.meta.json`, pick(['{', 'null', '[]', '5', '{"agentType":5}']));
      put(`.claude/sessions/${i}.json`, pick(['{', 'null', '[]', '5', line({ pid: process.pid, sessionId: `rota-${i}`, status: 'busy', updatedAt: now })]));
      put(`.codex/sessions/2026/01/02/rollout-2026-01-02T00-00-00-019b0000-0000-7000-8000-00000000000${i}.jsonl`, file(CODEX));
    }
    put('.codex/session_index.jsonl', `{"id":\nnull\n5\n${JSON.stringify(junk())}`);
    put('.gemini/antigravity/conversation_summaries.db', pick(['', 'SQLite format 3\0', 'nada']));
    put('datos/canvas.claims.json', pick(['{', '5', '[null,{"id":5}]', 'null'])); put('datos/aliases.json', pick(['null', '[]', '5', '{"/x":null}']));
    const { sessions } = snapshot(now);
    for (const s of sessions) sessionDetail(s.id, s);
    const ids = new Set(sessions.map((s) => s.id));
    assert.ok(ids.has(`claude:sana-${seed}`) && ids.has(`codex:${id}${seed % 10}`), `lote ${seed}`);
  }
  assert.deepEqual(said.mock.calls.map((c) => c.arguments), []);
});
