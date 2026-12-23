// ⌘ K, searching as Agent Canvas's menu does: projects, agents (title, project, branch) and what each one has done in
// the last 24 hours. Alerts come first; a project narrows the list to its agents; Parents and Children filter it.
import { t } from '../core/i18n.js';
import { state, on, select, bySalience, ALERT_KINDS } from '../core/store.js';
import { searchActivity } from '../core/source.js';
import { statusText, toolName } from '../core/status.js';
import { plain } from '../core/search.js';
import { h, color, kindOf, fmtAgo } from './dom.js';

const PAGE = 40, MOST = 120;

export function createPalette() {
  const input = h('input', { type: 'search', placeholder: t('Search project, agent or log…', 'Buscar proyecto, agente o registro...'), 'aria-label': t('Search project, agent or log of the last 24 hours', 'Buscar proyecto, agente o registro de las últimas 24 horas'), autocomplete: 'off', spellcheck: 'false' });
  const rel = [['parents', t('Parents', 'Padres')], ['children', t('Children', 'Hijos')]].map(([k, label]) => h('button', { type: 'button', class: 'rel', 'data-rel': k, 'aria-pressed': 'false', onclick: () => { only = only === k ? null : k; cursor = null; render(); input.focus(); } }, label));
  const list = h('div', { class: 'results', role: 'listbox' });
  const root = h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Search', 'Buscador') }, h('div', { class: 'panel box' }, h('div', { class: 'ask' }, input, rel), list));
  root.hidden = true;
  document.body.append(root);

  let none = false, only = null, chosen = null, cursor = null, rows = [], drawn = '', back = null;
  let hits = {}, asked = '', waiting = false, failed = false, timer = 0, refresh = 0;

  const query = () => plain(input.value.trim());
  // the activity is asked for once you stop typing; an answer to an earlier search no longer counts
  function ask(delay = 180) {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { hits = {}; asked = ''; waiting = failed = false; return; }
    if (q !== asked) { if (!q.startsWith(asked) || !asked) hits = {}; waiting = true; }
    timer = setTimeout(async () => {
      const found = await searchActivity(q);
      if (q !== input.value.trim()) return;
      hits = found || {}; asked = q; waiting = false; failed = !found;
      render();
    }, delay);
  }

  const passes = (x) => !only || (only === 'children') === Boolean(x.parentId);
  const branchOf = (x) => x.git?.branch || x.branch;
  function sections() {
    const q = query(), hit = (x) => (q ? hits[x.id] : null);
    const match = (x) => passes(x) && (!q || hit(x) || [x.title, x.project, branchOf(x)].some((v) => v && plain(v).includes(q)));
    const urgency = (x) => ALERT_KINDS.indexOf(kindOf(x));
    const newest = (a, b) => (b.lastActive || 0) - (a.lastActive || 0);
    // in a search or inside a project the alerts lead the list; otherwise they already have their own group above
    const rank = (x) => { const k = q || chosen ? urgency(x) : -1; return k >= 0 ? k : x.state === 'working' ? 8 : 9; };
    if (chosen && !state.projects.some((p) => p.name === chosen)) chosen = null;
    const sorted = state.sessions.filter((x) => match(x) && (!chosen || x.project === chosen)).sort((a, b) => rank(a) - rank(b) || newest(a, b));

    // each subagent goes under its parent; a parent that does not match comes along, dimmed
    const byId = new Map(sorted.map((x) => [x.id, x]));
    const rootOf = (x) => { let c = x; for (let n = 0; n < 8 && byId.has(c.parentId); n++) c = byId.get(c.parentId); return c; };
    const families = new Map(sorted.map((x) => [rootOf(x).id, [rootOf(x)]]));
    for (const x of sorted) if (rootOf(x) !== x) families.get(rootOf(x).id).push(x);
    const kin = new Set();
    if (q && !only) for (const family of families.values()) {
      const dad = family[0].parentId && state.sessions.find((x) => x.id === family[0].parentId);
      if (dad && !byId.has(dad.id)) { family.unshift(dad); kin.add(dad.id); }
    }
    const agents = [...families.values()].flat();

    const needs = q || chosen ? [] : state.sessions.filter((x) => passes(x) && urgency(x) >= 0).sort((a, b) => urgency(a) - urgency(b) || newest(a, b));
    const projects = state.projects.filter((p) => p.name === chosen || (p.sessions.some(passes) && (!q || plain(p.name).includes(q) || p.sessions.some(match))));

    const session = (x, group, kid) => {
      const h1 = hit(x);
      return { key: `${group}:${x.id}`, kind: kindOf(x), label: x.title || x.id, kid, dim: group === 'a' && kin.has(x.id), age: fmtAgo(x.lastActive),
        sub: h1 ? `${h1.text}, ${t('', 'hace ')}${fmtAgo(h1.t)}${t(' ago', '')}` : [!chosen && x.project, toolName(x.tool), statusText(x)].filter(Boolean).join(' · '),
        run: () => { close(); select({ type: 'session', id: x.id }); } };
    };
    const project = (p) => {
      const git = p.sessions.find((x) => x.git)?.git;
      return { key: `p:${p.name}`, kind: p.kind, label: p.name, on: p.name === chosen, age: String(p.sessions.filter(passes).length),
        sub: git?.branch ? `⎇ ${git.branch}${git.dirty ? ` · ${git.dirty} ${t(git.dirty === 1 ? 'change' : 'changes', git.dirty === 1 ? 'cambio' : 'cambios')}` : ''}` : '',
        // as on Agent Canvas: the project narrows the list and the scene goes to it
        run: () => { chosen = chosen === p.name ? null : p.name; cursor = `p:${p.name}`; if (chosen) select({ type: 'project', id: p.name }); render(); } };
    };
    const shown = chosen || q ? agents.slice(0, MOST) : agents.slice(0, PAGE);
    none = !shown.length;
    return [
      [t('ALERTS', 'AVISOS'), needs.map((x) => session(x, 'n'))],
      [t('PROJECTS', 'PROYECTOS'), projects.map(project)],
      [chosen ? `${t('AGENTS OF', 'AGENTES DE')} ${chosen.toUpperCase()}` : t('AGENTS', 'AGENTES'), shown.map((x) => session(x, 'a', Boolean(x.parentId)))],
    ].filter(([, l]) => l.length);
  }

  function render() {
    if (root.hidden) return;
    const groups = sections();
    rows = groups.flatMap(([, l]) => l);
    if (!rows.some((r) => r.key === cursor)) cursor = rows[0]?.key ?? null;
    rel.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rel === only)));
    const empty = query() && waiting ? t('Searching…', 'Buscando…') : query() && failed ? t('The log could not be searched', 'No se pudo buscar en el registro')
      : !none ? '' : chosen ? t(`Nothing in ${chosen} with these filters`, `Nada en ${chosen} con estos filtros`) : t('No results', 'Sin resultados');
    // repainted only when something changed: data arrives every two seconds and must not eat a click
    const sig = JSON.stringify([groups.map(([title, l]) => [title, l.map((r) => [r.key, r.kind, r.label, r.sub, r.age, r.on, r.dim, r.kid])]), empty, cursor]);
    if (sig === drawn) return;
    drawn = sig;
    const at = list.scrollTop;
    list.replaceChildren(...groups.flatMap(([title, l]) => [h('h3', {}, title), ...l.map((r) => {
      const el = h('button', { type: 'button', role: 'option', tabindex: -1, class: `res${r.kid ? ' kid' : ''}${r.dim ? ' kin' : ''}${r.on ? ' on' : ''}`, 'data-key': r.key, 'aria-selected': String(r.key === cursor), onclick: r.run },
        h('i'), h('span', {}, h('b', {}, r.label), r.sub ? h('small', {}, r.sub) : null), h('em', {}, r.age));
      el.style.setProperty('--c', color(r.kind));
      return el;
    })]), ...(empty ? [h('p', {}, empty)] : []));
    list.scrollTop = at;
  }

  function move(step) {
    const i = rows.findIndex((r) => r.key === cursor);
    cursor = rows[Math.max(0, Math.min(rows.length - 1, i + step))]?.key ?? null;
    render();
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  function close() { root.hidden = true; clearTimeout(timer); clearInterval(refresh); back?.focus?.(); }
  function open() {
    back = document.activeElement; root.hidden = false;
    input.value = ''; cursor = chosen = only = null; hits = {}; asked = ''; waiting = failed = false; drawn = '';
    render(); list.scrollTop = 0; input.focus();
    // what the agents do while it is open joins the search
    refresh = setInterval(() => ask(0), 10_000);
  }
  input.addEventListener('input', () => { cursor = null; ask(); render(); list.scrollTop = 0; });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'Enter' && e.target === input) rows.find((r) => r.key === cursor)?.run();
    else if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'Tab') { const stops = [input, ...rel], i = stops.indexOf(document.activeElement); stops[(i + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus(); }
    else return;
    e.preventDefault();
  });
  root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });
  on('change', render);
  on('tick', render);
  return { open, close, get isOpen() { return !root.hidden; } };
}
