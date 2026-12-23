// Offline simulator: same snapshot shape as Agent Canvas, with a repeating storyline so every visual state shows up.
const PROJECTS = [
  ['atlas-api', 'feat/streaming'], ['lumen-web', 'main'], ['orbit-infra', 'fix/oom'], ['nova-sdk', 'feat/v3'],
  ['quill-docs', 'main'], ['pulse-ios', 'release/2.1'],
];
const TOOLS = ['claude', 'codex', 'antigravity', 'local'];
const TITLES = ['Stream tokens to client', 'Refactor auth middleware', 'Fix flaky integration test', 'Migrate billing schema', 'Profile render loop', 'Write SDK reference', 'Harden CI pipeline', 'Investigate memory leak', 'Design onboarding', 'Port to Swift 6'];
const LINES = ['Read src/router.ts', 'Edit lib/store.mjs', 'Bash npm test', 'Grep "TODO" lib/', 'Write docs/api.md', 'Tests passing: 214/214', 'Planning next step', 'Bash git diff --stat'];

export function createDemo(ingest, { seed = 7 } = {}) {
  let n = seed;
  const rnd = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const now = () => Date.now();
  let serial = 0;
  const make = (pi, status, stateName) => {
    const [project, branch] = PROJECTS[pi];
    return {
      id: `demo:${++serial}`, kind: 'agent', parentId: null, tool: pick(TOOLS), title: TITLES[serial % TITLES.length], project,
      cwd: `/demo/${project}`, branch, git: { isRepo: true, branch, dirty: Math.floor(rnd() * 12), ahead: Math.floor(rnd() * 3), behind: 0 },
      model: 'demo', ctx: { used: Math.floor(20_000 + rnd() * 110_000), max: 200_000 }, steps: Math.floor(rnd() * 400),
      status, state: stateName, lastActive: now() - Math.floor(rnd() * 60_000), events: [{ t: now(), kind: 'tool', text: pick(LINES) }],
    };
  };
  const sessions = [
    make(0, null, 'working'), make(0, null, 'working'), make(0, null, 'working'),
    make(1, null, 'working'), make(1, null, 'idle'),
    make(2, 'error', 'idle'), make(2, null, 'working'),
    make(3, 'waiting', 'idle'), make(3, null, 'working'),
    make(4, null, 'idle'), make(5, 'context', 'working'),
  ];
  sessions[10].ctx.used = 182_000;
  const hitl = [{ id: 'demo-h1', sessionId: sessions[7].id, project: 'nova-sdk', toolName: 'Bash', input: 'npm publish' }];
  sessions[7].hitlPending = hitl[0];

  let tick = 0;
  function frame() {
    tick++;
    for (const s of sessions) {
      if (s.state === 'working' && rnd() < 0.3) {
        s.lastActive = now();
        s.steps++;
        s.ctx.used = Math.min(196_000, s.ctx.used + Math.floor(rnd() * 2500));
        s.events = [...s.events.slice(-7), { t: now(), kind: 'tool', text: pick(LINES) }];
      }
    }
    if (tick % 11 === 0) { const s = pick(sessions.slice(3, 10)); if (!s.hitlPending && s.status !== 'error') s.state = s.state === 'working' ? 'idle' : 'working'; }
    if (tick % 23 === 0) { const s = sessions[5]; s.status = s.status === 'error' ? null : 'error'; s.state = s.status ? 'idle' : 'working'; s.lastActive = now(); }
    if (tick % 17 === 0) {
      if (sessions.length > 13) sessions.pop();
      else sessions.push(make(Math.floor(rnd() * PROJECTS.length), null, 'working'));
    }
    if (tick % 37 === 0 && !hitl.length) wait(sessions[7]);
    publish();
  }
  function wait(s) {
    const h = { id: `demo-h${tick}`, sessionId: s.id, project: s.project, toolName: 'Bash', input: 'git push --force-with-lease' };
    hitl.push(h); s.hitlPending = h; s.status = 'waiting'; s.state = 'idle';
  }
  function publish() {
    const harnesses = TOOLS.map((id) => {
      const own = sessions.filter((s) => s.tool === id);
      return {
        id, label: id, active: own.length > 0, sessions: own.length, working: own.filter((s) => s.state === 'working').length,
        cacheHitPct: id === 'claude' ? 84 : id === 'codex' ? 71 : null,
        quota5h: id === 'codex' ? { pct: 40 + (tick % 45) } : id === 'claude' ? { pct: 22 + (tick % 60) } : null,
        quotaWeek: id === 'codex' ? { pct: 28 } : id === 'claude' ? { pct: 51 } : null,
        tokens5h: own.length * 310_000,
      };
    });
    ingest({ now: now(), demo: true, sessions: sessions.map((s) => ({ ...s, ctx: { ...s.ctx } })), harnesses, hitl: [...hitl], claims: [] });
  }
  publish();
  const id = setInterval(frame, 1000);
  return {
    stop: () => clearInterval(id),
    resolve(hid, decision) {
      const i = hitl.findIndex((h) => h.id === hid);
      if (i < 0) return;
      const s = sessions.find((x) => x.hitlPending?.id === hid);
      hitl.splice(i, 1);
      if (s) { s.hitlPending = null; s.status = null; s.state = decision === 'allow' ? 'working' : 'idle'; s.lastActive = now(); }
      publish();
    },
  };
}
