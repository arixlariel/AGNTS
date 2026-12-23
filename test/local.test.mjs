// Rutas, proyectos, modelos locales, API, git, ajustes, disposición y compactación. Pasan igual en Windows, macOS y Linux.
import { DATA, HOME, project, put } from './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createCompaction } from '../lib/compaction.mjs';
import { createConfig } from '../lib/config.mjs';
import { openInEditor, openPlan } from '../lib/editor.mjs';
import { createGitMonitor, parseGitStatus } from '../lib/git.mjs';
import { createHitlQueue } from '../lib/hitl.mjs';
import { patchLayout, readLayout } from '../lib/layout.mjs';
import { normalizeLocalUrl } from '../lib/local.mjs';
import { createProjectResolver, matchProjectFocus } from '../lib/projects.mjs';
import { calledApis, configuredApis } from '../lib/providers.mjs';
import { base, clip, fromFileUri, isCodexScratchDir, isHomeDir, isProjectDir, isScratchDir, pathKey, toolDirs } from '../lib/util.mjs';

const at = (name) => { const d = path.join(DATA, name); fs.mkdirSync(d, { recursive: true }); return d; };

test('rutas de cualquier sistema', () => {
  for (const [p, name] of [['/Users/a/proj/', 'proj'], ['C:\\Users\\a\\proj\\', 'proj'], ['C:/Users/a/proj', 'proj'], ['', '']]) assert.equal(base(p), name);
  assert.ok(fromFileUri('file:///home/a%20b/c').endsWith('a b/c') || process.platform === 'win32');
  assert.equal(fromFileUri('/ya/es/ruta'), '/ya/es/ruta');
  assert.equal(pathKey('/A/b') === pathKey('/a/B'), process.platform !== 'linux');
  assert.deepEqual([isHomeDir('/Users/demo/', '/Users/demo', {}), isHomeDir('/Users/demo/app', '/Users/demo', {}), isHomeDir(HOME)], [true, false, true]);
  for (const p of ['/Users/demo/Documents/Codex/2026-12-20/bue', 'C:\\Users\\demo\\Documents\\Codex\\2026-12-20\\chat\\work']) assert.ok(isCodexScratchDir(p) && !isProjectDir(p, '/Users/demo', {}));
  for (const p of ['/tmp/charla', '/var/folders/81/abc/T/charla', 'C:\\Users\\demo\\AppData\\Local\\Temp\\x']) assert.ok(isScratchDir(p, '/Users/demo'), p);
  assert.ok(isProjectDir('/Users/demo/Desktop/Portfolio', '/Users/demo', {}));
  const dirs = toolDirs('claude', 'CLAUDE_CONFIG_DIR', { home: HOME, env: { CLAUDE_CONFIG_DIR: path.join(HOME, '.claude') } });
  assert.deepEqual(dirs, [path.join(HOME, '.claude'), path.join(HOME, '.config', 'claude')], 'la misma carpeta no se lee dos veces');
});

test('textos: una línea, recortada y sin retener el original', () => {
  assert.equal(clip('  a\n\n b  '), 'a b');
  assert.equal(clip('x'.repeat(50), 10), `${'x'.repeat(9)}…`);
  assert.equal(clip(null), '');
  assert.ok(clip('á'.repeat(1e6), 20).length <= 20);
});

test('proyectos: barras finales, enlaces, carpetas renombradas, alias y erratas', () => {
  const dir = at('proyectos'), real = project('MiProyecto'), s = (cwd) => ({ id: cwd, cwd, project: 'x', lastActive: 1 });
  const one = (cwd) => createProjectResolver(dir)([s(cwd)], Date.now())[0];
  assert.equal(one(real + path.sep).cwd, one(real).cwd);
  assert.equal(one('C:\\Users\\a\\Proyecto\\').project, 'Proyecto');
  if (process.platform !== 'win32') { const link = path.join(HOME, 'code', 'enlace'); fs.symlinkSync(real, link); assert.equal(one(link).cwd, one(real).cwd); }
  const before = project('antes'), after = path.join(HOME, 'code', 'despues');
  one(before); fs.renameSync(before, after);
  assert.equal(one(before).project, 'despues');
  fs.writeFileSync(path.join(dir, 'aliases.json'), JSON.stringify({ '/ya/no/existe': real }));
  assert.equal(one('/ya/no/existe').cwd, one(real).cwd);
  project('Portfolio');
  const typo = createProjectResolver(dir)([s(path.join(HOME, 'code', 'Portfolio')), s(path.join(HOME, 'code', 'Porfolio'))], Date.now());
  assert.equal(typo[0].cwd, typo[1].cwd);
  const list = [{ cwd: '/r/web', project: 'Web', lastActive: 1 }, { cwd: '/r/api', project: 'api', lastActive: 2 }, { cwd: 'local:ias', project: 'Local', lastActive: 3 }];
  assert.deepEqual(['/r/web/', 'dir:/r/web', 'web', 'nada', ''].map((h) => matchProjectFocus(list, h).project), ['Web', 'Web', 'Web', 'api', 'api']);
  assert.equal(matchProjectFocus(list, 'nada', false), null);
  assert.equal(matchProjectFocus([...list, { cwd: '/r/項目 Ñandú', project: '項目 Ñandú', lastActive: 0 }], '項目-ñandu').project, '項目 Ñandú', 'cualquier alfabeto, sin acentos');
  assert.equal(matchProjectFocus([]), null);
});

