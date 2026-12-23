// Paper, concrete, wood, brass, copper, wax and lantern light, with their grain drawn by code.
import * as THREE from 'three/webgpu';

let seed = 7;
export const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function canvasTexture(size, paint, color = false) {
  const el = document.createElement('canvas'); el.width = el.height = size;
  paint(el.getContext('2d'), size);
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** A grain of soft blotches and specks around white, to multiply a colour with. */
const grain = (blotch, speck, fibres = 0) => canvasTexture(256, (g, n) => {
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, n, n);
  const dot = (x, y, r, a, light, soft) => {
    const tone = light ? '255,255,255' : '0,0,0';
    for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) {
      if (soft) { const fade = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); fade.addColorStop(0, `rgba(${tone},${a})`); fade.addColorStop(1, `rgba(${tone},0)`); g.fillStyle = fade; } else g.fillStyle = `rgba(${tone},${a})`;
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, 7); g.fill();
    }
  };
  for (let i = 0; i < 70; i++) dot(rand() * n, rand() * n, 8 + rand() * 30, blotch * 2 * rand(), rand() < 0.5, true);
  for (let i = 0; i < 1400; i++) dot(rand() * n, rand() * n, 0.4 + rand() * 1.1, speck * rand(), rand() < 0.3);
  g.lineWidth = 0.7;
  for (let i = 0; i < fibres; i++) { const x = rand() * n, y = rand() * n, a = rand() * 6.3, l = 4 + rand() * 12; g.strokeStyle = `rgba(120,96,60,${0.12 * rand()})`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
}, true);

/** Washi stretched on a frame of thin slats. */
const washi = () => canvasTexture(128, (g, n) => {
  const glow = g.createRadialGradient(n / 2, n * 0.55, 6, n / 2, n / 2, n * 0.75);
  glow.addColorStop(0, '#fff6dc'); glow.addColorStop(0.6, '#ffd990'); glow.addColorStop(1, '#e3a654');
  g.fillStyle = glow; g.fillRect(0, 0, n, n);
  g.fillStyle = '#7a5630';
  for (let i = 0; i <= 3; i++) g.fillRect((i * (n - 5)) / 3, 0, 5, n);
  for (let i = 0; i <= 4; i++) g.fillRect(0, (i * (n - 4)) / 4, n, 4);
}, true);

export function createMaterials() {
  const paperMap = grain(0.035, 0.05, 420), stoneMap = grain(0.055, 0.2), woodMap = grain(0.09, 0.14, 160), lanternMap = washi();
  const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...extra });
  const paper = (color) => std(color, { map: paperMap, flatShading: true, side: THREE.DoubleSide });
  const all = {
    paper: paper('#f3ead6'), paperShade: paper('#e6dac0'), slab: std('#f1e7d1', { map: paperMap }), concrete: std('#c3beb4', { map: stoneMap }), concreteDark: std('#ada89f', { map: stoneMap }),
    wood: std('#c59c66', { map: woodMap, roughness: 0.7 }), brass: std('#b99350', { metalness: 0.85, roughness: 0.32 }), copper: std('#c47a4e', { metalness: 0.85, roughness: 0.3 }),
    thread: std('#a8262c', { roughness: 0.6 }), wax: std('#a5181d', { roughness: 0.3 }), ink: std('#4a4741'),
    lantern: new THREE.MeshStandardMaterial({ color: '#f1dcb4', map: lanternMap, emissive: '#ffffff', emissiveMap: lanternMap, emissiveIntensity: 0.62, roughness: 0.9 }),
    lanternOff: std('#d8cbb0', { map: lanternMap }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd68a').multiplyScalar(1.5) }),
    spark: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9a2e').multiplyScalar(2.2) }),
    hidden: new THREE.MeshBasicMaterial({ visible: false }),
  };
  const tinted = new Map();
  /** Paper dyed with a status colour: `strength` of the colour over cream. */
  all.dye = (hex, strength = 0.85) => {
    const key = `${hex} ${strength}`;
    if (!tinted.has(key)) tinted.set(key, paper(new THREE.Color('#f3ead6').lerp(new THREE.Color(hex), strength)));
    return tinted.get(key);
  };
  return all;
}
