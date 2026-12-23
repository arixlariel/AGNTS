// The mark: a pool, its spikes and a floating sphere. Clicking it enters and leaves cinema mode; it carries the
// alert count (the browser tab shows it in its title).
import { t } from '../core/i18n.js';
import { h } from './dom.js';

export function createLogo(onClick) {
  const img = h('img', { src: './logo.svg', alt: '' }), badge = h('b');
  badge.hidden = true;
  const el = h('button', { class: 'logo', type: 'button', 'aria-pressed': 'false', title: t('Cinema mode (F)', 'Modo cine (F)'), onclick: onClick }, img, badge);
  return {
    el,
    setAlerts(n) {
      badge.hidden = !n;
      badge.textContent = n;
    },
  };
}
