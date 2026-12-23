// Panel de detalle de un agente, igual para todos los editores.
import { statusPhrase, quotaText, DEFAULT_CONTEXT_WARN_TOKENS } from '../../shared/status.js';
import { describe } from '../../shared/tools.js';
import { MARKS, TOOL_NAME } from '../../shared/palette.js';
import { esc, dots, fmtTok, clock, dayText, shortPath } from '../../shared/format.js';
const PHRASE_MAX = 44;
// Cuánto razona el modelo, como lo guarda cada editor
const EFFORT = { minimal: 'mínimo', low: 'bajo', medium: 'medio', high: 'alto', xhigh: 'muy alto', max: 'máximo' };

// Marcas vectoriales monocromo de cada harness (heredan currentColor).
export const TOOL_ICON = {
  claude: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>',
  codex: '<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"><path clip-rule="evenodd" d="M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z"/></svg>',
  antigravity: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"/></svg>',
  local: '<svg viewBox="2.4 2.4 19.2 19.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" fill-opacity=".14"/><rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="currentColor" stroke="none"/><path d="M9.5 3.5V6M14.5 3.5V6M9.5 18v2.5M14.5 18v2.5M3.5 9.5H6M3.5 14.5H6M18 9.5h2.5M18 14.5h2.5"/></svg>',
};

function gitBadgeHTML(s) {
  const g = s.git;
  const branch = g?.branch || s.branch || '';
  if (!branch && !g) return '';
  const bits = [];
  if (branch) bits.push(`⎇ ${branch}`);
  if (g) {
    if (g.dirty > 0) bits.push(`${g.dirty} ${g.dirty === 1 ? 'cambio' : 'cambios'}`);
    if (g.ahead > 0) bits.push(`↑${g.ahead}`);
    if (g.behind > 0) bits.push(`↓${g.behind}`);
  }
  return `<div class="gitrow">${bits.map((b) => `<span>${esc(b)}</span>`).join('')}</div>`;
}

function alertsHTML(s) {
  const out = [];
  if (s.loop) {
    const { reason, count, target } = s.loop;
    out.push(`<div class="alertbox"><b>${reason === 'errors' ? `${count} errores seguidos` : `Ha hecho lo mismo ${count} veces`}</b><span>${esc(target || '')}</span></div>`);
  }
  if (s.collision) {
    const peers = (s.collision.peers || []).map((p) => `<button class="peerlink" data-jump-id="${esc(p.id)}">${esc(p.title)}</button>`).join('');
    out.push(`<div class="alertbox"><b>En la misma carpeta que ${s.collision.count > 2 ? `otros ${s.collision.count - 1} agentes` : 'otro agente'}</b><div class="peers">${peers}</div></div>`);
  }
  return out.join('');
}

function contextHTML(s, cfg) {
  if (!s.ctx || !s.ctx.max) return '';
  const mx = s.ctx.max;
  const used = Math.max(0, s.ctx.used || 0);
  const ratio = Math.min(1, used / mx);
  const k = s.compact;
  const at = k && k.at > 0 ? k.at : 0;
  const warnTok = cfg.contextWarnTokens ?? DEFAULT_CONTEXT_WARN_TOKENS;
  const cachePct = s.cache && typeof s.cache.ratio === 'number' ? Math.round(s.cache.ratio * 100) : null;
  const cacheRow = cachePct != null ? `<div class="ctxl" title="Parte de lo que leyó en su última respuesta que ya tenía guardada, y lo que ha tenido que leer de nuevas">Caché ${cachePct}%<i class="dot"> · </i>${fmtTok(s.cache.input + (s.cache.write || 0))} nuevos</div>` : '';
  return `<div class="ctxbox">
    <div class="ctx"><i style="width:${(ratio * 100).toFixed(1)}%"></i>
      ${warnTok <= mx ? `<b class="tick" style="left:${Math.min(100, (warnTok / mx) * 100)}%;--m:${MARKS.warn}" title="Aquí avisa (${fmtTok(warnTok)})"></b>` : ''}
      ${at ? `<b class="tick" style="left:${Math.min(100, (at / mx) * 100)}%;--m:${MARKS.compact}" title="Compacta aquí (${fmtTok(at)})"></b>` : ''}
    </div>
    <div class="ctxgrid">
      <div><span>Ahora</span><b>${fmtTok(used)}</b></div>
      ${warnTok <= mx ? `<div style="--m:${MARKS.warn}"><span class="mk">Aviso</span><b>${fmtTok(warnTok)}</b></div>` : ''}
      ${at ? `<div style="--m:${MARKS.compact}"><span class="mk">Compacta</span><b>${fmtTok(at)}</b></div>` : ''}
      <div><span>Límite</span><b>${fmtTok(mx)}</b></div>
    </div>
    ${cacheRow}
    ${k?.label ? `<div class="csrc">${esc(k.label)}</div>` : ''}
  </div>`;
}

