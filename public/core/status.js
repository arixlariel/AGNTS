// What an agent's status means, in words. The backend decides every status (thresholds included);
// nothing here re-derives one, so the office and Agent Canvas can never disagree.
export const FAULTS = new Set(['error', 'loop', 'collision', 'quota']);

export function sessionKind(s) {
  if (s.hitlPending || s.status === 'waiting') return 'waiting';
  if (FAULTS.has(s.status)) return 'fault';
  if (s.status === 'context') return 'context';
  if (s.state === 'working') return 'working';
  return 'idle';
}

const TASK = { debug: 'Running tests', security: 'Security check', seo: 'SEO check', shipped: 'Publishing changes', build: 'Building', deploy: 'Deploying' };

export function statusText(s, now = Date.now()) {
  if (s.hitlPending) return `Approve ${s.hitlPending.toolName}`;
  if (s.status === 'waiting') return s.waitingFor === 'answer' ? 'Waiting for your answer' : 'Needs your approval';
  if (s.status === 'quota') {
    const until = s.events?.findLast((e) => e.kind === 'quota')?.until;
    return until > now ? `Usage limit until ${new Date(until).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Usage limit reached';
  }
  if (s.status === 'loop') return s.loop?.reason === 'errors' ? `Looping: ${s.loop.count} errors` : 'Looping: repeats the same call';
  if (s.status === 'collision') return `Shares its folder with ${s.collision?.count > 2 ? `${s.collision.count - 1} agents` : 'another agent'}`;
  if (s.status === 'error') return 'Stopped on an error';
  if (s.status === 'context') return 'Large context';
  if (TASK[s.status]) return TASK[s.status];
  return s.state === 'working' ? 'Working' : 'Finished';
}

/** Tokens in context against the point where the harness compacts, or its window. Null when neither is known. */
export function contextFill(s) {
  const at = s.compact?.at || s.ctx?.max;
  return at && s.ctx?.used != null ? { used: s.ctx.used, at, ratio: Math.min(1, s.ctx.used / at), compacts: Boolean(s.compact?.at) } : null;
}
