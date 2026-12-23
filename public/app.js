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
  const note = document.createElement('p');
  note.className = 'fatal';
  note.textContent = `The 3D engine could not start: ${e.message}`;
  document.body.append(note);
}
