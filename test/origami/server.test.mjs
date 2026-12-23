import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve } from '../serve.mjs';
import { patchLayout, readLayout } from '../../backend/lib/layout.mjs';

test('serves the page, its modules and three with a strict policy', async () => {
  const app = await serve('origami', { api: () => ({ status: 200, data: {} }), stream: (res) => res.end() });
  try {
    const page = await fetch(app.url), html = await page.text(), csp = page.headers.get('content-security-policy');
    assert.match(html, /<script type="importmap">/);
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /unsafe/);
    for (const p of ['/app.js', '/data/world.js', '/engine/stage.js', '/ui/panel.js', '/shared/status.js', '/vendor/three/build/three.webgpu.js', '/vendor/three/examples/jsm/tsl/display/GTAONode.js']) assert.equal((await fetch(app.url + p)).status, 200, p);
  } finally { app.close(); }
});

test('no inline code and nothing from outside', () => {
  const root = path.resolve(import.meta.dirname, '../../front/origami');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /https?:\/\/|<script(?![^>]*src=)|<style| style=| on\w+=/);
  for (const f of fs.readdirSync(root, { recursive: true }).filter((x) => /\.(js|css)$/.test(x))) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8').replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\/|innerHTML|outerHTML|\beval\(/, f);
  }
});

test('the places of the clusters are kept by the common backend', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'origami-'));
  try {
    assert.equal(patchLayout(dir, { 'origami1:dir:/a': [3, 1], 'other:dir:/a': [1, 1] }), 1);
    assert.deepEqual(readLayout(dir), { 'origami1:dir:/a': [3, 1] });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
