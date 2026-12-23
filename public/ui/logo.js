// The mark: a pool, its spikes and a floating sphere. Clicking it enters and leaves cinema mode.
import { t } from '../core/i18n.js';
import { h } from './dom.js';

export function createLogo(onClick) {
  return h('button', { class: 'logo', type: 'button', 'aria-pressed': 'false', title: t('Cinema mode (F)', 'Modo cine (F)'), onclick: onClick }, h('img', { src: './logo.svg', alt: '' }));
}
