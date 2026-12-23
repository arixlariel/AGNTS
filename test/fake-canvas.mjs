// A stand-in for Agent Canvas with awkward data: many projects, hostile strings, missing fields.
import http from 'node:http';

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

export function fakeCanvas() {
  const calls = [];
  let data = fixture();
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    calls.push({ method: req.method, url: req.url, header: req.headers['x-agent-canvas'], body });
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.write(`data: ${JSON.stringify(data)}\n\n`); }
    if (req.url === '/api/state') return json(data);
    if (req.url.startsWith('/api/session')) return json({ id: 'x', events: [{ t: 1, kind: 'say', text: 'detail line' }], files: ['app.js'] });
    // where Agent Canvas has two of the projects on its map
    if (req.url === '/api/layout') return json({ 'pos2:dir:/x/project-00': [-9000, 0], 'rt5:dir:/x/project-00': [6000, 1], 'pos2:dir:/x/bare': [9000, 3000] });
    // Agent Canvas's search of the activity: the fixture finds its one line in the first agent
    if (req.url.startsWith('/api/activity')) return json({ q: 'x', hits: /detail/.test(req.url) ? { 'claude:0': { t: Date.now() - 60_000, n: 1, text: 'Dijo detail line' } } : {} });
    if (req.url === '/api/config') return json({ contextWarnTokens: 125000 });
    json({ ok: true, editor: 'Test' });
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}
