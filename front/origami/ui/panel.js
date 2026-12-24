// The side panel: one agent in detail, or the list behind a reef or a counter. All data goes in as text.
import { agoText, clock, dayText, fmtReset, fmtTok, shortPath } from '../../../shared/format.js';
import { bySalience, isAlertStatus, TOOL_NAME } from '../../../shared/palette.js';
import { statusPhrase } from '../../../shared/status.js';
import { describe } from '../../../shared/tools.js';
import { config, openEditor, releaseClaim, sessionDetail } from './source.js';
import { h } from './dom.js';

/** A claim on this agent's folder, or on its project's name when either side gives no folder. */
const claimsFor = (claims, s) => claims.filter((c) => (c.cwd && s.cwd ? c.cwd === s.cwd : String(c.project).toLowerCase() === String(s.project).toLowerCase()));
const claimRow = (c, release) => h('div', { class: 'claim' }, h('div', {}, h('b', {}, c.agent), h('small', {}, `${c.project}, ${c.scope === '*' ? 'todo el proyecto' : c.scope}${c.note ? `: ${c.note}` : ''}. Quedan ${c.expiresInMin ?? 0} min`)), release);

export function createPanel(root, { onPick, onClose, claims: currentClaims, colorOf }) {
  const isAlert = (s) => isAlertStatus(s.status);
  let shown = null, asked = 0, back = null;
  const close = () => { if (!shown) return false; shown = back = null; root.hidden = true; root.replaceChildren(); onClose(); return true; };
  const header = (title, sub, before) => h('header', {}, h('div', {}, before, h('h2', {}, title), h('p', {}, sub)), h('button', { type: 'button', class: 'x', 'aria-label': 'Cerrar', onclick: close }, '×'));
  const row = (s, extra) => h('button', { type: 'button', class: 'row', style: { '--tone': colorOf(s) }, onclick: () => onPick(s.id) },
    h('i'), h('span', {}, h('b', {}, s.title || 'Sin título'), h('small', {}, extra || statusPhrase(s, config).text)));

  let painted = '';
  /** The way back to the list this agent was picked from. */
  const backLink = () => back && h('button', { type: 'button', class: 'back', onclick: () => again(back) }, `← ${back.label}`);
  let again = () => {};
  function agent(s, events) {
    // unchanged: leave the text where it is, so a selection or the scroll survive the next snapshot
    const sign = JSON.stringify([s.id, s.title, s.status, s.state, s.ctx, s.model, s.effort, s.branch, events.length, events.at(-1)?.t, back?.label, statusPhrase(s, config).text, claimsFor(currentClaims(), s).map((c) => [c.id, c.expiresInMin])]);
    if (sign === painted && root.querySelector('dl')) return;
    painted = sign;
    const at = s.compact?.at || s.ctx?.max, ratio = at && s.ctx ? Math.min(1, s.ctx.used / at) : null;
    const facts = [['Programa', TOOL_NAME[s.tool] || s.tool], ['Modelo', [s.model, s.effort].filter(Boolean).join(', ')], ['Rama', s.git?.branch || s.branch], ['Carpeta', s.cwd && shortPath(s.cwd)], ['Última señal', s.lastActive && agoText(s.lastActive)]];
    const log = h('ol', { class: 'log' });
    let day = '';
    for (const e of [...events].reverse()) {
      if (dayText(e.t) !== day) log.append(h('li', { class: 'day' }, (day = dayText(e.t))));
      const [verb, text] = describe(e, Boolean(s.parentId));
      log.append(h('li', { class: e.kind }, h('time', {}, clock(e.t)), h('span', {}, h('b', {}, verb), ` ${text || ''}`)));
    }
    const top = h('button', { type: 'button', class: 'top', hidden: true, onclick: () => body.scrollTo({ top: 0, behavior: 'smooth' }) }, 'Volver arriba');
    const note = h('p', { class: 'note', role: 'status' });
    const body = h('div', { class: 'body', tabindex: 0, onscroll: () => { top.hidden = body.scrollTop < 240; } },
      h('p', { class: 'phrase', style: { '--tone': colorOf(s) } }, statusPhrase(s, config).text),
      ratio != null && h('div', { class: 'ctx' }, h('span', {}, 'Contexto'), h('div', { class: 'bar' }, h('i', { style: { width: `${(ratio * 100).toFixed(1)}%`, background: colorOf(s) } })), h('span', {}, `${fmtTok(s.ctx.used)} / ${fmtTok(at)}`)),
      h('dl', {}, facts.filter(([, v]) => v).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      s.cwd && h('button', { type: 'button', class: 'act', onclick: () => openEditor(s.cwd).then((r) => { note.textContent = `Abierto en ${r.editor || 'tu editor'}`; }, (e) => { note.textContent = e.message; }) }, 'Abrir'),
      note, claimsFor(currentClaims(), s).length ? [h('h3', {}, 'Reservas'), claimsFor(currentClaims(), s).map((c) => claimRow(c))] : null, h('h3', {}, 'Actividad'), events.length ? log : h('p', { class: 'note' }, 'Sin actividad en las últimas 24 horas'));
    const at0 = root.querySelector('.body')?.scrollTop || 0;
    root.replaceChildren(header(s.title || 'Sin título', s.project || '', backLink()), body, top);
    body.scrollTop = at0;
  }

  /** Each program's limits and spend, as Agent Canvas reads them; what a program does not report is left as «—». */
  function quotas(harnesses) {
    const limit = (label, q) => h('div', { class: 'ctx' }, h('span', {}, label), h('div', { class: 'bar' }, q && h('i', { style: { width: `${Math.min(100, q.pct)}%`, background: q.pct >= 100 ? '#ff4eb8' : '#38ccff' } })),
      h('span', {}, q ? `${Math.round(q.pct)}%${fmtReset(q.resetsAt) ? `, ${fmtReset(q.resetsAt)}` : ''}` : '—'));
    const list = harnesses.filter((x) => x.active).map((x) => h('section', {}, h('h3', {}, x.label), limit('5 horas', x.quota5h), limit('Semana', x.quotaWeek),
      h('dl', {}, h('dt', {}, 'Tokens en 7 días'), h('dd', {}, fmtTok(x.tokens7d)), h('dt', {}, 'Desde caché'), h('dd', {}, x.cacheHitPct == null ? '—' : `${x.cacheHitPct}%`))));
    root.replaceChildren(header('Cuota', 'Límites de cada programa'), h('div', { class: 'body', tabindex: 0 }, list.length ? list : h('p', { class: 'note' }, 'Ningún programa informa todavía')));
  }

  function claimList(demo) {
    const list = currentClaims();
    const release = (c) => h('button', { type: 'button', class: 'act', disabled: demo, onclick: (e) => { const button = e.currentTarget; button.disabled = true; releaseClaim(c.id).then(() => { button.textContent = 'Liberada'; }, (error) => { button.disabled = false; button.textContent = 'Reintentar'; root.querySelector('.note[role="status"]').textContent = error.message; }); } }, 'Liberar');
    const sign = JSON.stringify(list.map((c) => [c.id, c.expiresInMin]));
    if (sign === painted && root.querySelector('.claims')) return;
    painted = sign;
    root.replaceChildren(header('Reservas', 'En qué está trabajando cada agente'), h('div', { class: 'body claims', tabindex: 0 }, list.length ? list.map((c) => claimRow(c, release(c))) : h('p', { class: 'note' }, 'Ninguna reserva activa'), h('p', { class: 'note', role: 'status' })));
  }

  return {
    close,
    get open() { return shown; },
    /** `what` is {agent: id}, {list: title, filter}, {quotas} or {claims}; `sessions` the whole snapshot. */
    async show(what, sessions, demo, harnesses = []) {
      const same = shown?.agent && shown.agent === what.agent;
      again = (to) => this.show(to.what, sessions, demo, harnesses);
      if (!what.agent) back = null;
      else if (shown && !shown.agent) back = shown.list ? { what: shown, label: shown.list } : shown.claims ? { what: shown, label: 'Reservas' } : null;
      shown = what; root.hidden = false;
      if (!same) root.querySelector('.body')?.scrollTo(0, 0);
      if (what.quotas) return quotas(harnesses);
      if (what.claims) return claimList(demo);
      if (what.agent) {
        const s = sessions.find((x) => x.id === what.agent);
        if (!s) return close();
        if (!same) agent(s, s.events || []);
        const turn = ++asked, detail = demo ? null : await sessionDetail(s.id).catch(() => null);
        if (turn === asked && shown === what) agent(s, detail?.events || s.events || []);
        return;
      }
      const list = sessions.filter(what.filter).sort(bySalience), at = root.querySelector('.body')?.scrollTop || 0;
      const body = h('div', { class: 'body', tabindex: 0 }, list.length ? list.map((s) => row(s, what.project ? null : `${s.project}, ${statusPhrase(s, config).text}`)) : h('p', { class: 'note' }, 'Ningún agente'));
      root.replaceChildren(header(what.list, `${list.length} ${list.length === 1 ? 'agente' : 'agentes'}${list.some(isAlert) ? `, ${list.filter(isAlert).length} te esperan` : ''}`), body);
      body.scrollTop = at;
    },
  };
}
