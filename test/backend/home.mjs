// Carpeta de usuario falsa. Hay que importarla antes que nada de lib/: así ninguna prueba lee ni escribe nada de verdad.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const HOME = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-canvas-')));
export const DATA = path.join(HOME, 'datos');
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'GEMINI_HOME', 'XDG_CONFIG_HOME', 'APPDATA', 'OLLAMA_HOST', 'LM_STUDIO_URL', 'LMSTUDIO_HOST', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY']) delete process.env[k];
Object.assign(process.env, { HOME, USERPROFILE: HOME, AGENT_CANVAS_DATA: DATA });
fs.mkdirSync(DATA);
process.on('exit', () => fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 3 }));

export const iso = (t) => new Date(t).toISOString();
export const jsonl = (list) => list.map((x) => `${JSON.stringify(x)}\n`).join('');
/** Escribe un archivo en la carpeta falsa y devuelve su ruta. */
export function put(rel, content) {
  const file = path.join(HOME, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}
/** Carpeta de proyecto dentro de la falsa. */
export const project = (name) => { const dir = path.join(HOME, 'code', name); fs.mkdirSync(dir, { recursive: true }); return dir; };

/** Lanza un programa del repositorio y espera a que acabe. */
export const run = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }), out = { stdout: '', stderr: '' };
  for (const k of ['stdout', 'stderr']) p[k].on('data', (c) => { out[k] += c; });
  p.on('close', (code) => resolve({ code, ...out }));
});
