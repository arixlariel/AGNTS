// What an agent's status means, in words. The backend decides every status (thresholds included);
// nothing here re-derives one, so the office and Agent Canvas can never disagree.
import { t } from './i18n.js';
const FAULTS = new Set(['error', 'loop', 'collision', 'quota']);

// A large context, or a question guessed from the last message, stops being news after a day.
const old = (s) => s.state !== 'working' && s.lastActive > 0 && Date.now() - s.lastActive > 86_400_000;

export function sessionKind(s) {
  if (s.hitlPending || (s.status === 'waiting' && !(s.waitingFor === 'answer' && old(s)))) return 'waiting';
  if (FAULTS.has(s.status)) return 'fault';
  if (s.status === 'context' && !old(s)) return 'context';
  if (s.state === 'working') return 'working';
  return 'idle';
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
  return s.state === 'working' ? t('Working', 'Trabajando') : t('Idle', 'En reposo');
}

/** Tokens in context against the point where the harness compacts, or its window. Null when neither is known. */
export function contextFill(s) {
  const at = s.compact?.at || s.ctx?.max;
  return at && s.ctx?.used != null ? { used: s.ctx.used, at, ratio: Math.min(1, s.ctx.used / at), compacts: Boolean(s.compact?.at) } : null;
}
