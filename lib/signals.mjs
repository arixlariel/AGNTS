// Deduce el estado de color de cada sesión (waiting, error, loop, collision, quota, context, shipped, build, deploy, debug, security, seo)
// a partir de sus últimos eventos y concurrencia de carpetas.
import { SEC, MIN, pathKey, isVirtualCwd } from './util.mjs';
import { ctxWarnHit } from '../public/status.js';

const SHIP = /\b(git\s+(commit|push|merge|tag)|gh\s+pr\s+(create|merge)|gh\s+release|glab\s+mr)\b/i;
const DEPLOY = /\b(deploy|vercel|netlify|wrangler\s+(deploy|publish)|fly\s+deploy|kubectl\s+(apply|rollout)|terraform\s+apply|docker\s+push|helm\s+(install|upgrade)|firebase\s+deploy|gcloud\s+(run|app)\s+deploy)\b/i;
const BUILD = /\b(npm\s+run\s+build|pnpm\s+build|yarn\s+build|vite\s+build|next\s+build|tsc\b|cargo\s+build|go\s+build|make\b|gradle|xcodebuild|docker\s+build|webpack|esbuild|swift\s+build|mvn\s+(package|install))\b/i;
const SECURITY = /\b(semgrep|trivy|snyk|nmap|sqlmap|bandit|gitleaks|npm\s+audit|pip-audit|nikto|burp|zap-cli|cargo\s+audit|osv-scanner)\b/i;
const SEO = /\b(lighthouse|seo|sitemap|pagespeed|web-vitals)\b/i;
const DEBUG = /\b(pytest|jest|vitest|mocha|playwright|cypress|npm\s+(run\s+)?test|pnpm\s+test|yarn\s+test|go\s+test|cargo\s+test|rspec|phpunit|unittest|debugger|--inspect|lldb|gdb|console\.log)\b/i;
const NEEDS_OK = /^(bash|edit|write|multiedit|notebookedit|webfetch|askuserquestion|exitplanmode)\b/i;

function normToolKey(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 64);
}

export function detectLoop(events) {
  const recent = events || [];
  if (recent.length < 3) return null;
  const tail6 = recent.slice(-6);
  const errs = tail6.filter((e) => e.kind === 'err');
  if (errs.length >= 3) {
    return { reason: 'errors', target: errs[errs.length - 1].text || '', count: errs.length };
  }
  const tools = recent.filter((e) => e.kind === 'tool').slice(-6);
  if (tools.length >= 3) {
    const counts = new Map();
    let bestKey = '', bestCount = 0, bestText = '';
    for (const e of tools) {
      const k = normToolKey(e.text);
      if (!k) continue;
      const n = (counts.get(k) || 0) + 1;
      counts.set(k, n);
      if (n > bestCount) { bestCount = n; bestKey = k; bestText = e.text; }
    }
    if (bestCount >= 3 && bestKey) {
      return { reason: 'repeat', target: bestText, count: bestCount };
    }
  }
  return null;
}

export function detectCollisions(sessions, now = Date.now()) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const rootOf = (s) => {
    let cur = s, guard = 0;
    while (cur?.parentId && byId.has(cur.parentId) && guard++ < 8) cur = byId.get(cur.parentId);
    return cur.parentId || cur.id; // el padre puede no estar a la vista: sus hijos siguen siendo una sola conversación
  };
  const groups = new Map();
  for (const s of sessions) {
    if (!s || !s.cwd || isVirtualCwd(s.cwd) || s.kind === 'api' || s.kind === 'local') continue;
    const active = s.state === 'working' || (now - (s.lastActive || 0) < 90 * SEC && (s.events || []).some((e) => e.kind === 'tool' && now - (e.t || 0) < 2 * MIN));
    if (!active) continue;
    const key = pathKey(s.cwd);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const hits = new Map();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const roots = new Set(list.map(rootOf));
    if (roots.size < 2) continue;
    for (const s of list) {
      const myRoot = rootOf(s);
      // una entrada por conversación: la principal si está activa y, si no, el subagente que esté trabajando
      const others = new Map();
      for (const o of list) {
        const r = rootOf(o);
        if (r !== myRoot && (!others.has(r) || o.id === r)) others.set(r, o);
      }
      const peers = [...others.values()].map((o) => ({ id: o.id, title: o.title, tool: o.tool }));
      hits.set(s.id, { count: roots.size, peers });
    }
  }
  return hits;
}

