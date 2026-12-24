// The captions of the concept: thin leaders from each cluster and from whoever needs you, following the camera.
import { statusPhrase } from '../../../shared/status.js';
import { GARDEN_COLOR, pigmentOf } from '../../../shared/palette.js';
import { h } from './dom.js';
import { config } from './source.js';
import { isAlert } from '../data/world.js';

const KIND = { waiting: 'Aprobación', quota: 'Límite', error: 'Error', loop: 'En bucle', collision: 'Coincide' };
const kindOf = (s) => (s.status === 'waiting' && s.waitingFor === 'answer' ? 'Espera respuesta' : KIND[s.status] || 'Aviso');

/** `dx, dy` is where the text would sit from the point it names; it moves aside when something is already there. */
function callout(at, dx, dy, lines, { onclick, color, cls = '' } = {}) {
  const line = h('polyline', { points: '' }), leader = h('svg', { class: 'leader', width: 1, height: 1 }, line, h('circle', { cx: 0, cy: 0, r: 2.4 }));
  const text = h(onclick ? 'button' : 'div', { class: 'tag', type: onclick ? 'button' : null, onclick }, lines.map((l) => h('span', {}, l)));
  return { at, dx, dy, cls, text, line, drawn: '', el: h('div', { class: `callout ${cls}`, style: color ? { '--tone': color } : {} }, leader, text) };
}

const RANK = ['alert', 'project', 'active', 'resting'];
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** The first place around the point that stays on screen and covers no other caption. With none, an alert takes the wanted one and the rest wait until you come closer. */
function settle(item, x, y, taken, vw, vh) {
  const w = item.text.offsetWidth, height = item.text.offsetHeight;
  if (!w) return;
  let chosen = null, inside = null;
  for (const [sx, shift] of [[1, 0], [1, -34], [1, 34], [-1, 0], [-1, -34], [-1, 34], [1, -68], [1, 68], [-1, -68], [-1, 68]]) {
    const dx = item.dx * sx, dy = item.dy + shift, left = dx > 0 ? x + dx : x + dx - w, box = [left - 3, y + dy - height / 2 - 2, left + w + 3, y + dy + height / 2 + 2];
    chosen ||= { dx, dy, box };
    if (box[0] < 4 || box[2] > vw - 4 || box[1] < 70 || box[3] > vh - 56) continue;
    inside ||= { dx, dy, box };
    if (!taken.some((other) => overlaps(box, other))) { chosen = { dx, dy, box, free: true }; break; }
  }
  // an alert with nowhere free still has to be readable: on screen, even over something
  if (!chosen.free && inside) chosen = inside;
  item.el.style.setProperty('visibility', chosen.free || item.cls === 'alert' ? 'visible' : 'hidden');
  if (!chosen.free && item.cls !== 'alert') return;
  const { dx, dy, box } = chosen;
  taken.push(box);
  const drawn = `${dx} ${dy}`;
  if (drawn === item.drawn) return;
  item.drawn = drawn;
  item.line.setAttribute('points', `0,0 ${dx > 0 ? dx - 16 : dx + 16},${dy} ${dx > 0 ? dx - 6 : dx + 6},${dy}`);
  item.text.classList.toggle('left', dx > 0); item.text.classList.toggle('right', dx < 0);
  item.text.style.setProperty('left', `${dx}px`); item.text.style.setProperty('top', `${dy}px`);
}

const short = (s, max = 34) => { const t = s || 'Sin título'; return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };

export function drawLabels(layer, stage, { onProject, onAgent }) {
  const items = [], notices = [];
  // projects numbered in the order of their places, as on the concept
  const ordered = [...stage.clusters].sort((a, b) => a.place.slot - b.place.slot);
  const lead = ordered.filter((c) => c.project.working && !c.alerts.length).sort((a, b) => b.project.lastActive - a.project.lastActive)[0];
  const sums = ordered.map((c) => c.cell[0] + c.cell[1]), middle = (Math.min(...sums) + Math.max(...sums)) / 2 - 0.5;
  let number = 0;
  ordered.forEach((c) => {
    const more = c.seats.more > 0 ? ` +${c.seats.more}` : '';
    const name = `${c.resting ? 'En reposo' : `Clúster ${String(++number).padStart(2, '0')}`} // ${c.project.name}${more}`;
    const right = c.cell[0] - c.cell[1] >= 0;
    const at = c.spot('name'), far = c.cell[0] + c.cell[1] <= middle;
    items.push(callout(right ? (far ? c.spot('corner') || at : at) : [c.origin[0] - c.half * 0.15, at[1], c.origin[2] + c.half - 0.3], right ? 62 : -62, far ? -44 : 40, [name], { onclick: () => onProject(c.project.key), cls: c.resting ? 'resting' : 'project' }));
    for (const [n, s] of c.alerts.slice(0, 2).entries()) {
      const spot = c.spot(s.id);
      if (!spot) continue;
      items.push(callout(spot, right ? 90 : -90, -70 - n * 46, [`${kindOf(s)} // ${short(s.title)}`, statusPhrase(s, config).text], { onclick: () => onAgent(s.id), color: GARDEN_COLOR[pigmentOf(s)], cls: 'alert' }));
    }
    if (c === lead) {
      const s = c.seats.seats.find((x) => x.state === 'working');
      if (s) items.push(callout(c.spot(s.id), right ? -90 : 90, far ? -76 : 96, [`Activo // ${short(s.title)}`], { onclick: () => onAgent(s.id), cls: 'active' }));
    }
    // as on Agent Canvas, an alert you cannot see is pointed at from the edge
    for (const s of c.alerts.filter(isAlert)) notices.push({ at: c.spot(s.id), el: h('button', { type: 'button', class: 'notice', style: { '--tone': GARDEN_COLOR[pigmentOf(s)] }, 'aria-label': `Ir a ${s.title || 'un agente'}, te espera`, onclick: () => onAgent(s.id) }) });
  });
  items.sort((a, b) => RANK.indexOf(a.cls) - RANK.indexOf(b.cls));
  const hover = h('div', { class: 'hover', hidden: true });
  layer.replaceChildren(...items.map((i) => i.el), ...notices.map((n) => n.el), hover);
  let hovered = null;
  return {
    hover(s) {
      hovered = s;
      hover.hidden = !s;
      if (s) hover.replaceChildren(h('b', {}, s.title || 'Sin título'), h('span', {}, statusPhrase(s, config).text));
    },
    follow() {
      const { cam } = stage;
      // with many clusters, the captions of those at rest wait until you come closer
      layer.classList.toggle('far', cam.d > 120);
      const taken = [];
      for (const item of items) {
        const [x, y] = cam.screen(item.at), outside = x < 0 || y < 0 || x > cam.vw || y > cam.vh;
        item.el.hidden = outside;
        if (outside) continue;
        item.el.style.setProperty('transform', `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`);
        settle(item, x, y, taken, cam.vw, cam.vh);
      }
      for (const { at, el } of notices) {
        const [x, y] = cam.screen(at);
        el.hidden = x >= 0 && y >= 0 && x <= cam.vw && y <= cam.vh;
        el.style.setProperty('transform', `translate(${Math.max(16, Math.min(cam.vw - 16, x)).toFixed(1)}px,${Math.max(16, Math.min(cam.vh - 16, y)).toFixed(1)}px)`);
      }
      const owner = hovered && stage.clusters.find((c) => c.spot(hovered.id));
      if (owner) { const [x, y] = cam.screen(owner.spot(hovered.id)); hover.style.setProperty('transform', `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`); }
      else hover.hidden = true;
    },
  };
}
