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

1. **Capas recortadas del propio concepto**, no un modelo 3D: es la única vía para una paridad real y pesa 236 KB. A cambio, las islas son de perspectiva fija y al acercar mucho se nota la resolución del original (1344×756).
2. **WebGL2 sin librerías**: agua, sprites y motas en tres programas.
3. **Backend consultado, no duplicado**, como en Ferrofluid. Los cuatro módulos de palabras y colores tienen copia para que el repositorio funcione solo.
4. **Rótulos, marco y contadores en vector**, para que el texto sea nítido y real.

## Iteraciones

| Paso | SSIM global | Qué se corrigió |
|---|---|---|
| 1 | 0,916 | Bloques alrededor de los recortes (transparencia sin premultiplicar) |
| 2 | 0,930 | Cables dibujados a mano sustituidos por los del concepto |
| 3 | 0,935 | Texto, marco y halos calibrados |
| 4 | final | Rótulos sin solaparse con datos reales, agua sin costuras, peso del atlas |

## Paridad con el concepto (vista quieta, 1344×756)

Objetivos globales: SSIM ≥ 0,90, PSNR ≥ 30 dB, ΔE ≤ 3, correlación de bordes ≥ 0,85, histograma ≥ 0,90; por zona, SSIM ≥ 0,82.

| Zona | SSIM | PSNR | ΔE | Bordes | Histograma |
|---|---|---|---|---|---|
| whole | 0.932 | 30.0 | 2.41 | 0.934 | 0.973 |
| island1 | 0.959 | 32.3 | 2.42 | 0.977 | 0.970 |
| island2 | 0.967 | 33.1 | 2.31 | 0.979 | 0.973 |
| island3 | 0.958 | 31.6 | 2.39 | 0.959 | 0.961 |
| island4 | 0.960 | 32.5 | 2.52 | 0.976 | 0.977 |
| lantern | 0.949 | 30.5 | 3.50 | 0.974 | 0.954 |
| storm | 0.961 | 31.1 | 3.41 | 0.979 | 0.922 |
| amberJelly | 0.937 | 28.8 | 3.27 | 0.965 | 0.960 |
| web | 0.959 | 34.0 | 2.61 | 0.986 | 0.908 |
| water | 0.958 | 38.6 | 1.67 | 0.970 | 0.956 |
| hud | 0.792 | 20.1 | 5.43 | 0.794 | 0.872 |
| labels | 0.724 | 19.3 | 5.08 | 0.716 | 0.943 |

`hud` y `labels` quedan más abajo porque el texto usa la monoespaciada del sistema y no la del concepto. La paridad mide la vista quieta: como las capas salen del concepto, confirma que se recomponen en su sitio, no que la animación o los datos reales se le parezcan.

## Rendimiento (Chromium con Metal, en este Mac)

| Medida | Valor |
|---|---|
| Página lista | 127 ms |
| Transferido en la primera carga | 274 KB |
| Fotogramas en reposo | 30 por segundo |
| CPU por fotograma | 0.80 ms |
| Memoria de JavaScript | 3.3 MB |
| Con 605 proyectos a la vez | mediana 16.7 ms, CPU 4.5 ms |

## Tests

- `npm test`: estados y colores, huecos y sitios, colisiones, cámara, servidor (orígenes ajenos, salida de `public/`, métodos, cabeceras, tamaño del cuerpo), SEO, peso y que no haya `innerHTML`.
- `npm run test:e2e`: 15 recorridos en Chromium con un Canvas simulado, textos hostiles incluidos.

## Lo que Agent Canvas tiene y esta vista no

- Resumen «Mientras no estabas».
- Menú radial y reservas de zonas.
- Sistema solar para proyectos en reposo: aquí la isla se queda con su último agente.
- El sitio de cada proyecto se guarda en este navegador, no en el `canvas.layout.json` de Canvas, para no escribir en él.

## Sin comprobar

Windows, Linux, Safari, Firefox y un teléfono real. El SEO se comprueba con tests propios, no con Lighthouse.
