# UI / HUD: estado (retomar desde aquí)

Hecho (probado con el escenario falso, `ui/test.html?demo=1`):
- index.html + styles.css nuevos; `ui/ui.js` exporta `createUI(stage)`.
- Barra superior con contadores, basins (picos con muelles), cola de agentes, diales, cámara de aprobación
  (mantener pulsado), depósitos de cuota (ecuación de onda), constelación, sismógrafo, stream, etiquetas 3D,
  inspector, paleta ⌘K, modo cine, sonido opcional, móvil (PANELS).

Probar: `node server.mjs` y `node public/ui/hud-test.mjs <carpeta-capturas>`.
Original: `_baseline/`.

Revisado con el motor real (captures/ui-hud-escena-real.png): etiquetas centradas sobre el anchor; los rótulos grabados en el suelo se mantienen.
No tiene: backend (solo llama a lo que ya expone core/source.js).