function claimsHTML(claims) {
  if (!claims || !claims.length) return '';
  return `<div class="dclaims">${claims.map((c) => `
    <div class="dclaim"><b>Reserva · ${esc(c.agent)}</b><span>${esc(c.scope === '*' ? 'todo el proyecto' : c.scope)}${c.note ? `: ${esc(c.note)}` : ''}<i class="dot"> · </i>quedan ${c.expiresInMin ?? 0}m</span></div>`).join('')}</div>`;
}

function eventHTML(e, s, opens) {
  const [verb, what] = describe(e, Boolean(s.parentId)), text = e.kind === 'quota' ? quotaText(e) : what;
  const open = opens && e.file ? ` data-open-file="${esc(e.file)}" data-cwd="${esc(s.cwd)}" title="Abrir en ${esc(opens)}"` : '';
  return `<div class="ev ${e.kind}${open && ' openable'}"${open}><time>${clock(e.t)}</time><span>${verb && e.kind !== 'say' ? `<b>${esc(verb)}</b> ` : ''}${esc(text)}</span></div>`;
}

const hasDir = (s) => Boolean(s.cwd && !/^local:/.test(s.cwd)), canOpen = (s, demo) => hasDir(s) && !demo; // las carpetas de la demo no existen

// Lo que hizo en sus últimas 24 h, lo último primero y cada cosa en su fila: las acciones con su hora, y el día cuando cambia
export function activityRows(s, { cfg, detail = null, demo = false }) {
  const opens = canOpen(s, demo) && (cfg.opens || 'editor');
  // lo último llega con cada dato; lo anterior, con la ficha
  const live = s.events || [], from = live[0]?.t ?? Infinity, events = [...(detail?.events || []).filter((e) => e.t < from), ...live];
  let day = '';
  const rows = events.toReversed().flatMap((e) => {
    const d = dayText(e.t), row = eventHTML(e, s, opens);
    return d === day ? [row] : [`<div class="evday">${esc(day = d)}</div>`, row];
  });
  return rows.length ? rows : ['<div class="meta">Sin actividad reciente.</div>'];
}

// `color`: el del agente en el lienzo; la pincelada de la frase usa el mismo.
export function detailHTML(s, { cfg, color, claims = [], demo = false, openText = '' }) {
  const { text } = statusPhrase(s, cfg, Date.now(), PHRASE_MAX);
  const effort = s.effort && `Esfuerzo ${EFFORT[s.effort] || s.effort}`, meta = [s.model, effort, s.steps ? `${s.steps} pasos` : ''].filter(Boolean).join(' · ');
  const opens = cfg.opens || 'editor';
  return `<div class="dhead"><span class="tico">${TOOL_ICON[s.tool] || TOOL_ICON.local}</span>
      <div class="tname">${esc(TOOL_NAME[s.tool] || s.tool)}</div></div>
    <h3 title="${esc(s.title)}">${esc(s.title)}</h3>
    <div class="phrase" style="--c:${color}"><span>${esc(text)}</span></div>
    ${alertsHTML(s)}
    ${claimsHTML(claims)}
    ${gitBadgeHTML(s)}
    <div class="meta">${dots(meta)}</div>
    ${s.cwd ? `<div class="cwdrow"><div class="cwd" title="${esc(s.cwd)}">${esc(shortPath(s.cwd)).replace(/[\\/]/g, '$&<wbr>')}</div>${canOpen(s, demo) ? `<button class="copybtn" data-copy="${esc(s.cwd)}" title="Copiar ruta">Copiar</button>` : ''}</div>` : ''}
    ${hasDir(s) ? `<div class="dacts"><button class="actbtn" id="openEditorBtn" data-cwd="${esc(s.cwd)}"${demo ? ' disabled title="En la demostración las carpetas no existen"' : openText ? ' disabled' : ` title="Abrir en ${esc(opens)}"`}>${esc(demo ? 'Sin carpeta en la demo' : openText || 'Abrir')}</button></div>` : ''}
    ${contextHTML(s, cfg)}
    <h4 class="evhead">Actividad</h4>`;
}
