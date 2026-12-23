import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './start.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
const html = read('index.html');
const meta = (name) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]+)"`))?.[1];

test('head: language, charset, viewport, title, description and social card', () => {
  assert.match(html, /<html lang="es">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(meta('viewport'), /width=device-width/);
  assert.doesNotMatch(meta('viewport'), /user-scalable=no|maximum-scale/);
  assert.match(html, /<title>[^<]{5,60}<\/title>/);
  const d = meta('description');
  assert.ok(d.length >= 50 && d.length <= 160, `description has ${d.length} characters`);
  for (const p of ['og:title', 'og:description', 'og:type', 'og:locale', 'theme-color', 'color-scheme']) assert.ok(meta(p), p);
});

test('structure and names for screen readers', () => {
  assert.equal(html.match(/<h1/g).length, 1);
  assert.equal(html.match(/<main/g).length, 1);
  for (const tag of html.match(/<(canvas|input|aside|nav|dialog)\b[^>]*>/g)) assert.match(tag, /aria-label="[^"]+"/, tag);
  assert.match(html, /<noscript>/);
});

test('icon, manifest and robots exist and parse', () => {
  assert.match(read('favicon.svg'), /^<svg /);
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.ok(m.name && m.start_url && m.theme_color && m.icons.length);
  assert.match(read('robots.txt'), /Disallow: \/api\//);
});

test('nothing is loaded from outside and no inline script or style', () => {
  assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(html, /<script(?![^>]*src=)|<style| style=| on\w+=/);
  for (const f of fs.readdirSync(path.join(ROOT, 'public'), { recursive: true }).filter((x) => /\.(js|css)$/.test(x))) {
    assert.doesNotMatch(read(f).replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\//, f);
    assert.doesNotMatch(read(f), /innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function|document\.write/, f);
  }
});

test('weight budget', () => {
  const size = (f) => fs.statSync(path.join(ROOT, 'public', f)).size;
  const all = fs.readdirSync(path.join(ROOT, 'public'), { recursive: true }).filter((f) => fs.statSync(path.join(ROOT, 'public', f)).isFile());
  const code = all.filter((f) => /\.(js|css|html)$/.test(f)).reduce((n, f) => n + size(f), 0);
  assert.ok(size('assets/atlas.webp') < 320 * 1024, 'atlas over 320 KB');
  assert.ok(code < 90 * 1024, `code is ${code} bytes`);
});
