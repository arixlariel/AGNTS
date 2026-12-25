import { DATA, HOME } from './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { claim, listClaims } from '../../backend/lib/claims.mjs';
import { createFolders } from '../../backend/lib/folders.mjs';
import { patchLayout, readLayout } from '../../backend/lib/layout.mjs';
import { createOffice } from '../../backend/lib/office.mjs';
import { createProjectResolver } from '../../backend/lib/projects.mjs';

let n = 0;
function office(platform) {
  const code = path.join(HOME, `codigo-${++n}`), data = path.join(DATA, `carpetas-${n}`);
  for (const d of [code, data]) fs.mkdirSync(d, { recursive: true });
  let now = Date.now();
  const at = (...p) => path.join(code, ...p);
  return {
    data, at, mk: (...p) => { fs.mkdirSync(at(...p), { recursive: true }); return at(...p); }, mv: (a, b) => { fs.mkdirSync(path.dirname(at(b)), { recursive: true }); fs.renameSync(at(a), at(b)); },
    see: (list) => createProjectResolver(data, platform)(list.map((s, i) => ({ id: `s${i}`, project: 'x', lastActive: now, ...(typeof s === 'string' ? { cwd: s } : s) })), now += 60_000),
    look(...cwds) { return this.see(cwds).map((s) => path.relative(code, s.cwd)); },
  };
}
const spot = (o, name) => ['pos2:', 'rt5:', 'style1:'].map((k) => readLayout(o.data)[`${k}dir:${o.at(name)}`]);
const save = (o, name, x) => patchLayout(o.data, { [`pos2:dir:${o.at(name)}`]: [x, 1], [`rt5:dir:${o.at(name)}`]: [500, 2], [`style1:dir:${o.at(name)}`]: [1, 4] });

for (const platform of new Set([process.platform, 'linux'])) {
  const how = platform === 'darwin' ? 'by its number' : 'by searching for it';

  test(`a folder that changes path is followed on its own (${how})`, () => {
    const o = office(platform), old = o.mk('App Uno'), other = o.mk('grupo/Otra');
    assert.deepEqual(o.look(old, other), ['App Uno', path.join('grupo', 'Otra')]);
    o.mv('App Uno', 'Proyecto'); assert.deepEqual(o.look(old), ['Proyecto'], 'renamed');
    o.mv('Proyecto', 'grupo/Proyecto'); assert.deepEqual(o.look(old), [path.join('grupo', 'Proyecto')], 'moved, after being renamed');
    o.mv('grupo', 'Equipo'); assert.deepEqual(o.look(old, other), [path.join('Equipo', 'Proyecto'), path.join('Equipo', 'Otra')], 'the one that holds it');
    fs.mkdirSync(path.join(o.at('Equipo', 'Otra'), 'web'));
    assert.deepEqual(o.look(path.join(other, 'web')), [path.join('Equipo', 'Otra', 'web')], 'a subfolder never seen before');
    if (process.platform !== 'linux') { o.mv('Equipo/Proyecto', 'Equipo/PROYECTO'); assert.deepEqual(o.look(old), [path.join('Equipo', 'PROYECTO')], 'only the letter case'); }
    o.mv(process.platform === 'linux' ? 'Equipo/Proyecto' : 'Equipo/PROYECTO', 'App Uno'); assert.deepEqual(o.look(old, o.at('Proyecto')), ['App Uno', 'App Uno'], 'and back');
    assert.equal(createFolders(o.data, platform).now(path.join(other, 'src', 'a.js')), path.join(other, 'src', 'a.js'), 'what does not exist stays as it is');
    fs.writeFileSync(o.at('Equipo', 'Otra', 'a.js'), '');
    assert.equal(createFolders(o.data, platform).now(path.join(other, 'a.js')), o.at('Equipo', 'Otra', 'a.js'), 'y sus archivos');
  });

  test(`saved data goes with the folder (${how})`, () => {
    const o = office(platform), old = o.mk('antes');
    o.look(old); save(o, 'antes', 77);
    claim(o.data, { agent: 'a', cwd: old, scope: 'lib' });
    const was = spot(o, 'antes');
    o.mv('antes', 'despues');
    const [s] = o.see([old]);
    assert.deepEqual([s.cwd, s.project, s.origin], [o.at('despues'), 'despues', old]);
    assert.deepEqual([spot(o, 'despues'), spot(o, 'antes')], [was, [undefined, undefined, undefined]]);
    assert.deepEqual(listClaims(o.data).map((c) => [c.cwd, c.project]), [[o.at('despues'), 'despues']]);
    o.mv('despues', 'final');
    assert.equal(o.see([o.at('final')])[0].origin, old);
    assert.deepEqual(spot(o, 'final'), was);
    const desk = createOffice({ dir: o.data, snapshot: () => ({ sessions: [], claims: [] }) });
    assert.equal(desk.claim({ agent: 'b', cwd: old, scope: 'lib' }).conflicts.length, 1);
  });
}

test('another folder at the old path: each keeps its own', () => {
  const o = office(), dir = o.mk('app'), t = Date.now();
  o.look(dir); save(o, 'app', 5);
  const was = spot(o, 'app');
  o.mv('app', 'app vieja');
  const wait = Date.now() + 20; while (Date.now() < wait);
  o.mk('app');
  const seen = o.see([{ cwd: dir, lastActive: t - 1000 }, { cwd: dir, lastActive: Date.now() + 1000 }]);
  assert.deepEqual(seen.map((s) => path.basename(s.cwd)), ['app vieja', 'app']);
  assert.deepEqual([spot(o, 'app vieja'), spot(o, 'app')[0]], [was, undefined]);
  const p = o.mk('clon'); o.look(p); save(o, 'clon', 9);
  fs.rmdirSync(p); o.mk('clon');
  assert.deepEqual([o.look(p), spot(o, 'clon')[0]], [['clon'], [9, 1]]);
});

test('a deleted or trashed folder is not mistaken for another', () => {
  const o = office(), gone = o.mk('borrada'), binned = o.mk('tirada');
  o.look(gone, binned);
  fs.rmdirSync(gone); o.mv('tirada', '.Trash/tirada'); o.mk('nueva');
  assert.deepEqual(o.look(gone, binned), ['borrada', 'tirada']);
  o.mv('.Trash/tirada', 'recuperada');
  assert.deepEqual(o.look(binned), ['recuperada']);
});

test('a manual alias wins, and if its folder changes it is followed too', () => {
  const o = office(), now = o.mk('today');
  fs.writeFileSync(path.join(o.data, 'aliases.json'), JSON.stringify({ [o.at('remota')]: now }));
  save(o, 'remota', 3);
  assert.deepEqual([o.look(o.at('remota')), spot(o, 'today')[0]], [['today'], [3, 1]]);
  o.mv('today', 'tomorrow');
  assert.deepEqual([o.look(o.at('remota'), now), spot(o, 'tomorrow')[0]], [['tomorrow', 'tomorrow'], [3, 1]]);
});
