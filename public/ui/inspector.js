import { state, on, select, findSession, findProject } from '../core/store.js';
import { openEditor, sessionDetail } from '../core/source.js';
import { statusText, contextFill } from '../core/status.js';
import { h, panel, fit, color, kindOf, fmtAgo, fmtTokens, ctxRatio } from './dom.js';

export function createInspector(anim, host) {
  const body = h('div', { class: 'body' });
  const badge = h('span');
  const close = h('button', { class: 'chip', type: 'button', 'aria-label': 'Close inspector', onclick: () => select(null) }, 'ESC ✕');
  const el = panel('inspector off', badge, close, body);
  host.append(el);
  const gauge = h('canvas', { class: 'gauge', role: 'img' });
  let ratio = 0, shown = 0, kind = 'idle', detail = null, token = 0;

  const kv = (rows) => h('dl', { class: 'kv' }, rows.filter((r) => r[1] != null && r[1] !== '').flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))]));
  const editorBtn = (cwd) => h('button', { class: 'chip', type: 'button', onclick: () => openEditor(cwd) }, 'OPEN EDITOR');

  function render() {
    const sel = state.selection;
    const x = sel?.type === 'session' ? findSession(sel.id) : null;
    const p = sel?.type === 'project' ? findProject(sel.id) : null;
    el.classList.toggle('off', !x && !p);
    el.inert = !x && !p;
    const scroll = body.scrollTop;
    const focused = body.contains(document.activeElement) ? document.activeElement.textContent : null;
    if (x) {
      kind = kindOf(x); ratio = ctxRatio(x);
      const fill = contextFill(x), g = x.git, mine = detail?.id === x.id ? detail : null;
      badge.textContent = `AGENT · ${kind.toUpperCase()}`;
      // the fetched history, plus whatever has happened since
      const past = mine?.events || [], since = past.at(-1)?.t || 0;
      const events = [...past, ...(x.events || []).filter((e) => e.t > since)];
      gauge.setAttribute('aria-label', fill ? `Context ${Math.round(ratio * 100)} percent` : 'Context size unknown');
      body.replaceChildren(h('h2', {}, x.title || x.id), gauge,
        kv([['STATUS', statusText(x)], ['PROJECT', x.project], ['TOOL', x.tool], ['TYPE', x.kind === 'thread' ? 'subagent' : x.kind], ['MODEL', x.model], ['BRANCH', x.branch || g?.branch],
          ['GIT', g ? `${g.dirty} changed · ${g.ahead} ahead · ${g.behind} behind` : null], ['STEPS', x.steps],
          ['CONTEXT', x.ctx ? `${fmtTokens(x.ctx.used)}${fill ? ` of ${fmtTokens(fill.at)} ${fill.compacts ? 'before compacting' : 'window'}` : ''}` : null],
          ['CACHE HIT', x.cache ? `${Math.round(x.cache.ratio * 100)}% of last input` : null],
          ['COMPACTS AT', fill?.compacts ? 'from your settings or the harness default' : null],
          ['STARTED', x.firstActive ? `${fmtAgo(x.firstActive)} ago` : null], ['ACTIVE', `${fmtAgo(x.lastActive)} ago`]]),
        h('div', { class: 'act' }, x.kind === 'local' || x.kind === 'api' ? null : editorBtn(x.cwd), h('button', { class: 'chip', type: 'button', onclick: () => select({ type: 'project', id: x.project }) }, 'PROJECT ↗')),
        mine?.files?.length ? h('div', { class: 'sect' }, 'FILES NAMED IN ITS ACTIVITY') : null,
        mine?.files?.length ? h('pre', {}, mine.files.join('\n')) : null,
        h('div', { class: 'sect' }, 'RECENT ACTIVITY'),
        h('pre', {}, events.slice(-14).map((e) => `${e.kind === 'err' ? '✕ ' : e.kind === 'user' ? '› ' : ''}${e.text || e.kind || ''}`).join('\n') || 'nothing recorded'));
    } else if (p) {
      kind = p.kind; ratio = p.sessions.length ? p.working / p.sessions.length : 0;
      badge.textContent = `BASIN · ${kind.toUpperCase()}`;
      gauge.setAttribute('aria-label', `${p.working} of ${p.sessions.length} working`);
      body.replaceChildren(h('h2', {}, p.name), gauge,
        kv([['PATH', p.cwd], ['BRANCH', p.git?.branch], ['CHANGED', p.git?.dirty], ['AHEAD', p.git?.ahead], ['BEHIND', p.git?.behind], ['AGENTS', p.sessions.length], ['LAST', `${fmtAgo(p.lastActive)} ago`]]),
        h('div', { class: 'act' }, p.cwd.startsWith('local:') ? null : editorBtn(p.cwd)),
        ...p.sessions.map((q) => h('button', { class: 'q', type: 'button', style: `--c:${color(kindOf(q))}`, onclick: () => select({ type: 'session', id: q.id }) }, h('i'), h('div', { style: 'min-width:0' }, h('span', { class: 't' }, q.title || q.id), h('span', { class: 's' }, `${q.tool} · ${statusText(q)}`)), h('div', { class: 'r' }, fmtTokens(q.ctx?.used)))));
    }
    body.scrollTop = scroll;
    if (focused) [...el.querySelectorAll('button')].find((b) => b.textContent === focused)?.focus();
  }
  let lastSig = '';
  on('select', async (sel) => {
    body.scrollTop = 0; shown = 0; lastSig = '';
    render();
    const mine = ++token;
    if (sel?.type === 'session') {
      const d = await sessionDetail(sel.id);
      if (mine === token && d) { detail = { ...d, id: sel.id }; render(); }
    }
  });
  on('change', () => {
    if (!state.selection) return;
    const sig = JSON.stringify(state.selection.type === 'session' ? findSession(state.selection.id) : findProject(state.selection.id));
    if (sig !== lastSig) { lastSig = sig; render(); }
  });

  on('tick', () => { if (state.selection) render(); });

  anim((dt, t) => {
    if (el.classList.contains('off')) return;
    const f = fit(gauge);
    if (!f) return;
    const { ctx, w } = f, c = w / 2, col = color(kind);
    shown += (ratio - shown) * Math.min(1, dt * 4);
    // ferro corona: spike height follows fill
    ctx.beginPath();
    for (let i = 0; i <= 192; i++) {
      const u = i / 192, a = u * Math.PI * 2 - Math.PI / 2;
      const spike = u <= shown && i % 4 === 0 ? 9 + 6 * Math.sin(t * 4 + i * 0.9) * state.knobs.flux : u <= shown ? 2 : 0;
      const r = 54 + spike;
      ctx[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(c - 18, c - 22, 4, c, c, 70);
    g.addColorStop(0, '#dfe7fb'); g.addColorStop(0.25, '#3b4256'); g.addColorStop(0.7, '#07080d'); g.addColorStop(1, col);
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = '700 34px "DIN Condensed", sans-serif';
    const x = state.selection?.type === 'session' ? findSession(state.selection.id) : null;
    const q = state.selection?.type === 'project' ? findProject(state.selection.id) : null;
    ctx.fillText(q ? `${q.working}/${q.sessions.length}` : x && !contextFill(x) ? '—' : `${Math.round(shown * 100)}%`, c, c + 10);
  });
}
