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
  return KIND_OF[s.status] || (s.state === 'working' ? 'working' : 'done');
}

let contextWarn = 125_000; // replaced by what Agent Canvas is configured with
export const setContextWarn = (tokens) => { if (tokens > 0) contextWarn = tokens; };

const ACTS = [
  ['edit', /^(edit\w*|multiedit|notebookedit|write|write_file|write_to_file|apply_patch|create_file|update_file|replace\w*|str_replace\w*)$/i],
  ['read', /^(read|read_file|view|view_file|view_image|cat)$/i],
  ['run', /^(bash|shell|powershell|cmd|terminal|exec|exec_command|shell_command|local_shell(_call)?|run_command)$/i],
  ['search', /^(grep|glob|ls|find|search|list|list_dir|grep_search|codebase_search|toolsearch)$/i],
  ['web', /^(webfetch|websearch|web_search|search_web|fetch|browser\w*|webview_browser)$/i],
  ['agent', /^(task|agent|spawn_agent|invoke_subagent|swarm)$/i],
  ['ask', /^(askuserquestion|ask_question|request_user_input\w*)$/i],
  ['approve', /^(exitplanmode|exit_plan_mode)$/i],
  ['plan', /^(plan|update_plan|enterplanmode|enter_plan_mode|todo\w*|update_steps|update_focus)$/i],
  ['wait', /^(wait|sleep|write_stdin|taskoutput|bashoutput|monitor|schedule|swarm_wait|manage_task)$/i],
  ['image', /^(generate_image|image_generation)$/i],
];
const actOf = (name) => ACTS.find(([, re]) => re.test(name))?.[0];
const splitTool = (text) => { const s = String(text ?? ''), i = s.indexOf(' '); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1).trim()]; };
/** A command boiled down to program, subcommand and target. */
const shortCommand = (c) => {
  const parts = String(c).split(/&&|\|\||[|;]/).map((x) => x.trim()).filter(Boolean);
  const words = (parts.find((x) => !/^cd\s/.test(x)) || parts[0] || '').split(/\s+/).filter((w) => w && !w.startsWith('-'));
  return words.slice(0, 3).map((w) => (/[\\/]/.test(w) && w.length > 18 ? w.split(/[\\/]/).filter(Boolean).pop() : w)).join(' ');
};
const target = (text) => { const [name, arg] = splitTool(text); return actOf(name) === 'run' ? shortCommand(arg) : arg || name; };

const DOING = { edit: t('Editing', 'Editando'), read: t('Reading', 'Leyendo'), run: t('Running', 'Ejecutando'), search: t('Searching', 'Buscando'), web: t('Looking up', 'Consultando'), agent: t('Delegating', 'Delegando'), plan: t('Planning', 'Planificando'), wait: t('Waiting for something to finish', 'Esperando a que acabe algo'), image: t('Making an image', 'Generando una imagen') };
// an action in words, as Agent Canvas's card and search write it (its public/tools.js)
const DID = { edit: t('Edited', 'Editó'), read: t('Read', 'Leyó'), run: t('Ran', 'Ejecutó'), search: t('Searched', 'Buscó'), web: t('Looked up', 'Consultó'), agent: t('Delegated', 'Delegó'), ask: t('Asked', 'Preguntó'), approve: t('Proposed a plan', 'Propuso un plan'), plan: t('Planned', 'Planificó'), wait: t('Waited', 'Esperó'), image: t('Made an image', 'Generó una imagen') };
export function describe(e, child = false) {
  if (e.kind === 'quota') return quotaLine(e);
  if (e.kind !== 'tool') {
    const who = { user: child ? t('Task:', 'Encargo:') : t('You asked:', 'Pediste:'), say: t('Said:', 'Dijo:'), err: t('Failed:', 'Falló:') }[e.kind];
    return who ? `${who} ${e.text}` : String(e.text ?? '');
  }
  const [name, arg] = splitTool(e.text);
  return `${DID[actOf(name)] || `${t('Used', 'Usó')} ${name}`} ${arg}`.trim();
}
// harness names as Agent Canvas writes them
export const TOOL_NAME = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', local: 'Local' };
export const toolName = (id) => TOOL_NAME[id] || id || '';

