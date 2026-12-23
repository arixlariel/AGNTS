// A cuántos tokens compactará cada conversación, según los ajustes de Claude Code y de Codex.
import path from 'node:path';
import { claudeDirs, isClaude1MModel } from './claude.mjs';
import { codexDirs } from './codex.mjs';
import { readCached, readJsonCached } from './storage.mjs';
import { HOME, SEC, pathKey, stat } from './util.mjs';

const BUFFER = 33_000;        // Claude Code compacta a falta de esto…
const WINDOW_1M = 400_000;    // …y en los modelos de un millón, como si la ventana fuera de 400k
const EVERY = 10 * SEC;       // cada cuánto se vuelven a mirar los ajustes

function parseTokens(v) {
  const m = String(v ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*([km]?)$/i);
  return m ? Math.round(m[1] * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1)) : 0;
}

/** `model_auto_compact_token_limit` de un config.toml: el del perfil activo o el general. */
function codexLimit(text) {
  let table = '', profile = '';
  const found = {};
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/\s+#.*$/, '').trim(), t = l.match(/^\[(.+)\]$/), kv = l.match(/^([\w.-]+)\s*=\s*(.+)$/);
    if (t) table = t[1].replace(/"/g, '').trim();
    else if (kv?.[1] === 'profile' && !table) profile = kv[2].replace(/["']/g, '');
    else if (kv?.[1] === 'model_auto_compact_token_limit') found[table] = +kv[2].replace(/_/g, '') || 0;
  }
  return found[`profiles.${profile}`] ?? found[''] ?? 0;
}

export function createCompaction({ home = HOME, env = process.env, platform = process.platform } = {}) {
  const managed = platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json'
    : platform === 'win32' ? path.win32.join(env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json') : '/etc/claude-code/managed-settings.json';
  const userClaude = claudeDirs({ home, env }), userCodex = codexDirs({ home, env });
  const short = (file) => (pathKey(file).startsWith(pathKey(home)) ? `~${file.slice(home.length)}` : file);
  /** La carpeta y las de encima, hasta la raíz del repositorio. */
  const upTo = (cwd) => {
    const out = [];
    for (let d = cwd; d && out.length < 6; d = path.dirname(d)) { out.push(d); if (d === home || d === path.dirname(d) || stat(path.join(d, '.git'))) break; }
    return out;
  };

  function claude({ cwd, model, ctx }) {
    const dirs = upTo(cwd), files = [managed, ...dirs.map((d) => path.join(d, '.claude', 'settings.local.json')), ...dirs.map((d) => path.join(d, '.claude', 'settings.json')), ...userClaude.map((d) => path.join(d, 'settings.json'))];
    const settings = files.map((file) => ({ file, data: readJsonCached(file, null) })).filter((s) => s.data && typeof s.data === 'object');
    // manda el primero que lo diga
    const pick = (get) => { for (const { file, data } of settings) { const v = get(data); if (v != null) return { v, file }; } return null; };
    const big = isClaude1MModel(model), no1m = String(pick((d) => d.env?.CLAUDE_CODE_DISABLE_1M_CONTEXT)?.v) === '1';
    const max = big && no1m ? 200_000 : ctx.max;
    let window = big && max >= 1_000_000 ? WINDOW_1M : max, label = 'por defecto de Claude Code';
    for (const [name, get] of [['CLAUDE_CODE_AUTO_COMPACT_WINDOW', (d) => d.env?.CLAUDE_CODE_AUTO_COMPACT_WINDOW], ['autoCompactWindow', (d) => d.modelSettings?.[model]?.autoCompactWindow ?? d.autoCompactWindow]]) {
      const own = pick(get), n = parseTokens(own?.v);
      if (n >= 100_000) { window = Math.min(n, max); label = `ajuste: ${name} en ${short(own.file)}`; break; }
    }
    const pct = pick((d) => d.env?.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE), at = window - BUFFER, early = Math.round((window * pct?.v) / 100);
    return early > 0 && early < at ? { at: early, label: `ajuste: CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=${pct.v} en ${short(pct.file)}` } : { at, label };
  }

  function codex({ cwd, ctx }) {
    for (const file of [...upTo(cwd).map((d) => path.join(d, '.codex')), ...userCodex].map((d) => path.join(d, 'config.toml'))) {
      const n = readCached(file, 0, codexLimit);
      if (n > 0) return { at: Math.min(n, Math.round(ctx.max * 0.9)), label: `ajuste: model_auto_compact_token_limit en ${short(file)}` };
    }
    return null;
  }

  const memo = new Map();
  return function resolve(sessions, now = Date.now()) {
    return sessions.map((s) => {
      const read = { claude, codex }[s.tool];
      if (!read || !s.ctx?.max) return s;
      const key = `${s.tool}|${s.model}|${s.ctx.max}|${s.cwd}`;
      let m = memo.get(key);
      if (!m || now - m.t > EVERY) memo.set(key, m = { t: now, compact: read(s) });
      // lo que hizo de verdad la última vez manda si se aleja de lo previsto
      const seen = s.compacted?.at, off = m.compact ? Math.abs(seen - m.compact.at) / m.compact.at : 1;
      const compact = seen && off > 0.1 ? { at: seen, label: 'donde compactó la última vez' } : m.compact;
      return compact ? { ...s, compact } : s;
    });
  };
}
