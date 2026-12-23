# Agent Canvas — Project Rules

## Stack
- Node.js ESM (`>=22.13`), zero external runtime dependencies, Canvas 2D renderer (`public/`).

## Commands
- `npm start` / `npm run demo`: server with real / sample sessions (`PORT`, `--open`).
- `npm test`: unit tests (`node --test`). `npm run check`: syntax, secrets, personal paths and emails (files and unpushed commits), big files and tests; run it before every push.
- `npm run doctor`: what the app finds on this machine.
- `node cli.mjs <cmd>`: zero-token CLI for agents (`status`, `brief`, `handoff`, `claim`, `release`, `claims`).
- `AGENT_CANVAS_DATA=<dir>`: where settings, layout and claims are kept (default: next to the program). Use it for every manual test so the user's own layout is never touched.

## Feature Map
**Shared by browser and server, no DOM** (`public/`): `status.js` (status phrases), `palette.js` (colors, priority, alerts), `format.js`, `tools.js` (what each harness tool means).

**Page** (`public/`): `app.js` (data, menu), `away.js` (what happened while you were away), `panel.js` (agent panel HTML), `watercolor-ui.js` (painted menu, panel and buttons).

**Canvas** (`public/`): `canvas.js` (what exists, where, how it moves and in which order it is painted), `camera.js` (framing, limits and every gesture: mouse, trackpad, keyboard, touch), `cluster-layout.js` and `item-layout.js` (pure solvers for clusters, camera bounds, labels, items, meadow and orbits), `layout-store.js` (persistence), `sprites.js` (paints each drawing once, between frames), `stains.js` (silhouette and background of each project), `terrain.js` (the topographic map behind everything), `ripples.js` (water drops), `edges.js` (screen-edge notices that point to projects out of view), `math-art.js` (math and watercolor primitives), and one renderer per style: `ink.js`, `reef.js`, `garden.js` with `flora.js` (9 species) and `solar.js`. Each style exports one object with the same shape (`colors`, `drawItem`, `drawScene`, `paintStain`, `paintNotice`…), so `canvas.js` never asks which style it is.

**Data** (`lib/`), in the order it flows:
1. `claude.mjs`, `codex.mjs`, `antigravity.mjs`: one reader per harness, incremental (`logs.mjs`), all producing the same events (`events.mjs`). `local.mjs` and `providers.mjs` add local models and model APIs.
2. `sessions.mjs` joins them, `projects.mjs` groups folders, `signals.mjs` decides the status, `compaction.mjs` and `git.mjs` add their part.
3. `snapshot.mjs` is the only source of truth for the web server (`server.mjs`), the embedded view (`mcp.mjs` + `view.mjs`) and the terminal (`cli.mjs`). `api.mjs` holds every route; `activity.mjs`, `office.mjs`, `claims.mjs`, `editor.mjs`, `layout.mjs` and `config.mjs` do the work behind them.

## Learned Rules
- **A project's style is for life (`assignClusterStyles`, `isResting` in `public/cluster-layout.js`):** Ink, Reef and Garden are dealt in turns, by order of creation. Solar is never dealt: it only covers the own style while the project rests (all its conversations archived, or nobody working for more than 7 days), and it is worked out from the dates, never saved. There is no style picker and no debug panel; do not bring them back.
- **Only red, pink and grey notify (`ALERT_COLORS`):** never count or list the blue of a heavy context, or the light blue of work, as a notification.
- **Never vary item, flora, or cluster colors by harness/tool (`claude`, `codex`, `antigravity`, `local`).** Across ALL 4 styles (`formInk`, `formReef`, `formGarden`, `formSolar`), color strictly by status/state pigment (`COLORS`, `REEF_COLOR`, `GARDEN_COLOR`, `SOLAR_COLOR` — sharing exact hues with Ink/Garden/Reef), never by `e.tool`. Never turn idle items gray or brown-wilted.
- **Camera bounds & zoom invariants (`public/cluster-layout.js`, `public/camera.js`):** never hardcode a zoom floor like `0.03`—use `computeFitZoom`, `ABS_MIN_ZOOM`, and `MAX_ZOOM`. Derive `panBounds` and `minZoom` from `computeCanvasBounds(world, vw, vh)` so: (1) `minZoom` is exactly the zoom that fits everything, with no spare canvas around it, and `panBounds` is the world rectangle visible there (zero Narnia drift at max zoom out), (2) zooming in can always pan smoothly to all 4 edges shown at `minZoom`, (3) whatever is framed on purpose (`aim` in `clampCameraViewport`) centers dead-center even in a corner, (4) clicking an item centers its visual `hit(e)` without changing zoom, and (5) zooming with an item selected anchors to that item while it is on screen, and to the cursor otherwise.
- **One color per agent, everywhere (`scene.paletteOf`, `loadOf` in `public/watercolor-ui.js`):** labels, menu rows, panel, context bar and edge notices use the exact color of the agent in its project's style, loaded as far as the text on top stays readable. Never add a second palette for strokes. The marks of the context bar (`MARKS`) use hues no status has.
- **The canvas never stops while visible (`frame` in `public/canvas.js`):** 30 fps at rest. Do not pause it when nobody works: it reads as frozen.
- **Tokens are always the ones outside the cache (`usageOf`), and nothing the app shows may need extra setup in Claude Code.**
- **The background is a topographic map (`public/terrain.js`):** projects are the high ground, contour lines go down around them and water fills the lowest part. It is computed once from where the projects are, spread between frames (about 0.2 s of work in total), and never depends on state or style. It must stay paler than any project. `drawGround` keeps it composed while the camera rests.
- **Nothing expensive inside a frame (`public/sprites.js`):** watercolor, blurs and gradients go through `view.sprite(key, w, h, paint, q)`, which paints them once per resolution between frames; an item only appears, or changes color, when its drawing is ready. Items off screen are not drawn. 188 real agents must stay under 16 ms per frame in all 4 styles.
- **Blur:** Safari has no `ctx.filter`, so never use it directly: use `softly()` (`math-art.js`) or the pre-blurred masks of `stains.js`. A blur radius does NOT scale with `ctx.scale(q, q)`: multiply it by `q`. Reef glass bells are composited with `globalCompositeOperation = 'screen'`, and everything inside a cluster is clipped to its silhouette.
- **Persistence (`public/layout-store.js`):** nothing is placed until `scene.ready`, so nothing jumps on load. The store is the only one that talks to `/api/layout`, and it sends just the values that changed (`PATCH`), so several open views never overwrite each other. Saved places win: an item never moves because another one arrives; the stain grows instead.
- **Always visually verify canvas/camera changes before replying:** restart the live server (`127.0.0.1:4747`) after backend changes and run headless Chromium captures inspecting actual PNGs and numeric metrics (init, max zoom out + 4-edge zoom-in consistency, `focusCluster(Portfolio)`, item click + selected zoom, Reef vs concept metrics, Garden meadow 0-floating/0-outside, all 4 styles × 8 colors, persistence across fresh context, mobile, and inline MCP iframe). Never claim a visual/camera fix works from unit tests alone.
- **UI specificity & cleanup (`public/style.css`, `public/panel.js`, `public/app.js`):** use `:where(...)` (not `:is(#detail, ...)`) for generic button styling so `.orow` and `.hcard` keep priority; never show phase names (`Arrecife`/`Tinta`/etc.) or redundant color dots next to clicked item names, and never include a `resume` copy button.
