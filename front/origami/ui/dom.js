export function h(tag, props = {}, ...children) {
  const svg = /^(svg|path|circle|line|polyline|g)$/.test(tag), el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false).map((c) => (typeof c === 'string' ? c.replace(/[\u202A-\u202E\u2066-\u2069]/g, '') : c)));
  return el;
}
