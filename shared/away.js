import { ALERT_COLORS } from './palette.js';

export const AWAY = 15 * 60_000;
const SEEN = 'agentCanvas.seen', BEAT = 30_000;

export function awayNews(sessions, since, until, colorOf) {
  const rank = (s) => { const k = ALERT_COLORS.indexOf(colorOf(s)); return k < 0 ? ALERT_COLORS.length : k; };
  const ended = (s) => s.state !== 'working' && s.kind === 'agent' && !s.parentId;
  return sessions.filter((s) => s.lastActive > since && s.lastActive <= until && (rank(s) < ALERT_COLORS.length || ended(s)))
    .sort((a, b) => rank(a) - rank(b) || b.lastActive - a.lastActive);
}

export function watchReturn(onReturn) {
  const beat = () => {
    if (document.hidden) return;
    try {
      const now = Date.now(), seen = Number(localStorage.getItem(SEEN));
      localStorage.setItem(SEEN, String(now));
      if (seen && now - seen >= AWAY) onReturn(seen, now);
    } catch { }
  };
  setInterval(beat, BEAT);
  document.addEventListener('visibilitychange', beat);
  beat();
}
