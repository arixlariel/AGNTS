// Before pushing: syntax, secrets, personal paths and e-mails, big files, and the unit tests.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = spawnSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
const files = git.status === 0 ? git.stdout.split('\n').filter(Boolean) : [];
const problems = [];
if (!files.length) problems.push('not a git repository');
const RULES = [[/(sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)/, 'secret'], [/\/(Users|home)\/(?!demo\b)[a-z][\w.-]+\//i, 'personal path'], [/[\w.+-]+@(gmail|hotmail|outlook|icloud|yahoo)\.\w+/i, 'personal e-mail']];
for (const f of files) {
  const full = path.join(ROOT, f), size = fs.statSync(full, { throwIfNoEntry: false })?.size;
  if (size === undefined) continue;
  if (size > 800 * 1024) problems.push(`${f}: ${(size / 1024) | 0} KB`);
  if (/\.(webp|jpg|png)$/.test(f)) continue;
  const text = fs.readFileSync(full, 'utf8');
  for (const [re, what] of RULES) if (re.test(text) && f !== 'tools/check.mjs') problems.push(`${f}: ${what}`);
  if (/\.m?js$/.test(f)) try { execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' }); } catch (e) { problems.push(`${f}: ${String(e.stderr).split('\n')[4] || 'syntax'}`); }
}
const tests = spawnSync(process.execPath, ['--test', ...fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.mjs')).map((f) => `test/${f}`)], { cwd: ROOT, stdio: 'inherit' });
if (tests.status) problems.push('tests failed');
console.log(problems.length ? `\n✗ ${problems.join('\n✗ ')}` : `\n✓ ${files.length} files ready to push`);
process.exit(problems.length ? 1 : 0);
