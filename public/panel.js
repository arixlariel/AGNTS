// Panel de detalle de una sesión y ajustes (umbrales de contexto, notificaciones). Estilo papel y acuarela.
import { statusPhrase } from './status.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const KIND_COLOR = { waiting: '#e8442f', quota: '#e0307f', error: '#7a4a2e', compact: '#7a4fe0', context: '#7a4fe0', working: '#38bdf8', done: '#86b27a' };

// Iconos sencillos de cada herramienta (trazo propio, no son los logotipos oficiales).
export const TOOL_ICON = {
  claude: '<svg viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/></g></svg>',
  codex: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.8l8.2 4.7v9L12 21.2l-8.2-4.7v-9z"/><path d="M8.6 10l3 2-3 2M13 14.4h2.6"/></svg>',
  antigravity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="15.5" rx="8.5" ry="3.2"/><path d="M12 12.5V3.5M8.5 7L12 3.5 15.5 7"/></svg>',
  local: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="11" rx="2"/><path d="M9 20h6M12 16v4"/></svg>',
};

export function phraseOf(s, cfg) { return statusPhrase(s, cfg); }

export function detailHTML(s, { cfg, tool, color, ago, phase }) {
  const ph = statusPhrase(s, cfg), c = KIND_COLOR[ph.kind] || color;
  const ratio = s.ctx && s.ctx.max ? Math.min(1, s.ctx.used / s.ctx.max) : null;
  const meta = [s.model, s.steps ? `${s.steps} pasos` : '', `activo hace ${ago(s.lastActive)}`, phase].filter(Boolean).map(esc).join(', ');
  const k = s.compact, at = k && s.ctx ? k.at : 0, mx = s.ctx ? s.ctx.max : 0;
  const kb = (n) => Math.round(n / 1000) + 'k';
  const ctx = ratio == null ? '' : `<div class="ctxbox"><div class="ctx"><i style="width:${(ratio * 100).toFixed(1)}%"></i>
      ${at ? `<b class="tick" style="left:${Math.min(100, (cfg.contextWarn * at / mx) * 100)}%" title="Aviso"></b><b class="tick cp" style="left:${Math.min(100, (at / mx) * 100)}%" title="Compacta aquí"></b>` : ''}</div>
    <div class="ctxl"><span>contexto ${Math.round(ratio * 100)}%</span><span>${kb(s.ctx.used)} de ${kb(mx)}</span></div>
    ${at ? `<div class="ctxl"><span>compacta a ${kb(at)}${k.observed && k.observed !== at ? `, última vez a ${kb(k.observed)}` : ''}</span></div><div class="csrc">${esc(k.label)}</div>` : ''}</div>`;
  return `<button class="x" id="closeD">×</button>
    <div class="dhead"><span class="tico" style="color:${esc(color)}">${TOOL_ICON[s.tool] || TOOL_ICON.local}</span>
      <div><div class="tname">${esc(tool.name)}</div><div class="tproj">${esc([s.project, s.branch && '⎇ ' + s.branch].filter(Boolean).join(', '))}</div></div></div>
    <h3>${esc(s.title)}</h3>
    <div class="phrase" style="--c:${c}"><i class="blot"></i><span class="fit">${esc(ph.text)}</span></div>
    <div class="meta">${meta}</div>
    <div class="cwd">${esc(s.cwd || '')}</div>
    ${ctx}
    <h4>Actividad reciente</h4>
    ${(s.events || []).slice().reverse().map((e) => `<div class="ev ${e.kind}"><time>${ago(e.t)}</time><span>${esc(e.text)}</span></div>`).join('') || '<div class="meta">Sin eventos recientes.</div>'}`;
}

/* ───────── ajustes ───────── */
const OS_NAME = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
export function initSettings({ dock, button, getCfg, save }) {
  const P = document.createElement('div'); P.id = 'cfg'; P.className = 'glass hidden'; dock.appendChild(P);
  const toggle = () => P.classList.toggle('hidden'); button.onclick = toggle;
  const pct = (v) => Math.round(v * 100);
  const kinds = [['waiting', 'Aprobación'], ['quota', 'Límites'], ['error', 'Errores'], ['context', 'Contexto']];
  function draw() {
    const c = getCfg(), n = c.notify, os = OS_NAME[c.platform] || 'este sistema';
    P.innerHTML = `<div class="dh"><b>Ajustes</b><button id="cx">×</button></div>
    <h5>Contexto</h5>
    ${[['contextWarn', 'Aviso, % hacia la compactación', 30, 99], ['notifyContext', 'Notificación, % hacia la compactación', 30, 100]].map(([k, l, mn, mx]) => `<label class="sl"><span>${l}<b>${pct(c[k])}%</b></span><input data-k="${k}" type="range" min="${mn}" max="${mx}" step="1" value="${pct(c[k])}"></label>`).join('')}
    <h5>Notificaciones de escritorio · ${os}</h5>
    <label class="sw2"><input type="checkbox" id="nOn" ${n.on ? 'checked' : ''}><i></i><span>${n.on ? 'Activadas' : 'Desactivadas'}</span></label>
    <div class="btns" id="nKinds">${kinds.map(([k, l]) => `<button data-n="${k}" class="${n[k] ? 'on' : ''}" ${n.on ? '' : 'disabled'}>${l}</button>`).join('')}</div>
    <div class="btns"><button id="nTest">Probar</button><span id="nRes" class="res"></span></div>
    <div class="sub">La compactación la decide cada herramienta. Agent Canvas la lee de sus ajustes y de lo que cada conversación ha hecho, y se actualiza solo si cambia.</div>`;
    P.querySelector('#cx').onclick = toggle;
  }
  let t = null;
  const push = (patch) => { clearTimeout(t); t = setTimeout(() => save(patch).then(draw), 250); };
  P.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k) return;
    e.target.closest('label').querySelector('b').textContent = e.target.value + '%';
    push({ [k]: e.target.value / 100 });
  });
  P.addEventListener('change', (e) => { if (e.target.id === 'nOn') save({ notify: { on: e.target.checked } }).then(draw); });
  P.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.n) save({ notify: { [b.dataset.n]: !getCfg().notify[b.dataset.n] } }).then(draw);
    else if (b.id === 'nTest') { const r = P.querySelector('#nRes'); r.textContent = 'Enviando…'; fetch('/api/notify-test', { method: 'POST', headers: { 'X-Agent-Canvas': '1' } }).then((x) => x.json()).then((j) => { r.textContent = j.ok ? 'Enviada, revisa tu escritorio' : 'No se pudo: ' + j.error; r.classList.toggle('bad', !j.ok); }).catch(() => { r.textContent = 'El servidor no responde'; }); }
  });
  draw();
  return { redraw: draw, toggle };
}
