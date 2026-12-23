// A stand-in for Agent Canvas with awkward data: many projects, hostile strings, missing fields.
import http from 'node:http';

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

export function fakeCanvas(data = fixture()) {
  const calls = [], streams = new Set();
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    calls.push({ method: req.method, url: req.url, header: req.headers['x-agent-canvas'], body });
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); streams.add(res); return res.write(`data: ${JSON.stringify(data)}\n\n`); }
    if (req.url === '/api/state') return json(data);
    if (req.url.startsWith('/api/session')) return json({ id: 'x', events: Array.from({ length: 60 }, (_, i) => ({ t: Date.now() - (60 - i) * 1000, kind: 'say', text: `línea ${i}` })), files: [] });
    if (req.url.startsWith('/api/activity')) return json({ q: 'x', hits: /zanahoria/.test(req.url) ? { 'claude:0': { t: Date.now(), n: 1, text: 'Dijo zanahoria' } } : {} });
    if (req.url === '/api/config') return json({ contextWarnTokens: 125_000 });
    json({ ok: true, editor: 'Test' });
  });
  const push = (next) => { data = next; for (const s of streams) s.write(`data: ${JSON.stringify(data)}\n\n`); };
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ server, calls, push, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}
