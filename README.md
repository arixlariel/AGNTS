# Agent Canvas
Un lienzo vivo con tus sesiones de Claude Code, Codex y Antigravity. Cada proyecto (carpeta) es una mancha de acuarela, cada conversacion un item, y el estilo visual (tinta, arrecife, jardin, sistema solar) cambia segun el tipo de trabajo. Todo es local y de solo lectura: nada sale de tu maquina.

## Instalación con tu agente de IA
Lee [docs/AGENT_SETUP.md](docs/AGENT_SETUP.md): trae la lista de dependencias de cada sistema y un prompt para que tu agente lo deje todo listo. `npm run doctor` comprueba tu máquina.

## Uso
node server.mjs (puerto 4747, o PORT=XXXX node server.mjs). Con --demo usa datos de ejemplo. Requiere Node 22.13 o superior.

## Dentro del chat (MCP App)
`mcp.mjs` es un servidor MCP (stdio, sin puertos ni dependencias) que dibuja el mismo lienzo dentro del programa. Registralo una vez con la ruta completa a `mcp.mjs` y pide "ensename el lienzo". Los datos viajan por el propio programa, no por localhost.

| Programa | Registro | Donde se ve |
|---|---|---|
| Antigravity (app) | entrada `agent-canvas` en `~/.gemini/config/mcp_config.json`: `{"command":"node","args":["/ruta/mcp.mjs"]}` | en el chat y en el panel lateral |
| Codex (app de escritorio) | `codex mcp add agent-canvas -- node /ruta/mcp.mjs` y `enable_mcp_apps = true` en `[features]` de `~/.codex/config.toml` | en el chat |
| Claude Code (app, pestana Code) | `.mcp.json` de este proyecto (ya incluido) | en el chat, si tu version lo dibuja |
| Terminales (CLI de los tres) | no dibujan vistas | usa `node server.mjs` |

En Windows las rutas son del tipo `C:\\ruta\\mcp.mjs`; en Linux y macOS, `/ruta/mcp.mjs`. Probado solo con un anfitrion simulado en macOS; falta confirmarlo dentro de cada programa.

## Que funciona (probado con datos reales)
- Lectura de sesiones de Claude Code (incluidos subagentes `subagents/agent-*.jsonl`), Codex (`CODEX_HOME`, `~/.codex`, `$XDG_CONFIG_HOME/codex`) y Antigravity (`GEMINI_HOME`, `~/.gemini`), agrupadas por carpeta; la misma carpeta en varias herramientas es un solo proyecto. Se descartan las conversaciones sueltas y las abiertas directamente en `$HOME`.
- Harnesses locales (Ollama y LM Studio) configurables vía `OLLAMA_HOST` y `LM_STUDIO_URL`/`LMSTUDIO_HOST` (solo loopback).
- Detección de APIs configuradas (solo presencia de variable de entorno, nunca su valor) y de scripts que llaman a APIs/modelos locales desde sesiones activas.
- Estados por item: espera, contexto lleno (umbral en canvas.config.json, por defecto 125k tokens) y commit/push; hilos de Antigravity.
- Camara (zoom en el cursor, WASD / flechas, Enter y Retroceso, doble clic), menu de proyectos y menu de debug con la tecla de acento grave.

## Heuristicas (funcionan, pero deducen el estado)
- Build, deploy, tests, seguridad y SEO se deducen del texto de los comandos recientes; en Codex muchos comandos llegan como codigo JavaScript sin comando legible y no se detectan.
- "Esperando" en Claude se deduce de una herramienta sin resolver; Codex no expone aprobaciones.

## No verificado todavia
- Color de error y de cuota: los eventos de Codex se leen de datos reales, pero aun no se ha visto un item con esos colores.
- Hilos derivados de Codex.
- Ollama y LM Studio: detectados por sus servidores locales (`OLLAMA_HOST`, por defecto `127.0.0.1:11434`, y `LM_STUDIO_URL`/`LMSTUDIO_HOST`, por defecto `127.0.0.1:1234`, siempre solo loopback); probado solo con un servidor simulado, no con los programas reales.
- Scripts que llaman a APIs y subagentes de Claude Code: implementados y cubiertos por tests sintéticos; falta contrastarlos contra más casos reales en macOS, Linux y Windows.
- Rendimiento con muchisimas sesiones y en GPUs distintas.

