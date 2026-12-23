// Formato de textos y cifras, sin DOM: lo comparten la interfaz y las frases de estado (también en el servidor).
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmtTok = (n) => {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n));
};

const span = (ms) => {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  return min < 1 ? null : min < 60 ? [min, 'm'] : min < 1440 ? [Math.floor(min / 60), 'h'] : [Math.floor(min / 1440), 'd'];
};
// Tiempo transcurrido: 'ahora', '5m', '3h', '2d'
export const ago = (t, now = Date.now()) => span(now - t)?.join('') || 'ahora';
export const agoText = (t, now = Date.now()) => { const a = ago(t, now); return a === 'ahora' ? a : `hace ${a}`; };
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Lo que falta hasta una fecha (en segundos o milisegundos): '45m', '3h 20m', '4d'
export const fmtReset = (t, now = Date.now()) => {
  const ms = (typeof t === 'number' && t < 1e12 ? t * 1000 : Number(t)) - now;
  if (!t || !Number.isFinite(ms) || ms <= 0) return '';
  const min = Math.round(ms / 60_000), h = Math.floor(min / 60);
  return min < 60 ? `${min}m` : h < 48 ? `${h}h${min % 60 ? ` ${min % 60}m` : ''}` : `${Math.round(h / 24)}d`;
};
