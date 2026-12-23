// APIs de modelos: las que tienen clave en el entorno (se mira solo si existe, nunca su valor) y las que llama un agente desde la terminal.
import { actOf, splitTool } from '../../shared/tools.js';
import { MIN } from './util.mjs';

const APIS = [
  ['openai', 'OpenAI', ['OPENAI_API_KEY'], /\bapi\.openai\.com\b/i],
  ['anthropic', 'Anthropic', ['ANTHROPIC_API_KEY'], /\bapi\.anthropic\.com\b/i],
  ['gemini', 'Gemini', ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], /\bgenerativelanguage\.googleapis\.com\b/i],
  ['openrouter', 'OpenRouter', ['OPENROUTER_API_KEY'], /\bopenrouter\.ai\/api\b/i],
  ['mistral', 'Mistral', ['MISTRAL_API_KEY'], /\bapi\.mistral\.ai\b/i],
  ['groq', 'Groq', ['GROQ_API_KEY'], /\bapi\.groq\.com\b/i],
  ['deepseek', 'DeepSeek', ['DEEPSEEK_API_KEY'], /\bapi\.deepseek\.com\b/i],
  ['xai', 'xAI', ['XAI_API_KEY'], /\bapi\.x\.ai\b/i],
  ['cohere', 'Cohere', ['COHERE_API_KEY'], /\bapi\.cohere\.(com|ai)\b/i],
  ['ollama', 'Ollama', ['OLLAMA_API_KEY'], /\b(127\.0\.0\.1|localhost):11434\b|\bollama\s+run\b/i],
  ['lmstudio', 'LM Studio', [], /\b(127\.0\.0\.1|localhost):1234\b/i],
];
const START = Date.now();

/** Nombre de cada variable con clave de API que hay en el entorno. */
export const apiKeyNames = (env = process.env) => APIS.flatMap(([id, label, vars]) => {
  const name = vars.find((v) => env[v]?.trim());
  return name ? [{ id, label, name }] : [];
});

export const configuredApis = (env) => apiKeyNames(env).map(({ id, label, name }) => ({
  id: `local:api:${id}`, kind: 'api', tool: 'local', title: `API de ${label}`, project: 'APIs configuradas', cwd: 'local:apis',
  model: name, state: 'idle', steps: 0, events: [], firstActive: START, lastActive: START,
}));

/** Una por cada API a la que un agente ha llamado en los últimos 15 min. */
export function calledApis(sessions, now = Date.now()) {
  return sessions.flatMap((s) => {
    if (s.kind === 'api' || s.kind === 'local') return [];
    const commands = s.events.filter((e) => e.kind === 'tool' && now - e.t <= 15 * MIN && actOf(splitTool(e.text)[0]) === 'run');
    return APIS.flatMap(([id, label, , re]) => {
      const e = commands.findLast((c) => re.test(c.text));
      return e ? [{
        id: `api:${s.id}:${id}`, kind: 'api', parentId: s.id, tool: 'local', title: `API de ${label}`, project: s.project, cwd: s.cwd, model: '',
        state: s.state === 'working' && now - e.t < 2 * MIN ? 'working' : 'idle', steps: 1, events: [e], firstActive: e.t, lastActive: e.t,
      }] : [];
    });
  });
}