const QUOTA_HOT = 98;
const ms = (x) => (typeof x === 'number' ? (x < 1e12 ? x * 1000 : x) : Date.parse(x) || 0);

// El límite es de la cuenta: vale la lectura más reciente de cualquier sesión de la misma herramienta.
function latestLimits(sessions) {
  const by = new Map();
  for (const s of sessions) {
    if (s.rateLimits && !(by.get(s.tool)?.updatedAt >= s.rateLimits.updatedAt)) by.set(s.tool, s.rateLimits);
  }
  return by;
}

// Sigue agotado hasta que se renueva de verdad: lo dice el harness o, si no informa, el agente vuelve a trabajar.
function quotaPending(events, limits, now) {
  const i = events.findLastIndex((e) => e.kind === 'quota');
  if (i < 0) return false;
  if (limits && limits.updatedAt >= events[i].t) {
    const hot = [limits.primary, limits.secondary].filter((b) => b && b.pct >= QUOTA_HOT);
    if (!hot.length || hot.every((b) => b.resetsAt && ms(b.resetsAt) <= now)) return false;
    return true;
  }
  return !events.slice(i + 1).some((e) => e.kind === 'tool');
}

// Acciones desde la última vez que se cerró el turno: solo ahí puede quedar algo a medias
function openTurn(events, working) {
  const last = events[events.length - 1];
  if (!working && last?.kind !== 'tool' && last?.kind !== 'err') return [];
  return events.slice(events.findLastIndex((e) => e.kind === 'done' || e.kind === 'user') + 1);
}

// Herramienta de Claude sin respuesta: está esperando a que la autoricen o contesten
function waitingTool(events) {
  for (let i = events.length - 1; i >= 0 && (events[i].kind === 'tool' || events[i].kind === 'err'); i--) {
    if (events[i].open && NEEDS_OK.test(events[i].text || '')) return true;
  }
  return false;
}

// Ningún estado caduca por tiempo: cada uno dura hasta que se resuelve su causa.
export function createSignals(config) {
  return function signals(sessions, now = Date.now()) {
    const cfg = config.get(now);
    const collisions = detectCollisions(sessions, now);
    const limits = latestLimits(sessions);
    return sessions.map((s) => {
      const collision = collisions.get(s.id) || null;
      const working = s.state === 'working';
      const turn = openTurn(s.events || [], working);
      const loop = detectLoop(turn);
      if (s.hitlPending) return { ...s, status: 'waiting', ...(loop ? { loop } : {}), ...(collision ? { collision } : {}) };
      if (s.status) return { ...s, ...(loop ? { loop } : {}), ...(collision ? { collision } : {}) };
      const ev = s.events || [], last = ev[ev.length - 1], age = now - (s.lastActive || now);
      let st = null;
      if (quotaPending(ev, limits.get(s.tool), now)) st = 'quota';
      else if (last && (last.ask || last.kind === 'ask') && !working) st = 'waiting';
      else if (s.tool === 'claude' && age > 40 * SEC && waitingTool(ev)) st = 'waiting';
      if (!st && loop) st = 'loop';
      if (!st && collision) st = 'collision';
      if (!st && last && last.kind === 'err') st = 'error';
      if (!st && s.ctx && ctxWarnHit(s, cfg)) st = 'context';
      if (!st) {
        const cmds = turn.slice(-4).filter((e) => e.kind === 'tool').map((e) => e.text || '');
        const hit = (re) => cmds.some((c) => re.test(c));
        st = hit(SHIP) ? 'shipped' : hit(DEPLOY) ? 'deploy' : hit(BUILD) ? 'build' : hit(SECURITY) ? 'security' : hit(SEO) ? 'seo' : hit(DEBUG) ? 'debug' : null;
      }
      return {
        ...s,
        ...(st ? { status: st } : {}),
        ...(loop ? { loop } : {}),
        ...(collision ? { collision } : {}),
      };
    });
  };
}
