# Instalar Agent Canvas con tu agente de IA

Agent Canvas no tiene dependencias de npm. Lo que necesita de tu máquina está en esta lista. Puedes seguirla a mano o pegar el prompt de abajo en Claude Code, Codex o Antigravity, abierto en la carpeta del repositorio.

## Qué necesita

| Qué | Para qué | Obligatorio |
|---|---|---|
| Node 22.13 o superior | Ejecutar el servidor. `node:sqlite` viene incluido y se usa para Antigravity | Sí |
| Alguna herramienta con sesiones previas: Claude Code (`~/.claude/projects`), Codex (`~/.codex/sessions`, o `$CODEX_HOME`) o Antigravity (`~/.gemini/antigravity`) | Sin sesiones se muestran datos de demo | Sí, al menos una (o usa `--demo`) |
| Un navegador moderno con Canvas 2D | Dibujar el lienzo | Sí |

## Archivos que son tuyos y no se suben a GitHub

Se crean en la raíz del repositorio y están en `.gitignore`. No hace falta crearlos a mano.

- `canvas.config.json`: opcional. Umbral de aviso de contexto en tokens (`contextWarnTokens`, por defecto `150000`).
- `aliases.json`: opcional. Si renombraste o moviste una carpeta de proyecto, une la ruta vieja con la nueva: `{ "/ruta/vieja": "/ruta/nueva" }`.
- `.canvas-folders.json`, `canvas.layout.json` y `canvas.claims.json`: estado interno de las carpetas, del lienzo y de reservas efímeras entre agentes.

## Cómo se detecta la autocompactación

Agent Canvas solo la lee, nunca la cambia. No hay nada que configurar en esta app.

- **Claude Code**: lee `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, `autoCompactWindow` y `modelSettings` en los ajustes administrados, `.claude/settings.local.json` y `.claude/settings.json` del proyecto de cada sesión, y `~/.claude/settings.json`. Si no hay ajuste, usa el valor por defecto de Claude Code. Si la conversación compactó sola después del último cambio, manda lo observado.
- **Codex**: solo muestra indicador si `model_auto_compact_token_limit` está en `~/.codex/config.toml` o en `.codex/config.toml` del proyecto, o si Codex ya compactó esa conversación. Sin ninguna de las dos cosas no hay indicador.
- **Antigravity**: no expone contexto, no hay indicador.
- Los cambios se detectan en un máximo de 10 segundos.

## Aprobaciones HITL en vivo (Claude Code, opcional)

Si quieres aprobar o denegar permisos de Claude Code directamente desde Agent Canvas, añade este hook HTTP en `~/.claude/settings.json` (solo funciona en local con `node server.mjs` en el puerto `4747`):

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "http",
            "url": "http://127.0.0.1:4747/api/hooks/claude"
          }
        ]
      }
    ]
  }
}
```

Si Agent Canvas no responde o pasan 120 s sin pulsar Aprobar/Denegar, el hook devuelve `{}` y Claude Code vuelve a su aviso normal en terminal.

## Prompt para tu agente

Copia y pega esto en tu agente, con la carpeta del repositorio abierta:

````text
Quiero dejar funcionando Agent Canvas en esta máquina. Está en la carpeta actual. Lee README.md y docs/AGENT_SETUP.md y haz esto, preguntándome antes de instalar nada con permisos de administrador:

1. Ejecuta `node --version`. Si es menor que 22.13, dime cómo actualizar según mi sistema operativo y espera a que lo haga yo.
2. Ejecuta `npm run doctor` y explícame cada línea FALTA o AVISO en lenguaje llano.
3. No crees canvas.config.json, aliases.json ni otros archivos de datos a mano: se generan solos y están en .gitignore.
4. Arranca el servidor con `node server.mjs` (o `node server.mjs --demo` si no tengo sesiones de ninguna herramienta) y dime la dirección.
5. Dime que abra la dirección y confirme que el lienzo carga.
6. Al final, resume qué quedó funcionando y qué no, sin inventar nada que no hayas comprobado.

No cambies archivos del repositorio salvo que yo te lo pida.
````
