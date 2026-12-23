// A stand-in for the backend's data with awkward data: many projects, hostile strings, missing fields.
export function fixture(now = Date.now()) {
  const sessions = [];
  const add = (project, extra) => sessions.push({ id: `claude:${sessions.length}`, tool: 'claude', kind: 'agent', title: `Task ${sessions.length}`, project, cwd: `/x/${project}`, state: 'idle', lastActive: now - sessions.length * 1000, events: [], ...extra });
  for (let i = 0; i < 14; i++) add(`project-${String(i).padStart(2, '0')}`);
  for (let i = 0; i < 120; i++) add('project-00');
  add('<img src=x onerror=window.pwned=1>', { title: '<script>window.pwned=1</script>', status: 'error', events: [{ t: now, kind: 'err', text: '<b onmouseover=window.pwned=1>x</b>' }] });
  add('bare', { title: '', ctx: undefined, events: undefined, lastActive: 0 });
  add('ñandú 中文 🚀', { status: 'quota', events: [{ t: now, kind: 'quota', text: 'limit', until: now + 3_600_000 }] });
  add('a'.repeat(200), { title: 'x'.repeat(200), state: 'working', ctx: { used: 2_000_000, max: 200_000 } });
  add('loops', { status: 'loop', loop: { reason: 'repeat', count: 3, target: 'x' } });
  add('asks', { status: 'waiting', waitingFor: 'answer' });
  return {
    now, demo: false, sessions,
    harnesses: [{ id: 'claude', label: 'Claude', quota5h: null, quotaWeek: null, tokens7d: 1234, cacheHitPct: null }, { id: 'codex', label: 'Codex', quota5h: { pct: 0, resetsAt: null }, quotaWeek: { pct: 37 }, tokens7d: null, cacheHitPct: null }],
  };
}

const ok = (data) => ({ status: 200, data });

export function fakeBackend() {
  const calls = [], data = fixture();
  const routes = {
    '/api/state': () => ok(data),
    '/api/session': () => ok({ id: 'x', events: [{ t: 1, kind: 'say', text: 'detail line' }], files: ['app.js'] }),
    '/api/history': () => ok({ events: [{ id: 'claude:0', t: Date.now() - 60_000, kind: 'say', text: 'detail line' }] }),
    // where Canvas has two of the projects on its map
    '/api/layout': () => ok({ 'pos2:dir:/x/project-00': [-9000, 0], 'rt5:dir:/x/project-00': [6000, 1], 'pos2:dir:/x/bare': [9000, 3000] }),
    // the search of the activity: the fixture finds its one line in the first agent
    '/api/activity': (url) => ok({ q: 'x', hits: /detail/.test(url) ? { 'claude:0': { t: Date.now() - 60_000, n: 1, text: 'Dijo detail line' } } : {} }),
    '/api/config': () => ok({ contextWarnTokens: 125000 }),
  };
  return {
    calls,
    api({ route, method = 'GET', body = null }) {
      calls.push({ method, url: route, body });
      return routes[route.split('?')[0]]?.(route) || ok({ ok: true, editor: 'Test' });
    },
    stream(res, headers) { res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream' }); res.write(`data: ${JSON.stringify(data)}\n\n`); },
  };
}
