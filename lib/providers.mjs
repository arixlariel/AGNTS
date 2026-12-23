// Detección de APIs configuradas (solo presencia de variable, nunca su valor) y de scripts que llaman a APIs.
import { MIN, clip } from './util.mjs';

const API_ENVS = [
  { id: 'openai', label: 'OpenAI API', vars: ['OPENAI_API_KEY'] },
  { id: 'anthropic', label: 'Anthropic API', vars: ['ANTHROPIC_API_KEY'] },
  { id: 'gemini', label: 'Gemini API', vars: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'] },
  { id: 'openrouter', label: 'OpenRouter API', vars: ['OPENROUTER_API_KEY'] },
  { id: 'mistral', label: 'Mistral API', vars: ['MISTRAL_API_KEY'] },
  { id: 'groq', label: 'Groq API', vars: ['GROQ_API_KEY'] },
  { id: 'deepseek', label: 'DeepSeek API', vars: ['DEEPSEEK_API_KEY'] },
  { id: 'xai', label: 'xAI API', vars: ['XAI_API_KEY'] },
  { id: 'cohere', label: 'Cohere API', vars: ['COHERE_API_KEY'] },
  { id: 'ollama-cloud', label: 'Ollama API', vars: ['OLLAMA_API_KEY'] },
];

const SCRIPT_PATTERNS = [
  { id: 'openai', label: 'OpenAI API', re: /api\.openai\.com|\bopenai\b/i },
  { id: 'anthropic', label: 'Anthropic API', re: /api\.anthropic\.com|\banthropic\b/i },
  { id: 'gemini', label: 'Gemini API', re: /generativelanguage\.googleapis\.com|\bgemini-api\b/i },
  { id: 'openrouter', label: 'OpenRouter API', re: /openrouter\.ai/i },
  { id: 'mistral', label: 'Mistral API', re: /api\.mistral\.ai/i },
  { id: 'groq', label: 'Groq API', re: /api\.groq\.com/i },
  { id: 'deepseek', label: 'DeepSeek API', re: /api\.deepseek\.com/i },
  { id: 'xai', label: 'xAI API', re: /api\.x\.ai/i },
  { id: 'ollama', label: 'Ollama', re: /(?:127\.0\.0\.1|localhost):11434|\bollama\b/i },
  { id: 'lmstudio', label: 'LM Studio', re: /(?:127\.0\.0\.1|localhost):1234|\blmstudio\b/i },
  { id: 'connectivity', label: 'Connectivity API', re: /\bconnectivity\b/i },
];

export function configuredApiNames(env = process.env) {
  const out = [];
  for (const p of API_ENVS) {
    const keyName = p.vars.find((k) => Boolean(String(env[k] || '').trim()));
    if (keyName) out.push({ id: p.id, label: p.label, varName: keyName });
  }
  return out;
}

export function detectConfiguredApis(now = Date.now(), env = process.env) {
  const list = configuredApiNames(env);
  const sessions = list.map((p) => ({
    id: `local:api:${p.id}`,
    kind: 'api',
    tool: 'local',
    title: p.label,
    project: 'APIs configuradas',
    cwd: 'local:apis',
    model: p.varName,
    ctx: null,
    steps: 0,
    events: [],
    pulses: [],
    activity: `Variable ${p.varName} presente`,
    lastActive: now,
    state: 'idle',
  }));
  return { found: list.length > 0, sessions };
}

export function detectScriptApiCalls(sessions, now = Date.now()) {
  const out = [];
  const seen = new Set();
  for (const s of sessions) {
    if (!s || s.kind === 'api' || s.kind === 'local' || !s.cwd || !s.project) continue;
    const evs = (s.events || []).filter((e) => e.kind === 'tool' && now - (e.t || 0) <= 15 * MIN);
    if (!evs.length) continue;
    for (const p of SCRIPT_PATTERNS) {
      let hit = null;
      for (let i = evs.length - 1; i >= 0; i--) {
        if (p.re.test(evs[i].text || '')) { hit = evs[i]; break; }
      }
      if (!hit) continue;
      const id = `api:${s.id}:${p.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        kind: 'api',
        parentId: s.id,
        tool: 'local',
        title: `${p.label} · script`,
        project: s.project,
        cwd: s.cwd,
        model: p.id,
        ctx: null,
        steps: 1,
        events: [{ t: hit.t, kind: 'tool', text: clip(hit.text, 110) }],
        pulses: [hit.t],
        activity: clip(hit.text, 100),
        lastActive: hit.t,
        state: s.state === 'working' && now - hit.t < 2 * MIN ? 'working' : 'idle',
      });
    }
  }
  return out;
}
