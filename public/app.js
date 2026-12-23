import { createStage } from './engine/stage.js';
import { setMode } from './core/source.js';
import { state } from './core/store.js';

const canvas = document.getElementById('gl-canvas');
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
  document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:grid;place-items:center;color:#fff;font:14px monospace">No se pudo iniciar el motor 3D: ${String(e.message).replace(/</g, '&lt;')}</div>`);
}
