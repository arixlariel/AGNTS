// Quota vessels: a real 1D wave equation on each liquid surface.
import { t as tr } from '../core/i18n.js';
import { state, on } from '../core/store.js';
import { h, panel, fit, fmtTokens } from './dom.js';

const N = 18;
const hue = (p) => (p >= 85 ? '#ff2448' : p >= 65 ? '#ffc04d' : '#58e1ff');

export function createReservoirs(anim) {
  const canvas = h('canvas', { role: 'img', 'aria-label': tr('Quota per harness', 'Cuota de cada harness'), title: tr('Tokens of the last 7 days (cache reads included) and share of the last 24 h of input read from cache. A dash means the harness does not report it; ≈0 means the window has reset and nothing has been reported since', 'Tokens de los últimos 7 días (incluye lecturas de caché) y parte de la entrada de las últimas 24 h leída de caché. Un guion significa que el harness no lo informa; ≈0, que la ventana se reinició y aún no ha informado') });
  const meta = h('b', {}, tr('5H USED % · WEEK MARK', '% DE 5H · RAYA: SEMANA'));
  const el = panel('reservoirs', tr('RESERVOIRS', 'CUOTAS'), meta, canvas);
  const tanks = new Map();

  on('change', () => {
    const seen = new Set();
    for (const hs of state.harnesses.filter((x) => x.active !== false)) {
      seen.add(hs.id);
      let t = tanks.get(hs.id);
      if (!t) { t = { y: new Float32Array(N), v: new Float32Array(N), level: 0 }; tanks.set(hs.id, t); }
      const pct = hs.quota5h?.pct ?? null;
      if (t.pct != null && pct != null && pct !== t.pct) t.v[(Math.random() * N) | 0] += (pct - t.pct) * 6 + 14;
      Object.assign(t, { pct, assumed: pct === 0 && hs.quota5h.resetsAt == null, week: hs.quotaWeek?.pct ?? null, cache: hs.cacheHitPct, label: hs.label || hs.id, tokens: hs.tokens7d, working: hs.working });
    }
    for (const k of tanks.keys()) if (!seen.has(k)) tanks.delete(k);
    canvas.setAttribute('aria-label', [...tanks.values()].map((t) => `${t.label} ${t.pct ?? tr('not reported', 'sin informar')}`).join(', '));
  });
  on('event', (e) => { const t = tanks.get(e.session?.tool); if (t) t.v[(Math.random() * N) | 0] -= 22; });

  anim((dt) => {
    const f = fit(canvas);
    if (!f || !tanks.size) return;
    const { ctx, w, h: ht } = f, list = [...tanks.values()].slice(0, 5);
    const cw = w / list.length, tw = Math.min(46, cw - 16), top = 20, bot = ht - 42;
    if (tw < 8 || bot - top < tw) return;
    list.forEach((t, i) => {
      const x = cw * i + (cw - tw) / 2, val = t.pct ?? 0;
      t.level += (val / 100 - t.level) * Math.min(1, dt * 3);
      for (let k = 0; k < 2; k++) {
        for (let j = 0; j < N; j++) {
          const lap = (t.y[j - 1] ?? t.y[j]) + (t.y[j + 1] ?? t.y[j]) - 2 * t.y[j];
          t.v[j] += (lap * 620 - t.y[j] * 18 - t.v[j] * 1.6) * (dt / 2);
        }
        for (let j = 0; j < N; j++) t.y[j] += t.v[j] * (dt / 2);
      }
      if (t.working && Math.random() < dt * t.working * 2) t.v[(Math.random() * N) | 0] += (Math.random() - 0.5) * 24;
      const surf = bot - (bot - top) * t.level;
      ctx.save();
      ctx.beginPath(); ctx.roundRect(x, top, tw, bot - top, [6, 6, tw / 2, tw / 2]); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,.03)'; ctx.fillRect(x, top, tw, bot - top);
      if (t.pct != null) {
        ctx.beginPath(); ctx.moveTo(x, bot);
        for (let j = 0; j < N; j++) ctx.lineTo(x + (tw * j) / (N - 1), surf + Math.max(-7, Math.min(7, t.y[j])));
        ctx.lineTo(x + tw, bot);
        const g = ctx.createLinearGradient(x, surf, x, bot);
        g.addColorStop(0, hue(val)); g.addColorStop(0.18, `${hue(val)}88`); g.addColorStop(1, '#05070d');
        ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 0.8; ctx.stroke();
      }
      const gl = ctx.createLinearGradient(x, 0, x + tw, 0);
      gl.addColorStop(0, 'rgba(255,255,255,.22)'); gl.addColorStop(0.18, 'rgba(255,255,255,0)'); gl.addColorStop(0.8, 'rgba(255,255,255,0)'); gl.addColorStop(0.93, 'rgba(255,255,255,.14)');
      ctx.fillStyle = gl; ctx.fillRect(x, top, tw, bot - top);
      ctx.restore();
      ctx.strokeStyle = 'rgba(190,205,235,.3)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(x, top, tw, bot - top, [6, 6, tw / 2, tw / 2]); ctx.stroke();
      if (t.week != null) { const wy = bot - (bot - top) * (t.week / 100); ctx.fillStyle = '#fff'; ctx.fillRect(x - 4, wy, 6, 1.5); ctx.fillRect(x + tw - 2, wy, 6, 1.5); }
      ctx.textAlign = 'center'; const mid = x + tw / 2;
      ctx.fillStyle = '#eef2fb'; ctx.font = '700 15px "DIN Condensed", sans-serif';
      ctx.fillText(t.pct == null ? '—' : `${t.assumed ? '≈' : ''}${Math.round(val)}`, mid, top - 6);
      ctx.fillStyle = '#9aa4bb'; ctx.font = '9px "SF Mono", monospace';
      ctx.fillText(String(t.label).slice(0, 11).toUpperCase(), mid, ht - 28);
      ctx.fillStyle = '#5d667c';
      ctx.fillText(t.tokens == null ? '7D —' : `7D ${fmtTokens(t.tokens)}`, mid, ht - 16);
      ctx.fillText(t.cache == null ? tr('CACHE —', 'CACHÉ —') : `${tr('CACHE', 'CACHÉ')} ${Math.round(t.cache)}%`, mid, ht - 5);
    });
  });
  return el;
}