/** When a limit is over: '4:10', 'mañana a las 9:00', 'el viernes', 'el 3 de enero', in Agent Canvas's words. */
function untilText(at, now) {
  const d = new Date(at), day = new Date(now), locale = t('en-GB', 'es-ES');
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, clock = t(time, `${d.getHours() === 1 ? 'la' : 'las'} ${time}`);
  if (d.toDateString() === day.toDateString()) return clock;
  day.setDate(day.getDate() + 1);
  if (d.toDateString() === day.toDateString()) return `${t('tomorrow at', 'mañana a')} ${clock}`;
  if (at - now < 6 * 86_400_000) return `${t('', 'el ')}${d.toLocaleDateString(locale, { weekday: 'long' })}`;
  return t(d.toLocaleDateString(locale, { day: 'numeric', month: 'long' }), `el ${d.getDate()} de ${d.toLocaleDateString(locale, { month: 'long' })}`);
}
function quotaLine(e, now = Date.now()) {
  const text = e?.text || t('Usage limit', 'Límite de uso');
  return e?.until > now ? `${text} ${t('until', 'hasta')} ${untilText(e.until, now)}` : text;
}

const TASK = { build: t('Building', 'Compilando'), deploy: t('Deploying', 'Desplegando'), security: t('Checking the security of', 'Revisando la seguridad de'), seo: t('Checking the SEO of', 'Revisando el SEO de'), debug: t('Running the tests of', 'Pasando los tests de') };

function workText(s, now) {
  if (s.status === 'shipped') return s.branch ? t(`Publishing on ${s.branch}`, `Publicando en ${s.branch}`) : t('Publishing changes', 'Publicando cambios');
  if (TASK[s.status]) return `${TASK[s.status]} ${s.project}`;
  const tool = s.events?.findLast((e) => e.kind === 'tool');
  if (!tool || (!tool.open && now - tool.t > 90_000)) return t('Thinking', 'Pensando');
  const [name] = splitTool(tool.text), act = actOf(name);
  if (act === 'wait' || act === 'image' || act === 'plan') return DOING[act];
  return DOING[act] ? `${DOING[act]} ${target(tool.text)}` : `${t('Using', 'Usando')} ${name}`;
}
const ageOf = (ms) => (ms < 60_000 ? '' : ms < 3_600_000 ? `${Math.floor(ms / 60_000)}m` : ms < 86_400_000 ? `${Math.floor(ms / 3_600_000)}h` : `${Math.floor(ms / 86_400_000)}d`);

export function statusText(s, now = Date.now()) {
  const last = (kind) => s.events?.findLast((e) => e.kind === kind);
  if (s.status === 'waiting') return s.waitingFor === 'answer' ? t('Waiting for your answer', 'Espera tu respuesta') : t('Needs your approval', 'Necesita tu aprobación');
  if (s.status === 'quota') return quotaLine(last('quota'), now);
  if (s.status === 'loop') return s.loop?.reason === 'errors' ? t(`Looping, ${s.loop.count} errors in a row`, `En bucle, ${s.loop.count} errores seguidos`) : t(`Looping, repeats ${target(s.loop?.target)}`, `En bucle, repite ${target(s.loop?.target)}`);
  if (s.status === 'collision') return s.collision?.count > 2 ? t(`Overlaps with ${s.collision.count - 1} agents`, `Coincide con ${s.collision.count - 1} agentes`) : t('Overlaps with another agent', 'Coincide con otro agente');
  if (s.status === 'error') { const e = last('err'); return e?.of ? t(`Error in ${target(e.of)}`, `Error en ${target(e.of)}`) : e?.text || t('Stopped on an error', 'Se paró por un error'); }
  const at = s.compact?.at || s.ctx?.max, ratio = at ? s.ctx?.used / at : 0;
  if (ratio >= 0.95) return t('About to compact', 'A punto de compactar');
  if (s.ctx?.used >= contextWarn) {
    return at ? t(`Context at ${Math.round(ratio * 100)}%`, `Contexto al ${Math.round(ratio * 100)}%`) : t(`Context at ${Math.round(s.ctx.used / 1000)}k tokens`, `Contexto en ${Math.round(s.ctx.used / 1000)}k tokens`);
  }
  if (s.state === 'working') return workText(s, now);
  const age = s.lastActive ? ageOf(now - s.lastActive) : '';
  return age || t('Just finished', 'Acaba de terminar');
}

/** Tokens in context against the point where the harness compacts, or its window. Null when neither is known. */
export function contextFill(s) {
  const at = s.compact?.at || s.ctx?.max;
  return at && s.ctx?.used != null ? { used: s.ctx.used, at, ratio: Math.min(1, s.ctx.used / at), compacts: Boolean(s.compact?.at) } : null;
}
