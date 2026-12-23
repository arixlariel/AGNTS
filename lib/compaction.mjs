// Detecta, para cada conversación, a cuántos tokens compacta de verdad su herramienta.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isClaude1MModel } from './collectors.mjs';

const BUFFER = 33_000;
const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };

export function createCompaction({ home = os.homedir(), env = process.env, platform = process.platform } = {}) {
  const fileCache = new Map();
  const readFile = (p, parse) => {
    const st = stat(p);
    if (!st || !st.isFile()) { fileCache.delete(p); return null; }
    const c = fileCache.get(p);
    if (c && c.mtime === st.mtimeMs && c.size === st.size) return c;
    let data = null; try { data = parse(fs.readFileSync(p, 'utf8')); } catch { data = null; }
    const r = { mtime: st.mtimeMs, size: st.size, data, path: p }; fileCache.set(p, r); return r;
  };
  const json = (p) => readFile(p, (t) => JSON.parse(t));
  const seen = new Map();

  const managedPath = platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json'
    : platform === 'win32' ? path.win32.join(env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json') : '/etc/claude-code/managed-settings.json';
  const userDirs = [...new Set([env.CLAUDE_CONFIG_DIR, path.join(home, '.claude'), path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'claude')].filter(Boolean))];
  const codexDirs = [...new Set([env.CODEX_HOME, path.join(home, '.codex'), path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'codex')].filter(Boolean))];

  const projectDirs = (cwd) => {
    const out = []; let d = cwd;
    for (let i = 0; d && i < 6; i++) { out.push(d); if (stat(path.join(d, '.git')) || d === home) break; const p = path.dirname(d); if (p === d) break; d = p; }
    return out;
  };
  const parseWindow = (v) => {
    if (typeof v === 'number') return v;
    const m = String(v ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*([kKmM]?)$/); if (!m) return null;
    let n = +m[1]; if (/k/i.test(m[2])) n *= 1e3; else if (/m/i.test(m[2])) n *= 1e6; return Math.round(n);
  };
  const label = (file) => {
    const f = String(file || ''), h = String(home || '');
    if (!h) return f;
    const hit = platform === 'win32' || platform === 'darwin' ? f.toLowerCase().startsWith(h.toLowerCase()) : f.startsWith(h);
    return hit ? '~' + f.slice(h.length) : f;
  };

  function claude(s) {
    const model = s.model || '', mw = s.ctx?.max || 200_000;
    const scopes = [{ n: 'managed', f: managedPath }];
    const dirs = s.cwd ? projectDirs(s.cwd) : [];
    for (const d of dirs) scopes.push({ n: 'local', f: path.join(d, '.claude', 'settings.local.json') });
    for (const d of dirs) scopes.push({ n: 'project', f: path.join(d, '.claude', 'settings.json') });
    for (const d of userDirs) scopes.push({ n: 'user', f: path.join(d, 'settings.json') });
    const loaded = [];
    let changed = 0;
    for (const sc of scopes) {
      const r = json(sc.f);
      if (r) {
        if (r.mtime > changed) changed = r.mtime;
        if (r.data && typeof r.data === 'object') loaded.push({ ...sc, r });
      }
    }
    const pick = (fn) => { for (const x of loaded) { const v = fn(x.r.data); if (v != null) return { v, x }; } return null; };
    const envv = (k) => pick((d) => (d.env && d.env[k] != null ? d.env[k] : null));
    const eWin = envv('CLAUDE_CODE_AUTO_COMPACT_WINDOW'), ePct = envv('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE'), eNo1m = envv('CLAUDE_CODE_DISABLE_1M_CONTEXT');
    const sWin = pick((d) => d.modelSettings?.[model]?.autoCompactWindow ?? d.autoCompactWindow ?? null);
    const disable1m = !!(eNo1m && String(eNo1m.v) === '1');
    const modelWindow = disable1m && isClaude1MModel(model) ? 200_000 : mw;
    const explicitWin = eWin && parseWindow(eWin.v) >= 100_000 ? { v: parseWindow(eWin.v), x: eWin.x, how: 'CLAUDE_CODE_AUTO_COMPACT_WINDOW' }
      : sWin && parseWindow(sWin.v) >= 100_000 ? { v: parseWindow(sWin.v), x: sWin.x, how: 'autoCompactWindow' } : null;
    const window = explicitWin ? Math.min(explicitWin.v, modelWindow)
      : (isClaude1MModel(model) && !disable1m && modelWindow >= 1_000_000 ? 400_000 : modelWindow);
    let at = Math.max(1, window - BUFFER), how = explicitWin ? `${explicitWin.how} en ${label(explicitWin.x.f)}` : null;
    const pct = ePct ? +ePct.v : NaN;
    if (pct >= 1 && pct <= 100) { const p = Math.round((window * pct) / 100); if (p < at) { at = p; how = `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=${pct} en ${label(ePct.x.f)}`; } }
    const out = { at, window, modelWindow: mw, source: how ? 'settings' : 'default', label: how ? `ajuste: ${how}` : 'por defecto de Claude Code' };
    const o = seen.get(s.id);
    if (o && o.t > changed) { out.observed = o.at; if (Math.abs(o.at - at) > Math.max(2000, at * 0.02)) { out.at = o.at; out.source = 'observed'; out.label = 'observado en la última compactación automática'; } }
    else if (o) out.observed = o.at;
    return out;
  }

  const tomlKey = (text) => {
    let table = '', top = null, active = null;
    const profVals = new Map();
    for (const raw of text.split(/\r?\n/)) {
      const l = raw.replace(/\s+#.*$/, '').trim(); if (!l) continue;
      const t = l.match(/^\[(.+)\]$/); if (t) { table = t[1].trim(); continue; }
      const kv = l.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/); if (!kv) continue;
      if (!table && kv[1] === 'profile') active = kv[2].replace(/["']/g, '');
      if (kv[1] === 'model_auto_compact_token_limit') {
        const n = +String(kv[2]).replace(/[_\s]/g, '');
        if (Number.isFinite(n)) { if (!table) top = n; else profVals.set(table, n); }
      }
    }
    const prof = active ? (profVals.get(`profiles.${active}`) ?? profVals.get(`profiles."${active}"`) ?? null) : null;
    return prof ?? top;
  };
  function codex(s) {
    const window = s.ctx?.max || 258_400;
    const files = [...projectDirs(s.cwd || '').map((d) => path.join(d, '.codex', 'config.toml')), ...codexDirs.map((d) => path.join(d, 'config.toml'))];
    for (const f of files) {
      const r = readFile(f, (t) => ({ text: t })); if (!r?.data) continue;
      const v = tomlKey(r.data.text);
      if (v != null && v > 0) { const at = Math.min(v, Math.round(window * 0.9)); return { at, window, source: 'settings', label: `ajuste: model_auto_compact_token_limit en ${label(f)}` }; }
    }
    const o = seen.get(s.id);
    if (o) return { at: o.at, window, source: 'observed', label: 'observado: Codex compactó esta conversación' };
    return null;
  }

  const memo = new Map(), EVERY = 10_000;
  return function resolve(sessions) {
    const now = Date.now();
    for (const s of sessions) {
      if (s.compactSeen) { const o = seen.get(s.id); if (!o || s.compactSeen.t >= o.t) seen.set(s.id, s.compactSeen); }
    }
    return sessions.map((s) => {
      if (!s.ctx || !s.ctx.max) return s;
      try {
        if (s.tool !== 'claude' && s.tool !== 'codex') return s;
        const key = [s.tool, s.model, s.cwd, s.ctx.max, s.compactSeen?.t].join('|'), m = memo.get(s.id);
        let compact;
        if (m && m.key === key && now - m.at < EVERY) compact = m.compact;
        else { compact = s.tool === 'claude' ? claude(s) : codex(s); memo.set(s.id, { key, at: now, compact }); }
        const { compactSeen, ...rest } = s;
        return compact ? { ...rest, compact } : rest;
      } catch { return s; }
    });
  };
}