test('modelos locales solo en esta máquina, y API sin enseñar nunca una clave', () => {
  const url = (s) => normalizeLocalUrl(s, 'http://127.0.0.1:11434');
  for (const [given, asked] of [['', 'http://127.0.0.1:11434'], ['127.0.0.1:9', 'http://127.0.0.1:9'], ['http://localhost:1234/x', 'http://localhost:1234'], ['[::1]:5', 'http://[::1]:5'], ['localhost', 'http://localhost:11434'], ['0.0.0.0', 'http://127.0.0.1:11434'], ['0.0.0.0:7', 'http://127.0.0.1:7'], ['http://[::]:8', 'http://127.0.0.1:8'], ['http://localhost', 'http://localhost']]) assert.equal(url(given), asked, given);
  assert.deepEqual(['http://evil.example:11434', '10.0.0.4', '0.0.0.0.evil.example', 'http://127.0.0.1.evil.example', 'http://localhost@evil.example', 'file:///etc/passwd', '::'].map(url), Array(7).fill(null));
  const keys = configuredApis({ OPENAI_API_KEY: 'valor-secreto', GEMINI_API_KEY: '  ' });
  assert.deepEqual(keys.map((k) => [k.title, k.model]), [['API de OpenAI', 'OPENAI_API_KEY']]);
  assert.ok(!JSON.stringify(keys).includes('valor-secreto'));
  const agent = (...cmds) => ({ id: 'c:1', kind: 'agent', cwd: '/r', project: 'r', state: 'working', events: cmds.map((c) => ({ t: 1000, kind: 'tool', text: c })) });
  assert.deepEqual(calledApis([agent('Bash curl https://api.openai.com/v1/models', 'exec ollama run llama3')], 2000).map((a) => [a.title, a.parentId, a.state]), [['API de OpenAI', 'c:1', 'working'], ['API de Ollama', 'c:1', 'working']]);
  assert.deepEqual(calledApis([agent('Bash grep -r openai .', 'Edit api.openai.com.md', 'Bash pip install anthropic')], 2000), []);
});

