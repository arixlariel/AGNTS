import { LANG, t } from './core/i18n.js';
import { setMode } from './core/source.js';
import { state } from './core/store.js';

const canvas = document.getElementById('gl-canvas');
document.documentElement.lang = LANG;
canvas.setAttribute('aria-label', t('Interactive 3D ferrofluid agent office', 'Oficina 3D interactiva de agentes en ferrofluido'));
// a page left open moves to the new version by itself, once the files on disk have stopped changing
let loaded, seen;
const newer = async () => {
  const v = await fetch('/api/version', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : null), () => null);
  if (!v) return;
  loaded ??= v;
  if (v !== loaded && v === seen) location.reload();
  seen = v;
};
newer();
setInterval(newer, 4000);
try {
  // path traced with WebGPU; where there is none (or with ?gl=1) the raster room takes its place
  let stage = null;
  if (!new URLSearchParams(location.search).has('gl')) {
    try { stage = await (await import('./engine/rt/stage.js')).createStage(canvas); }
    catch (e) { console.warn('Sin trazado de rayos:', e.message); }
  }
  stage ||= await (await import('./engine/stage.js')).createStage(canvas);
  window.__stage = stage;
  try {
    const { createUI } = await import('./ui/ui.js');
    createUI(stage);
  } catch (e) {
    console.warn('UI no disponible:', e.message);
  }
  setMode(state.mode);
} catch (e) {
  console.error(e);
  const note = document.createElement('p');
  note.className = 'fatal';
  note.textContent = t(`The 3D engine could not start: ${e.message}`, `El motor 3D no pudo arrancar: ${e.message}`);
  document.body.append(note);
}