## Limitaciones conocidas
- Al abrir la pagina, el lienzo va a tirones uno o dos segundos mientras dibuja los items.

## Estado y umbrales (vista lienzo)
- Cada item muestra una frase de estado ("Necesita tu aprobación", "Límite de 5h alcanzado", "Necesita compactación", "Error en …", "Escribiendo código en …", "Terminó hace …"). La lógica está en `public/status.js`.
- El aviso de contexto se dispara por defecto a los **125k tokens** (configurable en `canvas.config.json` con `contextWarnTokens`, sin menú de ajustes en la interfaz).
- Las notificaciones de escritorio nativas están deprecadas y se han retirado del servidor y la interfaz; cada proyecto/herramienta debe gestionar sus propios avisos.
- La compactación real la decide cada herramienta y esta app no la cambia: la **lee** y la vuelve a leer cada 2 s por conversación (`lib/compaction.mjs`).
  - Claude Code: `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, `autoCompactWindow` y `modelSettings` en los ajustes administrados, `.claude/settings.local.json`, `.claude/settings.json` del proyecto de cada sesión y `~/.claude/settings.json`. Si la conversación compactó sola después del último cambio, manda lo observado en su transcripción (cubre `--autocompact` y variables de la terminal).
  - Codex: `model_auto_compact_token_limit` en `.codex/config.toml` del proyecto y en `~/.codex/config.toml`.
  - Antigravity: no expone contexto ni ajuste.
- El aviso de contexto es un umbral fijo en tokens (125k por defecto) y se complementa con el aviso de compactación inminente al 95% de la compactación real.

## Compatibilidad (Windows · macOS · Linux)
Node ≥ 22.13, sin dependencias nativas. `npm test` (`node --test`) y el CI (`.github/workflows/ci.yml`) corren en los tres sistemas.

| | Windows | macOS | Linux |
|---|---|---|---|
| Claude Code | `%USERPROFILE%\.claude` o `CLAUDE_CONFIG_DIR` | `~/.claude` o `CLAUDE_CONFIG_DIR` | `~/.claude`, `$XDG_CONFIG_HOME/claude` o `CLAUDE_CONFIG_DIR` |
| Codex | `%USERPROFILE%\.codex` o `CODEX_HOME` | `~/.codex` o `CODEX_HOME` | `~/.codex` o `CODEX_HOME` |
| Antigravity | `%USERPROFILE%\.gemini\antigravity*` (sin verificar) | `~/.gemini/antigravity*` | `~/.gemini/antigravity*` |
| `--open` | `cmd /c start` | `open` | `xdg-open` (si falta, abre la URL a mano) |
| Rutas | `\` y `/`, `file:///C:/…`, sin distinguir mayúsculas | sin distinguir mayúsculas | distingue mayúsculas |

Límites conocidos: en Windows el seguimiento de carpetas renombradas por inodo es menos fiable (NTFS/ReFS); WSL no se mezcla con Windows; en equipos lentos sin aceleración por hardware, el renderizado Canvas 2D puede ir más lento con muchos clústeres.

## Antes de subir a GitHub
```bash
npm run check   # sintaxis, secretos, rutas/correos personales, archivos grandes, pruebas y .gitignore
```
`canvas.config.json`, `.canvas-folders.json` y `aliases.json` contienen datos locales y están en `.gitignore`. Al subir, el CI corre `npm run check` y un arranque real en `--demo` en Ubuntu, macOS y Windows con Node 22.13 y 24.

## Licencia
Mozilla Public License 2.0 (MPL-2.0). © Ariel Bustillo León. Ver [LICENSE](LICENSE).
