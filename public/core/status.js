// What an agent's status means, in words. The backend decides every status (thresholds included);
// nothing here re-derives one, so the office and Agent Canvas can never disagree.
import { t } from './i18n.js';
// The same kinds, order and colour code as Agent Canvas (its public/palette.js): the colour depends only on
// the status the backend decided, and lasts until whatever caused it is resolved.
export const KINDS = ['waiting', 'quota', 'fault', 'context', 'check', 'ship', 'working', 'done'];
/** The only ones that alert: the agent is stopped, waiting for you. */
export const ALERT_KINDS = KINDS.slice(0, 3);
// Agent Canvas's variants for dark backgrounds
export const KIND_COLOR = { waiting: '#ff4236', quota: '#ff4eb8', fault: '#6c717a', context: '#6478ff', check: '#eef4ff', ship: '#ffd43b', working: '#38ccff', done: '#74d68c' };
const KIND_OF = { waiting: 'waiting', quota: 'quota', error: 'fault', loop: 'fault', collision: 'fault', context: 'context', debug: 'check', security: 'check', seo: 'check', shipped: 'ship', build: 'ship', deploy: 'ship' };

export function sessionKind(s) {
  if (s.hitlPending) return 'waiting';
  return KIND_OF[s.status] || (s.state === 'working' ? 'working' : 'done');
}

const TASK = { debug: t('Running tests', 'Ejecutando tests'), security: t('Security check', 'Revisión de seguridad'), seo: t('SEO check', 'Revisión de SEO'), shipped: t('Publishing changes', 'Publicando cambios'), build: t('Building', 'Compilando'), deploy: t('Deploying', 'Desplegando') };

export function statusText(s, now = Date.now()) {
  if (s.hitlPending) return t(`Approve ${s.hitlPending.toolName}`, `Aprobar ${s.hitlPending.toolName}`);
  if (s.status === 'waiting') return s.waitingFor === 'answer' ? t('Waiting for your answer', 'Espera tu respuesta') : t('Needs your approval', 'Necesita tu aprobación');
  if (s.status === 'quota') {
    const until = s.events?.findLast((e) => e.kind === 'quota')?.until;
    if (!(until > now)) return t('Usage limit reached', 'Límite de uso agotado');
    const when = new Date(until).toLocaleString(t('en-GB', 'es-ES'), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return t(`Usage limit until ${when}`, `Límite de uso hasta ${when}`);
  }
  if (s.status === 'loop') {
    const what = s.loop?.target ? ` · ${String(s.loop.target).slice(0, 60)}` : '';
    return (s.loop?.reason === 'errors' ? t(`Looping: ${s.loop.count} errors`, `En bucle: ${s.loop.count} errores`) : t('Looping: repeats the same call', 'En bucle: repite la misma llamada')) + what;
  }
  if (s.status === 'collision') {
    const others = s.collision?.count > 2 ? s.collision.count - 1 : 1;
    return t(`Shares its folder with ${others > 1 ? `${others} agents` : 'another agent'}`, `Comparte carpeta con ${others > 1 ? `${others} agentes` : 'otro agente'}`);
  }
  if (s.status === 'error') return t('Stopped on an error', 'Parado por un error');
  if (s.status === 'context') return t('Large context', 'Contexto grande');
  if (TASK[s.status]) return TASK[s.status];
  return s.state === 'working' ? t('Working', 'Trabajando') : t('Finished', 'Terminado');
}

/** Tokens in context against the point where the harness compacts, or its window. Null when neither is known. */
export function contextFill(s) {
  const at = s.compact?.at || s.ctx?.max;
  return at && s.ctx?.used != null ? { used: s.ctx.used, at, ratio: Math.min(1, s.ctx.used / at), compacts: Boolean(s.compact?.at) } : null;
}
