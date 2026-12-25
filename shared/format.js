export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const dots = (text) => esc(text).replace(/ · /g, '<i class="dot"> · </i>');

export const fmtTok = (n) => {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n));
};

export const agoText = (t, now = Date.now()) => {
  const min = Math.floor(Math.max(0, now - t) / 60_000);
  const [n, unit] = min < 60 ? [min, 'minute'] : min < 1440 ? [Math.floor(min / 60), 'hour'] : [Math.floor(min / 1440), 'day'];
  return n ? `${n} ${unit}${n === 1 ? '' : 's'} ago` : 'now';
};
export const shortPath = (p) => String(p || '').replace(/^(\/(?:Users|home)\/[^/]+|[A-Z]:\\Users\\[^\\]+)(?=[\\/]|$)/i, '~');
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const clock = (t) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const dayText = (t, now = Date.now()) => {
  const d = new Date(t), day = new Date(now);
  if (d.toDateString() === day.toDateString()) return 'Today';
  day.setDate(day.getDate() - 1);
  return d.toDateString() === day.toDateString() ? 'Yesterday' : capital(d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''));
};

export const lasting = (ms) => {
  const min = Math.round(ms / 60_000), h = Math.floor(min / 60);
  return min < 60 ? `${min}m` : h < 48 ? `${h}h${min % 60 ? ` ${min % 60}m` : ''}` : `${Math.round(h / 24)}d`;
};
export const fmtReset = (t, now = Date.now()) => (t && t > now ? lasting(t - now) : '');

export const untilText = (t, now = Date.now()) => {
  const d = new Date(t), day = new Date(now), time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === day.toDateString()) return time;
  day.setDate(day.getDate() + 1);
  if (d.toDateString() === day.toDateString()) return `tomorrow at ${time}`;
  return d.toLocaleDateString('en-GB', t - now < 6 * 86_400_000 ? { weekday: 'long' } : { day: 'numeric', month: 'long' });
};
