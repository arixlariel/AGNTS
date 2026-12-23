import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

function findBin(name) {
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', '.bat', ''] : [''];
  for (const d of dirs) {
    for (const ext of exts) {
      const full = path.join(d, name + ext);
      try {
        fs.accessSync(full, fs.constants.X_OK);
        return full;
      } catch {}
    }
  }
  return null;
}

const APP = { antigravity: 'Antigravity', cursor: 'Cursor', code: 'Visual Studio Code' };
const EXE = { antigravity: 'Antigravity.exe', cursor: 'Cursor.exe', code: 'Code.exe' };

// En Mac lo normal es tener la app sin su comando de terminal: se busca la propia app
function findMacApp(name) {
  return ['/Applications', path.join(os.homedir(), 'Applications')]
    .map((d) => path.join(d, `${APP[name]}.app`))
    .find((p) => fs.existsSync(p)) || null;
}

// `open` vuelve enseguida y dice si ha podido
function macOpen(args) {
  const r = spawnSync('open', args, { stdio: 'ignore', timeout: 8000 });
  return !r.error && r.status === 0;
}

// Node no ejecuta los .cmd de Windows sin consola: se usa el programa que hay junto a ellos
function winExe(bin, name) {
  if (!/\.(cmd|bat)$/i.test(bin)) return bin;
  const exe = path.join(path.dirname(bin), '..', EXE[name]);
  const up = path.join(path.dirname(bin), '..', '..', '..', EXE[name]); // …/resources/app/bin
  return [exe, up].find((p) => fs.existsSync(p)) || null;
}

export function openInEditor(cwd, pref = 'auto', file = '') {
  if (!cwd || typeof cwd !== 'string') return { ok: false, error: 'Ruta no válida' };
  let real;
  try {
    real = (fs.realpathSync.native || fs.realpathSync)(cwd);
    if (!fs.statSync(real).isDirectory()) return { ok: false, error: 'La carpeta no existe' };
  } catch {
    return { ok: false, error: 'La carpeta no existe' };
  }

  let fileReal = '';
  if (file) {
    try {
      const abs = path.isAbsolute(file) ? file : path.join(real, file);
      fileReal = (fs.realpathSync.native || fs.realpathSync)(abs);
      if (!fs.statSync(fileReal).isFile()) return { ok: false, error: 'El archivo no existe' };
    } catch {
      return { ok: false, error: 'El archivo no existe' };
    }
    const rel = path.relative(real, fileReal);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, error: 'El archivo está fuera del proyecto' };
  }

  const order = pref === 'system' ? [] : pref === 'auto' ? ['antigravity', 'cursor', 'code'] : [pref, 'code'];
  const targets = fileReal ? [real, fileReal] : [real];
  for (const name of order) {
    const app = process.platform === 'darwin' && findMacApp(name);
    if (app && macOpen(['-a', app, ...targets])) return { ok: true, editor: name, cwd: real, ...(fileReal ? { file: fileReal } : {}) };
    const found = findBin(name);
    const bin = found && process.platform === 'win32' ? winExe(found, name) : found;
    if (!bin) continue;
    try {
      const child = spawn(bin, targets, { stdio: 'ignore', detached: true, windowsHide: true });
      child.on('error', () => {});
      child.unref();
      return { ok: true, editor: name, cwd: real, ...(fileReal ? { file: fileReal } : {}) };
    } catch {}
  }

  if (process.platform === 'darwin') {
    return macOpen([fileReal || real]) ? { ok: true, editor: 'system', cwd: real } : { ok: false, error: 'No se pudo abrir la carpeta' };
  }
  const [cmd, args] = process.platform === 'win32'
    ? ['explorer.exe', [fileReal || real]]
    : ['xdg-open', [fileReal || real]];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return { ok: true, editor: 'system', cwd: real };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}
