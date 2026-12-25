export function demoSnapshot(now = Date.now()) {
  const sessions = [];
  const add = (project, title, extra) => sessions.push({
    id: `demo:${sessions.length}`, tool: ['claude', 'codex', 'antigravity'][sessions.length % 3], kind: 'agent', title, project, cwd: `/demo/${project}`,
    model: 'demo-model', effort: 'high', state: 'idle', firstActive: now - 3_600_000 + sessions.length, lastActive: now - (sessions.length + 1) * 60_000, ctx: { used: 30_000 + sessions.length * 4000, max: 200_000 },
    events: [{ t: now - 120_000, kind: 'user', text: `Work on ${title}` }, { t: now - 60_000, kind: 'tool', text: 'Edit paper.js', open: extra?.state === 'working' }],
    ...extra,
  });
  const working = { state: 'working', status: 'working' };
  add('core', 'Fold the core', working);
  add('core', 'Tighten the threads', working);
  add('core', 'Light the lanterns', {});
  add('refactor', 'Split the module', working);
  add('refactor', 'Dead-end node', { status: 'error', events: [{ t: now - 90_000, kind: 'err', text: 'Error: ECONNREFUSED', of: 'Bash npm test' }] });
  add('refactor', 'Hunt the beetles', { state: 'working', status: 'debug' });
  add('atelier', 'Desk one', working);
  add('atelier', 'Seal the sheet', { status: 'waiting', waitingFor: 'approval' });
  add('atelier', 'Sort the offcuts', {});
  add('mirror', 'Publish the sheet', { state: 'working', status: 'shipped', branch: 'main' });
  add('mirror', 'Mirror the core', working);
  return { now, demo: true, harnesses: [], claims: [], sessions };
}
export const DEMO_PLACES = { 'origami1:dir:/demo/core': [0, 0], 'origami1:dir:/demo/refactor': [1, 2], 'origami1:dir:/demo/atelier': [3, 1], 'origami1:dir:/demo/mirror': [2, 0] };
