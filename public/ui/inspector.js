import { state, on, select, findSession, findProject } from '../core/store.js';
import { openEditor, sessionDetail } from '../core/source.js';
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
    if (x) {
      kind = kindOf(x); ratio = ctxRatio(x);
      badge.textContent = `AGENT · ${kind.toUpperCase()}`;
      const events = detail?.id === x.id && detail.events?.length ? detail.events : x.events || [];
      gauge.setAttribute('aria-label', `Context ${Math.round(ratio * 100)} percent`);
      body.replaceChildren(h('h2', {}, x.title || x.id), gauge,
        kv([['PROJECT', x.project], ['TOOL', x.tool], ['MODEL', x.model], ['BRANCH', x.branch || x.git?.branch], ['DIRTY', x.git?.dirty], ['STEPS', x.steps], ['CONTEXT', `${fmtTokens(x.ctx?.used)} / ${fmtTokens(x.ctx?.max)}`], ['ACTIVE', `${fmtAgo(x.lastActive)} ago`]]),
        h('div', { class: 'act' }, editorBtn(x.cwd), h('button', { class: 'chip', type: 'button', onclick: () => select({ type: 'project', id: x.project }) }, 'PROJECT ↗')),
        h('pre', {}, events.slice(-12).map((e) => e.text || e.kind || '').join('\n')));
    } else if (p) {
      kind = p.kind; ratio = p.sessions.length ? p.working / p.sessions.length : 0;
      badge.textContent = `BASIN · ${kind.toUpperCase()}`;
      gauge.setAttribute('aria-label', `${p.working} of ${p.sessions.length} working`);
      body.replaceChildren(h('h2', {}, p.name), gauge,
        kv([['PATH', p.cwd], ['BRANCH', p.git?.branch], ['DIRTY', p.git?.dirty], ['AHEAD', p.git?.ahead], ['AGENTS', p.sessions.length], ['LAST', `${fmtAgo(p.lastActive)} ago`]]),
        h('div', { class: 'act' }, editorBtn(p.cwd)),
        ...p.sessions.map((q) => h('button', { class: 'q', type: 'button', style: `--c:${color(kindOf(q))}`, onclick: () => select({ type: 'session', id: q.id }) }, h('i'), h('div', { style: 'min-width:0' }, h('span', { class: 't' }, q.title || q.id), h('span', { class: 's' }, `${q.tool} · ${kindOf(q)}`)), h('div', { class: 'r' }, fmtTokens(q.ctx?.used)))));
    }
    body.scrollTop = scroll;
  }
  let lastSig = '';
  on('select', async (sel) => {
    body.scrollTop = 0; shown = 0; lastSig = '';
    render();
    const mine = ++token;
    if (sel?.type === 'session') {
      const d = await sessionDetail(sel.id);
      if (mine === token && d) { detail = { ...(d.session || d), id: sel.id }; render(); }
    }
  });
  on('change', () => {
    if (!state.selection || el.contains(document.activeElement)) return;
    const sig = JSON.stringify(state.selection.type === 'session' ? findSession(state.selection.id) : findProject(state.selection.id));
    if (sig !== lastSig) { lastSig = sig; render(); }
  });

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
    ctx.fillText(`${Math.round(shown * 100)}%`, c, c + 10);
  });
}
