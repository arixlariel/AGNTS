import { event, toolEvent } from './events.mjs';
import { DAY, HOUR, MIN, SEC } from './util.mjs';

const FILES = ['server.mjs', 'App.tsx', 'schema.sql', 'router.ts', 'README.md', 'theme.css', 'agent.py'];
const ACTIONS = {
  claude: [['Read', 'file_path'], ['Edit', 'file_path'], ['Grep', 'pattern'], ['Bash', 'command', 'npm run lint']],
  codex: [['exec', 'command', 'rg "webhook" src'], ['apply_patch', 'path'], ['view_image', 'path']],
  antigravity: [['read_file', 'path'], ['edit_file', 'path'], ['run_command', 'command', 'npm run dev']],
};
const MODEL = { claude: 'claude-opus-5-5', codex: 'gpt-5.5-codex', antigravity: 'gemini-3-pro', local: 'llama3:8b' };
const WINDOW = { claude: 1_000_000, codex: 258_400, antigravity: 512_000 };
const GIT = {
  'billing-web': ['feat/billing-v2', 4, 2], identity: ['feat/passkeys', 2, 1], 'studio-site': ['main', 3], 'feature-flags': ['dev/islands', 1, 3],
  'feed-api': ['perf/queries', 0, 0, 1], 'edge-proxy': ['fix/latency', 1], 'ops-tools': ['main', 0], 'sdk-js': ['docs/sdk', 2, 1], 'shop-2025': ['main', 0],
};
const say = (text, ask) => (t) => [event(t, 'say', text, { end: true, ask })];
const run = (command) => (t) => [toolEvent(t, 'Bash', { command })];
const CASES = {
  work: (t) => [event(t - MIN, 'user', 'Go ahead with the plan')],
  done: say('Done: the tests pass and the summary is in the README.'),
  old: say('Draft finished and saved on the branch.'),
  ask: say('I found two ways to do it. Do you prefer the simple one or the full one?', true),
  approve: (t) => [toolEvent(t, 'Bash', { command: 'rm -rf dist' })],
  quota: (t) => [event(t, 'quota', '5h limit', { until: t + 2 * HOUR })],
  error: (t) => [toolEvent(t - SEC, 'Bash', { command: 'docker compose up db' }), event(t, 'err', 'Error: connect ECONNREFUSED 127.0.0.1:5432', { of: 'Bash docker compose up db', end: true })],
  loop: (t) => [3, 2, 1].map((i) => toolEvent(t - i * 8 * SEC, 'exec', { command: 'npm test -- webhooks' })),
  test: run('npm test'), build: run('npm run build'), push: run('git push origin docs/sdk'),
};
const SEED = [
  ['claude', 'Redesign the billing panel', 'billing-web', 'work', 84_000],
  ['codex', 'Fix the payment tests', 'billing-web', 'work', 61_000],
  ['claude', 'Review the migrations', 'billing-web', 'done', 32_000, 0],
  ['claude', 'Move sign-in to passkeys', 'identity', 'ask', 97_000],
  ['codex', 'Webhook endpoint', 'identity', 'loop', 72_000],
  ['claude', 'Landing page animations', 'studio-site', 'work', 141_000],
  ['antigravity', 'Onboarding prototype', 'studio-site', 'done', 58_000],
  ['antigravity', 'Browser preview', 'studio-site', 'done', 21_000, 6],
  ['antigravity', 'First-run settings', 'feature-flags', 'approve', 44_000],
  ['codex', 'Split the scene into modules', 'feature-flags', 'quota', 90_000],
  ['claude', 'Speed up the feed queries', 'feed-api', 'test', 66_000],
  ['local', 'Ollama · llama3', 'feed-api', 'work', 0, 10],
  ['antigravity', 'Investigate the latency', 'edge-proxy', 'error', 39_000],
  ['codex', 'Import customers from CSV', 'ops-tools', 'build', 48_000],
  ['claude', 'Document the SDK', 'sdk-js', 'push', 53_000],
  ['claude', 'First draft of the shop', 'shop-2025', 'old', 47_000],
  ['codex', 'Product catalogue', 'shop-2025', 'old', 35_000],
];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function createDemo() {
  const t0 = Date.now();
  const list = SEED.map(([tool, title, project, how, used, parent], i) => {
    const last = how === 'old' ? t0 - (16 + i) * DAY : how === 'done' ? t0 - (12 + i * 7) * MIN : t0 - (4 + i) * SEC, working = /^(work|test|build|push|loop)$/.test(how), [branch, dirty, ahead = 0, behind = 0] = GIT[project];
    return {
      id: `${tool}:demo-${i}`, tool, title, project, cwd: `/demo/${project}`, branch, git: { branch, dirty, ahead, behind, staged: 0, unstaged: dirty, untracked: 0 }, model: MODEL[tool], effort: tool === 'local' ? '' : ['high', 'medium', 'max'][i % 3], how,
      kind: tool === 'local' ? 'local' : parent != null ? 'thread' : 'agent', ...(parent != null && { parentId: `${SEED[parent][0]}:demo-${parent}` }),
      state: working ? 'working' : 'idle', steps: 20 + i * 13, firstActive: how === 'old' ? last - HOUR : t0 - (SEED.length - i) * HOUR, lastActive: last, events: CASES[how](last), ...(how === 'approve' && { waitingFor: 'approval' }),
      ...(used && { ctx: { used, max: WINDOW[tool] }, cache: { read: Math.round(used * 0.93), write: 0, input: Math.round(used * 0.07), ratio: 0.93 }, usage: { h5: Math.round(used * 0.7), d7: used * 5, read: used * 56, input: used * 60 } }),
      ...(tool === 'codex' && { limits: { h5: { pct: 46, resetsAt: t0 + 2 * HOUR }, week: { pct: 28, resetsAt: t0 + 96 * HOUR }, updatedAt: t0 - HOUR } }),
    };
  });
  return function demo(now = Date.now()) {
    for (const s of list) {
      if (s.how !== 'work' || !ACTIONS[s.tool] || Math.random() < 0.6) continue;
      const [name, key, value = pick(FILES)] = pick(ACTIONS[s.tool]);
      s.events = [...s.events, toolEvent(now, name, { [key]: value })].slice(-14);
      s.lastActive = now;
      s.steps++;
    }
    return list.map((s) => ({ ...s }));
  };
}
