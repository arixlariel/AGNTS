// Optional sonification (off until the user turns it on): droplets for activity, a low bell for attention.
import { on } from '../core/store.js';

export function createAudio() {
  let ac = null, out = null, enabled = false, lastDrop = 0;
  function tone(f0, f1, dur, gain, type = 'sine', delay = 0) {
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  }
  on('event', (e) => {
    if (!enabled || document.hidden) return;
    if (e.type === 'activity') {
      if (ac.currentTime - lastDrop < 0.18) return;
      lastDrop = ac.currentTime;
      const f = 520 + Math.random() * 500;
      tone(f, f * 2.4, 0.09, 0.05);
    } else if (e.type === 'exit') tone(600, 180, 0.35, 0.06);
    else if (e.type === 'compact') tone(900, 300, 0.25, 0.06);
    else if (e.kind === 'waiting') { tone(392, 392, 1.1, 0.12); tone(587, 587, 1.3, 0.08, 'sine', 0.16); }
    else if (e.kind === 'fault' || e.kind === 'quota') tone(160, 62, 0.6, 0.16, 'triangle');
    else if (e.type === 'spawn') { tone(300, 900, 0.3, 0.07); }
  });
  return function toggle() {
    enabled = !enabled;
    if (enabled && !ac) { ac = new AudioContext(); out = ac.createDynamicsCompressor(); out.connect(ac.destination); }
    if (enabled) { ac.resume(); tone(440, 880, 0.2, 0.08); }
    return enabled;
  };
}
