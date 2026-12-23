// Registros de Claude Code y Codex: archivos JSONL que solo crecen. Cada byte se lee una vez; de cada archivo
// queda un «libro» con lo que la vista necesita y la posición por la que se iba. Solo lectura.
import fs from 'node:fs';
import path from 'node:path';
import { DAY, HOUR, stat } from './util.mjs';

const CHUNK = 4 << 20;
const PEEK = 700;           // lo que se mira de una línea para saber si interesa
const KEEP = 100;           // acciones que se conservan aunque pasen de 24 h
const MAX_EVENTS = 20_000;  // por agente

/** Archivos que cumplen `test`, con su fecha y tamaño. */
export function listFiles(dir, depth, test, out = []) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { /* sin permiso o ya no está */ }
  for (const e of ents) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) listFiles(file, depth - 1, test, out); } else if (test(e.name, file)) {
      const st = stat(file);
      if (st) out.push({ file, mtime: st.mtimeMs, size: st.size, ino: st.ino });
    }
  }
  return out;
}

/** Pasa a `each` las líneas completas desde `from` y devuelve por dónde se queda: la última puede estar a medio escribir. */
function readLines(file, from, each) {
  const fd = fs.openSync(file, 'r');
  try {
    let buf = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(1, fs.fstatSync(fd).size - from)) + 1), have = 0, pos = from;
    for (;;) {
      if (have === buf.length) buf = Buffer.concat([buf], buf.length * 2); // una línea más larga que el trozo
      const n = fs.readSync(fd, buf, have, buf.length - have, pos + have);
      if (!n) return pos;
      have += n;
      const data = buf.subarray(0, have);
      let at = 0;
      for (let nl; (nl = data.indexOf(10, at)) >= 0; at = nl + 1) if (data[at] === 123) each(data, at, nl);
      if (at) { buf.copyWithin(0, at, have); have -= at; pos += at; }
    }
  } finally { fs.closeSync(fd); }
}

export const newBook = () => ({
  first: 0, last: 0, cwd: '', branch: '', model: '', effort: '', asked: '', steps: 0, open: false,
  ctx: null, cache: null, limits: null, compacted: null,
  usage: [],         // [cuándo, tokens, leídos de caché, entrada total] de cada respuesta
  events: [],
  calls: new Map(),  // llamadas sin respuesta
});

/** Ninguna llamada queda ya a la espera: acabó el turno o alguien lo cortó. */
export function closeCalls(b) {
  for (const e of b.calls.values()) { delete e.open; delete e.started; }
  b.calls.clear();
}

export function trimBook(b, now) {
  const old = (list, since, keep) => { let i = 0; while (i < list.length - keep && (list[i].t ?? list[i][0]) < since) i++; return i; };
  const e = Math.max(old(b.events, (b.events.at(-1)?.t || now) - DAY, KEEP), b.events.length - MAX_EVENTS), u = old(b.usage, now - 7 * DAY, 0);
  if (e > 0) b.events.splice(0, e);
  if (u > 0) b.usage.splice(0, u);
}

/** `skip(cabecera, libro)` descarta una línea sin interpretarla; `take(libro, línea)` la apunta. */
export function createLogReader({ skip, take }) {
  const books = new Map(); // archivo -> libro
  return {
    read(f, now = Date.now()) {
      let b = books.get(f.file);
      if (b && b.size === f.size && b.mtime === f.mtime) return b;
      if (!b || f.size < b.off || f.ino !== b.ino) { // nuevo, recortado o sustituido
        if (b) b.gone = true;
        books.set(f.file, b = { ...newBook(), off: 0, ino: f.ino });
      }
      try {
        b.off = readLines(f.file, b.off, (data, from, to) => {
          // una línea que no se entiende se salta: si parase la lectura, las de antes se apuntarían otra vez
          try { if (!skip(data.toString('latin1', from, Math.min(to, from + PEEK)), b)) take(b, JSON.parse(data.toString('utf8', from, to))); } catch { /* dañada o de otra versión */ }
        });
        b.size = f.size; b.mtime = f.mtime;
      } catch { /* ilegible ahora: se queda lo que hubiera */ }
      trimBook(b, now);
      return b;
    },
    /** Olvida los archivos que ya no están. */
    keep(files) { const now = new Set(files.map((f) => f.file)); for (const [k, b] of books) if (!now.has(k)) { b.gone = true; books.delete(k); } },
  };
}

/** Consumo exacto de las últimas 5 h y 7 días, sin lo que se relee de la caché, y qué parte de la entrada de las últimas 24 h salió de la caché. */
export function usageOf(b, now) {
  const u = { h5: 0, d7: 0, read: 0, input: 0 };
  for (const [t, tokens, read, input] of b.usage) {
    const age = now - t;
    if (age <= 7 * DAY) u.d7 += tokens - read;
    if (age <= 5 * HOUR) u.h5 += tokens - read;
    if (age <= DAY) { u.read += read; u.input += input; }
  }
  return u;
}
