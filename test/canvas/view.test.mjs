import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildView } from '../../backend/lib/view.mjs';

test('la vista embebida incluye todos los módulos y su código es válido', () => {
  const html = buildView(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'front', 'canvas'));
  const code = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  new vm.Script(code);
  for (const [, name] of code.matchAll(/= __m\['([\w.-]+)'\];/g)) assert.ok(code.includes(`__m['${name}'] = (() =>`), `falta ${name}`);
  assert.ok(!/<script[^>]+src=|<link[^>]+stylesheet/.test(html));
  assert.ok(code.includes('ui/notifications/tool-input'));
  assert.ok(code.includes('ui/notifications/tool-result'));
  assert.ok(code.includes('/api/focus'));
  assert.ok(code.includes('window.__canvasInline'));
});
