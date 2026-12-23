// A stand-in for the backend's data with awkward data: many projects, hostile strings, missing fields.
export function fixture(now = Date.now(), projects = 14) {
  const sessions = [];
  const add = (project, extra) => sessions.push({ id: `claude:${sessions.length}`, tool: 'claude', kind: 'agent', title: `Task ${sessions.length}`, project, cwd: `/x/${project}`, state: 'idle', lastActive: now - sessions.length * 1000, events: [], ...extra });
  for (let i = 0; i < projects; i++) add(`project-${String(i).padStart(2, '0')}`);
  for (let i = 0; i < 120; i++) add('project-00');
  add('<img src=x onerror=window.pwned=1>', { title: '<script>window.pwned=1</script>', status: 'error', events: [{ t: now, kind: 'err', text: '<b onmouseover=window.pwned=1>x</b>' }] });
  add('bare', { title: '', ctx: undefined, events: undefined, lastActive: 0 });
  add('sleeping', { lastActive: now - 30 * 86_400_000 });
  add('ñandú 中文 🚀', { status: 'quota', events: [{ t: now, kind: 'quota', text: 'límite', until: now + 3_600_000 }] });
  add('a'.repeat(200), { title: 'x'.repeat(200), state: 'working', ctx: { used: 2_000_000, max: 200_000 } });
  add('asks', { status: 'waiting', waitingFor: 'answer' });
  return { now, demo: false, harnesses: [{ id: 'codex', label: 'Codex', active: true, quota5h: null, quotaWeek: { pct: 37, resetsAt: now + 86_400_000 }, tokens7d: 1234, cacheHitPct: null }], claims: [{ id: 'claim-1', agent: 'codex-1', project: 'project-00', cwd: '/x/project-00', scope: 'src', note: '<b>no tocar</b>', expiresInMin: 12 }], sessions };
}

const ok = (data) => ({ status: 200, data });

export function fakeBackend(data = fixture()) {
  const calls = [], streams = new Set();
  const frame = () => `data: ${JSON.stringify(data)}\n\n`;
  const routes = {
    '/api/state': () => ok(data),
    '/api/session': () => ok({ id: 'x', events: Array.from({ length: 60 }, (_, i) => ({ t: Date.now() - (60 - i) * 1000, kind: 'say', text: `línea ${i}` })), files: [] }),
    '/api/activity': (url) => ok({ q: 'x', hits: /zanahoria/.test(url) ? { 'claude:0': { t: Date.now(), n: 1, text: 'Dijo zanahoria' } } : {} }),
    '/api/config': () => ok({ contextWarnTokens: 125_000 }),
  };
  return {
    calls,
    push(next) { data = next; for (const s of streams) s.write(frame()); },
    api({ route, method = 'GET', body = null }) {
      calls.push({ method, url: route, body });
      return routes[route.split('?')[0]]?.(route) || ok({ ok: true, editor: 'Test' });
    },
    stream(res, headers) { res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream' }); res.write(frame()); streams.add(res); res.on('close', () => streams.delete(res)); },
  };
}
