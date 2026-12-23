// Carpetas que cambian de nombre, de sitio o de carpeta madre: se hace de verdad en el disco.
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
/** Una carpeta de código y otra de datos nuevas. `look(rutas)`: el proyecto de cada conversación, como si el programa acabara de arrancar. */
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
  const how = platform === 'darwin' ? 'por su número' : 'buscándola';

  test(`una carpeta que cambia de ruta se sigue sola (${how})`, () => {
    const o = office(platform), old = o.mk('App Uno'), other = o.mk('grupo/Otra');
    assert.deepEqual(o.look(old, other), ['App Uno', path.join('grupo', 'Otra')]);
    o.mv('App Uno', 'Proyecto'); assert.deepEqual(o.look(old), ['Proyecto'], 'de nombre');
    o.mv('Proyecto', 'grupo/Proyecto'); assert.deepEqual(o.look(old), [path.join('grupo', 'Proyecto')], 'de sitio, después de cambiar de nombre');
    o.mv('grupo', 'Equipo'); assert.deepEqual(o.look(old, other), [path.join('Equipo', 'Proyecto'), path.join('Equipo', 'Otra')], 'la que la contiene');
    fs.mkdirSync(path.join(o.at('Equipo', 'Otra'), 'web'));
    assert.deepEqual(o.look(path.join(other, 'web')), [path.join('Equipo', 'Otra', 'web')], 'una subcarpeta que no se había visto');
    if (process.platform !== 'linux') { o.mv('Equipo/Proyecto', 'Equipo/PROYECTO'); assert.deepEqual(o.look(old), [path.join('Equipo', 'PROYECTO')], 'solo de mayúsculas'); }
    o.mv(process.platform === 'linux' ? 'Equipo/Proyecto' : 'Equipo/PROYECTO', 'App Uno'); assert.deepEqual(o.look(old, o.at('Proyecto')), ['App Uno', 'App Uno'], 'y de vuelta');
    assert.equal(createFolders(o.data, platform).now(path.join(other, 'src', 'a.js')), path.join(other, 'src', 'a.js'), 'lo que no existe se queda como está');
    fs.writeFileSync(o.at('Equipo', 'Otra', 'a.js'), '');
    assert.equal(createFolders(o.data, platform).now(path.join(other, 'a.js')), o.at('Equipo', 'Otra', 'a.js'), 'y sus archivos');
  });

  test(`lo guardado va con la carpeta (${how})`, () => {
    const o = office(platform), old = o.mk('antes');
    o.look(old); save(o, 'antes', 77);
    claim(o.data, { agent: 'a', cwd: old, scope: 'lib' });
    const was = spot(o, 'antes');
    o.mv('antes', 'despues');
    const [s] = o.see([old]);
    assert.deepEqual([s.cwd, s.project, s.origin], [o.at('despues'), 'despues', old]);
    assert.deepEqual([spot(o, 'despues'), spot(o, 'antes')], [was, [undefined, undefined, undefined]]);
    assert.deepEqual(listClaims(o.data).map((c) => [c.cwd, c.project]), [[o.at('despues'), 'despues']]);
    // si las conversaciones viejas ya no salen y solo hay una nueva, abierta en la ruta nueva
    o.mv('despues', 'final');
    assert.equal(o.see([o.at('final')])[0].origin, old);
    assert.deepEqual(spot(o, 'final'), was);
    // y un agente que sigue abierto con la ruta vieja reserva en el mismo proyecto
    const desk = createOffice({ dir: o.data, snapshot: () => ({ sessions: [], claims: [] }) });
    assert.equal(desk.claim({ agent: 'b', cwd: old, scope: 'lib' }).conflicts.length, 1);
  });
}

test('otra carpeta en la ruta de antes: cada una con lo suyo', () => {
  const o = office(), dir = o.mk('app'), t = Date.now();
  o.look(dir); save(o, 'app', 5);
  const was = spot(o, 'app');
  o.mv('app', 'app vieja');
  const wait = Date.now() + 20; while (Date.now() < wait);
  o.mk('app');
  const seen = o.see([{ cwd: dir, lastActive: t - 1000 }, { cwd: dir, lastActive: Date.now() + 1000 }]);
  assert.deepEqual(seen.map((s) => path.basename(s.cwd)), ['app vieja', 'app']);
  assert.deepEqual([spot(o, 'app vieja'), spot(o, 'app')[0]], [was, undefined]);
  // borrada y vuelta a descargar en la misma ruta: es la misma para quien la usa
  const p = o.mk('clon'); o.look(p); save(o, 'clon', 9);
  fs.rmdirSync(p); o.mk('clon');
  assert.deepEqual([o.look(p), spot(o, 'clon')[0]], [['clon'], [9, 1]]);
});

test('una carpeta borrada o en la papelera no se confunde con otra', () => {
  const o = office(), gone = o.mk('borrada'), binned = o.mk('tirada');
  o.look(gone, binned);
  fs.rmdirSync(gone); o.mv('tirada', '.Trash/tirada'); o.mk('nueva');
  assert.deepEqual(o.look(gone, binned), ['borrada', 'tirada']);
  o.mv('.Trash/tirada', 'recuperada');
  assert.deepEqual(o.look(binned), ['recuperada']);
});

test('un alias manual manda, y si su carpeta cambia también se sigue', () => {
  const o = office(), now = o.mk('hoy');
  fs.writeFileSync(path.join(o.data, 'aliases.json'), JSON.stringify({ [o.at('remota')]: now }));
  save(o, 'remota', 3);
  assert.deepEqual([o.look(o.at('remota')), spot(o, 'hoy')[0]], [['hoy'], [3, 1]]);
  o.mv('hoy', 'mañana');
  assert.deepEqual([o.look(o.at('remota'), now), spot(o, 'mañana')[0]], [['mañana', 'mañana'], [3, 1]]);
});
