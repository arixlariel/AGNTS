// Datos de la lámina Caudal de Canvas: los tokens.

/** Tokens de cada conversación en las últimas 5 h y 7 días. `usage` es id -> { h5, d7 }. */
export function flowOf(sessions, usage) {
  return sessions.flatMap((s) => {
    const u = usage.get(s.id);
    return u?.d7 > 0 ? [{ id: s.id, tool: s.tool, project: s.project, title: s.title, h5: u.h5, d7: u.d7, ...(s.parentId && { parent: s.parentId }) }] : [];
  });
}
