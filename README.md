# AGNTS

Tus agentes de Claude Code, Codex y Antigravity, en tres vistas sobre los mismos datos. Todo ocurre en tu máquina: se leen los registros que esas herramientas ya guardan, no se cambian y no se manda nada fuera.

| Vista | Qué es | Dirección |
|---|---|---|
| [Agent Canvas](front/canvas) | Lienzo de acuarela: cada proyecto una mancha, cada conversación algo que vive dentro | http://127.0.0.1:4747 |
| [Agent Ferrofluid](front/ferrofluid) | Un estudio 3D: estanques de ferrofluido y una esfera por agente | http://127.0.0.1:4795 |
| [Agent Origami](front/origami) | Maquetas de papel y hormigón: un clúster por proyecto | http://127.0.0.1:4798 |

```bash
git clone https://github.com/arixlariel/AGNTS.git
cd AGNTS
npm install              # lo necesitan Ferrofluid y Origami (three)
npm start                # las tres; o npm run canvas | ferrofluid | origami
npm run demo             # con datos de ejemplo
```

Necesita [Node](https://nodejs.org) 22.13 o superior. Encuentra solo las conversaciones de cada herramienta y, si no hay ninguna, enseña datos de ejemplo. `PORT=4800 node backend/server.mjs canvas` usa otro puerto y `--open` abre el navegador. [docs/AGENT_SETUP.md](docs/AGENT_SETUP.md) explica la instalación paso a paso, con un prompt para que la haga tu agente.

## El color

El color es el mismo en las tres vistas: solo depende del estado, nunca de la herramienta, y dura hasta que se resuelve lo que lo causó. Si coinciden varios, gana el de más arriba:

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

## Agent Canvas

- **Proyectos.** Uno por carpeta, aunque trabajen en ella varias herramientas. Las conversaciones sin carpeta, o abiertas en la carpeta personal, no cuentan.
- **Carpetas que cambian.** Si un proyecto, o la carpeta que lo contiene, cambia de nombre o de sitio, sigue siendo el mismo: conserva su lugar, su estilo, su rama, sus agentes y sus reservas.
- **Estilos.** Cada proyecto nuevo toma uno por orden (Tinta, Arrecife, Jardín y vuelta a empezar) y se lo queda para siempre.
- **Reposo.** Un proyecto con todas sus conversaciones archivadas, o en el que nadie trabaja desde hace más de siete días, pasa a ser un sistema solar. En cuanto alguien vuelve a trabajar en él recupera su estilo.
- **Agentes.** Las conversaciones de los últimos 60 días y sus subagentes, unidos a quien los lanzó. También los modelos cargados en Ollama y LM Studio, y las API de modelos: las que tienen clave en el entorno y las que un agente acaba de llamar desde la terminal.
- **Avisos en el borde.** Al acercarte, un dibujo del estilo de cada proyecto (gota, medusa, flor o planeta) señala hacia el que te necesita y no se ve. Púlsala para ir.
- **Mientras no estabas.** Al volver después de 15 minutos o más, un resumen de lo que ha terminado o se ha parado.
- **Mapa.** El fondo es un mapa topográfico: cada proyecto es un alto rodeado de curvas de nivel, y el agua queda en lo más bajo. Es solo dibujo, no indica nada.
- **Sitio fijo.** La disposición se guarda y es la misma en cualquier navegador.

| Tecla o gesto | Qué hace |
|---|---|
| Arrastrar, WASD o flechas | Mover el lienzo |
| Rueda, pellizco, Intro y Retroceso | Acercar y alejar |
| Clic en un agente | Centrarlo y abrir su panel |
| Clic en el nombre de un proyecto | Encuadrarlo |
| Clic en un aviso del borde | Ir hasta ese agente |
| Clic en el vacío | Cerrar el panel y, con otro, el menú. Con el menú abierto, lo que eliges en el lienzo se marca en él |
| `I` | Menú radial: límites, proyectos y agentes |
| `/` o Ctrl+K | Buscar un proyecto, un agente o lo que hizo en las últimas 24 horas |
| `F` | Verlo todo |
| `Esc` | Cerrar el panel, luego el menú, luego el resumen y, sin nada abierto, verlo todo |

## Agent Ferrofluid

Cada proyecto es un plato de porcelana con ferrofluido y cada agente una esfera. Liso: nadie trabaja. Púas: alguien trabaja o su contexto es grande. Pinchos altos que tiemblan: error, bucle, coincidencia en carpeta o límite de uso. Retícula roja: te espera. Los platos están sobre mesas de roble de un taller: hay seis por mesa y, según llegan proyectos, entran más mesas (hasta seis, 36 platos) y la cámara se aleja. Cada proyecto conserva su sitio. Sobre cada plato flotan hasta seis esferas; las listas lo tienen todo.

Clic selecciona, arrastrar o WASD gira, la rueda acerca, `⌘K`/`Ctrl+K` o `/` busca, `N` salta a la siguiente alerta, espacio lanza un pulso, `Intro` acerca, `Retroceso` aleja, `R` recoloca y `F` o un clic en el logo entran y salen del modo cine. En la constelación se arrastra, se usa la rueda y las flechas. `?lang=en` pone la interfaz en inglés y `?demo=1` usa un simulador.

La sala se ve como una foto: la geometría y la luz que rebota se hornean antes en Blender (Cycles) con modelos y materiales escaneados CC0 (ver `tools/ferrofluid/README.md`), y la página calcula en directo el sol de la ventana, los reflejos y el líquido (`front/ferrofluid/engine/room/`). Necesita WebGL2. La resolución solo baja si no se llega a 30 FPS.

## Agent Origami

Cada proyecto es un clúster de papel y hormigón con su arquitectura (núcleo plegado, taller con pabellón o bloques escalonados), que conserva para siempre igual que su sitio. Cada agente tiene una mesa del color de su estado: grulla si trabaja, sobre lacrado si te espera o llegó a su límite, papel arrugado y chispas si se paró, avión si publica, escarabajo si pasa tests, estrella si el contexto es grande y cubo si ha terminado. Los subagentes son grullas pequeñas junto a su mesa. Un puente con un sello de lacre señala la aprobación pendiente. Los proyectos en reposo quedan plegados en un paquete. Desde un agente abierto se vuelve a la lista de la que salió. Los hilos rojos y los aviones entre clústeres son solo ambiente.

Arrastrar, WASD o flechas mueven; la rueda, `+` y `-` acercan; `⌘K`/`Ctrl+K` o `/` busca; `N` va al siguiente que te espera; `F` lo ve todo y `Esc` cierra. `?demo=1` enseña datos de ejemplo y `?gl=1` fuerza WebGL2.

Se ve como una ciudad de juguete sobre una mesa: cada proyecto es una manzana de papel y hormigón, con sus calles, casas, árboles, gente y coches. Con la cámara quieta y un navegador con WebGPU, la escena se traza con rayos (sol, cielo, lámparas y una lente pequeña) y se va afinando sola en unos segundos; mientras mueves la cámara, o sin WebGPU, se dibuja con la luz indirecta horneada en Blender (`front/origami/assets`). No se usan modelos de fuera. El hormigón y el roble son texturas escaneadas CC0 (ver `tools/origami/source`); el papel lo genera `tools/origami/textures.py`. Si cambias una maqueta o la luz, vuelve a hornear con `tools/origami/bake.sh` (necesita Blender 5; unos seis minutos en un M1 Pro). Con más de 16 proyectos se quitan los detalles pequeños para que siga yendo fluido.

## Dentro del chat

`backend/mcp.mjs` dibuja el mismo lienzo dentro del programa, por MCP y sin abrir puertos. Regístralo una vez con la ruta completa y pide «enséñame el lienzo».

| Programa | Registro |
|---|---|
| Claude Code | `claude mcp add --scope user agent-canvas -- node /ruta/backend/mcp.mjs`; en esta carpeta ya está puesto (`.mcp.json`) |
| Codex | `codex mcp add agent-canvas -- node /ruta/backend/mcp.mjs` y `enable_mcp_apps = true` en `[features]` de `~/.codex/config.toml` |
| Antigravity | `"agent-canvas": { "command": "node", "args": ["/ruta/backend/mcp.mjs"] }` en `~/.gemini/config/mcp_config.json` |

Los terminales no dibujan vistas: ahí usa la página.

## Para tus agentes

`node backend/cli.mjs` responde sin gastar tokens de más a «¿qué está haciendo cada uno?» y deja reservar una zona de trabajo para que otro agente no la pise. `node backend/cli.mjs help` lista las órdenes. Si una conversación solo tiene por título lo primero que escribiste, pide a tu agente que le ponga nombre: `node backend/cli.mjs unnamed` le enseña las que faltan y `node backend/cli.mjs name` lo guarda en `~/.agents/names.json`. Con `node backend/mcp.mjs --with-office` las mismas consultas se ofrecen también como herramientas MCP.

## De dónde sale cada dato

Todo se lee de los registros de cada herramienta. Lo que no aparece en ellos no se inventa: se deja sin poner.

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Trabajando o en pausa | Sí, de su lista de sesiones abiertas | Turno abierto en el registro | Sí, de su base de datos |
| Pide permiso | Según versión | No lo registra | Sí |
| Contexto, modelo actual y su esfuerzo | Sí | Sí | Sí |
| Tokens gastados, sin contar lo que se relee de la caché | Sí | Sí | Sí |
| Límites de 5 horas y semanal | Solo cuando se agotan | Porcentaje del último uso | Solo cuando se agotan |
| Cuándo compactará | [De sus ajustes](docs/AGENT_SETUP.md#cuándo-compactará) | Si está en sus ajustes | No lo dice |

Tres cosas se deducen, porque ninguna herramienta las declara:

- **Espera tu respuesta**: su último mensaje acaba en pregunta.
- **Tests, compilación, publicación, seguridad y SEO**: por el programa que ejecuta.
- **Coincide con otro agente**: dos conversaciones trabajan a la vez en la misma carpeta.

El formato de estos registros no es público en Codex ni en Antigravity y puede cambiar con una actualización. Si una herramienta deja de verse, `npm run doctor` dice qué encuentra en tu máquina.

## Privacidad y seguridad

- El servidor solo escucha en `127.0.0.1` y rechaza lo que venga de otra web, aunque esté abierta en tu navegador.
- De las claves de API solo se mira si la variable existe, nunca su valor.
- Lo que guarda (ajustes, disposición y reservas) se queda en `data/` o en la carpeta que diga `AGENT_CANVAS_DATA`, y está en `.gitignore`.
- «Abrir en» solo abre carpetas de proyectos que se ven en el lienzo. Sin un editor instalado, enseña el archivo en su carpeta y no lo ejecuta.

## Windows, macOS y Linux

| | Windows | macOS | Linux |
|---|---|---|---|
| Claude Code | `%USERPROFILE%\.claude` | `~/.claude` | `~/.claude` o `~/.config/claude` |
| Codex | `%USERPROFILE%\.codex` | `~/.codex` | `~/.codex` o `~/.config/codex` |
| Antigravity | `%USERPROFILE%\.gemini` | `~/.gemini` | `~/.gemini` |

`CLAUDE_CONFIG_DIR`, `CODEX_HOME` y `GEMINI_HOME` añaden la carpeta que indiquen. Los modelos locales se buscan en `OLLAMA_HOST` y `LM_STUDIO_URL`, siempre dentro de esta máquina. Los tests corren en los tres sistemas en cada subida; con sesiones reales solo se ha usado en macOS. En Windows, lo que haya dentro de WSL no se ve.

## Desarrollo

```bash
npm test              # pruebas del backend y de las tres vistas
npm run test:e2e      # Ferrofluid (Chrome) y Origami (Chromium de Playwright) de principio a fin
npm run check         # sintaxis, secretos, rutas y correos personales, archivos grandes y tests: antes de subir
npm run doctor        # qué encuentra en esta máquina
```

| Carpeta | Contenido |
|---|---|
| `backend/` | Lectores de cada herramienta, estado, API, servidor, terminal (`cli.mjs`) y vista embebida (`mcp.mjs`) |
| `shared/` | Estados, colores, frases y formatos: los usan el backend y las tres vistas |
| `front/` | Una carpeta por vista |
| `data/` | Tus ajustes y disposición; no se sube |

Las reglas del proyecto y el mapa del código están en [AGENTS.md](AGENTS.md).

## Licencia

[Mozilla Public License 2.0](LICENSE). © Ariel Bustillo León.
