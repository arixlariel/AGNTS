# Oficina ferrofluida

Tus agentes como ferrofluido en 3D. Cada proyecto es un estanque, cada conversación una esfera de metal líquido que flota encima. Es otra vista de Agent Canvas: los datos y las decisiones de estado son suyos, aquí no se lee ningún registro.

```bash
npm install
npm start          # http://127.0.0.1:4794, con tus datos reales
```

`http://127.0.0.1:4794/?demo=1` enseña datos de ejemplo sin Agent Canvas. `?gl=1` fuerza WebGL2 si no hay WebGPU. `PORT` cambia el puerto.

Los datos salen de tu Agent Canvas del puerto 4747. Si no está en marcha, o está enseñando datos de ejemplo, `npm start` arranca en el 4748 el Agent Canvas de la carpeta de al lado (`../Agent Canvas`, o la que diga `AGENT_CANVAS_DIR`) y lo apaga al salir. `AGENT_CANVAS_URL` fuerza otra dirección. Necesita Node 22 o superior.

La interfaz está en español. `?lang=en` la pone en inglés; para que el inglés sea el idioma por defecto, cambia `FALLBACK` en `public/core/i18n.js`, donde cada texto nuevo lleva las dos versiones con `t('en', 'es')`.

El interruptor de arriba dice de dónde salen los datos: `EN VIVO` (Agent Canvas), `DATOS DE MUESTRA` (Agent Canvas no ha encontrado sesiones y enseña las suyas de ejemplo), `DEMO` (simulador propio) o `SIN CONEXIÓN`.

## Qué se ve

Un estudio con dos paredes y una losa con cuatro estanques. Encima flota la molécula: una esfera por agente.

Los colores son los mismos que en Agent Canvas y dependen solo del estado. Si coinciden varios, gana el de más arriba:

| Color | Qué pasa |
|---|---|
| Rojo | Espera tu permiso o tu respuesta |
| Rosa | Ha llegado al límite de uso |
| Gris oscuro | Se paró por un error, repite lo mismo sin avanzar o coincide con otro agente en la carpeta |
| Azul | El contexto pasa del umbral (125.000 tokens) |
| Blanco | Pasa tests o revisa la seguridad o el SEO |
| Amarillo | Hace commit, push, compila o despliega |
| Celeste | Trabaja |
| Verde | Ha terminado |

Los tres primeros te necesitan y son los únicos que avisan.

| En la escena | Qué significa |
|---|---|
| Estanque liso | Nadie trabaja en el proyecto |
| Púas de ferrofluido | Alguien trabaja (o su contexto es grande) |
| Pinchos altos que tiemblan | Error, bucle, coincidencia en carpeta o límite de uso |
| Esfera con retícula roja | Ese agente espera tu permiso o tu respuesta |
| Esfera irisada | El contexto más grande de los que pasan del umbral |
| Una esfera se vacía sobre su estanque y vuelve más pequeña | El contexto se ha compactado |

Hay cuatro estanques, para los proyectos más urgentes y recientes; el que selecciones entra aunque no estuviera. Delante va uno que trabaja, a la izquierda uno en calma y a la derecha uno con fallo, cuando los hay. La molécula tiene como mucho nueve esferas: los agentes que te esperan, fallan, trabajan o se han movido en las últimas 24 horas, por urgencia. Las listas los tienen a todos.

Los contadores de arriba abren en la lista lo que cuentan, y el número de avisos sale en el título de la pestaña. **Proyectos** tiene una línea por proyecto que salta cada vez que un agente suyo hace algo (últimos 90 segundos). El **registro** guarda las últimas 24 horas (hasta 100 acciones por agente). La **constelación** coloca los proyectos como el mapa de Agent Canvas (lee los sitios que este guarda, sin escribirlos) y enseña los agentes más urgentes de cada uno; al acercar salen todos. Se explora arrastrando, con la rueda y las flechas, y no se puede ir más allá de lo que hay. Clic en el logo entra en modo cine y R recoloca. Los tres diales solo cambian el aspecto. En la escena, clic selecciona, arrastrar o WASD gira (la vuelta entera, y por encima de la mesa; la cámara no sale de la sala ni baja de la mesa), la rueda acerca, pasar por encima del líquido mueve el imán. `⌘ K`/`Ctrl K` o `/` busca proyectos, agentes y lo que han hecho en las últimas 24 horas, como el menú de Agent Canvas; `N` salta a la siguiente alerta y espacio lanza un pulso.


## De dónde sale cada dato

Del `/api/state` y `/api/session` de Agent Canvas, sin recalcular estados ni umbrales. Lo que un programa no informa sale como `—`. Los matices:

- Claude Code solo informa del límite de 5 horas cuando se agota; Antigravity, igual. Codex da el porcentaje de su último uso.
- «Espera tu respuesta» y las tareas (tests, compilación, publicación) los deduce Agent Canvas del último mensaje y del programa ejecutado.
- «Files named in its activity» son nombres que aparecen en comandos y herramientas: puede colarse algo que no es un archivo.
- El temblor de las esferas, el goteo y las salpicaduras son animación, no medidas.

## Privacidad y seguridad

Solo escucha en `127.0.0.1`, rechaza otros orígenes y peticiones de otras webs, y lleva una política de contenido estricta. Solo lee de Agent Canvas (estado, actividad, mapa y umbrales) y su única acción es abrir el editor. No guarda nada.

## Desarrollo

```bash
npm test           # servidor, estados y eventos
npm run test:e2e   # la página entera en Chrome contra un Agent Canvas simulado
node tools/shot.mjs http://127.0.0.1:4794/?demo=1 captura.png
```

`public/core` son los datos, `public/engine` la escena 3D (three.js, WebGPU) y `public/ui` los paneles.

Probado en macOS con Chrome. Windows y Linux solo revisados en el código.
