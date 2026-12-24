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
  // the workshop: light baked in Blender, drawn with WebGL2
  const stage = await (await import('./engine/room/stage.js')).createStage(canvas);
  if (!stage) throw new Error(t('this browser cannot draw in WebGL2 with float targets', 'este navegador no puede dibujar en WebGL2 con texturas flotantes'));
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
  // a server started before this version does not know the new kinds of file: the page is new, the server is not
  if (/: 404$/.test(e.message)) note.textContent += t('. Stop the server and start it again: it is older than this version.', '. Para el servidor y vuelve a arrancarlo: es anterior a esta versión.');
  document.body.append(note);
}
