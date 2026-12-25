export function flowOf(sessions, usage) {
  return sessions.flatMap((s) => {
    const u = usage.get(s.id);
    return u?.d7 > 0 ? [{ id: s.id, tool: s.tool, project: s.project, title: s.title, h5: u.h5, d7: u.d7, ...(s.parentId && { parent: s.parentId }) }] : [];
  });
}
