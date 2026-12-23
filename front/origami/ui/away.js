// "Mientras no estabas": coming back after a while, what stopped to wait for you and what finished. Agent Canvas decides which.
import { awayNews, watchReturn } from '../../../shared/away.js';
import { agoText, lasting } from '../../../shared/format.js';
import { isAlertStatus, pigmentOf } from '../../../shared/palette.js';
import { statusPhrase } from '../../../shared/status.js';
import { config } from './source.js';
import { h } from './dom.js';

export function createAway(root, { sessions, onPick, colorOf }) {
  const isAlert = (s) => isAlertStatus(s.status);
  let away = null;
  const close = () => { if (!away) return false; away = null; render(); return true; };
  let painted = '';
  function render() {
    const news = away ? awayNews(sessions(), away.since, away.until, pigmentOf) : [], rows = away?.all ? news : news.slice(0, 4), more = news.length - rows.length;
    const sign = JSON.stringify([rows.map((s) => [s.id, s.title, s.status, away.visited.has(s.id)]), more]);
    if (sign === painted) return;
    painted = sign;
    root.hidden = !news.length;
    if (!news.length) return root.replaceChildren();
    const row = (s) => h('button', { type: 'button', class: away.visited.has(s.id) ? 'row seen' : 'row', style: { '--tone': colorOf(s) }, onclick: () => { away.visited.add(s.id); onPick(s.id); render(); } },
      h('i'), h('span', {}, h('b', {}, s.title || 'Sin título'), h('small', {}, isAlert(s) ? `${s.project}, ${statusPhrase(s, config).text}` : `${s.project}, terminó ${agoText(s.lastActive)}`)));
    root.replaceChildren(
      h('header', {}, h('h2', {}, `Mientras no estabas (${lasting(away.until - away.since)})`), h('button', { type: 'button', class: 'x', 'aria-label': 'Cerrar', onclick: close }, '×')),
      ...rows.map(row), ...(more ? [h('button', { type: 'button', class: 'more', onclick: () => { away.all = true; render(); } }, `y ${more} más`)] : []));
  }
  return {
    close,
    update: render,
    start: () => watchReturn((since, until) => { away = { since: away?.since ?? since, until, visited: new Set(), all: false }; render(); }),
  };
}
