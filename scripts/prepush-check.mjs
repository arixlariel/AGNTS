#!/usr/bin/env node
// Comprobaciones antes de subir a GitHub. Funciona igual en Windows, macOS y Linux. Uso: npm run check
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems = [], warns = [];
const SKIP_DIR = new Set(['.git', 'node_modules', 'previews']);
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(p); } else files.push(p); } })(ROOT);
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

// 1. Sintaxis de cada módulo
for (const f of files.filter((p) => /\.(mjs|js)$/.test(p))) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) problems.push(`Sintaxis: ${rel(f)}\n${r.stderr.trim()}`);
}
// 2. Datos personales y secretos en archivos de texto que se suben
const ignored = new Set(fs.existsSync(path.join(ROOT, '.gitignore')) ? fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : []);
const globToRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$');
const ignoredRules = [...ignored].map((g) => ({ raw: g, dir: g.replace(/\/$/, '') + '/', re: g.includes('*') ? globToRe(g) : null }));
const isIgnored = (r) => ignoredRules.some((g) => r === g.raw || r.startsWith(g.dir) || (g.re && (g.re.test(r) || g.re.test(path.basename(r)))));
const user = os.userInfo().username;
const SECRET = /(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|xox[bp]-[0-9A-Za-z-]{10,})/;
const PERSONAL = [new RegExp(`[\\\\/](Users|home)[\\\\/]${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), /[\w.+-]+@(gmail|outlook|hotmail|icloud)\.com/i];
for (const f of files) {
  const r = rel(f);
  if (isIgnored(r) || r === 'scripts/prepush-check.mjs') continue;
  const st = fs.statSync(f);
  if (st.size > 1_000_000) warns.push(`Archivo grande (${(st.size / 1e6).toFixed(1)} MB): ${r}. Considera no subirlo o usar Git LFS.`);
  if (st.size > 2_000_000 || /\.(png|jpg|gif|ico|woff2?)$/i.test(f)) continue;
  const txt = fs.readFileSync(f, 'utf8');
  if (SECRET.test(txt)) problems.push(`Posible secreto en ${r}`);
  if (PERSONAL.some((re) => re.test(txt))) problems.push(`Ruta o correo personal en ${r}`);
  if (/\r\n/.test(txt) && !/\.(bat|cmd)$/.test(f)) warns.push(`Saltos de línea CRLF en ${r} (.gitattributes los normaliza al subir)`);
}
// 3. Archivos locales que no deben estar versionados
for (const f of ['canvas.config.json', 'canvas.layout.json', 'canvas.claims.json', '.canvas-folders.json', 'aliases.json']) if (fs.existsSync(path.join(ROOT, f)) && !ignored.has(f)) problems.push(`${f} existe y no está en .gitignore`);
// 4. Requisitos del proyecto
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
if (!pkg.engines?.node) problems.push('package.json sin engines.node');
if (!fs.existsSync(path.join(ROOT, 'LICENSE'))) warns.push(`Falta LICENSE (package.json declara ${pkg.license || 'ninguna'}).`);
if (!fs.existsSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'))) problems.push('Falta .github/workflows/ci.yml');
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) warns.push(`Node ${process.versions.node}: Antigravity necesita ≥ 22.13`);
// 5. Pruebas
const t = spawnSync(process.execPath, ['--test'], { cwd: ROOT, encoding: 'utf8' });
if (t.status !== 0) problems.push('Fallan las pruebas (npm test):\n' + (t.stdout || '').split('\n').filter((l) => /not ok|# fail|error/i.test(l)).slice(0, 15).join('\n'));

console.log(`Plataforma: ${process.platform} · Node ${process.versions.node} · ${files.length} archivos revisados`);
for (const w of warns) console.log('  ! ' + w);
for (const p of problems) console.log('  ✗ ' + p);
console.log(problems.length ? `\n${problems.length} problema(s). No subas todavía.` : '\nTodo en orden para subir.');
process.exit(problems.length ? 1 : 0);
