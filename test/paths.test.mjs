import test from 'node:test';
import assert from 'node:assert/strict';
import { base, fromFileUri, pathKey } from '../lib/util.mjs';

test('base() entiende / y \\ y recorta el final', () => {
  assert.equal(base('/Users/a/proj/'), 'proj');
  assert.equal(base('C:\\Users\\a\\proj\\'), 'proj');
  assert.equal(base('C:/Users/a/proj'), 'proj');
  assert.equal(base(''), '');
});
test('fromFileUri() decodifica y respeta rutas normales', () => {
  assert.ok(fromFileUri('file:///home/a%20b/c').endsWith('a b/c'));
  assert.equal(fromFileUri('/ya/es/ruta'), '/ya/es/ruta');
});
test('pathKey() solo ignora mayúsculas en win32/darwin', () => {
  const same = pathKey('/A/b') === pathKey('/a/B');
  assert.equal(same, process.platform === 'win32' || process.platform === 'darwin');
});
