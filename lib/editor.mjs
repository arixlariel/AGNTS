// Abre una carpeta de proyecto, o un archivo suyo, en el editor. Si no hay ninguno instalado, la enseña en el explorador de archivos.
// Un archivo nunca se abre con el sistema: podría ser un programa.
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { HOME, realpath, stat } from './util.mjs';

// mac: lo que hay que encontrar en Aplicaciones · bin: su comando · exe: su programa en Windows
const EDITORS = {
  antigravity: { name: 'Antigravity IDE', mac: ['Antigravity IDE.app', 'Antigravity.app/Contents/Resources/app'], bin: 'agy-ide', exe: 'Antigravity IDE.exe' }, // Antigravity 2 a secas ya no lleva editor
  cursor: { name: 'Cursor', mac: ['Cursor.app'], bin: 'cursor', exe: 'Cursor.exe' },
  code: { name: 'VS Code', mac: ['Visual Studio Code.app'], bin: 'code', exe: 'Code.exe' },
};

/** Orden que lanza un editor, o null si no está instalado. */
function launcher({ mac, bin, exe }, { platform, home, env }) {
  if (platform === 'darwin') {
    for (const dir of ['/Applications', path.join(home, 'Applications')]) {
      const found = mac.find((p) => stat(path.join(dir, p)));
      if (found) return ['open', '-a', path.join(dir, found.split('/')[0])];
    }
  }
  const win = platform === 'win32';
  for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
    // en Windows el comando es un .cmd, que no se puede lanzar sin consola: se usa el programa al que llama
    const tries = win ? [`${bin}.exe`, ...(stat(path.join(dir, `${bin}.cmd`)) ? [`../${exe}`, `../../../${exe}`] : [])] : [bin];
    const found = tries.map((p) => path.join(dir, p)).find((p) => stat(p)?.isFile());
    if (found) return [found];
  }
  return null;
}

const EXPLORER = { darwin: 'el Finder', win32: 'el Explorador' };
function explorer(dir, file, platform) {
  if (platform === 'darwin') return file ? ['open', '-R', file] : ['open', '-a', 'Finder', dir];
  if (platform === 'win32') return ['explorer.exe', file ? `/select,"${file}"` : `"${dir}"`];
  return ['xdg-open', file ? path.dirname(file) : dir];
}

/** Dónde se abriría, con su orden: { name, cmd }. El editor elegido, si está; si no, el primero que haya. */
export function openPlan(dir, pref = 'auto', file = '', { platform = process.platform, home = HOME, env = process.env } = {}) {
  for (const id of pref === 'system' ? [] : new Set([pref, ...Object.keys(EDITORS)])) {
    const cmd = EDITORS[id] && launcher(EDITORS[id], { platform, home, env });
    if (cmd) return { name: EDITORS[id].name, cmd: [...cmd, dir, ...(file ? [file] : [])] };
  }
  return { name: EXPLORER[platform] || 'el gestor de archivos', cmd: explorer(dir, file, platform) };
}

const real = (p, kind) => { try { const r = realpath(p); return stat(r)[kind]() ? r : ''; } catch { return ''; } };

/** { ok, editor } con el nombre del programa que lo abre, o { ok: false, error }. */
export function openInEditor(cwd, pref, file = '') {
  const dir = real(cwd, 'isDirectory');
  if (!dir) return { ok: false, error: 'La carpeta ya no existe' };
  const target = file && real(path.resolve(dir, file), 'isFile');
  if (file && !target) return { ok: false, error: 'El archivo ya no existe' };
  const rel = target ? path.relative(dir, target) : '';
  if (rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, error: 'El archivo está fuera del proyecto' };

  const { name, cmd: [bin, ...args] } = openPlan(dir, pref, target);
  if (bin === 'open') { // vuelve enseguida y dice si ha podido
    const { status } = spawnSync(bin, args, { stdio: 'ignore', timeout: 8000 });
    return status === 0 ? { ok: true, editor: name } : { ok: false, error: `No se pudo abrir ${name}` };
  }
  spawn(bin, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: bin === 'explorer.exe' }).on('error', () => {}).unref();
  return { ok: true, editor: name };
}
