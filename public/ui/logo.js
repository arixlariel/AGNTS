// The mark: a pool, its spikes and a floating sphere. Clicking it enters and leaves cinema mode; it carries the
// alert count, here and on the browser tab.
import { t } from '../core/i18n.js';
import { h } from './dom.js';

export function createLogo(onClick) {
  const img = h('img', { src: './logo.svg', alt: '' }), badge = h('b');
  badge.hidden = true;
  const el = h('button', { class: 'logo', type: 'button', 'aria-pressed': 'false', title: t('Cinema mode (F)', 'Modo cine (F)'), onclick: onClick }, img, badge);
  const icon = document.querySelector('link[rel="icon"]');
  let shown = 0;
  function paintTab(n) {
    if (!n) { icon.type = 'image/svg+xml'; icon.href = './logo.svg'; return; }
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = c.height = 64;
    x.drawImage(img, 0, 0, 64, 64);
    x.fillStyle = '#ff4236'; x.beginPath(); x.arc(46, 18, 18, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.font = '700 26px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(n > 9 ? '9+' : String(n), 46, 19);
    icon.type = 'image/png'; icon.href = c.toDataURL('image/png');
  }
  img.addEventListener('load', () => paintTab(shown));
  return {
    el,
    setAlerts(n) {
      if (n === shown) return;
      shown = n;
      badge.hidden = !n;
      badge.textContent = n;
      if (img.complete) paintTab(n);
    },
  };
}
