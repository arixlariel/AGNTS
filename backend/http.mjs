// El servidor web de las tres vistas. Uno solo: cada una es una carpeta de front/ en su propio puerto, con los mismos datos y rutas.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readJsonBody } from './lib/storage.mjs';
import { stat } from './lib/util.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SHARED = path.join(ROOT, 'shared'), THREE = path.join(ROOT, 'node_modules', 'three');
/** Lo único que distingue a una vista de otra al servirla. */
export const APPS = {
  // los editores la abren en un marco propio y sus textos llevan estilos en línea
  canvas: { name: 'Agent Canvas', port: 4747, inlineStyle: true, frames: ' vscode-webview: vscode-file:' },
  ferrofluid: { name: 'Agent Ferrofluid', port: 4795, inlineStyle: true },
  origami: { name: 'Agent Origami', port: 4798 },
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.jpg': 'image/jpeg', '.png': 'image/png', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8' };

/** Cabeceras de una vista. Si su carpeta trae un importmap.json (usa three), se inyecta y la política lo admite a él y a nada más en línea. */
function headersOf({ inlineStyle, frames }, importMap) {
  const hash = importMap ? ` 'sha256-${createHash('sha256').update(importMap).digest('base64')}'` : '', data = importMap ? ' data: blob:' : '';
  return {
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(!frames && { 'X-Frame-Options': 'SAMEORIGIN', 'Cross-Origin-Embedder-Policy': 'require-corp' }),
    'Content-Security-Policy': `default-src 'none'; script-src 'self'${hash}; worker-src 'self'; style-src 'self'${inlineStyle ? " 'unsafe-inline'" : ''}; img-src 'self' data: blob:; connect-src 'self'${data}; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'${frames || ''}`,
  };
}

const isData = (pathname) => pathname === '/events' || pathname.startsWith('/api/');
/** Una web abierta en el navegador también alcanza 127.0.0.1: solo se atiende a esta página y a programas de esta máquina. */
function isForeign({ headers }, pathname) {
  const { host = '', origin } = headers, site = headers['sec-fetch-site'];
  const visit = headers['sec-fetch-mode'] === 'navigate' && !isData(pathname); // un enlace puede traer hasta aquí, pero no pedir datos
  return !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || Boolean(origin && origin !== `http://${host}`) || Boolean(site && !visit && !/^(same-origin|none)$/.test(site));
}

/**
 * El servidor de la vista `id`. `backend` da los datos: api({ route, method, body }) -> { status, data }, y
 * stream(res, headers), que deja abierta la respuesta de /events.
 */
export function createServer(id, backend) {
  const app = APPS[id], pub = path.join(ROOT, 'front', id);
  const mapFile = path.join(pub, 'importmap.json');
  const importMap = stat(mapFile) ? JSON.stringify(JSON.parse(fs.readFileSync(mapFile, 'utf8'))) : '';
  const HEADERS = headersOf(app, importMap), zipped = new Map(); // archivo -> { tag, body }

  function send(req, res, status, type, body, headers = {}, key) {
    let out = body;
    const zip = body.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (zip) {
      const hit = key && zipped.get(key);
      out = hit && hit.tag === headers.ETag ? hit.body : zlib.gzipSync(body, { level: key ? 6 : 1 });
      if (key) zipped.set(key, { tag: headers.ETag, body: out });
    }
    res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Content-Length': Buffer.byteLength(out), 'Cache-Control': 'no-store', ...headers, ...(zip && { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }) });
    res.end(req.method === 'HEAD' ? undefined : out);
  }
  const sendText = (req, res, status, text) => send(req, res, status, TYPES['.txt'], Buffer.from(text));
  const sendJson = (req, res, { status, data }) => send(req, res, status, TYPES['.json'], Buffer.from(JSON.stringify(data)));

  // lo de la vista, los módulos comunes de shared/ y three; nada más del disco sale de aquí
  const MOUNTS = [['/shared/', SHARED], ['/vendor/three/build/', path.join(THREE, 'build')], ['/vendor/three/examples/jsm/', path.join(THREE, 'examples', 'jsm')], ['/', pub]];
  function sendFile(req, res, pathname) {
    const [prefix, root] = MOUNTS.find(([p]) => pathname.startsWith(p)) || [];
    const file = root && path.resolve(root, pathname === '/' ? 'index.html' : pathname.slice(prefix.length));
    const type = file && TYPES[path.extname(file)];
    const st = type && file.startsWith(root + path.sep) && file !== mapFile && stat(file);
    if (!st || !st.isFile()) return sendText(req, res, 404, 'No existe');
    const headers = { ETag: `"${st.mtimeMs.toString(36)}-${st.size.toString(36)}"`, 'Cache-Control': 'no-cache' };
    if (req.headers['if-none-match'] === headers.ETag) return res.writeHead(304, { ...HEADERS, ...headers }).end();
    let body = fs.readFileSync(file);
    if (importMap && file === path.join(pub, 'index.html')) body = Buffer.from(body.toString().replace('<head>', `<head>\n  <script type="importmap">${importMap}</script>`));
    send(req, res, 200, type, body, headers, file);
  }

  /** Cambia cuando cambia un archivo de la vista: una pestaña abierta puede recargarse sola. */
  function version() {
    const files = [pub, SHARED].flatMap((dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)));
    return `${files.length}:${Math.max(...files.map((f) => stat(f)?.mtimeMs || 0))}`;
  }

  async function handle(req, res) {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (isForeign(req, pathname)) return sendText(req, res, 403, 'Solo desde esta máquina');
    const reading = req.method === 'GET' || req.method === 'HEAD';
    if (!isData(pathname)) return reading ? sendFile(req, res, pathname) : sendJson(req, res, { status: 405, data: { error: 'método no permitido' } });
    if (pathname === '/events') return backend.stream(res, HEADERS);
    if (reading) {
      if (pathname === '/api/version') return sendText(req, res, 200, version());
      return sendJson(req, res, backend.api({ route: req.url }));
    }
    // esta cabecera obliga al navegador a pedir permiso antes de mandar nada desde otra web
    if (req.headers['x-agent-canvas'] !== '1') return sendJson(req, res, { status: 405, data: { error: 'método no permitido' } });
    // solo la disposición del lienzo es grande
    const body = await readJsonBody(req, pathname === '/api/layout' ? 512 * 1024 : 16 * 1024);
    sendJson(req, res, backend.api({ route: req.url, method: req.method, body }));
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (res.headersSent) return res.destroy();
      const bad = e instanceof URIError || e.code === 'ERR_INVALID_URL';
      if (!bad && !e.status) console.error(req.method, req.url, e);
      sendJson(req, res, { status: bad ? 400 : e.status || 500, data: { error: bad ? 'dirección no válida' : e.status ? e.message : 'no se pudo completar' } });
    });
  });
}
