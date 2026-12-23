// Starts the office server on a free port against a given upstream.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function startOffice(upstream) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], { env: { ...process.env, PORT: '0', AGENT_CANVAS_URL: upstream } });
  return new Promise((done, fail) => {
    let out = '';
    child.stdout.on('data', (d) => { const m = (out += d).match(/(http:\/\/127\.0\.0\.1:\d+)/); if (m) done({ child, url: m[1] }); });
    child.on('exit', (code) => fail(new Error(`server exited ${code}`)));
  });
}
