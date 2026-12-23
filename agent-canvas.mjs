// Which Agent Canvas the office reads. An explicit AGENT_CANVAS_URL is taken as is. Otherwise the one on 4747 is used
// when it serves real sessions; if it is missing or showing its sample data, the Agent Canvas next door is started on 4748.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAIN = 'http://127.0.0.1:4747', OWN = 'http://127.0.0.1:4748';

async function probe(url) {
  try {
    const r = await fetch(`${url}/api/state`, { signal: AbortSignal.timeout(4000) });
    const data = await r.json();
    return r.ok && Array.isArray(data.sessions) ? (data.demo ? 'demo' : 'real') : null;
  } catch { return null; }
}

export async function findAgentCanvas(env = process.env) {
  if (env.AGENT_CANVAS_URL) return { url: env.AGENT_CANVAS_URL };
  if (await probe(MAIN) === 'real') return { url: MAIN };
  const own = await probe(OWN);
  if (own === 'real') return { url: OWN, approvals: false };
  if (own) return { url: MAIN, note: '4748 is taken by an Agent Canvas showing sample data' };
  const dir = path.resolve(env.AGENT_CANVAS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'Agent Canvas'));
  if (!existsSync(path.join(dir, 'server.mjs'))) return { url: MAIN };
  const child = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...env, PORT: '4748' }, stdio: 'ignore' });
  process.on('exit', () => child.kill());
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0));
  return { url: OWN, approvals: false, note: `started the Agent Canvas in ${dir}` };
}
