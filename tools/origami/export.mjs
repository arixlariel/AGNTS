// Writes the still geometry of each kind of cluster as plain numbers, for Blender to light.
import fs from 'node:fs';
import { fingerprint } from './fingerprint.mjs';
import { architecture, names } from '../../front/origami/engine/cluster.js';
import * as LOOK from '../../front/origami/data/look.js';

const out = process.argv[2];
if (!out) throw new Error('uso: node tools/origami/export.mjs <carpeta>');
fs.mkdirSync(out, { recursive: true });
for (const variant of [0, 1, 2]) {
  const { group } = architecture(names(), variant);
  const parts = group.children.map(({ material, geometry }) => ({ material: material.name, position: Array.from(geometry.attributes.position.array), normal: Array.from(geometry.attributes.normal.array), uv: Array.from(geometry.attributes.uv.array) }));
  fs.writeFileSync(`${out}/${variant}.json`, JSON.stringify({ fingerprint: fingerprint(group), parts }));
  console.log(variant, parts.map((p) => `${p.material}:${p.position.length / 9}`).join(' '));
}
fs.writeFileSync(`${out}/look.json`, JSON.stringify(LOOK));
