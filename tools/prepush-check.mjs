#!/usr/bin/env node
// Comprobaciones antes de subir a GitHub. Funciona igual en Windows, macOS y Linux. Uso: npm run check
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const problems = [];
const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20 }).stdout || '';

// Lo que se sube: los archivos con versión y los nuevos que no están ignorados
const files = [...new Set(git('ls-files', '-co', '--exclude-standard', '-z').split('\0'))].filter((f) => f && fs.existsSync(path.join(ROOT, f)));
if (!files.length) problems.push('Esta carpeta no es un repositorio de git');

// 1. Secretos y datos personales, en los archivos y en los commits que aún no se han subido
const user = os.userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PRIVATE = [
  ['Posible secreto', /sk-[A-Za-z0-9_-]{20,}|gh[opsu]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16}|xox[abp]-[0-9A-Za-z-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Ruta personal', new RegExp(`[\\\\/](?:Users|home)[\\\\/]${user}\\b`, 'i')],
  ['Correo personal', /[\w.+-]+@(?:gmail|outlook|hotmail|icloud|yahoo)\.com/i],
];
const scan = (text, where) => { for (const [what, re] of PRIVATE) if (re.test(text)) problems.push(`${what} en ${where}`); };
for (const f of files) {
  const { size } = fs.statSync(path.join(ROOT, f));
  if (size > 1e6) problems.push(`Archivo de ${(size / 1e6).toFixed(1)} MB: ${f}`);
  else scan(fs.readFileSync(path.join(ROOT, f), 'latin1'), f);
}
for (const id of git('rev-list', 'HEAD', '--not', '--remotes').split('\n').filter(Boolean)) scan(git('show', '--format=%an %ae %cn %ce%n%B', id), `el commit ${id.slice(0, 7)}`);

// 2. Lo que es solo de esta máquina, y la promesa de no depender de nada
for (const f of ['canvas.config.json', 'canvas.layout.json', 'canvas.claims.json', '.canvas-folders.json', 'aliases.json']) if (files.some((x) => path.basename(x) === f)) problems.push(`${f} se subiría y es solo de esta máquina`);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
// el backend y Canvas se quedan sin dependencias; three es solo para dibujar Ferrofluid y Origami
if (Object.keys(pkg.dependencies || {}).some((d) => d !== 'three')) problems.push('package.json declara dependencias que no son three');

// 3. Sintaxis y pruebas, a la vez
const node = (...args) => new Promise((resolve) => { execFile(process.execPath, args, { cwd: ROOT, maxBuffer: 64 << 20 }, (error, stdout, stderr) => resolve(error ? stdout + stderr : '')); });
const queue = files.filter((f) => /\.m?js$/.test(f));
const checkSyntax = async () => { for (let f; (f = queue.pop());) { const out = await node('--check', f); if (out) problems.push(`Sintaxis de ${f}:\n${out.trim()}`); } };
const tests = node('--test', '--test-reporter=spec', 'test/**/*.test.mjs').then((out) => { if (out) problems.push(`Fallan las pruebas:\n${out.split('failing tests:').at(-1).trim()}`); });
await Promise.all([tests, ...Array.from({ length: Math.max(2, os.availableParallelism() >> 1) }, checkSyntax)]);

console.log(`${process.platform} · Node ${process.versions.node} · ${files.length} archivos`);
for (const p of problems) console.log(`  ✗ ${p}`);
console.log(problems.length ? `\n${problems.length} problema(s). No subas todavía.` : '\nTodo en orden para subir.');
process.exitCode = problems.length ? 1 : 0;
