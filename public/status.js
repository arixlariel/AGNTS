// Frase de estado de un agente. Se usa en el navegador y en el servidor, sin DOM.
import { ago, untilText } from './format.js';
import { actOf, splitTool } from './tools.js';

export const DEFAULT_CONTEXT_WARN_TOKENS = 125_000;
export const ctxWarnHit = (s, cfg = {}) => Boolean(s.ctx && s.ctx.used >= (cfg.contextWarnTokens ?? DEFAULT_CONTEXT_WARN_TOKENS));

/** Lo esencial de un comando: programa, subcomando y objetivo, sin opciones ni carpetas. */
const shortCommand = (c) => {
  const parts = String(c).split(/&&|\|\||[|;]/).map((x) => x.trim()).filter(Boolean);
  const words = (parts.find((x) => !/^cd\s/.test(x)) || parts[0] || '').split(/\s+/).filter((w) => w && !w.startsWith('-'));
  return words.slice(0, 3).map((w) => (/[\\/]/.test(w) && w.length > 18 ? w.split(/[\\/]/).filter(Boolean).pop() : w)).join(' ');
};
/** 'Edit app.js' -> 'app.js'; de un comando, solo lo esencial. */
const target = (text) => { const [name, arg] = splitTool(text); return actOf(name) === 'run' ? shortCommand(arg) : arg || name; };

const DOING = { edit: 'Editando', read: 'Leyendo', run: 'Ejecutando', search: 'Buscando', web: 'Consultando', agent: 'Delegando', plan: 'Planificando', wait: 'Esperando a que acabe algo', image: 'Generando una imagen' };
const TASK = { build: 'Compilando', deploy: 'Desplegando', security: 'Revisando la seguridad de', seo: 'Revisando el SEO de', debug: 'Pasando los tests de' };

function workPhrase(s, now) {
  if (s.status === 'shipped') return s.branch ? `Publicando en ${s.branch}` : 'Publicando cambios';
  if (TASK[s.status]) return `${TASK[s.status]} ${s.project}`;
  const tool = (s.events || []).findLast((e) => e.kind === 'tool');
  if (!tool || (!tool.open && now - tool.t > 90_000)) return 'Pensando';
  const [name, arg] = splitTool(tool.text), act = actOf(name);
  if (/^(wait|image|plan)$/.test(act)) return DOING[act];
  return `${DOING[act] || 'Usando'} ${DOING[act] ? target(tool.text) : name}`;
}

function loopPhrase({ reason, count, target: what }) {
  return reason === 'errors' ? `En bucle, ${count} errores seguidos` : `En bucle, repite ${target(what)}`;
}

/** 'Terminó hace 5h' */
export const doneText = (t, now = Date.now()) => { const a = ago(t, now); return a === 'ahora' ? 'Acaba de terminar' : `Terminó hace ${a}`; };

/** 'Límite de 5h hasta las 4:10' */
export const quotaText = (e, now = Date.now()) => `${e?.text || 'Límite de uso'}${e?.until > now ? ` hasta ${untilText(e.until, now)}` : ''}`;

function phrase(s, cfg, now) {
  const last = (kind) => (s.events || []).findLast((e) => e.kind === kind);
  switch (s.hitlPending ? 'hitl' : s.status) {
    case 'hitl': return ['waiting', `Aprobar ${s.hitlPending.toolName}`];
    case 'waiting': return ['waiting', s.waitingFor === 'answer' ? 'Espera tu respuesta' : 'Necesita tu aprobación'];
    case 'quota': return ['quota', quotaText(last('quota'), now)];
    case 'loop': return ['loop', loopPhrase(s.loop)];
    case 'collision': return ['collision', s.collision.count > 2 ? `Coincide con ${s.collision.count - 1} agentes` : 'Coincide con otro agente'];
    case 'error': { const e = last('err'); return ['error', e?.of ? `Error en ${target(e.of)}` : e?.text || 'Se paró por un error']; }
  }
  const at = s.compact?.at || s.ctx?.max, ratio = at ? s.ctx.used / at : 0;
  if (ratio >= 0.95) return ['compact', 'A punto de compactar'];
  if (ctxWarnHit(s, cfg)) return ['context', at ? `Contexto al ${Math.round(ratio * 100)}% de ${s.compact ? 'compactar' : 'su tope'}` : `Contexto en ${Math.round(s.ctx.used / 1000)}k tokens`];
  if (s.state === 'working') return ['working', workPhrase(s, now)];
  return ['done', doneText(s.lastActive, now)];
}

/** Quita palabras del final hasta que quepa, sin dejar una preposición colgando. */
function clipWords(text, max) {
  if (text.length <= max) return text;
  const w = text.split(' ');
  while (w.length > 1 && (w.join(' ').length > max || /^(de|en|con|del|a|al|la|el|los|las|y|por|para|hasta|su)$/i.test(w.at(-1)))) w.pop();
  return w.join(' ').replace(/,$/, '');
}

/** { kind, text }, con kind: waiting | quota | loop | collision | error | compact | context | working | done */
export function statusPhrase(s, cfg = {}, now = Date.now(), max = Infinity) {
  const [kind, text] = phrase(s, cfg, now);
  return { kind, text: clipWords(text, max) };
}
