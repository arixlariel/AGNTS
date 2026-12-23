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

**Page** (`public/`): `app.js` (data, menu, workshop), `panel.js` (agent panel HTML), `watercolor-ui.js` (painted menu, panel and buttons), `canvas.js` (scene, camera, input, persistence), `cluster-layout.js` and `item-layout.js` (pure solvers for clusters, camera bounds, labels, items, meadow and orbits), `math-art.js` (math and watercolor primitives), and one renderer per style: Ink lives in `canvas.js`, then `reef.js`, `garden.js` with `flora.js` (9 species), and `solar.js`.

**Data** (`lib/`), in the order it flows:
1. `claude.mjs`, `codex.mjs`, `antigravity.mjs`: one reader per harness, incremental (`logs.mjs`), all producing the same events (`events.mjs`). `local.mjs` and `providers.mjs` add local models and model APIs.
2. `sessions.mjs` joins them, `projects.mjs` groups folders, `signals.mjs` decides the status, `compaction.mjs` and `git.mjs` add their part.
3. `snapshot.mjs` is the only source of truth for the web server (`server.mjs`), the embedded view (`mcp.mjs` + `view.mjs`) and the terminal (`cli.mjs`). `api.mjs` holds every route; `activity.mjs`, `office.mjs`, `claims.mjs`, `hitl.mjs`, `editor.mjs`, `layout.mjs` and `config.mjs` do the work behind them.

## Learned Rules
- **Never vary item, flora, or cluster colors by harness/tool (`claude`, `codex`, `antigravity`, `local`).** Across ALL 4 styles (`formInk`, `formReef`, `formGarden`, `formSolar`), color strictly by status/state pigment (`COLORS`, `REEF_COLOR`, `GARDEN_COLOR`, `SOLAR_COLOR` — sharing exact hues with Ink/Garden/Reef), never by `e.tool`. Never turn idle items gray or brown-wilted.
- **Camera bounds & zoom invariants (`public/cluster-layout.js`, `public/canvas.js`):** never hardcode a zoom floor like `0.03`—use `computeFitZoom`, `ABS_MIN_ZOOM`, and `MAX_ZOOM`. Derive `panBounds` and `minZoom` from `computeCanvasBounds(C.values(), wb, vw, vh)` so: (1) `panBounds` is the exact world rectangle visible at `minZoom` (zero Narnia drift at max zoom out), (2) zooming in can always pan smoothly to all 4 edges shown at `minZoom`, (3) every corner cluster's `focusCluster` viewport fits inside `panBounds` so it centers dead-center, (4) clicking an item centers its visual `hit(e)` without changing zoom, and (5) zooming with an item selected anchors to that item.
- **Canvas 2D `ctx.filter = blur(...)` does NOT scale with `ctx.scale(SC, SC)`:** always convert world blur radii to offscreen canvas pixels (`refR * SC` / `R * SC`) in `paintReefStain` and `paintGardenStain`, and composite translucent Reef glass bells onto the main canvas with `globalCompositeOperation = 'screen'` clipped inside the cluster silhouette (`clipToCluster`).
- **Persistence & inline focus hydration (`public/canvas.js`):** apply `/api/layout` with `forceSrv = true` (overriding speculative pre-hydration positions/radii/styles/colors/species), defer `savePos()` POSTs until `/api/layout` settles, and re-apply pending `inlineFocusKey` after hydration unless the user already interacted.
- **Always visually verify canvas/camera changes before replying:** restart the live server (`127.0.0.1:4747`) after backend changes and run headless Chromium captures inspecting actual PNGs and numeric metrics (init, max zoom out + 4-edge zoom-in consistency, `focusCluster(Portfolio)`, item click + selected zoom, Reef vs concept metrics, Garden meadow 0-floating/0-outside, all 4 styles × 8 colors, persistence across fresh context, mobile, and inline MCP iframe). Never claim a visual/camera fix works from unit tests alone.
- **UI specificity & cleanup (`public/style.css`, `public/panel.js`, `public/app.js`):** use `:where(...)` (not `:is(#detail, ...)`) for generic button styling so `.hbtn.allow`/`.deny`, `.orow`, and `.hcard` keep priority; never show phase names (`Arrecife`/`Tinta`/etc.) or redundant color dots next to clicked item names, and never include a `resume` copy button.
