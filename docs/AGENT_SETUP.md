# Instalar AGNTS

El backend y Canvas no tienen dependencias; Ferrofluid y Origami necesitan `npm install` para dibujar (three). Descárgalo con `git clone https://github.com/arixlariel/AGNTS.git` y sigue los pasos a mano dentro de su carpeta, o abre en ella Claude Code, Codex o Antigravity y pega el [prompt del final](#prompt-para-tu-agente).

1. Instala [Node](https://nodejs.org) 22.13 o superior. `node --version` dice cuál tienes.
2. `npm run doctor` comprueba la máquina: qué herramientas encuentra, dónde guardan sus sesiones y con qué se abren las carpetas.
3. `npm install` y `npm start`. Abre `http://127.0.0.1:4747` (Canvas), `:4795` (Ferrofluid) o `:4798` (Origami).

Sin ninguna conversación de Claude Code, Codex o Antigravity se muestran datos de ejemplo.

## Ajustes

Ninguno es obligatorio. Los archivos se guardan en `data/`, o en la carpeta que diga la variable `AGENT_CANVAS_DATA`, y están en `.gitignore`.

| Archivo | Qué contiene |
|---|---|
| `canvas.config.json` | `contextWarnTokens`: tokens a partir de los que un agente se pone azul (125000). `editor`: con qué se abren las carpetas: `auto`, `antigravity`, `cursor`, `code` o `system` (el explorador de archivos) |
| `aliases.json` | Casi nunca hace falta: las carpetas que cambian de ruta se siguen solas. Es para las que cambiaron antes de que Agent Canvas las viera, o al pasar a otro disco: `{ "/ruta/vieja": "/ruta/nueva" }` |
| `canvas.layout.json`, `canvas.claims.json`, `.canvas-folders.json` | Disposición del lienzo, reservas entre agentes y carpetas conocidas. Los escribe el programa |

## Cuándo compactará

El lienzo enseña a cuántos tokens compactará cada conversación. Solo lo lee, nunca lo cambia, y lo vuelve a mirar cada 10 segundos.

- **Claude Code**: `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `autoCompactWindow`, `modelSettings` y `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, en los ajustes administrados, los del proyecto y los tuyos. Sin ninguno, el valor de serie.
- **Codex**: `model_auto_compact_token_limit`, en el `.codex/config.toml` del proyecto o en el tuyo. Sin él no se sabe.
- **Antigravity**: no lo dice.

Si la conversación ya compactó sola a otra altura, manda lo que hizo de verdad.

## Prompt para tu agente

````text
Quiero dejar funcionando AGNTS en esta máquina. Está en la carpeta actual. Lee README.md y docs/AGENT_SETUP.md y haz esto, preguntándome antes de instalar nada con permisos de administrador:

1. Ejecuta `node --version`. Si es menor que 22.13, dime cómo actualizar en mi sistema y espera a que lo haga yo.
2. Ejecuta `npm run doctor` y explícame cada línea FALTA o AVISO con palabras sencillas.
3. Ejecuta `npm install` y arranca `npm start` (o `node backend/server.mjs --demo` si no tengo conversaciones de ninguna herramienta) y dime las direcciones.
4. Pídeme que la abra y confirme que se ven las vistas.
5. Resume qué funciona y qué no, sin dar por hecho nada que no hayas comprobado.

No cambies archivos del repositorio ni mis ajustes salvo que yo te lo pida.
````
