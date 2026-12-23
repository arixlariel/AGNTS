// Buscador de lo que ha hecho cada agente en las últimas 24 h. Todo sigue en memoria: nada se escribe ni sale de la máquina.
import { actOf, describe, splitTool } from '../../shared/tools.js';
import { eventsOf } from './sessions.mjs';
import { HOUR, base, clip } from './util.mjs';

/** Sin mayúsculas ni acentos y con / en las rutas; conserva la longitud para poder recortar alrededor de lo encontrado. */
const norm = (s) => String(s ?? '').normalize('NFC').replace(/[^\x00-\x7f]/g, (c) => c.normalize('NFD')[0]).toLowerCase().replace(/\\/g, '/');

const haystacks = new WeakMap(); // acción -> texto donde se busca
function haystack(e, child) {
  if (!haystacks.has(e)) haystacks.set(e, norm([...describe(e, child), ...(e.files || []), e.more || ''].join('\n')));
  return haystacks.get(e);
}

/** Una línea que empieza cerca de lo encontrado, para que se vea aunque la fila sea corta. */
function line(e, child, words) {
  const [verb, text] = describe(e, child);
  const file = e.files?.find((f) => words.some((w) => norm(f).includes(w)));
  if (file && !words.some((w) => norm(base(file)).includes(w))) return `${verb} ${clip(file.slice(Math.min(...words.map((w) => norm(file).indexOf(w)).filter((i) => i >= 0))), 90)}`;
  if (file) return `${verb} ${base(file)}`;
  const at = Math.min(...words.map((w) => norm(text).indexOf(w)).filter((i) => i >= 0));
  let from = 0;
  if (Number.isFinite(at) && at > 24) { const sp = text.lastIndexOf(' ', at - 8); from = sp > at - 24 ? sp + 1 : at; }
  return `${verb} ${from ? '…' : ''}${clip(text.slice(from), 90)}`.trim();
}

/** Agentes cuya actividad contiene todas las palabras: { id: { t, n, text } }. */
export function searchActivity(sessions, q, now = Date.now()) {
  const since = now - 24 * HOUR, words = norm(q).split(/\s+/).filter(Boolean), hits = {};
  if (!words.length) return hits;
  for (const s of sessions) {
    if (!(s.lastActive >= since)) continue;
    const child = Boolean(s.parentId);
    let best = null, rank = -1, n = 0;
    for (const e of eventsOf(s)) {
      if (e.t < since || !/^(user|say|tool|err|ask|note)$/.test(e.kind)) continue;
      const hay = haystack(e, child);
      if (!words.every((w) => hay.includes(w))) continue;
      n++;
      // quien edita un archivo cuenta más que quien solo lo nombra; a igualdad, lo último
      const r = e.files && actOf(splitTool(e.text)[0]) === 'edit' && e.files.some((f) => words.some((w) => norm(f).includes(w))) ? 1 : 0;
      if (r >= rank) { best = e; rank = r; }
    }
    if (best) hits[s.id] = { t: best.t, n, text: line(best, child, words) };
  }
  return hits;
}
