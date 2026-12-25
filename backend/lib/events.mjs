import { hash } from 'node:crypto';
import { actOf, splitTool } from '../../shared/tools.js';
import { base, clip, fromFileUri } from './util.mjs';

const MAX_TEXT = 2000;
const PATCH = /\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+([^\r\n]+)/g;
const CMD = /\bcmd\s{0,9}:\s{0,9}(["'`])((?:\\.|(?!\1)[^\\])*)\1/gs;
const FILE = /(?<![\w.@~-])(?:[\w.@~-]{1,120}[\\/]){0,30}[\w.@-]{1,120}\.[a-z][a-z0-9]{0,7}\b/gi;
const PATHS = ['filepath', 'notebookpath', 'path', 'absolutepath', 'targetfile'];
const MAIN = ['description', 'pattern', 'query', 'url', 'intention', 'prompt', 'title', 'focus', 'name', 'skill', 'text', 'message', 'action'];
const CONTENT = new Set(['content', 'oldstring', 'newstring', 'newsource', 'edits', 'patch', 'code', 'replacement', 'target', 'script']);

export const plain = (c) => (typeof c === 'string' ? c : (Array.isArray(c) ? c : []).map((b) => b?.text || '').join(' ')).trim();
export const isNoise = (s) => !s || /^(<|# AGENTS\.md|Caveat)/.test(s);
export const asks = (s) => /\?["'»”*_)\s]*$/.test(s);

const toolName = (s) => String(s || 'herramienta').replace(/^mcp__(.+?)__/, (_, srv) => (/^[0-9a-f-]{30,}$/i.test(srv) ? '' : `${srv}.`)).replace(/\s+/g, '_');
export const commandLine = (c) => (Array.isArray(c) ? (/^-\w*c$/.test(c[1] || '') && c.length === 3 ? c[2] : c.join(' ')) : String(c ?? ''));

const RUNNER = /^(?:(?:sudo|time|env|npx|bunx|exec|nohup|[A-Z_][A-Z0-9_]*=\S*|(?:pnpm|yarn|bun)\s+(?:exec|dlx|x)|(?:uv|poetry)\s+run|python3?\s+-m)\s+)+/;
const NPM = '(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?';
const TASKS = Object.entries({
  shipped: 'git\\s+(?:-C\\s+\\S+\\s+)?(?:commit|push|merge|tag)|gh\\s+(?:pr\\s+(?:create|merge)|release\\s+create)|glab\\s+mr\\s+(?:create|merge)|npm\\s+publish',
  deploy: `vercel|netlify\\s+deploy|wrangler\\s+(?:deploy|publish)|fly(?:ctl)?\\s+deploy|kubectl\\s+(?:apply|rollout)|terraform\\s+apply|docker\\s+push|helm\\s+(?:install|upgrade)|firebase\\s+deploy|gcloud\\s+(?:run|app)\\s+deploy|${NPM}deploy`,
  build: `${NPM}build|(?:vite|next|astro|nuxt)\\s+build|tsc|(?:cargo|go|swift|docker|docker\\s+compose)\\s+build|make|(?:\\./)?gradlew?|xcodebuild|webpack|esbuild|mvn\\s+(?:package|install)`,
  security: 'semgrep|trivy|snyk|nmap|sqlmap|bandit|gitleaks|(?:npm|pnpm|yarn|cargo)\\s+audit|pip-audit|nikto|zap-cli|osv-scanner',
  seo: 'lighthouse|lhci|unlighthouse|pa11y',
  debug: `pytest|unittest|jest|vitest|mocha|cypress|playwright\\s+test|${NPM}(?:test|e2e)[\\w:-]*|node\\s+(?:\\S+\\s+)*--(?:test|inspect)[\\w-]*|(?:go|cargo|swift)\\s+test|rspec|phpunit|lldb|gdb`,
}).map(([task, re]) => [task, new RegExp(`^(?:${re})(?![\\w-])`)]);
export function taskOf(command) {
  const script = String(command).slice(0, 20_000).replace(/(?<!<)<<-?[ \t]*(["']?)(\w+)\1([^\n]*)(?:\n(?:[\s\S]*?\n[ \t]*\2\b|[\s\S]*$)|$)/g, '$3\n').replace(/"(?:[^"\\]|\\[\s\S]?)*(?:"|$)|'[^']*(?:'|$)/g, '""');
  let task;
  for (const part of script.split(/&&|\|\||[;|\n()]/)) {
    const cmd = part.trim().replace(RUNNER, '');
    task = TASKS.find(([, re]) => re.test(cmd))?.[0] || task;
  }
  return task;
}

const unmark = (s) => String(s ?? '').slice(0, 4 * MAX_TEXT).replace(/```[\w-]*\n?/g, '').replace(/\*\*(?=\S)([^*]+?)\*\*/g, '$1').replace(/`([^`\n]+)`/g, '$1')
  .replace(/!?\[([^\]\n]{1,300})\]\([^)\s]{1,1000}\)/g, '$1').replace(/^[ \t]{0,8}(?:#{1,6}|>)[ \t]+/gm, '').replace(/^[ \t]{0,8}[-*][ \t]+/gm, '• ');
export const event = (t, kind, text, extra) => ({ t, kind, text: clip(kind === 'tool' ? text : unmark(text), MAX_TEXT), ...extra });

const patched = (s) => [...s.matchAll(PATCH)].map((m) => m[1].trim());
const patchEvent = (t, files, key) => event(t, 'tool', `apply_patch ${files.map(base).join(', ')}`, { files, key });
const mentioned = (s) => (s.length > MAX_TEXT ? [...new Set(s.slice(0, 200_000).match(FILE))].slice(0, 60).join(' ') : '');

export function toolEvent(t, rawName, input) {
  const name = toolName(rawName), act = actOf(name);
  const raw = typeof input === 'string' ? input : JSON.stringify(input ?? {});
  const key = act === 'wait' || /^(wait|screenshot)$/.test(input?.action) ? undefined : hash('sha1', name + raw, 'base64');
  if (typeof input === 'string') {
    const files = patched(input);
    if (files.length) return patchEvent(t, files, key);
    const cmds = [...input.matchAll(CMD)].map((m) => m[2]);
    const text = cmds.length ? cmds.join(' ; ') : input;
    return event(t, 'tool', `${name} ${text}`, { key, ...(act === 'edit' ? { files: [text.trim()] } : { more: mentioned(text), ...(act === 'run' && { task: taskOf(text) }) }) });
  }
  const inp = Object.fromEntries(Object.entries(input || {}).map(([k, v]) => [k.toLowerCase().replace(/_/g, ''), v]));
  const command = commandLine(inp.command || inp.cmd || inp.commandline || '');
  if (command) {
    const files = patched(command);
    if (files.length) return patchEvent(t, files, key);
    return event(t, 'tool', `${name} ${command}`, { key, task: taskOf(command), more: [inp.description || inp.toolsummary || '', mentioned(command)].join('\n').trim() });
  }
  const str = (k) => typeof inp[k] === 'string' && inp[k];
  const file = fromFileUri(PATHS.map(str).find(Boolean)), main = MAIN.map(str).find(Boolean);
  const touches = file && (act === 'edit' || act === 'read');
  const more = Object.entries(inp).filter(([k, v]) => typeof v === 'string' && v !== main && !CONTENT.has(k)).map(([, v]) => v).join('\n');
  return event(t, 'tool', `${name} ${touches ? base(file) : main || (file ? base(file) : '')}`, { key, ...(touches && { files: [file] }), more: clip(more, MAX_TEXT) });
}

export function filesIn(events, max = 24) {
  const out = new Set();
  for (let i = events.length - 1; i >= 0 && out.size < max; i--) {
    const e = events[i];
    if (e.kind !== 'tool') continue;
    const [name, arg] = splitTool(e.text);
    for (const f of e.files || (actOf(name) === 'run' ? arg.match(FILE) || [] : [])) if (out.size < max) out.add(base(f));
  }
  return [...out];
}

export const publicEvents = (events, n, len) => events.slice(-n).map((e) => ({
  t: e.t, kind: e.kind, text: clip(e.text, len), ...(e.files && { file: e.files[0] }), ...(e.open && { open: true }), ...(e.of && { of: clip(e.of, 60) }), ...(e.until && { until: e.until }),
}));
