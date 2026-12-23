# Agent Embryo

Tus agentes como un atlas abisal. Cada proyecto es una isla que flota en aguas profundas y cada conversación una cápsula viva a su alrededor. Es otra vista de [Agent Canvas](../Agent%20Canvas): los datos, los estados, los colores y las palabras son suyos.

```bash
npm start          # http://127.0.0.1:4796, con tus datos reales
npm run demo       # datos de ejemplo, sin Agent Canvas
```

Necesita Node 22 o superior y WebGL2. No tiene dependencias en ejecución.

Los datos salen del Agent Canvas del puerto 4747. Si no está en marcha, o enseña datos de ejemplo, `npm start` arranca en el 4748 el de la carpeta de al lado (`../Agent Canvas`, o la que diga `AGENT_CANVAS_DIR`) y lo apaga al salir. `AGENT_CANVAS_URL` fuerza otra dirección y `PORT` cambia el puerto.

## Qué se ve

| En la escena | Qué es |
|---|---|
| Isla | Un proyecto. Cada cuatro forman un arrecife; los siguientes lo rodean en espiral y no se mueven de sitio |
| Cápsula con medusa | Un agente que trabaja (celeste), publica (ámbar), se comprueba (blanco) o ha terminado (verde) |
| Farol de latón | Te espera (rojo), sin cuota (rosa) o parado por un error (gris) |
| Cápsula con tormenta | Contexto grande (azul violáceo) |
| Punto en el borde | Alguien te espera fuera de la vista |

El color es el de Agent Canvas y depende solo del estado. Cada isla enseña sus tres agentes más urgentes (cuatro la primera) que te esperen, trabajen o se hayan movido en la última semana; el resto está en su lista.

| Tecla o gesto | Qué hace |
|---|---|
| Arrastrar, WASD o flechas | Mover |
| Rueda, pellizco, `+` y `-` | Acercar y alejar |
| Clic en una cápsula | Su panel: estado, contexto, modelo, rama, 24 horas de actividad y «Abrir» |
| Clic en una isla o en su rótulo | Sus agentes |
| `⌘K`, `Ctrl+K` o `/` | Buscar proyectos, agentes y actividad |
| `N` | Ir al siguiente que te espera |
| `F` | Verlo todo como el concepto |
| `Esc` | Cerrar el panel; sin panel, volver a la vista inicial |

`?demo=1` enseña los datos de ejemplo y `?concept=1` la escena quieta que se compara con `concept/`.

## Privacidad y seguridad

Solo escucha en `127.0.0.1`, rechaza otros orígenes y peticiones de otras webs y lleva una política de contenido sin nada en línea ni externo. Solo lee de Agent Canvas (estado, ajustes, actividad y búsqueda) y su única acción es abrir tu editor. En el navegador guarda el sitio de cada proyecto, nada más.

## Desarrollo

```bash
npm test           # modelo, cámara, servidor, seguridad, SEO y peso
npm run test:e2e   # la página entera en Chromium, rendimiento y paridad con el concepto
npm run parity     # solo la comparación; deja captura y mapa de diferencias en captures/
npm run assets     # vuelve a recortar las capas del concepto
npm run check      # antes de subir: sintaxis, secretos, rutas y correos personales y tests
```

`test:e2e`, `parity` y `assets` necesitan `npm install` y el Chromium de Playwright (`npx playwright install chromium`).

| Carpeta | Contenido |
|---|---|
| `public/data` | Instantánea, proyectos, huecos de cápsulas y estados, sin dibujo |
| `public/scene` | Geometría del concepto, cámara y WebGL2 |
| `public/ui` | Marco, rótulos, panel y buscador |
| `public/canvas` | Copia de los módulos compartidos de Agent Canvas; se sirven los suyos si está al lado, y un test avisa si divergen |

El plan, las mediciones y lo que falta están en [docs/PLAN.md](docs/PLAN.md).

## Licencia

[Mozilla Public License 2.0](LICENSE). © Ariel Bustillo León.
