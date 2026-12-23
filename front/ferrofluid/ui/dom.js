// Tiny DOM + canvas helpers. Data strings only ever go through textContent.
import { t } from '../core/i18n.js';
import { agoText, capital } from '../../../shared/format.js';
import { KIND_COLOR, sessionKind } from '../core/store.js';
import { contextFill } from '../core/status.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((c) => c != null && c !== false));
  return el;
}
export function s(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}
export const panel = (cls, title, meta, ...body) =>
  h('section', { class: `panel ${cls}` }, title ? h('div', { class: 'head' }, h('span', {}, title), meta || h('b')) : null, ...body);

export const color = (kind) => KIND_COLOR[kind] || KIND_COLOR.done;
export const MOD_K = /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
export const kindOf = sessionKind;
export const fmtTokens = (n) => (n == null || Number.isNaN(n) ? '--' : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
export function fmtAgo(ts) {
  if (!ts) return '--';
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return sec < 60 ? `${sec}s` : sec < 3600 ? `${Math.floor(sec / 60)}m` : sec < 86400 ? `${Math.floor(sec / 3600)}h` : `${Math.floor(sec / 86400)}d`;
}
/** The same age in a sentence: 'hace 4 días', worded as on Canvas. */
export const fmtSince = (ts) => (!ts ? '--' : t(`${fmtAgo(ts)} ago`, capital(agoText(ts))));
export const ctxRatio = (x) => contextFill(x)?.ratio ?? 0;
export function hash(str) { let n = 2166136261; for (const c of String(str)) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return (n >>> 0) / 4294967296; }

// HiDPI canvas that tracks its CSS size. Returns {ctx,w,h} or null while hidden.
export function fit(canvas) {
  const w = canvas.clientWidth, ht = canvas.clientHeight;
  if (!w || !ht) return null;
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(ht * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, ht);
  return { ctx, w, h: ht };
}
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
