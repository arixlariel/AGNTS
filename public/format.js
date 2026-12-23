// Formato de textos y cifras, sin DOM: lo comparten la interfaz y las frases de estado (también en el servidor).
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Los puntos que separan datos van dibujados: el de la letra pequeña casi no se ve
export const dots = (text) => esc(text).replace(/ · /g, '<i class="dot"> · </i>');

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
// La ruta como se dice: desde tu carpeta de usuario
export const shortPath = (p) => String(p || '').replace(/^(\/(?:Users|home)\/[^/]+|[A-Z]:\\Users\\[^\\]+)(?=[\\/]|$)/i, '~');
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Hora y día de una fecha: '9:05' y 'Hoy', 'Ayer' o 'Sáb 19 dic'
export const clock = (t) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const dayText = (t, now = Date.now()) => {
  const d = new Date(t), day = new Date(now);
  if (d.toDateString() === day.toDateString()) return 'Hoy';
  day.setDate(day.getDate() - 1);
  return d.toDateString() === day.toDateString() ? 'Ayer' : capital(d.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''));
};

// Una duración: '45m', '3h 20m', '4d'
export const lasting = (ms) => {
  const min = Math.round(ms / 60_000), h = Math.floor(min / 60);
  return min < 60 ? `${min}m` : h < 48 ? `${h}h${min % 60 ? ` ${min % 60}m` : ''}` : `${Math.round(h / 24)}d`;
};
// Lo que falta hasta una fecha
export const fmtReset = (t, now = Date.now()) => (t && t > now ? lasting(t - now) : '');

// Hora de una fecha próxima: 'las 4:10', 'mañana a las 9:00', 'el viernes', 'el 3 de enero'
export const untilText = (t, now = Date.now()) => {
  const d = new Date(t), day = new Date(now), time = `${d.getHours() === 1 ? 'la' : 'las'} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === day.toDateString()) return time;
  day.setDate(day.getDate() + 1);
  if (d.toDateString() === day.toDateString()) return `mañana a ${time}`;
  return t - now < 6 * 86_400_000 ? `el ${d.toLocaleDateString('es', { weekday: 'long' })}` : `el ${d.getDate()} de ${d.toLocaleDateString('es', { month: 'long' })}`;
};
