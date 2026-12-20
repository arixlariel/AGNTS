// Deduce el estado de color de cada sesión (waiting, error, quota, context, shipped, build, deploy, debug, security, seo)
// a partir de sus últimos eventos. Es una heurística: solo mira los eventos recientes, nunca el contenido completo.
import { SEC, MIN } from './util.mjs';
import { ctxRatio } from '../public/status.js';

const SHIP = /\b(git\s+(commit|push|merge|tag)|gh\s+pr\s+(create|merge)|gh\s+release|glab\s+mr)\b/i;
const DEPLOY = /\b(deploy|vercel|netlify|wrangler\s+(deploy|publish)|fly\s+deploy|kubectl\s+(apply|rollout)|terraform\s+apply|docker\s+push|helm\s+(install|upgrade)|firebase\s+deploy|gcloud\s+(run|app)\s+deploy)\b/i;
const BUILD = /\b(npm\s+run\s+build|pnpm\s+build|yarn\s+build|vite\s+build|next\s+build|tsc\b|cargo\s+build|go\s+build|make\b|gradle|xcodebuild|docker\s+build|webpack|esbuild|swift\s+build|mvn\s+(package|install))\b/i;
const SECURITY = /\b(semgrep|trivy|snyk|nmap|sqlmap|bandit|gitleaks|npm\s+audit|pip-audit|nikto|burp|zap-cli|cargo\s+audit|osv-scanner)\b/i;
const SEO = /\b(lighthouse|seo|sitemap|pagespeed|web-vitals)\b/i;
const DEBUG = /\b(pytest|jest|vitest|mocha|playwright|cypress|npm\s+(run\s+)?test|pnpm\s+test|yarn\s+test|go\s+test|cargo\s+test|rspec|phpunit|unittest|debugger|--inspect|lldb|gdb|console\.log)\b/i;
const NEEDS_OK = /^(bash|edit|write|multiedit|notebookedit|webfetch)\b/i;

export function createSignals(config) {
  return function signals(sessions, now = Date.now()) {
    const cfg = config.get(now);
    return sessions.map((s) => {
      if (s.status) return s;
      const ev = s.events || [], last = ev[ev.length - 1], age = now - (s.lastActive || now), recent = ev.slice(-4);
      const working = s.state === 'working';
      let st = null;
      if (recent.some((e) => e.kind === 'quota' && now - e.t < 30 * MIN)) st = 'quota';
      else if (last && (last.ask || last.kind === 'ask') && !working) st = 'waiting';
      else if (s.tool === 'claude' && last && last.kind === 'tool' && NEEDS_OK.test(last.text || '') && age > 40 * SEC && age < 20 * MIN) st = 'waiting';
      if (!st && last && last.kind === 'err' && now - last.t < 10 * MIN) st = 'error';
      if (!st && s.ctx && s.ctx.max && ctxRatio(s) >= cfg.contextWarn) st = 'context';
      if (!st) {
        const cmds = recent.filter((e) => e.kind === 'tool' && now - e.t < 15 * MIN).map((e) => e.text || '');
        const hit = (re) => cmds.some((c) => re.test(c));
        st = hit(SHIP) ? 'shipped' : hit(DEPLOY) ? 'deploy' : hit(BUILD) ? 'build' : hit(SECURITY) ? 'security' : hit(SEO) ? 'seo' : hit(DEBUG) ? 'debug' : null;
      }
      return st ? { ...s, status: st } : s;
    });
  };
}
