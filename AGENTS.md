# Agent Canvas — Project Rules

## Stack
- Node.js ESM (`>=22.13`), zero external runtime dependencies, Canvas 2D renderer (`public/`).

## Commands
- `npm start`: run server.
- `npm run demo`: run server in demo mode.
- `npm test`: run unit tests (`node --test`).
- `npm run check`: syntax, secret/path scan, and unit tests (`scripts/prepush-check.mjs`).
- `node cli.mjs <cmd>` (or `agent-canvas` bin): zero-token CLI for `status`, `brief`, `handoff`, `claim`, `release`, `claims`.

## Feature Map
- `public/flora.js`: pure watercolor flora primitives and 9 garden flower species (`cosmos`, `sunburst`, `iris`, `anemone`, `dahlia`, `hibiscus`, `daffodil`, `clematis`, `orchid`).
- `public/garden.js`: Golden Hour Garden renderer (luminous sky wash, converging sunbeams, 3 sculpted hills, flank ferns/reeds, feathery dandelion pappus seeds, shared Reef-style S-curve pollen currents, foreground grass & sunlit veil).
- `public/reef.js`: pelagic Reef renderer (god rays, caustics, ridges, gorgonians, leafy kelp, fish schools, glass bells, tapered tentacles, S-curve currents).
- `public/solar.js`: Sumi-e watercolor Solar renderer (daytime turquoise-to-apricot esoteric starry sky with sunbeams, shooting stars, clouds, crescent & dotted constellations, golden ochre sun + dry-brush `enso`, depth-split nib orbits, torn pigment-blot planets with split rings & matte moons, sumi-e comet, ink-thread links).
- `public/canvas.js`: 2D scene renderer (Ink, Reef, Garden, Solar styles) with server-first persistence hydration and inline MCP focus support.
- `public/cluster-layout.js`, `public/item-layout.js`: deterministic layout, camera bounds, adaptive label, Garden meadow, and `solveSolarOrbits` solvers.
- `lib/activity.mjs`: in-memory, searchable record of the last 24 h of every agent and subagent, read incrementally from the Claude/Codex logs (`/api/activity?q=`); other harnesses only expose the events their session holds.
- `lib/git.mjs`, `lib/hitl.mjs`, `lib/editor.mjs`, `lib/signals.mjs`, `lib/office.mjs`: cached `git status` monitor, Claude Code `PermissionRequest` HTTP hook queue (`/api/hooks/claude`, `/api/hitl/resolve`), safe local editor launcher (`/api/open-editor`), loop/collision detection (`loop`/`collision` → `siena`), and agent-facing office queries + ephemeral claims (`cli.mjs` by default; `mcp.mjs --with-office` optional).

## Learned Rules
- **Never vary item, flora, or cluster colors by harness/tool (`claude`, `codex`, `antigravity`, `local`).** Across ALL 4 styles (`formInk`, `formReef`, `formGarden`, `formSolar`), color strictly by status/state pigment (`COLORS`, `REEF_COLOR`, `GARDEN_COLOR`, `SOLAR_COLOR` — sharing exact hues with Ink/Garden/Reef), never by `e.tool`. Never turn idle items gray or brown-wilted.
- **Camera bounds & zoom invariants (`public/cluster-layout.js`, `public/canvas.js`):** never hardcode a zoom floor like `0.03`—use `computeFitZoom`, `ABS_MIN_ZOOM`, and `MAX_ZOOM`. Derive `panBounds` and `minZoom` from `computeCanvasBounds(C.values(), wb, vw, vh)` so: (1) `panBounds` is the exact world rectangle visible at `minZoom` (zero Narnia drift at max zoom out), (2) zooming in can always pan smoothly to all 4 edges shown at `minZoom`, (3) every corner cluster's `focusCluster` viewport fits inside `panBounds` so it centers dead-center, (4) clicking an item centers its visual `hit(e)` without changing zoom, and (5) zooming with an item selected anchors to that item.
- **Canvas 2D `ctx.filter = blur(...)` does NOT scale with `ctx.scale(SC, SC)`:** always convert world blur radii to offscreen canvas pixels (`refR * SC` / `R * SC`) in `paintReefStain` and `paintGardenStain`, and composite translucent Reef glass bells onto the main canvas with `globalCompositeOperation = 'screen'` clipped cleanly inside the silhouette contour (`extractSilhouetteContour`).
- **Persistence & inline focus hydration (`public/canvas.js`):** apply `/api/layout` with `forceSrv = true` (overriding speculative pre-hydration positions/radii/styles/colors/species), defer `savePos()` POSTs until `/api/layout` settles, and re-apply pending `inlineFocusKey` after hydration unless the user already interacted.
- **Always visually verify canvas/camera changes before replying:** restart the live server (`127.0.0.1:4747`) after backend changes and run headless Chromium captures inspecting actual PNGs and numeric metrics (init, max zoom out + 4-edge zoom-in consistency, `focusCluster(Portfolio)`, item click + selected zoom, Reef vs concept metrics, Garden meadow 0-floating/0-outside, all 4 styles × 8 colors, persistence across fresh context, mobile, and inline MCP iframe). Never claim a visual/camera fix works from unit tests alone.
- **UI specificity & cleanup (`public/style.css`, `public/panel.js`, `public/app.js`):** use `:where(...)` (not `:is(#detail, ...)`) for generic button styling so `.hbtn.allow`/`.deny`, `.orow`, and `.hcard` keep priority; never show phase names (`Arrecife`/`Tinta`/etc.) or redundant color dots next to clicked item names, and never include a `resume` copy button.
