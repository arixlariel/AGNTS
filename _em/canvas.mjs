// Which Agent Canvas is read. AGENT_CANVAS_URL is taken as is; otherwise the one on 4747 if it has real sessions, and if
// it is missing or showing sample data, the Agent Canvas next door is started on 4748 and stopped on exit.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), MAIN = 'http://127.0.0.1:4747', OWN = 'http://127.0.0.1:4748';
export const canvasDir = (env = process.env) => path.resolve(env.AGENT_CANVAS_DIR || path.join(ROOT, '..', 'Agent Canvas'));

async function probe(url) {
  try {
    const r = await fetch(`${url}/api/state`, { signal: AbortSignal.timeout(4000) }), data = await r.json();
    return r.ok && Array.isArray(data.sessions) ? (data.demo ? 'demo' : 'real') : null;
  } catch { return null; }
}

export async function findCanvas(env = process.env) {
  if (env.AGENT_CANVAS_URL) return { url: env.AGENT_CANVAS_URL };
  if (await probe(MAIN) === 'real') return { url: MAIN };
  if (await probe(OWN) === 'real') return { url: OWN };
  const dir = canvasDir(env);
  if (!existsSync(path.join(dir, 'server.mjs'))) return { url: MAIN, note: `no está en ${dir}; arráncalo o indica AGENT_CANVAS_DIR` };
  const child = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...env, PORT: '4748' }, stdio: 'ignore' });
  process.on('exit', () => child.kill());
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0));
  return { url: OWN, note: `arrancado desde ${dir}` };
}