test('abrir en editor: el elegido, el primero que haya o el explorador, y nunca ejecuta un archivo', () => {
  const home = at('editor'), touch = (...p) => { const f = path.join(home, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  const bin = path.join(home, 'bin'), plan = (platform, pref, file) => openPlan('/r', pref, file, { platform, home, env: { PATH: bin } });
  // sin ningún editor: la carpeta en el explorador, y de un archivo solo se enseña dónde está
  assert.deepEqual(plan('linux', 'auto', '/r/a/x.sh'), { name: 'el gestor de archivos', cmd: ['xdg-open', '/r/a'] });
  assert.deepEqual(plan('win32', 'cursor', 'C:\\r\\x y.bat').cmd, ['explorer.exe', '/select,"C:\\r\\x y.bat"']);
  touch('Applications', 'Antigravity.app', 'Contents', 'Resources', 'app.asar'); // la versión 2 no lleva editor
  assert.deepEqual(plan('darwin', 'antigravity', '/r/x.command').cmd.slice(0, 2), ['open', '-R']);
  // con editores
  touch('Applications', 'Antigravity IDE.app', 'x'); touch('Applications', 'Cursor.app', 'x');
  const mac = (pref) => plan('darwin', pref, '/r/x.js');
  assert.deepEqual([mac('auto').name, mac('cursor').name, mac('system').name], ['Antigravity IDE', 'Cursor', 'el Finder']);
  assert.deepEqual(mac('cursor').cmd, ['open', '-a', path.join(home, 'Applications', 'Cursor.app'), '/r', '/r/x.js']);
  const code = touch('bin', 'code');
  assert.deepEqual(plan('linux', 'auto', '/r/x.js'), { name: 'VS Code', cmd: [code, '/r', '/r/x.js'] });
  touch('bin', 'code.cmd'); const exe = touch('Code.exe');
  assert.deepEqual(plan('win32', 'code').cmd, [exe, '/r']);

  const dir = project('abre'); touch('fuera.txt');
  assert.deepEqual([['/no/existe'], [dir, 'auto', 'no.js'], [dir, 'auto', path.join(home, 'fuera.txt')], [dir, 'auto', '../abre']].map((a) => openInEditor(...a).error), ['La carpeta ya no existe', 'El archivo ya no existe', 'El archivo está fuera del proyecto', 'El archivo ya no existe']);
});

test('git: lee el estado, también sin rama y en carpetas con espacios', async () => {
  assert.deepEqual(parseGitStatus(['# branch.oid a', '# branch.head feat/x', '# branch.ab +3 -1', '1 M. N... 1 1 1 a b server.mjs', '1 .M N... 1 1 1 a b app.js', '1 MM N... 1 1 1 a b c.js', 'u UU N... 1 1 1 1 a b c d.js', '? notas.txt'].join('\n')), { branch: 'feat/x', dirty: 5, staged: 3, unstaged: 3, untracked: 1, ahead: 3, behind: 1 });
  assert.equal(parseGitStatus('# branch.head (detached)\n').branch, 'sin rama');
  const repo = project('repo con espacios'), plain = project('sin-repo'), poll = createGitMonitor();
  spawnSync('git', ['init', '-b', 'main'], { cwd: repo });
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a');
  // un repositorio ajeno no puede hacer que se ejecute nada
  const trap = path.join(repo, 'trampa');
  spawnSync('git', ['config', 'core.fsmonitor', `touch "${trap}"; false`], { cwd: repo });
  let out = {};
  for (let i = 0; i < 100 && !out[repo]; i++) { out = poll([repo, plain, repo, 'local:ias', '']); await new Promise((r) => setTimeout(r, 30)); }
  assert.deepEqual([out[repo].branch, out[repo].untracked, Object.keys(out)], ['main', 1, [repo]]);
  assert.ok(!fs.existsSync(trap));
});

test('permisos: responden a quien preguntó y caducan sin decidir nada', async () => {
  const awake = setInterval(() => {}, 1000); // la espera no mantiene vivo el proceso, y Node 22 cerraría la prueba a medias
  let changes = 0;
  const q = createHitlQueue({ timeoutMs: 30, onChange: () => { changes++; } });
  const a = q.ask({ session_id: 's1', tool_name: 'Bash', tool_input: { command: `echo ${'x'.repeat(9000)}` } }), b = q.ask({ tool_name: 'Edit', tool_input: { file_path: '/r/a.js' } }), c = q.ask(null);
  assert.deepEqual(q.list().map((h) => [h.sessionId, h.toolName]), [['claude:s1', 'Bash'], ['', 'Edit'], ['', 'acción']]);
  assert.deepEqual([q.list()[0].summary.length, q.list()[0].missing, q.list()[1].summary], [4000, 5005, 'a.js · /r/a.js']);
  assert.deepEqual([q.resolve(a.id, 'deny'), q.resolve(a.id, 'allow')], [true, false]);
  assert.equal((await a.answer).hookSpecificOutput.decision.behavior, 'deny');
  assert.deepEqual([await b.answer, await c.answer, q.list(), changes], [{}, {}, [], 6]);
  const full = createHitlQueue(), ids = Array.from({ length: 60 }, () => full.ask({ tool_input: { command: 'echo hola\nrm -rf \u202eogla', description: 'Saluda' } }));
  assert.equal(full.list().length, 50, 'no se acumulan sin fin');
  assert.equal(full.list()[0].summary, 'echo hola\nrm -rf \ufffdogla', 'se ve lo que se va a ejecutar, no lo que dice que hace');
  assert.deepEqual(await ids[59].answer, {});
  // ningún dato de la llamada se queda sin enseñar
  const seen = createHitlQueue(), look = (tool_input) => { const { id } = seen.ask({ tool_input }), { summary } = seen.list().at(-1); seen.cancel(id); return summary; };
  assert.equal(look({ command: 'ls', description: 'Lista', timeout: 9, dangerouslyDisableSandbox: true }), 'ls\ndangerouslyDisableSandbox: true');
  assert.equal(look({ file_path: '/r/a.js', old_string: 'a\nb', new_string: 'c' }), 'a.js · /r/a.js\nold_string: "a\\nb"\nnew_string: "c"');
  assert.equal(look({ query: 'DROP TABLE x', database: 'prod' }), 'DROP TABLE x\ndatabase: "prod"');
  assert.deepEqual([look({ prompt: 'hola', n: 0 }), look('texto'), look(['a']), look(null), look({})], ['prompt: "hola"\nn: 0', 'texto', '0: "a"', '', '']);
  ids.forEach(({ id }) => full.cancel(id));
  clearInterval(awake);
});

test('ajustes y disposición: solo lo que se entiende, sin perder las posiciones guardadas', () => {
  const dir = at('ajustes'), cfg = createConfig(dir);
  assert.deepEqual(cfg.get(), { contextWarnTokens: 125_000, editor: 'auto' });
  assert.deepEqual(cfg.set({ contextWarnTokens: '80000', editor: 'cursor', otra: 1 }), { contextWarnTokens: 80_000, editor: 'cursor' });
  fs.writeFileSync(path.join(dir, 'canvas.config.json'), '{roto');
  assert.equal(cfg.get().editor, 'auto');

  assert.equal(patchLayout(dir, { 'pos2:dir:/a': [120.04, -340], 'rt5:dir:/a': [500, 0], 'meadow1:s': [12.3, 45] }), 3);
  assert.equal(patchLayout(dir, { 'dir:/a': [-9999, 9999], 'rt5:dir:/a': [510, 0], 'meadow1:s': null, 'item5:nada': null }), 2);
  assert.deepEqual(readLayout(dir), { 'pos2:dir:/a': [120, -340], 'rt5:dir:/a': [510, 0] }, 'lo que no viene no se toca, y null lo olvida');
  assert.equal(patchLayout(dir, JSON.parse('{"__proto__":[1,2],"pos2:x":["a",1],"pos2:y":[1],"pos2:z":[1e9,1],"otra:x":[1,1]}')), 0);
  assert.deepEqual(Object.keys(readLayout(dir)), ['pos2:dir:/a', 'rt5:dir:/a']);
  assert.deepEqual([patchLayout(dir, null), patchLayout(dir, [1]), patchLayout(dir, 'x')], [null, null, null]);
  patchLayout(dir, Object.fromEntries(Array.from({ length: 6000 }, (_, i) => [`item5:${i}`, [1, i]])));
  assert.equal(Object.keys(readLayout(dir)).length, 5000, 'con un tope');
  patchLayout(dir, { 'pos2:dir:/a': [1, 1] });
  assert.deepEqual(readLayout(dir)['pos2:dir:/a'], [1, 1], 'lleno, lo que ya estaba se sigue pudiendo cambiar');
  fs.writeFileSync(path.join(dir, 'canvas.layout.json'), '{"pos2:dir:/a":[1,1],"vieja:dir:/a":[1,1],"rt5:dir:/a":"x"}');
  assert.deepEqual(readLayout(dir), { 'pos2:dir:/a': [1, 1] }, 'lo que ya no se entiende se ignora');
});

test('compactación: ajustes de Claude Code y Codex, y lo que de verdad hizo', () => {
  const cwd = project('compacta'), s = (more) => ({ id: 'x', tool: 'claude', model: 'claude-opus-5-5', cwd, ctx: { used: 1, max: 1_000_000 }, ...more });
  const at = (more, env = {}) => createCompaction({ home: HOME, env })([s(more)])[0].compact;
  assert.deepEqual(at(), { at: 367_000, label: 'por defecto de Claude Code' });
  assert.equal(at({ model: 'claude-haiku-4-5', ctx: { used: 1, max: 200_000 } }).at, 167_000);
  assert.equal(at({ compacted: { at: 372_000 } }).at, 367_000, 'cerca de lo previsto, vale lo previsto');
  assert.deepEqual(at({ compacted: { at: 250_000 } }), { at: 250_000, label: 'donde compactó la última vez' });
  put('.claude/settings.json', JSON.stringify({ env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '50' } }));
  assert.equal(at().at, 200_000);
  put('code/compacta/.claude/settings.json', JSON.stringify({ autoCompactWindow: '300k', env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: 100 } }));
  assert.equal(at().at, 267_000, 'el proyecto manda sobre el usuario');
  const codex = { tool: 'codex', ctx: { used: 1, max: 258_400 } };
  assert.equal(at(codex), undefined);
  put('.codex/config.toml', 'profile = "a"\nmodel_auto_compact_token_limit = 1_000 # x\n[profiles.a]\nmodel_auto_compact_token_limit = 200_000\n');
  assert.equal(at(codex).at, 200_000);
  assert.equal(at({ tool: 'antigravity' }), undefined);
});
