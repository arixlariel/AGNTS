// Mientras no estabas: qué se ha parado y qué ha terminado desde la última vez que miraste el lienzo.
import { URGENT_COLORS } from './palette.js';

export const AWAY = 15 * 60_000; // con una ausencia más corta no hay nada que resumir
const SEEN = 'agentCanvas.seen', BEAT = 30_000;

/**
 * Lo ocurrido entre `since` y `until`: primero quien se quedó esperándote, de más a menos urgente, y luego las conversaciones que
 * terminaron (sus subagentes no se cuentan). Dentro de cada grupo, lo más reciente. Quien ha vuelto a ponerse en marcha ya no sale.
 */
export function awayNews(sessions, since, until, colorOf) {
  const rank = (s) => { const k = URGENT_COLORS.indexOf(colorOf(s)); return k < 0 ? URGENT_COLORS.length : k; };
  const ended = (s) => s.state !== 'working' && s.kind === 'agent' && !s.parentId;
  return sessions.filter((s) => s.lastActive > since && s.lastActive <= until && (rank(s) < URGENT_COLORS.length || ended(s)))
    .sort((a, b) => rank(a) - rank(b) || b.lastActive - a.lastActive);
}

/** Apunta cuándo miras, en cualquier pestaña del navegador, y al volver tras un buen rato llama a onReturn(desde, hasta). */
export function watchReturn(onReturn) {
  const beat = () => {
    if (document.hidden) return;
    try {
      const now = Date.now(), seen = Number(localStorage.getItem(SEEN));
      localStorage.setItem(SEEN, String(now));
      if (seen && now - seen >= AWAY) onReturn(seen, now);
    } catch { /* el navegador no deja guardar nada: sin resumen */ }
  };
  setInterval(beat, BEAT); // también al despertar el ordenador: los avisos se paran mientras duerme
  document.addEventListener('visibilitychange', beat);
  beat();
}
