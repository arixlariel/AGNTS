# Oficina ferrofluida

Tus agentes como ferrofluido en 3D. Cada proyecto es un recipiente electromagnético, cada conversación una gota de metal líquido sobre él. Es otra vista de Agent Canvas: los datos y las decisiones de estado son suyos, aquí no se lee ningún registro.

```bash
npm install
npm start          # http://127.0.0.1:4794, con Agent Canvas en marcha
```

`http://127.0.0.1:4794/?demo=1` enseña datos de ejemplo sin Agent Canvas. `?gl=1` fuerza WebGL2 si no hay WebGPU. `PORT` cambia el puerto y `AGENT_CANVAS_URL` dónde está Agent Canvas (por defecto `http://127.0.0.1:4747`). Necesita Node 22 o superior.

La interfaz está en español. `?lang=en` la pone en inglés; para que el inglés sea el idioma por defecto, cambia `FALLBACK` en `public/core/i18n.js`, donde cada texto nuevo lleva las dos versiones con `t('en', 'es')`.

El interruptor de arriba dice de dónde salen los datos: `EN VIVO` (Agent Canvas), `DATOS DE MUESTRA` (Agent Canvas no ha encontrado sesiones y enseña las suyas de ejemplo), `DEMO` (simulador propio) o `SIN CONEXIÓN`.

## Qué se ve

| En la escena | Qué significa |
|---|---|
| Recipiente en calma, como un espejo | Nadie activo |
| Púas que bailan, celeste | Alguien trabaja |
| Dorado | Contexto grande |
| Naranja, gotas quietas en anillos | Espera tu permiso o tu respuesta |
| Rojo con cristales de obsidiana | Error, bucle, coincidencia en carpeta o límite de uso |
| Una gota se desploma y vuelve más pequeña | El contexto se ha compactado |

Hay siete recipientes. Van a los proyectos más urgentes y recientes, y el que selecciones entra aunque no estuviera. En cada uno hay gota para los agentes que trabajan, te esperan o se han movido en las últimas 24 horas (ocho como mucho); las listas tienen a todos.

Clic selecciona, arrastrar gira, la rueda acerca, pasar por encima del fluido mueve el imán. `⌘K`/`Ctrl+K` busca, `N` salta a la siguiente alerta, `R` recoloca la cámara, `M` modo cine, `S` sonido, espacio lanza un pulso.

Las aprobaciones se deciden manteniendo pulsado, y solo aparecen si Agent Canvas tiene conectado su aviso de permisos de Claude Code.

## De dónde sale cada dato

Del `/api/state` y `/api/session` de Agent Canvas, sin recalcular estados ni umbrales. Lo que un programa no informa sale como `—`. Los matices:

- Claude Code solo informa del límite de 5 horas cuando se agota; Antigravity, igual. Codex da el porcentaje de su último uso.
- «Espera tu respuesta» y las tareas (tests, compilación, publicación) los deduce Agent Canvas del último mensaje y del programa ejecutado.
- «Files named in its activity» son nombres que aparecen en comandos y herramientas: puede colarse algo que no es un archivo.
- El temblor de las gotas, el goteo y las salpicaduras son animación, no medidas.

## Privacidad y seguridad

Solo escucha en `127.0.0.1`, rechaza otros orígenes y peticiones de otras webs, y lleva una política de contenido estricta. Reenvía cuatro lecturas y dos acciones (decidir un permiso y abrir el editor). No guarda nada.

## Desarrollo

```bash
npm test           # servidor, estados y eventos
npm run test:e2e   # la página entera en Chrome contra un Agent Canvas simulado
node tools/shot.mjs http://127.0.0.1:4794/?demo=1 captura.png
```

`public/core` son los datos, `public/engine` la escena 3D (three.js, WebGPU) y `public/ui` los paneles.

Probado en macOS con Chrome. Windows y Linux solo revisados en el código.
