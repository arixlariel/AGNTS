const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createClusterRng(seed) {
  let s = seed >>> 0;
  const R = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    R,
    U: (a, b) => a + (b - a) * R(),
    G: () => {
      let u = 0, v = 0;
      while (!u) u = R();
      while (!v) v = R();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
    },
  };
}

export function det01(seed, salt = 0) {
  const v = Math.sin(seed * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// Cohesive deterministic backdrop variation profile shared across Reef and Solar clusters.
export function buildBackdropVariation(r) {
  const lightSide = r.R() < 0.5 ? -1 : 1;
  const density = r.U(0.78, 1.24);
  const glowScale = r.U(0.82, 1.22);
  const animSpeed = r.U(0.76, 1.30);
  const driftDir = r.R() < 0.5 ? -1 : 1;
  return {
    lightSide,
    lightBias: lightSide * r.U(0.10, 0.34),
    gradTilt: r.U(-0.24, 0.24),
    stopMidA: r.U(0.26, 0.40),
    stopMidB: r.U(0.60, 0.74),
    density,
    glowScale,
    animSpeed,
    driftDir,
    phase: r.U(0, TAU),
    scaleCount: (base, min, max) => Math.round(clamp(base * density, min, max)),
  };
}

export function clusterBackdropVariation(key, fallbackRng = null) {
  if (key != null && key !== '') {
    return buildBackdropVariation(createClusterRng(hashSeed('cv:' + key)));
  }
  return buildBackdropVariation(fallbackRng || createClusterRng(1337));
}

export function clusterAnimVariation(seedOrKey) {
  const seed = typeof seedOrKey === 'number' ? seedOrKey : hashSeed('cv:' + seedOrKey);
  const r = createClusterRng(seed);
  return buildBackdropVariation(r);
}
