// Searching what the agents have done, matched as Agent Canvas matches it: no case, no accents, every word.
export const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\\/g, '/');

/** { id: { t, text } } for the agents whose recent events contain every word: the demo's stand-in for Agent Canvas. */
export function searchEvents(sessions, q) {
  const words = plain(q).split(/\s+/).filter(Boolean), hits = {};
  if (!words.length) return hits;
  for (const s of sessions) {
    const e = [...(s.events || [])].reverse().find((x) => words.every((w) => plain(x.text).includes(w)));
    if (e) hits[s.id] = { t: e.t, text: e.text };
  }
  return hits;
}
