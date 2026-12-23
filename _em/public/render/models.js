// Gets the meshes: from this browser's cache, or built by workers (a coarse version first, then the fine one).
const COUNT = 5, COARSE = 4.5, FINE = 1.8;
const SOURCES = ['../model/sdf.js', '../model/kit.js', '../model/islands.js', '../model/mesher.js'];

/** The cache key changes whenever a model or the mesher does. */
async function version() {
  const texts = await Promise.all(SOURCES.map((s) => fetch(new URL(s, import.meta.url)).then((r) => r.text())));
  let h = 2166136261;
  for (const t of texts) for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return `${h >>> 0}`;
}
const ask = (req) => new Promise((done) => { req.onsuccess = () => done(req.result); req.onerror = () => done(null); });
async function store() {
  if (!globalThis.indexedDB) return null;
  const open = indexedDB.open('embryo', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('mesh');
  const db = await ask(open);
  return db && ((mode) => db.transaction('mesh', mode).objectStore('mesh'));
}

/** Calls `onMesh(id, level, {data, indices})` for every model and level; resolves when all fine ones are in. */
export async function loadModels(onMesh) {
  const [key, db] = await Promise.all([version(), store().catch(() => null)]);
  const cached = db ? await Promise.all(Array.from({ length: COUNT }, (_, id) => ask(db('readonly').get(`${key}:${id}`)))) : [];
  const jobs = [];
  for (const level of [0, 1]) for (let id = 0; id < COUNT; id++) {
    if (cached[id]?.[level]) onMesh(id, level, cached[id][level]);
    // the lantern is small on screen but all detail
    else jobs.push({ id, level, voxel: (level ? FINE : COARSE) / (id === 4 ? 2.6 : 1) });
  }
  if (!jobs.length) return;
  db?.('readwrite').clear();
  const built = Array.from({ length: COUNT }, () => []);
  const workers = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
  await Promise.all(Array.from({ length: workers }, () => new Promise((done, fail) => {
    const worker = new Worker(new URL('../model/worker.js', import.meta.url), { type: 'module' });
    const next = () => { const job = jobs.shift(); if (job) worker.postMessage(job); else { worker.terminate(); done(); } };
    worker.onerror = (e) => { worker.terminate(); fail(new Error(e.message || 'model worker failed')); };
    worker.onmessage = ({ data: { id, level, data, indices } }) => {
      built[id][level] = { data, indices };
      onMesh(id, level, built[id][level]);
      if (db && built[id][0] && built[id][1]) db('readwrite').put(built[id], `${key}:${id}`);
      next();
    };
    next();
  })));
}
