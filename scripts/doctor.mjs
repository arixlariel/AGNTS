#!/usr/bin/env node
// Comprueba que esta máquina tiene lo necesario para Agent Canvas. Windows, macOS y Linux. Uso: npm run doctor
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeLocalUrl } from '../lib/local.mjs';
import { configuredApiNames } from '../lib/providers.mjs';
import { claudeRoots, codexRoots, antigravityDbs } from '../lib/collectors.mjs';

const out = [];
const ok = (m) => out.push(['OK ', m]), warn = (m) => out.push(['AVISO', m]), bad = (m) => out.push(['FALTA', m]);
const exists = (p) => { try { const st = fs.statSync(p); return st.isDirectory() || st.isFile(); } catch { return false; } };

const [maj, min] = process.versions.node.split('.').map(Number);
(maj > 22 || (maj === 22 && min >= 13)) ? ok(`Node ${process.versions.node}`) : bad(`Node ${process.versions.node}: hace falta 22.13 o superior (https://nodejs.org)`);
try { await import('node:sqlite'); ok('node:sqlite disponible (Antigravity)'); } catch { warn('node:sqlite no disponible: no se leerá Antigravity'); }

claudeRoots().length ? ok('Claude Code: sesiones encontradas') : warn('Claude Code: no hay sesiones (se ignora si no lo usas)');
codexRoots().length ? ok('Codex: sesiones encontradas') : warn('Codex: no hay sesiones (se ignora si no lo usas)');
antigravityDbs().length ? ok('Antigravity: datos encontrados') : warn('Antigravity: no hay datos (se ignora si no lo usas)');

const ollamaUrl = normalizeLocalUrl(process.env.OLLAMA_HOST, 'http://127.0.0.1:11434');
const lmUrl = normalizeLocalUrl(process.env.LM_STUDIO_URL || process.env.LMSTUDIO_HOST, 'http://127.0.0.1:1234');
ollamaUrl ? ok(`Ollama endpoint local: ${ollamaUrl}`) : warn('OLLAMA_HOST ignorado: solo se permiten direcciones loopback');
lmUrl ? ok(`LM Studio endpoint local: ${lmUrl}`) : warn('LM_STUDIO_URL/LMSTUDIO_HOST ignorado: solo se permiten direcciones loopback');
const apis = configuredApiNames();
apis.length ? ok(`APIs detectadas en entorno (solo nombre): ${apis.map((a) => a.varName).join(', ')}`) : ok('APIs externas: ninguna variable detectada en el entorno');

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cfg = path.join(root, 'canvas.config.json');
exists(cfg) ? ok('canvas.config.json presente (ajustes personales)') : ok('canvas.config.json no existe: opcional (por defecto avisa a 150k tokens)');
ok(`MCP local: node "${path.join(root, 'mcp.mjs')}"`);

for (const [k, m] of out) console.log(`${k.padEnd(5)}  ${m}`);
const fails = out.filter(([k]) => k === 'FALTA').length;
console.log(fails ? `\n${fails} cosa(s) por resolver.` : '\nTodo lo imprescindible está listo.');
process.exit(fails ? 1 : 0);
