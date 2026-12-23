// Starts server.mjs on a free port against a given backend.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function start(env, args = []) {
  const child = spawn(process.execPath, ['server.mjs', ...args], { cwd: ROOT, env: { ...process.env, PORT: '0', ...env } });
  return new Promise((done, fail) => {
    child.stdout.on('data', (d) => { const url = String(d).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]; if (url) done({ url, close: () => child.kill() }); });
    child.on('exit', (code) => fail(new Error(`server exited ${code}`)));
  });
}
