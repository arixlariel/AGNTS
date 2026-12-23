import { LANG, t } from './core/i18n.js';
import { createStage } from './engine/stage.js';
import { setMode } from './core/source.js';
import { state } from './core/store.js';

const canvas = document.getElementById('gl-canvas');
document.documentElement.lang = LANG;
canvas.setAttribute('aria-label', t('Interactive 3D ferrofluid agent monolith', 'Monolito 3D interactivo de agentes en ferrofluido'));
try {
  const stage = await createStage(canvas);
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
