# Contrato entre motor 3D y UI

`public/app.js` hace: `const stage = await createStage(canvas)` (engine) y `createUI(stage)` (ui).

## Datos: `public/core/store.js`
- `state`: mode, online, sessions, harnesses, hitl, claims, projects (orden estable; name, cwd, git, sessions, counts, working, kind), selection, knobs, load.
- Eventos `on(type, fn)`: `change`(state), `event`({type: spawn|status|activity|exit, session, kind, from}), `select`(selection), `knob`, `pulse`, `toast`(msg), `mode`.
- Acciones: `select({type:'project'|'session', id})` / `select(null)`, `setKnob('flux'|'tension'|'dispersion', v)`, `pulse(project?)`, `toast(msg)`.
- `sessionKind(s)`: idle | working | context | waiting | fault. Color por estado en `KIND_COLOR` (nunca por herramienta).

## E/S: `public/core/source.js`
`setMode('live'|'demo')`, `refresh()`, `resolveHitl(id, 'allow'|'deny')`, `openEditor(cwd)`, `sessionDetail(id)`.

## Escena: objeto `stage`
- `stage.anchors()` -> [{name, kind, x, y, visible}] en px CSS relativos al canvas, para rótulos.
- `stage.onFrame(fn(dt, t))`, `stage.resetCamera()`, `stage.fps`.
- La escena ya reacciona sola a `select`, `event`, `pulse`, `knob`; la UI no la manipula.

## Reparto de archivos
- Motor: `public/engine/**`, `public/core/**`, `server.mjs`, `tools/**`.
- UI: `public/index.html`, `public/styles.css`, `public/ui/**` (punto de entrada `public/ui/ui.js`, exporta `createUI(stage)`).
- `public/app.js`: del motor. El canvas de la escena es `#gl-canvas` dentro de `#stage`.
