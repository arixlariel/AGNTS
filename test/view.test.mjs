import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildView } from '../lib/view.mjs';
import { matchProjectFocus } from '../lib/projects.mjs';

test('la vista embebida incluye todos los módulos y su código es válido', () => {
  const html = buildView(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public'));
  const code = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  new vm.Script(code);
  for (const [, name] of code.matchAll(/= __m\['([\w.-]+)'\];/g)) assert.ok(code.includes(`__m['${name}'] = (() =>`), `falta ${name}`);
  assert.ok(!/<script[^>]+src=|<link[^>]+stylesheet/.test(html));
  assert.ok(code.includes('ui/notifications/tool-input'));
  assert.ok(code.includes('ui/notifications/tool-result'));
  assert.ok(code.includes('/api/focus'));
  assert.ok(code.includes('window.__canvasInline'));
});

test('matchProjectFocus resuelve por ruta, nombre, o sesión más reciente sin virtuales', () => {
  const sessions = [
    { cwd: '/repo/alpha', project: 'Alpha', lastActive: 100 },
    { cwd: '/repo/agent-canvas', project: 'Agent Canvas', lastActive: 300 },
    { cwd: 'local:ias', project: 'IAs locales', lastActive: 900 },
  ];
  assert.deepEqual(matchProjectFocus(sessions, '/repo/alpha/'), { key: 'dir:/repo/alpha', project: 'Alpha', cwd: '/repo/alpha' });
  assert.deepEqual(matchProjectFocus(sessions, 'dir:/repo/alpha'), { key: 'dir:/repo/alpha', project: 'Alpha', cwd: '/repo/alpha' });
  assert.deepEqual(matchProjectFocus(sessions, 'agent canvas'), { key: 'dir:/repo/agent-canvas', project: 'Agent Canvas', cwd: '/repo/agent-canvas' });
  assert.deepEqual(matchProjectFocus(sessions, ''), { key: 'dir:/repo/agent-canvas', project: 'Agent Canvas', cwd: '/repo/agent-canvas' });
  assert.equal(matchProjectFocus([{ cwd: 'local:apis', project: 'APIs', lastActive: 1 }]), null);
});
