import { agoText, capital, untilText } from './format.js';
import { actOf, splitTool } from './tools.js';

export const DEFAULT_CONTEXT_WARN_TOKENS = 125_000;
export const warnsContext = (s) => s.tool === 'antigravity' || s.tool === 'codex';
export const ctxWarnHit = (s, cfg = {}) => Boolean(warnsContext(s) && s.ctx && s.ctx.used >= (cfg.contextWarnTokens ?? DEFAULT_CONTEXT_WARN_TOKENS));

const shortCommand = (c) => {
  const parts = String(c).split(/&&|\|\||[|;]/).map((x) => x.trim()).filter(Boolean);
  const words = (parts.find((x) => !/^cd\s/.test(x)) || parts[0] || '').split(/\s+/).filter((w) => w && !w.startsWith('-'));
  return words.slice(0, 3).map((w) => (/[\\/]/.test(w) && w.length > 18 ? w.split(/[\\/]/).filter(Boolean).pop() : w)).join(' ');
};
const target = (text) => { const [name, arg] = splitTool(text); return actOf(name) === 'run' ? shortCommand(arg) : arg || name; };

const DOING = { edit: 'Editing', read: 'Reading', run: 'Running', search: 'Searching', web: 'Browsing', agent: 'Delegating', plan: 'Planning', wait: 'Waiting for something to finish', image: 'Generating an image' };
const TASK = { build: 'Building', deploy: 'Deploying', security: 'Checking the security of', seo: 'Checking the SEO of', debug: 'Testing' };

function workPhrase(s, now) {
  if (s.status === 'shipped') return s.branch ? `Pushing to ${s.branch}` : 'Pushing changes';
  if (TASK[s.status]) return `${TASK[s.status]} ${s.project}`;
  const tool = (s.events || []).findLast((e) => e.kind === 'tool');
  if (!tool || (!tool.open && now - tool.t > 90_000)) return 'Thinking';
  const [name, arg] = splitTool(tool.text), act = actOf(name);
  if (/^(wait|image|plan)$/.test(act)) return DOING[act];
  return `${DOING[act] || 'Using'} ${DOING[act] ? target(tool.text) : name}`;
}

function loopPhrase({ reason, count, target: what }) {
  return reason === 'errors' ? `Looping, ${count} errors in a row` : `Looping, repeats ${target(what)}`;
}

export const doneText = (t, now = Date.now()) => { const a = agoText(t, now); return a === 'now' ? 'Just finished' : capital(a); };

export const quotaText = (e, now = Date.now()) => `${e?.text || 'Usage limit'}${e?.until > now ? ` until ${untilText(e.until, now)}` : ''}`;

function phrase(s, cfg, now) {
  const last = (kind) => (s.events || []).findLast((e) => e.kind === kind);
  switch (s.status) {
    case 'waiting': return ['waiting', s.waitingFor === 'answer' ? 'Waiting for your answer' : 'Needs your approval'];
    case 'quota': return ['quota', quotaText(last('quota'), now)];
    case 'loop': return ['loop', loopPhrase(s.loop)];
    case 'collision': return ['collision', s.collision.count > 2 ? `Overlaps ${s.collision.count - 1} agents` : 'Overlaps another agent'];
    case 'error': { const e = last('err'); return ['error', e?.of ? `Error in ${target(e.of)}` : e?.text || 'Stopped by an error']; }
  }
  const at = s.compact?.at || s.ctx?.max, ratio = at ? s.ctx.used / at : 0;
  if (ratio >= 0.95) return ['compact', 'About to compact'];
  if (ctxWarnHit(s, cfg)) return ['context', at ? `Context at ${Math.round(ratio * 100)}%` : `Context at ${Math.round(s.ctx.used / 1000)}k tokens`];
  if (s.state === 'working') return ['working', workPhrase(s, now)];
  return ['done', doneText(s.lastActive, now)];
}

function clipWords(text, max) {
  if (text.length <= max) return text;
  const w = text.split(' ');
  while (w.length > 1 && (w.join(' ').length > max || /^(of|in|on|with|to|at|the|a|an|and|by|for|until|its)$/i.test(w.at(-1)))) w.pop();
  return w.join(' ').replace(/,$/, '');
}

export function statusPhrase(s, cfg = {}, now = Date.now(), max = Infinity) {
  const [kind, text] = phrase(s, cfg, now);
  return { kind, text: clipWords(text, max) };
}
