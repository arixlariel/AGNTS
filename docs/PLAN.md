# Plan, notas y mediciones

## Lo investigado

| Proyecto | Lo que se toma de él |
|---|---|
| Agent Canvas | Lectura de registros, estados, colores, frases, búsqueda, apertura del editor y teclas. Es el backend: no se copia, se consulta |
| Agent Ferrofluid | Forma de ser una vista independiente: servidor puente en 127.0.0.1, arranque del Canvas de al lado, mismos colores y buscador |
| Agent Forest | Referencia de familia; usa otra pila (Vite y TypeScript) y no comparte código |
| Agent Origami | Solo tiene su concepto todavía |

Criterios recogidos de los encargos anteriores y aplicados aquí: un color por estado y el mismo en todas las vistas; solo rojo, rosa y gris avisan; texto no seleccionable salvo actividad y búsqueda; sin barras de desplazamiento; «Volver arriba» en la actividad; sin sonido; sitios que no cambian al recargar; lo que un programa no informa sale como «—»; rendimiento y limpieza como requisito.

## Decisiones

1. **La escena se construye por código.** Las islas se modelan como campos de distancia (`public/model`), se mallan en procesos en segundo plano (primero en basto, luego en fino) y se guardan en la caché del navegador. La primera versión recortaba el concepto en capas y se descartó: recomponer la imagen no es construir la escena.
2. **WebGL2 propio, sin librerías.** Las islas se pintan una vez en su capa mientras la vista está quieta; agua, cápsulas, hilos y partículas se dibujan en cada fotograma.
3. **Backend consultado, no duplicado**, como en Ferrofluid. Los módulos compartidos tienen copia para que el repositorio funcione solo.
4. **Rótulos, marco y contadores en vector**, para que el texto sea nítido y real.

## Parecido con el concepto (vista quieta, 1344×756)

Una escena modelada no coincide píxel a píxel con una ilustración, así que estas cifras no prueban una réplica. Los tests solo vigilan que no empeoren.

| Zona | SSIM | PSNR | ΔE | Bordes | Histograma |
|---|---|---|---|---|---|
| Global | 0.563 | 17.2 | 9.57 | 0.349 | 0.907 |
| Isla de porcelana | 0.212 | 12.4 | 19.47 | 0.137 | 0.900 |
| Costillar | 0.270 | 13.9 | 16.38 | 0.194 | 0.827 |
| Relicario | 0.358 | 17.4 | 10.71 | 0.287 | 0.943 |
| Cripta | 0.238 | 15.2 | 16.40 | 0.114 | 0.858 |
| Agua | 0.832 | 26.0 | 3.59 | 0.387 | 0.879 |

A la vista, lo que más se diferencia: los bajos de las islas (menos cuevas), las arquerías (menos definidas), los corales (menos abundantes) y las medusas (más simples).

## Rendimiento (Chromium con Metal, en este Mac, 1440×900 a 2×)

| Medida | Valor |
|---|---|
| Primera imagen | 0,9 s |
| Islas en fino, primera visita | 5,7 s |
| Islas en fino, desde la caché | 0,14 s |
| Transferido | 62 KB |
| Fotogramas en reposo | 30 por segundo |
| CPU por fotograma | 1,4 ms |
| Memoria de JavaScript | 6 MB |
| Con 604 proyectos a la vez | mediana 16,7 ms, percentil 95 de 50 ms |

## Tests

- `npm test`: estados y colores, huecos y sitios, colisiones, cámara, servidor (orígenes ajenos, salida de `public/`, métodos, cabeceras, tamaño del cuerpo), SEO, peso, que no haya `innerHTML` y que nada pida una imagen.
- `npm run test:e2e`: 18 recorridos en Chromium con un Canvas simulado, textos hostiles incluidos.

## Lo que falta

- El sitio de cada proyecto se guarda en este navegador, no en el `canvas.layout.json` de Canvas, para no escribir en él.
- Los recortes de la primera versión (`public/assets`, `tools/assets.mjs` y `public/scene/{render,shaders,gl}.js`) siguen en la carpeta sin usarse: hay que borrarlos antes de subir.

## Sin comprobar

Windows, Linux, Safari, Firefox y un teléfono real. El SEO se comprueba con tests propios, no con Lighthouse.
