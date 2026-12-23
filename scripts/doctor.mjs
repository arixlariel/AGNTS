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
const { antigravityDbs } = await import('../lib/antigravity.mjs');
const { claudeDirs, claudeRoots } = await import('../lib/claude.mjs');
const { codexRoots } = await import('../lib/codex.mjs');
const { createConfig } = await import('../lib/config.mjs');
const { openPlan } = await import('../lib/editor.mjs');
const { localUrls } = await import('../lib/local.mjs');
const { apiKeyNames } = await import('../lib/providers.mjs');
const { dataDir, readJsonCached } = await import('../lib/storage.mjs');

for (const [name, places] of [['Claude Code', claudeRoots()], ['Codex', codexRoots()], ['Antigravity', antigravityDbs()]]) {
  line(places.length ? 'OK' : 'AVISO', places.length ? `${name}: ${places.join(', ')}` : `${name}: no hay sesiones (se ignora si no lo usas)`);
}

const hooked = claudeDirs().some((d) => JSON.stringify(readJsonCached(path.join(d, 'settings.json')).hooks?.PermissionRequest || '').includes('/api/hooks/claude'));
line(hooked ? 'OK' : 'AVISO', `Permisos de Claude Code en el lienzo: ${hooked ? 'conectados' : 'sin conectar, opcional (docs/AGENT_SETUP.md)'}`);

const { ollama, lmstudio } = localUrls();
for (const [name, url] of [['Ollama', ollama], ['LM Studio', lmstudio]]) line(url ? 'OK' : 'AVISO', url ? `${name}: ${url}` : `${name}: dirección ignorada, solo se admite esta misma máquina`);
const keys = apiKeyNames();
line('OK', `Claves de API en el entorno (solo se mira el nombre): ${keys.map((k) => k.name).join(', ') || 'ninguna'}`);

const dir = dataDir(root), { contextWarnTokens, editor } = createConfig(dir).get();
line('OK', `Ajustes y posiciones en ${dir}`);
line('OK', `Aviso de contexto a ${contextWarnTokens.toLocaleString('es')} tokens · las carpetas se abren en ${openPlan('', editor).name}`);
line('OK', `Vista embebida: node "${path.join(root, 'mcp.mjs')}"`);
console.log('\nTodo lo imprescindible está listo.');
