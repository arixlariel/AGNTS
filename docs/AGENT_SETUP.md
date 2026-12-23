# Instalar Agent Canvas

No hay dependencias de npm. Sigue los pasos a mano o pega el [prompt del final](#prompt-para-tu-agente) en Claude Code, Codex o Antigravity, abierto en la carpeta del repositorio.

1. Instala [Node](https://nodejs.org) 22.13 o superior. `node --version` dice cuál tienes.
2. `npm run doctor` comprueba la máquina: qué herramientas encuentra, dónde guardan sus sesiones y qué queda sin conectar.
3. `node server.mjs` y abre `http://127.0.0.1:4747`.

Sin ninguna conversación de Claude Code, Codex o Antigravity se muestran datos de ejemplo.

## Ajustes

Ninguno es obligatorio. Los archivos se guardan junto al programa, o en la carpeta que diga la variable `AGENT_CANVAS_DATA`, y están en `.gitignore`.

| Archivo | Qué contiene |
|---|---|
| `canvas.config.json` | `contextWarnTokens`: tokens a partir de los que un agente se pone azul (125000). `editor`: con qué se abren las carpetas: `auto`, `antigravity`, `cursor`, `code` o `system` (el explorador de archivos) |
| `aliases.json` | Lo escribes tú si una carpeta de proyecto cambió de sitio y no se reconoce sola: `{ "/ruta/vieja": "/ruta/nueva" }` |
| `canvas.layout.json`, `canvas.claims.json`, `.canvas-folders.json` | Disposición del lienzo, reservas entre agentes y carpetas conocidas. Los escribe el programa |

## Aprobar permisos desde el lienzo (Claude Code, opcional)

Con este aviso en `~/.claude/settings.json`, cuando Claude Code pide permiso puedes aprobarlo o denegarlo desde el lienzo. Funciona con la página abierta en el puerto 4747.

```json
{
  "hooks": {
    "PermissionRequest": [
      { "matcher": "*", "hooks": [{ "type": "http", "url": "http://127.0.0.1:4747/api/hooks/claude" }] }
    ]
  }
}
```

Si no contestas en dos minutos, o el lienzo no está abierto, Claude Code pregunta en su propia ventana como siempre.

## Cuándo compactará

El lienzo enseña a cuántos tokens compactará cada conversación. Solo lo lee, nunca lo cambia, y lo vuelve a mirar cada 10 segundos.

- **Claude Code**: `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `autoCompactWindow`, `modelSettings` y `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, en los ajustes administrados, los del proyecto y los tuyos. Sin ninguno, el valor de serie.
- **Codex**: `model_auto_compact_token_limit`, en el `.codex/config.toml` del proyecto o en el tuyo. Sin él no se sabe.
- **Antigravity**: no lo dice.

Si la conversación ya compactó sola a otra altura, manda lo que hizo de verdad.

## Prompt para tu agente

````text
Quiero dejar funcionando Agent Canvas en esta máquina. Está en la carpeta actual. Lee README.md y docs/AGENT_SETUP.md y haz esto, preguntándome antes de instalar nada con permisos de administrador:

1. Ejecuta `node --version`. Si es menor que 22.13, dime cómo actualizar en mi sistema y espera a que lo haga yo.
2. Ejecuta `npm run doctor` y explícame cada línea FALTA o AVISO con palabras sencillas.
3. Arranca `node server.mjs` (o `node server.mjs --demo` si no tengo conversaciones de ninguna herramienta) y dime la dirección.
4. Pídeme que la abra y confirme que se ve el lienzo.
5. Resume qué funciona y qué no, sin dar por hecho nada que no hayas comprobado.

No cambies archivos del repositorio ni mis ajustes salvo que yo te lo pida.
````
