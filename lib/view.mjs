// Construye la vista embebida: la misma interfaz de public/ en un único HTML, sin red.
// Los datos no llegan por localhost sino por el propio anfitrión (MCP Apps: tools/call), así funciona dentro de un iframe aislado.
import fs from 'node:fs';
import path from 'node:path';

// Orden de dependencia sacado de los propios import: un módulo nuevo en public/ entra solo.
function modules(read, name = 'app.js', seen = new Set(), out = []) {
  if (seen.has(name)) return out; seen.add(name);
  for (const m of read(name).matchAll(/^import\s*\{[^}]*\}\s*from\s*'\.\/([\w.-]+)'/gm)) modules(read, m[1], seen, out);
  out.push(name); return out;
}

function wrap(name, src) {
  const names = [];
  const body = src
    .replace(/^import\s*\{([^}]*)\}\s*from\s*'\.\/([\w.-]+)';?.*$/gm, (_, list, from) => `const {${list.replace(/\s+as\s+/g, ': ')}} = __m['${from}'];`)
    .replace(/^export\s+(const|let|function|class|async function)\s+([\w$]+)/gm, (_, kind, id) => { names.push(id); return `${kind} ${id}`; });
  if (/^(import|export)\b/m.test(body)) throw new Error(`vista embebida: import/export no soportado en ${name}`);
  return `__m['${name}'] = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();`;
}

// Puente con el anfitrión. Se ejecuta antes que la app: sustituye fetch('/api/…') y EventSource('/events').
const BRIDGE = `
const __wait = new Map(); let __id = 0, __patience = 15000;
const __post = (msg) => window.parent.postMessage({ jsonrpc: '2.0', ...msg }, '*');
const __request = (method, params, ms = __patience) => new Promise((resolve, reject) => {
  const id = ++__id; __wait.set(id, { resolve, reject }); __post({ id, method, params });
  setTimeout(() => { if (__wait.delete(id)) reject(new Error('el anfitrión no responde')); }, ms);
});
const __setFocus = (f) => {
  if (!f) return;
  window.__canvasFocus = f;
  window.dispatchEvent(new CustomEvent('canvas-focus', { detail: f }));
};
addEventListener('message', (ev) => {
  if (ev.source !== window.parent) return;
  const m = ev.data; if (!m || m.jsonrpc !== '2.0') return;
  if (m.method && m.id !== undefined) return __post({ id: m.id, result: {} }); // ping, resource-teardown
  if (m.method === 'ui/notifications/tool-input') {
    const a = m.params && m.params.arguments;
    if (a && (a.project || a.cwd)) __setFocus({ project: a.project || '', cwd: a.cwd || '' });
    return;
  }
  if (m.method === 'ui/notifications/tool-result') {
    const sc = m.params && m.params.structuredContent;
    if (sc && sc.focus) __setFocus(sc.focus);
    return;
  }
  const w = __wait.get(m.id); if (!w) return; __wait.delete(m.id);
  if (m.error) w.reject(new Error(m.error.message || 'error del anfitrión')); else w.resolve(m.result);
});
async function __api(route, method = 'GET', body) {
  const r = await __request('tools/call', { name: 'canvas_api', arguments: { route, method, body: body ?? null } });
  const text = r && r.content && r.content[0] && r.content[0].text;
  return r && r.structuredContent ? r.structuredContent : JSON.parse(text || '{}');
}
window.fetch = async (url, opts = {}) => {
  let body = null;
  if (opts.body != null) { if (typeof opts.body === 'string') { try { body = JSON.parse(opts.body); } catch { body = null; } } else body = opts.body; }
  const o = await __api(String(url), opts.method || 'GET', body);
  return { ok: (o.status || 500) < 300, status: o.status, json: async () => o.data };
};
window.EventSource = class {
  constructor() { this.stop = false; this.last = ''; const tick = async () => { if (this.stop) return; if (!document.hidden) { try { const o = await __api('/api/state'); const { now: _n, ...det } = o.data || {}; const sig = JSON.stringify(det); if (sig !== this.last) { this.last = sig; this.onmessage && this.onmessage({ data: JSON.stringify(o.data) }); } } catch (e) { this.onerror && this.onerror(e); } } setTimeout(tick, 2500); }; setTimeout(tick, 0); }
  close() { this.stop = true; }
};
try { void window.localStorage.length; } catch (_) { const m = new Map(); Object.defineProperty(window, 'localStorage', { value: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() } }); }
`;

const BOOT = `
(async () => {
  let ctx = {};
  try { const r = await __request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'agent-canvas', version: '1.0.0' }, appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] } }, 3000); ctx = (r && r.hostContext) || {}; __post({ method: 'ui/notifications/initialized', params: {} }); }
  catch (e) { console.error(e); __patience = 3000; } // se abre igual, y avisa de que no hay conexión
  const fixed = ctx.containerDimensions && ctx.containerDimensions.height;
  const isInline = (ctx.displayMode || 'inline') === 'inline';
  window.__canvasInline = isInline;
  if (isInline) document.documentElement.classList.add('inline');
  if (!fixed && isInline) {
    document.documentElement.classList.add('inline-auto');
    __post({ method: 'ui/notifications/size-changed', params: { width: document.documentElement.scrollWidth, height: 600 } });
    for (let i = 0; i < 20 && innerHeight < 500; i++) await new Promise((r) => setTimeout(r, 50));
  }
  if (isInline && !window.__canvasFocus && __patience > 3000) {
    try { const o = await __api('/api/focus'); if (o && o.data && o.data.focus) __setFocus(o.data.focus); } catch (_) {}
  }
  __startApp();
})();
`;

// En la tarjeta del chat hay poco sitio: se oculta lo accesorio.
const INLINE_CSS = `html.inline, html.inline body { height: 100%; overflow: hidden; }
html.inline-auto, html.inline-auto body { height: 600px; min-height: 600px; }
html.inline .cycle { display: flex; justify-content: center; left: 50%; right: auto; top: 12px; bottom: auto; transform: translateX(-50%); width: max-content; --gap: 6px; padding: 6px 12px; font-size: 9.5px; letter-spacing: .04em; max-width: calc(100vw - 144px); flex-wrap: wrap; }
html.inline body.dock-open .cycle { left: calc(68px + (100vw - 420px) / 2); max-width: calc(100vw - 440px); }
@media (max-width:1050px){ html.inline body.dock-open .cycle { display: none; } }
@media (max-width:700px){ html.inline .cycle { left: 68px; transform: none; max-width: calc(100vw - 82px); } }`;

export function buildView(publicDir) {
  const files = new Map();
  const read = (f) => {
    if (!files.has(f)) files.set(f, fs.readFileSync(path.join(publicDir, f), 'utf8'));
    return files.get(f);
  };
  const html = read('index.html');
  const app = modules(read).map((f) => wrap(f, read(f))).join('\n');
  const script = `${BRIDGE}\nfunction __startApp() {\nconst __m = {};\n${app}\n}\n${BOOT}`.replace(/<\/script/gi, '<\\/script');
  return html
    .replace(/<link rel="stylesheet" href="style\.css">/, () => `<style>\n${read('style.css')}\n${INLINE_CSS}\n</style>`)
    .replace(/<script type="module" src="app\.js"><\/script>/, () => `<script>\n${script}\n</script>`);
}
