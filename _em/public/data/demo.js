// The concept image as data: opening ?demo=1 shows exactly its four reefs and eleven agents.
export function demoSnapshot(now = Date.now()) {
  const sessions = [];
  const add = (project, title, extra) => sessions.push({
    id: `demo:${sessions.length}`, tool: ['claude', 'codex', 'antigravity'][sessions.length % 3], kind: 'agent', title, project, cwd: `/demo/${project}`,
    model: 'demo-model', effort: 'high', state: 'idle', lastActive: now - (sessions.length + 1) * 60_000, ctx: { used: 30_000 + sessions.length * 4000, max: 200_000 },
    events: [{ t: now - 120_000, kind: 'user', text: `Trabaja en ${title}` }, { t: now - 60_000, kind: 'tool', text: 'Edit reef.js', open: extra?.state === 'working' }],
    ...extra,
  });
  const working = { state: 'working', status: 'working' }, ship = { state: 'working', status: 'shipped', branch: 'main' };
  add('Bone Porcelain', 'Tallar la torre', working);
  add('Bone Porcelain', 'Publicar el arrecife', ship);
  add('Chitin Core', 'Indexar costillas', working);
  add('Chitin Core', 'Vigilar mareas', working);
  add('Chitin Core', 'Sellar escaleras', ship);
  add('Stone Reliquary', 'Leer el relicario', working);
  add('Stone Reliquary', 'Fundir ámbar', ship);
  add('Stone Reliquary', 'Desplegar faro', ship);
  add('Abyssal Vault', 'Sondear el fondo', working);
  add('Abyssal Vault', 'Iris 04', { state: 'idle', status: 'waiting', waitingFor: 'approval' });
  add('Abyssal Vault', 'Tormenta de contexto', { state: 'working', status: 'context', ctx: { used: 172_000, max: 200_000 } });
  return { now, demo: true, harnesses: [], claims: [], sessions };
}
/** The order the concept has its reefs in. */
export const DEMO_PLACES = { '/demo/Bone Porcelain': 0, '/demo/Chitin Core': 1, '/demo/Stone Reliquary': 2, '/demo/Abyssal Vault': 3 };
