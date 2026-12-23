# Fase visual: estado (retomar desde aquí)

Pedido: hacer la oficina ferrofluida mucho más espectacular, reactiva, fotorrealista y simulada. Sin backend, rendimiento ni limpieza todavía.

## Cómo correr y comprobar
- `npm install`, luego `PORT=4795 node server.mjs` y abrir `/?demo=1` (simulador propio). `?gl=1` fuerza WebGL2.
- `node tools/shot.mjs "<url>" captures/x.png [esperaMs w h dpr js]`, `node tools/probe.mjs <base> captures/p`, `node tools/flows.mjs <base>`.
- `node public/ui/hud-test.mjs <carpeta>` necesita el servidor en 4794 (o `URL=...`).
- Original intacto en `_baseline/`; capturas "antes" en `captures/00-*.png`.

## Método (el del hilo final de Agent Canvas)
Lista detallada de características objetivo -> implementar -> capturar -> comparar y puntuar -> iterar.

## Decisiones
- three 0.188 WebGPURenderer + TSL. Simulación propia: red de picos Rosensweig (partículas) + ondas en superficie.
- Reparto en `docs/CONTRACT.md`.

## Hecho (fase visual terminada el 23/12)
- Motor 3D nuevo (public/engine), datos (public/core), interfaz nueva (public/ui). Puntuaciones en docs/RUBRIC.md.

## Pendiente para más adelante
- Backend real, rendimiento, limpieza (public/shader.js ya no se usa), móvil más ajustado.
- Windows y Linux sin probar.

## Fase 2 (después del informe visual, pedida por Ariel el 23/12)
Ariel: "cuando termines corre exactamente el mismo prompt que en el hilo [final de Agent Canvas], lo que implicará hacer el proyecto funcional".
No reconstruir ese prompt de memoria ni del repo: falta que Ariel pegue el texto. Si al acabar la fase visual no ha llegado, decirlo en el hilo.
