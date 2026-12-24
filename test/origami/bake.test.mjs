import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { BAKED } from '../../front/origami/data/look.js';
import { architecture, names } from '../../front/origami/engine/cluster.js';
import { fingerprint } from '../../tools/origami/fingerprint.mjs';

const asset = (name) => new URL(`../../front/origami/assets/${name}`, import.meta.url);
const manifest = JSON.parse(fs.readFileSync(asset('bake.json')));

test('los mapas de luz son de las maquetas que pliega el código (si falla: tools/origami/bake.sh)', () => {
  for (const variant of [0, 1, 2]) {
    const { group } = architecture(names(), variant), baked = manifest[variant];
    assert.equal(baked.fingerprint, fingerprint(group), `clúster ${variant}`);
    const parts = group.children.filter((m) => BAKED.includes(m.material.name)).map((m) => [m.material.name, m.geometry.attributes.position.count]);
    assert.deepEqual(baked.parts, parts);
    assert.equal(fs.statSync(asset(`${variant}-uv.bin`)).size, parts.reduce((sum, [, n]) => sum + n * 4, 0));
    for (const map of ['sky', 'lamps', 'floor']) assert.ok(fs.existsSync(asset(`${variant}-${map}.png`)));
  }
});
