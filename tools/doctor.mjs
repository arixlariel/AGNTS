#!/usr/bin/env node
// Comprueba que esta máquina tiene lo necesario para Agent Canvas. Windows, macOS y Linux. Uso: npm run doctor
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const line = (tag, text) => console.log(`${tag.padEnd(5)}  ${text}`);

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  line('FALTA', `Node ${process.versions.node}: hace falta 22.13 o superior (https://nodejs.org)`);
  process.exit(1);
}
line('OK', `Node ${process.versions.node}`);

// Los módulos se cargan después de comprobar Node: con uno antiguo fallarían sin explicar por qué
const { antigravityDbs } = await import('../backend/lib/antigravity.mjs');
const { claudeRoots } = await import('../backend/lib/claude.mjs');
const { codexRoots } = await import('../backend/lib/codex.mjs');
const { createConfig } = await import('../backend/lib/config.mjs');
const { openPlan } = await import('../backend/lib/editor.mjs');
const { localUrls } = await import('../backend/lib/local.mjs');
const { apiKeyNames } = await import('../backend/lib/providers.mjs');
const { dataDir } = await import('../backend/lib/storage.mjs');

for (const [name, places] of [['Claude Code', claudeRoots()], ['Codex', codexRoots()], ['Antigravity', antigravityDbs()]]) {
  line(places.length ? 'OK' : 'AVISO', places.length ? `${name}: ${places.join(', ')}` : `${name}: no hay sesiones (se ignora si no lo usas)`);
}

const { ollama, lmstudio } = localUrls();
for (const [name, url] of [['Ollama', ollama], ['LM Studio', lmstudio]]) line(url ? 'OK' : 'AVISO', url ? `${name}: ${url}` : `${name}: dirección ignorada, solo se admite esta misma máquina`);
const keys = apiKeyNames();
line('OK', `Claves de API en el entorno (solo se mira el nombre): ${keys.map((k) => k.name).join(', ') || 'ninguna'}`);

const dir = dataDir(path.join(root, 'data')), { contextWarnTokens, editor } = createConfig(dir).get();
line('OK', `Ajustes y posiciones en ${dir}`);
line('OK', `Aviso de contexto a ${contextWarnTokens.toLocaleString('es')} tokens · las carpetas se abren en ${openPlan('', editor).name}`);
line('OK', `Vista embebida: node "${path.join(root, 'backend', 'mcp.mjs')}"`);
console.log('\nTodo lo imprescindible está listo.');
