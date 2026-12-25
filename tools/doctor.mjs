#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const line = (tag, text) => console.log(`${tag.padEnd(5)}  ${text}`);

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  line('MISS', `Node ${process.versions.node}: 22.13 or later is required (https://nodejs.org)`);
  process.exit(1);
}
line('OK', `Node ${process.versions.node}`);

const { antigravityDbs } = await import('../backend/lib/antigravity.mjs');
const { claudeRoots } = await import('../backend/lib/claude.mjs');
const { codexRoots } = await import('../backend/lib/codex.mjs');
const { createConfig } = await import('../backend/lib/config.mjs');
const { openPlan } = await import('../backend/lib/editor.mjs');
const { localUrls } = await import('../backend/lib/local.mjs');
const { apiKeyNames } = await import('../backend/lib/providers.mjs');
const { dataDir } = await import('../backend/lib/storage.mjs');

for (const [name, places] of [['Claude Code', claudeRoots()], ['Codex', codexRoots()], ['Antigravity', antigravityDbs()]]) {
  line(places.length ? 'OK' : 'WARN', places.length ? `${name}: ${places.join(', ')}` : `${name}: no sessions (ignore if you do not use it)`);
}

const { ollama, lmstudio } = localUrls();
for (const [name, url] of [['Ollama', ollama], ['LM Studio', lmstudio]]) line(url ? 'OK' : 'WARN', url ? `${name}: ${url}` : `${name}: address ignored, only this machine is allowed`);
const keys = apiKeyNames();
line('OK', `API keys in the environment (only the name is read): ${keys.map((k) => k.name).join(', ') || 'none'}`);

const dir = dataDir(path.join(root, 'data')), { contextWarnTokens, editor } = createConfig(dir).get();
line('OK', `Settings and layout in ${dir}`);
line('OK', `Context warning at ${contextWarnTokens.toLocaleString('en')} tokens · folders open in ${openPlan('', editor).name}`);
line('OK', `Embedded view: node "${path.join(root, 'backend', 'mcp.mjs')}"`);
console.log('\nEverything essential is ready.');
